/**
 * 🔒 CowMonitor Authentication & Farm Membership Enforcement Middleware
 * -----------------------------------------------------------------------
 * يتولى التحقق من صحة جلسات المستخدمين (Cookie أو Bearer Token)،
 * تجديد الصلاحية الانزلاقي (Sliding Window 12h مع سقف 7 أيام)،
 * عزل المزارع ومنع تسريب البيانات بين المشتركين، وفرض قيود مصفوفة الصلاحيات (RBAC).
 */

import crypto from 'crypto';
import db, { logAudit } from '../database.js';
import { hasPermission } from '../auth/permissions.js';

const SLIDING_SESSION_MS = 12 * 60 * 60 * 1000; // 12 hours sliding window
const SLIDING_RENEW_THRESHOLD_MS = 5 * 60 * 1000; // لا نكتب في قاعدة البيانات أكثر من مرة كل 5 دقائق لكل جلسة
export const ABSOLUTE_SESSION_MAX_MS = 7 * 24 * 60 * 60 * 1000; // 7 days absolute cap
const ALLOWED_RESOURCE_TABLES = new Set([
  'cows',
  'devices',
  'alerts',
  'medical_notes',
  'manual_events',
  'insemination_outcomes',
  'rule_configurations'
]);

/**
 * تحويل طوابع الوقت من SQLite (YYYY-MM-DD HH:MM:SS بتوقيت UTC) أو ISO-8601 إلى ميلي ثانية بدقة
 */
export function parseUtcTimestampMs(ts) {
  if (!ts) return NaN;
  if (typeof ts === 'number') return ts;
  const s = String(ts).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    return Date.parse(s.replace(' ', 'T') + 'Z');
  }
  return Date.parse(s);
}

/**
 * استخراج رمز الجلسة والتحقق من صلاحيتها في قاعدة البيانات
 */
export function requireAuth(req, res, next) {
  let token = null;

  // 1. استخراج الرمز من الكوكيز المشفرة
  if (req.cookies && req.cookies.cowmonitor_session) {
    token = req.cookies.cowmonitor_session;
  } else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.slice(7).trim();
  }

  if (!token || typeof token !== 'string') {
    return res.status(401).json({
      success: false,
      error: 'AUTH_REQUIRED: يرجى تسجيل الدخول للوصول إلى هذا المورد'
    });
  }

  // تجزئة الرمز بـ SHA-256 للبحث في قاعدة البيانات (حيث لا يُخزن الرمز الأصلي أبداً)
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  const sessionRow = db.prepare(`
    SELECT 
      s.id as session_id,
      s.user_id,
      s.active_farm_id,
      s.created_at as session_created_at,
      s.expires_at,
      s.revoked_at,
      u.id as user_id,
      u.email,
      u.name,
      u.is_system_admin,
      u.is_active
    FROM sessions s
    JOIN users u ON s.user_id = u.id
    WHERE s.token_hash = ? AND s.revoked_at IS NULL
  `).get(tokenHash);

  if (!sessionRow) {
    return res.status(401).json({
      success: false,
      error: 'AUTH_INVALID: الجلسة غير صالحة أو تم إنهاؤها مسبقاً'
    });
  }

  if (!sessionRow.is_active) {
    return res.status(401).json({
      success: false,
      error: 'ACCOUNT_SUSPENDED: تم تعطيل هذا الحساب، يرجى مراجعة إدارة المنظومة'
    });
  }

  const now = Date.now();
  const sessionCreated = parseUtcTimestampMs(sessionRow.session_created_at);
  const sessionExpires = parseUtcTimestampMs(sessionRow.expires_at);

  // فحص السقف المطلق للجلسة (7 أيام)
  if (!Number.isFinite(sessionCreated) || now - sessionCreated > ABSOLUTE_SESSION_MAX_MS) {
    db.prepare('UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ?').run(sessionRow.session_id);
    return res.status(401).json({
      success: false,
      error: 'SESSION_EXPIRED: انتهت صلاحية الجلسة القصوى، يرجى إعادة تسجيل الدخول'
    });
  }

  // فحص انتهاء الصلاحية الانزلاقية
  if (!Number.isFinite(sessionExpires) || now > sessionExpires) {
    db.prepare('UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ?').run(sessionRow.session_id);
    return res.status(401).json({
      success: false,
      error: 'SESSION_EXPIRED: انتهت صلاحية الجلسة'
    });
  }

  // تجديد انزلاقي للجلسة (Sliding Window Renewal)
  // كان يُنفَّذ UPDATE عند كل طلب API (ضغط كتابة غير ضروري على SQLite)؛ نجدّد فقط عند مرور 5 دقائق
  if (now + SLIDING_SESSION_MS - sessionExpires >= SLIDING_RENEW_THRESHOLD_MS) {
    const newExpiresAt = new Date(now + SLIDING_SESSION_MS).toISOString();
    db.prepare(`
      UPDATE sessions 
      SET expires_at = ?, last_seen_at = CURRENT_TIMESTAMP 
      WHERE id = ?
    `).run(newExpiresAt, sessionRow.session_id);
  }

  // إلحاق بيانات المستخدم والجلسة بالطلب
  req.user = {
    id: sessionRow.user_id,
    email: sessionRow.email,
    name: sessionRow.name,
    is_system_admin: Boolean(sessionRow.is_system_admin)
  };

  req.session = {
    id: sessionRow.session_id,
    active_farm_id: sessionRow.active_farm_id,
    token: token
  };

  next();
}

