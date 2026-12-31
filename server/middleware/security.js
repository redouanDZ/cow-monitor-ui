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
    const safeDeviceId = String(deviceId || 'unknown').slice(0, 64);
    const safeMessage = String(message || '').slice(0, 300);
    const safeIp = String(ip || 'internal').slice(0, 64);
    let resolvedFarmId = farmId;
    if (!resolvedFarmId && safeDeviceId && safeDeviceId !== 'unknown') {
      const dev = db.prepare('SELECT farm_id FROM devices WHERE device_id = ?').get(safeDeviceId);
      if (dev?.farm_id) resolvedFarmId = dev.farm_id;
    }
    db.prepare(`
      INSERT INTO security_audit_logs (event_type, severity, device_id, message, client_ip, farm_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(type, severity, safeDeviceId, safeMessage, safeIp, resolvedFarmId || 'farm-default');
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
 * التحقق الأساسي من حزمة القياس (مشترك بين HTTP و MQTT)
 */
export function verifyTelemetryPacket(body, { clientIp = 'internal', clientSignature = null, isLoraRoute = false, skipIpRateLimit = false } = {}) {
  const {
    deviceId,
    temperature,
    ambientTemperature,
    ambient_temperature,
    activityIndex,
    ruminationMinutes,
    battery,
    rssi,
    timestamp,
    seq,
    bootId,
    boot_id,
    payload_hex
  } = body || {};
  const effectiveBootId = boot_id || bootId;
  const ambientTempInput = ambientTemperature !== undefined ? ambientTemperature : ambient_temperature;

  // 1. فحص وجود معرّف الجهاز
  if (!deviceId || typeof deviceId !== 'string') {
    logSecurityEvent('MALFORMED_PAYLOAD', 'warning', 'unknown', 'طلب بدون معرّف طوق صالح', clientIp);
    return { ok: false, status: 400, error: 'SECURITY_ERROR: Missing or invalid deviceId' };
  }

  // 2. منع هجمات الإغراق ومعدل الطلبات (Rate Limiting per IP and per Device)
  const now = Date.now();
  const isRateLimitDisabled = process.env.NODE_ENV !== 'production' && process.env.RATE_LIMIT_DISABLED === '1';

  if (!isRateLimitDisabled && !isLoraRoute && !skipIpRateLimit) {
    const lastIpRequestTime = ipRateLimitMap.get(clientIp);
    if (lastIpRequestTime && (now - lastIpRequestTime < MIN_IP_INTERVAL_MS)) {
      logSecurityEvent('IP_RATE_LIMIT_EXCEEDED', 'warning', deviceId, `إغراق سريع من IP (${now - lastIpRequestTime}ms)`, clientIp);
      return { ok: false, status: 429, error: 'SECURITY_RATE_LIMIT: IP flooded requests too quickly.' };
    }
  }
  if (!isLoraRoute && !skipIpRateLimit) {
    pruneAndRecordRateLimit(ipRateLimitMap, clientIp, now);
  }

  // في MQTT (بدون IP حقيقي للمرسل) لا نحجب deviceId قبل التحقق من التوقيع لمنع تسميم/تعطيل الطوق الشرعي
  if (!skipIpRateLimit) {
    const preAuthKey = `${clientIp}:${deviceId}`;
    const lastPreAuthTime = preAuthDeviceIpRateMap.get(preAuthKey);
    if (lastPreAuthTime && (now - lastPreAuthTime < MIN_INTERVAL_MS)) {
      logSecurityEvent('RATE_LIMIT_EXCEEDED', 'warning', deviceId, `إرسال سريع غير طبيعي (${now - lastPreAuthTime}ms)`, clientIp);
      return { ok: false, status: 429, error: 'SECURITY_RATE_LIMIT: Packet sent too quickly, please adhere to transmission interval.' };
    }
    pruneAndRecordRateLimit(preAuthDeviceIpRateMap, preAuthKey, now);
  }

  // 3. التحقق الإلزامي من الـ Timestamp (منع إعادة الإرسال وانجراف الوقت)
  if (!timestamp || typeof timestamp !== 'string') {
    logSecurityEvent('MISSING_TIMESTAMP', 'warning', deviceId, 'طلب إدخال بدون توقيت صالح', clientIp);
    return { ok: false, status: 400, error: 'SECURITY_ERROR: Missing mandatory timestamp' };
  }

  const packetTime = new Date(timestamp).getTime();
  if (isNaN(packetTime)) {
    return { ok: false, status: 400, error: 'SECURITY_ERROR: Invalid timestamp format' };
  }

  const timeDiffSeconds = Math.abs((now - packetTime) / 1000);
  if (timeDiffSeconds > 120) {
    logSecurityEvent('REPLAY_OR_CLOCK_DRIFT', 'warning', deviceId, `توقيت قديم أو متقدم (${Math.round(timeDiffSeconds)}s diff)`, clientIp);
    return { ok: false, status: 400, error: 'SECURITY_REPLAY_REJECTED: Timestamp drift exceeded 120 seconds' };
  }

  // 4. فحص التوقيع الرقمي الإلزامي (HMAC-SHA256 Signature Verification)
  if (!clientSignature || typeof clientSignature !== 'string') {
    logSecurityEvent('MISSING_SIGNATURE', 'critical', deviceId, 'طلب إدخال مرفوض لعدم وجود توقيع رقمي HMAC', clientIp);
    return { ok: false, status: 401, error: 'SECURITY_UNAUTHORIZED: Missing mandatory cryptographic HMAC signature' };
  }

  // الترتيب المعياري الموثق لكافة حقول القياس (مع الحفاظ على التوافق الخلفي):
  // كل مرشّح يحمل بيانات وصفية: هل يغطّي التوقيع حقل bootId؟ (يُستخدم لاحقاً لمنع حقن bootId غير موقّع)
  const candidates = [];
  const addCandidate = (str, { hasBoot = false, hasAmbient = false } = {}) => candidates.push({ str, hasBoot, hasAmbient });
  const hasRumination = ruminationMinutes !== undefined && ruminationMinutes !== null;
  const hasAmbient = ambientTempInput !== undefined && ambientTempInput !== null;
  if (seq !== undefined && seq !== null) {
    if (hasRumination) {
      if (effectiveBootId) {
        addCandidate(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${ruminationMinutes}:${battery}:${rssi}:${seq}:${effectiveBootId}`, { hasBoot: true });
      }
      addCandidate(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${ruminationMinutes}:${battery}:${rssi}:${seq}`);
    }
    if (hasAmbient) {
      if (effectiveBootId) {
        addCandidate(`${deviceId}:${timestamp}:${temperature}:${ambientTempInput}:${activityIndex}:${battery}:${rssi}:${seq}:${effectiveBootId}`, { hasBoot: true, hasAmbient: true });
      }
      addCandidate(`${deviceId}:${timestamp}:${temperature}:${ambientTempInput}:${activityIndex}:${battery}:${rssi}:${seq}`, { hasAmbient: true });
    }
    if (effectiveBootId) {
      addCandidate(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${battery}:${rssi}:${seq}:${effectiveBootId}`, { hasBoot: true });
    }
    addCandidate(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${battery}:${rssi}:${seq}`);
  } else {
    if (hasRumination) {
      addCandidate(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${ruminationMinutes}:${battery}:${rssi}`);
    }
    if (hasAmbient) {
      addCandidate(`${deviceId}:${timestamp}:${temperature}:${ambientTempInput}:${activityIndex}:${battery}:${rssi}`, { hasAmbient: true });
    }
    addCandidate(`${deviceId}:${timestamp}:${temperature}:${activityIndex}:${battery}:${rssi}`);
  }

  const deviceSecret = getDeviceSecret(deviceId);
  const gatewaySecret = isLoraRoute ? process.env.LORA_GATEWAY_SECRET : null;
  const deviceRegistered = Boolean(deviceSecret) || (Boolean(gatewaySecret) && isDeviceRegistered(deviceId));

  if (!deviceRegistered) {
    logSecurityEvent('UNREGISTERED_DEVICE', 'critical', deviceId, 'محاولة إرسال من طوق غير مسجّل أو بلا مفتاح', clientIp);
    return { ok: false, status: 401, error: 'SECURITY_UNAUTHORIZED: Device is not registered' };
  }

  // في مسار LoRa فقط: يُسمح بمفتاح البوابة الميدانية (LORA_GATEWAY_SECRET) لأن البوابة تعيد توقيع إطارات RF المجمّعة
  const candidateSecrets = [];
  if (deviceSecret) candidateSecrets.push(deviceSecret);
  if (gatewaySecret) candidateSecrets.push(gatewaySecret);

  let isSignatureValid = false;
  let matched = null; // { hasBoot, rawPayloadOnly }
  for (const secret of candidateSecrets) {
    for (const cand of candidates) {
      if (verifyHmacSignature(clientSignature, secret, cand.str)) {
        isSignatureValid = true;
        matched = { hasBoot: cand.hasBoot, rawPayloadOnly: false };
        break;
      }
    }
    if (isSignatureValid) break;

    if (isLoraRoute && payload_hex &&
        verifyHmacSignature(clientSignature, secret, `${payload_hex}:${timestamp}`)) {
      isSignatureValid = true;
      matched = { hasBoot: false, rawPayloadOnly: true };
      break;
    }
  }

  if (!isSignatureValid) {
    logSecurityEvent('INVALID_SIGNATURE', 'critical', deviceId, 'توقيع أمني غير متطابق - اشتباه بتلاعب في الحزمة', clientIp);
    return { ok: false, status: 401, error: 'SECURITY_UNAUTHORIZED: Invalid cryptographic HMAC signature' };
  }

  // 🔐 الحقول غير المغطّاة بالتوقيع لا يُوثق بها أبداً:
  //  - توقيع LoRa على (payload_hex:timestamp) لا يغطي seq ولا bootId.
  //  - توقيع بلا bootId لا يسمح بالادّعاء بأنها "إعادة إقلاع" لتجاوز فحص التسلسل.
  // بدون هذا الفحص يستطيع مهاجم أعاد إرسال حزمة ملتقطة (ضمن نافذة 120s) إضافة bootId مختلف
  // أو seq مرتفع جداً لتجاوز حماية Anti-Replay أو لتعطيل الطوق الحقيقي (DoS).
  let trustedSeq = seq;
  let trustedBootId = effectiveBootId;
  if (matched?.rawPayloadOnly) {
    trustedSeq = undefined;
    trustedBootId = undefined;
  } else if (!matched?.hasBoot) {
    trustedBootId = undefined;
  }
  if (body && typeof body === 'object') {
    if (trustedSeq === undefined) delete body.seq;
    if (!trustedBootId) { delete body.bootId; delete body.boot_id; }
  }

  const lastAuthedTime = rateLimitMap.get(deviceId);
  if (lastAuthedTime && (now - lastAuthedTime < MIN_INTERVAL_MS)) {
    logSecurityEvent('RATE_LIMIT_EXCEEDED', 'warning', deviceId, `إرسال سريع غير طبيعي (${now - lastAuthedTime}ms)`, clientIp);
    return { ok: false, status: 429, error: 'SECURITY_RATE_LIMIT: Packet sent too quickly, please adhere to transmission interval.' };
  }
  pruneAndRecordRateLimit(rateLimitMap, deviceId, now);

  // 4b. التحقق المسبق من إعادة الإرسال (Anti-Replay)
  let pendingSeqUpdate = null;
  let pendingDupKey = null;

  if (trustedSeq !== undefined && trustedSeq !== null) {
    const currentSeq = Number(trustedSeq);
    if (!Number.isInteger(currentSeq) || currentSeq < 0) {
      return { ok: false, status: 400, error: 'SECURITY_ERROR: Invalid sequence number' };
    }

    const deviceRow = db.prepare('SELECT last_seq, last_boot_id FROM devices WHERE device_id = ?').get(deviceId);
    if (deviceRow) {
      const isReboot = Boolean(trustedBootId) && deviceRow.last_boot_id !== null && trustedBootId !== deviceRow.last_boot_id;

      if (!isReboot && deviceRow.last_seq !== null && currentSeq <= Number(deviceRow.last_seq)) {
        logSecurityEvent('SEQUENCE_REPLAY_CONFLICT', 'warning', deviceId, `حزمة متأخرة أو مكررة تسلسلياً (seq ${currentSeq} <= last_seq ${deviceRow.last_seq})`, clientIp);
        return {
          ok: false,
          status: 409,
          error: `SECURITY_REPLAY_CONFLICT: Sequence number ${currentSeq} must be strictly greater than last_seq ${deviceRow.last_seq}`
        };
      }

      pendingSeqUpdate = { currentSeq, bootId: trustedBootId || null };
    }
  } else {
    const dupKey = `${deviceId}:${timestamp}:${clientSignature.toLowerCase()}`;
    if (duplicatePacketCache.has(dupKey)) {
      logSecurityEvent('DUPLICATE_PACKET_REPLAY', 'warning', deviceId, 'حزمة مكررة متطابقة مرفوضة خلال نافذة التسامح', clientIp);
      return { ok: false, status: 409, error: 'SECURITY_REPLAY_CONFLICT: Duplicate identical packet rejected within tolerance window' };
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
    return { ok: false, status: 400, error: 'VALIDATION_ERROR: Missing or invalid required temperature' };
  }
  const tempVal = strictNum(temperature);
  if (isNaN(tempVal)) {
    return { ok: false, status: 400, error: 'VALIDATION_ERROR: Missing or invalid required temperature' };
  }
  if (tempVal < 34.0 || tempVal > 44.0) {
    logSecurityEvent('BIOMETRIC_ANOMALY', 'critical', deviceId, `قراءة حرارة غير منطقية بيولوجياً (${tempVal}°C)`, clientIp);
    return {
      ok: false,
      status: 422,
      error: `SECURITY_SANITY_FAILED: Temperature ${tempVal}°C is biologically impossible for cattle (Valid: 34.0°C - 44.0°C)`
    };
  }

  if (ambientTempInput !== undefined && ambientTempInput !== null) {
    const ambVal = strictNum(ambientTempInput);
    if (isNaN(ambVal) || ambVal < -20.0 || ambVal > 60.0) {
      return {
        ok: false,
        status: 422,
        error: 'SECURITY_SANITY_FAILED: Ambient/DS18B20 temperature out of bounds (Valid: -20.0°C - 60.0°C)'
      };
    }
  }

  if (activityIndex !== undefined && activityIndex !== null) {
    const actVal = strictNum(activityIndex);
    if (!Number.isInteger(actVal) || actVal < 0 || actVal > 1000) {
      return { ok: false, status: 422, error: 'SECURITY_SANITY_FAILED: Activity index out of bounds (Valid: 0 - 1000)' };
    }
  }

  if (ruminationMinutes !== undefined && ruminationMinutes !== null) {
    const rumVal = strictNum(ruminationMinutes);
    if (!Number.isInteger(rumVal) || rumVal < 0 || rumVal > 1440) {
      return { ok: false, status: 422, error: 'SECURITY_SANITY_FAILED: Rumination minutes cannot exceed 1440 min/day' };
    }
  }

  if (battery !== undefined && battery !== null) {
    const batVal = strictNum(battery);
    if (!Number.isInteger(batVal) || batVal < 0 || batVal > 100) {
      return { ok: false, status: 422, error: 'SECURITY_SANITY_FAILED: Battery percentage must be between 0 and 100' };
    }
  }

  if (pendingSeqUpdate) {
    db.prepare(`
      UPDATE devices 
      SET last_seq = ?, last_boot_id = COALESCE(?, last_boot_id) 
      WHERE device_id = ?
    `).run(pendingSeqUpdate.currentSeq, pendingSeqUpdate.bootId, deviceId);
  } else if (pendingDupKey) {
    pruneAndRecordDuplicate(pendingDupKey, now);
  }

  return { ok: true };
}

/**
 * Middleware: التحقق الإلزامي من التوقيع الرقمي، منع إعادة الإرسال، وفحص النطاق البيومتري
 */
export function validateTelemetrySecurity(req, res, next) {
  const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';
  const p = ((req.baseUrl || '') + (req.path || '')).toLowerCase().replace(/\/+$/, '');
  const isLoraRoute = p === '/api/telemetry/lora-ingest' || p === '/lora-ingest';
  const clientSignature = req.headers['x-signature'] || req.headers['x-gateway-signature'];

  const result = verifyTelemetryPacket(req.body, {
    clientIp,
    clientSignature,
    isLoraRoute
  });

  if (!result.ok) {
    return res.status(result.status).json({
      success: false,
      error: result.error
    });
  }

  next();
}
