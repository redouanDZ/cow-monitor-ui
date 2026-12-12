import express from 'express';
import db, { getOrCreateFarmSettings, logAudit } from '../database.js';
import { validateFarmSettings, validateIdParam, handleRouteError } from '../middleware/validation.js';
import { requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../auth/permissions.js';

const router = express.Router();

export function createFarmRouter(broadcast, onSessionEvent = null) {
  // GET /api/farm/stats - Farm summary KPIs for active farm
  router.get('/stats', (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const settings = getOrCreateFarmSettings(farmId);

      const counts = db.prepare(`
        SELECT 
          COUNT(*) as totalCows,
          SUM(CASE WHEN status = 'lactating' THEN 1 ELSE 0 END) as milkingCows,
          SUM(CASE WHEN status = 'dry' THEN 1 ELSE 0 END) as dryCows,
          SUM(CASE WHEN status = 'pregnant' THEN 1 ELSE 0 END) as pregnantCows,
          SUM(CASE WHEN status = 'treatment' THEN 1 ELSE 0 END) as cowsUnderTreatment,
          SUM(CASE WHEN status = 'estrus' THEN 1 ELSE 0 END) as estrusDetected,
          AVG(daily_milk_yield) as avgMilkYield,
          AVG(rumination) as avgRumination,
          AVG(activity_index) as avgActivity
        FROM cows
        WHERE farm_id = ?
      `).get(farmId);

      const deviceCounts = db.prepare(`
        SELECT 
          COUNT(*) as collarsTotal,
          SUM(CASE WHEN status = 'online' THEN 1 ELSE 0 END) as collarsOnline
        FROM devices
        WHERE farm_id = ?
      `).get(farmId);

      return res.json({
        success: true,
        stats: {
          farmName: settings.farm_name,
          location: settings.location,
          feverThreshold: settings.fever_threshold,
          ruminationMinThreshold: settings.rumination_min_threshold,
          activityMinThreshold: settings.activity_min_threshold ?? 60,
          thiIndex: settings.thi_index,
          thiStatus: settings.thi_status,
          totalCows: counts?.totalCows || 0,
          milkingCows: counts?.milkingCows || 0,
          dryCows: counts?.dryCows || 0,
          heifers: counts?.pregnantCows || 0,
          cowsUnderTreatment: counts?.cowsUnderTreatment || 0,
          estrusDetected: counts?.estrusDetected || 0,
          avgMilkYield: counts?.totalCows ? Number((counts.avgMilkYield ?? 0).toFixed(1)) : 0,
          avgRumination: counts?.totalCows ? Math.round(counts.avgRumination ?? 0) : 0,
          avgActivity: counts?.totalCows ? Math.round(counts.avgActivity ?? 0) : 0,
          collarsOnline: deviceCounts?.collarsOnline || 0,
          collarsTotal: deviceCounts?.collarsTotal || 0
        }
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب إحصائيات المزرعة');
    }
  });

  // PUT /api/farm/settings - Update thresholds and farm info
  router.put('/settings', requirePermission(PERMISSIONS.EDIT_FARM_SETTINGS), validateFarmSettings, (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      getOrCreateFarmSettings(farmId);
      const {
        farmName,
        location,
        feverThreshold,
        ruminationMinThreshold,
        activityMinThreshold,
        estrusActivityMultiplier,
        thiIndex,
        thiStatus
      } = req.body;

      db.transaction(() => {
        db.prepare(`
          UPDATE farm_settings SET
            farm_name = COALESCE(?, farm_name),
            location = COALESCE(?, location),
            fever_threshold = COALESCE(?, fever_threshold),
            rumination_min_threshold = COALESCE(?, rumination_min_threshold),
            activity_min_threshold = COALESCE(?, activity_min_threshold),
            estrus_activity_multiplier = COALESCE(?, estrus_activity_multiplier),
            thi_index = COALESCE(?, thi_index),
            thi_status = COALESCE(?, thi_status),
            updated_at = CURRENT_TIMESTAMP
          WHERE farm_id = ?
        `).run(farmName, location, feverThreshold, ruminationMinThreshold, activityMinThreshold, estrusActivityMultiplier, thiIndex, thiStatus, farmId);

        // مزامنة العتبات المحدّثة مع قواعد الإنتاج الفعلية (is_shadow = 0) حتى تطبق فوراً في محرك القياسات
        if (feverThreshold !== undefined || ruminationMinThreshold !== undefined) {
          db.prepare(`
            UPDATE rule_configurations SET
              fever_threshold = COALESCE(?, fever_threshold),
              rumination_drop_min = COALESCE(?, rumination_drop_min)
            WHERE farm_id = ? AND is_shadow = 0 AND is_active = 1
          `).run(feverThreshold, ruminationMinThreshold, farmId);
        }

        // Also update farm name/location in farms table
        if (farmName || location) {
          db.prepare(`
            UPDATE farms SET
              name = COALESCE(?, name),
              location = COALESCE(?, location)
            WHERE id = ?
          `).run(farmName, location, farmId);
        }
      })();

      const sanitizedPayload = {
        ...(farmName !== undefined ? { farmName } : {}),
        ...(location !== undefined ? { location } : {}),
        ...(feverThreshold !== undefined ? { feverThreshold } : {}),
        ...(ruminationMinThreshold !== undefined ? { ruminationMinThreshold } : {}),
        ...(activityMinThreshold !== undefined ? { activityMinThreshold } : {}),
        ...(estrusActivityMultiplier !== undefined ? { estrusActivityMultiplier } : {}),
        ...(thiIndex !== undefined ? { thiIndex } : {}),
        ...(thiStatus !== undefined ? { thiStatus } : {})
      };

      logAudit(req.user?.id, farmId, 'UPDATE_FARM_SETTINGS', 'farm_settings', farmId, sanitizedPayload, req.ip);

      if (broadcast) {
        broadcast({ event: 'SETTINGS_UPDATED', data: sanitizedPayload, farmId }, farmId);
      }

      return res.json({ success: true, message: 'تم تحديث إعدادات المزرعة بنجاح' });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تحديث إعدادات المزرعة');
    }
  });

  // GET /api/farm/members - List farm members
  router.get('/members', (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      const members = db.prepare(`
        SELECT 
          m.id as membershipId,
          m.role,
          m.created_at as joinedAt,
          u.id as userId,
          u.email,
          u.name,
          u.is_active as isActive,
          u.last_login_at as lastLoginAt
        FROM memberships m
        JOIN users u ON m.user_id = u.id
        WHERE m.farm_id = ?
        ORDER BY m.created_at ASC
      `).all(farmId);

      return res.json({ success: true, members });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر جلب أعضاء المزرعة');
    }
  });

  // PUT /api/farm/members/:userId - Update member role (Owner/Admin only)
  router.put('/members/:userId', requirePermission(PERMISSIONS.MANAGE_USERS_AND_INVITES), validateIdParam('userId'), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      getOrCreateFarmSettings(farmId);
      const { userId } = req.params;
      const { role } = req.body || {};

      const validRoles = ['owner', 'vet', 'farmer'];
      if (!role || !validRoles.includes(role)) {
        return res.status(400).json({ success: false, error: 'الدور المطلوب غير صالح' });
      }

      const currentMembership = db.prepare('SELECT role FROM memberships WHERE user_id = ? AND farm_id = ?').get(userId, farmId);
      if (!currentMembership) {
        return res.status(404).json({ success: false, error: 'العضو غير موجود في هذه المزرعة' });
      }

      // 🛡️ Protect last farm owner: Cannot demote the last owner!
      if (currentMembership.role === 'owner' && role !== 'owner') {
        const ownerCount = db.prepare("SELECT COUNT(*) as count FROM memberships WHERE farm_id = ? AND role = 'owner'").get(farmId).count;
        if (ownerCount <= 1) {
          return res.status(400).json({
            success: false,
            error: 'لا يمكن تخفيض رتبة المالك الأخير للمزرعة. يجب تعيين مالك آخر أولاً'
          });
        }
      }

      db.prepare('UPDATE memberships SET role = ? WHERE user_id = ? AND farm_id = ?').run(role, userId, farmId);
      logAudit(req.user?.id, farmId, 'CHANGE_MEMBER_ROLE', 'membership', `${userId}:${farmId}`, { oldRole: currentMembership.role, newRole: role }, req.ip);

      return res.json({ success: true, message: 'تم تحديث دور العضو بنجاح' });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر تحديث دور العضو');
    }
  });

  // DELETE /api/farm/members/:userId - Remove member from farm (Owner/Admin only)
  router.delete('/members/:userId', requirePermission(PERMISSIONS.MANAGE_USERS_AND_INVITES), validateIdParam('userId'), (req, res) => {
    try {
      const farmId = req.farmId || 'farm-default';
      getOrCreateFarmSettings(farmId);
      const { userId } = req.params;

      const currentMembership = db.prepare('SELECT role FROM memberships WHERE user_id = ? AND farm_id = ?').get(userId, farmId);
      if (!currentMembership) {
        return res.status(404).json({ success: false, error: 'العضو غير موجود في هذه المزرعة' });
      }

      // 🛡️ Protect last farm owner: Cannot remove the last owner!
      if (currentMembership.role === 'owner') {
        const ownerCount = db.prepare("SELECT COUNT(*) as count FROM memberships WHERE farm_id = ? AND role = 'owner'").get(farmId).count;
        if (ownerCount <= 1) {
          return res.status(400).json({
            success: false,
            error: 'لا يمكن حذف المالك الأخير للمزرعة. يجب نقل الملكية أو تعيين مالك آخر أولاً'
          });
        }
      }

      db.prepare('DELETE FROM memberships WHERE user_id = ? AND farm_id = ?').run(userId, farmId);
      logAudit(req.user?.id, farmId, 'REMOVE_FARM_MEMBER', 'membership', `${userId}:${farmId}`, { role: currentMembership.role }, req.ip);

      if (typeof onSessionEvent === 'function') {
        try { onSessionEvent({ type: 'remove-member', userId, farmId }); } catch {}
      }

      return res.json({ success: true, message: 'تمت إزالة العضو من المزرعة بنجاح' });
    } catch (err) {
      return handleRouteError(res, err, 'تعذر حذف العضو');
    }
  });

  return router;
}
