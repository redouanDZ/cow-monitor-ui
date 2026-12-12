/**
 * 📊 CowMonitor Statistical Accuracy & Ground Truth Analytics Engine
 * ------------------------------------------------------------------
 * حساب مؤشرات الدقة والحساسية الموثوقة مع فواصل الثقة (Wilson 95%)،
 * واستبعاد الأرقام التقديرية المضللة عند قلة حجم العينة (n < 20).
 */

import db from '../database.js';
import { parseUtcTimestampMs } from '../middleware/auth.js';

function appendDateFilter(col, fromDate, toDate, params) {
  let sql = '';
  if (fromDate) {
    sql += ` AND datetime(${col}) >= datetime(?)`;
    params.push(fromDate);
  }
  if (toDate) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      sql += ` AND datetime(${col}) < datetime(?, '+1 day')`;
    } else {
      sql += ` AND datetime(${col}) <= datetime(?)`;
    }
    params.push(toDate);
  }
  return sql;
}

/**
 * حساب فاصل ثقة ويلسون (Wilson Score 95% Confidence Interval) للنسب الإحصائية
 */
export function calculateWilsonScore(positive, total, confidence = 1.96) {
  if (total === null || total === undefined || total <= 0) {
    return {
      proportion: null,
      lower: null,
      upper: null,
      margin: null,
      n: 0,
      formatted: 'غير متوفر'
    };
  }

  const p = Math.max(0, Math.min(1, positive / total));
  const z = confidence;
  const z2 = z * z;
  const denominator = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const spread = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);

  const lower = Math.max(0, (center - spread) / denominator);
  const upper = Math.min(1, (center + spread) / denominator);

  return {
    proportion: Number((p * 100).toFixed(1)),
    lower: Number((lower * 100).toFixed(1)),
    upper: Number((upper * 100).toFixed(1)),
    margin: Number((((upper - lower) / 2) * 100).toFixed(1)),
    n: total,
    formatted: `${(p * 100).toFixed(1)}% [${(lower * 100).toFixed(1)}% - ${(upper * 100).toFixed(1)}%]`
  };
}

/**
 * حساب الوسيط الرياضي (Median) لمصفوفة أرقام
 */
