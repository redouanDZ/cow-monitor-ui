/**
 * 🔑 Test Helper: Authenticated Session Creator
 * -----------------------------------------------
 * يُنشئ مستخدماً مصادقاً ويُسجل الدخول عبر /api/auth/login
 * ويعيد ترويسة الكوكي والتوكن لاختبار المسارات المحمية دون أي تجاوزات وهمية.
 */

import crypto from 'crypto';
import db from '../../database.js';
import { hashPassword } from '../../auth/passwords.js';
import { clearLoginRateLimits } from '../../routes/auth.js';

export async function createAuthenticatedSession(baseUrl, options = {}) {
  const email = (options.email || 'admin@cowmonitor.com').toLowerCase();
  const password = options.password || 'TestPassword123!';
  const role = options.role || 'owner';
  const farmId = options.farmId || 'farm-default';
  const isSystemAdmin = options.isSystemAdmin ?? (role === 'owner' ? 1 : 0);

  // 1. التأكد من وجود المزرعة دون إطلاق حذف تسلسلي (ON DELETE CASCADE)
  db.prepare(`
    INSERT INTO farms (id, name, location)
    VALUES (?, 'مزرعة الاختبار المعتمدة', 'الواحة النموذجية')
    ON CONFLICT(id) DO NOTHING
  `).run(farmId);

  // 2. التأكد من وجود المستخدم وتصفير أي قفل للمحاولات
  const passwordHash = await hashPassword(password);
  const existingUser = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email);
  let userId;

  if (!existingUser) {
    userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, is_system_admin, is_active, failed_attempts)
      VALUES (?, ?, 'مستخدم اختبار', ?, ?, 1, 0)
    `).run(userId, email, passwordHash, isSystemAdmin ? 1 : 0);
  } else {
    userId = existingUser.id;
    db.prepare(`
      UPDATE users 
      SET password_hash = ?, is_system_admin = ?, failed_attempts = 0, locked_until = NULL, is_active = 1
      WHERE id = ?
    `).run(passwordHash, isSystemAdmin ? 1 : 0, userId);
  }

  clearLoginRateLimits();

  // 3. ضبط العضوية والدور المطلوب
  db.prepare(`
    INSERT INTO memberships (user_id, farm_id, role)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id, farm_id) DO UPDATE SET role = excluded.role
  `).run(userId, farmId, role);

  // 4. تسجيل الدخول عبر مسار الـ API الفعلي
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Origin': baseUrl
    },
    body: JSON.stringify({ email, password })
  });

  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(`createAuthenticatedSession فشل (${res.status}): ${JSON.stringify(json)}`);
  }

  // 5. استخراج الكوكي أو الاعتماد على التوكن المتاح في وضع الاختبار
  let cookie = null;
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) {
    const match = setCookie.match(/cowmonitor_session=([^;]+)/);
    if (match) {
      cookie = `cowmonitor_session=${match[1]}`;
    }
  }
  if (!cookie && json.token) {
    cookie = `cowmonitor_session=${json.token}`;
  }

  return {
    cookie,
    token: json.token,
    user: json.user,
    role: json.role,
    activeFarmId: json.activeFarmId,
    headers: {
      'Cookie': cookie,
      'Origin': baseUrl
    }
  };
}
