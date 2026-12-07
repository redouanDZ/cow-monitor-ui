import express from 'express';
import crypto from 'crypto';
import db, { logAudit } from '../database.js';
import { handleRouteError, validateIdParam } from '../middleware/validation.js';
import { requirePermission } from '../middleware/auth.js';
import { hasPermission, PERMISSIONS } from '../auth/permissions.js';

const router = express.Router();

export function createDevicesRouter() {
  // GET /api/devices - List all ESP32 collars for the active farm
  router.get('/', (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const canViewSecrets = hasPermission(req.userRole, PERMISSIONS.PAIR_COLLAR, Boolean(req.user?.is_system_admin));

      const devices = db.prepare(`
        SELECT 
          d.id,
          d.device_id as deviceId,
          d.mac_address as macAddress,
          d.firmware_version as firmware,
          d.battery_level as battery,
          d.signal_rssi as rssi,
          d.status,
          d.last_seen as lastSeen,
          d.secret_key as secretKey,
          c.tag_number as assignedCowTag,
          c.name as assignedCowName
        FROM devices d
        LEFT JOIN cows c ON d.cow_id = c.id
        WHERE d.farm_id = ?
        ORDER BY d.last_seen DESC
      `).all(farmId).map(dev => (
        canViewSecrets ? dev : { ...dev, secretKey: null }
      ));

      return res.json({ success: true, devices });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب أسطول الأجهزة');
    }
  });

  // POST /api/devices/:id/rotate-secret - Rotate collar secret key (Owner/Admin only)
  router.post('/:id/rotate-secret', requirePermission(PERMISSIONS.PAIR_COLLAR), validateIdParam('id'), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const device = db.prepare('SELECT id, device_id FROM devices WHERE id = ? AND farm_id = ?').get(req.params.id, farmId);

      if (!device) {
        return res.status(404).json({ success: false, error: 'الجهاز غير موجود في هذه المزرعة' });
      }

      const newSecret = crypto.randomBytes(32).toString('hex');
      db.prepare('UPDATE devices SET secret_key = ? WHERE id = ? AND farm_id = ?').run(newSecret, device.id, farmId);

      logAudit(req.user?.id, farmId, 'ROTATE_DEVICE_SECRET', 'device', device.id, { deviceId: device.device_id }, req.ip);

      return res.json({
        success: true,
        secretKey: newSecret,
        message: 'تم توليد مفتاح سري جديد للطوق بنجاح'
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تدوير مفتاح الطوق');
    }
  });

  return router;
}