export function calculateMedian(numbers) {
  if (!numbers || numbers.length === 0) return null;
  const sorted = [...numbers].filter(n => typeof n === 'number' && !isNaN(n)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * حساب المقاييس التشخيصية لمزرعة معينة ونطاق زمني محدد
 */
export function computeFarmAccuracyMetrics({ farmId = 'farm-default', fromDate = null, toDate = null, alertType = null, ruleVersion = null }) {
  // 1. Build date filter conditions for alerts
  let alertWhere = 'WHERE a.farm_id = ?';
  const alertParams = [farmId];

  alertWhere += appendDateFilter('a.created_at', fromDate, toDate, alertParams);
  if (alertType && alertType !== 'all') {
    alertWhere += ' AND a.type = ?';
    alertParams.push(alertType);
  }
  if (ruleVersion && ruleVersion !== 'all') {
    alertWhere += ' AND a.rule_version = ?';
    alertParams.push(ruleVersion);
  }

  // 2. Fetch alerts and their latest review
  const alertsQuery = `
    SELECT 
      a.id,
      a.type,
      a.severity,
      a.rule_version,
      a.is_shadow,
      a.created_at,
      r.id as review_id,
      r.verdict,
      r.diagnosis,
      r.response_minutes,
      r.reviewed_at
    FROM alerts a
    LEFT JOIN (
      SELECT ar.*
      FROM alert_reviews ar
      INNER JOIN (
        SELECT alert_id, MAX(id) as max_id
        FROM alert_reviews
        GROUP BY alert_id
      ) latest ON ar.id = latest.max_id
    ) r ON a.id = r.alert_id
    ${alertWhere}
    ORDER BY a.created_at DESC
  `;

  const alerts = db.prepare(alertsQuery).all(...alertParams);

  // 3. Fetch missed manual events (detected_by_system = 0)
  let manualWhere = 'WHERE m.farm_id = ? AND m.detected_by_system = 0';
  const manualParams = [farmId];
  manualWhere += appendDateFilter('m.occurred_at', fromDate, toDate, manualParams);

  const manualEvents = db.prepare(`
    SELECT id, event_type, occurred_at, detected_by_system
    FROM manual_events m
    ${manualWhere}
  `).all(...manualParams);

  // 4. Insemination outcomes for estrus conception rate
  let insemWhere = 'WHERE io.farm_id = ? AND io.alert_id IS NOT NULL AND io.pregnancy_confirmed IS NOT NULL';
  const insemParams = [farmId];
  insemWhere += appendDateFilter('io.inseminated_at', fromDate, toDate, insemParams);

  const inseminations = db.prepare(`
    SELECT id, cow_id, alert_id, pregnancy_confirmed, inseminated_at
    FROM insemination_outcomes io
    ${insemWhere}
  `).all(...insemParams);

  // 5. Total cows for weekly false alert rate
  const cowsCountRow = db.prepare('SELECT COUNT(*) as count FROM cows WHERE farm_id = ?').get(farmId);
  const totalCows = cowsCountRow?.count || 0;
  const cowDenominator = Math.max(1, totalCows);

  // Calculate period in weeks (default to min 1 week)
  let weeksInPeriod = 4;
  if (fromDate && toDate) {
    const fromMs = parseUtcTimestampMs(fromDate);
    const toMs = parseUtcTimestampMs(toDate);
    if (Number.isFinite(fromMs) && Number.isFinite(toMs) && toMs >= fromMs) {
      const diffDays = Math.max(1, (toMs - fromMs) / (1000 * 3600 * 24));
      weeksInPeriod = Math.max(1, diffDays / 7);
    }
  }

  // Keep shadow alerts isolated to byRuleVersion unless a specific ruleVersion filter is active
  const evaluatedAlerts = (ruleVersion && ruleVersion !== 'all')
    ? alerts
    : alerts.filter(a => !a.is_shadow);

  // Types to evaluate
  const typesToProcess = alertType && alertType !== 'all' 
    ? [alertType] 
    : ['fever', 'estrus', 'mastitis', 'lameness', 'calving', 'battery'];

  const typeMetrics = {};

  for (const t of typesToProcess) {
    const tAlerts = evaluatedAlerts.filter(a => a.type === t);
    const totalAlerts = tAlerts.length;
    const reviewedAlertsList = tAlerts.filter(a => a.review_id !== null);
    const reviewedAlerts = reviewedAlertsList.length;
    const unreviewedAlerts = totalAlerts - reviewedAlerts;

    const tpList = reviewedAlertsList.filter(a => a.verdict === 'confirmed');
    const fpList = reviewedAlertsList.filter(a => a.verdict === 'false_positive');
    const uncertainList = reviewedAlertsList.filter(a => a.verdict === 'uncertain');

    const tp = tpList.length;
    const fp = fpList.length;
    const uncertain = uncertainList.length;

    // Precision = TP / (TP + FP) excluding uncertain
    const precisionSampleSize = tp + fp;
    const precisionWilson = calculateWilsonScore(tp, precisionSampleSize);
    const hasSufficientPrecision = precisionSampleSize >= 20;

    // Missed cases (FN) matching this type
    const fnList = manualEvents.filter(e => {
      if (t === 'fever' && e.event_type === 'fever') return true;
      if (t === 'estrus' && e.event_type === 'estrus') return true;
      if (t === 'mastitis' && e.event_type === 'mastitis') return true;
      if (t === 'lameness' && e.event_type === 'lameness') return true;
      if (t === 'calving' && e.event_type === 'calving') return true;
      return e.event_type === t;
    });
    const fn = fnList.length;

    // Sensitivity = TP / (TP + FN)
    const sensitivitySampleSize = tp + fn;
    const sensitivityWilson = calculateWilsonScore(tp, sensitivitySampleSize);
    const hasSufficientSensitivity = sensitivitySampleSize >= 20;

    // False alerts per cow per week
    const falseAlertsPerCowPerWeek = Number((fp / (cowDenominator * weeksInPeriod)).toFixed(3));

    // Response time median
    const responseTimes = reviewedAlertsList.map(a => a.response_minutes).filter(m => m !== null && m !== undefined);
    const medianResponseMinutes = calculateMedian(responseTimes);

    // Conception rate for estrus
    let estrusConception = null;
    if (t === 'estrus') {
      const confirmedPreg = inseminations.filter(i => i.pregnancy_confirmed === 1).length;
      const totalEvaluatedPreg = inseminations.length;
      estrusConception = {
        sampleSize: totalEvaluatedPreg,
        confirmed: confirmedPreg,
        hasSufficientData: totalEvaluatedPreg >= 20,
        status: totalEvaluatedPreg >= 20 ? 'statistically_significant' : 'insufficient_data',
        wilson: calculateWilsonScore(confirmedPreg, totalEvaluatedPreg)
      };
    }

    typeMetrics[t] = {
      type: t,
      totalAlerts,
      reviewedAlerts,
      unreviewedAlerts,
      tp,
      fp,
      uncertain,
      fn,
      precision: {
        value: hasSufficientPrecision ? precisionWilson.proportion : null,
        n: precisionSampleSize,
        hasSufficientData: hasSufficientPrecision,
        status: hasSufficientPrecision ? 'statistically_significant' : 'insufficient_data',
        wilson: precisionWilson
      },
      sensitivity: {
        value: hasSufficientSensitivity ? sensitivityWilson.proportion : null,
        n: sensitivitySampleSize,
        hasSufficientData: hasSufficientSensitivity,
        status: hasSufficientSensitivity ? 'statistically_significant' : 'insufficient_data',
        wilson: sensitivityWilson
      },
      falseAlertsPerCowPerWeek,
      medianResponseMinutes,
      estrusConception
    };
  }

  // 6. Overall summary across all production (or filtered) alerts
  const allReviewed = evaluatedAlerts.filter(a => a.review_id !== null);
  const totalTp = allReviewed.filter(a => a.verdict === 'confirmed').length;
  const totalFp = allReviewed.filter(a => a.verdict === 'false_positive').length;
  const totalUncertain = allReviewed.filter(a => a.verdict === 'uncertain').length;
  const totalFn = manualEvents.length;
  const totalPrecisionN = totalTp + totalFp;
  const totalSensitivityN = totalTp + totalFn;

  const overallWilsonPrec = calculateWilsonScore(totalTp, totalPrecisionN);
  const overallWilsonSens = calculateWilsonScore(totalTp, totalSensitivityN);

  const allResponseTimes = allReviewed.map(a => a.response_minutes).filter(m => m !== null && m !== undefined);

  // 7. Weekly Accuracy Trend (Last 6 Weeks)
  const weeklyTrends = [];
  const now = Date.now();
  for (let w = 5; w >= 0; w--) {
    const wStartMs = now - (w + 1) * 7 * 86400000;
    const wEndMs = now - w * 7 * 86400000;
    const wStart = new Date(wStartMs).toISOString();
    const weekReviews = allReviewed.filter(a => {
      const revMs = parseUtcTimestampMs(a.reviewed_at);
      return Number.isFinite(revMs) && revMs >= wStartMs && revMs < wEndMs;
    });
    const wTp = weekReviews.filter(a => a.verdict === 'confirmed').length;
    const wFp = weekReviews.filter(a => a.verdict === 'false_positive').length;
    const wTotal = wTp + wFp;
    weeklyTrends.push({
      weekLabel: `الأسبوع ${6 - w}`,
      startDate: wStart.slice(0, 10),
      n: wTotal,
      tp: wTp,
      fp: wFp,
      precision: wTotal > 0 ? Number(((wTp / wTotal) * 100).toFixed(1)) : null,
      hasSufficientData: wTotal >= 20
    });
  }

  // 8. Breakdown by Rule Version (e.g. v2.4-production vs v3.0-shadow-experimental)
  let ruleConfigs = [];
  try {
    ruleConfigs = db.prepare('SELECT version, name, is_shadow FROM rule_configurations WHERE farm_id = ?').all(farmId);
  } catch {
    // Graceful fallback if table is not yet created in older migration state
    ruleConfigs = [];
  }

  const byRuleVersion = {};
  const distinctVersions = new Set([
    ...ruleConfigs.map(rc => rc.version),
    ...alerts.map(a => a.rule_version).filter(Boolean)
  ]);

  for (const v of distinctVersions) {
    const vAlerts = alerts.filter(a => a.rule_version === v);
    const vReviewed = vAlerts.filter(a => a.review_id !== null);
    const vTp = vReviewed.filter(a => a.verdict === 'confirmed').length;
    const vFp = vReviewed.filter(a => a.verdict === 'false_positive').length;
    const vUncertain = vReviewed.filter(a => a.verdict === 'uncertain').length;
    const vPrecisionN = vTp + vFp;
    const vPrecWilson = calculateWilsonScore(vTp, vPrecisionN);
    const rc = ruleConfigs.find(r => r.version === v);

    byRuleVersion[v] = {
      version: v,
      name: rc ? rc.name : v,
      isShadow: rc ? Boolean(rc.is_shadow) : (vAlerts[0]?.is_shadow === 1),
      totalAlerts: vAlerts.length,
      reviewedAlerts: vReviewed.length,
      unreviewedAlerts: vAlerts.length - vReviewed.length,
      tp: vTp,
      fp: vFp,
      uncertain: vUncertain,
      precision: {
        value: vPrecisionN >= 20 ? vPrecWilson.proportion : null,
        n: vPrecisionN,
        hasSufficientData: vPrecisionN >= 20,
        status: vPrecisionN >= 20 ? 'statistically_significant' : 'insufficient_data',
        wilson: vPrecWilson
      }
    };
  }

  return {
    success: true,
    farmId,
    totalCows,
    summary: {
      totalAlerts: evaluatedAlerts.length,
      reviewedAlerts: allReviewed.length,
      unreviewedAlerts: evaluatedAlerts.length - allReviewed.length,
      tp: totalTp,
      fp: totalFp,
      uncertain: totalUncertain,
      fn: totalFn,
      overallPrecision: {
        value: totalPrecisionN >= 20 ? overallWilsonPrec.proportion : null,
        n: totalPrecisionN,
        hasSufficientData: totalPrecisionN >= 20,
        status: totalPrecisionN >= 20 ? 'statistically_significant' : 'insufficient_data',
        wilson: overallWilsonPrec
      },
      overallSensitivity: {
        value: totalSensitivityN >= 20 ? overallWilsonSens.proportion : null,
        n: totalSensitivityN,
        hasSufficientData: totalSensitivityN >= 20,
        status: totalSensitivityN >= 20 ? 'statistically_significant' : 'insufficient_data',
        wilson: overallWilsonSens
      },
      medianResponseMinutes: calculateMedian(allResponseTimes)
    },
    byType: typeMetrics,
    byRuleVersion,
    weeklyTrends
  };
}

