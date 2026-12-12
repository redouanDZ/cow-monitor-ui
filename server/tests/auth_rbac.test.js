/**
 * 🛡️ CowMonitor Comprehensive Authentication & Multi-Tenant RBAC Test Suite
 * -------------------------------------------------------------------------
 */

process.env.NODE_ENV = 'test';

import { WebSocket } from 'ws';
import { spawnSync } from 'child_process';
import db from '../database.js';
import { clearLoginRateLimits } from '../routes/auth.js';
import { hashPassword, verifyPassword, validatePasswordStrength } from '../auth/passwords.js';

console.log('🔒 =================================================================');
console.log('🔒 [CowMonitor RBAC Suite] بدء التدقيق الأمني الشامل لنظام الصلاحيات');
console.log('🔒 =================================================================\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ [PASSED] ${message}`);
    passed++;
  } else {
    console.error(`  ❌ [FAILED] ${message}`);
    failed++;
  }
}

// Helper to extract session cookie string
function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return null;
  const match = setCookie.match(/cowmonitor_session=([^;]+)/);
  return match ? `cowmonitor_session=${match[1]}` : null;
}

async function runTestSuite() {
  const TEST_PORT = 5089;
  const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
  const WS_URL = `ws://127.0.0.1:${TEST_PORT}/ws`;

  // Dynamically import index.js after NODE_ENV is set to 'test'
  const { server, broadcast } = await import('../index.js');

  // Start HTTP server on test port
  await new Promise(res => server.listen(TEST_PORT, '127.0.0.1', res));

  try {
    // -------------------------------------------------------------
    // Test 1: Password Policy and scrypt Hashing
    // -------------------------------------------------------------
    console.log('\n--- 1. التحقق من سياسة كلمات المرور وتشفير scrypt ---');
    const weakPass = validatePasswordStrength('short1!');
    assert(!weakPass.valid && weakPass.error.includes('10'), 'رفض كلمة المرور الأقصر من 10 أحرف');

    const commonPass = validatePasswordStrength('password1234');
    assert(!commonPass.valid && commonPass.error.includes('شائعة'), 'رفض كلمات المرور الشائعة والضعيفة');

    const validPass = validatePasswordStrength('ComplexPass2026!');
    assert(validPass.valid, 'قبول كلمة مرور قوية تستوفي المعايير');

    const testPassword = 'StrongPassword99!';
    const hashed = await hashPassword(testPassword);
    assert(hashed.startsWith('scrypt$'), 'تشفير scrypt ينتج الصيغة المعتمدة (scrypt$N$r$p$salt$hash)');
    const match = await verifyPassword(testPassword, hashed);
    assert(match === true, 'التحقق الآمن من كلمة المرور ينجح مع الكلمة الصحيحة');
    const wrongMatch = await verifyPassword('WrongPassword!', hashed);
    assert(wrongMatch === false, 'التحقق الآمن يرفض كلمة المرور الخاطئة');

    // -------------------------------------------------------------
    // Test 2: Seed Users with Roles for Testing
    // -------------------------------------------------------------
    console.log('\n--- 2. تهيئة مزارع ومستخدمين بأدوار مختلفة (Farmer, Vet, Owner) ---');
    
    // Create two test farms
    db.prepare("INSERT OR REPLACE INTO farms (id, name, location) VALUES ('farm-alpha', 'مزرعة الأمل (ألفا)', 'وادي الدواسر')").run();
    db.prepare("INSERT OR REPLACE INTO farms (id, name, location) VALUES ('farm-beta', 'مزرعة الخير (بيتا)', 'القصيم')").run();

    // Create Farmer on Alpha
    const farmerPassHash = await hashPassword('FarmerPass2026!');
    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, name, password_hash, is_system_admin, is_active, failed_attempts)
      VALUES ('usr-farmer', 'farmer@alpha.com', 'سالم المزارع', ?, 0, 1, 0)
    `).run(farmerPassHash);
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('usr-farmer', 'farm-alpha', 'farmer')").run();

    // Create Vet on Alpha
    const vetPassHash = await hashPassword('VetDoctor2026!');
    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, name, password_hash, is_system_admin, is_active, failed_attempts)
      VALUES ('usr-vet', 'vet@alpha.com', 'د. كريم البيطري', ?, 0, 1, 0)
    `).run(vetPassHash);
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('usr-vet', 'farm-alpha', 'vet')").run();

    // Create Owner on Alpha
    const ownerPassHash = await hashPassword('OwnerBoss2026!');
    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, name, password_hash, is_system_admin, is_active, failed_attempts)
      VALUES ('usr-owner', 'owner@alpha.com', 'الشيخ منصور', ?, 0, 1, 0)
    `).run(ownerPassHash);
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('usr-owner', 'farm-alpha', 'owner')").run();

    // Create Owner on Beta
    const betaOwnerHash = await hashPassword('BetaOwner2026!');
    db.prepare(`
      INSERT OR REPLACE INTO users (id, email, name, password_hash, is_system_admin, is_active, failed_attempts)
      VALUES ('usr-beta-owner', 'owner@beta.com', 'عبدالله التميمي', ?, 0, 1, 0)
    `).run(betaOwnerHash);
    db.prepare("INSERT OR REPLACE INTO memberships (user_id, farm_id, role) VALUES ('usr-beta-owner', 'farm-beta', 'owner')").run();

    // Seed test cows and baseline in Farm-Alpha and Farm-Beta
    db.prepare(`
      INSERT OR REPLACE INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
      VALUES ('cow-alpha-test', 'ALPHA-TEST-1', 'بقرة ألفا التجريبية', 'هولشتاين', 'حظيرة الحليب (أ)', 'lactating', 'حلوب', 'farm-alpha')
    `).run();
    db.prepare(`
      INSERT OR REPLACE INTO cow_baselines (cow_id, farm_id, mean_temp, mean_activity, mean_rumination)
      VALUES ('cow-alpha-test', 'farm-alpha', 38.5, 100, 450)
    `).run();
    db.prepare(`
      INSERT OR REPLACE INTO insemination_outcomes (id, cow_id, inseminated_at, farm_id)
      VALUES (99901, 'cow-alpha-test', datetime('now', '-2 days'), 'farm-alpha')
    `).run();

    db.prepare(`
      INSERT OR REPLACE INTO cows (id, tag_number, name, breed, barn_group, status, status_label, farm_id)
      VALUES ('cow-beta-test', 'BETA-TEST-1', 'بقرة بيتا التجريبية', 'مونتبليارد', 'حظيرة الحليب (أ)', 'lactating', 'حلوب', 'farm-beta')
    `).run();
    db.prepare(`
      INSERT OR REPLACE INTO cow_baselines (cow_id, farm_id, mean_temp, mean_activity, mean_rumination)
      VALUES ('cow-beta-test', 'farm-beta', 38.6, 110, 460)
    `).run();

    assert(true, 'تم إنشاء المزارع والمستخدمين في قاعدة البيانات بنجاح');

    // -------------------------------------------------------------
    // Test 3: Login Authentication, Lockout, and Timing Uniformity
    // -------------------------------------------------------------
    console.log('\n--- 3. فحص تسجيل الدخول، قفل الحساب، وتجانس زمن الاستجابة ---');

    // Clear rate limits before test
    clearLoginRateLimits();

    // Login with wrong password
    const wrongLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'farmer@alpha.com', password: 'IncorrectPassword1!' })
    });
    const wrongLoginJson = await wrongLoginRes.json();
    assert(wrongLoginRes.status === 401 && wrongLoginJson.error.includes('غير صحيحة'), 'فشل تسجيل الدخول بكلمة مرور خاطئة مع رسالة موحدة');

    // Login with nonexistent email (timing attack defense via dummy scrypt)
    const t0 = Date.now();
    const missingUserRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nonexistent@nowhere.com', password: 'AnyPassword123!' })
    });
    const elapsed = Date.now() - t0;
    const missingJson = await missingUserRes.json();
    assert(missingUserRes.status === 401 && missingJson.error === wrongLoginJson.error, 'المستخدم غير الموجود يعيد نفس الرسالة الموحدة بالضبط');
    assert(elapsed >= 30, `استغراق زمن التحقق الوهمي لحماية التوقيت (${elapsed}ms)`);

    // Lockout test: Trigger 4 more wrong attempts for usr-farmer (total 5)
    for (let i = 0; i < 4; i++) {
      await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'farmer@alpha.com', password: 'WrongPassword!' })
      });
    }

    // 6th attempt should return 423 Locked
    const lockedRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'farmer@alpha.com', password: 'FarmerPass2026!' })
    });
    assert(lockedRes.status === 423, 'قفل الحساب بعد 5 محاولات فاشلة (رمز الحالة 423)');

    // Reset failed attempts & clear rate limits for testing normal logins
    db.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = 'usr-farmer'").run();
    clearLoginRateLimits();

    // Successful login for Farmer
    const farmerLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'farmer@alpha.com', password: 'FarmerPass2026!' })
    });
    assert(farmerLoginRes.status === 200, 'نجاح تسجيل دخول المزارع بكلمة المرور الصحيحة');
    const farmerCookie = extractCookie(farmerLoginRes);
    assert(farmerCookie !== null, 'استلام كوكي الجلسة المشفرة cowmonitor_session للمزارع');

    // Successful login for Vet
    const vetLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'vet@alpha.com', password: 'VetDoctor2026!' })
    });
    assert(vetLoginRes.status === 200, 'نجاح تسجيل دخول الطبيب');
    const vetCookie = extractCookie(vetLoginRes);
    assert(vetCookie !== null, 'استلام كوكي الجلسة للطبيب');

    // Successful login for Alpha Owner
    const ownerLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@alpha.com', password: 'OwnerBoss2026!' })
    });
    assert(ownerLoginRes.status === 200, 'نجاح تسجيل دخول مالك مزرعة ألفا');
    const ownerCookie = extractCookie(ownerLoginRes);
    assert(ownerCookie !== null, 'استلام كوكي الجلسة لمالك مزرعة ألفا');

    // Successful login for Beta Owner
    const betaLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@beta.com', password: 'BetaOwner2026!' })
    });
    assert(betaLoginRes.status === 200, 'نجاح تسجيل دخول مالك مزرعة بيتا');
    const betaOwnerCookie = extractCookie(betaLoginRes);
    assert(betaOwnerCookie !== null, 'استلام كوكي الجلسة لمالك مزرعة بيتا');

    // -------------------------------------------------------------
    // Test 4: Profile & Session Sliding Expiry (/api/auth/me)
    // -------------------------------------------------------------
    console.log('\n--- 4. جلب الملف الشخصي والتحقق من التجديد الانزلاقي ---');
    const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { 'Cookie': farmerCookie }
    });
    const meJson = await meRes.json();
    assert(meRes.status === 200 && meJson.user.email === 'farmer@alpha.com', 'مسار /api/auth/me يجلب بيانات المستخدم المصادق بدقة');
    assert(meJson.activeFarmId === 'farm-alpha', 'المزرعة النشطة محددة بـ farm-alpha');
    assert(meJson.role === 'farmer', 'دور المستخدم يطابق farmer');

    // -------------------------------------------------------------
    // Test 5: RBAC Authorization Matrix (Positive & Negative Cases)
    // -------------------------------------------------------------
    console.log('\n--- 5. اختبار مصفوفة الصلاحيات (RBAC: Farmer vs Vet vs Owner) ---');

    // 5.1 Farmer gets 403 on events, insemination, calibration, cow update, cow delete, farm settings, and invitations
    const farmerEventsRes = await fetch(`${BASE_URL}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': farmerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ cowId: 'cow-alpha-test', eventType: 'fever' })
    });
    assert(farmerEventsRes.status === 403, 'الفلاح يحصل على 403 على POST /api/events');

    const farmerInsemRes = await fetch(`${BASE_URL}/api/insemination`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': farmerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ cowId: 'cow-alpha-test', inseminatedAt: new Date().toISOString() })
    });
    assert(farmerInsemRes.status === 403, 'الفلاح يحصل على 403 على POST /api/insemination');

    const farmerPatchInsemRes = await fetch(`${BASE_URL}/api/insemination/99901`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Cookie': farmerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ pregnancyConfirmed: 1 })
    });
    assert(farmerPatchInsemRes.status === 403, 'الفلاح يحصل على 403 على PATCH /api/insemination/:id');

    const farmerCalibrateRes = await fetch(`${BASE_URL}/api/ai/calibrate-baseline/cow-alpha-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': farmerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ meanTemp: 38.6 })
    });
    assert(farmerCalibrateRes.status === 403, 'الفلاح يحصل على 403 على POST /api/ai/calibrate-baseline/:cowId');

    const farmerPutCowRes = await fetch(`${BASE_URL}/api/cows/cow-alpha-test`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': farmerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ name: 'اسم جديد من الفلاح' })
    });
    assert(farmerPutCowRes.status === 403, 'الفلاح يحصل على 403 على PUT /api/cows/:id');

    const farmerDeleteCowRes = await fetch(`${BASE_URL}/api/cows/cow-alpha-test`, {
      method: 'DELETE',
      headers: { 'Cookie': farmerCookie, 'Origin': BASE_URL }
    });
    assert(farmerDeleteCowRes.status === 403, 'الفلاح يحصل على 403 على DELETE /api/cows/:id');

    // Case A: Farmer tries to update farm settings -> 403 Forbidden
    const farmerSettingsRes = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': farmerCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({ feverThreshold: 39.5 })
    });
    assert(farmerSettingsRes.status === 403, 'منع المزارع (farmer) من تعديل إعدادات المزرعة (403)');

    // Case B: Farmer tries to invite a user -> 403 Forbidden
    const farmerInviteRes = await fetch(`${BASE_URL}/api/auth/farms/farm-alpha/invitations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': farmerCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({ email: 'worker@alpha.com', role: 'farmer' })
    });
    assert(farmerInviteRes.status === 403, 'منع المزارع (farmer) من إنشاء دعوات أعضاء جدد (403)');

    // Case C: Farmer tries to access accuracy analytics (Shadow Mode isolation) -> 403 Forbidden
    const farmerAccRes = await fetch(`${BASE_URL}/api/analytics/accuracy`, {
      headers: { 'Cookie': farmerCookie }
    });
    assert(farmerAccRes.status === 403, 'حجب GET /api/analytics/accuracy عن الفلاح لمنع تسرب مقاييس Shadow Mode (403)');

    // 5.2 Vet succeeds on events, insemination, calibration, but fails on cow edit/delete and farm settings
    const vetEventsRes = await fetch(`${BASE_URL}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': vetCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ cowId: 'cow-alpha-test', eventType: 'fever', notes: 'فحص سريري من الطبيب' })
    });
    assert(vetEventsRes.status === 201, 'الطبيب ينجح في تسجيل حدث سريري POST /api/events (201)');

    const vetInsemRes = await fetch(`${BASE_URL}/api/insemination`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': vetCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ cowId: 'cow-alpha-test', inseminatedAt: new Date().toISOString() })
    });
    assert(vetInsemRes.status === 201, 'الطبيب ينجح في تسجيل عملية تلقيح POST /api/insemination (201)');

    const vetPatchInsemRes = await fetch(`${BASE_URL}/api/insemination/99901`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Cookie': vetCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ pregnancyConfirmed: 1, notes: 'تأكيد الحمل من الطبيب' })
    });
    assert(vetPatchInsemRes.status === 200, 'الطبيب ينجح في تأكيد الحمل PATCH /api/insemination/:id (200)');

    const vetCalibrateRes = await fetch(`${BASE_URL}/api/ai/calibrate-baseline/cow-alpha-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': vetCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ meanTemp: 38.7, meanActivity: 105, meanRumination: 455 })
    });
    assert(vetCalibrateRes.status === 200, 'الطبيب ينجح في معايرة خط الأساس POST /api/ai/calibrate-baseline/:cowId (200)');

    const vetPutCowRes = await fetch(`${BASE_URL}/api/cows/cow-alpha-test`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': vetCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ name: 'محاولة تعديل اسم من الطبيب' })
    });
    assert(vetPutCowRes.status === 403, 'الطبيب يفشل (403) في تعديل البقرة PUT /api/cows/:id');

    const vetDeleteCowRes = await fetch(`${BASE_URL}/api/cows/cow-alpha-test`, {
      method: 'DELETE',
      headers: { 'Cookie': vetCookie, 'Origin': BASE_URL }
    });
    assert(vetDeleteCowRes.status === 403, 'الطبيب يفشل (403) في حذف البقرة DELETE /api/cows/:id');

    // Case C: Vet tries to update farm settings -> 403 Forbidden
    const vetSettingsRes = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': vetCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({ feverThreshold: 39.5 })
    });
    assert(vetSettingsRes.status === 403, 'منع الطبيب (vet) من تعديل إعدادات وعتبات المزرعة (403)');

    // Case D: Owner CAN update farm settings -> 200 OK
    const ownerSettingsRes = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': ownerCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({ feverThreshold: 39.4 })
    });
    assert(ownerSettingsRes.status === 200, 'السماح للمالك (owner) بتحديث إعدادات المزرعة (200)');

    // Case E: Owner CAN create an invitation -> 201 Created
    const ownerInviteRes = await fetch(`${BASE_URL}/api/auth/farms/farm-alpha/invitations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': ownerCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({ email: 'worker@alpha.com', role: 'farmer' })
    });
    const inviteJson = await ownerInviteRes.json();
    assert(ownerInviteRes.status === 201 && Boolean(inviteJson.token), 'السماح للمالك (owner) بإنشاء دعوة جديدة مع رمز عشوائي صالح 72 ساعة');

    // Case F: Preview Invitation
    const previewInviteRes = await fetch(`${BASE_URL}/api/auth/invitations/${inviteJson.token}`);
    assert(previewInviteRes.status === 200, 'معاينة رابط الدعوة بنجاح بدون تسجيل دخول');

    // Case G: Cross-Tenant Invitation IDOR Blocked (Alpha owner cannot invite to Farm Beta)
    const crossTenantInviteRes = await fetch(`${BASE_URL}/api/auth/farms/farm-beta/invitations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': ownerCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({ email: 'attacker@alpha.com', role: 'owner' })
    });
    assert(crossTenantInviteRes.status === 403, 'منع مالك مزرعة ألفا من إنشاء دعوة لمزرعة بيتا (403 IDOR Guard)');

    // Case H: secretKey hidden from farmer on GET /api/devices, visible to owner
    const farmerDevicesRes = await fetch(`${BASE_URL}/api/devices`, {
      headers: { 'Cookie': farmerCookie }
    });
    const farmerDevicesJson = await farmerDevicesRes.json();
    assert(
      farmerDevicesRes.status === 200 && farmerDevicesJson.devices.every(d => d.secretKey === null),
      'حجب secretKey عن الفلاح في GET /api/devices'
    );

    const ownerDevicesRes = await fetch(`${BASE_URL}/api/devices`, {
      headers: { 'Cookie': ownerCookie }
    });
    const ownerDevicesJson = await ownerDevicesRes.json();
    assert(
      ownerDevicesRes.status === 200 && (ownerDevicesJson.devices.length === 0 || ownerDevicesJson.devices.some(d => Boolean(d.secretKey))),
      'إتاحة secretKey لمالك المزرعة في GET /api/devices لغرض برمجة ESP32'
    );

    // Case I: Farmer cannot access security-logs
    const farmerSecLogsRes = await fetch(`${BASE_URL}/api/telemetry/security-logs`, {
      headers: { 'Cookie': farmerCookie }
    });
    assert(farmerSecLogsRes.status === 403, 'منع الفلاح من قراءة سجلات التدقيق الأمني (403)');

    // -------------------------------------------------------------
    // Test 6: Multi-Tenant Farm Isolation & 404 Hidden Non-Disclosure
    // -------------------------------------------------------------
    console.log('\n--- 6. عزل المزارع ومنع تسريب الموارد (إرجاع 404 بدلاً من 403) ---');

    // Clean up any previous test artifacts
    db.prepare("DELETE FROM cows WHERE tag_number = 'BETA-7701'").run();
    db.prepare("DELETE FROM devices WHERE device_id = 'ESP32-CM-BETA-7701'").run();

    // Register a cow in Farm-Beta
    const betaCowRes = await fetch(`${BASE_URL}/api/cows`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': betaOwnerCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({
        tagNumber: 'BETA-7701',
        name: 'درة القصيم',
        breed: 'هولشتاين (Holstein)',
        group: 'حظيرة الحليب (أ)'
      })
    });
    const betaCowJson = await betaCowRes.json();
    assert(betaCowRes.status === 201, 'تسجيل بقرة (BETA-7701) في مزرعة بيتا بنجاح');

    // Alpha Owner attempts to fetch Beta cow -> MUST return 404 Not Found (Not 403!)
    const crossFarmGetRes = await fetch(`${BASE_URL}/api/cows/${betaCowJson.cowId}`, {
      headers: { 'Cookie': ownerCookie }
    });
    assert(crossFarmGetRes.status === 404, 'محاولة قراءة بقرة تابعة لمزرعة أخرى تُرجع 404 Not Found لمنع استكشاف الموارد');

    // Alpha Owner attempts to delete Beta cow -> MUST return 404 Not Found
    const crossFarmDeleteRes = await fetch(`${BASE_URL}/api/cows/${betaCowJson.cowId}`, {
      method: 'DELETE',
      headers: {
        'Cookie': ownerCookie,
        'Origin': BASE_URL
      }
    });
    assert(crossFarmDeleteRes.status === 404, 'محاولة حذف بقرة تابعة لمزرعة أخرى تُرجع 404 Not Found');

    // Alpha Farmer views cow list: should NOT see Beta cow
    const alphaCowsRes = await fetch(`${BASE_URL}/api/cows`, {
      headers: { 'Cookie': farmerCookie }
    });
    const alphaCowsJson = await alphaCowsRes.json();
    const hasBetaCow = alphaCowsJson.cows.some(c => c.tagNumber === 'BETA-7701');
    assert(!hasBetaCow, 'قائمة أبقار مزرعة ألفا معزولة تماماً ولا تظهر أبقار مزرعة بيتا');

    // Cross-farm device hijack prevention: Alpha owner cannot register a cow using Beta's deviceId
    const hijackRes = await fetch(`${BASE_URL}/api/cows`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': ownerCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({
        tagNumber: 'ALPHA-HIJACK-1',
        name: 'محاولة اختطاف طوق',
        deviceId: betaCowJson.deviceId
      })
    });
    assert(hijackRes.status === 409, 'منع اختطاف طوق مسجل لمزرعة أخرى عند إضافة بقرة (409 Conflict)');

    // Cross-farm calibrate baseline: Alpha Vet attempts to calibrate Beta cow -> 404
    const betaBaselineBefore = db.prepare('SELECT * FROM cow_baselines WHERE cow_id = ?').get('cow-beta-test');
    const crossFarmCalibrateRes = await fetch(`${BASE_URL}/api/ai/calibrate-baseline/cow-beta-test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': vetCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({ meanTemp: 41.5, meanActivity: 200, meanRumination: 500 })
    });
    assert(crossFarmCalibrateRes.status === 404, 'معايرة خط أساس لبقرة من مزرعة أخرى تُرجع 404 Not Found');

    const betaBaselineAfter = db.prepare('SELECT * FROM cow_baselines WHERE cow_id = ?').get('cow-beta-test');
    assert(
      betaBaselineBefore &&
      betaBaselineAfter &&
      betaBaselineBefore.mean_temp === betaBaselineAfter.mean_temp &&
      betaBaselineBefore.mean_activity === betaBaselineAfter.mean_activity,
      'تأكيد أن cow_baselines لبقرة مزرعة B لم تتغير إطلاقاً بعد محاولة الاختراق'
    );

    // -------------------------------------------------------------
    // Test 7: Protect Last Farm Owner Rule
    // -------------------------------------------------------------
    console.log('\n--- 7. حماية المالك الأخير في المزرعة من الحذف أو خفض الرتبة ---');

    // Attempt to demote sole owner of Farm-Alpha to 'farmer'
    const demoteOwnerRes = await fetch(`${BASE_URL}/api/farm/members/usr-owner`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': ownerCookie,
        'Origin': BASE_URL
      },
      body: JSON.stringify({ role: 'farmer' })
    });
    const demoteJson = await demoteOwnerRes.json();
    assert(demoteOwnerRes.status === 400 && demoteJson.error.includes('المالك الأخير'), 'رفض تخفيض رتبة المالك الأخير في المزرعة (400)');

    // Attempt to delete sole owner of Farm-Alpha
    const deleteOwnerRes = await fetch(`${BASE_URL}/api/farm/members/usr-owner`, {
      method: 'DELETE',
      headers: {
        'Cookie': ownerCookie,
        'Origin': BASE_URL
      }
    });
    const deleteJson = await deleteOwnerRes.json();
    assert(deleteOwnerRes.status === 400 && deleteJson.error.includes('المالك الأخير'), 'رفض إزالة المالك الأخير من المزرعة (400)');

    // -------------------------------------------------------------
    // Test 8: CSRF Protection on Cookie Sessions
    // -------------------------------------------------------------
    console.log('\n--- 8. حماية CSRF على طلبات تغيير الحالة ---');

    // Request with malicious Origin
    const evilOriginRes = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': ownerCookie,
        'Origin': 'https://evil-attacker-site.com'
      },
      body: JSON.stringify({ feverThreshold: 41.0 })
    });
    assert(evilOriginRes.status === 403, 'حظر هجوم CSRF عند ورود ترويسة Origin غريبة غير مصرح بها (403)');

    // Origin: https://localhost.evil.com -> 403
    const evilSubdomainRes = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': ownerCookie,
        'Origin': 'https://localhost.evil.com'
      },
      body: JSON.stringify({ feverThreshold: 41.0 })
    });
    assert(evilSubdomainRes.status === 403, 'حظر هجوم CSRF بأصل مخادع https://localhost.evil.com (403)');

    // Origin: https://127.0.0.1:5000.evil.com -> 403
    const evilIpSubdomainRes = await fetch(`${BASE_URL}/api/farm/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': ownerCookie,
        'Origin': 'https://127.0.0.1:5000.evil.com'
      },
      body: JSON.stringify({ feverThreshold: 41.0 })
    });
    assert(evilIpSubdomainRes.status === 403, 'حظر هجوم CSRF بأصل مخادع https://127.0.0.1:5000.evil.com (403)');

    // Prefix-bypass attempt on CSRF telemetry exemption must be blocked (403)
    const csrfPrefixBypassRes = await fetch(`${BASE_URL}/api/telemetry/ingest-evil`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': ownerCookie,
        'Origin': 'https://evil-attacker-site.com'
      },
      body: JSON.stringify({})
    });
    assert(csrfPrefixBypassRes.status === 403, 'حظر محاولة تجاوز استثناء CSRF عبر مسار مبدوء بـ /api/telemetry/ingest-evil (403)');

    // Case-insensitive API gatekeeper checks (must NOT bypass requireAuth via /API/...)
    const upperCaseCowsRes = await fetch(`${BASE_URL}/API/cows`);
    assert(upperCaseCowsRes.status === 401, 'رفض الوصول غير المصرح لـ /API/cows بحالة أحرف كبيرة (401)');

    const mixedCaseDevicesRes = await fetch(`${BASE_URL}/Api/devices/`);
    assert(mixedCaseDevicesRes.status === 401, 'رفض الوصول غير المصرح لـ /Api/devices/ بحالة أحرف مختلطة (401)');

    const upperCaseFarmStatsRes = await fetch(`${BASE_URL}/API/farm/stats`);
    assert(upperCaseFarmStatsRes.status === 401, 'رفض الوصول غير المصرح لـ /API/farm/stats بحالة أحرف كبيرة (401)');

    // -------------------------------------------------------------
    // Test 9: WebSocket Authentication & Farm Broadcast Scoping
    // -------------------------------------------------------------
    console.log('\n--- 9. مصادقة WebSockets وعزل بث التنبيهات اللحظية حسب المزرعة ---');

    // Connecting without valid cookie should fail upgrade
    let wsRejected = false;
    try {
      const rejectWs = new WebSocket(WS_URL);
      rejectWs.on('error', () => {
        wsRejected = true;
      });
      await new Promise((resolve) => {
        rejectWs.on('open', () => {
          rejectWs.close();
          resolve();
        });
        setTimeout(resolve, 300);
      });
    } catch {
      wsRejected = true;
    }
    assert(wsRejected, 'رفض ترقية اتصال WebSocket غير المصادق (بدون كوكي)');

    // Alpha Owner connects to WS with valid cookie
    const alphaWs = new WebSocket(WS_URL, {
      headers: { 'Cookie': ownerCookie }
    });
    alphaWs.on('error', (err) => console.error('alphaWs err:', err.message));
    const alphaMessages = [];
    alphaWs.on('message', data => alphaMessages.push(JSON.parse(data.toString())));

    // Beta Owner connects to WS with valid cookie
    const betaWs = new WebSocket(WS_URL, {
      headers: { 'Cookie': betaOwnerCookie }
    });
    betaWs.on('error', (err) => console.error('betaWs err:', err.message));
    const betaMessages = [];
    betaWs.on('message', data => betaMessages.push(JSON.parse(data.toString())));

    await Promise.all([
      new Promise(r => alphaWs.on('open', r)),
      new Promise(r => betaWs.on('open', r))
    ]);

    assert(alphaWs.readyState === WebSocket.OPEN && betaWs.readyState === WebSocket.OPEN, 'نجاح مصادقة عملاء WebSocket للمزرعتين');

    // Broadcast test event targeted strictly to Farm-Beta
    broadcast({ event: 'SECRET_BETA_EVENT', payload: 'Private alert for Farm-Beta' }, 'farm-beta');
    await new Promise(r => setTimeout(r, 200));

    const alphaSawBetaSecret = alphaMessages.some(m => m.event === 'SECRET_BETA_EVENT');
    const betaSawBetaSecret = betaMessages.some(m => m.event === 'SECRET_BETA_EVENT');

    assert(!alphaSawBetaSecret, 'مستخدم مزرعة ألفا لم يستلم إشعار مزرعة بيتا');
    assert(betaSawBetaSecret, 'مستخدم مزرعة بيتا استلم إشعار مزرعته بنجاح');

    alphaWs.close();
    betaWs.close();

    // -------------------------------------------------------------
    // Test 10: Logout & Session Revocation
    // -------------------------------------------------------------
    console.log('\n--- 10. تسجيل الخروج وإلغاء الجلسات ---');
    const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Cookie': farmerCookie,
        'Origin': BASE_URL
      }
    });
    assert(logoutRes.status === 200, 'تسجيل الخروج بنجاح من الجلسة الحالية');

    // Access after logout should fail
    const postLogoutMe = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { 'Cookie': farmerCookie }
    });
    assert(postLogoutMe.status === 401, 'رفض الوصول بعد تسجيل الخروج (401)');

    // -------------------------------------------------------------
    // Test 10b: WebSocket Termination on logout-all
    // -------------------------------------------------------------
    console.log('\n--- 10b. فحص إغلاق اتصال WebSocket بعد logout-all في أقل من 60 ثانية ---');
    const wsLogoutAllClient = new WebSocket(WS_URL, {
      headers: { 'Cookie': vetCookie }
    });
    await new Promise(r => wsLogoutAllClient.on('open', r));
    assert(wsLogoutAllClient.readyState === WebSocket.OPEN, 'اتصال WebSocket للتحقق من logout-all مفتوح ونشط');

    let wsClosedWithin60s = false;
    const wsClosePromise = new Promise(resolve => {
      wsLogoutAllClient.on('close', () => {
        wsClosedWithin60s = true;
        resolve();
      });
    });

    const logoutAllRes = await fetch(`${BASE_URL}/api/auth/logout-all`, {
      method: 'POST',
      headers: {
        'Cookie': vetCookie,
        'Origin': BASE_URL
      }
    });
    assert(logoutAllRes.status === 200, 'استدعاء logout-all بنجاح (200)');

    await Promise.race([
      wsClosePromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('WebSocket did not close within timeout')), 5000))
    ]);
    assert(wsClosedWithin60s, 'بعد logout-all، يُغلق اتصال WebSocket فوراً وفي أقل من 60 ثانية');

    // -------------------------------------------------------------
    // Test 11: Production Environment Startup Guards
    // -------------------------------------------------------------
    console.log('\n--- 11. فحص إخفاق الإقلاع في الإنتاج عند وجود مفاتيح غير آمنة أو قصيرة ---');

    const replaceMeProc = spawnSync(process.execPath, ['-e', `
      process.env.NODE_ENV = 'production';
      process.env.FARM_SECRET_KEY = 'REPLACE_ME_KEY_LONGER_THAN_32_CHARS_HERE';
      process.env.SESSION_SECRET = 'valid_session_secret_longer_than_32_characters';
      process.env.ALLOWED_ORIGINS = 'http://localhost:5173';
      import('./server/index.js');
    `], { cwd: process.cwd(), encoding: 'utf8' });
    assert(replaceMeProc.status !== 0, 'الإقلاع في الإنتاج بمفاتيح REPLACE_ME يخرج بكود خطأ');

    const shortKeyProc = spawnSync(process.execPath, ['-e', `
      process.env.NODE_ENV = 'production';
      process.env.FARM_SECRET_KEY = 'too-short';
      process.env.SESSION_SECRET = 'also-short';
      import('./server/index.js');
    `], { cwd: process.cwd(), encoding: 'utf8' });
    assert(shortKeyProc.status !== 0, 'الإقلاع في الإنتاج بمفاتيح قصيرة يخرج بكود خطأ');

    // -------------------------------------------------------------
    // Test 12: Stage 2 Security & Multi-Tenancy Regressions
    // -------------------------------------------------------------
    console.log('\n--- 12. اختبارات المرحلة الثانية (اختطاف الطوق، تعدد المزارع، والدعوات) ---');

    // 12.1 Same-farm collar hijacking blocked (409)
    db.prepare("DELETE FROM cows WHERE tag_number IN ('SAME-1', 'SAME-2', 'SHARED-999')").run();
    db.prepare("DELETE FROM devices WHERE device_id IN ('ESP32-SAME-1', 'ESP32-CM-SHARED-999') OR device_id LIKE 'ESP32-%-SHARED-999'").run();

    const firstSameCow = await fetch(`${BASE_URL}/api/cows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': ownerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ tagNumber: 'SAME-1', name: 'أولى', deviceId: 'ESP32-SAME-1' })
    });
    assert(firstSameCow.status === 201, 'تسجيل بقرة أولى بطوق ESP32-SAME-1 ينجح (201)');

    const sameFarmHijack = await fetch(`${BASE_URL}/api/cows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': ownerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ tagNumber: 'SAME-2', name: 'ثانية', deviceId: 'ESP32-SAME-1' })
    });
    assert(sameFarmHijack.status === 409, 'منع اختطاف طوق مرتبط ببقرة أخرى داخل نفس المزرعة (409)');

    // 12.3 Multi-tenant tag_number isolation: same tagNumber allowed in two separate farms
    const sharedAlpha = await fetch(`${BASE_URL}/api/cows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': ownerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ tagNumber: 'SHARED-999', name: 'بقرة ألفا' })
    });
    const sharedBeta = await fetch(`${BASE_URL}/api/cows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': betaOwnerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ tagNumber: 'SHARED-999', name: 'بقرة بيتا' })
    });
    assert(sharedAlpha.status === 201 && sharedBeta.status === 201, 'السماح بتكرار نفس رقم القرط في مزرعتين مختلفتين دون تعارض أو تسريب');

    // 12.4 Atomic accept-invitation single-use check
    const invCreateRes = await fetch(`${BASE_URL}/api/auth/farms/farm-alpha/invitations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': ownerCookie, 'Origin': BASE_URL },
      body: JSON.stringify({ email: 'atomic-invitee@alpha.com', role: 'farmer' })
    });
    const invCreateJson = await invCreateRes.json();
    assert(invCreateRes.status === 201 && Boolean(invCreateJson.token), 'إنشاء دعوة لاختبار الذرية');

    const [accept1, accept2] = await Promise.all([
      fetch(`${BASE_URL}/api/auth/accept-invitation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
        body: JSON.stringify({ token: invCreateJson.token, name: 'عضو جديد', password: 'StrongPassword#2026' })
      }),
      fetch(`${BASE_URL}/api/auth/accept-invitation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
        body: JSON.stringify({ token: invCreateJson.token, name: 'عضو جديد', password: 'StrongPassword#2026' })
      })
    ]);
    const statuses = [accept1.status, accept2.status].sort();
    assert(statuses[0] === 200 && (statuses[1] === 400 || statuses[1] === 409), 'قبول الدعوة ذري ويمنع استخدام الرمز مرتين بالتوازي');

    db.prepare("DELETE FROM memberships WHERE user_id IN (SELECT id FROM users WHERE email = 'atomic-invitee@alpha.com')").run();
    db.prepare("DELETE FROM invitations WHERE email = 'atomic-invitee@alpha.com'").run();
    db.prepare("DELETE FROM users WHERE email = 'atomic-invitee@alpha.com'").run();
    db.prepare("DELETE FROM cows WHERE tag_number IN ('SAME-1', 'SAME-2', 'SHARED-999')").run();
    db.prepare("DELETE FROM devices WHERE device_id IN ('ESP32-SAME-1', 'ESP32-CM-SHARED-999') OR device_id LIKE 'ESP32-%-SHARED-999'").run();

  } finally {
    server.close();
  }

  console.log('\n=================================================================');
  console.log(`🏁 [ملخص النتائج]: ${passed} اختبار نجح، ${failed} اختبار فشل.`);
  console.log('=================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('Test execution fatal error:', err);
  process.exit(1);
});
