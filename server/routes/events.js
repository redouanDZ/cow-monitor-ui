/**
 * 📝 CowMonitor Manual Clinical Events & Ground Truth Router
 * ------------------------------------------------------------
 * تسجيل ومتابعة الأحداث السريرية الفائتة التي لم يكتشفها النظام لحساب الحساسية (Sensitivity)
 */

import express from 'express';
import db, { logAudit } from '../database.js';
import { handleRouteError } from '../middleware/validation.js';
import { requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';

const router = express.Router();

const VALID_EVENT_TYPES = new Set(['estrus', 'mastitis', 'fever', 'lameness', 'calving', 'other']);

export function createEventsRouter(broadcast) {
  // GET /api/events - List manual events for farm (optionally filtered by cowId)
  router.get('/', (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const { cowId } = req.query;
      if (cowId !== undefined && typeof cowId !== 'string') {
        return res.status(400).json({ success: false, error: 'معرّف البقرة غير صالح' });
      }

      let where = 'WHERE m.farm_id = ?';
      const params = [farmId];

      if (cowId) {
        where += ' AND m.cow_id = ?';
        params.push(cowId);
      }

      const events = db.prepare(`
        SELECT 
          m.id,
          m.cow_id as cowId,
          c.tag_number as tagNumber,
          c.name as cowName,
          m.event_type as eventType,
          strftime('%Y-%m-%d %H:%M', m.occurred_at) as occurredAt,
          m.occurred_at as rawOccurredAt,
          m.detected_by_system as detectedBySystem,
          m.notes,
          m.recorded_by as recordedBy,
          strftime('%Y-%m-%d %H:%M', m.created_at) as createdAt
        FROM manual_events m
        LEFT JOIN cows c ON m.cow_id = c.id
        ${where}
        ORDER BY m.occurred_at DESC
      `).all(...params);

      const formatted = events.map(e => ({
        ...e,
        detectedBySystem: Boolean(e.detectedBySystem)
      }));

      return res.json({ success: true, events: formatted });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب قائمة الأحداث السريرية');
    }
  });

  // POST /api/events - Record a missed clinical event (Ground Truth)
  router.post('/', requirePermission(PERMISSIONS.REVIEW_ALERTS_AND_EVENTS), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const { cowId, eventType, occurredAt, notes } = req.body || {};

      if (!cowId || typeof cowId !== 'string') {
        return res.status(400).json({ success: false, error: 'معرّف البقرة إلزامي' });
      }

      const cow = db.prepare('SELECT id, tag_number, name FROM cows WHERE id = ? AND farm_id = ?').get(cowId, farmId);
      if (!cow) {
        return res.status(404).json({ success: false, error: 'البقرة غير مسجلة في هذه المزرعة' });
      }

      if (!eventType || !VALID_EVENT_TYPES.has(eventType)) {
        return res.status(400).json({
          success: false,
          error: "نوع الحدث غير صحيح ('estrus', 'mastitis', 'fever', 'lameness', 'calving', 'other')"
        });
      }

      let occurredIso;
      if (occurredAt) {
        const parsed = new Date(occurredAt);
        if (isNaN(parsed.getTime())) {
          return res.status(400).json({ success: false, error: 'صيغة تاريخ ووقت الحدث غير صالحة' });
        }
        occurredIso = parsed.toISOString();
      } else {
        occurredIso = new Date().toISOString();
      }
      const occurredTimestampSec = Math.floor(new Date(occurredIso).getTime() / 1000);

      // Automated calculation of detected_by_system:
      // Searches for a production alert of the same type for this cow within a +/- 24 hours window (86400 seconds)
      const matchingAlert = db.prepare(`
        SELECT id, type, created_at
        FROM alerts
        WHERE cow_id = ? AND farm_id = ? AND type = ? AND (is_shadow = 0 OR is_shadow IS NULL)
          AND ABS(strftime('%s', created_at) - ?) <= 86400
        LIMIT 1
      `).get(cow.id, farmId, eventType, occurredTimestampSec);

      const detectedBySystem = matchingAlert ? 1 : 0;
      const recordedBy = req.user?.name || req.user?.email || 'مستخدم معتمد';

      if (notes !== undefined && notes !== null && (typeof notes !== 'string' || notes.trim().length > 1000)) {
        return res.status(400).json({ success: false, error: 'الملاحظات يجب أن تكون نصية ولا تتجاوز 1000 حرف' });
      }
      const cleanNotes = notes ? notes.trim() : null;

      const insertRes = db.prepare(`
        INSERT INTO manual_events (
          cow_id, event_type, occurred_at, detected_by_system, notes, recorded_by, farm_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        cow.id,
        eventType,
        occurredIso,
        detectedBySystem,
        cleanNotes,
        recordedBy,
        farmId
      );

      const newEvent = {
        id: insertRes.lastInsertRowid,
        cowId: cow.id,
        tagNumber: cow.tag_number,
        cowName: cow.name,
        eventType,
        occurredAt: occurredIso,
        detectedBySystem: Boolean(detectedBySystem),
        matchingAlertId: matchingAlert?.id || null,
        notes: cleanNotes,
        recordedBy
      };

      logAudit(req.user?.id, farmId, 'RECORD_MANUAL_EVENT', 'manual_event', String(newEvent.id), newEvent, req.ip);

      if (broadcast) {
        broadcast({
          event: 'MANUAL_EVENT_RECORDED',
          data: { farmId, event: newEvent }
        }, farmId);
      }

      return res.status(201).json({
        success: true,
        message: detectedBySystem 
          ? 'تم تسجيل الحدث (تمت مطابقة تنبيه سابق من النظام خلال ±24 ساعة)'
          : 'تم تسجيل الحدث كحالة فائتة لم يرصدها النظام (تُحسب في تقييم الحساسية)',
        event: newEvent
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تسجيل الحدث السريري');
    }
  });

  return router;
}
