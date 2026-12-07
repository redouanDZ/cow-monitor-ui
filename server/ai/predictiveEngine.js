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

/**
 * 2. خوارزمية كشف الشبق والنافذة الذهبية للتلقيح الاصطناعي (Estrus & Golden Window)
 * مبنية على القاعدة البيطرية الدولية (AM-PM Insemination Timing Rule)
 */
export function analyzeEstrus(cow, customBaseline = null) {
  const currentActivity = cow.activity_index ?? cow.activityIndex ?? 100;
  const currentRumination = cow.rumination ?? 450;
  const currentTemp = cow.temperature ?? 38.5;

  const baseline = customBaseline || getCowBaseline(cow.id, cow);

  const zActivity = calculateZScore(currentActivity, baseline.meanActivity, baseline.stdActivity);
  const zRumination = calculateZScore(currentRumination, baseline.meanRumination, baseline.stdRumination);
  const zTemp = calculateZScore(currentTemp, baseline.meanTemp, baseline.stdTemp);

  // Logistic Regression Probability Model:
  // P(Estrus) = 1 / (1 + exp(-(1.35 * zAct - 1.15 * zRum + 0.45 * zTemp - 3.2)))
  const logit = 1.35 * zActivity - 1.15 * zRumination + 0.45 * zTemp - 3.2;
  const rawProb = 1.0 / (1.0 + Math.exp(-logit));
  const estrusProbability = Math.min(99, Math.max(3, Math.round(rawProb * 100)));

  const isHeatConfirmed = zActivity >= 2.0 && (zRumination <= -1.2 || zTemp >= 1.0);

  // AM-PM Insemination Window Calculation
  // Biological norm: Peak sustained spike typically detected ~8 hours from behavioral onset
  const estimatedHoursSinceOnset = isHeatConfirmed ? 8.0 : 0;
  const optimalWindowStart = 6.0;   // 6h post-onset
  const optimalWindowPeakEnd = 16.0; // 16h post-onset (Golden Peak)
  const windowExpiry = 22.0;         // 22h post-onset

  let remainingHoursInWindow = 0;
  let conceptionRate = 15;
  let stageLabel = 'طبيعي (خارج دورة الشبق)';
  let timingUrgency = 'none';

  const isActiveEstrus = isHeatConfirmed || cow.status === 'estrus' || estrusProbability >= 70;
  if (isActiveEstrus) {
    remainingHoursInWindow = Math.max(0, Math.round(windowExpiry - estimatedHoursSinceOnset));

    if (estimatedHoursSinceOnset < optimalWindowStart) {
      stageLabel = '⏳ بداية طور الهياج (Pre-Ovulation) - تجهيز قشة التلقيح';
      conceptionRate = 45;
      timingUrgency = 'prepare';
    } else if (estimatedHoursSinceOnset <= optimalWindowPeakEnd) {
      stageLabel = '🔥 ذروة الخصوبة الفائقة (النافذة الذهبية للتلقيح الاصطناعي)';
      conceptionRate = 92;
      timingUrgency = 'optimal_now';
    } else if (estimatedHoursSinceOnset <= windowExpiry) {
      stageLabel = '⚠️ نافذة متأخرة للتلقيح (Late Metestrus)';
      conceptionRate = 58;
      timingUrgency = 'late';
    } else {
      stageLabel = 'انتهت فترة الإباضة المثالية';
      conceptionRate = 20;
      timingUrgency = 'expired';
    }
  }

  return {
    isEstrus: isHeatConfirmed || cow.status === 'estrus',
    estrusProbability,
    stage: stageLabel,
    timingUrgency,
    zScores: {
      activity: zActivity,
      rumination: zRumination,
      temperature: zTemp
    },
    deviations: {
      activitySpikeRatio: Number((currentActivity / baseline.meanActivity).toFixed(2)),
      ruminationDropMins: Math.round(baseline.meanRumination - currentRumination)
    },
    inseminationWindow: {
      hoursRemaining: remainingHoursInWindow,
      conceptionRate,
      recommendedTiming: isActiveEstrus
        ? `أفضل وقت للتلقيح: خلال الـ ${remainingHoursInWindow} ساعة القادمة (نسبة نجاح الإخصاب المتوقعة: ${conceptionRate}%).`
        : 'البقرة في مرحلة راحة تناسلية ولا تتطلب تدخلاً حالياً.'
    }
  };
}

