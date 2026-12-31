/**
 * اختبارات انحدار للثغرات والأخطاء التي أُصلحت في مراجعة الشيفرة.
 * كل اختبار هنا كان سيفشل على النسخة الأصلية من المشروع.
 * التشغيل: npm run test:regression
 */
import crypto from 'crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import db, { initDatabase } from '../database.js';
import { verifyTelemetryPacket } from '../middleware/security.js';
import { createAuthRouter, clearLoginRateLimits } from '../routes/auth.js';
import { hashPassword } from '../auth/passwords.js';
import { processCowTelemetry } from '../services/telemetryProcessor.js';
import { ingestTelemetryRecord } from '../services/telemetryIngest.js';

initDatabase();

let passed = 0;
let failed = 0;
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
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const hmac = (secret, str) => crypto.createHmac('sha256', secret).update(str).digest('hex');

function addDevice(deviceId, farmId = 'farm-default') {
  const secret = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO devices (id, device_id, secret_key, farm_id) VALUES (?, ?, ?, ?)")
    .run(`dev-${deviceId}`, deviceId, secret, farmId);
  return secret;
}

console.log('🧪 [Regression Suite] اختبارات انحدار لإصلاحات المراجعة\n');

// ───────────────────────────────────────────────────────────────
await testCase('R1. حقن bootId غير موقّع لا يتجاوز فحص التسلسل (Anti-Replay bypass)', async () => {
  const id = 'ESP32-REG-R1';
  const secret = addDevice(id);

  // حزمة شرعية موقّعة مع bootId
  let ts = new Date().toISOString();
  const sig1 = hmac(secret, `${id}:${ts}:38.6:100:90:-60:10:boot-A`);
  const r1 = verifyTelemetryPacket(
    { deviceId: id, temperature: 38.6, activityIndex: 100, battery: 90, rssi: -60, timestamp: ts, seq: 10, bootId: 'boot-A' },
    { clientIp: '10.0.0.1', clientSignature: sig1 }
  );
  assert(r1.ok, `الحزمة الشرعية يجب أن تُقبل: ${JSON.stringify(r1)}`);

  await sleep(1600);

  // مهاجم يعيد حزمة قديمة (seq=5) موقّعة بلا bootId ويضيف bootId مزيفاً ليبدو "إعادة إقلاع"
  ts = new Date().toISOString();
  const sigOld = hmac(secret, `${id}:${ts}:38.6:100:90:-60:5`);
  const r2 = verifyTelemetryPacket(
    { deviceId: id, temperature: 38.6, activityIndex: 100, battery: 90, rssi: -60, timestamp: ts, seq: 5, bootId: 'evil-boot' },
    { clientIp: '10.0.0.2', clientSignature: sigOld }
  );
  assert(!r2.ok && r2.status === 409, `كان يجب رفض الحزمة بـ 409، النتيجة: ${JSON.stringify(r2)}`);
  const row = db.prepare('SELECT last_seq, last_boot_id FROM devices WHERE device_id = ?').get(id);
  assert(row.last_seq === 10 && row.last_boot_id === 'boot-A', `لا يجوز أن تتغير حالة التسلسل: ${JSON.stringify(row)}`);
});

await testCase('R2. توقيع LoRa على payload_hex لا يثق بـ seq/bootId غير الموقّعة (منع تعطيل الطوق)', async () => {
  const id = 'ESP32-CM-AB12';
  addDevice(id);
  const gw = process.env.LORA_GATEWAY_SECRET;
  const ts = new Date().toISOString();
  const payloadHex = 'aabbccddeeff00112233aabb';
  const sig = hmac(gw, `${payloadHex}:${ts}`);
  const body = { deviceId: id, temperature: 38.5, activityIndex: 100, ruminationMinutes: 400, battery: 80, rssi: -70,
    timestamp: ts, payload_hex: payloadHex, seq: 4294967295, bootId: 'x' };
  const r = verifyTelemetryPacket(body, { clientIp: '10.0.0.3', clientSignature: sig, isLoraRoute: true });
  assert(r.ok, `يجب قبول الحزمة: ${JSON.stringify(r)}`);
  const row = db.prepare('SELECT last_seq FROM devices WHERE device_id = ?').get(id);
  assert(row.last_seq === null, `seq الموهوم لا يجوز أن يُسجَّل (كان سيقفل الطوق الحقيقي): ${row.last_seq}`);
  assert(body.seq === undefined, 'يجب حذف seq غير الموقّع من الحزمة');
});

