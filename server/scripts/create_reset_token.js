/**
 * 🔑 CLI: إنشاء رمز إعادة تعيين كلمة مرور لمستخدم (صالح لساعة واحدة، لمرة واحدة)
 * -----------------------------------------------------------------------------
 * المسار POST /api/auth/reset-password كان موجوداً لكن لا شيء في المشروع يُنشئ الرموز التي يستهلكها،
 * فلم يكن لدى المستخدم العادي (مالك/طبيب/فلاح) أي طريق لاستعادة كلمة مروره.
 *
 * الاستخدام:  npm run reset-token -- <email>
 * ثم يُسلَّم الرمز للمستخدم عبر قناة آمنة، ويُرسَل منه:
 *   POST /api/auth/reset-password   { "token": "<الرمز>", "newPassword": "<كلمة مرور جديدة>" }
 */
import crypto from 'crypto';
import db, { initDatabase, logAudit } from '../database.js';

initDatabase();

const email = (process.argv[2] || '').trim().toLowerCase();
if (!email || !email.includes('@')) {
  console.error('❌ الاستخدام: npm run reset-token -- <email>');
  process.exit(1);
}

const user = db.prepare('SELECT id, email, is_active FROM users WHERE email = ? COLLATE NOCASE').get(email);
if (!user) {
  console.error('❌ لا يوجد مستخدم بهذا البريد.');
  process.exit(1);
}

const rawToken = crypto.randomBytes(32).toString('base64url');
const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

// إلغاء أي رموز سابقة غير مستخدمة لنفس المستخدم
db.prepare('UPDATE password_resets SET used_at = CURRENT_TIMESTAMP WHERE user_id = ? AND used_at IS NULL').run(user.id);
db.prepare('INSERT INTO password_resets (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
  .run(`rst-${crypto.randomUUID()}`, user.id, tokenHash, expiresAt);
logAudit(user.id, null, 'PASSWORD_RESET_TOKEN_ISSUED', 'user', user.id, { via: 'cli' }, 'cli');

console.log(`✅ تم إنشاء رمز إعادة تعيين للمستخدم ${user.email} (صالح حتى ${expiresAt})`);
console.log(`🔐 الرمز (يُعرض مرة واحدة فقط):\n\n   ${rawToken}\n`);
if (!user.is_active) console.log('⚠️  تنبيه: الحساب معطّل (is_active=0)؛ إعادة التعيين لن تفعّله.');
