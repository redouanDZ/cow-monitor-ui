/**
 * 🛡️ CowMonitor CSRF & Origin Validation Middleware
 * ----------------------------------------------------
 * التحقق من ترويسات Origin و Referer لحماية طلبات الجلسات (Cookie-Based Sessions)
 * من هجمات التزييف عبر المواقع (Cross-Site Request Forgery).
 */

export function createCSRFProtection() {
  const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(o => o.trim().toLowerCase())
    .filter(Boolean);

  return (req, res, next) => {
    // 1. الطرق الآمنة معفاة من فحص CSRF
    const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
    if (safeMethods.includes(req.method)) {
      return next();
    }

    // 2. مسارات إدخال الأطواق معفاة لأنها موثقة بـ HMAC وتعمل بدون كوكيز
    const normalizedPath = ((req.path || '').toLowerCase().replace(/\/+$/, '')) || '/';
    if (normalizedPath === '/api/telemetry/ingest' || normalizedPath === '/api/telemetry/lora-ingest') {
      return next();
    }

    // 3. فحص ترويسة Origin أو Referer
    let origin = req.headers.origin || null;
    if (!origin && req.headers.referer) {
      try { origin = new URL(req.headers.referer).origin; } catch { origin = 'invalid'; }
    }

    // إذا لم تتوفر أي من الترويستين، أو لم يكن هناك كوكيز للجلسة، نسمح بالمرور إذا كانت أدوات CLI أو API tokens
    if (!origin) {
      if (req.cookies && req.cookies.cowmonitor_session) {
        return res.status(403).json({
          success: false,
          error: 'CSRF_REJECTED: طلب غير موثوق لغياب ترويسة Origin المعتمدة'
        });
      }
      return next();
    }

    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      return res.status(403).json({ success: false, error: 'CSRF_BLOCKED: ترويسة Origin غير صالحة' });
    }
    const originNormalized = parsed.origin.toLowerCase();
    const hostHeader = (req.headers.host || '').toLowerCase();

    // مطابقة تامة (وليست includes) للمضيف الحالي أو لقائمة الأصول المسموحة
    const isMatchingCurrentHost = parsed.host.toLowerCase() === hostHeader;
    const isAllowedInEnv = envOrigins.includes(originNormalized);
    const isLocalDev = process.env.NODE_ENV !== 'production' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

    if (isMatchingCurrentHost || isAllowedInEnv || isLocalDev) {
      return next();
    }

    return res.status(403).json({
      success: false,
      error: 'CSRF_BLOCKED: تم حظر الطلب لعدم تطابق الأصل المصدر مع الأصول المصرح بها'
    });
  };
}

