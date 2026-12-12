/**
 * 🩺 CowMonitor Complete End-to-End System Integration Audit
 * -----------------------------------------------------------
 * يفحص هذا الاختبار تكامل كافة طبقات النظام:
 * 1. قاعدة بيانات SQLite وضمان سلامة البيانات والعلاقات
 * 2. خادم Express 5 وكافة مسارات الـ API (Farm, Cows, Alerts, Devices, Telemetry, AI)
 * 3. خادم WebSockets وبث القياسات الحية
 * 4. محرك التنبؤ البيطري والفرز الذكي
 * 5. بوابات الاستقبال (Wi-Fi HMAC و LoRa Binary)
 */

process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = '1';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-at-least-32-chars-long';
process.env.FARM_SECRET_KEY = process.env.FARM_SECRET_KEY || '9f8e7d6c5b4a3928170f1e2d3c4b5a69788796a5b4c3d2e1f001122334455667';
process.env.LORA_GATEWAY_SECRET = process.env.LORA_GATEWAY_SECRET || '9f8e7d6c5b4a3928170f1e2d3c4b5a69788796a5b4c3d2e1f001122334455667';

import { WebSocket } from 'ws';
import crypto from 'crypto';

import db, { initDatabase } from '../database.js';
import { createAuthenticatedSession } from './helpers/session.js';

console.log('🐄 =================================================================');
console.log('🐄 [CowMonitor E2E Audit] بدء التدقيق الشامل لكامل طبقات المنظومة...');
console.log('🐄 =================================================================\n');

let passed = 0;
let failed = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`  ✅ [PASSED] ${testName}`);
    passed++;
  } else {
    console.error(`  ❌ [FAILED] ${testName}`);
    failed++;
  }
}

