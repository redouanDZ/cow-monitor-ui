/**
 * 🔑 CowMonitor Authentication & Multi-Tenant User Management Routes
 * -------------------------------------------------------------------
 * مسارات تسجيل الدخول والخروج، تبديل المزارع، إدارة الدعوات، وإعادة تعيين كلمات المرور.
 */

import express from 'express';
import crypto from 'crypto';
import db, { logAudit } from '../database.js';
import {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  runDummyPasswordVerification
} from '../auth/passwords.js';
import { requireAuth, requireFarmMember, requirePermission } from '../middleware/auth.js';
import { getUserPermissionsList, hasPermission, PERMISSIONS } from '../auth/permissions.js';
import { handleRouteError } from '../middleware/validation.js';

// Memory store for brute-force login rate limiting per IP and per Email
const loginRateLimitMap = new Map();
const LOGIN_RATE_LIMIT_MS = 60000; // 1 minute window
const MAX_LOGIN_ATTEMPTS_PER_MIN = 10;

export function clearLoginRateLimits() {
  loginRateLimitMap.clear();
}

const MAX_LOGIN_RATE_KEYS = 10000;

// تنظيف دوري: يمنع تضخم الذاكرة عند محاولات دخول ببريد عشوائي كثير (DoS ذاكرة)
const loginRateCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, history] of loginRateLimitMap.entries()) {
    if (!history.length || now - history[history.length - 1] >= LOGIN_RATE_LIMIT_MS) {
      loginRateLimitMap.delete(key);
    }
  }
}, 60 * 1000);
loginRateCleanup.unref();

function checkLoginRateLimit(key) {
  if (process.env.NODE_ENV !== 'production' && process.env.RATE_LIMIT_DISABLED === '1') {
    return true; // Bypass IP/email rate-limit only when explicitly disabled in non-production
  }
  const now = Date.now();
  const history = loginRateLimitMap.get(key) || [];
  const validHistory = history.filter(time => now - time < LOGIN_RATE_LIMIT_MS);
  if (validHistory.length >= MAX_LOGIN_ATTEMPTS_PER_MIN) {
    return false;
  }
  validHistory.push(now);
  if (!loginRateLimitMap.has(key) && loginRateLimitMap.size >= MAX_LOGIN_RATE_KEYS) {
    const oldest = loginRateLimitMap.keys().next().value;
    if (oldest !== undefined) loginRateLimitMap.delete(oldest);
  }
  loginRateLimitMap.set(key, validHistory);
  return true;
}

// Cookie Options Helper
function getSessionCookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  const rawSameSite = (process.env.COOKIE_SAME_SITE || 'lax').toLowerCase();
  // قيمة غير صالحة كانت تُسقط تسجيل الدخول بخطأ 500؛ نعود للقيمة الآمنة الافتراضية
  const sameSiteConfig = ['lax', 'strict', 'none'].includes(rawSameSite) ? rawSameSite : 'lax';
  const envSecure = process.env.COOKIE_SECURE;
  let secure = isProd;
  if (envSecure === 'true') secure = true;
  else if (envSecure === 'false') secure = false;
  if (sameSiteConfig === 'none') secure = true;
  return {
    httpOnly: true,
    secure,
    sameSite: sameSiteConfig,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days max age
  };
}

function getClearCookieOptions() {
  const { httpOnly, secure, sameSite, path } = getSessionCookieOptions();
  return { httpOnly, secure, sameSite, path };
}