/**
 * 3. خوارزمية التنبؤ المبكر بالتهاب الضرع والأمراض الأيضية (Pre-Clinical Mastitis & Sickness)
 * ترصد المرض قبل ظهور الأعراض السريرية بـ 24-48 ساعة عبر هبوط الاجترار وتغير الحرارة الكامنة
 */
export function predictHealthRisks(cow, customBaseline = null) {
  const temp = cow.temperature ?? 38.5;
  const rumination = cow.rumination ?? 450;
  const activity = cow.activity_index ?? cow.activityIndex ?? 100;

  const baseline = customBaseline || getCowBaseline(cow.id, cow);

  const zTemp = calculateZScore(temp, baseline.meanTemp, baseline.stdTemp);
  const zRum = calculateZScore(rumination, baseline.meanRumination, baseline.stdRumination);
  const zAct = calculateZScore(activity, baseline.meanActivity, baseline.stdActivity);

  const indicators = [];
  let riskScore = 8;
  let suspectedDisease = 'حالة صحية ممتازة ومستقرة';
  let recommendedAction = 'متابعة الرعاية والتغذية الروتينية.';
  let leadTime = 'متابعة دورية';

  // 1. Rumination Deficit (Sharpest biomarker of metabolic or inflammatory onset)
  if (zRum <= -3.0) {
    riskScore += 50;
    indicators.push(`هبوط حاد في زمن الاجترار (${rumination} د - انحراف Z: ${zRum}σ)`);
  } else if (zRum <= -1.8) {
    riskScore += 28;
    indicators.push(`تراجع ملحوظ في نشاط الاجترار (${rumination} د بدلاً من ${baseline.meanRumination} د)`);
  }

  // 2. Sub-Febrile or Acute Pyrexia (Hyperthermia)
  if (zTemp >= 3.5 || temp >= 40.0) {
    riskScore += 45;
    indicators.push(`حمى حرجة شديدة (${temp}°C - انحراف Z: ${zTemp}σ)`);
  } else if (zTemp >= 1.6 || temp >= 39.3) {
    riskScore += 24;
    indicators.push(`ارتفاع حراري مبكر ينبئ ببداية عدوى بكتيرية (${temp}°C)`);
  }

  // 3. Movement Depletion & Lethargy
  if (zAct <= -2.0) {
    riskScore += 20;
    indicators.push(`خمول حركي واضح وركود غير معتاد (Z: ${zAct}σ)`);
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
    suspectedDisease = 'بداية اضطراب تخمر الكرش / حموضة خفيفة (SARA - Subacute Ruminal Acidosis)';
    recommendedAction = 'تعديل نسبة الألياف في العليقة وتوفير بيكربونات الصوديوم وإعادة قياس الاجترار بعد 4 ساعات.';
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
      rumination: zRum,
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
    return { isCalvingImminent: false, calvingProbability: 0, probability: 0, hoursEstimate: 'غير منطبق', status: 'ليست في الثلث الأخير من الحمل' };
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
  const rumination = cow.rumination ?? 450;
  const baseline = customBaseline || getCowBaseline(cow.id, cow);

  const zAct = calculateZScore(activity, baseline.meanActivity, baseline.stdActivity);

  let lamenessRisk = 10;
  let severityLabel = 'حركة طبيعية وممشى سليم';
  let actionAdvice = 'لا توجد علامات عرج.';

  if (zAct <= -2.5 && rumination >= 400) {
    // Cow has normal rumination (not sick systemically) but avoids moving -> Local musculoskeletal issue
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
  const rhDecimal = relativeHumidity / 100;
  const thi = 0.8 * ambientTemp + rhDecimal * (ambientTemp - 14.4) + 46.4;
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
