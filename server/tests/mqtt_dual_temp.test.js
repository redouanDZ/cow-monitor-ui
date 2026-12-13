import assert from 'assert';
import crypto from 'crypto';
import db, { initDatabase } from '../database.js';
import { processMqttTelemetryMessage } from '../services/mqttIngest.js';

initDatabase();

const TEST_DEVICE_ID = 'ESP32-MQTT-TEST01';
const TEST_DEVICE_ID_2 = 'ESP32-MQTT-TEST02';
const TEST_DEVICE_ID_3 = 'ESP32-MQTT-TEST03';
const TEST_COW_ID = 'cow-mqtt-test-01';
const TEST_TAG = 'MQTT-999';
const TEST_SECRET = crypto.randomBytes(32).toString('hex');

function signCanonical(deviceId, timestamp, temp, activity, battery, rssi, secret) {
  const canonical = `${deviceId}:${timestamp}:${temp}:${activity}:${battery}:${rssi}`;
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

function cleanup() {
  db.prepare('DELETE FROM alerts WHERE cow_id = ?').run(TEST_COW_ID);
  db.prepare('DELETE FROM telemetry_records WHERE device_id IN (?, ?, ?)').run(TEST_DEVICE_ID, TEST_DEVICE_ID_2, TEST_DEVICE_ID_3);
  db.prepare('DELETE FROM security_audit_logs WHERE device_id IN (?, ?, ?)').run(TEST_DEVICE_ID, TEST_DEVICE_ID_2, TEST_DEVICE_ID_3);
  db.prepare('DELETE FROM devices WHERE device_id IN (?, ?, ?)').run(TEST_DEVICE_ID, TEST_DEVICE_ID_2, TEST_DEVICE_ID_3);
  db.prepare('DELETE FROM cows WHERE id = ?').run(TEST_COW_ID);
}

let passed = 0;
function check(name, fn) {
  fn();
  console.log(`  ✅ [PASSED] ${name}`);
  passed++;
}

try {
  cleanup();

  db.prepare(`
    INSERT INTO cows (id, tag_number, name, breed, barn_group, status, status_label, device_id, farm_id)
    VALUES (?, ?, 'نجمة اختبار MQTT', 'هولشتاين', 'حظيرة A', 'lactating', 'حلوب نشطة', ?, 'farm-default')
  `).run(TEST_COW_ID, TEST_TAG, TEST_DEVICE_ID);

  for (const devId of [TEST_DEVICE_ID, TEST_DEVICE_ID_2, TEST_DEVICE_ID_3]) {
    db.prepare(`
      INSERT INTO devices (id, device_id, secret_key, status, farm_id, cow_id)
      VALUES (?, ?, ?, 'offline', 'farm-default', ?)
    `).run(`dev-${devId}`, devId, TEST_SECRET, devId === TEST_DEVICE_ID ? TEST_COW_ID : null);
  }

  console.log('\n🧪 [MQTT & Dual-Temp Test Suite] Running Tests...\n');

  check('1. Rejects malformed JSON MQTT message', () => {
    const res = processMqttTelemetryMessage('{bad json', { topic: `bovimoove/collars/${TEST_DEVICE_ID}/telemetry` });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 400);
  });

  check('2. Rejects MQTT packet without valid HMAC signature', () => {
    const ts = new Date().toISOString();
    const res = processMqttTelemetryMessage(JSON.stringify({
      deviceId: TEST_DEVICE_ID_2,
      timestamp: ts,
      temperature: 38.7,
      ambientTemperature: 24.5,
      activityIndex: 110,
      battery: 92,
      rssi: -58,
      signature: '0'.repeat(64)
    }));
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 401);
  });

  check('3. Rejects out-of-bounds ambientTemperature (DS18B20)', () => {
    const ts = new Date().toISOString();
    const sig = signCanonical(TEST_DEVICE_ID_3, ts, 38.7, 110, 92, -58, TEST_SECRET);
    const res = processMqttTelemetryMessage(JSON.stringify({
      deviceId: TEST_DEVICE_ID_3,
      timestamp: ts,
      temperature: 38.7,
      ambientTemperature: 85.0,
      activityIndex: 110,
      battery: 92,
      rssi: -58,
      signature: sig
    }));
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 422);
  });

  const emitted = [];
  check('4. Ingests signed MQTT packet with MLX90614 + DS18B20 temperatures and broadcasts WS', () => {
    const ts = new Date().toISOString();
    const sig = signCanonical(TEST_DEVICE_ID, ts, 39.6, 130, 88, -61, TEST_SECRET);
    const res = processMqttTelemetryMessage(JSON.stringify({
      timestamp: ts,
      temperature: 39.6,
      ambientTemperature: 26.4,
      activityIndex: 130,
      battery: 88,
      rssi: -61,
      signature: sig
    }), {
      topic: `bovimoove/collars/${TEST_DEVICE_ID}/telemetry`,
      broadcast: (payload, farmId) => emitted.push({ payload, farmId })
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.cowAssigned, true);
    assert.strictEqual(res.decodedTelemetry.temperature, 39.6);
    assert.strictEqual(res.decodedTelemetry.ambientTemperature, 26.4);
    assert.strictEqual(res.decodedTelemetry.protocol, 'Wi-Fi/MQTT');
    assert.strictEqual(res.alertTriggered, 'fever');

    const cowRow = db.prepare('SELECT temperature, ambient_temperature FROM cows WHERE id = ?').get(TEST_COW_ID);
    assert.strictEqual(cowRow.temperature, 39.6);
    assert.strictEqual(cowRow.ambient_temperature, 26.4);

    const recRow = db.prepare('SELECT temperature, ambient_temperature FROM telemetry_records WHERE device_id = ? ORDER BY id DESC LIMIT 1').get(TEST_DEVICE_ID);
    assert.strictEqual(recRow.temperature, 39.6);
    assert.strictEqual(recRow.ambient_temperature, 26.4);

    const telemetryEvt = emitted.find(e => e.payload.event === 'TELEMETRY_UPDATE');
    assert.ok(telemetryEvt);
    assert.strictEqual(telemetryEvt.payload.data.ambientTemperature, 26.4);
  });

  console.log(`\n🏁 [MQTT Results] ${passed} passed, 0 failed.\n`);
} finally {
  cleanup();
}
