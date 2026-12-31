/**
 * 📦 CowMonitor Dataset Exporter Router (Machine Learning & Training Pipelines)
 * -------------------------------------------------------------------------------
 * تصدير حزم البيانات الخام والتشخيصات السريرية بصيغة CSV أو JSON (متاح للطبيب والمدير فقط)
 */

import express from 'express';
import db, { logAudit } from '../database.js';
import { requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import { handleRouteError } from '../middleware/validation.js';

const router = express.Router();

function escapeCsvField(val) {
  if (val === null || val === undefined) return '';
  let str = String(val);
  // حماية ضد هجمات حقن معادلات CSV في Excel/Calc (حتى مع وجود مسافات بادئة)
  if (/^[\s]*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function addDateRangeFilter(col, from, to, params) {
  let clause = '';
  if (from) {
    clause += ` AND datetime(${col}) >= datetime(?)`;
    params.push(from);
  }
  if (to) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      clause += ` AND datetime(${col}) < datetime(?, '+1 day')`;
    } else {
      clause += ` AND datetime(${col}) <= datetime(?)`;
    }
    params.push(to);
  }
  return clause;
}

export function createExportRouter() {
  // GET /api/export/dataset?format=csv|json&from=&to=
  router.get('/dataset', requirePermission(PERMISSIONS.EXPORT_DATA), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const { format = 'json', from, to } = req.query;
      if ([format, from, to].some(v => v !== undefined && typeof v !== 'string')) {
        return res.status(400).json({ success: false, error: 'معاملات التصدير غير صالحة' });
      }
      const fmt = format.trim().toLowerCase();
      if (fmt !== 'json' && fmt !== 'csv') {
        return res.status(400).json({ success: false, error: 'صيغة التصدير غير مدعومة (المتاح: json أو csv)' });
      }

      // 1. Fetch cows
      const cows = db.prepare('SELECT * FROM cows WHERE farm_id = ?').all(farmId);
      const cowsMap = new Map(cows.map(c => [c.id, c]));

      // 2. Fetch raw telemetry (bounded at 50,000 rows to protect memory)
      let telemWhere = 'WHERE t.farm_id = ?';
      const telemParams = [farmId];
      telemWhere += addDateRangeFilter('t.recorded_at', from, to, telemParams);
      const telemetry = db.prepare(`
        SELECT 
          t.id, t.cow_id, t.device_id, t.temperature, t.rumination, t.activity_index,
          t.battery, t.rssi, t.firmware_version, t.seq, t.recorded_at
        FROM telemetry_records t
        ${telemWhere}
        ORDER BY t.recorded_at ASC
        LIMIT 50000
      `).all(...telemParams);

      // 3. Fetch alerts with reviews
      let alertWhere = 'WHERE a.farm_id = ?';
      const alertParams = [farmId];
      alertWhere += addDateRangeFilter('a.created_at', from, to, alertParams);
      const alerts = db.prepare(`
        SELECT 
          a.id, a.cow_id, a.tag_number, a.type, a.severity, a.rule_version, a.features_snapshot,
          a.acknowledged, a.created_at,
          r.verdict, r.diagnosis, r.notes as review_notes, r.reviewer, r.response_minutes, r.reviewed_at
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
        ORDER BY a.created_at ASC
        LIMIT 50000
      `).all(...alertParams);

      // 4. Fetch manual events
      let manualWhere = 'WHERE farm_id = ?';
      const manualParams = [farmId];
      manualWhere += addDateRangeFilter('occurred_at', from, to, manualParams);
      const manualEvents = db.prepare(`
        SELECT id, cow_id, event_type, occurred_at, detected_by_system, notes, recorded_by, created_at
        FROM manual_events
        ${manualWhere}
        ORDER BY occurred_at ASC
        LIMIT 50000
      `).all(...manualParams);

      // 5. Fetch inseminations
      let insemWhere = 'WHERE farm_id = ?';
      const insemParams = [farmId];
      insemWhere += addDateRangeFilter('inseminated_at', from, to, insemParams);
      const inseminations = db.prepare(`
        SELECT id, cow_id, alert_id, inseminated_at, pregnancy_confirmed, confirmed_at, notes
        FROM insemination_outcomes
        ${insemWhere}
        ORDER BY inseminated_at ASC
        LIMIT 50000
      `).all(...insemParams);

      logAudit(req.user?.id, farmId, 'EXPORT_DATASET', 'farm', farmId, { format: fmt }, req.ip);

      // Format JSON
      if (fmt === 'json') {
        return res.json({
          success: true,
          farmId,
          exportedAt: new Date().toISOString(),
          recordCounts: {
            cows: cows.length,
            telemetry: telemetry.length,
            alerts: alerts.length,
            manualEvents: manualEvents.length,
            inseminations: inseminations.length
          },
          cows,
          telemetry,
          alerts,
          manualEvents,
          inseminations
        });
      }

      // Format CSV
      const safeFarmId = String(farmId).replace(/[^a-zA-Z0-9_-]/g, '_');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="bovimoove_dataset_${safeFarmId}_${Date.now()}.csv"`);

      const csvHeader = [
        'record_type',
        'record_id',
        'cow_id',
        'cow_tag',
        'cow_name',
        'timestamp',
        'telemetry_temp',
        'telemetry_rumination',
        'telemetry_activity',
        'telemetry_battery',
        'telemetry_rssi',
        'firmware_version',
        'seq_number',
        'alert_type',
        'alert_severity',
        'rule_version',
        'review_verdict',
        'review_diagnosis',
        'review_response_minutes',
        'event_type',
        'detected_by_system',
        'pregnancy_confirmed',
        'notes'
      ].join(',') + '\n';

      const csvLines = [csvHeader.trimEnd()];

      // Append Telemetry records
      for (const t of telemetry) {
        const cow = cowsMap.get(t.cow_id);
        csvLines.push([
          'telemetry',
          escapeCsvField(t.id),
          escapeCsvField(t.cow_id || ''),
          escapeCsvField(cow?.tag_number || ''),
          escapeCsvField(cow?.name || ''),
          escapeCsvField(t.recorded_at),
          t.temperature,
          t.rumination ?? '',
          t.activity_index ?? '',
          t.battery ?? '',
          t.rssi ?? '',
          escapeCsvField(t.firmware_version || ''),
          t.seq ?? '',
          '', '', '', '', '', '', '', '', '', ''
        ].join(','));
      }

      // Append Alerts with latest reviews
      for (const a of alerts) {
        const cow = cowsMap.get(a.cow_id);
        csvLines.push([
          'alert',
          escapeCsvField(a.id),
          escapeCsvField(a.cow_id || ''),
          escapeCsvField(a.tag_number || cow?.tag_number || ''),
          escapeCsvField(cow?.name || ''),
          escapeCsvField(a.created_at),
          '', '', '', '', '', '', '',
          escapeCsvField(a.type),
          escapeCsvField(a.severity),
          escapeCsvField(a.rule_version || ''),
          escapeCsvField(a.verdict || ''),
          escapeCsvField(a.diagnosis || ''),
          a.response_minutes ?? '',
          '', '', '',
          escapeCsvField(a.review_notes || '')
        ].join(','));
      }

      // Append Manual missed events
      for (const m of manualEvents) {
        const cow = cowsMap.get(m.cow_id);
        csvLines.push([
          'manual_event',
          escapeCsvField(m.id),
          escapeCsvField(m.cow_id),
          escapeCsvField(cow?.tag_number || ''),
          escapeCsvField(cow?.name || ''),
          escapeCsvField(m.occurred_at),
          '', '', '', '', '', '', '',
          '', '', '', '', '', '',
          escapeCsvField(m.event_type),
          m.detected_by_system,
          '',
          escapeCsvField(m.notes || '')
        ].join(','));
      }

      // Append Inseminations
      for (const i of inseminations) {
        const cow = cowsMap.get(i.cow_id);
        csvLines.push([
          'insemination',
          escapeCsvField(i.id),
          escapeCsvField(i.cow_id),
          escapeCsvField(cow?.tag_number || ''),
          escapeCsvField(cow?.name || ''),
          escapeCsvField(i.inseminated_at),
          '', '', '', '', '', '', '',
          '', '', '', '', '', '', '', '',
          i.pregnancy_confirmed !== null ? i.pregnancy_confirmed : 'pending',
          escapeCsvField(i.notes || '')
        ].join(','));
      }

      return res.send(csvLines.join('\n') + '\n');
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تصدير حزمة البيانات');
    }
  });

  return router;
}

