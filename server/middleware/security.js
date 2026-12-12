import crypto from 'crypto';
import db from '../database.js';

// In-memory rate limiting maps with capacity caps and automatic pruning
const rateLimitMap = new Map();
const preAuthDeviceIpRateMap = new Map();
const ipRateLimitMap = new Map();
const duplicatePacketCache = new Map();
const MAX_RATE_LIMIT_KEYS = 5000;
const MAX_DUPLICATE_CACHE = 5000;
const MIN_INTERVAL_MS = 1500; // Minimum 1.5s between pulses per collar
const MIN_IP_INTERVAL_MS = 10; // Minimum 10ms between consecutive packets from same IP

// Periodic cleanup of stale rate-limit and duplicate cache entries (unref'd to not hold Node process)
const cleanupInterval = setInterval(() => {
  const cutoff = Date.now() - 60000;
  for (const [key, time] of rateLimitMap.entries()) {
    if (time < cutoff) rateLimitMap.delete(key);
  }
  for (const [key, time] of preAuthDeviceIpRateMap.entries()) {
    if (time < cutoff) preAuthDeviceIpRateMap.delete(key);
  }
  for (const [ip, time] of ipRateLimitMap.entries()) {
    if (time < cutoff) ipRateLimitMap.delete(ip);
  }
  const replayCutoff = Date.now() - 120000;
  for (const [key, time] of duplicatePacketCache.entries()) {
    if (time < replayCutoff) duplicatePacketCache.delete(key);
  }
}, 30000);
cleanupInterval.unref();

function pruneAndRecordRateLimit(map, key, now) {
  if (map.size >= MAX_RATE_LIMIT_KEYS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, now);
}

function pruneAndRecordDuplicate(key, now) {
  if (duplicatePacketCache.size >= MAX_DUPLICATE_CACHE) {
    const oldestKey = duplicatePacketCache.keys().next().value;
    if (oldestKey !== undefined) duplicatePacketCache.delete(oldestKey);
  }
  duplicatePacketCache.set(key, now);
}

/**
 * تسجيل الأحداث الأمنية في جدول سجل التدقيق
 */
