/**
 * 🧪 CowMonitor Stage 2 Telemetry & Device Monitoring Test Suite
 * -------------------------------------------------------------
 * يختبر التحسينات المنفذة في المرحلة 2:
 * 1. قبول قراءات الأطواق غير المربوطة ببقرة (cow_id = NULL) دون خطأ 500.
 * 2. دالة processCowTelemetry تتعامل بنجاح مع طوق غير مربوط دون رمي استثناء.
 * 3. عمل محرك القواعد المشترك processCowTelemetry وتوليد تنبيه الحمى.
 * 4. عمل محرك القواعد المشترك وتوليد تنبيه الشبق.
 * 5. فحص الأجهزة المنقطعة (15 دقيقة) وتحويلها إلى offline وتوليد تنبيه "طوق منقطع".
 * 6. سياسة الاحتفاظ وحذف السجلات الأقدم من 90 يوماً.
 */

import assert from 'assert';
import db, { initDatabase } from '../database.js';
import { processCowTelemetry } from '../services/telemetryProcessor.js';
import { checkOfflineDevices, pruneStaleTelemetryRecords } from '../services/deviceMonitor.js';

initDatabase();

let passed = 0;
let failed = 0;

function it(desc, fn) {
  try {
    fn();
    console.log(`  ✅ [PASSED] ${desc}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ [FAILED] ${desc}`);
    console.error(`     Error: ${err.message}`);
    failed++;
  }
}

console.log('🧪 =================================================================');
console.log('🧪 [Stage 2 Test Suite] فحص معالجة القياسات، الأطواق، وسياسات المراقبة');
console.log('🧪 =================================================================\n');

// تهيئة أبقار تجريبية في قاعدة البيانات للاختبار
db.prepare("DELETE FROM cows WHERE id IN ('cow-stage2-fever', 'cow-stage2-estrus', 'cow-stage2-timeout')").run();
db.prepare("DELETE FROM devices WHERE id IN ('ESP32-TEST-UNASSIGNED', 'ESP32-UNBOUND-01', 'ESP32-FEVER-COLLAR', 'ESP32-ESTRUS-COLLAR', 'ESP32-TIMEOUT-DEVICE') OR device_id IN ('ESP32-TEST-UNASSIGNED', 'ESP32-UNBOUND-01', 'ESP32-FEVER-COLLAR', 'ESP32-ESTRUS-COLLAR', 'ESP32-TIMEOUT-DEVICE')").run();
db.prepare("DELETE FROM alerts WHERE cow_id IN ('cow-stage2-fever', 'cow-stage2-estrus', 'cow-stage2-timeout')").run();

db.prepare(`
  INSERT INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
  VALUES ('cow-stage2-fever', 'TAG-FEV-99', 'بقرة اختبار الحمى', 'هولشتاين', 'حظيرة الحليب (أ)', 'healthy', 'سليمة', 'farm-default')
`).run();

db.prepare(`
  INSERT INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
  VALUES ('cow-stage2-estrus', 'TAG-EST-99', 'بقرة اختبار الشبق', 'هولشتاين', 'حظيرة الحليب (أ)', 'healthy', 'سليمة', 'farm-default')
`).run();

db.prepare(`
  INSERT INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
  VALUES ('cow-stage2-timeout', 'TAG-TIM-99', 'بقرة اختبار الانقطاع', 'هولشتاين', 'حظيرة الحليب (أ)', 'healthy', 'سليمة', 'farm-default')
`).run();

// 1. اختبار الحقول وقاعدة البيانات: cow_id يقبل NULL
it('1. جدول telemetry_records يقبل cow_id = NULL للأطواق غير المربوطة', () => {
  const insertStmt = db.prepare(`
    INSERT INTO telemetry_records (cow_id, device_id, temperature, activity_index, rumination, battery, rssi, farm_id)
    VALUES (NULL, 'ESP32-TEST-UNASSIGNED', 38.5, 120, 400, 85, -70, 'farm-default')
  `);
  const res = insertStmt.run();
  assert.ok(res.lastInsertRowid, 'تم إدراج سجل القياس بقيمة cow_id = NULL بنجاح');

  const record = db.prepare('SELECT * FROM telemetry_records WHERE id = ?').get(res.lastInsertRowid);
  assert.strictEqual(record.cow_id, null, 'cow_id يجب أن يكون null في قاعدة البيانات');
});