async function runFullAudit() {
  const TEST_PORT = 5098;
  const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
  const WS_URL = `ws://127.0.0.1:${TEST_PORT}/ws`;
  const SECRET_KEY = process.env.FARM_SECRET_KEY || '9f8e7d6c5b4a3928170f1e2d3c4b5a69788796a5b4c3d2e1f001122334455667';

  // 1. Initialize SQLite Database
  initDatabase();
  const cowCount = db.prepare('SELECT COUNT(*) as count FROM cows').get().count;
  assert(cowCount > 0, `قاعدة بيانات SQLite مهيأة وبها ${cowCount} أبقار مسجلة`);

  // 2. Setup Server and Authenticated Session
  const { server } = await import('../index.js');
  await new Promise(res => server.listen(TEST_PORT, '127.0.0.1', res));
  console.log(`  🌐 خادم التدقيق يعمل على ${BASE_URL}\n`);

  const authSession = await createAuthenticatedSession(BASE_URL, {
    email: 'admin@e2e.com',
    password: 'E2ESecurePassword123!',
    role: 'owner',
    farmId: 'farm-default'
  });
  const authHeaders = {
    'Cookie': authSession.cookie,
    'Origin': BASE_URL
  };

  // 3. Connect Authenticated WebSocket Client
  const wsMessagesReceived = [];
  const wsClient = new WebSocket(WS_URL, {
    headers: { 'Cookie': authSession.cookie }
  });
  try {
    await new Promise((resolve, reject) => {
      wsClient.on('open', resolve);
      wsClient.on('error', reject);
      wsClient.on('message', (data) => {
        wsMessagesReceived.push(JSON.parse(data.toString()));
      });
    });
    assert(wsClient.readyState === WebSocket.OPEN, 'اتصال قناة البث اللحظي (WebSocket) ناجح ونشط');

    // 4. Test REST Endpoints
    // A. Health check (Public)
    const healthRes = await fetch(`${BASE_URL}/api/health`).then(r => r.json());
    assert(healthRes.status === 'online', 'مسار فحص الحالة /api/health يعمل بنجاح');

    // B. Farm Stats (Protected)
    const statsRes = await fetch(`${BASE_URL}/api/farm/stats`, { headers: authHeaders }).then(r => r.json());
    assert(statsRes.success && statsRes.stats.totalCows > 0, `مسار إحصائيات المزرعة /api/farm/stats يجلب البيانات (إجمالي الأبقار: ${statsRes.stats?.totalCows})`);

    // C. Cows List & Details (Protected)
    const cowsRes = await fetch(`${BASE_URL}/api/cows`, { headers: authHeaders }).then(r => r.json());
    assert(cowsRes.success && cowsRes.cows.length > 0, `مسار قائمة الأبقار /api/cows يعمل (تم جلب ${cowsRes.cows?.length} بقرة)`);

    const firstCowId = cowsRes.cows[0].id;
    const singleCowRes = await fetch(`${BASE_URL}/api/cows/${firstCowId}`, { headers: authHeaders }).then(r => r.json());
    assert(singleCowRes.success && singleCowRes.cow.aiPredictions, 'مسار تفاصيل البقرة /api/cows/:id يدمج التحليل التنبؤي للذكاء الاصطناعي');

    // D. Alerts List (Protected)
    const alertsRes = await fetch(`${BASE_URL}/api/alerts`, { headers: authHeaders }).then(r => r.json());
    assert(alertsRes.success && Array.isArray(alertsRes.alerts), `مسار التنبيهات /api/alerts يعمل (تنبيهات نشطة: ${alertsRes.alerts?.length})`);

    // E. Devices Fleet (Protected)
    const devicesRes = await fetch(`${BASE_URL}/api/devices`, { headers: authHeaders }).then(r => r.json());
    assert(devicesRes.success && devicesRes.devices.length > 0, `مسار أسطول الأجهزة /api/devices يعمل (أجهزة مسجلة: ${devicesRes.devices?.length})`);

    // F. AI Herd Triage (Protected)
    const triageRes = await fetch(`${BASE_URL}/api/ai/herd-triage`, { headers: authHeaders }).then(r => r.json());
    assert(triageRes.success && triageRes.summary.totalCowsEvaluated > 0, 'مسار الفرز الذكي للقطيع /api/ai/herd-triage يصنف الحالات بدقة');

    // G. AI Model Metrics (Protected)
    const metricsRes = await fetch(`${BASE_URL}/api/ai/model-metrics`, { headers: authHeaders }).then(r => r.json());
    assert(metricsRes.success && metricsRes.models.length >= 4, 'مسار مقاييس النماذج /api/ai/model-metrics يوثق النماذج الأربعة');

    // 5. Test Wi-Fi HMAC-SHA256 Ingest & WebSockets Propagation
    const timestamp = new Date().toISOString();
    const temp = 38.7;
    const deviceId = 'ESP32-CM-9A4B';
    const deviceKey = db.prepare('SELECT secret_key FROM devices WHERE device_id = ?').get(deviceId)?.secret_key || SECRET_KEY;
    const sig = crypto.createHmac('sha256', deviceKey).update(`${deviceId}:${timestamp}:${temp}:115:490:94:-62`).digest('hex');

    const ingestRes = await fetch(`${BASE_URL}/api/telemetry/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sig },
      body: JSON.stringify({
        deviceId,
        temperature: temp,
        activityIndex: 115,
        ruminationMinutes: 490,
        battery: 94,
        rssi: -62,
        timestamp
      })
    }).then(r => r.json());
    assert(ingestRes.success === true, 'بوابة استقبال قياسات الواي فاي المشفرة (/api/telemetry/ingest) تقبل الحزم الموقعة');

    // 6. Test LoRa 12-Byte Binary Ingest (with HMAC verification)
    await new Promise(r => setTimeout(r, 50));
    const loraBuf = Buffer.alloc(12);
    loraBuf.writeUInt32LE(0x8B12, 0); // Collar ESP32-CM-8B12 (dedicated LoRa collar)
    loraBuf.writeUInt16LE(3860, 4); // 38.60°C
    loraBuf.writeUInt16LE(120, 6);  // Activity
    loraBuf.writeUInt16LE(480, 8);  // Rumination
    loraBuf.writeUInt8(90, 10);     // Battery
    loraBuf.writeUInt8(0, 11);      // Flags

    const loraTimestamp = new Date().toISOString();
    const loraHex = loraBuf.toString('hex');
    const loraSig = crypto.createHmac('sha256', process.env.LORA_GATEWAY_SECRET || SECRET_KEY).update(`ESP32-CM-8B12:${loraTimestamp}:38.6:120:480:90:-78`).digest('hex');

    const loraRes = await fetch(`${BASE_URL}/api/telemetry/lora-ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': loraSig },
      body: JSON.stringify({ payload_hex: loraHex, rssi: -78, timestamp: loraTimestamp })
    }).then(r => r.json());
    assert(loraRes.success === true, 'بوابة استقبال حزم LoRa الثنائية المدمجة (/api/telemetry/lora-ingest) تفكك الحزمة بنجاح');

    // Allow 300ms for WebSocket propagation
    await new Promise(r => setTimeout(r, 300));
    const hasTelemetryEvent = wsMessagesReceived.some(m => m.event === 'TELEMETRY_UPDATE');
    assert(hasTelemetryEvent, 'قناة WebSockets قامت بنقل تحديث القياسات الحيوية للواجهة فورياً');
  } finally {
    try { wsClient.close(); } catch {}
    server.close();
  }

  console.log(`\n=================================================================`);
  console.log(`🏁 [Audit Summary] إجمالي الفحوصات: ${passed + failed} | ناجح: ${passed} | فشل: ${failed}`);
  console.log(`=================================================================`);

  if (failed > 0) process.exit(1);
}

runFullAudit().catch(err => {
  console.error('Fatal audit error:', err);
  process.exit(1);
});
