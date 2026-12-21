/**
 * 🧠 CowMonitor Enterprise AI Predictive Veterinary Engine v2.0
 * -----------------------------------------------------------------
 * خوارزميات الذكاء الاصطناعي البيطري المتقدم والتعلم الآلي (Production Veterinary ML)
 * 
 * 1. Adaptive Gaussian Baselines & Z-Score Analysis (خطوط الأساس الديناميكية المعايرة فردياً لكل بقرة)
 * 2. Estrus Detection & AM-PM Golden Insemination Window Engine (خوارزمية الشبق وحساب النافذة الذهبية للتلقيح)
 * 3. Pre-Clinical Mastitis & Sickness Predictor (التنبؤ المبكر بالتهاب الضرع قبل 24-48 ساعة)
 * 4. Calving Hypothermia & Restlessness Detector (التنبؤ بموعد الولادة عبر هبوط الحرارة قبل المخاض)
 * 5. Sub-Clinical Lameness & Locomotion Deficit Scoring (الكشف المبكر عن العرج وإصابات الحوافر)
 * 6. Dynamic Heat Stress Index (THI) & Milk Yield Loss Estimation (مؤشر الإجهاد الحراري)
 */

import db from '../database.js';

/**
 * 1. حساب الانحراف المعياري المعياري (Z-Score Standardized Deviation)
 * Z = (Value - Mean) / StdDev
 */
export function calculateZScore(value, mean, stdDev) {
  if (!stdDev || stdDev <= 0.001) return 0;
  return Number(((value - mean) / stdDev).toFixed(2));
}

/**
 * جلب خط الأساس الديناميكي للبقرة (Dynamic Rolling Baseline)
 * يتم استرجاعه من قاعدة البيانات أو احتسابه كـ baseline افتراضي
 */
export function getCowBaseline(cowId, cowFallback = {}) {
  try {
    const row = db.prepare('SELECT * FROM cow_baselines WHERE cow_id = ?').get(cowId);
    if (row) {
      return {
        meanTemp: row.mean_temp ?? 38.5,
        stdTemp: row.std_temp ?? 0.25,
        meanActivity: row.mean_activity ?? 100.0,
        stdActivity: row.std_activity ?? 18.0,
        meanRumination: row.mean_rumination ?? 480.0,
        stdRumination: row.std_rumination ?? 35.0
      };
    }
  } catch {
    // Database might be initializing or mock mode
  }

  return {
    meanTemp: cowFallback.temperature ?? 38.5,
    stdTemp: 0.25,
    meanActivity: cowFallback.activity_index ?? cowFallback.activityIndex ?? 100.0,
    stdActivity: 18.0,
    meanRumination: cowFallback.rumination ?? 480.0,
    stdRumination: 35.0
  };
}

export const ESTRUS_WINDOW = {
  optimalStartHours: 6.0,
  optimalEndHours: 16.0,
  expiryHours: 22.0
};

function parseEstrusTimestampMs(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.getTime();
  }
  const str = String(value).trim();
  if (!str) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(str)
    ? `${str.replace(' ', 'T')}Z`
    : str;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/**
 * Pure, DB-free helper that resolves the current estrus sub-stage from elapsed hours.
 */
