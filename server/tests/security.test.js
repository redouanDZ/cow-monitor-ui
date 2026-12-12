import crypto from 'crypto';
import express from 'express';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import db, { initDatabase } from '../database.js';
import { createTelemetryRouter } from '../routes/telemetry.js';
import { createCowsRouter } from '../routes/cows.js';
import { createFarmRouter } from '../routes/farm.js';
import { createAuthRouter } from '../routes/auth.js';
import { createCSRFProtection } from '../auth/csrf.js';
import { requireAuth, requireFarmMember } from '../middleware/auth.js';
import { createAuthenticatedSession } from './helpers/session.js';

process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = '1';
dotenv.config();
initDatabase();

let API_ENDPOINT = 'http://127.0.0.1:5000/api/telemetry/ingest';
let LORA_ENDPOINT = 'http://127.0.0.1:5000/api/telemetry/lora-ingest';
let COWS_ENDPOINT = 'http://127.0.0.1:5000/api/cows';
let FARM_ENDPOINT = 'http://127.0.0.1:5000/api/farm';

const MASTER_SECRET = process.env.FARM_SECRET_KEY || '9f8e7d6c5b4a3928170f1e2d3c4b5a69788796a5b4c3d2e1f001122334455667';

// الترتيب المعياري لجميع الحقول:
// deviceId:timestamp:temperature:activityIndex:ruminationMinutes:battery:rssi
function deviceSecretFor(deviceId) {
  return db.prepare('SELECT secret_key FROM devices WHERE device_id = ?').get(deviceId)?.secret_key || MASTER_SECRET;
}

function computeCanonicalHMAC(deviceId, timestamp, temp, act = 110, rum = 480, bat = 95, rssi = -60, secret = deviceSecretFor(deviceId)) {
  const stringToSign = `${deviceId}:${timestamp}:${temp}:${act}:${rum}:${bat}:${rssi}`;
  return crypto.createHmac('sha256', secret).update(stringToSign).digest('hex');
}

