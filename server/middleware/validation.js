/**
 * 🛡️ CowMonitor Input Validation Schemas & Sanitization Middleware
 * ------------------------------------------------------------------
 * حماية مسارات الخادم من ثغرات الحقن، فيضان البيانات، والمدخلات غير الصالحة.
 */

// Regex patterns
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const TAG_NUMBER_PATTERN = /^[A-Za-z0-9_-]{1,20}$/;
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{3,30}$/;

export const ALLOWED_BREEDS = new Set([
  'هولشتاين (Holstein)',
  'مونتبليارد (Montbéliarde)',
  'جيرسي (Jersey)',
  'براون سويس (Brown Swiss)',
  'سيمينتال (Simmental)',
  'بلدي محلي'
]);

export const ALLOWED_GROUPS = new Set([
  'حظيرة الحليب (أ)',
  'حظيرة الحليب (ب)',
  'حظيرة العزل الصحي',
  'حظيرة التجفيف',
  'حظيرة الأمهات الحوامل',
  'حظيرة حديثي الولادة'
]);

/**
 * فحص معرّفات المسار (:id, :cowId)
 */
export function validateIdParam(paramName = 'id') {
  return (req, res, next) => {
    const val = req.params[paramName];
    if (!val || typeof val !== 'string' || !ID_PATTERN.test(val)) {
      return res.status(400).json({
        success: false,
        error: `INVALID_PARAM: المعرّف '${paramName}' غير صالح أو يحتوي على أحرف غير مسموحة`
      });
    }
    next();
  };
}

/**
 * التحقق من مدخلات إضافة بقرة جديدة (POST /api/cows)
 */
export function validateCreateCow(req, res, next) {
  const { tagNumber, name, breed, group, deviceId } = req.body || {};

  if (!tagNumber || typeof tagNumber !== 'string' || !TAG_NUMBER_PATTERN.test(tagNumber.trim())) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR: رقم القرط مطلوب، ويجب أن يتكون من 1 إلى 20 حرفاً/رقماً فقط بدون رموز خاصة'
    });
  }

  if (!name || typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 50) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR: اسم البقرة مطلوب، وبحد أقصى 50 حرفاً'
    });
  }

  if (deviceId && (typeof deviceId !== 'string' || !DEVICE_ID_PATTERN.test(deviceId.trim()))) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR: معرّف الجهاز (deviceId) غير صالح (3-30 حرفاً أو رقماً)'
    });
  }

  if (breed && typeof breed === 'string' && breed.trim().length > 60) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR: سلالة البقرة طويلة جداً (أقصى حد 60 حرفاً)'
    });
  }

  if (group && typeof group === 'string' && group.trim().length > 60) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR: اسم الحظيرة أو المجموعة طويل جداً (أقصى حد 60 حرفاً)'
    });
  }

  // Sanitize
  req.body.tagNumber = tagNumber.trim();
  req.body.name = name.trim();
  if (deviceId) req.body.deviceId = deviceId.trim();
  if (breed) req.body.breed = breed.trim();
  if (group) req.body.group = group.trim();

  next();
}

/**
 * التحقق من الملاحظة البيطرية وعدم الوثوق بحقل author من العميل (POST /api/cows/:id/notes)
 */
export function validateCreateNote(req, res, next) {
  const { text } = req.body || {};

  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR: نص الملاحظة الطبية مطلوب'
    });
  }

  if (text.trim().length > 1000) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR: نص الملاحظة يتجاوز الحد الأقصى المسموح (1000 حرف)'
    });
  }

  // لا نثق بحقل author من جسم الطلب، بل نعتمد مستخدماً موثقاً أو هوية النظام البيطري
  req.trustedAuthor = req.user?.name || 'الطبيب البيطري المعتمد';
  req.body.text = text.trim();

  next();
}

/**
 * التحقق من إعدادات المزرعة والنطاقات الرقمية (PUT /api/farm/settings)
 */
export function validateFarmSettings(req, res, next) {
  const {
    farmName,
    location,
    feverThreshold,
    ruminationMinThreshold,
    activityMinThreshold,
    estrusActivityMultiplier,
    thiIndex
  } = req.body || {};

  if (feverThreshold !== undefined) {
    const fever = parseFloat(feverThreshold);
    if (isNaN(fever) || fever < 38.0 || fever > 42.0) {
      return res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR: عتبة الحمى يجب أن تكون قيمة رقمية منطقية بين 38.0°C و 42.0°C'
      });
    }
    req.body.feverThreshold = fever;
  }

  if (ruminationMinThreshold !== undefined) {
    const rum = parseInt(ruminationMinThreshold, 10);
    if (isNaN(rum) || rum < 100 || rum > 600) {
      return res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR: الحد الأدنى للاجترار يجب أن يكون بين 100 و 600 دقيقة/يوم'
      });
    }
    req.body.ruminationMinThreshold = rum;
  }

  if (activityMinThreshold !== undefined) {
    const actMin = parseInt(activityMinThreshold, 10);
    if (isNaN(actMin) || actMin < 20 || actMin > 250) {
      return res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR: الحد الأدنى لمؤشر الحركة يجب أن يكون بين 20 و 250'
      });
    }
    req.body.activityMinThreshold = actMin;
  }

  if (estrusActivityMultiplier !== undefined) {
    const mult = parseFloat(estrusActivityMultiplier);
    if (isNaN(mult) || mult < 1.1 || mult > 5.0) {
      return res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR: مضاعف نشاط الشبق يجب أن يكون بين 1.1 و 5.0'
      });
    }
    req.body.estrusActivityMultiplier = mult;
  }

  if (thiIndex !== undefined) {
    const thi = parseFloat(thiIndex);
    if (isNaN(thi) || thi < 50.0 || thi > 100.0) {
      return res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR: مؤشر الإجهاد الحراري (THI) يجب أن يكون بين 50.0 و 100.0'
      });
    }
    req.body.thiIndex = thi;
  }

  if (farmName !== undefined) {
    if (typeof farmName !== 'string' || farmName.trim().length === 0 || farmName.length > 100) {
      return res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR: اسم المزرعة يجب أن يكون بين 1 و 100 حرف'
      });
    }
    req.body.farmName = farmName.trim();
  }

  if (location !== undefined) {
    if (typeof location !== 'string' || location.length > 150) {
      return res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR: موقع المزرعة لا يتجاوز 150 حرفاً'
      });
    }
    req.body.location = location.trim();
  }

  if (req.body?.thiStatus !== undefined) {
    if (typeof req.body.thiStatus !== 'string' || req.body.thiStatus.trim().length > 120) {
      return res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR: وصف حالة الإجهاد الحراري (thiStatus) لا يتجاوز 120 حرفاً'
      });
    }
    req.body.thiStatus = req.body.thiStatus.trim();
  }

  next();
}

/**
 * معالج الأخطاء المركزي لحجب تفاصيل الاستثناءات في بيئة الإنتاج
 */
export function handleRouteError(res, err, fallbackMsg = 'حدث خطأ داخلي في الخادم') {
  console.error('[Server Route Exception]:', err);
  const isProd = process.env.NODE_ENV === 'production';
  return res.status(500).json({
    success: false,
    error: isProd ? fallbackMsg : (err.message || fallbackMsg)
  });
}