export function resolveEstrusStage({ estrusStartedAt = null, nowMs = Date.now(), fallbackHours = 8.0 } = {}) {
  const startMs = parseEstrusTimestampMs(estrusStartedAt);
  const hoursSinceOnset = startMs !== null
    ? Math.max(0, (nowMs - startMs) / 3600000)
    : fallbackHours;

  const remainingHoursInWindow = Math.max(0, Math.round(ESTRUS_WINDOW.expiryHours - hoursSinceOnset));

  if (hoursSinceOnset < ESTRUS_WINDOW.optimalStartHours) {
    return {
      timingUrgency: 'prepare',
      stageLabel: '⏳ بداية طور الهياج (Pre-Ovulation) - تجهيز قشة التلقيح',
      conceptionRate: 45,
      hoursSinceOnset: Number(hoursSinceOnset.toFixed(1)),
      hoursRemaining: remainingHoursInWindow
    };
  }
  if (hoursSinceOnset <= ESTRUS_WINDOW.optimalEndHours) {
    return {
      timingUrgency: 'optimal_now',
      stageLabel: '🔥 ذروة الخصوبة الفائقة (النافذة الذهبية للتلقيح الاصطناعي)',
      conceptionRate: 92,
      hoursSinceOnset: Number(hoursSinceOnset.toFixed(1)),
      hoursRemaining: remainingHoursInWindow
    };
  }
  if (hoursSinceOnset <= ESTRUS_WINDOW.expiryHours) {
    return {
      timingUrgency: 'late',
      stageLabel: '⚠️ نافذة متأخرة للتلقيح (Late Metestrus)',
      conceptionRate: 58,
      hoursSinceOnset: Number(hoursSinceOnset.toFixed(1)),
      hoursRemaining: remainingHoursInWindow
    };
  }
  return {
    timingUrgency: 'expired',
    stageLabel: 'انتهت فترة الإباضة المثالية',
    conceptionRate: 20,
    hoursSinceOnset: Number(hoursSinceOnset.toFixed(1)),
    hoursRemaining: 0
  };
}

/**
 * 2. خوارزمية كشف الشبق والنافذة الذهبية للتلقيح الاصطناعي (Estrus & Golden Window)
 * مبنية على القاعدة البيطرية الدولية (AM-PM Insemination Timing Rule)
 */
export function analyzeEstrus(cow, customBaseline = null) {
  const currentActivity = cow.activity_index ?? cow.activityIndex ?? 100;
  const currentTemp = cow.temperature ?? 38.5;

  const baseline = customBaseline || getCowBaseline(cow.id, cow);

  const zActivity = calculateZScore(currentActivity, baseline.meanActivity, baseline.stdActivity);
  const zTemp = calculateZScore(currentTemp, baseline.meanTemp, baseline.stdTemp);

  // Logistic Regression Probability Model (Activity + Temperature):
  // P(Estrus) = 1 / (1 + exp(-(1.65 * zAct + 0.65 * zTemp - 3.2)))
  const logit = 1.65 * zActivity + 0.65 * zTemp - 3.2;
  const rawProb = 1.0 / (1.0 + Math.exp(-logit));
  const estrusProbability = Math.min(99, Math.max(3, Math.round(rawProb * 100)));

  const isHeatConfirmed = zActivity >= 2.0 && (zTemp >= 0.8 || zActivity >= 3.0);
  const estrusStartedAt = cow.estrus_started_at ?? cow.estrusStartedAt ?? null;

  let remainingHoursInWindow = 0;
  let conceptionRate = 15;
  let stageLabel = 'طبيعي (خارج دورة الشبق)';
  let timingUrgency = 'none';
  let hoursSinceOnset = 0;

  const isActiveEstrus = isHeatConfirmed || cow.status === 'estrus' || estrusProbability >= 70;
  if (isActiveEstrus) {
    // Use real estrus onset timestamp when available; preserve 8.0h biological norm fallback when absent
    const resolved = resolveEstrusStage({
      estrusStartedAt,
      fallbackHours: isHeatConfirmed || cow.status === 'estrus' ? 8.0 : 0
    });
    timingUrgency = resolved.timingUrgency;
    stageLabel = resolved.stageLabel;
    conceptionRate = resolved.conceptionRate;
    remainingHoursInWindow = resolved.hoursRemaining;
    hoursSinceOnset = resolved.hoursSinceOnset;
  }

  return {
    isEstrus: isHeatConfirmed || cow.status === 'estrus',
    estrusProbability,
    stage: stageLabel,
    timingUrgency,
    estrusStartedAt,
    hoursSinceOnset,
    zScores: {
      activity: zActivity,
      temperature: zTemp
    },
    deviations: {
      activitySpikeRatio: baseline.meanActivity > 0 ? Number((currentActivity / baseline.meanActivity).toFixed(2)) : 1.0
    },
    inseminationWindow: {
      hoursRemaining: remainingHoursInWindow,
      conceptionRate,
      recommendedTiming: isActiveEstrus
        ? (timingUrgency === 'expired'
            ? `انتهت النافذة المثالية للتلقيح (${hoursSinceOnset} ساعة منذ البداية، نسبة الإخصاب المتوقعة: ${conceptionRate}%).`
            : `أفضل وقت للتلقيح: خلال الـ ${remainingHoursInWindow} ساعة القادمة (نسبة نجاح الإخصاب المتوقعة: ${conceptionRate}%).`)
        : 'البقرة في مرحلة راحة تناسلية ولا تتطلب تدخلاً حالياً.'
    }
  };
}

