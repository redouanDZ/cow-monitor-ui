/**
 * 📈 CowMonitor Accuracy & Statistical Quality Analytics Router
 * ---------------------------------------------------------------
 * مسار التحليلات الإحصائية لجودة التنبيهات مع فواصل ثقة ويلسون 95% ومؤشر كفاية البيانات.
 */

import express from 'express';
import { handleRouteError } from '../middleware/validation.js';
import { computeFarmAccuracyMetrics } from '../services/accuracyAnalytics.js';

const router = express.Router();

export function createAnalyticsRouter() {
  // GET /api/analytics/accuracy?from=&to=&type=&ruleVersion=
  router.get('/accuracy', (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const { from, to, type, ruleVersion } = req.query;

      const metrics = computeFarmAccuracyMetrics({
        farmId,
        fromDate: from || null,
        toDate: to || null,
        alertType: type || null,
        ruleVersion: ruleVersion || null
      });

      return res.json(metrics);
    } catch (err) {
      return handleRouteError(res, err, 'تعذر احتساب مقاييس دقة التنبيهات');
    }
  });

  return router;
}