export function createAuthRouter(onLogout = null) {
  const router = express.Router();

  // 1. POST /api/auth/login - تسجيل الدخول
  router.post('/login', async (req, res) => {
    try {
      const { email, password } = req.body || {};
      const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';

      if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
        await runDummyPasswordVerification(password);
        return res.status(401).json({
          success: false,
          error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة'
        });
      }

      const normalizedEmail = email.trim().toLowerCase();

      // Rate limit per IP and per Email
      if (!checkLoginRateLimit(`ip:${clientIp}`) || !checkLoginRateLimit(`email:${normalizedEmail}`)) {
        return res.status(429).json({
          success: false,
          error: 'محاولات دخول كثيرة جداً، يرجى الانتظار دقيقة قبل المحاولة مرة أخرى'
        });
      }

      // البحث عن المستخدم
      const user = db.prepare(`
        SELECT * FROM users WHERE email = ? COLLATE NOCASE
      `).get(normalizedEmail);

      if (!user) {
        // تشغيل scrypt وهمي لحماية الخادم من هجمات التوقيت (Timing Attack)
        await runDummyPasswordVerification(password);
        return res.status(401).json({
          success: false,
          error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة'
        });
      }

      // فحص قفل الحساب بسبب تجاوز المحاولات الفاشلة
      const now = Date.now();
      if (user.locked_until && new Date(user.locked_until).getTime() > now) {
        logAudit(user.id, null, 'LOGIN_LOCKED_ATTEMPT', 'user', user.id, null, clientIp);
        return res.status(423).json({
          success: false,
          error: 'تم قفل الحساب مؤقتاً لمدة 15 دقيقة لتكرار المحاولات الخاطئة. يرجى المحاولة لاحقاً'
        });
      }

      // التحقق من صحة كلمة المرور
      const isPasswordMatch = await verifyPassword(password, user.password_hash);

      if (!isPasswordMatch) {
        // بعد انتهاء مدة القفل يبدأ العدّاد من الصفر؛ وإلا يُقفل الحساب من جديد عند أول خطأ واحد
        const lockExpired = Boolean(user.locked_until) && new Date(user.locked_until).getTime() <= now;
        const failedAttempts = (lockExpired ? 0 : (user.failed_attempts || 0)) + 1;
        let lockedUntil = null;
        if (failedAttempts >= 5) {
          lockedUntil = new Date(now + 15 * 60 * 1000).toISOString();
        }

        db.prepare(`
          UPDATE users 
          SET failed_attempts = ?, locked_until = ? 
          WHERE id = ?
        `).run(failedAttempts, lockedUntil, user.id);

        logAudit(user.id, null, 'LOGIN_FAILED', 'user', user.id, { attempts: failedAttempts }, clientIp);

        return res.status(401).json({
          success: false,
          error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة'
        });
      }

      if (!user.is_active) {
        return res.status(401).json({
          success: false,
          error: 'تم تعطيل هذا الحساب. يرجى مراجعة إدارة المنظومة'
        });
      }

      // تصفير المحاولات الفاشلة وتحديث آخر تسجيل دخول
      db.prepare(`
        UPDATE users 
        SET failed_attempts = 0, locked_until = NULL, last_login_at = CURRENT_TIMESTAMP 
        WHERE id = ?
      `).run(user.id);

      // استخراج عضوية المزرعة الافتراضية بترتيب ثابت
      const memberships = db.prepare(`
        SELECT m.farm_id, m.role, f.name as farm_name, f.location as farm_location
        FROM memberships m
        JOIN farms f ON m.farm_id = f.id
        WHERE m.user_id = ?
        ORDER BY m.rowid ASC
      `).all(user.id);

      if (!user.is_system_admin && memberships.length === 0) {
        return res.status(403).json({
          success: false,
          error: 'لا توجد مزرعة نشطة مرتبطة بهذا الحساب. يرجى التواصل مع مالك المزرعة'
        });
      }

      let activeFarmId = memberships[0]?.farm_id || 'farm-default';
      let activeRole = memberships[0]?.role || (user.is_system_admin ? 'owner' : 'farmer');

      // إنشاء جلسة آمنة
      const sessionToken = crypto.randomBytes(32).toString('base64url');
      const tokenHash = crypto.createHash('sha256').update(sessionToken).digest('hex');
      const sessionId = `sess-${crypto.randomUUID()}`;
      const expiresAt = new Date(now + 12 * 60 * 60 * 1000).toISOString(); // 12 hours sliding

      db.prepare(`
        INSERT INTO sessions (id, token_hash, user_id, active_farm_id, expires_at, ip, user_agent)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(sessionId, tokenHash, user.id, activeFarmId, expiresAt, clientIp, String(req.headers['user-agent'] || 'unknown').slice(0, 512));

      // إرسال الكوكيز المشفرة الآمنة
      res.cookie('cowmonitor_session', sessionToken, getSessionCookieOptions());

      logAudit(user.id, activeFarmId, 'LOGIN_SUCCESS', 'session', sessionId, null, clientIp);

      return res.json({
        success: true,
        // التوكن يُسلَّم عبر كوكي HttpOnly فقط؛ لا يُعاد في الجسم إلا في بيئة الاختبار الآلي
        ...(process.env.NODE_ENV === 'test' ? { token: sessionToken } : {}),
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          isSystemAdmin: Boolean(user.is_system_admin)
        },
        activeFarmId,
        role: activeRole,
        permissions: getUserPermissionsList(activeRole, Boolean(user.is_system_admin)),
        memberships
      });
    } catch (err) {
      return handleRouteError(res, err, 'حدث خطأ أثناء تسجيل الدخول');
    }
  });

  // 2. POST /api/auth/logout - تسجيل الخروج للجلسة الحالية
  router.post('/logout', requireAuth, (req, res) => {
    try {
      db.prepare(`
        UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(req.session.id);

      res.clearCookie('cowmonitor_session', getClearCookieOptions());
      logAudit(req.user.id, req.session.active_farm_id, 'LOGOUT', 'session', req.session.id, null, req.ip);

      if (typeof onLogout === 'function') {
        try { onLogout({ type: 'logout', sessionId: req.session.id, userId: req.user.id }); } catch {}
      }

      return res.json({ success: true, message: 'تم تسجيل الخروج بنجاح' });
    } catch (err) {
      return handleRouteError(res, err, 'حدث خطأ أثناء تسجيل الخروج');
    }
  });

  // 3. POST /api/auth/logout-all - تسجيل الخروج من كافة الأجهزة والجلسات
  router.post('/logout-all', requireAuth, (req, res) => {
    try {
      db.prepare(`
        UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ?
      `).run(req.user.id);

      res.clearCookie('cowmonitor_session', getClearCookieOptions());
      logAudit(req.user.id, null, 'LOGOUT_ALL_SESSIONS', 'user', req.user.id, null, req.ip);

      if (typeof onLogout === 'function') {
        try { onLogout({ type: 'logout-all', userId: req.user.id }); } catch {}
      }

      return res.json({ success: true, message: 'تم إنهاء كافة جلسات الحساب على جميع الأجهزة' });
    } catch (err) {
      return handleRouteError(res, err, 'حدث خطأ أثناء إنهاء الجلسات');
    }
  });

  // 4. GET /api/auth/me - جلب الملف الشخصي والصلاحيات النشطة
  router.get('/me', requireAuth, requireFarmMember, (req, res) => {
    try {
      const memberships = db.prepare(`
        SELECT m.farm_id, m.role, f.name as farm_name, f.location as farm_location
        FROM memberships m
        JOIN farms f ON m.farm_id = f.id
        WHERE m.user_id = ?
      `).all(req.user.id);

      const activeFarm = db.prepare('SELECT id, name, location FROM farms WHERE id = ?').get(req.farmId);

      return res.json({
        success: true,
        user: req.user,
        activeFarm,
        activeFarmId: req.farmId,
        role: req.userRole,
        permissions: getUserPermissionsList(req.userRole, req.user.is_system_admin),
        memberships
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب بيانات الجلسة الحالية');
    }
  });

  // 5. POST /api/auth/switch-farm - تبديل المزرعة النشطة
  router.post('/switch-farm', requireAuth, (req, res) => {
    try {
      const { farmId } = req.body || {};
      if (!farmId || typeof farmId !== 'string') {
        return res.status(400).json({ success: false, error: 'معرّف المزرعة مطلوب' });
      }

      // التحقق من أن المستخدم عضو في المزرعة الهدف أو مدير نظام
      let role = 'owner';
      if (!req.user.is_system_admin) {
        const mem = db.prepare('SELECT role FROM memberships WHERE user_id = ? AND farm_id = ?').get(req.user.id, farmId);
        if (!mem) {
          return res.status(403).json({ success: false, error: 'ليس لديك عضوية في هذه المزرعة' });
        }
        role = mem.role;
      }

      const farm = db.prepare('SELECT id, name, location FROM farms WHERE id = ?').get(farmId);
      if (!farm) {
        return res.status(404).json({ success: false, error: 'المزرعة غير موجودة' });
      }

      // تحديث المزرعة النشطة في الجلسة
      db.prepare('UPDATE sessions SET active_farm_id = ? WHERE id = ?').run(farmId, req.session.id);
      req.session.active_farm_id = farmId;

      logAudit(req.user.id, farmId, 'SWITCH_FARM', 'farm', farmId, { newFarm: farm.name }, req.ip);

      if (typeof onLogout === 'function') {
        try { onLogout({ type: 'switch-farm', sessionId: req.session.id, userId: req.user.id, farmId, role }); } catch {}
      }

      return res.json({
        success: true,
        activeFarmId: farmId,
        activeFarm: farm,
        role: role,
        permissions: getUserPermissionsList(role, req.user.is_system_admin),
        message: `تم التبديل بنجاح إلى ${farm.name}`
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تبديل المزرعة');
    }
  });

  // 6. POST /api/auth/change-password - تغيير كلمة المرور
  router.post('/change-password', requireAuth, async (req, res) => {
    try {
      // منع تخمين كلمة المرور الحالية بجلسة مسروقة (بدون قفل الحساب)
      if (!checkLoginRateLimit(`chpw:${req.user.id}`)) {
        return res.status(429).json({ success: false, error: 'محاولات كثيرة جداً، يرجى الانتظار دقيقة' });
      }
      const { currentPassword, newPassword } = req.body || {};

      if (!currentPassword || !newPassword || typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
        return res.status(400).json({ success: false, error: 'كلمة المرور الحالية والجديدة مطلوبتان' });
      }

      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      const isMatch = await verifyPassword(currentPassword, user.password_hash);

      if (!isMatch) {
        return res.status(401).json({ success: false, error: 'كلمة المرور الحالية غير صحيحة' });
      }

      const policyCheck = validatePasswordStrength(newPassword);
      if (!policyCheck.valid) {
        return res.status(400).json({ success: false, error: policyCheck.error });
      }

      const newHash = await hashPassword(newPassword);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, user.id);

      // إلغاء كافة الجلسات الأخرى عدا الجلسة الحالية
      db.prepare('UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND id != ?').run(user.id, req.session.id);

      if (typeof onLogout === 'function') {
        try { onLogout({ type: 'change-password', sessionId: req.session.id, userId: user.id }); } catch {}
      }

      logAudit(user.id, req.session.active_farm_id, 'PASSWORD_CHANGED', 'user', user.id, null, req.ip);

      return res.json({ success: true, message: 'تم تغيير كلمة المرور بنجاح وإنهاء بقية الجلسات القديمة' });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تغيير كلمة المرور');
    }
  });

  // 7. POST /api/auth/farms/:farmId/invitations - إنشاء دعوة لعضو جديد (Owner / Admin فقط داخل المزرعة المستهدفة)
  router.post('/farms/:farmId/invitations', requireAuth, requireFarmMember, (req, res) => {
    try {
      const { email, role } = req.body || {};
      const { farmId } = req.params;

      if (!farmId || typeof farmId !== 'string') {
        return res.status(400).json({ success: false, error: 'معرّف المزرعة غير صالح' });
      }

      const targetFarm = db.prepare('SELECT id FROM farms WHERE id = ?').get(farmId);
      if (!targetFarm) {
        return res.status(404).json({ success: false, error: 'المزرعة غير موجودة' });
      }

      // التحقق الصارم من الصلاحية على المزرعة الهدف في :farmId وليس المزرعة النشطة فقط (منع IDOR عبر المزارع)
      if (!req.user.is_system_admin) {
        const targetMembership = db.prepare('SELECT role FROM memberships WHERE user_id = ? AND farm_id = ?').get(req.user.id, farmId);
        if (!targetMembership || !hasPermission(targetMembership.role, PERMISSIONS.MANAGE_USERS_AND_INVITES, false)) {
          logAudit(req.user.id, farmId, 'CROSS_TENANT_INVITE_DENIED', 'farm', farmId, { activeFarmId: req.farmId }, req.ip);
          return res.status(403).json({
            success: false,
            error: 'ACCESS_DENIED: لا تملك صلاحية دعوة أعضاء لهذه المزرعة'
          });
        }
      }

      if (!email || typeof email !== 'string' || !email.includes('@')) {
        return res.status(400).json({ success: false, error: 'البريد الإلكتروني المدخل غير صالح' });
      }

      const validRoles = ['owner', 'vet', 'farmer'];
      if (!role || !validRoles.includes(role)) {
        return res.status(400).json({ success: false, error: 'الدور المطلوب غير صالح (owner, vet, farmer)' });
      }

      const normalizedEmail = email.trim().toLowerCase();

      // توليد رمز دعوة آمن 32 بايت (صالح لمدة 72 ساعة)
      const rawToken = crypto.randomBytes(32).toString('base64url');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const inviteId = `inv-${crypto.randomUUID()}`;
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();

      db.prepare(`
        INSERT INTO invitations (id, farm_id, email, role, token_hash, invited_by, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(inviteId, farmId, normalizedEmail, role, tokenHash, req.user.id, expiresAt);

      logAudit(req.user.id, farmId, 'CREATE_INVITATION', 'invitation', inviteId, { email: normalizedEmail, role }, req.ip);

      // الرابط يُعاد لمالك المزرعة ليرسله يدوياً عبر الواتساب أو وسيلة أخرى
      const inviteUrl = `/invite?token=${rawToken}`;

      return res.status(201).json({
        success: true,
        invitationId: inviteId,
        token: rawToken,
        inviteUrl,
        expiresAt,
        message: 'تم إنشاء رابط الدعوة بنجاح، يمكنك نسخه ومشاركته مع العضو الجديد'
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر إنشاء الدعوة');
    }
  });

  // 8. GET /api/auth/invitations/:token - معاينة تفاصيل الدعوة
  router.get('/invitations/:token', (req, res) => {
    try {
      const { token } = req.params;
      if (!token || typeof token !== 'string' || token.length > 256) {
        return res.status(400).json({ success: false, error: 'رمز الدعوة غير صالح' });
      }
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

      const invite = db.prepare(`
        SELECT i.id, i.email, i.role, i.expires_at, i.accepted_at, f.name as farm_name, f.location as farm_location
        FROM invitations i
        JOIN farms f ON i.farm_id = f.id
        WHERE i.token_hash = ?
      `).get(tokenHash);

      if (!invite) {
        return res.status(404).json({ success: false, error: 'رابط الدعوة غير صالح أو غير موجود' });
      }

      if (invite.accepted_at) {
        return res.status(410).json({ success: false, error: 'تم استخدام رابط الدعوة هذا مسبقاً' });
      }

      if (new Date(invite.expires_at).getTime() < Date.now()) {
        return res.status(410).json({ success: false, error: 'انتهت صلاحية رابط الدعوة (صالح لـ 72 ساعة فقط)' });
      }

      return res.json({
        success: true,
        invitation: {
          email: invite.email,
          role: invite.role,
          farmName: invite.farm_name,
          farmLocation: invite.farm_location,
          expiresAt: invite.expires_at
        }
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر معاينة الدعوة');
    }
  });

  // 9. POST /api/auth/accept-invitation - قبول الدعوة وتفعيل العضوية
  router.post('/accept-invitation', async (req, res) => {
    try {
      const { token, name, password } = req.body || {};
      if (!token || typeof token !== 'string' || token.length > 256) {
        return res.status(400).json({ success: false, error: 'رمز الدعوة مطلوب' });
      }

      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const invite = db.prepare(`
        SELECT * FROM invitations WHERE token_hash = ?
      `).get(tokenHash);

      if (!invite || invite.accepted_at || new Date(invite.expires_at).getTime() < Date.now()) {
        return res.status(400).json({ success: false, error: 'رابط الدعوة غير صالح أو منتهي الصلاحية' });
      }

      const existingUser = db.prepare('SELECT id, is_active FROM users WHERE email = ? COLLATE NOCASE').get(invite.email);
      let newPasswordHash = null;
      let cleanName = null;

      if (existingUser) {
        if (!existingUser.is_active) {
          return res.status(403).json({ success: false, error: 'هذا الحساب معطل ولا يمكن تفعيل الدعوة له' });
        }
      } else {
        if (!name || typeof name !== 'string' || !name.trim() || name.trim().length > 100 || !password || typeof password !== 'string') {
          return res.status(400).json({ success: false, error: 'الاسم وكلمة المرور مطلوبان لإنشاء الحساب الجديد' });
        }
        const strength = validatePasswordStrength(password);
        if (!strength.valid) {
          return res.status(400).json({ success: false, error: strength.error });
        }
        cleanName = name.trim();
        newPasswordHash = await hashPassword(password);
      }

      let userId = existingUser ? existingUser.id : `usr-${crypto.randomUUID()}`;
      let conflictRace = false;
      let lastOwnerConflict = false;

      try {
      db.transaction(() => {
        // وسم الدعوة ذرياً لمنع قبولها مرتين بالتوازي
        const markRes = db.prepare(
          'UPDATE invitations SET accepted_at = CURRENT_TIMESTAMP WHERE id = ? AND accepted_at IS NULL'
        ).run(invite.id);
        if (markRes.changes !== 1) {
          conflictRace = true;
          return;
        }

        if (!existingUser) {
          db.prepare(`
            INSERT INTO users (id, email, name, password_hash)
            VALUES (?, ?, ?, ?)
          `).run(userId, invite.email, cleanName, newPasswordHash);
        }

        // 🛡️ منع تخفيض رتبة المالك الأخير عبر دعوة تستهدف بريده (الـ upsert أدناه يستبدل الدور)
        const prevMembership = db.prepare('SELECT role FROM memberships WHERE user_id = ? AND farm_id = ?').get(userId, invite.farm_id);
        if (prevMembership?.role === 'owner' && invite.role !== 'owner') {
          const owners = db.prepare("SELECT COUNT(*) AS c FROM memberships WHERE farm_id = ? AND role = 'owner'").get(invite.farm_id).c;
          if (owners <= 1) {
            lastOwnerConflict = true;
            throw new Error('LAST_OWNER_PROTECTED');
          }
        }

        // إضافة العضوية في المزرعة
        db.prepare(`
          INSERT INTO memberships (user_id, farm_id, role)
          VALUES (?, ?, ?)
          ON CONFLICT(user_id, farm_id) DO UPDATE SET role = excluded.role
        `).run(userId, invite.farm_id, invite.role);
      })();
      } catch (txErr) {
        if (!lastOwnerConflict) throw txErr;
      }

      if (lastOwnerConflict) {
        return res.status(409).json({ success: false, error: 'لا يمكن تخفيض رتبة المالك الأخير للمزرعة عبر دعوة' });
      }

      if (conflictRace) {
        return res.status(409).json({ success: false, error: 'تم قبول رابط الدعوة مسبقاً' });
      }

      logAudit(userId, invite.farm_id, 'ACCEPT_INVITATION', 'membership', `${userId}:${invite.farm_id}`, { role: invite.role }, req.ip);

      return res.json({
        success: true,
        message: 'تم قبول الدعوة والانضمام للمزرعة بنجاح! يمكنك الآن تسجيل الدخول'
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر قبول الدعوة');
    }
  });

  // 9b. POST /api/auth/reset-password - إعادة تعيين كلمة المرور عبر رمز صالح لمرة واحدة
  router.post('/reset-password', async (req, res) => {
    try {
      const clientIp = req.ip || req.connection?.remoteAddress || 'unknown';
      if (!checkLoginRateLimit(`reset:${clientIp}`)) {
        return res.status(429).json({ success: false, error: 'محاولات كثيرة جداً، يرجى الانتظار دقيقة' });
      }
      const { token, newPassword } = req.body || {};
      if (!token || typeof token !== 'string' || token.length > 256 || !newPassword || typeof newPassword !== 'string') {
        return res.status(400).json({ success: false, error: 'رمز إعادة التعيين وكلمة المرور الجديدة مطلوبان' });
      }

      const policyCheck = validatePasswordStrength(newPassword);
      if (!policyCheck.valid) {
        return res.status(400).json({ success: false, error: policyCheck.error });
      }

      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const resetRow = db.prepare(`
        SELECT * FROM password_resets WHERE token_hash = ?
      `).get(tokenHash);

      if (!resetRow || resetRow.used_at || new Date(resetRow.expires_at).getTime() < Date.now()) {
        return res.status(400).json({ success: false, error: 'رمز إعادة التعيين غير صالح أو منتهي الصلاحية' });
      }

      const newHash = await hashPassword(newPassword);
      let resetRace = false;
      db.transaction(() => {
        // استهلاك الرمز ذرياً لمنع استخدامه مرتين بالتوازي (TOCTOU)
        const markUsed = db.prepare('UPDATE password_resets SET used_at = CURRENT_TIMESTAMP WHERE id = ? AND used_at IS NULL').run(resetRow.id);
        if (markUsed.changes !== 1) {
          resetRace = true;
          return;
        }
        db.prepare('UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(newHash, resetRow.user_id);
        db.prepare('UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ?').run(resetRow.user_id);
      })();

      if (resetRace) {
        return res.status(409).json({ success: false, error: 'تم استخدام رمز إعادة التعيين مسبقاً' });
      }

      logAudit(resetRow.user_id, null, 'PASSWORD_RESET', 'user', resetRow.user_id, null, req.ip);

      if (typeof onLogout === 'function') {
        try { onLogout({ type: 'logout-all', userId: resetRow.user_id }); } catch {}
      }

      return res.json({ success: true, message: 'تمت إعادة تعيين كلمة المرور وإنهاء كافة الجلسات السابقة بنجاح' });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر إعادة تعيين كلمة المرور');
    }
  });

  // 10. GET /api/auth/audit-logs - عرض سجل التدقيق
  router.get('/audit-logs', requireAuth, requireFarmMember, requirePermission(PERMISSIONS.VIEW_AUDIT_LOGS), (req, res) => {
    try {
      let logs;
      if (req.user.is_system_admin) {
        logs = db.prepare(`
          SELECT a.*, u.name as user_name, u.email as user_email, f.name as farm_name
          FROM audit_log a
          LEFT JOIN users u ON a.user_id = u.id
          LEFT JOIN farms f ON a.farm_id = f.id
          ORDER BY a.created_at DESC
          LIMIT 100
        `).all();
      } else {
        logs = db.prepare(`
          SELECT a.*, u.name as user_name, u.email as user_email
          FROM audit_log a
          LEFT JOIN users u ON a.user_id = u.id
          WHERE a.farm_id = ?
          ORDER BY a.created_at DESC
          LIMIT 100
        `).all(req.farmId);
      }

      return res.json({ success: true, logs });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب سجل التدقيق');
    }
  });

  return router;
}