/**
 * 3. خوارزمية التنبؤ المبكر بالتهاب الضرع والأمراض الأيضية (Pre-Clinical Mastitis & Sickness)
 * ترصد المرض قبل ظهور الأعراض السريرية بـ 24-48 ساعة عبر هبوط الحركة وتغير الحرارة الكامنة
 */
export function predictHealthRisks(cow, customBaseline = null) {
  const temp = cow.temperature ?? 38.5;
  const activity = cow.activity_index ?? cow.activityIndex ?? 100;

  const baseline = customBaseline || getCowBaseline(cow.id, cow);

  const zTemp = calculateZScore(temp, baseline.meanTemp, baseline.stdTemp);
  const zAct = calculateZScore(activity, baseline.meanActivity, baseline.stdActivity);

  const indicators = [];
  let riskScore = 8;
  let suspectedDisease = 'حالة صحية ممتازة ومستقرة';
  let recommendedAction = 'متابعة الرعاية والتغذية الروتينية.';
  let leadTime = 'متابعة دورية';

  // 1. Movement Depletion & Lethargy
  if (zAct <= -2.5) {
    riskScore += 45;
    indicators.push(`خمول حركي حاد وتوقف عن النشاط (${activity} - انحراف Z: ${zAct}σ)`);
  } else if (zAct <= -1.5) {
    riskScore += 24;
    indicators.push(`تراجع ملحوظ في مؤشر الحركة (${activity} بدلاً من ${baseline.meanActivity})`);
  }

  // 2. Sub-Febrile or Acute Pyrexia (Hyperthermia)
  if (zTemp >= 3.5 || temp >= 40.0) {
    riskScore += 48;
    indicators.push(`حمى حرجة شديدة (${temp}°C - انحراف Z: ${zTemp}σ)`);
  } else if (zTemp >= 1.6 || temp >= 39.3) {
    riskScore += 28;
    indicators.push(`ارتفاع حراري مبكر ينبئ ببداية عدوى بكتيرية (${temp}°C)`);
  }

  riskScore = Math.min(100, Math.max(5, riskScore));

  let riskLevel = 'منخفض (طبيعي)';
  if (riskScore >= 70) {
    riskLevel = 'حرج (خطر داهم)';
    suspectedDisease = 'اشتباه التهاب ضرع تحت سريري حاد (Subclinical Mastitis) أو التهاب رحم';
    recommendedAction = 'فحص فتحات الضرع فوراً باختبار كاليفورنيا (CMT)، عزل البقرة، ومراجعة الطبيب البيطري لبدء العلاج المبكر.';
    leadTime = 'إنذار مبكر: متبقي 24-36 ساعة قبل تفاقم الأعراض السريرية وتخثر الحليب';
  } else if (riskScore >= 40) {
    riskLevel = 'متوسط (إنذار وقائي)';
    suspectedDisease = 'بداية إجهاد أو وعكة صحية (انخفاض حركة مع تغير حراري)';
    recommendedAction = 'مراجعة البيئة والعليقة وفحص البقرة سريرياً مع مراقبة مؤشر الحركة خلال الساعات الأربع القادمة.';
    leadTime = 'إنذار مبكر: متبقي 36-48 ساعة قبل هبوط إنتاجية الحليب';
  }

  return {
    riskScore,
    riskLevel,
    suspectedDisease,
    indicators,
    recommendedAction,
    predictionLeadTime: leadTime,
    zScores: {
      temperature: zTemp,
      activity: zAct
    }
  };
}