export function logSecurityEvent(type, severity, deviceId, message, ip, farmId = null) {
  try {
    let resolvedFarmId = farmId;
    if (!resolvedFarmId && deviceId && deviceId !== 'unknown') {
      const dev = db.prepare('SELECT farm_id FROM devices WHERE device_id = ?').get(deviceId);
      if (dev?.farm_id) resolvedFarmId = dev.farm_id;
    }
    db.prepare(`
      INSERT INTO security_audit_logs (event_type, severity, device_id, message, client_ip, farm_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(type, severity, deviceId || 'unknown', message, ip || 'internal', resolvedFarmId || 'farm-default');
  } catch {
    // Fail silently if table not yet migrated
  }
}

/**
 * دالة مساعدة لمقارنة توقيعات HMAC-SHA256 بأمان زمني بدون padEnd/slice
 */
export function verifyHmacSignature(clientSig, secret, stringToSign) {
  if (typeof clientSig !== 'string' || clientSig.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(clientSig)) {
    return false;
  }
  if (!secret || typeof secret !== 'string') {
    return false;
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(stringToSign)
    .digest('hex');

  const clientBuf = Buffer.from(clientSig.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedSig.toLowerCase(), 'hex');

  if (clientBuf.length !== 32 || expectedBuf.length !== 32) {
    return false;
  }

  return crypto.timingSafeEqual(clientBuf, expectedBuf);
}

/**
 * جلب المفتاح السري المخصص للطوق من قاعدة البيانات
 */
export function getDeviceSecret(deviceId) {
  try {
    const row = db.prepare('SELECT secret_key FROM devices WHERE device_id = ?').get(deviceId);
    if (row?.secret_key) return row.secret_key;
  } catch {
    // Handle transient error
  }
  return null;
}

/**
 * هل الطوق مسجّل في النظام (له صف في جدول devices)؟
 */
export function isDeviceRegistered(deviceId) {
  try {
    return Boolean(db.prepare('SELECT 1 FROM devices WHERE device_id = ?').get(deviceId));
  } catch {
    return false;
  }
}

/**
 * جلب المفاتيح المشتركة للمزرعة أو البوابة من متغيرات البيئة
 * (لم تعد تُستخدم للتحقق من الأطواق؛ مبقاة للتوافق مع الأدوات الخارجية فقط)
 */
export function getFallbackSecrets() {
  const secrets = [];
  if (process.env.FARM_SECRET_KEY) secrets.push(process.env.FARM_SECRET_KEY);
  if (process.env.LORA_GATEWAY_SECRET && !secrets.includes(process.env.LORA_GATEWAY_SECRET)) {
    secrets.push(process.env.LORA_GATEWAY_SECRET);
  }
  if (process.env.IOT_API_KEY && !secrets.includes(process.env.IOT_API_KEY)) {
    secrets.push(process.env.IOT_API_KEY);
  }
  return secrets;
}

/**
 * Middleware: التحقق الإلزامي من التوقيع الرقمي، منع إعادة الإرسال، وفحص النطاق البيومتري
 */
export function validateTelemetrySecurity(req, res, next) {
  const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';
  const {
    deviceId,
    temperature,
    activityIndex,
    ruminationMinutes,
    battery,
    rssi,
    timestamp,
    seq,
    bootId,
    boot_id
  } = req.body || {};
  const effectiveBootId = boot_id || bootId;

  // 1. فحص وجود معرّف الجهاز
  if (!deviceId || typeof deviceId !== 'string') {
    logSecurityEvent('MALFORMED_PAYLOAD', 'warning', 'unknown', 'طلب بدون معرّف طوق صالح', clientIp);
    return res.status(400).json({
      success: false,
      error: 'SECURITY_ERROR: Missing or invalid deviceId'
    });
  }

  // 2. منع هجمات الإغراق ومعدل الطلبات (Rate Limiting per IP and per Device)
  const now = Date.now();

  const isLoraRoute = (() => {
    const p = ((req.baseUrl || '') + (req.path || '')).toLowerCase().replace(/\/+$/, '');
    return p === '/api/telemetry/lora-ingest' || p === '/lora-ingest';
  })();

  // فحص معدل الطلبات للـ IP على المسار المباشر /ingest (نتجاوزه لبوابات LoRa المشتركة حتى لا تُحجب الحزم المتتابعة)
  const isRateLimitDisabled = process.env.NODE_ENV !== 'production' && process.env.RATE_LIMIT_DISABLED === '1';
  if (!isRateLimitDisabled && !isLoraRoute) {
    const lastIpRequestTime = ipRateLimitMap.get(clientIp);
    if (lastIpRequestTime && (now - lastIpRequestTime < MIN_IP_INTERVAL_MS)) {
      logSecurityEvent('IP_RATE_LIMIT_EXCEEDED', 'warning', deviceId, `إغراق سريع من IP (${now - lastIpRequestTime}ms)`, clientIp);
      return res.status(429).json({
        success: false,
        error: 'SECURITY_RATE_LIMIT: IP flooded requests too quickly.'
      });
    }
  }
  if (!isLoraRoute) {
    pruneAndRecordRateLimit(ipRateLimitMap, clientIp, now);
  }

  // فحص معدل الطلبات قبل التحقق من التوقيع مقيداً بـ (IP + deviceId) لمنع حجب الأطواق الشرعية من عناوين IP مهاجمة
  const preAuthKey = `${clientIp}:${deviceId}`;
  const lastPreAuthTime = preAuthDeviceIpRateMap.get(preAuthKey);
  if (lastPreAuthTime && (now - lastPreAuthTime < MIN_INTERVAL_MS)) {
    logSecurityEvent('RATE_LIMIT_EXCEEDED', 'warning', deviceId, `إرسال سريع غير طبيعي (${now - lastPreAuthTime}ms)`, clientIp);
    return res.status(429).json({
      success: false,
      error: 'SECURITY_RATE_LIMIT: Packet sent too quickly, please adhere to transmission interval.'
    });
  }
  pruneAndRecordRateLimit(preAuthDeviceIpRateMap, preAuthKey, now);

  // 3. التحقق الإلزامي من الـ Timestamp (منع إعادة الإرسال وانجراف الوقت)
  if (!timestamp || typeof timestamp !== 'string') {
    logSecurityEvent('MISSING_TIMESTAMP', 'warning', deviceId, 'طلب إدخال بدون توقيت صالح', clientIp);
    return res.status(400).json({
      success: false,
      error: 'SECURITY_ERROR: Missing mandatory timestamp'
    });
  }

  const packetTime = new Date(timestamp).getTime();
  if (isNaN(packetTime)) {
    return res.status(400).json({
      success: false,
      error: 'SECURITY_ERROR: Invalid timestamp format'
    });
  }

  const timeDiffSeconds = Math.abs((now - packetTime) / 1000);
  if (timeDiffSeconds > 120) {
    logSecurityEvent('REPLAY_OR_CLOCK_DRIFT', 'warning', deviceId, `توقيت قديم أو متقدم (${Math.round(timeDiffSeconds)}s diff)`, clientIp);
    return res.status(400).json({
      success: false,
      error: 'SECURITY_REPLAY_REJECTED: Timestamp drift exceeded 120 seconds'
    });
  }

  // 4. فحص التوقيع الرقمي الإلزامي (HMAC-SHA256 Signature Verification)
  // لا يُقبل أي طلب بدون توقيع صالح (حُذف التجاوز الاختياري وحُذف قبول المفتاح الخام كترويسة)
  const clientSignature = req.headers['x-signature'] || req.headers['x-gateway-signature'];

  if (!clientSignature || typeof clientSignature !== 'string') {
    logSecurityEvent('MISSING_SIGNATURE', 'critical', deviceId, 'طلب إدخال مرفوض لعدم وجود توقيع رقمي HMAC', clientIp);
    return res.status(401).json({
      success: false,
      error: 'SECURITY_UNAUTHORIZED: Missing mandatory cryptographic HMAC signature'
    });
  }

  // الترتيب المعياري الموثق لكافة حقول القياس:
  // يدعم الصيغة الحديثة (حرارة + حركة فقط): deviceId:timestamp:temperature:activityIndex:battery:rssi[:seq[:boot_id]]
  // ويدعم الصيغة السابقة للتوافق الخلفي عند وجود ruminationMinutes
  const candidateStrings = [];
  const hasRumination = ruminationMinutes !== undefined && ruminationMinutes !== null;
  if (seq !== undefined && seq !== null) {
    if (hasRumination) {
      if (effectiveBootId) {
        candidateStrings.push(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${ruminationMinutes}:${battery}:${rssi}:${seq}:${effectiveBootId}`);
      }
      candidateStrings.push(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${ruminationMinutes}:${battery}:${rssi}:${seq}`);
    }
    if (effectiveBootId) {
      candidateStrings.push(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${battery}:${rssi}:${seq}:${effectiveBootId}`);
    }
    candidateStrings.push(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${battery}:${rssi}:${seq}`);
  } else {
    if (hasRumination) {
      candidateStrings.push(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${ruminationMinutes}:${battery}:${rssi}`);
    }
    candidateStrings.push(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${battery}:${rssi}`);
  }

  // اختيار المفاتيح المسموحة:
  //  - الطوق المسجّل له مفتاح خاص به: هو وحده المقبول على /ingest (لا يُقبل مفتاح المزرعة العام).
  //  - على /lora-ingest تُقبل أيضاً بصمة البوابة (LORA_GATEWAY_SECRET) لأنها توقّع نيابةً عن الأطواق.
  //  - الطوق غير المسجّل يُرفض: يجب تسجيله في النظام قبل أول إرسال (عقد البيانات، القسم 3).
  const deviceSecret = getDeviceSecret(deviceId);
  const gatewaySecret = isLoraRoute ? process.env.LORA_GATEWAY_SECRET : null;
  const deviceRegistered = Boolean(deviceSecret) || (Boolean(gatewaySecret) && isDeviceRegistered(deviceId));

  if (!deviceRegistered) {
    logSecurityEvent('UNREGISTERED_DEVICE', 'critical', deviceId, 'محاولة إرسال من طوق غير مسجّل أو بلا مفتاح', clientIp);
    return res.status(401).json({
      success: false,
      error: 'SECURITY_UNAUTHORIZED: Device is not registered'
    });
  }

  const candidateSecrets = [];
  if (deviceSecret) candidateSecrets.push(deviceSecret);
  if (gatewaySecret) candidateSecrets.push(gatewaySecret);

  let isSignatureValid = false;
  for (const secret of candidateSecrets) {
    for (const str of candidateStrings) {
      if (verifyHmacSignature(clientSignature, secret, str)) {
        isSignatureValid = true;
        break;
      }
    }
    if (isSignatureValid) break;

    // دعم حزم LoRa الخام الموقّعة من البوابة (على المسار الخاص بـ LoRa فقط)
    if (isLoraRoute && req.body.payload_hex &&
        verifyHmacSignature(clientSignature, secret, `${req.body.payload_hex}:${timestamp}`)) {
      isSignatureValid = true;
      break;
    }
  }

  if (!isSignatureValid) {
    logSecurityEvent('INVALID_SIGNATURE', 'critical', deviceId, 'توقيع أمني غير متطابق - اشتباه بتلاعب في الحزمة', clientIp);
    return res.status(401).json({
      success: false,
      error: 'SECURITY_UNAUTHORIZED: Invalid cryptographic HMAC signature'
    });
  }

  // تطبيق حد المعدل العام لكل طوق بعد نجاح التوقيع التشفيري (لحماية الطوق من هجمات حجب الخدمة قبل المصادقة)
  const lastAuthedTime = rateLimitMap.get(deviceId);
  if (lastAuthedTime && (now - lastAuthedTime < MIN_INTERVAL_MS)) {
    logSecurityEvent('RATE_LIMIT_EXCEEDED', 'warning', deviceId, `إرسال سريع غير طبيعي (${now - lastAuthedTime}ms)`, clientIp);
    return res.status(429).json({
      success: false,
      error: 'SECURITY_RATE_LIMIT: Packet sent too quickly, please adhere to transmission interval.'
    });
  }
  pruneAndRecordRateLimit(rateLimitMap, deviceId, now);

  // 4b. التحقق المسبق من إعادة الإرسال (Anti-Replay) دون تعديل last_seq قبل اجتياز الفحص البيومتري
  let pendingSeqUpdate = null;
  let pendingDupKey = null;

  if (seq !== undefined && seq !== null) {
    const currentSeq = Number(seq);
    if (!Number.isInteger(currentSeq) || currentSeq < 0) {
      return res.status(400).json({
        success: false,
        error: 'SECURITY_ERROR: Invalid sequence number'
      });
    }

    const deviceRow = db.prepare('SELECT last_seq, last_boot_id FROM devices WHERE device_id = ?').get(deviceId);
    if (deviceRow) {
      const isReboot = Boolean(effectiveBootId) && deviceRow.last_boot_id !== null && effectiveBootId !== deviceRow.last_boot_id;

      if (!isReboot && deviceRow.last_seq !== null && currentSeq <= Number(deviceRow.last_seq)) {
        logSecurityEvent('SEQUENCE_REPLAY_CONFLICT', 'warning', deviceId, `حزمة متأخرة أو مكررة تسلسلياً (seq ${currentSeq} <= last_seq ${deviceRow.last_seq})`, clientIp);
        return res.status(409).json({
          success: false,
          error: `SECURITY_REPLAY_CONFLICT: Sequence number ${currentSeq} must be strictly greater than last_seq ${deviceRow.last_seq}`
        });
      }

      pendingSeqUpdate = { currentSeq, bootId: effectiveBootId || null };
    }
  } else {
    // إذا لم يرسل الطوق seq، نرفض الحزمة المتطابقة (نفس deviceId + timestamp + التوقيع المطبّع) خلال نافذة التسامح
    const dupKey = `${deviceId}:${timestamp}:${clientSignature.toLowerCase()}`;
    if (duplicatePacketCache.has(dupKey)) {
      logSecurityEvent('DUPLICATE_PACKET_REPLAY', 'warning', deviceId, 'حزمة مكررة متطابقة مرفوضة خلال نافذة التسامح', clientIp);
      return res.status(409).json({
        success: false,
        error: 'SECURITY_REPLAY_CONFLICT: Duplicate identical packet rejected within tolerance window'
      });
    }
    pendingDupKey = dupKey;
  }

  // 5. الفحص البيومتري المنطقي (Biometric Sanity Range Check)
  const strictNum = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
    return NaN;
  };

  if (temperature === undefined || temperature === null) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR: Missing or invalid required temperature'
    });
  }
  const tempVal = strictNum(temperature);
  if (isNaN(tempVal)) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR: Missing or invalid required temperature'
    });
  }
  if (tempVal < 34.0 || tempVal > 44.0) {
    logSecurityEvent('BIOMETRIC_ANOMALY', 'critical', deviceId, `قراءة حرارة غير منطقية بيولوجياً (${tempVal}°C)`, clientIp);
    return res.status(422).json({
      success: false,
      error: `SECURITY_SANITY_FAILED: Temperature ${tempVal}°C is biologically impossible for cattle (Valid: 34.0°C - 44.0°C)`
    });
  }

  if (activityIndex !== undefined && activityIndex !== null) {
    const actVal = strictNum(activityIndex);
    if (!Number.isInteger(actVal) || actVal < 0 || actVal > 1000) {
      return res.status(422).json({
        success: false,
        error: 'SECURITY_SANITY_FAILED: Activity index out of bounds (Valid: 0 - 1000)'
      });
    }
  }

  if (ruminationMinutes !== undefined && ruminationMinutes !== null) {
    const rumVal = strictNum(ruminationMinutes);
    if (!Number.isInteger(rumVal) || rumVal < 0 || rumVal > 1440) {
      return res.status(422).json({
        success: false,
        error: 'SECURITY_SANITY_FAILED: Rumination minutes cannot exceed 1440 min/day'
      });
    }
  }

  if (battery !== undefined && battery !== null) {
    const batVal = strictNum(battery);
    if (!Number.isInteger(batVal) || batVal < 0 || batVal > 100) {
      return res.status(422).json({
        success: false,
        error: 'SECURITY_SANITY_FAILED: Battery percentage must be between 0 and 100'
      });
    }
  }

  // تسجيل حالة anti-replay فقط بعد نجاح كافة الفحوصات البيومترية
  if (pendingSeqUpdate) {
    db.prepare(`
      UPDATE devices 
      SET last_seq = ?, last_boot_id = COALESCE(?, last_boot_id) 
      WHERE device_id = ?
    `).run(pendingSeqUpdate.currentSeq, pendingSeqUpdate.bootId, deviceId);
  } else if (pendingDupKey) {
    pruneAndRecordDuplicate(pendingDupKey, now);
  }

  // كل الفحوصات الأمنية والبيومترية اجتازت بنجاح
  next();
}
