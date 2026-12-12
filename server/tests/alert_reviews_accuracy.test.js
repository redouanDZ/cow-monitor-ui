/**
 * 🧪 CowMonitor Alert Reviews, Manual Events, Insemination & Accuracy Analytics Test Suite
 * ----------------------------------------------------------------------------------------
 * التحقق الشامل من المرحلة 1 والمرحلة 2:
 * 1. مراجعة التنبيهات من قبل الطبيب ورفض الفلاح
 * 2. احتساب زمن الاستجابة response_minutes والتعددية التاريخية للمراجعات
 * 3. تسجيل الأحداث الفائتة manual_events واحتساب detected_by_system التلقائي (نافذة ±24 ساعة)
 * 4. تسجيل التلقيحات وتأكيد الحمل
 * 5. حساب مقاييس الدقة والحساسية وفواصل ثقة Wilson 95% ومؤشر n < 20
 * 6. تصدير حزمة البيانات (Dataset CSV/JSON) بصلاحيات الطبيب والمدير
 * 7. التحقق من مسار /api/ai/model-metrics واستبدال الأرقام الثابتة بحالة قيد القياس
 */

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-at-least-32-chars-long';

import assert from 'assert';
import db, { initDatabase } from '../database.js';
import { hashPassword } from '../auth/passwords.js';
import { createAuthenticatedSession } from './helpers/session.js';

const { server } = await import('../index.js');