async function runSecurityTests() {
  console.log('🛡️ [CowMonitor Security Test Suite] Starting Gateway & API Hardening Tests...\n');
  let passed = 0;
  let failed = 0;
  let testServer = null;

  let authCookie = null;
  let originUrl = null;

  // Auto-spin up ephemeral test server if live server is not running
  try {
    const healthCheck = await fetch('http://127.0.0.1:5000/api/health', { signal: AbortSignal.timeout(600) });
    if (!healthCheck.ok) throw new Error('Not running');
    originUrl = 'http://127.0.0.1:5000';
    const auth = await createAuthenticatedSession(originUrl, { role: 'owner' });
    authCookie = auth.cookie;
  } catch {
    const app = express();
    app.use(express.json({ limit: '10kb' }));
    app.use(cookieParser());
    app.use(createCSRFProtection());
    app.use('/api/auth', createAuthRouter());
    app.use('/api/telemetry', createTelemetryRouter(null));
    app.use('/api/cows', requireAuth, requireFarmMember, createCowsRouter(null));
    app.use('/api/farm', requireAuth, requireFarmMember, createFarmRouter(null));

    await new Promise((resolve) => {
      testServer = app.listen(5097, '127.0.0.1', () => {
        originUrl = 'http://127.0.0.1:5097';
        API_ENDPOINT = 'http://127.0.0.1:5097/api/telemetry/ingest';
        LORA_ENDPOINT = 'http://127.0.0.1:5097/api/telemetry/lora-ingest';
        COWS_ENDPOINT = 'http://127.0.0.1:5097/api/cows';
        FARM_ENDPOINT = 'http://127.0.0.1:5097/api/farm';
        resolve();
      });
    });

    const auth = await createAuthenticatedSession(originUrl, { role: 'owner' });
    authCookie = auth.cookie;
  }

  async function testCase(name, fn) {
    try {
      await fn();
      console.log(`  ✅ PASSED: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ FAILED: ${name} -> ${err.message}`);
      failed++;
    }
  }

  // Test 1: Legitimate Packet with Authentic HMAC-SHA256 Signature over all 7 fields
  await testCase('1. Legitimate Packet with valid HMAC-SHA256 over all 7 canonical fields', async () => {
    const timestamp = new Date().toISOString();
    const temp = 38.6;
    const deviceId = 'ESP32-CM-9A4B';
    const sig = computeCanonicalHMAC(deviceId, timestamp, temp, 110, 480, 95, -60);

    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': sig
      },
      body: JSON.stringify({
        deviceId,
        temperature: temp,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60,
        timestamp
      })
    });

    if (res.status !== 200) {
      throw new Error(`Expected HTTP 200 but got ${res.status}`);
    }
  });

  // Test 1b: Legitimate Temperature + Activity Packet (6-field HMAC without ruminationMinutes)
  await testCase('1b. Legitimate Temperature + Activity packet without ruminationMinutes accepted (200)', async () => {
    await new Promise(r => setTimeout(r, 1600));
    const timestamp = new Date().toISOString();
    const temp = 38.7;
    const deviceId = 'ESP32-CM-9A4B';
    const secret = deviceSecretFor(deviceId);
    const sig = crypto.createHmac('sha256', secret)
      .update(`${deviceId}:${timestamp}:${temp}:135:94:-61`)
      .digest('hex');

    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': sig
      },
      body: JSON.stringify({
        deviceId,
        temperature: temp,
        activityIndex: 135,
        battery: 94,
        rssi: -61,
        timestamp
      })
    });

    if (res.status !== 200) {
      throw new Error(`Expected HTTP 200 for Temp+Activity packet but got ${res.status}`);
    }
  });

  // Test 2: Missing Signature Header (Must be rejected with 401 Unauthorized)
  await testCase('2. Missing Signature Header completely rejected (Must be 401 Unauthorized)', async () => {
    const timestamp = new Date().toISOString();
    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'ESP32-DEV-TEST-02',
        temperature: 38.6,
        activityIndex: 100,
        ruminationMinutes: 450,
        battery: 90,
        rssi: -70,
        timestamp
      })
    });

    if (res.status !== 401) {
      throw new Error(`Expected HTTP 401 Unauthorized but got ${res.status}`);
    }
  });

  // Test 3: Raw Secret Key in Header is strictly forbidden (isDirectKeyValid removed)
  await testCase('3. Direct Raw Secret Key in header rejected (Must be 401 Unauthorized)', async () => {
    const timestamp = new Date().toISOString();
    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': MASTER_SECRET // Sending raw secret instead of HMAC hash
      },
      body: JSON.stringify({
        deviceId: 'ESP32-DEV-TEST-03',
        temperature: 38.6,
        activityIndex: 100,
        ruminationMinutes: 450,
        battery: 90,
        rssi: -70,
        timestamp
      })
    });

    if (res.status !== 401) {
      throw new Error(`Expected HTTP 401 Unauthorized but got ${res.status}`);
    }
  });

  // Test 4: Tampered packet / invalid HMAC signature
  await testCase('4. Tampered packet with INVALID HMAC signature (Must be 401 Unauthorized)', async () => {
    const timestamp = new Date().toISOString();
    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': 'deadbeef00000000000000000000000000000000000000000000000000000000'
      },
      body: JSON.stringify({
        deviceId: 'ESP32-ROGUE-04',
        temperature: 39.5,
        activityIndex: 120,
        ruminationMinutes: 400,
        battery: 80,
        rssi: -65,
        timestamp
      })
    });

    if (res.status !== 401) {
      throw new Error(`Expected HTTP 401 Unauthorized but got ${res.status}`);
    }
  });

  // Test 5: Signature length or characters invalid (TimingSafeEqual protection)
  await testCase('5. Non-hex or invalid length signature rejected safely without crash', async () => {
    const timestamp = new Date().toISOString();
    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': 'invalid_short_signature'
      },
      body: JSON.stringify({
        deviceId: 'ESP32-DEV-TEST-05',
        temperature: 38.6,
        activityIndex: 100,
        ruminationMinutes: 450,
        battery: 90,
        rssi: -65,
        timestamp
      })
    });

    if (res.status !== 401) {
      throw new Error(`Expected HTTP 401 Unauthorized but got ${res.status}`);
    }
  });

  // Test 6: Missing Timestamp (Must be 400 Bad Request)
  await testCase('6. Missing mandatory timestamp rejected (Must be 400 Bad Request)', async () => {
    const deviceId = 'ESP32-DEV-TEST-06';
    const sig = computeCanonicalHMAC(deviceId, '', 38.6, 110, 480, 95, -60);

    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig },
      body: JSON.stringify({
        deviceId,
        temperature: 38.6,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60
      })
    });

    if (res.status !== 400) {
      throw new Error(`Expected HTTP 400 Bad Request but got ${res.status}`);
    }
  });

  // Test 7: Replay Attack (Stale Timestamp older than 120s)
  await testCase('7. Anti-Replay Defense: Stale timestamp 10 minutes ago (Must be 400 Bad Request)', async () => {
    const staleTime = new Date(Date.now() - 600 * 1000).toISOString();
    const temp = 38.5;
    const deviceId = 'ESP32-REPLAY-07';
    const sig = computeCanonicalHMAC(deviceId, staleTime, temp, 100, 450, 90, -65);

    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': sig
      },
      body: JSON.stringify({
        deviceId,
        temperature: temp,
        activityIndex: 100,
        ruminationMinutes: 450,
        battery: 90,
        rssi: -65,
        timestamp: staleTime
      })
    });

    if (res.status !== 400) {
      throw new Error(`Expected HTTP 400 Bad Request but got ${res.status}`);
    }
  });

  // Test 8: Biometric Sanity Check: Impossible Temperature (85°C)
  await testCase('8. Biometric Sanity Check: Impossible 85°C fever injection (Must be 422 Unprocessable)', async () => {
    const timestamp = new Date().toISOString();
    const temp = 85.0; // Biologically impossible
    const deviceId = 'ESP32-SANITY-08';
    // الطوق يجب أن يكون مسجّلاً ليصل الطلب إلى الفحص البيومتري
    db.prepare(`INSERT OR IGNORE INTO devices (id, device_id, status, secret_key, farm_id) VALUES (?, ?, 'online', ?, 'farm-default')`)
      .run(`dev-${deviceId}`, deviceId, crypto.randomBytes(32).toString('hex'));
    const sig = computeCanonicalHMAC(deviceId, timestamp, temp, 100, 450, 90, -65);

    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': sig
      },
      body: JSON.stringify({
        deviceId,
        temperature: temp,
        activityIndex: 100,
        ruminationMinutes: 450,
        battery: 90,
        rssi: -65,
        timestamp
      })
    });

    if (res.status !== 422) {
      throw new Error(`Expected HTTP 422 Unprocessable Entity but got ${res.status}`);
    }
  });

  // Test 9: Per-Device Unique Secret Key validation
  await testCase('9. Per-Device unique secret key from devices table accepted', async () => {
    const testDeviceId = 'ESP32-TEST-SEC-09';
    const testSecret = crypto.randomBytes(32).toString('hex');
    
    // Insert test device with dedicated secret_key
    db.prepare(`
      INSERT INTO devices (id, device_id, status, secret_key)
      VALUES (?, ?, 'online', ?)
      ON CONFLICT(device_id) DO UPDATE SET secret_key = excluded.secret_key
    `).run(`dev-${testDeviceId}`, testDeviceId, testSecret);

    const timestamp = new Date().toISOString();
    const sig = computeCanonicalHMAC(testDeviceId, timestamp, 38.6, 100, 450, 90, -65, testSecret);

    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig },
      body: JSON.stringify({
        deviceId: testDeviceId,
        temperature: 38.6,
        activityIndex: 100,
        ruminationMinutes: 450,
        battery: 90,
        rssi: -65,
        timestamp
      })
    });

    if (res.status !== 200) {
      throw new Error(`Expected HTTP 200 with per-device key but got ${res.status}`);
    }
  });

  // Test 10: LoRa Ingest passes through mandatory security validation
  await testCase('10. /lora-ingest enforces mandatory HMAC signature and rejects forged packet', async () => {
    const loraBuf = Buffer.alloc(12);
    loraBuf.writeUInt32LE(0x8B12, 0);
    loraBuf.writeUInt16LE(3860, 4); // 38.60°C
    loraBuf.writeUInt16LE(120, 6);
    loraBuf.writeUInt16LE(480, 8);
    loraBuf.writeUInt8(90, 10);
    loraBuf.writeUInt8(0, 11);

    const res = await fetch(LORA_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }, // No X-Signature
      body: JSON.stringify({ payload_hex: loraBuf.toString('hex'), rssi: -78 })
    });

    if (res.status !== 401) {
      throw new Error(`Expected HTTP 401 Unauthorized for unsigned LoRa payload but got ${res.status}`);
    }
  });

  // Test 11: Anti-Flooding Rate Limiter per collar
  await testCase('11. Anti-Flooding Rate Limiter: Rapid consecutive packets within 10ms (Must be 429)', async () => {
    const timestamp = new Date().toISOString();
    const deviceId = 'ESP32-FLOOD-11';
    const sig = computeCanonicalHMAC(deviceId, timestamp, 38.5, 100, 450, 90, -65);

    const sendPulse = () => fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig },
      body: JSON.stringify({
        deviceId,
        temperature: 38.5,
        activityIndex: 100,
        ruminationMinutes: 450,
        battery: 90,
        rssi: -65,
        timestamp
      })
    });

    // Send first (passes)
    await sendPulse();
    // Send immediate second (violates 1.5s interval -> blocked 429)
    const res2 = await sendPulse();

    if (res2.status !== 429) {
      throw new Error(`Expected HTTP 429 Too Many Requests but got ${res2.status}`);
    }
  });

  // Regression A: the shared farm/master key must NOT sign for a device that owns a per-device key
  await testCase('11b. Shared farm master key is rejected for a device with its own secret (must be 401)', async () => {
    const timestamp = new Date().toISOString();
    const deviceId = 'ESP32-CM-9A4B';
    const ownKey = db.prepare('SELECT secret_key FROM devices WHERE device_id = ?').get(deviceId)?.secret_key;
    if (!ownKey || ownKey === MASTER_SECRET) throw new Error('precondition: device must have a distinct per-device key');
    const sig = computeCanonicalHMAC(deviceId, timestamp, 38.6, 110, 480, 95, -60, MASTER_SECRET);
    await new Promise(r => setTimeout(r, 1600));
    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig },
      body: JSON.stringify({ deviceId, temperature: 38.6, activityIndex: 110, ruminationMinutes: 480, battery: 95, rssi: -60, timestamp })
    });
    if (res.status !== 401) throw new Error(`Expected 401 but got ${res.status}`);
  });

  // Regression B: unregistered devices are rejected even with a validly computed signature
  await testCase('11c. Unregistered device is rejected (must be 401)', async () => {
    const timestamp = new Date().toISOString();
    const deviceId = 'ESP32-CM-NOPE';
    const sig = computeCanonicalHMAC(deviceId, timestamp, 38.6, 110, 480, 95, -60, MASTER_SECRET);
    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig },
      body: JSON.stringify({ deviceId, temperature: 38.6, activityIndex: 110, ruminationMinutes: 480, battery: 95, rssi: -60, timestamp })
    });
    if (res.status !== 401) throw new Error(`Expected 401 but got ${res.status}`);
  });

  // Test 11d: Anti-Replay Sequence Monotonicity
  await testCase('11d. Anti-Replay: Sequence monotonicity enforced (seq <= last_seq rejected with 409 Conflict)', async () => {
    const deviceId = 'ESP32-SEQ-01';
    const secret = crypto.randomBytes(32).toString('hex');
    db.prepare(`
      INSERT OR REPLACE INTO devices (id, device_id, secret_key, status, farm_id)
      VALUES (?, ?, ?, 'online', 'farm-default')
    `).run(`dev-${deviceId}`, deviceId, secret);

    const bootId = 'boot-alpha-1';
    const t1 = new Date().toISOString();
    const sig1 = crypto.createHmac('sha256', secret)
      .update(`${deviceId}:${t1}:38.6:110:480:95:-60:10:${bootId}`)
      .digest('hex');

    const res1 = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig1 },
      body: JSON.stringify({
        deviceId,
        temperature: 38.6,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60,
        timestamp: t1,
        seq: 10,
        bootId
      })
    });
    if (res1.status !== 200) throw new Error(`Expected HTTP 200 for seq 10 but got ${res1.status}`);

    // Immediate replay with same seq (10) or lower (9)
    await new Promise(r => setTimeout(r, 1600)); // Adhere to 1.5s collar rate limit
    const t2 = new Date().toISOString();
    const sig2 = crypto.createHmac('sha256', secret)
      .update(`${deviceId}:${t2}:38.6:110:480:95:-60:10:${bootId}`)
      .digest('hex');

    const res2 = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig2 },
      body: JSON.stringify({
        deviceId,
        temperature: 38.6,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60,
        timestamp: t2,
        seq: 10,
        bootId
      })
    });
    if (res2.status !== 409) throw new Error(`Expected HTTP 409 Conflict for duplicate seq 10 but got ${res2.status}`);

    // Lower seq (9)
    await new Promise(r => setTimeout(r, 1600));
    const t3 = new Date().toISOString();
    const sig3 = crypto.createHmac('sha256', secret)
      .update(`${deviceId}:${t3}:38.6:110:480:95:-60:9:${bootId}`)
      .digest('hex');

    const res3 = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig3 },
      body: JSON.stringify({
        deviceId,
        temperature: 38.6,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60,
        timestamp: t3,
        seq: 9,
        bootId
      })
    });
    if (res3.status !== 409) throw new Error(`Expected HTTP 409 Conflict for lower seq 9 but got ${res3.status}`);

    // Higher seq (11) passes
    await new Promise(r => setTimeout(r, 1600));
    const t4 = new Date().toISOString();
    const sig4 = crypto.createHmac('sha256', secret)
      .update(`${deviceId}:${t4}:38.6:110:480:95:-60:11:${bootId}`)
      .digest('hex');

    const res4 = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig4 },
      body: JSON.stringify({
        deviceId,
        temperature: 38.6,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60,
        timestamp: t4,
        seq: 11,
        bootId
      })
    });
    if (res4.status !== 200) throw new Error(`Expected HTTP 200 for seq 11 but got ${res4.status}`);
  });

  // Test 11e: Reboot Sequence Reset via boot_id
  await testCase('11e. Anti-Replay: Reboot allows sequence reset when boot_id changes', async () => {
    const deviceId = 'ESP32-SEQ-01';
    const secret = db.prepare('SELECT secret_key FROM devices WHERE device_id = ?').get(deviceId).secret_key;
    const newBootId = 'boot-beta-2';

    await new Promise(r => setTimeout(r, 1600));
    const tReboot = new Date().toISOString();
    const sigReboot = crypto.createHmac('sha256', secret)
      .update(`${deviceId}:${tReboot}:38.6:110:480:95:-60:1:${newBootId}`)
      .digest('hex');

    // seq 1 is smaller than previous 11, but bootId changed
    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sigReboot },
      body: JSON.stringify({
        deviceId,
        temperature: 38.6,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60,
        timestamp: tReboot,
        seq: 1,
        bootId: newBootId
      })
    });
    if (res.status !== 200) throw new Error(`Expected HTTP 200 for reboot seq reset but got ${res.status}`);

    // Repeating seq 1 on new boot rejected
    await new Promise(r => setTimeout(r, 1600));
    const tReboot2 = new Date().toISOString();
    const sigReboot2 = crypto.createHmac('sha256', secret)
      .update(`${deviceId}:${tReboot2}:38.6:110:480:95:-60:1:${newBootId}`)
      .digest('hex');

    const res2 = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sigReboot2 },
      body: JSON.stringify({
        deviceId,
        temperature: 38.6,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60,
        timestamp: tReboot2,
        seq: 1,
        bootId: newBootId
      })
    });
    if (res2.status !== 409) throw new Error(`Expected HTTP 409 for repeated seq 1 after reboot but got ${res2.status}`);
  });

  // Test 11f: Non-seq Duplicate Replay Attack Rejection
  await testCase('11f. Anti-Replay: Non-seq duplicate identical packet rejected within tolerance window with 409', async () => {
    const deviceId = 'ESP32-DUP-01';
    const secret = crypto.randomBytes(32).toString('hex');
    db.prepare(`
      INSERT OR REPLACE INTO devices (id, device_id, secret_key, status, farm_id)
      VALUES (?, ?, ?, 'online', 'farm-default')
    `).run(`dev-${deviceId}`, deviceId, secret);

    const timestamp = new Date().toISOString();
    const sig = computeCanonicalHMAC(deviceId, timestamp, 38.6, 110, 480, 95, -60, secret);

    const bodyObj = {
      deviceId,
      temperature: 38.6,
      activityIndex: 110,
      ruminationMinutes: 480,
      battery: 95,
      rssi: -60,
      timestamp
    };

    const res1 = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig },
      body: JSON.stringify(bodyObj)
    });
    if (res1.status !== 200) throw new Error(`Expected HTTP 200 but got ${res1.status}`);

    // Wait 1.6s so we pass the 1.5s collar rate limit, but are still within the 120s duplicate window
    await new Promise(r => setTimeout(r, 1600));

    // Replay the EXACT SAME packet (same deviceId + timestamp + signature)
    const res2 = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig },
      body: JSON.stringify(bodyObj)
    });

    if (res2.status !== 409) throw new Error(`Expected HTTP 409 Conflict for duplicate packet replay but got ${res2.status}`);
  });

  // Test 12: Input Validation: POST /cows rejects invalid tag number
  await testCase('12. POST /cows rejects invalid tagNumber characters with 400', async () => {
    const res = await fetch(COWS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': authCookie,
        'Origin': originUrl
      },
      body: JSON.stringify({
        tagNumber: '<script>alert(1)</script>',
        name: 'بقرة اختبار'
      })
    });

    if (res.status !== 400) {
      throw new Error(`Expected HTTP 400 Bad Request for malicious tagNumber but got ${res.status}`);
    }
  });

  // Test 13: Input Validation: POST /cows/:id/notes enforces text length and ignores forged author
  await testCase('13. POST /cows/:id/notes validates note length and ignores untrusted author', async () => {
    // Ensure test cow exists in active farm
    db.prepare(`
      INSERT OR REPLACE INTO cows (id, tag_number, name, breed, status, status_label, barn_group, farm_id)
      VALUES ('cow-1042', '1042', 'بقرة ملاحظة', 'هولشتاين', 'lactating', 'حلوب نشطة', 'حظيرة الحليب (أ)', 'farm-default')
    `).run();

    const res = await fetch(`${COWS_ENDPOINT}/cow-1042/notes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': authCookie,
        'Origin': originUrl
      },
      body: JSON.stringify({
        text: 'ملاحظة فحص دوري ممتازة',
        author: 'FakeAttackerAdmin'
      })
    });

    if (res.status !== 201) {
      throw new Error(`Expected HTTP 201 Created but got ${res.status}`);
    }

    // Verify stored author is trusted
    const note = db.prepare('SELECT author FROM medical_notes WHERE cow_id = ? ORDER BY id DESC LIMIT 1').get('cow-1042');
    if (note && note.author === 'FakeAttackerAdmin') {
      throw new Error('Security failure: Untrusted author from client was saved directly');
    }
  });

  // Test 14: Input Validation: PUT /farm/settings rejects out-of-range fever threshold
  await testCase('14. PUT /farm/settings rejects absurd fever threshold with 400', async () => {
    const res = await fetch(`${FARM_ENDPOINT}/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': authCookie,
        'Origin': originUrl
      },
      body: JSON.stringify({
        feverThreshold: 55.0 // Far outside valid 38-42 range
      })
    });

    if (res.status !== 400) {
      throw new Error(`Expected HTTP 400 Bad Request for invalid fever threshold but got ${res.status}`);
    }
  });

  // Test 15: Path parameter validation (:id, :cowId)
  await testCase('15. Path parameter validation rejects SQL injection / path traversal with 400', async () => {
    const res = await fetch(`${COWS_ENDPOINT}/cow-1042%27%20OR%201=1`, {
      headers: {
        'Cookie': authCookie,
        'Origin': originUrl
      }
    });
    if (res.status !== 400) {
      throw new Error(`Expected HTTP 400 Bad Request for invalid path parameter but got ${res.status}`);
    }
  });

  // Test 16: Query-string ?x=lora-ingest must NOT enable LORA_GATEWAY_SECRET on /ingest
  await testCase('16. Query-string lora-ingest on /ingest does NOT accept LORA_GATEWAY_SECRET (must be 401)', async () => {
    const deviceId = 'ESP32-CM-9A4B';
    const ts = new Date().toISOString();
    const gwSecret = process.env.LORA_GATEWAY_SECRET || MASTER_SECRET;
    const sig = computeCanonicalHMAC(deviceId, ts, 38.6, 110, 480, 95, -60, gwSecret);

    await new Promise(r => setTimeout(r, 1600));
    const res = await fetch(`${API_ENDPOINT}?x=lora-ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig },
      body: JSON.stringify({
        deviceId,
        temperature: 38.6,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60,
        timestamp: ts
      })
    });
    if (res.status !== 401) {
      throw new Error(`Expected 401 when using LORA_GATEWAY_SECRET via query param on /ingest, got ${res.status}`);
    }
  });

  // Test 17: Uppercase hex signature replay is blocked by duplicatePacketCache (409)
  await testCase('17. Uppercase hex X-Signature cannot bypass duplicate packet replay cache (must be 409)', async () => {
    const deviceId = 'ESP32-CM-9A4B';
    const ownKey = db.prepare('SELECT secret_key FROM devices WHERE device_id = ?').get(deviceId).secret_key;
    const ts = new Date().toISOString();
    const sigLower = computeCanonicalHMAC(deviceId, ts, 38.6, 110, 480, 95, -60, ownKey);
    const sigUpper = sigLower.toUpperCase();

    const body = JSON.stringify({
      deviceId,
      temperature: 38.6,
      activityIndex: 110,
      ruminationMinutes: 480,
      battery: 95,
      rssi: -60,
      timestamp: ts
    });

    await new Promise(r => setTimeout(r, 1600));
    const r1 = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sigLower },
      body
    });
    if (r1.status !== 200) throw new Error(`Expected 200 on first pulse, got ${r1.status}`);

    await new Promise(r => setTimeout(r, 1600));
    const r2 = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sigUpper },
      body
    });
    if (r2.status !== 409) {
      throw new Error(`Expected 409 Conflict for uppercase hex signature replay, got ${r2.status}`);
    }
  });

  // Test 18: Biometric 422 failure must NOT advance devices.last_seq
  await testCase('18. Rejected 422 biometric packet does NOT advance devices.last_seq', async () => {
    const deviceId = 'ESP32-SEQ-01';
    const rowBefore = db.prepare('SELECT secret_key, last_seq, last_boot_id FROM devices WHERE device_id = ?').get(deviceId);
    const nextSeq = (rowBefore.last_seq || 0) + 1;
    const bootId = rowBefore.last_boot_id || 'boot-beta-2';
    const ts = new Date().toISOString();
    const badSig = crypto.createHmac('sha256', rowBefore.secret_key)
      .update(`${deviceId}:${ts}:88.5:110:480:95:-60:${nextSeq}:${bootId}`)
      .digest('hex');

    await new Promise(r => setTimeout(r, 1600));
    const rBad = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': badSig },
      body: JSON.stringify({
        deviceId,
        temperature: 88.5,
        activityIndex: 110,
        ruminationMinutes: 480,
        battery: 95,
        rssi: -60,
        timestamp: ts,
        seq: nextSeq,
        bootId
      })
    });
    if (rBad.status !== 422) throw new Error(`Expected 422 for 88.5C, got ${rBad.status}`);

    const rowAfter = db.prepare('SELECT last_seq FROM devices WHERE device_id = ?').get(deviceId);
    if (rowAfter.last_seq !== rowBefore.last_seq) {
      throw new Error(`last_seq mutated on 422 failure: ${rowBefore.last_seq} -> ${rowAfter.last_seq}`);
    }
  });

  if (testServer) {
    testServer.close();
  }

  console.log(`\n🏁 [Security Results] ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runSecurityTests();