/**
 * 4. خوارزمية التنبؤ بموعد الولادة (Calving Onset Prediction)
 * الأساس البيولوجي: هبوط حاد في حرارة الجسم بنحو 0.4°C - 0.7°C قبل المخاض بـ 12-24 ساعة مع زيادة نوبات القلق والوقوف
 */
export function predictCalvingOnset(cow, customBaseline = null) {
  const isPregnant = cow.status === 'pregnant' || (cow.status_label && cow.status_label.includes('حامل'));
  if (!isPregnant) {
    return {
      isCalvingImminent: false,
      calvingProbability: 0,
      probability: 0,
      hoursEstimate: 'غير منطبق',
      status: 'ليست في الثلث الأخير من الحمل',
      advice: 'لا توجد مؤشرات ولادة (البقرة غير مسجلة كحامل).',
      temperatureDropObserved: 0
    };
  }

  const temp = cow.temperature ?? 38.5;
  const activity = cow.activity_index ?? cow.activityIndex ?? 100;
  const baseline = customBaseline || getCowBaseline(cow.id, cow);

  const tempDrop = baseline.meanTemp - temp; // Pre-calving transient hypothermia
  const isHypothermic = tempDrop >= 0.40;     // Drop of 0.4°C or more
  const isRestless = activity >= 140;        // Frequent standing and lying bouts

  let calvingProb = 15;
  let status = 'فترة الحمل طبيعية';
  let advice = 'متابعة دورية مع اقتراب موعد الولادة المتوقع.';
  let hoursEstimate = '> 48 ساعة';

  if (isHypothermic && isRestless) {
    calvingProb = 92;
    status = '🚨 ولادة وشيكة جداً (Active Pre-Calving)';
    hoursEstimate = 'خلال 6 إلى 16 ساعة القادمة';
    advice = 'نقل البقرة فوراً إلى حظيرة الولادة المعقمة، وتجهيز أدوات التوليد وحبال السحب بإشراف البيطري.';
  } else if (isHypothermic) {
    calvingProb = 75;
    status = '⚠️ بدء هبوط حرارة ما قبل الولادة (Pre-Calving Drop)';
    hoursEstimate = 'خلال 14 إلى 24 ساعة';
    advice = 'مراقبة حركات ذيل البقرة وعلامات ارتخاء أربطة الحوض ونقلها لحظيرة التجهيز.';
  }

  return {
    isCalvingImminent: calvingProb >= 70,
    calvingProbability: calvingProb,
    probability: calvingProb,
    status,
    hoursEstimate,
    advice,
    temperatureDropObserved: Number(tempDrop.toFixed(2))
  };
}

/**
 * 5. خوارزمية الكشف المبكر عن العرج وإصابات الحوافر (Sub-Clinical Lameness Detection)
 * يرصد الانخفاض الحاد في نوبات المشي مع فترات ركود طويلة غير طبيعية
 */
