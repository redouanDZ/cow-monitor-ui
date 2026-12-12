/**
 * 📈 CowMonitor Accuracy & Statistical Quality Analytics Router
 * ---------------------------------------------------------------
 * مسار التحليلات الإحصائية لجودة التنبيهات مع فواصل ثقة ويلسون 95% ومؤشر كفاية البيانات.
 */

import express from 'express';
import { handleRouteError } from '../middleware/validation.js';
import { requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import { computeFarmAccuracyMetrics } from '../services/accuracyAnalytics.js';

const router = express.Router();

export function createAnalyticsRouter() {
  // GET /api/analytics/accuracy?from=&to=&type=&ruleVersion=
  router.get('/accuracy', requirePermission(PERMISSIONS.VIEW_ALERT_QUALITY), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const { from, to, type, ruleVersion } = req.query;

      const asOptStr = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
      if ([from, to, type, ruleVersion].some(v => v !== undefined && typeof v !== 'string')) {
        return res.status(400).json({ success: false, error: 'معاملات التصفية غير صالحة' });
      }

      const metrics = computeFarmAccuracyMetrics({
        farmId,
        fromDate: asOptStr(from),
        toDate: asOptStr(to),
        alertType: asOptStr(type),
        ruleVersion: asOptStr(ruleVersion)
      });

      return res.json(metrics);
    } catch (err) {
      return handleRouteError(res, err, 'تعذر احتساب مقاييس دقة التنبيهات');
    }
  });

  return router;
}

