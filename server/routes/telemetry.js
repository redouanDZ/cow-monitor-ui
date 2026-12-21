import express from 'express';
import db from '../database.js';
import { validateTelemetrySecurity } from '../middleware/security.js';
import { handleRouteError, validateIdParam } from '../middleware/validation.js';
import { ingestTelemetryRecord } from '../services/telemetryIngest.js';
import { requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';

const router = express.Router();

// Helper function to decode ultra-compact 12-byte LoRa binary payloads
export function decodeLoRaBinaryPayload(payloadStr) {
  let buf;
  const cleanStr = String(payloadStr ?? '').trim();
  if (!cleanStr) {
    throw new Error('حزمة LoRa فارغة');
  }
  const isHexPayload = /^[0-9a-fA-F]+$/.test(cleanStr) && cleanStr.length % 2 === 0 && cleanStr.length >= 24 && !cleanStr.endsWith('=');
  if (isHexPayload) {
    buf = Buffer.from(cleanStr, 'hex');
  } else {
    if (!/^[A-Za-z0-9+/=]+$/.test(cleanStr)) {
      throw new Error('حزمة LoRa تحتوي على محارف غير صالحة');
    }
    buf = Buffer.from(cleanStr, 'base64');
  }

  if (buf.length < 12) {
    throw new Error(`حزمة LoRa غير صالحة: الطول المتوقع 12 بايت على الأقل، تم استلام ${buf.length} بايت`);
  }

  const deviceHash = buf.readUInt32LE(0);
  const tempCenti = buf.readUInt16LE(4);
  const activityIndex = buf.readUInt16LE(6);
  const ruminationMinutes = buf.readUInt16LE(8);
  const battery = buf.readUInt8(10);
  const flags = buf.readUInt8(11);

  const deviceId = `ESP32-CM-${(deviceHash & 0xFFFF).toString(16).toUpperCase().padStart(4, '0')}`;
  const temperature = parseFloat((tempCenti / 100).toFixed(2));

  return {
    deviceId,
    temperature,
    activityIndex,
    ruminationMinutes,
    battery,
    flags
  };
}

/**
 * Middleware لفك تشفير حزم LoRa الثنائية وتهيئتها للتحقق الأمني
 */
export function preprocessLoRaPayload(req, res, next) {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      req.body = {};
    }
    const hasBinaryPayload = Boolean(req.body.payload_hex || req.body.data || req.body.uplink_message?.frm_payload);
    if (hasBinaryPayload) {
      const rawPayload = req.body.payload_hex || req.body.data || req.body.uplink_message.frm_payload;
      const decoded = decodeLoRaBinaryPayload(rawPayload);
      req.body.deviceId = decoded.deviceId;
      req.body.temperature = decoded.temperature;
      req.body.activityIndex = decoded.activityIndex;
      req.body.ruminationMinutes = decoded.ruminationMinutes;
      req.body.battery = decoded.battery;
      req.body.flags = decoded.flags;
      req.body.rssi = req.body.rssi !== undefined ? req.body.rssi : (req.body.uplink_message?.rx_metadata?.[0]?.rssi ?? -75);
      req.body.gatewayProtocol = 'LoRaWAN-Binary-12B';
      if (!req.body.timestamp) {
        req.body.timestamp = new Date().toISOString();
      }
    }
    next();
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

export function createTelemetryRouter(broadcast) {
  // LoRa / LoRaWAN Ingest Endpoint with mandatory Security Middleware
  // POST /api/telemetry/lora-ingest
  router.post('/lora-ingest', preprocessLoRaPayload, validateTelemetrySecurity, (req, res) => {
    try {
      const gatewayProtocol = req.body.gatewayProtocol || 'LoRa-Field-Gateway';
      const result = ingestTelemetryRecord(req.body, {
        broadcast,
        networkMode: gatewayProtocol,
        defaultFwVersion: 'v2.0-lora'
      });

      return res.status(200).json({
        success: true,
        message: 'LoRa telemetry ingested and decoded successfully',
        cowAssigned: result.cowAssigned,
        decodedTelemetry: result.decodedTelemetry,
        alertTriggered: result.alertTriggered
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ success: false, error: err.message });
      }
      return handleRouteError(res, err, 'حدث خطأ أثناء معالجة بيانات LoRa');
    }
  });

  // Ingest endpoint called by ESP32 IoT Collars / Gateways with full Security Middleware
  // POST /api/telemetry/ingest
  router.post('/ingest', validateTelemetrySecurity, (req, res) => {
    try {
      const result = ingestTelemetryRecord(req.body, {
        broadcast,
        networkMode: 'Wi-Fi',
        defaultFwVersion: 'v2.1-wifi'
      });

      return res.status(200).json({
        success: true,
        message: 'Telemetry ingested successfully',
        cowAssigned: result.cowAssigned,
        alertTriggered: result.alertTriggered
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ success: false, error: err.message });
      }
      return handleRouteError(res, err, 'حدث خطأ أثناء معالجة بيانات القياسات الحيوية');
    }
  });

  // Get historical telemetry points for a specific cow with validated 'hours' param
  // GET /api/telemetry/cow/:cowId?hours=24
  router.get('/cow/:cowId', validateIdParam('cowId'), (req, res) => {
    try {
      const { cowId } = req.params;
      const farmId = req.farmId || 'farm-default';

      // Parse and validate hours parameter with reasonable cap (1 to 720 hours / 30 days)
      let hours = parseInt(req.query.hours, 10);
      if (isNaN(hours) || hours <= 0) {
        hours = 24; // Default 24 hours
      }
      if (hours > 720) {
        hours = 720; // 30-day cap
      }

      const cow = db.prepare('SELECT id FROM cows WHERE id = ? AND farm_id = ?').get(cowId, farmId);
      if (!cow) {
        return res.status(404).json({ success: false, error: 'البقرة غير موجودة في هذه المزرعة' });
      }

      const MAX_POINTS = 500;
      const { total } = db.prepare(`
        SELECT COUNT(*) as total
        FROM telemetry_records
        WHERE cow_id = ? AND farm_id = ?
          AND datetime(recorded_at) >= datetime('now', '-' || ? || ' hours')
      `).get(cow.id, farmId, hours);

      let records;
      if (total <= MAX_POINTS) {
        records = db.prepare(`
          SELECT 
            temperature as temp, 
            ambient_temperature as ambientTemp,
            rumination, 
            activity_index as activity, 
            battery, 
            rssi, 
            recorded_at as time
          FROM telemetry_records
          WHERE cow_id = ? AND farm_id = ?
            AND datetime(recorded_at) >= datetime('now', '-' || ? || ' hours')
          ORDER BY datetime(recorded_at) ASC
        `).all(cow.id, farmId, hours);
      } else {
        // Time-bucket downsampling keeps full window coverage (including latest readings) within MAX_POINTS
        const bucketSeconds = Math.max(60, Math.ceil((hours * 3600) / (MAX_POINTS - 20)));
        records = db.prepare(`
          SELECT temp, ambientTemp, rumination, activity, battery, rssi, time
          FROM (
            SELECT
              (CAST(strftime('%s', recorded_at) AS INTEGER) / CAST(? AS INTEGER)) as bucket,
              ROUND(AVG(temperature), 2) as temp,
              ROUND(AVG(ambient_temperature), 2) as ambientTemp,
              CAST(ROUND(AVG(rumination), 0) AS INTEGER) as rumination,
              CAST(ROUND(AVG(activity_index), 0) AS INTEGER) as activity,
              CAST(ROUND(AVG(battery), 0) AS INTEGER) as battery,
              CAST(ROUND(AVG(rssi), 0) AS INTEGER) as rssi,
              MAX(recorded_at) as time
            FROM telemetry_records
            WHERE cow_id = ? AND farm_id = ?
              AND datetime(recorded_at) >= datetime('now', '-' || ? || ' hours')
            GROUP BY bucket
            ORDER BY bucket DESC
            LIMIT ?
          )
          ORDER BY bucket ASC
        `).all(bucketSeconds, cow.id, farmId, hours, MAX_POINTS);
      }

      return res.json({ 
        success: true, 
        history: records,
        hours
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب سجل القياسات التاريخية للبقرة');
    }
  });

  // Get Security Audit Logs (Protected by VIEW_AUDIT_LOGS and scoped per farm)
  // GET /api/telemetry/security-logs
  router.get('/security-logs', requirePermission(PERMISSIONS.VIEW_AUDIT_LOGS), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const logs = req.user?.is_system_admin
        ? db.prepare(`
            SELECT id, event_type as eventType, severity, device_id as deviceId, message, client_ip as clientIp, farm_id as farmId, strftime('%Y-%m-%d %H:%M:%S', created_at) as timestamp
            FROM security_audit_logs
            ORDER BY created_at DESC
            LIMIT 30
          `).all()
        : db.prepare(`
            SELECT id, event_type as eventType, severity, device_id as deviceId, message, client_ip as clientIp, farm_id as farmId, strftime('%Y-%m-%d %H:%M:%S', created_at) as timestamp
            FROM security_audit_logs
            WHERE farm_id = ?
            ORDER BY created_at DESC
            LIMIT 30
          `).all(farmId);

      return res.json({ success: true, logs });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب سجلات التدقيق الأمني');
    }
  });

  return router;
}