await testCase('R3. بعد انتهاء القفل يبدأ عدّاد الفشل من الصفر (لا قفل فوري ثانٍ)', async () => {
  process.env.RATE_LIMIT_DISABLED = '1';
  clearLoginRateLimits();
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', createAuthRouter());
  const srv = await new Promise(res => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  try {
    const email = 'lock-reset@test.local';
    db.prepare('INSERT INTO users (id, email, name, password_hash, failed_attempts, locked_until) VALUES (?, ?, ?, ?, 5, ?)')
      .run('usr-lock-reset', email, 'T', await hashPassword('CorrectHorse-99'), new Date(Date.now() - 60000).toISOString());
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'wrong-password-1' })
    });
    assert(res.status === 401, `متوقع 401 وليس ${res.status}`);
    const u = db.prepare('SELECT failed_attempts, locked_until FROM users WHERE id = ?').get('usr-lock-reset');
    assert(u.failed_attempts === 1 && u.locked_until === null, `العدّاد يجب أن يبدأ من 1 بلا قفل: ${JSON.stringify(u)}`);
  } finally { srv.close(); }
});

await testCase('R4. حالة العلاج اليدوية لا تُصفَّر تلقائياً عند قراءة حرارة طبيعية', async () => {
  db.prepare(`INSERT INTO cows (id, tag_number, name, breed, barn_group, status, status_label, device_id, farm_id)
              VALUES ('cow-reg-r4', 'R4', 'اختبار', 'x', 'g', 'treatment', 'تحت العلاج البيطري', 'ESP32-REG-R4', 'farm-default')`).run();
  const cow = db.prepare("SELECT * FROM cows WHERE id = 'cow-reg-r4'").get();
  processCowTelemetry({ cow, deviceId: 'ESP32-REG-R4', tempVal: 38.5, rumVal: 450, actVal: 100, batVal: 90, rssiVal: -60,
    targetFarmId: 'farm-default', broadcast: null, networkMode: 'Wi-Fi' });
  const after = db.prepare("SELECT status FROM cows WHERE id = 'cow-reg-r4'").get();
  assert(after.status === 'treatment', `الحالة تغيّرت إلى ${after.status}`);
});

await testCase('R5. ربط القياسات بالبقرة يقتصر على مزرعة الطوق (لا تسرّب بين المزارع)', async () => {
  db.prepare("INSERT OR IGNORE INTO farms (id, name) VALUES ('farm-R5-A', 'A'), ('farm-R5-B', 'B')").run();
  addDevice('ESP32-REG-R5', 'farm-R5-A');
  // بقرتان بنفس device_id؛ نُدخل بقرة المزرعة الخاطئة (B) أولاً حتى يلتقطها أي بحث يتجاهل المزرعة. الطوق مسجّل للمزرعة A
  db.prepare(`INSERT INTO cows (id, tag_number, name, breed, barn_group, status_label, device_id, farm_id)
              VALUES ('cow-r5-b', '1', 'B', 'x', 'g', 'x', 'ESP32-REG-R5', 'farm-R5-B')`).run();
  db.prepare(`INSERT INTO cows (id, tag_number, name, breed, barn_group, status_label, device_id, farm_id)
              VALUES ('cow-r5-a', '1', 'A', 'x', 'g', 'x', 'ESP32-REG-R5', 'farm-R5-A')`).run();
  db.prepare("UPDATE devices SET farm_id = 'farm-R5-A' WHERE device_id = 'ESP32-REG-R5'").run();
  ingestTelemetryRecord({ deviceId: 'ESP32-REG-R5', temperature: 38.6, activityIndex: 90, battery: 80, rssi: -60,
    timestamp: new Date().toISOString() }, { broadcast: null });
  const rec = db.prepare("SELECT cow_id, farm_id FROM telemetry_records WHERE device_id = 'ESP32-REG-R5'").get();
  assert(rec.cow_id === 'cow-r5-a' && rec.farm_id === 'farm-R5-A', `سُجّلت القراءة على ${JSON.stringify(rec)}`);
});

