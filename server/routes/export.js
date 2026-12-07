/**
 * 📦 CowMonitor Dataset Exporter Router (Machine Learning & Training Pipelines)
 * -------------------------------------------------------------------------------
 * تصدير حزم البيانات الخام والتشخيصات السريرية بصيغة CSV أو JSON (متاح للطبيب والمدير فقط)
 */

import express from 'express';
import db from '../database.js';
import { requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';
import { handleRouteError } from '../middleware/validation.js';

const router = express.Router();

function escapeCsvField(val) {
  if (val === null || val === undefined) return '';
  let str = String(val);
  // حماية ضد هجمات حقن معادلات CSV في Excel/Calc
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function createExportRouter() {
  // GET /api/export/dataset?format=csv|json&from=&to=
  router.get('/dataset', requirePermission(PERMISSIONS.EXPORT_DATA), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const { format = 'json', from, to } = req.query;
      const fmt = String(format).toLowerCase();
      if (fmt !== 'json' && fmt !== 'csv') {
        return res.status(400).json({ success: false, error: 'صيغة التصدير غير مدعومة (المتاح: json أو csv)' });
      }

      // 1. Fetch cows
      const cows = db.prepare('SELECT * FROM cows WHERE farm_id = ?').all(farmId);
      const cowsMap = new Map(cows.map(c => [c.id, c]));

      // 2. Fetch raw telemetry
      let telemWhere = 'WHERE t.farm_id = ?';
      const telemParams = [farmId];
      if (from) {
        telemWhere += ' AND t.recorded_at >= ?';
        telemParams.push(from);
      }
      if (to) {
        telemWhere += ' AND t.recorded_at <= ?';
        telemParams.push(to);
      }
      const telemetry = db.prepare(`
        SELECT 
          t.id, t.cow_id, t.device_id, t.temperature, t.rumination, t.activity_index,
          t.battery, t.rssi, t.firmware_version, t.seq, t.recorded_at
        FROM telemetry_records t
        ${telemWhere}
        ORDER BY t.recorded_at ASC
      `).all(...telemParams);

      // 3. Fetch alerts with reviews
      let alertWhere = 'WHERE a.farm_id = ?';
      const alertParams = [farmId];
      if (from) {
        alertWhere += ' AND a.created_at >= ?';
        alertParams.push(from);
      }
      if (to) {
        alertWhere += ' AND a.created_at <= ?';
        alertParams.push(to);
      }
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
      `).all(...alertParams);

      // 4. Fetch manual events
      let manualWhere = 'WHERE farm_id = ?';
      const manualParams = [farmId];
      if (from) {
        manualWhere += ' AND occurred_at >= ?';
        manualParams.push(from);
      }
      if (to) {
        manualWhere += ' AND occurred_at <= ?';
        manualParams.push(to);
      }
      const manualEvents = db.prepare(`
        SELECT id, cow_id, event_type, occurred_at, detected_by_system, notes, recorded_by, created_at
        FROM manual_events
        ${manualWhere}
        ORDER BY occurred_at ASC
      `).all(...manualParams);

      // 5. Fetch inseminations
      let insemWhere = 'WHERE farm_id = ?';
      const insemParams = [farmId];
      if (from) {
        insemWhere += ' AND inseminated_at >= ?';
        insemParams.push(from);
      }
      if (to) {
        insemWhere += ' AND inseminated_at <= ?';
        insemParams.push(to);
      }
      const inseminations = db.prepare(`
        SELECT id, cow_id, alert_id, inseminated_at, pregnancy_confirmed, confirmed_at, notes
        FROM insemination_outcomes
        ${insemWhere}
        ORDER BY inseminated_at ASC
      `).all(...insemParams);

      // Format JSON
      if (format.toLowerCase() === 'json') {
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
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="cowmonitor_dataset_${farmId}_${Date.now()}.csv"`);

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

      let csvBody = csvHeader;

      // Append Telemetry records
      for (const t of telemetry) {
        const cow = cowsMap.get(t.cow_id);
        csvBody += [
          'telemetry',
          t.id,
          t.cow_id || '',
          escapeCsvField(cow?.tag_number || ''),
          escapeCsvField(cow?.name || ''),
          t.recorded_at,
          t.temperature,
          t.rumination ?? '',
          t.activity_index ?? '',
          t.battery ?? '',
          t.rssi ?? '',
          escapeCsvField(t.firmware_version || ''),
          t.seq ?? '',
          '', '', '', '', '', '', '', '', '', ''
        ].join(',') + '\n';
      }

      // Append Alerts with latest reviews
      for (const a of alerts) {
        const cow = cowsMap.get(a.cow_id);
        csvBody += [
          'alert',
          a.id,
          a.cow_id || '',
          escapeCsvField(a.tag_number || cow?.tag_number || ''),
          escapeCsvField(cow?.name || ''),
          a.created_at,
          '', '', '', '', '', '', '',
          escapeCsvField(a.type),
          escapeCsvField(a.severity),
          escapeCsvField(a.rule_version || ''),
          escapeCsvField(a.verdict || ''),
          escapeCsvField(a.diagnosis || ''),
          a.response_minutes ?? '',
          '', '', '',
          escapeCsvField(a.review_notes || '')
        ].join(',') + '\n';
      }

      // Append Manual missed events
      for (const m of manualEvents) {
        const cow = cowsMap.get(m.cow_id);
        csvBody += [
          'manual_event',
          m.id,
          m.cow_id,
          escapeCsvField(cow?.tag_number || ''),
          escapeCsvField(cow?.name || ''),
          m.occurred_at,
          '', '', '', '', '', '', '',
          '', '', '', '', '', '',
          escapeCsvField(m.event_type),
          m.detected_by_system,
          '',
          escapeCsvField(m.notes || '')
        ].join(',') + '\n';
      }

      // Append Inseminations
      for (const i of inseminations) {
        const cow = cowsMap.get(i.cow_id);
        csvBody += [
          'insemination',
          i.id,
          i.cow_id,
          escapeCsvField(cow?.tag_number || ''),
          escapeCsvField(cow?.name || ''),
          i.inseminated_at,
          '', '', '', '', '', '', '',
          '', '', '', '', '', '', '', '',
          i.pregnancy_confirmed !== null ? i.pregnancy_confirmed : 'pending',
          escapeCsvField(i.notes || '')
        ].join(',') + '\n';
      }

      return res.send(csvBody);
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تصدير حزمة البيانات');
    }
  });

  return router;
}

