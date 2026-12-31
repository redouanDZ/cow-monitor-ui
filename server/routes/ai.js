import express from 'express';
import db, { logAudit } from '../database.js';
import {
  runComprehensiveAIDiagnostic,
  analyzeEstrus,
  predictHealthRisks,
  predictCalvingOnset,
  detectEarlyLameness,
  getCowBaseline
} from '../ai/predictiveEngine.js';
import { validateIdParam, handleRouteError } from '../middleware/validation.js';
import { requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import { computeFarmAccuracyMetrics } from '../services/accuracyAnalytics.js';

const router = express.Router();

export function createAIRouter(_broadcast) {
  // 1. GET /api/ai/predict/:cowId - Full AI Diagnostic for a specific cow (Scoped to farm)
  router.get('/predict/:cowId', validateIdParam('cowId'), (req, res) => {
    try {
      const { cowId } = req.params;
      const farmId = req.farmId || 'farm-default';

      const cow = db.prepare('SELECT * FROM cows WHERE id = ? AND farm_id = ?').get(cowId, farmId);

      if (!cow) {
        return res.status(404).json({ success: false, error: 'البقرة غير موجودة في هذه المزرعة' });
      }

      const diagnostic = runComprehensiveAIDiagnostic(cow);

      // Record prediction to audit log if risk is elevated
      if (diagnostic.estrus.isEstrus || diagnostic.health.riskScore >= 40 || diagnostic.calving.isCalvingImminent) {
        let modelType = 'general_check';
        let predictionScore = diagnostic.health.riskScore;
        let riskLabel = 'normal';
        let action = 'routine';
        let leadHours = 24;

        if (diagnostic.calving.isCalvingImminent) {
          modelType = 'calving_hypothermia';
          predictionScore = diagnostic.calving.calvingProbability;
          riskLabel = diagnostic.calving.status;
          action = diagnostic.calving.advice;
          leadHours = 12;
        } else if (diagnostic.estrus.isEstrus) {
          modelType = 'estrus_golden_window';
          predictionScore = diagnostic.estrus.estrusProbability;
          riskLabel = diagnostic.estrus.stage;
          action = diagnostic.estrus.inseminationWindow.recommendedTiming;
          leadHours = diagnostic.estrus.inseminationWindow.hoursRemaining;
        } else if (diagnostic.health.riskScore >= 40) {
          modelType = 'subclinical_mastitis';
          predictionScore = diagnostic.health.riskScore;
          riskLabel = diagnostic.health.suspectedDisease;
          action = diagnostic.health.recommendedAction;
          leadHours = 36;
        }

        try {
          // تجنّب تضخيم قاعدة البيانات عند تكرار طلب GET لنفس التشخيص خلال الساعة الأخيرة
          const recent = db.prepare(`
            SELECT id FROM ai_predictions
            WHERE cow_id = ? AND farm_id = ? AND model_type = ? AND risk_label = ?
              AND datetime(created_at) >= datetime('now', '-1 hour')
            LIMIT 1
          `).get(cow.id, farmId, modelType, riskLabel);
          if (!recent) {
            db.prepare(`
              INSERT INTO ai_predictions (
                cow_id, farm_id, model_type, prediction_score, confidence_level,
                risk_label, recommended_action, lead_time_hours, features_snapshot
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              cow.id,
              farmId,
              modelType,
              predictionScore,
              0.92,
              riskLabel,
              action,
              leadHours,
              JSON.stringify(diagnostic.estrus.zScores)
            );
          }
        } catch {
          // ignore duplicate or non-critical log insert
        }
      }

      return res.json({
        success: true,
        cowId: cow.id,
        tagNumber: cow.tag_number,
        diagnostic
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر إجراء التحليل التشخيصي الذكي');
    }
  });

  // 2. GET /api/ai/herd-triage - Intelligent whole-herd triage & prioritization
  router.get('/herd-triage', (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const cows = db.prepare('SELECT * FROM cows WHERE farm_id = ?').all(farmId);

      const urgentMedical = [];
      const goldenInsemination = [];
      const calvingAlerts = [];
      const lamenessAlerts = [];
      const healthyCows = [];

      for (const cow of cows) {
        const baseline = getCowBaseline(cow.id, cow);
        const estrus = analyzeEstrus(cow, baseline);
        const health = predictHealthRisks(cow, baseline);
        const calving = predictCalvingOnset(cow, baseline);
        const lameness = detectEarlyLameness(cow, baseline);

        const cowSummary = {
          id: cow.id,
          tagNumber: cow.tag_number,
          name: cow.name,
          temperature: cow.temperature,
          rumination: cow.rumination,
          activityIndex: cow.activity_index,
          status: cow.status,
          statusLabel: cow.status_label
        };

        if (health.riskScore >= 40) {
          urgentMedical.push({
            ...cowSummary,
            riskScore: health.riskScore,
            riskLevel: health.riskLevel,
            suspectedDisease: health.suspectedDisease,
            leadTime: health.predictionLeadTime,
            action: health.recommendedAction,
            indicators: health.indicators
          });
        }

        if (estrus.isEstrus) {
          goldenInsemination.push({
            ...cowSummary,
            estrusProbability: estrus.estrusProbability,
            stage: estrus.stage,
            conceptionRate: estrus.inseminationWindow.conceptionRate,
            recommendedTiming: estrus.inseminationWindow.recommendedTiming,
            hoursRemaining: estrus.inseminationWindow.hoursRemaining,
            urgency: estrus.timingUrgency
          });
        }

        if (calving.isCalvingImminent) {
          calvingAlerts.push({
            ...cowSummary,
            calvingProbability: calving.calvingProbability,
            status: calving.status,
            expectedDeliveryHours: calving.hoursEstimate,
            advice: calving.advice
          });
        }

        if (lameness.isLame) {
          lamenessAlerts.push({
            ...cowSummary,
            lamenessRiskScore: lameness.lamenessScore,
            severity: lameness.severityLabel,
            action: lameness.actionAdvice
          });
        }

        if (health.riskScore < 40 && !estrus.isEstrus && !calving.isCalvingImminent && !lameness.isLame) {
          healthyCows.push(cowSummary);
        }
      }

      // Sort priorities
      urgentMedical.sort((a, b) => b.riskScore - a.riskScore);
      goldenInsemination.sort((a, b) => b.conceptionRate - a.conceptionRate);

      return res.json({
        success: true,
        summary: {
          totalCowsEvaluated: cows.length,
          urgentMedicalCount: urgentMedical.length,
          goldenInseminationCount: goldenInsemination.length,
          calvingAlertsCount: calvingAlerts.length,
          lamenessAlertsCount: lamenessAlerts.length,
          healthyCount: healthyCows.length
        },
        triage: {
          urgentMedical,
          goldenInsemination,
          calvingAlerts,
          lamenessAlerts
        }
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر إنشاء فرز القطيع الذكي');
    }
  });

  // 3. GET /api/ai/model-metrics - Veterinary ML Model Verified Accuracy Specifications
  router.get('/model-metrics', requirePermission(PERMISSIONS.VIEW_ALERT_QUALITY), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const accuracyMetrics = computeFarmAccuracyMetrics({ farmId });

      const modelDefinitions = [
        {
          key: 'estrus',
          name: 'AM-PM Estrus Insemination Predictor',
          version: 'v2.4-logistic-zscore',
          leadTime: 'نافذة من 8 إلى 16 ساعة قبل ذروة الإباضة',
          targetFeature: 'Activity Spike (Z > 2.0) + Thermal Elevation (+0.3°C)'
        },
        {
          key: 'mastitis',
          name: 'Pre-Clinical Subclinical Mastitis Early Warning',
          version: 'v2.1-composite-hdi',
          leadTime: 'إنذار مبكر قبل 24 إلى 48 ساعة من الأعراض الظاهرة',
          targetFeature: 'Activity Drop (Z < -1.5) + Thermal Elevation (+0.4°C)'
        },
        {
          key: 'calving',
          name: 'Pre-Parturition Calving Hypothermia Predictor',
          version: 'v1.8-progesterone-thermal',
          leadTime: 'نافذة من 12 إلى 24 ساعة قبل المخاض النشط',
          targetFeature: 'Transient Core Temp Drop (>= 0.4°C) + Restlessness'
        },
        {
          key: 'lameness',
          name: 'Locomotion & Sub-Clinical Lameness Scorer',
          version: 'v1.5-gait-recumbency',
          leadTime: 'رصد مبكر قبل 3 إلى 5 أيام من العرج الواضح',
          targetFeature: 'Walking bouts reduction + Asymmetrical lying bouts'
        }
      ];

      let anyInsufficient = false;

      const models = modelDefinitions.map(def => {
        const typeMetric = accuracyMetrics.byType?.[def.key];
        const prec = typeMetric?.precision;
        const sens = typeMetric?.sensitivity;

        const hasSufficientData = Boolean(prec?.hasSufficientData && sens?.hasSufficientData);
        if (!hasSufficientData) {
          anyInsufficient = true;
        }

        return {
          name: def.name,
          version: def.version,
          status: hasSufficientData ? 'statistically_significant' : 'insufficient_data',
          accuracy: hasSufficientData && prec?.value !== null ? `${prec.value}%` : 'قيد القياس',
          sensitivity: hasSufficientData && sens?.value !== null ? `${sens.value}%` : 'قيد القياس',
          specificity: hasSufficientData ? 'مقاس سريرياً' : 'قيد القياس',
          sampleSizeN: (prec?.n || 0) + (sens?.n || 0),
          confidenceInterval95: hasSufficientData ? prec?.wilson?.formatted : null,
          leadTime: def.leadTime,
          targetFeature: def.targetFeature
        };
      });

      return res.json({
        success: true,
        status: anyInsufficient ? 'insufficient_data' : 'statistically_significant',
        statusLabel: anyInsufficient ? 'قيد القياس (بيانات مرجعية غير كافية n < 20)' : 'دقة مؤكدة إحصائياً',
        models,
        edgeAI: {
          architecture: 'TinyML Quantized Decision Tree on ESP32',
          windowSizeMs: 1280,
          samplingRateHz: 50,
          featuresOnChip: ['Mean Magnitude', 'Variance', 'Zero-Crossing Rate', 'Pitch Deg', 'Roll Deg', 'Cadence Hz'],
          powerOverhead: '< 2.4%'
        }
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب مقاييس النماذج');
    }
  });

  // 4. POST /api/ai/calibrate-baseline/:cowId
  router.post('/calibrate-baseline/:cowId', requirePermission(PERMISSIONS.EDIT_COW_BASELINES), validateIdParam('cowId'), (req, res) => {
    try {
      const { cowId } = req.params;
      const farmId = req.farmId || 'farm-default';
      const { meanTemp, meanActivity, meanRumination } = req.body || {};

      // عزل المزارع: لا يُكتب خط أساس إلا لبقرة تتبع مزرعة المستخدم (يمنع الكتابة عبر المزارع)
      const ownCow = db.prepare('SELECT id FROM cows WHERE id = ? AND farm_id = ?').get(cowId, farmId);
      if (!ownCow) {
        return res.status(404).json({ success: false, error: 'البقرة غير موجودة في هذه المزرعة' });
      }

      const parseOptFinite = (v) => {
        if (v === undefined || v === null) return { ok: true, val: null };
        if (typeof v === 'boolean' || Array.isArray(v) || typeof v === 'object') return { ok: false, val: null };
        if (typeof v === 'string' && v.trim() === '') return { ok: false, val: null };
        const n = Number(v);
        return Number.isFinite(n) ? { ok: true, val: n } : { ok: false, val: null };
      };
      const tP = parseOptFinite(meanTemp);
      const aP = parseOptFinite(meanActivity);
      const rP = parseOptFinite(meanRumination);
      const inRange = (p, lo, hi) => p.ok && (p.val === null || (p.val >= lo && p.val <= hi));
      if (!inRange(tP, 34, 44) || !inRange(aP, 0, 1000) || !inRange(rP, 0, 1440)) {
        return res.status(400).json({ success: false, error: 'قيم خط الأساس خارج النطاق المسموح' });
      }

      db.prepare(`
        INSERT INTO cow_baselines (cow_id, farm_id, mean_temp, mean_activity, mean_rumination, updated_at)
        VALUES (?, ?, COALESCE(?, 38.5), COALESCE(?, 100), COALESCE(?, 480), CURRENT_TIMESTAMP)
        ON CONFLICT(cow_id) DO UPDATE SET
          farm_id = excluded.farm_id,
          mean_temp = COALESCE(?, cow_baselines.mean_temp),
          mean_activity = COALESCE(?, cow_baselines.mean_activity),
          mean_rumination = COALESCE(?, cow_baselines.mean_rumination),
          updated_at = CURRENT_TIMESTAMP
      `).run(cowId, farmId, tP.val, aP.val, rP.val, tP.val, aP.val, rP.val);

      logAudit(req.user?.id, farmId, 'CALIBRATE_BASELINE', 'cow_baseline', cowId, {
        meanTemp: tP.val,
        meanActivity: aP.val,
        meanRumination: rP.val
      }, req.ip);

      return res.json({ success: true, message: `Baseline for cow ${cowId} calibrated successfully` });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر إعادة معايرة خط الأساس');
    }
  });

  // 5. GET /api/ai/baseline/:cowId - Fetch baseline parameters
  router.get('/baseline/:cowId', validateIdParam('cowId'), (req, res) => {
    try {
      const { cowId } = req.params;
      const farmId = req.farmId || 'farm-default';

      const cow = db.prepare('SELECT id, tag_number FROM cows WHERE id = ? AND farm_id = ?').get(cowId, farmId);
      if (!cow) {
        return res.status(404).json({ success: false, error: 'البقرة غير موجودة' });
      }

      const baseline = getCowBaseline(cowId);
      return res.json({ success: true, baseline });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب خط الأساس الحيوي');
    }
  });

  return router;
}