const PORT = 5055;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function runTests() {
  console.log('🧪 =================================================================');
  console.log('🧪 [Reviews & Accuracy Test Suite] بدء الفحوصات الشاملة للمرحلتين 1 و 2');
  console.log('🧪 =================================================================');

  initDatabase();

  await new Promise((resolve) => {
    server.listen(PORT, resolve);
  });

  try {
    // 1. Prepare Farm & Users (Admin, Vet, Farmer) and clear prior test runs for idempotency
    const testFarmId = 'farm-review-test';
    db.prepare('DELETE FROM alert_reviews WHERE farm_id = ?').run(testFarmId);
    db.prepare('DELETE FROM insemination_outcomes WHERE farm_id = ?').run(testFarmId);
    db.prepare('DELETE FROM manual_events WHERE farm_id = ?').run(testFarmId);
    db.prepare('DELETE FROM alerts WHERE farm_id = ?').run(testFarmId);
    db.prepare('DELETE FROM cows WHERE farm_id = ?').run(testFarmId);
    db.prepare("INSERT OR REPLACE INTO farms (id, name, location) VALUES (?, 'مزرعة الاختبار السريري', 'الواحة')").run(testFarmId);

    const vetHash = await hashPassword('VetSecure2026!');
    const farmerHash = await hashPassword('FarmerSecure2026!');
    const adminHash = await hashPassword('AdminSecure2026!');

    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, name, password_hash, is_system_admin, is_active)
      VALUES ('usr-test-vet', 'vet@review.com', 'د. سامي البيطري', ?, 0, 1)
    `).run(vetHash);
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('usr-test-vet', ?, 'vet') ON CONFLICT(user_id, farm_id) DO UPDATE SET role = 'vet'").run(testFarmId);

    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, name, password_hash, is_system_admin, is_active)
      VALUES ('usr-test-farmer', 'farmer@review.com', 'سالم المزارع', ?, 0, 1)
    `).run(farmerHash);
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('usr-test-farmer', ?, 'farmer') ON CONFLICT(user_id, farm_id) DO UPDATE SET role = 'farmer'").run(testFarmId);

    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, name, password_hash, is_system_admin, is_active)
      VALUES ('usr-test-admin', 'admin@review.com', 'المدير التنفيذي', ?, 1, 1)
    `).run(adminHash);
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('usr-test-admin', ?, 'owner') ON CONFLICT(user_id, farm_id) DO UPDATE SET role = 'owner'").run(testFarmId);

    // Authenticate Vet and Farmer via helper
    const vetSession = await createAuthenticatedSession(BASE_URL, {
      email: 'vet@review.com',
      password: 'VetSecure2026!',
      role: 'vet',
      farmId: testFarmId
    });
    const vetCookie = vetSession.cookie;
    assert(Boolean(vetCookie), 'نجاح تسجيل دخول الطبيب البيطري');

    const farmerSession = await createAuthenticatedSession(BASE_URL, {
      email: 'farmer@review.com',
      password: 'FarmerSecure2026!',
      role: 'farmer',
      farmId: testFarmId
    });
    const farmerCookie = farmerSession.cookie;
    assert(Boolean(farmerCookie), 'نجاح تسجيل دخول الفلاح');

    // Seed test cows and alerts
    db.prepare(`
      INSERT OR REPLACE INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
      VALUES ('cow-rev-1', 'TAG-901', 'جميلة', 'هولشتاين', 'حظيرة الحليب', 'treatment', 'حمى', ?)
    `).run(testFarmId);

    db.prepare(`
      INSERT OR REPLACE INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
      VALUES ('cow-rev-2', 'TAG-902', 'عروبة', 'هولشتاين', 'حظيرة الحليب', 'estrus', 'شبق', ?)
    `).run(testFarmId);

    const alertInsert = db.prepare(`
      INSERT INTO alerts (cow_id, tag_number, cow_name, type, severity, title, description, farm_id, rule_version, features_snapshot, created_at)
      VALUES ('cow-rev-1', 'TAG-901', 'جميلة', 'fever', 'critical', 'ارتفاع حرارة حاد', 'فحص أولي', ?, 'v2.1-composite-fever', '{"temperature":40.3,"threshold":39.3}', datetime('now', '-30 minutes'))
    `).run(testFarmId);
    const alertId = alertInsert.lastInsertRowid;

    // Helper fetch with Origin
    const apiFetch = (path, options = {}) => {
      const headers = {
        'Content-Type': 'application/json',
        'Origin': BASE_URL,
        ...(options.headers || {})
      };
      return fetch(`${BASE_URL}${path}`, { ...options, headers });
    };

    console.log('\n--- 1. فحص مراجعة التنبيهات من قبل الطبيب ومنع الفلاح ---');
    // Farmer tries to review alert -> must be 403 (Forbidden by role)
    const farmerReview = await apiFetch(`/api/alerts/${alertId}/review`, {
      method: 'POST',
      headers: { 'Cookie': farmerCookie },
      body: JSON.stringify({ verdict: 'confirmed', diagnosis: 'fever_other', notes: 'محاولة فلاح' })
    });
    const farmerRevJson = await farmerReview.json();
    assert(farmerReview.status === 403 && farmerRevJson.error.includes('فقط الطبيب'), 'الفلاح ممنوع من كتابة مراجعات التنبيهات (403)');
    console.log('  ✅ [PASSED] تم منع الفلاح بنجاح من تسجيل مراجعات التنبيهات');

    // Vet reviews alert -> 201
    const vetReview = await apiFetch(`/api/alerts/${alertId}/review`, {
      method: 'POST',
      headers: { 'Cookie': vetCookie },
      body: JSON.stringify({
        verdict: 'confirmed',
        diagnosis: 'mastitis',
        notes: 'التهاب ضرع سريري حاد مع استجابة للعلاج',
        severity_confirmed: 'critical'
      })
    });
    const vetRevJson = await vetReview.json();
    if (vetReview.status !== 201) {
      console.error('vetReview failed with status:', vetReview.status, vetRevJson);
    }
    assert(vetReview.status === 201 && vetRevJson.success, 'الطبيب يسجل مراجعة التنبيه بنجاح');
    assert(vetRevJson.review.reviewer === 'د. سامي البيطري', 'اسم المراجع مأخوذ من المستخدم المصادق وليس من الجسم');
    assert(
      vetRevJson.review.responseMinutes >= 28 && vetRevJson.review.responseMinutes <= 32,
      `تم احتساب زمن الاستجابة response_minutes بدقة UTC (${vetRevJson.review.responseMinutes} دقيقة)`
    );
    console.log(`  ✅ [PASSED] الطبيب سجل المراجعة بنجاح (زمن الاستجابة: ${vetRevJson.review.responseMinutes} دقيقة)`);

    // Vet re-reviews same alert (History preserved)
    const vetReview2 = await apiFetch(`/api/alerts/${alertId}/review`, {
      method: 'POST',
      headers: { 'Cookie': vetCookie },
      body: JSON.stringify({
        verdict: 'false_positive',
        diagnosis: 'other',
        notes: 'بعد الفحص المخبري تبين ارتفاع مؤقت بسبب حرارة الشمس'
      })
    });
    assert(vetReview2.status === 201, 'السماح بمراجعة ثانية للتنبيه مع حفظ السجل الكامل');

    // Verify GET /api/alerts returns latestReview
    const alertsGet = await apiFetch(`/api/alerts?status=reviewed`, {
      headers: { 'Cookie': vetCookie }
    });
    const alertsData = await alertsGet.json();
    const targetedAlert = alertsData.alerts.find(a => a.id === alertId);
    assert(targetedAlert && targetedAlert.latestReview.verdict === 'false_positive', 'الاستعلام يُرجع المراجعة الأحدث المعتمدة');
    assert(targetedAlert.ruleVersion === 'v2.1-composite-fever', 'إرجاع إصدار القاعدة ruleVersion');
    assert(targetedAlert.featuresSnapshot?.temperature === 40.3, 'إرجاع لقطة القياسات featuresSnapshot');
    console.log('  ✅ [PASSED] جلب التنبيهات مع المراجعة الأحدث و featuresSnapshot بنجاح');

    console.log('\n--- 2. فحص تسجيل الأحداث الفائتة manual_events واحتساب detected_by_system ---');
    // A. Manual event with NO matching alert -> detected_by_system = 0 (Missed event / FN)
    const eventMissed = await apiFetch(`/api/events`, {
      method: 'POST',
      headers: { 'Cookie': vetCookie },
      body: JSON.stringify({
        cowId: 'cow-rev-2',
        eventType: 'lameness',
        occurredAt: new Date().toISOString(),
        notes: 'عرج في القائمة الخلفية اليسرى لم يرصده الطوق'
      })
    });
    const missedJson = await eventMissed.json();
    assert(eventMissed.status === 201 && missedJson.event.detectedBySystem === false, 'حدث فائت لم يرصده النظام (detected_by_system = 0)');
    console.log('  ✅ [PASSED] تسجيل حدث فائت لم يرصده النظام بنجاح (detected_by_system = 0)');

    // B. Manual event matching existing alert within 24h -> detected_by_system = 1
    const eventMatched = await apiFetch(`/api/events`, {
      method: 'POST',
      headers: { 'Cookie': vetCookie },
      body: JSON.stringify({
        cowId: 'cow-rev-1',
        eventType: 'fever',
        occurredAt: new Date().toISOString(),
        notes: 'تأكيد حمى متزامنة مع تنبيه النظام'
      })
    });
    const matchedJson = await eventMatched.json();
    assert(eventMatched.status === 201 && matchedJson.event.detectedBySystem === true, 'تمت مطابقة التنبيه تلقائياً (detected_by_system = 1)');
    console.log('  ✅ [PASSED] احتساب detected_by_system = 1 تلقائياً عند وجود تنبيه خلال نافذة ±24 ساعة');

    console.log('\n--- 3. فحص التلقيحات وتأكيد الحمل insemination_outcomes ---');
    const insemRes = await apiFetch(`/api/insemination`, {
      method: 'POST',
      headers: { 'Cookie': vetCookie },
      body: JSON.stringify({
        cowId: 'cow-rev-2',
        alertId: null,
        inseminatedAt: new Date().toISOString(),
        notes: 'تلقيح اصطناعي بسائل منوي مجمد عالي الجودة'
      })
    });
    const insemJson = await insemRes.json();
    assert(insemRes.status === 201 && insemJson.insemination.pregnancyConfirmed === null, 'تسجيل التلقيح بحالة حمل معلقة');

    // Confirm pregnancy
    const patchRes = await apiFetch(`/api/insemination/${insemJson.insemination.id}`, {
      method: 'PATCH',
      headers: { 'Cookie': vetCookie },
      body: JSON.stringify({ pregnancyConfirmed: 1, notes: 'فحص بالسونار: جنين حي بنبض سليم' })
    });
    const patchJson = await patchRes.json();
    assert(patchRes.status === 200 && patchJson.insemination.pregnancyConfirmed === 1, 'تأكيد الحمل بنجاح');

    // Partial PATCH with notes only must NOT wipe pregnancyConfirmed
    const partialPatchRes = await apiFetch(`/api/insemination/${insemJson.insemination.id}`, {
      method: 'PATCH',
      headers: { 'Cookie': vetCookie },
      body: JSON.stringify({ notes: 'ملاحظة متابعة إضافية بدون تغيير حالة الحمل' })
    });
    const partialPatchJson = await partialPatchRes.json();
    assert(
      partialPatchRes.status === 200 &&
      partialPatchJson.insemination.pregnancyConfirmed === 1 &&
      Boolean(partialPatchJson.insemination.confirmedAt),
      'تحديث الملاحظات فقط في PATCH /api/insemination/:id يحافظ على تأكيد الحمل السابق'
    );
    console.log('  ✅ [PASSED] تسجيل التلقيح وتأكيد الحمل بنجاح مع حماية التحديث الجزئي');

    console.log('\n--- 4. فحص تحليلات الدقة والحساسية وفواصل ثقة Wilson 95% ---');
    const accuracyRes = await apiFetch(`/api/analytics/accuracy`, {
      headers: { 'Cookie': vetCookie }
    });
    const accData = await accuracyRes.json();
    assert(accData.success === true, 'جلب مقاييس الدقة بنجاح');
    assert(accData.summary.overallPrecision.hasSufficientData === false, 'مؤشر بيانات غير كافية مفعّل عند n < 20 لمنع التضليل');
    assert(accData.summary.overallPrecision.status === 'insufficient_data', 'حالة الدقة هي insufficient_data عند صغر حجم العينة');
    assert(accData.summary.overallPrecision.wilson.formatted.includes('['), 'حساب فاصل ثقة ويلسون بصيغة النطاق [lower - upper]');
    console.log(`  ✅ [PASSED] تم التحقق من مقاييس الدقة ومؤشر عدم كفاية البيانات (Wilson CI: ${accData.summary.overallPrecision.wilson.formatted})`);

    console.log('\n--- 5. فحص تصدير حزمة البيانات (Dataset Export) ---');
    // Farmer export -> 403
    const farmerExport = await apiFetch(`/api/export/dataset?format=csv`, {
      headers: { 'Cookie': farmerCookie }
    });
    assert(farmerExport.status === 403, 'الفلاح ممنوع من تصدير حزم البيانات الكاملة (403)');

    // Array query param ?format=json&format=csv must return 400 (not 500)
    const badFormatExport = await apiFetch(`/api/export/dataset?format=json&format=csv`, {
      headers: { 'Cookie': vetCookie }
    });
    assert(badFormatExport.status === 400, 'رفض معلمات الاستعلام المصفوفية (?format=json&format=csv) برمز 400');

    // CSV formula-injection neutralization check (space-prefixed formula in notes)
    db.prepare(`UPDATE manual_events SET notes = ' =CMD|calc' WHERE cow_id = 'cow-rev-1'`).run();

    // Vet export CSV
    const vetExportCsv = await apiFetch(`/api/export/dataset?format=csv`, {
      headers: { 'Cookie': vetCookie }
    });
    assert(vetExportCsv.status === 200, 'الطبيب يستطيع تصدير البيانات بصيغة CSV');
    const csvContent = await vetExportCsv.text();
    assert(csvContent.includes('record_type') && csvContent.includes('alert') && csvContent.includes('manual_event'), 'محتوى CSV يدمج التنبيهات والمراجعات والأحداث الفائتة');
    assert(csvContent.includes("' =CMD|calc"), 'تحييد حقن صيغ CSV المسبوقة بمسافة');
    console.log('  ✅ [PASSED] تصدير حزمة البيانات بصيغة CSV ناجح مع التحقق من الصلاحيات وحماية الحقن');

    // Herd AI triage lameness & property mapping verification
    db.prepare(`
      INSERT OR REPLACE INTO cows (id, tag_number, name, breed, barn_group, status, status_label, temperature, activity_index, rumination, farm_id)
      VALUES ('cow-rev-lame', 'TAG-903', 'بقرة عرجاء', 'هولشتاين', 'حظيرة الحليب', 'lactating', 'حلوب', 38.5, 45, 480, ?)
    `).run(testFarmId);
    db.prepare(`
      INSERT OR REPLACE INTO cow_baselines (cow_id, farm_id, mean_temp, std_temp, mean_activity, std_activity, mean_rumination, std_rumination)
      VALUES ('cow-rev-lame', ?, 38.5, 0.25, 100, 18, 480, 35)
    `).run(testFarmId);

    const triageCheck = await apiFetch('/api/ai/herd-triage', { headers: { 'Cookie': vetCookie } });
    const triageJson = await triageCheck.json();
    assert(
      triageJson.success &&
      triageJson.triage.lamenessAlerts.some(c => c.id === 'cow-rev-lame' && c.lamenessRiskScore >= 70),
      'مسار herd-triage يرصد العرج ويصنفه في lamenessAlerts بدقة'
    );

    console.log('\n--- 6. فحص استبدال الأرقام الثابتة في /api/ai/model-metrics ---');
    const aiMetricsRes = await apiFetch(`/api/ai/model-metrics`, {
      headers: { 'Cookie': vetCookie }
    });
    const aiMetrics = await aiMetricsRes.json();
    assert(aiMetrics.success === true && aiMetrics.status === 'insufficient_data', 'مسار model-metrics يُرجع status: insufficient_data بدلاً من الأرقام الوهمية');
    assert(aiMetrics.models.every(m => m.accuracy === 'قيد القياس'), 'جميع النماذج تعرض "قيد القياس" بدون أي نسب ثابتة زائفة');
    console.log('  ✅ [PASSED] تم تطهير model-metrics من الأرقام الثابتة وتفعيل "قيد القياس" بدقة');

    console.log('\n=================================================================');
    console.log('🏁 [نجاح الفحوصات]: جميع فحوصات المرحلتين 1 و 2 اجتازت بنجاح تام! 100%');
    console.log('=================================================================\n');

  } finally {
    server.close();
  }
}

runTests().catch(err => {
  console.error('❌ فشل في فحص المراجعات ومقاييس الدقة:', err);
  process.exit(1);
});
