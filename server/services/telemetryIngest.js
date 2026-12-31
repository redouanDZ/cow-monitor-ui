import db from '../database.js';
import { processCowTelemetry } from './telemetryProcessor.js';

/**
 * تخزين حزمة قياسات حيوية مصادق عليها وتحديث حالة الطوق وتشغيل محرك القواعد وبثها عبر WebSocket.
 * تُستخدم بشكل موحّد من مسارات HTTP (/ingest, /lora-ingest) ومن مشترك MQTT.
 */
export function ingestTelemetryRecord(payload, { broadcast = null, networkMode = 'Wi-Fi', defaultFwVersion = 'v2.1-wifi-mqtt' } = {}) {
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
    firmwareVersion,
    seq
  } = payload || {};

  if (!deviceId) {
    const err = new Error('Missing deviceId in telemetry payload');
    err.status = 400;
    throw err;
  }

  const tempVal = parseFloat(temperature);
  if (isNaN(tempVal)) {
    const err = new Error('VALIDATION_ERROR: Missing or invalid required temperature');
    err.status = 400;
    throw err;
  }

  const ambInput = ambientTemperature !== undefined ? ambientTemperature : ambient_temperature;
  const ambParsed = ambInput !== undefined && ambInput !== null ? parseFloat(ambInput) : NaN;
  const ambientTempVal = !isNaN(ambParsed) ? ambParsed : null;

  const rumVal = ruminationMinutes !== undefined && !isNaN(parseInt(ruminationMinutes, 10)) ? parseInt(ruminationMinutes, 10) : null;
  const actVal = activityIndex !== undefined && !isNaN(parseInt(activityIndex, 10)) ? parseInt(activityIndex, 10) : null;
  const batVal = battery !== undefined && !isNaN(parseInt(battery, 10)) ? parseInt(battery, 10) : null;
  const rssiVal = rssi !== undefined && !isNaN(parseInt(rssi, 10)) ? parseInt(rssi, 10) : null;
  const recordedAt = timestamp ? new Date(timestamp).toISOString() : new Date().toISOString();

  const dev = db.prepare('SELECT * FROM devices WHERE device_id = ?').get(deviceId);
  // البقرة تُحدَّد ضمن مزرعة الطوق نفسها فقط: cows.device_id غير فريد عبر المزارع،
  // وبدون هذا القيد قد تُربط قياسات طوق بمزرعة أخرى تحمل بقرة بنفس deviceId.
  const cow = dev?.farm_id
    ? db.prepare('SELECT * FROM cows WHERE device_id = ? AND farm_id = ?').get(deviceId, dev.farm_id)
    : db.prepare('SELECT * FROM cows WHERE device_id = ?').get(deviceId);
  const targetFarmId = (cow && cow.farm_id) || (dev && dev.farm_id) || 'farm-default';

  const rawPayloadStr = JSON.stringify(payload);
  const seqVal = seq !== undefined && !isNaN(parseInt(seq, 10)) ? parseInt(seq, 10) : null;
  // لا يُسمح لقيمة firmwareVersion غير الموقّعة بالكتابة فوق إصدار الجهاز المخزن
  const sanitizedFw = (typeof firmwareVersion === 'string' && /^[A-Za-z0-9._-]{1,32}$/.test(firmwareVersion.trim()))
    ? firmwareVersion.trim()
    : null;
  const fwVersion = dev?.firmware_version || sanitizedFw || defaultFwVersion;

  const runTx = db.transaction(() => {
    db.prepare(`
      INSERT INTO telemetry_records (
        cow_id, device_id, temperature, ambient_temperature, rumination, activity_index, battery, rssi,
        recorded_at, farm_id, firmware_version, raw_payload, seq
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      cow ? cow.id : null,
      deviceId,
      tempVal,
      ambientTempVal,
      rumVal,
      actVal,
      batVal,
      rssiVal,
      recordedAt,
      targetFarmId,
      fwVersion,
      rawPayloadStr,
      seqVal
    );

    db.prepare(`
      INSERT INTO devices (id, device_id, battery_level, signal_rssi, status, last_seen, cow_id, firmware_version, farm_id)
      VALUES (?, ?, ?, ?, 'online', ?, ?, ?, ?)
      ON CONFLICT(device_id) DO UPDATE SET
        battery_level = COALESCE(excluded.battery_level, devices.battery_level),
        signal_rssi = COALESCE(excluded.signal_rssi, devices.signal_rssi),
        status = 'online',
        farm_id = COALESCE(devices.farm_id, excluded.farm_id),
        firmware_version = COALESCE(devices.firmware_version, excluded.firmware_version),
        last_seen = excluded.last_seen
    `).run(`dev-${deviceId}`, deviceId, batVal, rssiVal, recordedAt, cow ? cow.id : null, fwVersion, targetFarmId);

    return processCowTelemetry({
      cow,
      deviceId,
      tempVal,
      ambientTempVal,
      rumVal,
      actVal,
      batVal,
      rssiVal,
      recordedAt,
      targetFarmId,
      broadcast,
      deferBroadcast: true,
      networkMode
    });
  });

  const processed = runTx();
  if (broadcast && processed?.pendingBroadcasts?.length) {
    for (const evt of processed.pendingBroadcasts) {
      broadcast(evt.payload, evt.farmId);
    }
  }

  return {
    cowAssigned: !!cow,
    decodedTelemetry: {
      deviceId,
      temperature: tempVal,
      ambientTemperature: ambientTempVal,
      activityIndex: actVal,
      ruminationMinutes: rumVal,
      battery: batVal,
      rssi: rssiVal,
      protocol: networkMode
    },
    alertTriggered: processed?.triggeredAlert?.type || null
  };
}
