/**
 * 🧪 CowMonitor Stage 6 Comprehensive Verification Test Suite
 * ============================================================
 * فحص وتدقيق شامل لجميع متطلبات المرحلة 6:
 * 1. بوابات القياسات (توقيع HMAC، رفض الحقول المعدلة، حقول ناقصة، طوق غير مربوط).
 * 2. الحماية والمصادقة (مسارات محمية، قفل الحساب، logout-all، عزل المزارع 404).
 * 3. مصفوفة الصلاحيات (RBAC: Farmer / Vet / Owner).
 * 4. قواعد الحمى عبر LoRa وتحديث الإعدادات الفعلي في قاعدة البيانات.
 * 5. حماية CSRF، عزل بث WebSockets، وحماية المالك الأخير وتشفير الرموز.
 */

process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = '1';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-at-least-32-chars-long';
process.env.FARM_SECRET_KEY = process.env.FARM_SECRET_KEY || '9f8e7d6c5b4a3928170f1e2d3c4b5a69788796a5b4c3d2e1f001122334455667';
process.env.LORA_GATEWAY_SECRET = process.env.LORA_GATEWAY_SECRET || '9f8e7d6c5b4a3928170f1e2d3c4b5a69788796a5b4c3d2e1f001122334455667';

import http from 'http';
import crypto from 'crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import { WebSocketServer, WebSocket } from 'ws';
import db, { initDatabase } from '../database.js';
import { createTelemetryRouter } from '../routes/telemetry.js';
import { createCowsRouter } from '../routes/cows.js';
import { createAlertsRouter } from '../routes/alerts.js';
import { createDevicesRouter } from '../routes/devices.js';
import { createFarmRouter } from '../routes/farm.js';
import { createAuthRouter } from '../routes/auth.js';
import { createEventsRouter } from '../routes/events.js';
import { requireAuth, requireFarmMember } from '../middleware/auth.js';
import { createCSRFProtection } from '../auth/csrf.js';
import { hashPassword } from '../auth/passwords.js';

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ [PASSED] ${message}`);
    passed++;
  } else {
    console.error(`  ❌ [FAILED] ${message}`);
    failed++;
    throw new Error(message);
  }
}

async function runStage6Tests() {
  console.log('\n=================================================================');
  console.log('🧪 [Stage 6 Comprehensive Test Suite] بدء الفحص الشامل للمرحلة 6');
  console.log('=================================================================\n');

  initDatabase();

  const TEST_PORT = 5119;
  const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
  const MASTER_SECRET = process.env.FARM_SECRET_KEY || '9f8e7d6c5b4a3928170f1e2d3c4b5a69788796a5b4c3d2e1f001122334455667';

  // Helper for Canonical HMAC-SHA256
  function computeHMAC(deviceId, timestamp, temp, act = 110, rum = 480, bat = 95, rssi = -60, secret = MASTER_SECRET) {
    const canonical = `${deviceId}:${timestamp}:${temp}:${act}:${rum}:${bat}:${rssi}`;
    return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
  }

  // 1. Setup Test App with WebSockets and all Routers
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(createCSRFProtection());

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  const clientsByFarm = new Map();
  server.on('upgrade', (request, socket, head) => {
    const cookieHeader = request.headers.cookie;
    if (!cookieHeader || !cookieHeader.includes('cowmonitor_session=')) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    const token = cookieHeader.split('cowmonitor_session=')[1].split(';')[0];
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const session = db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND revoked_at IS NULL').get(tokenHash);
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      ws.farmId = session.active_farm_id;
      if (!clientsByFarm.has(ws.farmId)) clientsByFarm.set(ws.farmId, new Set());
      clientsByFarm.get(ws.farmId).add(ws);
      ws.on('close', () => clientsByFarm.get(ws.farmId)?.delete(ws));
    });
  });

  const broadcastAlert = (data, farmId) => {
    const clients = clientsByFarm.get(farmId);
    if (clients) {
      const msg = JSON.stringify(data);
      for (const client of clients) {
        if (client.readyState === WebSocket.OPEN) client.send(msg);
      }
    }
  };

  // Mount routers
  app.use('/api/auth', createAuthRouter());
  app.use('/api/telemetry', createTelemetryRouter(broadcastAlert));
  app.use('/api/cows', requireAuth, requireFarmMember, createCowsRouter());
  app.use('/api/alerts', requireAuth, requireFarmMember, createAlertsRouter(broadcastAlert));
  app.use('/api/devices', requireAuth, requireFarmMember, createDevicesRouter());
  app.use('/api/farm', requireAuth, requireFarmMember, createFarmRouter());
  app.use('/api/events', requireAuth, requireFarmMember, createEventsRouter());

  await new Promise((resolve) => server.listen(TEST_PORT, resolve));

  try {
    // --- 1. فحوصات أمان بوابات القياسات (Telemetry Gateways) ---
    console.log('--- 1. فحوصات بوابات القياسات وتوقيع HMAC والحقول الناقصة ---');

    // 1.1 طلب غير موقّع على /ingest يعيد 401
    const unauthIngest = await fetch(`${BASE_URL}/api/telemetry/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: 'ESP32-S6-01', temperature: 38.6, timestamp: new Date().toISOString() })
    });
    assert(unauthIngest.status === 401, 'طلب غير موقّع على /api/telemetry/ingest يعيد 401 Unauthorized');

    // 1.2 طلب غير موقّع على /lora-ingest يعيد 401
    const unauthLora = await fetch(`${BASE_URL}/api/telemetry/lora-ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'ESP32-S6-LORA-UNAUTH',
        temperature: 38.60,
        timestamp: new Date().toISOString()
      })
    });
    assert(unauthLora.status === 401, 'طلب غير موقّع على /api/telemetry/lora-ingest يعيد 401 Unauthorized');

    // 1.3 توقيع بحقل معدّل (activityIndex تم التلاعب به) يعيد 401
    const tNow = new Date().toISOString();
    const legitimateSig = computeHMAC('ESP32-S6-TAMPER', tNow, 38.60, 100, 450, 90, -70);
    const tamperedRes = await fetch(`${BASE_URL}/api/telemetry/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': legitimateSig },
      body: JSON.stringify({
        deviceId: 'ESP32-S6-TAMPER',
        temperature: 38.60,
        activityIndex: 999, // معدّل بعد التوقيع
        ruminationMinutes: 450,
        battery: 90,
        rssi: -70,
        timestamp: tNow
      })
    });
    assert(tamperedRes.status === 401, 'توقيع بحقل معدّل (activityIndex تم التلاعب به) يعيد 401');

    // 1.4 حقل ناقص (غياب timestamp الإلزامي) يعيد 400
    const missingFieldRes = await fetch(`${BASE_URL}/api/telemetry/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'ESP32-S6-MISS',
        temperature: 38.60,
        activityIndex: 100
      })
    });
    assert(missingFieldRes.status === 400, 'طلب بحقل ناقص يعيد 400 Bad Request');

    // 1.5 طوق غير مربوط يُقبل دون خطأ 500
    const unmappedDevice = `ESP32-UNMAPPED-${Date.now().toString().slice(-4)}`;
    // الطوق يجب أن يكون مسجّلاً (له مفتاح) لكنه غير مربوط ببقرة
    const unmappedKey = crypto.randomBytes(32).toString('hex');
    db.prepare(`INSERT INTO devices (id, device_id, status, secret_key, farm_id) VALUES (?, ?, 'online', ?, 'farm-default')`)
      .run(`dev-${unmappedDevice}`, unmappedDevice, unmappedKey);
    const unmappedSig = computeHMAC(unmappedDevice, tNow, 38.60, 100, 450, 90, -70, unmappedKey);
    const unmappedRes = await fetch(`${BASE_URL}/api/telemetry/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': unmappedSig },
      body: JSON.stringify({
        deviceId: unmappedDevice,
        temperature: 38.60,
        activityIndex: 100,
        ruminationMinutes: 450,
        battery: 90,
        rssi: -70,
        timestamp: tNow
      })
    });
    const unmappedText = await unmappedRes.text();
    if (unmappedRes.status !== 200) {
      console.error('unmappedRes failed:', unmappedRes.status, unmappedText);
    }
    assert(unmappedRes.status === 200, 'طوق غير مربوط يُقبل بنجاح دون خطأ 500');

    // 1.6 تشغيل قواعد الحمى عبر LoRa ينشئ تنبيهاً فعلياً في جدول alerts
    // Binary LoRa Packet: 12 bytes
    const loraPayload = Buffer.alloc(12);
    loraPayload.writeUInt32LE(0xFEF0, 0); // deviceId -> ESP32-CM-FEF0
    loraPayload.writeUInt16LE(4050, 4);   // 40.50°C fever spike!
    loraPayload.writeUInt16LE(120, 6);    // activity 120
    loraPayload.writeUInt16LE(220, 8);    // rumination 220
    loraPayload.writeUInt8(88, 10);       // battery 88%
    loraPayload.writeUInt8(0, 11);        // flags

    const loraHex = loraPayload.toString('hex');
    const loraTimestamp = new Date().toISOString();
    const loraSig = crypto.createHmac('sha256', process.env.LORA_GATEWAY_SECRET || MASTER_SECRET).update(`${loraHex}:${loraTimestamp}`).digest('hex');

    // Insert cow and pair collar for this test
    db.prepare(`
      INSERT OR REPLACE INTO cows (id, tag_number, name, breed, status, status_label, farm_id, barn_group)
      VALUES ('cow-lora-fev', 'FEV-99', 'بقرة اختبار الحمى', 'هولشتاين', 'lactating', 'حلوب نشطة', 'farm-default', 'حظيرة الحليب (أ)')
    `).run();
    db.prepare(`
      INSERT OR REPLACE INTO devices (id, device_id, mac_address, status, cow_id, farm_id)
      VALUES ('dev-lora-fev', 'ESP32-CM-FEF0', 'AA:BB:CC:11:22:33', 'online', 'cow-lora-fev', 'farm-default')
      ON CONFLICT(device_id) DO UPDATE SET cow_id = 'cow-lora-fev'
    `).run();
    db.prepare(`
      UPDATE cows SET device_id = 'ESP32-CM-FEF0' WHERE id = 'cow-lora-fev'
    `).run();

    const loraRes = await fetch(`${BASE_URL}/api/telemetry/lora-ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': loraSig },
      body: JSON.stringify({
        payload_hex: loraHex,
        timestamp: loraTimestamp
      })
    });
    const loraResText = await loraRes.text();
    if (loraRes.status !== 200) {
      console.error('loraRes failed:', loraRes.status, loraResText);
    }
    assert(loraRes.status === 200, 'استقبال حزمة LoRa بنجاح');

    const feverAlert = db.prepare(`
      SELECT * FROM alerts WHERE cow_id = 'cow-lora-fev' AND type = 'fever' ORDER BY id DESC LIMIT 1
    `).get();
    assert(Boolean(feverAlert) && feverAlert.rule_version !== null, 'تشغيل قواعد الحمى عبر LoRa أنشأ تنبيهاً مسجلاً بإصداره في جدول alerts');

    // --- 2. فحوصات المسارات المحمية بلا كوكيز / توكن ---
    console.log('\n--- 2. فحوصات حماية المسارات برمز 401 عند غياب Cookie/Token ---');

    const protectedRoutes = [
      '/api/cows',
      '/api/alerts',
      '/api/devices',
      '/api/farm/settings',
      '/api/events'
    ];

    for (const route of protectedRoutes) {
      const res = await fetch(`${BASE_URL}${route}`, { method: 'GET' });
      assert(res.status === 401, `مسار محمي بلا Cookie/Token يعيد 401: ${route}`);
    }

    // --- 3. تهيئة مستخدمين بأدوار مختلفة وفحص مصفوفة الصلاحيات والحفظ الفعلي ---
    console.log('\n--- 3. فحوصات مصفوفة الصلاحيات (RBAC) والتعديل الفعلي للإعدادات ---');

    const testPassword = 'StrongPassword123!';
    const passwordHash = await hashPassword(testPassword);

    // Setup Farm S6 Alpha & Farm S6 Beta
    db.prepare("INSERT OR REPLACE INTO farms (id, name, location) VALUES ('farm-s6-alpha', 'مزرعة ألفا 6', 'الوسط')").run();
    db.prepare("INSERT OR REPLACE INTO farms (id, name, location) VALUES ('farm-s6-beta', 'مزرعة بيتا 6', 'الشمال')").run();

    db.prepare("INSERT OR REPLACE INTO users (id, email, password_hash, name) VALUES ('user-s6-owner', 'owner@s6.com', ?, 'مالك ألفا')").run(passwordHash);
    db.prepare("INSERT OR REPLACE INTO users (id, email, password_hash, name) VALUES ('user-s6-vet', 'vet@s6.com', ?, 'طبيب ألفا')").run(passwordHash);
    db.prepare("INSERT OR REPLACE INTO users (id, email, password_hash, name) VALUES ('user-s6-farmer', 'farmer@s6.com', ?, 'فلاح ألفا')").run(passwordHash);
    db.prepare("INSERT OR REPLACE INTO users (id, email, password_hash, name) VALUES ('user-s6-beta-owner', 'owner@s6beta.com', ?, 'مالك بيتا')").run(passwordHash);

    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('user-s6-owner', 'farm-s6-alpha', 'owner')").run();
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('user-s6-vet', 'farm-s6-alpha', 'vet')").run();
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('user-s6-farmer', 'farm-s6-alpha', 'farmer')").run();
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('user-s6-beta-owner', 'farm-s6-beta', 'owner')").run();

    // Helper for login
    async function loginUser(email, password = testPassword) {
      const res = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
        body: JSON.stringify({ email, password })
      });
      const cookie = res.headers.get('set-cookie')?.split(';')[0];
      return { status: res.status, cookie, json: await res.json() };
    }

    const ownerAuth = await loginUser('owner@s6.com');
    const vetAuth = await loginUser('vet@s6.com');
    const farmerAuth = await loginUser('farmer@s6.com');

    // 3.1 دور غير مصرح به (المزارع يحاول تعديل الإعدادات) -> 403
    const farmerPutSettings = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL, 'Cookie': farmerAuth.cookie },
      body: JSON.stringify({ farmName: 'تعديل غير مصرح', feverThreshold: 40.0 })
    });
    const farmerPutSettingsText = await farmerPutSettings.text();
    if (farmerPutSettings.status !== 403) {
      console.error('farmerPutSettings failed:', farmerPutSettings.status, farmerPutSettingsText);
    }
    assert(farmerPutSettings.status === 403, 'المزارع (farmer) ممنوع من تعديل الإعدادات ويحصل على 403 Forbidden');

    // 3.2 الطبيب ممنوع من تعديل إعدادات وعتبات المزرعة -> 403
    const vetPutSettings = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL, 'Cookie': vetAuth.cookie },
      body: JSON.stringify({ farmName: 'تعديل طبيب غير مصرح', feverThreshold: 40.0 })
    });
    assert(vetPutSettings.status === 403, 'الطبيب (vet) ممنوع من تعديل عتبات المزرعة ويحصل على 403 Forbidden');

    // 3.3 المالك مسموح له، وحفظ الإعدادات يغيّر القيم فعلياً في قاعدة البيانات
    const newFeverValue = 39.4;
    const newRuminationValue = 310;
    const ownerPutSettings = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL, 'Cookie': ownerAuth.cookie },
      body: JSON.stringify({
        farmName: 'مزرعة ألفا المحدثة',
        location: 'الموقع الجديد',
        feverThreshold: newFeverValue,
        ruminationMinThreshold: newRuminationValue
      })
    });
    assert(ownerPutSettings.status === 200, 'المالك (owner) ينجح في تحديث إعدادات المزرعة (200)');

    // Verify directly in DB
    const savedSettings = db.prepare('SELECT * FROM farm_settings WHERE farm_id = ?').get('farm-s6-alpha');
    assert(
      savedSettings && savedSettings.fever_threshold === newFeverValue && savedSettings.rumination_min_threshold === newRuminationValue,
      'حفظ الإعدادات يغيّر القيم فعلياً في قاعدة البيانات'
    );

    // --- 4. عزل المزارع ومنع تسريب الموارد (404 Not Found) ---
    console.log('\n--- 4. فحوصات عزل المزارع وإرجاع 404 لمنع استكشاف موارد مزرعة أخرى ---');

    // Create a cow in Farm Beta
    db.prepare(`
      INSERT OR REPLACE INTO cows (id, tag_number, name, breed, status, status_label, farm_id, barn_group)
      VALUES ('cow-s6-beta-only', 'BETA-909', 'بقرة بيتا السرية', 'مونتبليارد', 'lactating', 'حلوب نشطة', 'farm-s6-beta', 'حظيرة الحليب (أ)')
    `).run();

    // User from Farm Alpha tries to view cow from Farm Beta -> MUST BE 404
    const crossFarmGet = await fetch(`${BASE_URL}/api/cows/cow-s6-beta-only`, {
      headers: { 'Cookie': ownerAuth.cookie }
    });
    assert(crossFarmGet.status === 404, 'مستخدم مزرعة A لا يرى بقرة مزرعة B ويحصل على 404 Not Found');

    // User from Farm Alpha tries to delete cow from Farm Beta -> MUST BE 404
    const crossFarmDelete = await fetch(`${BASE_URL}/api/cows/cow-s6-beta-only`, {
      method: 'DELETE',
      headers: { 'Origin': BASE_URL, 'Cookie': ownerAuth.cookie }
    });
    assert(crossFarmDelete.status === 404, 'مستخدم مزرعة A لا يستطيع حذف بقرة مزرعة B ويحصل على 404 Not Found');

    // --- 5. حماية المالك الأخير وتشفير الرموز (Tokens) ---
    console.log('\n--- 5. حماية المالك الأخير، وتشفير التوكنات، وصلاحية الدعوات ---');

    // 5.1 لا يمكن خفض أو حذف آخر مالك في المزرعة
    const demoteOwner = await fetch(`${BASE_URL}/api/farm/members/user-s6-owner`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL, 'Cookie': ownerAuth.cookie },
      body: JSON.stringify({ role: 'farmer' })
    });
    assert(demoteOwner.status === 400, 'رفض تخفيض رتبة آخر مالك في المزرعة (400)');

    const deleteOwner = await fetch(`${BASE_URL}/api/farm/members/user-s6-owner`, {
      method: 'DELETE',
      headers: { 'Origin': BASE_URL, 'Cookie': ownerAuth.cookie }
    });
    assert(deleteOwner.status === 400, 'رفض حذف آخر مالك في المزرعة (400)');

    // 5.2 دعوة جديدة: التوكن مشفر (SHA-256) في جدول invitations
    const createInviteRes = await fetch(`${BASE_URL}/api/auth/farms/farm-s6-alpha/invitations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL, 'Cookie': ownerAuth.cookie },
      body: JSON.stringify({ email: 'newmember@s6.com', role: 'farmer' })
    });
    const inviteData = await createInviteRes.json();
    assert(createInviteRes.status === 201 && Boolean(inviteData.token), 'إنشاء دعوة جديدة بنجاح');

    // Verify token is NOT stored in plaintext in the DB
    const inviteInDb = db.prepare('SELECT token_hash FROM invitations WHERE email = ?').get('newmember@s6.com');
    assert(
      inviteInDb && inviteInDb.token_hash !== inviteData.token && inviteInDb.token_hash.length === 64,
      'رمز الدعوة (token) لا يظهر بنص صريح في قاعدة البيانات ومحفوظ كـ SHA-256 Hash'
    );

    // 5.3 دعوة منتهية لا تُقبل
    const expiredToken = crypto.randomBytes(32).toString('hex');
    const expiredHash = crypto.createHash('sha256').update(expiredToken).digest('hex');
    db.prepare(`
      INSERT OR REPLACE INTO invitations (id, farm_id, email, role, token_hash, invited_by, expires_at, created_at)
      VALUES ('inv-expired', 'farm-s6-alpha', 'expired@s6.com', 'farmer', ?, 'user-s6-owner', datetime('now', '-2 hours'), datetime('now', '-74 hours'))
    `).run(expiredHash);

    const expiredCheck = await fetch(`${BASE_URL}/api/auth/invitations/${expiredToken}`);
    assert(expiredCheck.status === 410 || expiredCheck.status === 400, 'دعوة منتهية الصلاحية تُرفض (410 Gone / 400 Bad Request)');

    // --- 6. فحص قفل الحساب بعد 5 محاولات فاشلة ورسالة الخطأ الموحدة ---
    console.log('\n--- 6. فحص قفل الحساب بعد 5 محاولات فاشلة ورسالة الخطأ الموحدة ---');
    const victimEmail = 'victim@s6.com';
    db.prepare("INSERT OR REPLACE INTO users (id, email, password_hash, name) VALUES ('user-victim', ?, ?, 'ضحية')").run(victimEmail, passwordHash);

    let uniformMsg = '';
    for (let attempt = 1; attempt <= 5; attempt++) {
      const failRes = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
        body: JSON.stringify({ email: victimEmail, password: 'WrongPassword999!' })
      });
      const failJson = await failRes.json();
      uniformMsg = failJson.error;
    }

    const lockedRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
      body: JSON.stringify({ email: victimEmail, password: testPassword }) // Even with right password
    });
    assert(lockedRes.status === 423, 'قفل الحساب بعد المحاولات الفاشلة الخمس (رمز الحالة 423 Locked)');

    // Non-existent user returns the exact same uniform error message
    const nonExistentRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
      body: JSON.stringify({ email: 'nonexistent-user-xyz@s6.com', password: 'AnyPassword123!' })
    });
    const nonExistentJson = await nonExistentRes.json();
    assert(nonExistentJson.error === uniformMsg, 'رسالة الخطأ موحدة تماماً لحماية سرية وجود الحسابات');

    // --- 7. فحص CSRF: طلب POST من Origin غريب يُرفض ---
    console.log('\n--- 7. فحص حماية CSRF ---');
    const evilCsrfRes = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://attacker-malicious-site.com',
        'Cookie': ownerAuth.cookie
      },
      body: JSON.stringify({ farmName: 'CSRF Attack' })
    });
    assert(evilCsrfRes.status === 403, 'حظر هجوم CSRF عند ورود ترويسة Origin غير مصرح بها (403 Forbidden)');

    // --- 8. تسجيل الخروج والإلغاء الفوري (logout-all) ---
    console.log('\n--- 8. فحص إلغاء جميع الجلسات (logout-all) ---');
    const logoutAllRes = await fetch(`${BASE_URL}/api/auth/logout-all`, {
      method: 'POST',
      headers: { 'Origin': BASE_URL, 'Cookie': ownerAuth.cookie }
    });
    assert(logoutAllRes.status === 200, 'نجاح تسجيل الخروج من كافة الجلسات (logout-all)');

    const postLogoutAllCheck = await fetch(`${BASE_URL}/api/cows`, {
      headers: { 'Cookie': ownerAuth.cookie }
    });
    assert(postLogoutAllCheck.status === 401, 'الجلسة أُلغيت فوراً ومحاولة الوصول بعدها تعيد 401 Unauthorized');

    // --- 9. عزل بث WebSocket بين المزارع ---
    console.log('\n--- 9. فحص عزل بث WebSockets بين المزارع ---');

    // Create fresh logins for Farm Alpha and Farm Beta
    const wsAlphaAuth = await loginUser('vet@s6.com');
    const wsBetaAuth = await loginUser('owner@s6beta.com');

    const wsAlpha = new WebSocket(`ws://localhost:${TEST_PORT}`, {
      headers: { 'Cookie': wsAlphaAuth.cookie }
    });
    const wsBeta = new WebSocket(`ws://localhost:${TEST_PORT}`, {
      headers: { 'Cookie': wsBetaAuth.cookie }
    });

    await Promise.all([
      new Promise((resolve) => wsAlpha.on('open', resolve)),
      new Promise((resolve) => wsBeta.on('open', resolve))
    ]);

    let alphaReceived = [];
    let betaReceived = [];

    wsAlpha.on('message', (data) => alphaReceived.push(JSON.parse(data.toString())));
    wsBeta.on('message', (data) => betaReceived.push(JSON.parse(data.toString())));

    // Broadcast an alert specifically for Farm Alpha
    broadcastAlert({ event: 'NEW_ALERT', cowId: 'cow-alpha-1', alertType: 'fever' }, 'farm-s6-alpha');

    await new Promise((r) => setTimeout(r, 100));

    assert(alphaReceived.length === 1 && alphaReceived[0].alertType === 'fever', 'مستخدم مزرعة Alpha استلم بث التنبيه الخاص بمزرعته');
    assert(betaReceived.length === 0, 'بث WebSocket لم يصل أبداً لمستخدم مزرعة Beta المعزولة');

    wsAlpha.close();
    wsBeta.close();

  } finally {
    server.close();
  }

  console.log('\n=================================================================');
  console.log(`🏁 [ملخص نتائج المرحلة 6]: ${passed} اختبار نجح | ${failed} اختبار فشل.`);
  console.log('=================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runStage6Tests().catch((err) => {
  console.error('Fatal Stage 6 Test Suite Failure:', err);
  process.exit(1);
});