// 2. اختبار معالجة القياسات لطوق غير مربوط
it('2. دالة processCowTelemetry تتعامل بنجاح مع طوق غير مربوط دون رمي استثناء', () => {
  const broadcasts = [];
  const mockBroadcast = (payload, targetFarmId) => broadcasts.push({ payload, targetFarmId });

  const result = processCowTelemetry({
    cow: null,
    deviceId: 'ESP32-UNBOUND-01',
    tempVal: 38.6,
    actVal: 150,
    rumVal: 450,
    batVal: 90,
    rssiVal: -65,
    _recordedAt: new Date().toISOString(),
    targetFarmId: 'farm-default',
    broadcast: mockBroadcast,
    networkMode: 'Wi-Fi'
  });

  assert.strictEqual(result.cowAssigned, false, 'يجب أن تُرجع الدالة cowAssigned: false');
  assert.strictEqual(broadcasts.length, 0, 'لا يجب إرسال تنبيهات صحية لبقرة غير موجودة');
});

// 3. اختبار محرك القواعد المشترك: توليد تنبيه الحمى
it('3. processCowTelemetry يولد تنبيه حمى فوري عند تجاوز العتبة', () => {
  const broadcasts = [];
  const mockBroadcast = (payload, targetFarmId) => broadcasts.push({ payload, targetFarmId });

  const cow = db.prepare('SELECT * FROM cows WHERE id = ?').get('cow-stage2-fever');

  const result = processCowTelemetry({
    cow,
    deviceId: 'ESP32-FEVER-COLLAR',
    tempVal: 40.5, // حرارة مرتفعة جداً
    actVal: 80,
    rumVal: 300,
    batVal: 75,
    rssiVal: -68,
    _recordedAt: new Date().toISOString(),
    targetFarmId: 'farm-default',
    broadcast: mockBroadcast,
    networkMode: 'LoRa'
  });

  assert.strictEqual(result.cowAssigned, true);
  assert.strictEqual(result.newStatus, 'treatment');
  assert.ok(result.triggeredAlert && result.triggeredAlert.type === 'fever', 'يجب توليد تنبيه من نوع fever');
  assert.ok(broadcasts.some(b => b.payload.event === 'NEW_ALERT'), 'يجب بث تنبيه NEW_ALERT عبر WebSocket');
});

// 4. اختبار محرك القواعد المشترك: توليد تنبيه الشبق بالحركة والحرارة فقط (بدون اجترار)
it('4. processCowTelemetry يولد تنبيه شبق عند طفرة الحركة حتى بدون قياس اجترار', () => {
  const broadcasts = [];
  const mockBroadcast = (payload, targetFarmId) => broadcasts.push({ payload, targetFarmId });

  const cow = db.prepare('SELECT * FROM cows WHERE id = ?').get('cow-stage2-estrus');

  const result = processCowTelemetry({
    cow,
    deviceId: 'ESP32-ESTRUS-COLLAR',
    tempVal: 38.7,
    actVal: 240, // حركة مرتفعة >= 210
    rumVal: null, // بدون اجترار
    batVal: 90,
    rssiVal: -60,
    _recordedAt: new Date().toISOString(),
    targetFarmId: 'farm-default',
    broadcast: mockBroadcast,
    networkMode: 'Wi-Fi'
  });

  assert.strictEqual(result.newStatus, 'estrus');
  assert.ok(result.triggeredAlert && result.triggeredAlert.type === 'estrus', 'يجب توليد تنبيه estrus');
});

