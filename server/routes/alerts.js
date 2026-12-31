import express from 'express';
import db, { logAudit } from '../database.js';
import { validateIdParam, handleRouteError } from '../middleware/validation.js';
import { requirePermission, parseUtcTimestampMs } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';

const router = express.Router();

const VALID_VERDICTS = new Set(['confirmed', 'false_positive', 'uncertain']);
const VALID_SEVERITIES = new Set(['critical', 'warning', 'info']);

export function createAlertsRouter(broadcast) {
  // GET /api/alerts - List alerts with filters: status ('unreviewed' | 'reviewed'), type, from, to
  router.get('/', (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const userRole = (req.userRole || '').toLowerCase();
      const canSeeShadow = Boolean(req.user?.is_system_admin) || userRole === 'vet' || userRole === 'owner';
      const { status, type, from, to, shadow, rule_version } = req.query;

      if ([status, type, from, to, shadow, rule_version].some(v => v !== undefined && typeof v !== 'string')) {
        return res.status(400).json({ success: false, error: 'معاملات تصفية التنبيهات غير صالحة' });
      }

      let whereClause = 'WHERE a.farm_id = ?';
      const params = [farmId];

      // Farmers (and any unknown roles) must never see shadow mode alerts
      if (!canSeeShadow) {
        whereClause += ' AND (a.is_shadow = 0 OR a.is_shadow IS NULL)';
      } else if (shadow === 'true') {
        whereClause += ' AND a.is_shadow = 1';
      } else if (shadow === 'false') {
        whereClause += ' AND (a.is_shadow = 0 OR a.is_shadow IS NULL)';
      }

      if (rule_version) {
        whereClause += ' AND a.rule_version = ?';
        params.push(rule_version);
      }

      if (type && type !== 'all') {
        whereClause += ' AND a.type = ?';
        params.push(type);
      }
      if (from) {
        whereClause += ' AND datetime(a.created_at) >= datetime(?)';
        params.push(from);
      }
      if (to) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
          whereClause += " AND datetime(a.created_at) < datetime(?, '+1 day')";
        } else {
          whereClause += ' AND datetime(a.created_at) <= datetime(?)';
        }
        params.push(to);
      }

      if (status === 'unreviewed') {
        whereClause += ' AND r.id IS NULL';
      } else if (status === 'reviewed') {
        whereClause += ' AND r.id IS NOT NULL';
      }

      const query = `
        SELECT 
          a.id,
          a.cow_id as cowId,
          a.tag_number as tagNumber,
          a.cow_name as cowName,
          a.type,
          a.severity,
          a.title,
          a.description as desc,
          a.action_tip as actionTip,
          a.acknowledged,
          a.rule_version as ruleVersion,
          a.is_shadow as isShadow,
          a.features_snapshot as featuresSnapshot,
          strftime('%Y-%m-%d %H:%M', a.created_at) as time,
          a.created_at as createdAt,
          r.id as reviewId,
          r.verdict as reviewVerdict,
          r.diagnosis as reviewDiagnosis,
          r.notes as reviewNotes,
          r.reviewer as reviewerName,
          r.severity_confirmed as reviewSeverity,
          r.response_minutes as responseMinutes,
          r.reviewed_at as reviewedAt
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
        ${whereClause}
        ORDER BY a.acknowledged ASC, a.created_at DESC
      `;

      const alerts = db.prepare(query).all(...params);

      const formatted = alerts.map(a => {
        let parsedFeatures = null;
        if (a.featuresSnapshot) {
          try {
            parsedFeatures = typeof a.featuresSnapshot === 'string' ? JSON.parse(a.featuresSnapshot) : a.featuresSnapshot;
          } catch {
            parsedFeatures = null;
          }
        }

        const latestReview = a.reviewId ? {
          id: a.reviewId,
          verdict: a.reviewVerdict,
          diagnosis: a.reviewDiagnosis,
          notes: a.reviewNotes,
          reviewer: a.reviewerName,
          severityConfirmed: a.reviewSeverity,
          responseMinutes: a.responseMinutes,
          reviewedAt: a.reviewedAt
        } : null;

        return {
          id: a.id,
          cowId: a.cowId,
          tagNumber: a.tagNumber,
          cowName: a.cowName,
          type: a.type,
          severity: a.severity,
          title: a.title,
          desc: a.desc,
          actionTip: a.actionTip,
          acknowledged: Boolean(a.acknowledged),
          ruleVersion: a.ruleVersion || 'v2.4-production',
          isShadow: Boolean(a.isShadow),
          featuresSnapshot: parsedFeatures,
          time: a.time,
          createdAt: a.createdAt,
          latestReview
        };
      });

      return res.json({ success: true, alerts: formatted });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب قائمة التنبيهات');
    }
  });

  // POST /api/alerts/:id/review - Review and verify alert (Vet / Owner only)
  router.post(
    '/:id/review',
    requirePermission(PERMISSIONS.REVIEW_ALERTS_AND_EVENTS, 'فقط الطبيب البيطري مخول باعتماد وتوثيق مراجعات التنبيهات وتشخيص الحالات'),
    validateIdParam('id'),
    (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const userRole = (req.userRole || '').toLowerCase();

      const alert = db.prepare('SELECT * FROM alerts WHERE id = ? AND farm_id = ?').get(req.params.id, farmId);
      if (!alert) {
        return res.status(404).json({ success: false, error: 'التنبيه غير موجود في هذه المزرعة' });
      }

      const { verdict, diagnosis, notes, severity_confirmed } = req.body || {};

      if (!verdict || !VALID_VERDICTS.has(verdict)) {
        return res.status(400).json({
          success: false,
          error: "يجب تحديد حكم صحيح للقرار ('confirmed' أو 'false_positive' أو 'uncertain')"
        });
      }

      if (!diagnosis || typeof diagnosis !== 'string' || !diagnosis.trim() || diagnosis.trim().length > 100) {
        return res.status(400).json({
          success: false,
          error: 'يجب تحديد التشخيص السريري الصالح (1-100 حرفاً)'
        });
      }

      if (notes !== undefined && notes !== null && (typeof notes !== 'string' || notes.trim().length > 1000)) {
        return res.status(400).json({ success: false, error: 'الملاحظات يجب ألا تتجاوز 1000 حرف' });
      }

      const cleanSeverity = severity_confirmed ? String(severity_confirmed).trim().toLowerCase() : null;
      if (cleanSeverity && !VALID_SEVERITIES.has(cleanSeverity)) {
        return res.status(400).json({ success: false, error: 'مستوى الخطورة المؤكد غير صالح (critical, warning, info)' });
      }

      // Reviewer name is strictly drawn from authenticated user context, never from body
      const reviewer = req.user?.name || req.user?.email || (userRole === 'vet' ? 'د. كريم البيطري' : 'طبيب بيطري معتمد');

      // Compute response_minutes from alert creation (parsing SQLite UTC timestamps accurately)
      const alertTime = parseUtcTimestampMs(alert.created_at);
      const responseMinutes = isNaN(alertTime) ? 0 : Math.max(0, Math.round((Date.now() - alertTime) / (60 * 1000)));
      const cleanNotes = notes ? notes.trim() : null;

      // Insert review & mark acknowledged atomically
      const reviewInsert = db.transaction(() => {
        const resInsert = db.prepare(`
          INSERT INTO alert_reviews (
            alert_id, reviewer, verdict, diagnosis, notes, severity_confirmed, response_minutes, farm_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          alert.id,
          reviewer,
          verdict,
          diagnosis.trim(),
          cleanNotes,
          cleanSeverity,
          responseMinutes,
          farmId
        );

        if (verdict === 'confirmed' || verdict === 'false_positive') {
          db.prepare('UPDATE alerts SET acknowledged = 1 WHERE id = ? AND farm_id = ?').run(alert.id, farmId);
        }
        return resInsert;
      })();

      const reviewData = {
        id: reviewInsert.lastInsertRowid,
        alertId: alert.id,
        reviewer,
        verdict,
        diagnosis: diagnosis.trim(),
        notes: cleanNotes,
        severityConfirmed: cleanSeverity,
        responseMinutes,
        reviewedAt: new Date().toISOString()
      };

      logAudit(req.user?.id, farmId, 'REVIEW_ALERT', 'alert', String(alert.id), reviewData, req.ip);

      if (broadcast) {
        broadcast({
          event: 'ALERT_REVIEWED',
          data: {
            alertId: alert.id,
            farmId,
            review: reviewData
          }
        }, farmId);
      }

      return res.status(201).json({
        success: true,
        message: 'تم حفظ مراجعة التنبيه بنجاح',
        review: reviewData
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تسجيل مراجعة التنبيه');
    }
  });

  // GET /api/alerts/:id/reviews - Get complete historical reviews for an alert
  router.get('/:id/reviews', validateIdParam('id'), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const userRole = (req.userRole || '').toLowerCase();
      const canSeeShadow = Boolean(req.user?.is_system_admin) || userRole === 'vet' || userRole === 'owner';
      const alert = canSeeShadow
        ? db.prepare('SELECT id FROM alerts WHERE id = ? AND farm_id = ?').get(req.params.id, farmId)
        : db.prepare('SELECT id FROM alerts WHERE id = ? AND farm_id = ? AND (is_shadow = 0 OR is_shadow IS NULL)').get(req.params.id, farmId);
      if (!alert) {
        return res.status(404).json({ success: false, error: 'التنبيه غير موجود' });
      }

      const reviews = db.prepare(`
        SELECT 
          id, alert_id as alertId, reviewer, verdict, diagnosis, notes,
          severity_confirmed as severityConfirmed, response_minutes as responseMinutes,
          strftime('%Y-%m-%d %H:%M', reviewed_at) as reviewedAt
        FROM alert_reviews
        WHERE alert_id = ? AND farm_id = ?
        ORDER BY reviewed_at DESC
      `).all(req.params.id, farmId);

      return res.json({ success: true, reviews });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب سجل مراجعات التنبيه');
    }
  });

  // POST /api/alerts/:id/acknowledge - Acknowledge alert
  router.post('/:id/acknowledge', requirePermission(PERMISSIONS.ACKNOWLEDGE_ALERTS), validateIdParam('id'), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const userRole = (req.userRole || '').toLowerCase();
      const canSeeShadow = Boolean(req.user?.is_system_admin) || userRole === 'vet' || userRole === 'owner';

      const alert = canSeeShadow
        ? db.prepare('SELECT id, cow_id, title FROM alerts WHERE id = ? AND farm_id = ?').get(req.params.id, farmId)
        : db.prepare('SELECT id, cow_id, title FROM alerts WHERE id = ? AND farm_id = ? AND (is_shadow = 0 OR is_shadow IS NULL)').get(req.params.id, farmId);
      if (!alert) {
        return res.status(404).json({ success: false, error: 'التنبيه غير موجود في هذه المزرعة' });
      }

      db.prepare('UPDATE alerts SET acknowledged = 1 WHERE id = ? AND farm_id = ?').run(req.params.id, farmId);

      const acknowledgedBy = req.user?.name || req.user?.email || 'مستخدم النظام';
      logAudit(req.user?.id, farmId, 'ACKNOWLEDGE_ALERT', 'alert', String(alert.id), { acknowledgedBy, title: alert.title }, req.ip);

      if (broadcast) {
        broadcast({ event: 'ALERT_ACKNOWLEDGED', data: { alertId: Number(req.params.id), farmId } }, farmId);
      }

      return res.json({ success: true, message: 'تم تأكيد التنبيه' });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تأكيد التنبيه');
    }
  });

  return router;
}