await testCase('R6. المزارع (farmer) لا يقرأ مراجعات ولا يؤكد تنبيه Shadow Mode', async () => {
  const { createAlertsRouter } = await import('../routes/alerts.js');
  const { createAuthenticatedSession } = await import('./helpers/session.js');
  const { requireAuth, requireFarmMember } = await import('../middleware/auth.js');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', createAuthRouter());
  app.use('/api/alerts', requireAuth, requireFarmMember, createAlertsRouter(null));
  const srv = await new Promise(res => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    const shadowRes = db.prepare(`
      INSERT INTO alerts (cow_id, tag_number, cow_name, type, severity, title, description, farm_id, is_shadow)
      VALUES (NULL, 'S1', 'Shadow', 'fever', 'critical', '[Shadow] Test', 'desc', 'farm-default', 1)
    `).run();
    const shadowId = shadowRes.lastInsertRowid;
    const farmer = await createAuthenticatedSession(base, { role: 'farmer', farmId: 'farm-default' });
    const rReviews = await fetch(`${base}/api/alerts/${shadowId}/reviews`, { headers: { Cookie: farmer.cookie } });
    assert(rReviews.status === 404, `كان يجب إخفاء مراجعات Shadow بـ 404، النتيجة: ${rReviews.status}`);
    const rAck = await fetch(`${base}/api/alerts/${shadowId}/acknowledge`, {
      method: 'POST', headers: { Cookie: farmer.cookie, Origin: base }
    });
    assert(rAck.status === 404, `كان يجب رفض تأكيد تنبيه Shadow بـ 404، النتيجة: ${rAck.status}`);
    const rowAfter = db.prepare('SELECT acknowledged FROM alerts WHERE id = ?').get(shadowId);
    assert(rowAfter.acknowledged === 0, 'لا يجوز تغيير حالة تنبيه Shadow من قبل farmer');
  } finally { srv.close(); }
});

await testCase('R7. رمز إعادة تعيين كلمة المرور لا يُستهلك مرتين بالتوازي (TOCTOU)', async () => {
  process.env.RATE_LIMIT_DISABLED = '1';
  clearLoginRateLimits();
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', createAuthRouter());
  const srv = await new Promise(res => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    db.prepare('INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)')
      .run('usr-reset-r7', 'reset-r7@test.local', 'R7', await hashPassword('InitialStrong-11'));
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    db.prepare('INSERT INTO password_resets (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
      .run('rst-r7', 'usr-reset-r7', tokenHash, new Date(Date.now() + 3600 * 1000).toISOString());
    const callReset = (pw) => fetch(`${base}/api/auth/reset-password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawToken, newPassword: pw })
    });
    const [r1, r2] = await Promise.all([callReset('NewStrongPass-11'), callReset('NewStrongPass-22')]);
    const statuses = [r1.status, r2.status].sort();
    assert(statuses[0] === 200 && statuses[1] === 409, `يجب أن ينجح طلب واحد فقط ويُرفض الآخر بـ 409: ${statuses}`);
  } finally { srv.close(); }
});

await testCase('R8. رسالة MQTT غير موثّقة لا تحجب الطوق الشرعي (No pre-auth poisoning)', async () => {
  const { processMqttTelemetryMessage } = await import('../services/mqttIngest.js');
  const id = 'ESP32-REG-R8';
  const secret = addDevice(id);
  const ts = new Date().toISOString();
  // رسالة مهاجم غير موقعة على MQTT
  const bad = processMqttTelemetryMessage(JSON.stringify({
    deviceId: id, timestamp: ts, temperature: 38.6, activityIndex: 100, battery: 90, rssi: -60, signature: '0'.repeat(64)
  }));
  assert(!bad.ok && bad.status === 401, `يجب رفض الرسالة المزيفة بـ 401: ${JSON.stringify(bad)}`);
  // رسالة الطوق الشرعية مباشرةً بعدها يجب أن تنجح
  const goodSig = hmac(secret, `${id}:${ts}:38.6:100:90:-60`);
  const good = processMqttTelemetryMessage(JSON.stringify({
    deviceId: id, timestamp: ts, temperature: 38.6, activityIndex: 100, battery: 90, rssi: -60, signature: goodSig
  }));
  assert(good.ok && good.status === 200, `لا يجوز أن تحجب الرسالة المزيفة الطوق الشرعي: ${JSON.stringify(good)}`);
});

console.log(`\n🏁 [Regression Results] ${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