/**
 * عزل المزارع والتحقق من عضوية المستخدم الصريحة في المزرعة النشطة
 */
export function requireFarmMember(req, res, next) {
  if (!req.user || !req.session) {
    return res.status(401).json({ success: false, error: 'AUTH_REQUIRED' });
  }

  // استخراج معرّف المزرعة النشطة من الجلسة الموثقة حصراً
  let farmId = req.session.active_farm_id;

  // إذا كان مدير نظام، يمكنه الوصول لكافة المزارع
  if (req.user.is_system_admin) {
    req.farmId = farmId || 'farm-default';
    req.userRole = 'owner'; // مدير النظام يمتلك كافة صلاحيات المالك وأعلى
    return next();
  }

  if (!farmId) {
    // محاولة اختيار أول مزرعة ينتمي لها المستخدم
    const firstMembership = db.prepare(`
      SELECT farm_id, role FROM memberships WHERE user_id = ? ORDER BY id ASC LIMIT 1
    `).get(req.user.id);

    if (!firstMembership) {
      return res.status(403).json({
        success: false,
        error: 'NO_FARM_MEMBERSHIP: ليس لديك أي عضوية نشطة في مزارع الأبقار'
      });
    }

    farmId = firstMembership.farm_id;
    db.prepare('UPDATE sessions SET active_farm_id = ? WHERE id = ?').run(farmId, req.session.id);
    req.session.active_farm_id = farmId;
  }

  // التحقق من صلاحية العضوية ودور المستخدم في هذه المزرعة المحددة
  const membership = db.prepare(`
    SELECT role FROM memberships WHERE user_id = ? AND farm_id = ?
  `).get(req.user.id, farmId);

  if (!membership) {
    logAudit(req.user.id, farmId, 'UNAUTHORIZED_FARM_ACCESS_ATTEMPT', 'farm', farmId, null, req.ip);
    return res.status(403).json({
      success: false,
      error: 'FARM_ACCESS_DENIED: ليس لديك إذن بالوصول إلى بيانات هذه المزرعة'
    });
  }

  req.farmId = farmId;
  req.userRole = membership.role;

  next();
}

/**
 * التحقق من امتلاك المستخدم للصلاحية المطلوبة بحسب مصفوفة الصلاحيات (RBAC)
 */
export function requirePermission(permissionName, customMessage = null) {
  return (req, res, next) => {
    if (!req.user || !req.userRole) {
      return res.status(401).json({ success: false, error: 'AUTH_REQUIRED' });
    }

    const permitted = hasPermission(req.userRole, permissionName, req.user.is_system_admin);

    if (!permitted) {
      logAudit(
        req.user.id,
        req.farmId,
        'PERMISSION_DENIED',
        'permission',
        permissionName,
        { role: req.userRole },
        req.ip
      );

      return res.status(403).json({
        success: false,
        error: customMessage || `ACCESS_DENIED: دورك الحالي (${req.userRole}) لا يمنحك صلاحية تنفيذ العملية (${permissionName})`
      });
    }

    next();
  };
}

/**
 * التحقق من انتماء المورد لمزرعة المستخدم، وإرجاع 404 بدلاً من 403 لمنع تسريب وجود المورد
 */
export function verifyResourceBelongsToFarm(table, resourceId, farmId) {
  if (!ALLOWED_RESOURCE_TABLES.has(table)) {
    return false;
  }
  try {
    const row = db.prepare(`SELECT id FROM ${table} WHERE id = ? AND farm_id = ?`).get(resourceId, farmId);
    return Boolean(row);
  } catch {
    return false;
  }
}
