/**
 * 👑 CowMonitor CLI Script: Create or Promote System Administrator
 * -----------------------------------------------------------------
 * الاستخدام:
 * npm run create-admin -- [email] [password] [name]
 * أو بالقيم الافتراضية التلقائية إن لم تُمرر معاملات.
 */

import crypto from 'crypto';
import db, { initDatabase } from '../database.js';
import { hashPassword, validatePasswordStrength } from '../auth/passwords.js';

async function main() {
  initDatabase();

  const args = process.argv.slice(2);
  const email = (args[0] || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = args[1] || process.env.ADMIN_PASSWORD;
  if (!email || !email.includes('@') || !password) {
    console.error('❌ الاستخدام: npm run create-admin -- <email> <password> [name]  (أو ADMIN_EMAIL وADMIN_PASSWORD في البيئة).');
    process.exit(1);
  }
  const explicitName = args[2]?.trim() || null;
  const displayName = explicitName || 'المدير العام للمنظومة';

  console.log('🚀 [BOVIMOOVE Admin CLI] إنشاء أو ترقية حساب المدير العام...');
  console.log(`📧 البريد: ${email}`);
  console.log(`👤 الاسم: ${displayName}`);

  const strength = validatePasswordStrength(password);
  if (!strength.valid) {
    console.error(`❌ كلمة المرور غير مطابقة لسياسة الأمان: ${strength.error}`);
    process.exit(1);
  }

  const existingUser = db.prepare('SELECT id, email, is_system_admin FROM users WHERE email = ? COLLATE NOCASE').get(email);
  let targetUserId;

  if (existingUser) {
    targetUserId = existingUser.id;
    const newHash = await hashPassword(password);
    db.transaction(() => {
      db.prepare(`
        UPDATE users 
        SET is_system_admin = 1, is_active = 1, password_hash = ?, name = COALESCE(?, name), failed_attempts = 0, locked_until = NULL
        WHERE id = ?
      `).run(newHash, explicitName, existingUser.id);
      db.prepare('UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ?').run(existingUser.id);
    })();

    console.log(`✅ تم تحديث وترقية المستخدم الحالي (${email}) إلى مدير عام (System Admin) بنجاح!`);
  } else {
    targetUserId = `usr-admin-${crypto.randomUUID().slice(0, 8)}`;
    const passwordHash = await hashPassword(password);

    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, is_system_admin, is_active)
      VALUES (?, ?, ?, ?, 1, 1)
    `).run(targetUserId, email, displayName, passwordHash);

    console.log(`✅ تم إنشاء حساب المدير العام الجديد (${email}) بنجاح!`);
  }

  // ضمان ربط المدير بالمزرعة الافتراضية كمالك
  db.prepare(`
    INSERT INTO memberships (user_id, farm_id, role)
    VALUES (?, 'farm-default', 'owner')
    ON CONFLICT(user_id, farm_id) DO UPDATE SET role = 'owner'
  `).run(targetUserId);

  console.log('🎉 يمكنك الآن تسجيل الدخول عبر الواجهة بهذا الحساب.');
  process.exit(0);
}

main().catch(err => {
  console.error('❌ حدث خطأ غير متوقع:', err);
  process.exit(1);
});

