import express from 'express';
import crypto from 'crypto';
import db, { logAudit } from '../database.js';
import { 
  analyzeEstrus, 
  predictHealthRisks, 
  predictCalvingOnset, 
  detectEarlyLameness,
  resolveEstrusStage
} from '../ai/predictiveEngine.js';
import {
  validateIdParam,
  validateCreateCow,
  validateCreateNote,
  handleRouteError
} from '../middleware/validation.js';
import { requirePermission } from '../middleware/auth.js';
import { hasPermission, PERMISSIONS } from '../auth/permissions.js';

const router = express.Router();

const STATUS_LABELS = {
  lactating: 'حلوب نشطة',
  dry: 'فترة تجفيف',
  estrus: 'فترة شبق (جاهزة للتلقيح)',
  treatment: 'تحت العلاج',
  pregnant: 'عشار مؤكد'
};

export function createCowsRouter(broadcast) {
  // GET /api/cows - List all cows in the active farm
  router.get('/', (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';

      const cows = db.prepare(`
        SELECT 
          id,
          tag_number as tagNumber,
          name,
          breed,
          barn_group as "group",
          status,
          status_label as statusLabel,
          birth_date as birthDate,
          lactation_number as lactationNumber,
          days_in_milk as daysInMilk,
          daily_milk_yield as dailyMilkYield,
          device_id as deviceId,
          collar_battery as collarBattery,
          signal_rssi as signalRssi,
          temperature,
          ambient_temperature as ambientTemperature,
          rumination,
          activity_index as activityIndex,
          health_score as healthScore,
          estrus_probability as estrusProbability,
          estrus_started_at as estrusStartedAt,
          last_check as lastCheck
        FROM cows
        WHERE farm_id = ?
        ORDER BY 
          CASE status
          WHEN 'treatment' THEN 1
          WHEN 'estrus' THEN 2
          ELSE 3
        END,
        tag_number ASC
      `).all(farmId);

      const nowMs = Date.now();
      for (const cow of cows) {
        if (cow.status === 'estrus') {
          cow.estrusStage = resolveEstrusStage({
            estrusStartedAt: cow.estrusStartedAt,
            nowMs
          });
        } else {
          cow.estrusStage = null;
        }
      }

      return res.json({ success: true, cows });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب قائمة الأبقار');
    }
  });

  // GET /api/cows/:id - Detailed 360 profile with history and notes (Isolated per farm)
  router.get('/:id', validateIdParam('id'), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';

      const cow = db.prepare(`
        SELECT 
          id,
          tag_number as tagNumber,
          name,
          breed,
          barn_group as "group",
          status,
          status_label as statusLabel,
          birth_date as birthDate,
          lactation_number as lactationNumber,
          days_in_milk as daysInMilk,
          daily_milk_yield as dailyMilkYield,
          device_id as deviceId,
          collar_battery as collarBattery,
          signal_rssi as signalRssi,
          temperature,
          ambient_temperature as ambientTemperature,
          rumination,
          activity_index as activityIndex,
          health_score as healthScore,
          estrus_probability as estrusProbability,
          estrus_started_at as estrusStartedAt,
          last_check as lastCheck
        FROM cows
        WHERE id = ? AND farm_id = ?
      `).get(req.params.id, farmId);

      // Return 404 (Not Found) rather than 403 to prevent resource enumeration
      if (!cow) {
        return res.status(404).json({ success: false, error: 'البقرة المطلوبة غير موجودة في هذه المزرعة' });
      }

      // Fetch 24h history for this cow & farm
      const history = db.prepare(`
        SELECT 
          strftime('%H:%M', recorded_at) as time,
          temperature as temp,
          ambient_temperature as ambientTemp,
          rumination,
          activity_index as activity
        FROM telemetry_records
        WHERE cow_id = ? AND farm_id = ?
        ORDER BY recorded_at DESC
        LIMIT 12
      `).all(cow.id, farmId);

      // Fetch medical notes
      const notes = db.prepare(`
        SELECT id, author, note as text, strftime('%Y-%m-%d %H:%M', created_at) as date
        FROM medical_notes
        WHERE cow_id = ? AND farm_id = ?
        ORDER BY created_at DESC
      `).all(cow.id, farmId);

      cow.history = history.reverse();
      cow.notes = notes;

      // Run Comprehensive AI Predictive Analysis
      cow.aiPredictions = {
        estrus: analyzeEstrus(cow),
        healthRisk: predictHealthRisks(cow),
        calving: predictCalvingOnset(cow),
        lameness: detectEarlyLameness(cow)
      };

      return res.json({ success: true, cow });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب ملف البقرة');
    }
  });

  // POST /api/cows - Register new cow and pair with ESP32 collar
  router.post('/', requirePermission(PERMISSIONS.ADD_COW), validateCreateCow, (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const {
        tagNumber,
        name,
        breed,
        group,
        deviceId
      } = req.body;

      const id = farmId === 'farm-default' ? `cow-${tagNumber}` : `cow-${farmId}-${tagNumber}`;
      const devId = deviceId || (farmId === 'farm-default' ? `ESP32-CM-${tagNumber}` : `ESP32-${farmId.slice(-6)}-${tagNumber}`.slice(0, 30));

      const existingCowInFarm = db.prepare('SELECT id FROM cows WHERE farm_id = ? AND tag_number = ?').get(farmId, tagNumber);
      if (existingCowInFarm) {
        return res.status(409).json({ success: false, error: 'رقم القرط مسجل مسبقاً في هذه المزرعة' });
      }

      // منع اختطاف أو إعادة تعيين طوق مملوك لمزرعة أخرى أو مرتبط ببقرة أخرى في نفس المزرعة
      const existingDevice = db.prepare('SELECT id, farm_id, cow_id FROM devices WHERE device_id = ?').get(devId);
      if (existingDevice && existingDevice.farm_id && existingDevice.farm_id !== farmId) {
        return res.status(409).json({
          success: false,
          error: 'معرّف طوق التتبع (deviceId) مسجل بالفعل لمزرعة أخرى'
        });
      }
      if (existingDevice && existingDevice.cow_id) {
        const assignedCow = db.prepare('SELECT id, tag_number FROM cows WHERE id = ? AND farm_id = ?').get(existingDevice.cow_id, farmId);
        if (assignedCow) {
          return res.status(409).json({
            success: false,
            error: `معرّف طوق التتبع (deviceId) مرتبط بالفعل ببقرة أخرى (#${assignedCow.tag_number})`
          });
        }
      }

      // توليد مفتاح تشفير عشوائي آمن خاص بهذا الطوق
      const collarSecretKey = crypto.randomBytes(32).toString('hex');
      const devRowId = farmId === 'farm-default' ? `dev-${tagNumber}` : `dev-${farmId}-${tagNumber}`;

      db.transaction(() => {
        db.prepare(`
          INSERT INTO cows (
            id, tag_number, name, breed, barn_group, status, status_label,
            device_id, collar_battery, signal_rssi, temperature, rumination, activity_index, farm_id
          ) VALUES (
            ?, ?, ?, ?, ?, 'lactating', 'حلوب نشطة',
            ?, 100, -55, 38.5, 480, 100, ?
          )
        `).run(id, tagNumber, name, breed || 'هولشتاين (Holstein)', group || 'حظيرة الحليب (أ)', devId, farmId);

        // Pair or create device with unique secret_key and farm_id
        db.prepare(`
          INSERT INTO devices (id, device_id, battery_level, signal_rssi, status, cow_id, secret_key, farm_id)
          VALUES (?, ?, 100, -55, 'online', ?, ?, ?)
          ON CONFLICT(device_id) DO UPDATE SET 
            cow_id = excluded.cow_id, 
            status = 'online',
            farm_id = excluded.farm_id,
            secret_key = COALESCE(devices.secret_key, excluded.secret_key)
        `).run(devRowId, devId, id, collarSecretKey, farmId);
      })();

      const savedDevice = db.prepare('SELECT secret_key FROM devices WHERE device_id = ?').get(devId);
      const effectiveSecret = savedDevice?.secret_key || collarSecretKey;
      const canViewSecret = hasPermission(req.userRole, PERMISSIONS.PAIR_COLLAR, Boolean(req.user?.is_system_admin));

      logAudit(req.user?.id, farmId, 'REGISTER_COW', 'cow', id, { tagNumber, name, deviceId: devId }, req.ip);

      if (broadcast) {
        broadcast({ event: 'COW_ADDED', data: { id, tagNumber, name, deviceId: devId, farmId } }, farmId);
      }

      return res.status(201).json({
        success: true,
        cowId: id,
        deviceId: devId,
        ...(canViewSecret ? { secretKey: effectiveSecret } : {}),
        message: 'تم تسجيل البقرة وربط الطوق بنجاح'
      });
    } catch (err) {
      if (err.message && err.message.includes('UNIQUE constraint failed')) {
        return res.status(409).json({ success: false, error: 'رقم القرط مسجل مسبقاً' });
      }
      return handleRouteError(res, err, 'حدث خطأ أثناء تسجيل البقرة');
    }
  });

  // PUT /api/cows/:id - Update cow basic info (name, group, breed, status)
  router.put('/:id', requirePermission(PERMISSIONS.EDIT_COW), validateIdParam('id'), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const cow = db.prepare('SELECT id FROM cows WHERE id = ? AND farm_id = ?').get(req.params.id, farmId);

      if (!cow) {
        return res.status(404).json({ success: false, error: 'البقرة غير موجودة' });
      }

      const { name, group, breed, status } = req.body || {};

      let cleanName = null;
      if (name !== undefined) {
        if (typeof name !== 'string' || !name.trim() || name.trim().length > 50) {
          return res.status(400).json({ success: false, error: 'VALIDATION_ERROR: اسم البقرة غير صالح (1-50 حرفاً)' });
        }
        cleanName = name.trim();
      }

      let cleanGroup = null;
      if (group !== undefined) {
        if (typeof group !== 'string' || !group.trim() || group.trim().length > 60) {
          return res.status(400).json({ success: false, error: 'VALIDATION_ERROR: اسم الحظيرة غير صالح (1-60 حرفاً)' });
        }
        cleanGroup = group.trim();
      }

      let cleanBreed = null;
      if (breed !== undefined) {
        if (typeof breed !== 'string' || !breed.trim() || breed.trim().length > 60) {
          return res.status(400).json({ success: false, error: 'VALIDATION_ERROR: السلالة غير صالحة (1-60 حرفاً)' });
        }
        cleanBreed = breed.trim();
      }

      let cleanStatus = null;
      let cleanStatusLabel = null;
      if (status !== undefined) {
        if (typeof status !== 'string' || !STATUS_LABELS[status]) {
          return res.status(400).json({ success: false, error: 'VALIDATION_ERROR: حالة البقرة غير صالحة' });
        }
        cleanStatus = status;
        cleanStatusLabel = STATUS_LABELS[status];
      }

      db.prepare(`
        UPDATE cows SET
          name = COALESCE(?, name),
          barn_group = COALESCE(?, barn_group),
          breed = COALESCE(?, breed),
          status = COALESCE(?, status),
          status_label = COALESCE(?, status_label),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND farm_id = ?
      `).run(cleanName, cleanGroup, cleanBreed, cleanStatus, cleanStatusLabel, cow.id, farmId);

      const sanitizedChanges = {
        ...(cleanName !== null ? { name: cleanName } : {}),
        ...(cleanGroup !== null ? { group: cleanGroup } : {}),
        ...(cleanBreed !== null ? { breed: cleanBreed } : {}),
        ...(cleanStatus !== null ? { status: cleanStatus } : {})
      };
      logAudit(req.user?.id, farmId, 'UPDATE_COW', 'cow', cow.id, sanitizedChanges, req.ip);

      return res.json({ success: true, message: 'تم تحديث بيانات البقرة بنجاح' });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تحديث بيانات البقرة');
    }
  });

  // DELETE /api/cows/:id - Remove cow
  router.delete('/:id', requirePermission(PERMISSIONS.EDIT_COW), validateIdParam('id'), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const cow = db.prepare('SELECT id, tag_number, name FROM cows WHERE id = ? AND farm_id = ?').get(req.params.id, farmId);

      if (!cow) {
        return res.status(404).json({ success: false, error: 'البقرة غير موجودة' });
      }

      db.prepare('DELETE FROM cows WHERE id = ? AND farm_id = ?').run(cow.id, farmId);
      logAudit(req.user?.id, farmId, 'DELETE_COW', 'cow', cow.id, { tagNumber: cow.tag_number, name: cow.name }, req.ip);

      if (broadcast) {
        broadcast({ event: 'COW_DELETED', data: { id: cow.id, farmId } }, farmId);
      }

      return res.json({ success: true, message: 'تم حذف البقرة بنجاح' });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر حذف البقرة');
    }
  });

  // POST /api/cows/:id/notes - Add veterinary note (Author taken securely from session)
  router.post('/:id/notes', requirePermission(PERMISSIONS.WRITE_MEDICAL_NOTES), validateIdParam('id'), validateCreateNote, (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const cow = db.prepare('SELECT id FROM cows WHERE id = ? AND farm_id = ?').get(req.params.id, farmId);

      if (!cow) {
        return res.status(404).json({ success: false, error: 'البقرة غير موجودة' });
      }

      const { text } = req.body;
      // Do NOT trust author sent from client - derive strictly from authenticated user
      const author = req.user?.name || req.user?.email || req.trustedAuthor || 'الطبيب البيطري المعتمد';

      const ins = db.prepare(`
        INSERT INTO medical_notes (cow_id, farm_id, author, note)
        VALUES (?, ?, ?, ?)
      `);
      const result = ins.run(cow.id, farmId, author, text);

      logAudit(req.user?.id, farmId, 'ADD_MEDICAL_NOTE', 'medical_note', String(result.lastInsertRowid), { cowId: cow.id, author }, req.ip);

      return res.status(201).json({ success: true, noteId: result.lastInsertRowid });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تسجيل الملاحظة الطبية');
    }
  });

  return router;
}