// 5. اختبار الأجهزة المنقطعة (15 دقيقة) وتوليد تنبيه طوق منقطع
it('5. checkOfflineDevices يُحوّل الأجهزة الخاملة إلى offline وينشئ تنبيه طوق منقطع', () => {
  const broadcasts = [];
  const mockBroadcast = (payload, targetFarmId) => broadcasts.push({ payload, targetFarmId });

  // إعداد طوق خامل لم يرسل منذ 20 دقيقة مربوط بالبقرة التجريبية
  const oldTimestamp = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT OR REPLACE INTO devices (id, device_id, status, battery_level, last_seen, cow_id, farm_id, secret_key)
    VALUES ('ESP32-TIMEOUT-DEVICE', 'ESP32-TIMEOUT-DEVICE', 'online', 80, ?, 'cow-stage2-timeout', 'farm-default', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef')
  `).run(oldTimestamp);

  const offlineCount = checkOfflineDevices(mockBroadcast);
  assert.ok(offlineCount >= 1, 'يجب العثور على جهاز خامل واحد على الأقل');

  const updatedDev = db.prepare('SELECT * FROM devices WHERE id = ?').get('ESP32-TIMEOUT-DEVICE');
  assert.strictEqual(updatedDev.status, 'offline', 'حالة الجهاز يجب أن تتحول إلى offline');

  // التحقق من إنشاء تنبيه طوق منقطع
  const alertRow = db.prepare(`
    SELECT * FROM alerts 
    WHERE cow_id = 'cow-stage2-timeout' AND type = 'device_offline'
    ORDER BY created_at DESC LIMIT 1
  `).get();
  assert.ok(alertRow, 'يجب تسجيل تنبيه بانقطاع الطوق في جدول alerts');
  assert.ok(broadcasts.some(b => b.payload.event === 'DEVICE_OFFLINE'), 'يجب بث حدث DEVICE_OFFLINE');
});

// 6. سياسة الاحتفاظ: حذف السجلات الأقدم من 90 يوماً
it('6. pruneStaleTelemetryRecords يحذف سجلات القياسات الأقدم من 90 يوماً فقط', () => {
  const veryOldDate = new Date(Date.now() - 95 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO telemetry_records (device_id, temperature, recorded_at, farm_id)
    VALUES ('ESP32-OLD-DATA', 38.4, ?, 'farm-default')
  `).run(veryOldDate);

  const recentDate = new Date().toISOString();
  db.prepare(`
    INSERT INTO telemetry_records (device_id, temperature, recorded_at, farm_id)
    VALUES ('ESP32-RECENT-DATA', 38.5, ?, 'farm-default')
  `).run(recentDate);

  const pruned = pruneStaleTelemetryRecords();
  assert.ok(pruned >= 1, 'يجب حذف سجل واحد على الأقل من السجلات القديمة');

  const oldCheck = db.prepare("SELECT * FROM telemetry_records WHERE device_id = 'ESP32-OLD-DATA'").get();
  assert.strictEqual(oldCheck, undefined, 'السجل الأقدم من 90 يوماً يجب أن يُحذف');

  const recentCheck = db.prepare("SELECT * FROM telemetry_records WHERE device_id = 'ESP32-RECENT-DATA'").get();
  assert.ok(recentCheck, 'السجل الحديث يجب أن يبقى محفوظاً');
});

// تنظيف بيانات الاختبار
db.prepare("DELETE FROM cows WHERE id IN ('cow-stage2-fever', 'cow-stage2-estrus', 'cow-stage2-timeout')").run();
db.prepare("DELETE FROM devices WHERE id IN ('ESP32-TEST-UNASSIGNED', 'ESP32-UNBOUND-01', 'ESP32-FEVER-COLLAR', 'ESP32-ESTRUS-COLLAR', 'ESP32-TIMEOUT-DEVICE') OR device_id IN ('ESP32-TEST-UNASSIGNED', 'ESP32-UNBOUND-01', 'ESP32-FEVER-COLLAR', 'ESP32-ESTRUS-COLLAR', 'ESP32-TIMEOUT-DEVICE')").run();
db.prepare("DELETE FROM alerts WHERE cow_id IN ('cow-stage2-fever', 'cow-stage2-estrus', 'cow-stage2-timeout')").run();
db.prepare("DELETE FROM telemetry_records WHERE device_id IN ('ESP32-TEST-UNASSIGNED', 'ESP32-RECENT-DATA')").run();

console.log('\n=================================================================');
console.log(`🏁 [Stage 2 Summary] إجمالي الفحوصات: ${passed + failed} | ناجح: ${passed} | فشل: ${failed}`);
console.log('=================================================================\n');

if (failed > 0) {
  process.exit(1);
}
