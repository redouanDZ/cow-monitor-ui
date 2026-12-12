import express from 'express';
import db from '../database.js';
import { validateTelemetrySecurity } from '../middleware/security.js';
import { handleRouteError, validateIdParam } from '../middleware/validation.js';
import { processCowTelemetry } from '../services/telemetryProcessor.js';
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
      const {
        deviceId,
        temperature,
        activityIndex,
        ruminationMinutes,
        battery,
        rssi,
        timestamp,
        gatewayProtocol = 'LoRa-Field-Gateway'
      } = req.body;

      if (!deviceId) {
        return res.status(400).json({ success: false, error: 'Missing deviceId in LoRa payload' });
      }

      const tempVal = parseFloat(temperature);
      if (isNaN(tempVal)) {
        return res.status(400).json({ success: false, error: 'VALIDATION_ERROR: Missing or invalid required temperature' });
      }

      // No fake values: store null if optional fields are missing
      const rumVal = ruminationMinutes !== undefined && !isNaN(parseInt(ruminationMinutes, 10)) ? parseInt(ruminationMinutes, 10) : null;
      const actVal = activityIndex !== undefined && !isNaN(parseInt(activityIndex, 10)) ? parseInt(activityIndex, 10) : null;
      const batVal = battery !== undefined && !isNaN(parseInt(battery, 10)) ? parseInt(battery, 10) : null;
      const rssiVal = rssi !== undefined && !isNaN(parseInt(rssi, 10)) ? parseInt(rssi, 10) : null;
      const recordedAt = timestamp ? new Date(timestamp).toISOString() : new Date().toISOString();

      // Look up assigned cow and device
      const cow = db.prepare('SELECT * FROM cows WHERE device_id = ?').get(deviceId);
      const dev = db.prepare('SELECT * FROM devices WHERE device_id = ?').get(deviceId);
      const targetFarmId = (cow && cow.farm_id) || (dev && dev.farm_id) || 'farm-default';

      const rawPayloadStr = JSON.stringify(req.body);
      const seqVal = req.body.seq !== undefined && !isNaN(parseInt(req.body.seq, 10)) ? parseInt(req.body.seq, 10) : null;
      const fwVersion = req.body.firmwareVersion || dev?.firmware_version || 'v2.0-lora';

      // Atomic Multi-Write Transaction
      const loraTransaction = db.transaction(() => {
        // 1. Insert into telemetry_records (cow_id is NULL if unassigned)
        db.prepare(`
          INSERT INTO telemetry_records (
            cow_id, device_id, temperature, rumination, activity_index, battery, rssi, recorded_at, farm_id,
            firmware_version, raw_payload, seq
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(cow ? cow.id : null, deviceId, tempVal, rumVal, actVal, batVal, rssiVal, recordedAt, targetFarmId, fwVersion, rawPayloadStr, seqVal);

        // 2. Upsert device status in fleet
        db.prepare(`
          INSERT INTO devices (id, device_id, battery_level, signal_rssi, status, last_seen, cow_id, firmware_version, farm_id)
          VALUES (?, ?, ?, ?, 'online', ?, ?, ?, ?)
          ON CONFLICT(device_id) DO UPDATE SET
            battery_level = COALESCE(excluded.battery_level, devices.battery_level),
            signal_rssi = COALESCE(excluded.signal_rssi, devices.signal_rssi),
            status = 'online',
            last_seen = excluded.last_seen,
            farm_id = COALESCE(devices.farm_id, excluded.farm_id),
            firmware_version = excluded.firmware_version
        `).run(`dev-${deviceId}`, deviceId, batVal, rssiVal, recordedAt, cow ? cow.id : null, fwVersion, targetFarmId);

        // 3. Process rules engine (defer WS broadcast until transaction commits)
        return processCowTelemetry({
          cow,
          deviceId,
          tempVal,
          rumVal,
          actVal,
          batVal,
          rssiVal,
          recordedAt,
          targetFarmId,
          broadcast,
          deferBroadcast: true,
          networkMode: gatewayProtocol
        });
      });

      const processed = loraTransaction();
      if (broadcast && processed?.pendingBroadcasts?.length) {
        for (const evt of processed.pendingBroadcasts) {
          broadcast(evt.payload, evt.farmId);
        }
      }

      return res.status(200).json({
        success: true,
        message: 'LoRa telemetry ingested and decoded successfully',
        cowAssigned: !!cow,
        decodedTelemetry: {
          deviceId,
          temperature: tempVal,
          activityIndex: actVal,
          ruminationMinutes: rumVal,
          battery: batVal,
          rssi: rssiVal,
          protocol: gatewayProtocol
        },
        alertTriggered: processed?.triggeredAlert?.type || null
      });
    } catch (err) {
      return handleRouteError(res, err, 'حدث خطأ أثناء معالجة بيانات LoRa');
    }
  });

  // Ingest endpoint called by ESP32 IoT Collars / Gateways with full Security Middleware
  // POST /api/telemetry/ingest
  router.post('/ingest', validateTelemetrySecurity, (req, res) => {
    try {
      const {
        deviceId,
        temperature,
        activityIndex,
        ruminationMinutes,
        battery,
        rssi,
        timestamp
      } = req.body;

      if (!deviceId) {
        return res.status(400).json({ success: false, error: 'Missing deviceId in telemetry payload' });
      }

      const tempVal = parseFloat(temperature);
      if (isNaN(tempVal)) {
        return res.status(400).json({ success: false, error: 'VALIDATION_ERROR: Missing or invalid required temperature' });
      }

      // No fake fallback values: store null if optional field is omitted
      const rumVal = ruminationMinutes !== undefined && !isNaN(parseInt(ruminationMinutes, 10)) ? parseInt(ruminationMinutes, 10) : null;
      const actVal = activityIndex !== undefined && !isNaN(parseInt(activityIndex, 10)) ? parseInt(activityIndex, 10) : null;
      const batVal = battery !== undefined && !isNaN(parseInt(battery, 10)) ? parseInt(battery, 10) : null;
      const rssiVal = rssi !== undefined && !isNaN(parseInt(rssi, 10)) ? parseInt(rssi, 10) : null;
      const recordedAt = timestamp ? new Date(timestamp).toISOString() : new Date().toISOString();

      // Look up device and assigned cow
      const cow = db.prepare('SELECT * FROM cows WHERE device_id = ?').get(deviceId);
      const dev = db.prepare('SELECT * FROM devices WHERE device_id = ?').get(deviceId);
      const targetFarmId = (cow && cow.farm_id) || (dev && dev.farm_id) || 'farm-default';

      const rawPayloadStr = JSON.stringify(req.body);
      const seqVal = req.body.seq !== undefined && !isNaN(parseInt(req.body.seq, 10)) ? parseInt(req.body.seq, 10) : null;
      const fwVersion = req.body.firmwareVersion || dev?.firmware_version || 'v1.4.2-lora';

      // Atomic Multi-Write Transaction
      const ingestTransaction = db.transaction(() => {
        // 1. Insert into Time-Series table (cow_id is NULL if collar is unassigned)
        db.prepare(`
          INSERT INTO telemetry_records (
            cow_id, device_id, temperature, rumination, activity_index, battery, rssi, recorded_at, farm_id,
            firmware_version, raw_payload, seq
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(cow ? cow.id : null, deviceId, tempVal, rumVal, actVal, batVal, rssiVal, recordedAt, targetFarmId, fwVersion, rawPayloadStr, seqVal);

        // 2. Upsert device status in fleet
        db.prepare(`
          INSERT INTO devices (id, device_id, battery_level, signal_rssi, status, last_seen, cow_id, firmware_version, farm_id)
          VALUES (?, ?, ?, ?, 'online', ?, ?, ?, ?)
          ON CONFLICT(device_id) DO UPDATE SET
            battery_level = COALESCE(excluded.battery_level, devices.battery_level),
            signal_rssi = COALESCE(excluded.signal_rssi, devices.signal_rssi),
            status = 'online',
            farm_id = COALESCE(devices.farm_id, excluded.farm_id),
            firmware_version = COALESCE(excluded.firmware_version, devices.firmware_version),
            last_seen = excluded.last_seen
        `).run(`dev-${deviceId}`, deviceId, batVal, rssiVal, recordedAt, cow ? cow.id : null, fwVersion, targetFarmId);

        // 3. Process Smart Veterinary Rules Engine (defer WS broadcast until commit)
        return processCowTelemetry({
          cow,
          deviceId,
          tempVal,
          rumVal,
          actVal,
          batVal,
          rssiVal,
          recordedAt,
          targetFarmId,
          broadcast,
          deferBroadcast: true,
          networkMode: 'Wi-Fi'
        });
      });

      const processed = ingestTransaction();
      if (broadcast && processed?.pendingBroadcasts?.length) {
        for (const evt of processed.pendingBroadcasts) {
          broadcast(evt.payload, evt.farmId);
        }
      }

      return res.status(200).json({
        success: true,
        message: 'Telemetry ingested successfully',
        cowAssigned: !!cow,
        alertTriggered: processed?.triggeredAlert?.type || null
      });
    } catch (err) {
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

      // Query actually uses the hours parameter!
      const records = db.prepare(`
        SELECT 
          temperature as temp, 
          rumination, 
          activity_index as activity, 
          battery, 
          rssi, 
          recorded_at as time
        FROM telemetry_records
        WHERE cow_id = ? AND farm_id = ?
          AND datetime(recorded_at) >= datetime('now', '-' || ? || ' hours')
        ORDER BY datetime(recorded_at) ASC
        LIMIT 500
      `).all(cow.id, farmId, hours);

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