export function detectEarlyLameness(cow, customBaseline = null) {
  const activity = cow.activity_index ?? cow.activityIndex ?? 100;
  const temp = cow.temperature ?? 38.5;
  const baseline = customBaseline || getCowBaseline(cow.id, cow);

  const zAct = calculateZScore(activity, baseline.meanActivity, baseline.stdActivity);

  let lamenessRisk = 10;
  let severityLabel = 'حركة طبيعية وممشى سليم';
  let actionAdvice = 'لا توجد علامات عرج.';

  if (zAct <= -2.5 && temp < 39.3) {
    // Cow has normal temperature (not febrile) but avoids moving -> Local musculoskeletal issue
    lamenessRisk = 82;
    severityLabel = 'اشتباه عرج في مراحله الأولى (الدرجة 2-3)';
    actionAdvice = 'فحص أظلاف البقرة فوراً وتقليم الحافر المتضرر لتفادي قرحة باطن الحافر المزمنة.';
  } else if (zAct <= -1.8) {
    lamenessRisk = 48;
    severityLabel = 'انخفاض في نوبات المشي وركود ممتد';
    actionAdvice = 'مراقبة توازن ممشى البقرة أثناء خروجها من المحلب إلى الحظيرة.';
  }

  return {
    lamenessScore: lamenessRisk,
    severityLabel,
    actionAdvice,
    isLame: lamenessRisk >= 70
  };
}

/**
 * 6. الحساب الديناميكي لمؤشر الإجهاد الحراري (THI) وتأثيره على إنتاج الحليب
 */
export function calculateTHI(ambientTemp = 31, relativeHumidity = 55) {
  const safeTemp = Number.isFinite(Number(ambientTemp)) ? Number(ambientTemp) : 31;
  const clampedRh = Math.max(0, Math.min(100, Number.isFinite(Number(relativeHumidity)) ? Number(relativeHumidity) : 55));
  const rhDecimal = clampedRh / 100;
  const thi = 0.8 * safeTemp + rhDecimal * (safeTemp - 14.4) + 46.4;
  const roundedTHI = Number(thi.toFixed(1));

  let status = 'راحة حرارية ممتازة';
  let severity = 'normal';
  let milkLossEstimate = 0;
  let advice = 'الظروف المناخية مثالية للأبقار ولا تتطلب تدخلاً.';

  if (roundedTHI >= 79) {
    status = 'إجهاد حراري حرج جداً 🚨';
    severity = 'critical';
    milkLossEstimate = 4.5;
    advice = 'خطر داهم: تشغيل فوري لجميع مراوح التهوية وبخاخات الماء كل 5 دقائق مع زيادة مياه الشرب الباردة.';
  } else if (roundedTHI >= 72) {
    status = 'إجهاد حراري معتدل ⚠️';
    severity = 'warning';
    milkLossEstimate = 2.2;
    advice = 'يُرجى تشغيل مراوح الحظائر ورش رذاذ الماء المتقطع لتفادي انخفاض كميات الحليب بنسبة 10-15%.';
  } else if (roundedTHI >= 68) {
    status = 'إجهاد حراري طفيف 🌤️';
    severity = 'mild';
    milkLossEstimate = 0.8;
    advice = 'مراقبة حركة الهواء وتوفير الظل الكافي لقطيع الأبقار.';
  }

  return {
    thiIndex: roundedTHI,
    status,
    severity,
    milkLossEstimateLiters: milkLossEstimate,
    advice,
    temp: ambientTemp,
    humidity: relativeHumidity
  };
}

/**
 * 7. التشخيص الشامل التلقائي للذكاء الاصطناعي (Master AI Diagnostics Pipeline)
 */
export function runComprehensiveAIDiagnostic(cow) {
  const baseline = getCowBaseline(cow.id, cow);

  const estrusReport = analyzeEstrus(cow, baseline);
  const healthReport = predictHealthRisks(cow, baseline);
  const calvingReport = predictCalvingOnset(cow, baseline);
  const lamenessReport = detectEarlyLameness(cow, baseline);

  return {
    cowId: cow.id,
    tagNumber: cow.tag_number || cow.tagNumber,
    name: cow.name,
    baseline,
    estrus: estrusReport,
    health: healthReport,
    calving: calvingReport,
    lameness: lamenessReport,
    generatedAt: new Date().toISOString()
  };
}
