/**
 * 🧬 CowMonitor Artificial Insemination & Conception Outcomes Router
 * ------------------------------------------------------------------
 * تسجيل عمليات التلقيح وتأكيد الحمل لتقييم دقة خوارزميات كشف الشياع (Estrus).
 */

import express from 'express';
import db, { logAudit } from '../database.js';
import { handleRouteError, validateIdParam } from '../middleware/validation.js';
import { requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';

const router = express.Router();

export function createInseminationRouter(broadcast) {
  // GET /api/insemination - List inseminations (optionally filtered by cowId)
  router.get('/', (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const { cowId } = req.query;
      if (cowId !== undefined && typeof cowId !== 'string') {
        return res.status(400).json({ success: false, error: 'معرّف البقرة غير صالح' });
      }

      let where = 'WHERE io.farm_id = ?';
      const params = [farmId];

      if (cowId) {
        where += ' AND io.cow_id = ?';
        params.push(cowId);
      }

      const records = db.prepare(`
        SELECT 
          io.id,
          io.cow_id as cowId,
          c.tag_number as tagNumber,
          c.name as cowName,
          io.alert_id as alertId,
          strftime('%Y-%m-%d %H:%M', io.inseminated_at) as inseminatedAt,
          io.inseminated_at as rawInseminatedAt,
          io.pregnancy_confirmed as pregnancyConfirmed,
          strftime('%Y-%m-%d %H:%M', io.confirmed_at) as confirmedAt,
          io.notes,
          strftime('%Y-%m-%d %H:%M', io.created_at) as createdAt
        FROM insemination_outcomes io
        LEFT JOIN cows c ON io.cow_id = c.id
        ${where}
        ORDER BY io.inseminated_at DESC
      `).all(...params);

      return res.json({ success: true, inseminations: records });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب سجلات التلقيح');
    }
  });

  // POST /api/insemination - Record an insemination event
  router.post('/', requirePermission(PERMISSIONS.REVIEW_ALERTS_AND_EVENTS), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const { cowId, alertId, inseminatedAt, notes } = req.body || {};

      if (!cowId || typeof cowId !== 'string') {
        return res.status(400).json({ success: false, error: 'معرّف البقرة إلزامي' });
      }

      const cow = db.prepare('SELECT id, tag_number, name FROM cows WHERE id = ? AND farm_id = ?').get(cowId, farmId);
      if (!cow) {
        return res.status(404).json({ success: false, error: 'البقرة غير مسجلة في هذه المزرعة' });
      }

      let validAlertId = null;
      if (alertId) {
        const al = db.prepare('SELECT id FROM alerts WHERE id = ? AND farm_id = ?').get(alertId, farmId);
        if (al) validAlertId = al.id;
      }

      let insemIso;
      if (inseminatedAt) {
        const parsed = new Date(inseminatedAt);
        if (isNaN(parsed.getTime())) {
          return res.status(400).json({ success: false, error: 'صيغة تاريخ التلقيح غير صالحة' });
        }
        insemIso = parsed.toISOString();
      } else {
        insemIso = new Date().toISOString();
      }

      if (notes !== undefined && notes !== null && (typeof notes !== 'string' || notes.trim().length > 1000)) {
        return res.status(400).json({ success: false, error: 'الملاحظات يجب أن تكون نصية ولا تتجاوز 1000 حرف' });
      }
      const cleanNotes = notes ? notes.trim() : null;

      const insertRes = db.prepare(`
        INSERT INTO insemination_outcomes (
          cow_id, alert_id, inseminated_at, notes, farm_id
        ) VALUES (?, ?, ?, ?, ?)
      `).run(
        cow.id,
        validAlertId,
        insemIso,
        cleanNotes,
        farmId
      );

      const record = {
        id: insertRes.lastInsertRowid,
        cowId: cow.id,
        tagNumber: cow.tag_number,
        cowName: cow.name,
        alertId: validAlertId,
        inseminatedAt: insemIso,
        pregnancyConfirmed: null,
        notes: cleanNotes
      };

      logAudit(req.user?.id, farmId, 'RECORD_INSEMINATION', 'insemination', String(record.id), record, req.ip);

      if (broadcast) {
        broadcast({
          event: 'INSEMINATION_RECORDED',
          data: { farmId, insemination: record }
        }, farmId);
      }

      return res.status(201).json({
        success: true,
        message: 'تم تسجيل التلقيح بنجاح',
        insemination: record
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تسجيل التلقيح الاصطناعي');
    }
  });

  // PATCH /api/insemination/:id - Confirm pregnancy outcome (1 = Pregnant, 0 = Not Pregnant, null = Pending)
  router.patch('/:id', requirePermission(PERMISSIONS.REVIEW_ALERTS_AND_EVENTS), validateIdParam('id'), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const record = db.prepare('SELECT * FROM insemination_outcomes WHERE id = ? AND farm_id = ?').get(req.params.id, farmId);
      if (!record) {
        return res.status(404).json({ success: false, error: 'سجل التلقيح غير موجود' });
      }

      const { pregnancyConfirmed, notes } = req.body || {};

      let validPreg;
      let confirmedAt;
      if (pregnancyConfirmed === undefined) {
        validPreg = record.pregnancy_confirmed;
        confirmedAt = record.confirmed_at;
      } else if (pregnancyConfirmed === 1 || pregnancyConfirmed === true || pregnancyConfirmed === '1') {
        validPreg = 1;
        confirmedAt = new Date().toISOString();
      } else if (pregnancyConfirmed === 0 || pregnancyConfirmed === false || pregnancyConfirmed === '0') {
        validPreg = 0;
        confirmedAt = new Date().toISOString();
      } else if (pregnancyConfirmed === null) {
        validPreg = null;
        confirmedAt = null;
      } else {
        return res.status(400).json({ success: false, error: 'قيمة حالة الحمل يجب أن تكون 1 (حامل) أو 0 (غير حامل)' });
      }

      if (notes !== undefined && notes !== null && typeof notes !== 'string') {
        return res.status(400).json({ success: false, error: 'الملاحظات يجب أن تكون نصية' });
      }
      const updatedNotes = notes !== undefined ? (notes ? notes.trim().slice(0, 1000) : null) : record.notes;

      db.transaction(() => {
        db.prepare(`
          UPDATE insemination_outcomes
          SET pregnancy_confirmed = ?, confirmed_at = ?, notes = ?
          WHERE id = ? AND farm_id = ?
        `).run(validPreg, confirmedAt, updatedNotes, req.params.id, farmId);

        // If pregnant, update cow status to pregnant
        if (validPreg === 1) {
          db.prepare(`
            UPDATE cows
            SET status = 'pregnant', status_label = 'عشار مؤكد'
            WHERE id = ? AND farm_id = ?
          `).run(record.cow_id, farmId);
        }
      })();

      const updated = {
        id: Number(req.params.id),
        cowId: record.cow_id,
        alertId: record.alert_id,
        pregnancyConfirmed: validPreg,
        confirmedAt,
        notes: updatedNotes
      };

      logAudit(req.user?.id, farmId, 'CONFIRM_PREGNANCY', 'insemination', String(updated.id), updated, req.ip);

      if (broadcast) {
        broadcast({
          event: 'PREGNANCY_CONFIRMED',
          data: { farmId, insemination: updated }
        }, farmId);
      }

      return res.json({
        success: true,
        message: validPreg === 1 ? 'تم تأكيد الحمل بنجاح ✓' : (validPreg === 0 ? 'تم توثيق عدم ثبوت الحمل' : 'تم تحديث حالة الفحص'),
        insemination: updated
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تحديث حالة الحمل');
    }
  });

  return router;
}

