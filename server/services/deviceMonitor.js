/**
 * 📡 CowMonitor Periodic IoT Device Monitor & Data Retention Service
 * -------------------------------------------------------------------
 * مهمة دورية لمراقبة الأطواق، تحويل الأجهزة غير المستجيبة منذ 15 دقيقة إلى offline،
 * توليد تنبيهات "طوق منقطع"، وتطبيق سياسة الأرشفة للقياسات القديمة.
 */

import db from '../database.js';

/**
 * فحص الأجهزة المتوقفة عن الإرسال وتوليد تنبيهات الانقطاع
 */
export function checkOfflineDevices(broadcast) {
  try {
    // 1. البحث عن الأجهزة التي لا تزال موسومة بـ 'online' لكن آخر ظهور لها تجاوز 15 دقيقة
    const offlineCollars = db.prepare(`
      SELECT 
        d.id,
        d.device_id as deviceId,
        d.farm_id as farmId,
        d.cow_id as cowId,
        d.last_seen as lastSeen,
        c.tag_number as cowTag,
        c.name as cowName
      FROM devices d
      LEFT JOIN cows c ON d.cow_id = c.id
      WHERE d.status = 'online'
        AND datetime(d.last_seen) < datetime('now', '-15 minutes')
    `).all();

    if (offlineCollars.length === 0) return 0;

    const updateStatusStmt = db.prepare("UPDATE devices SET status = 'offline' WHERE id = ?");
    const checkAlertStmt = db.prepare(`
      SELECT id FROM alerts WHERE cow_id = ? AND type = 'device_offline' AND acknowledged = 0 AND farm_id = ?
    `);
    const insertAlertStmt = db.prepare(`
      INSERT INTO alerts (cow_id, tag_number, cow_name, type, severity, title, description, action_tip, farm_id)
      VALUES (?, ?, ?, 'device_offline', 'warning', ?, ?, ?, ?)
    `);

    const pendingBroadcasts = [];
    db.transaction(() => {
      for (const collar of offlineCollars) {
        const targetFarmId = collar.farmId || 'farm-default';
        // تحديث حالة الجهاز
        updateStatusStmt.run(collar.id);

        let triggeredAlert = null;

        // إذا كان الطوق مربوطاً ببقرة، إنشاء تنبيه "طوق منقطع"
        if (collar.cowId) {
          const existingAlert = checkAlertStmt.get(collar.cowId, targetFarmId);
          if (!existingAlert) {
            const alertTitle = 'طوق منقطع عن الإرسال';
            const alertDesc = `انقطع اتصال طوق البقرة ${collar.cowName || ''} (${collar.deviceId}) منذ أكثر من 15 دقيقة.`;
            const alertTip = 'يرجى فحص شحن بطارية الطوق أو مدى التغطية اللاسلكية في الحظيرة.';
            const nowIso = new Date().toISOString();
            const alertRes = insertAlertStmt.run(
              collar.cowId,
              collar.cowTag,
              collar.cowName,
              alertTitle,
              alertDesc,
              alertTip,
              targetFarmId
            );

            triggeredAlert = {
              id: alertRes.lastInsertRowid,
              cowId: collar.cowId,
              tagNumber: collar.cowTag,
              cowName: collar.cowName,
              type: 'device_offline',
              severity: 'warning',
              title: alertTitle,
              desc: alertDesc,
              actionTip: alertTip,
              acknowledged: false,
              time: nowIso.slice(0, 16).replace('T', ' '),
              createdAt: nowIso
            };
          }
        }

        pendingBroadcasts.push({
          targetFarmId,
          devicePayload: {
            event: 'DEVICE_OFFLINE',
            data: {
              deviceId: collar.deviceId,
              cowId: collar.cowId,
              lastSeen: collar.lastSeen,
              farmId: targetFarmId
            }
          },
          triggeredAlert
        });
      }
    })();

    // بث الأحداث بعد التزام المعاملة
    if (broadcast) {
      for (const item of pendingBroadcasts) {
        broadcast(item.devicePayload, item.targetFarmId);
        if (item.triggeredAlert) {
          broadcast({ event: 'NEW_ALERT', data: item.triggeredAlert }, item.targetFarmId);
        }
      }
    }
    return offlineCollars.length;
  } catch (err) {
    console.error('Offline device monitor check error:', err.message);
    return 0;
  }
}

/**
 * سياسة الاحتفاظ وتطهير القياسات التاريخية الأقدم من 90 يوماً
 */
export function pruneStaleTelemetryRecords() {
  try {
    const res = db.prepare("DELETE FROM telemetry_records WHERE datetime(recorded_at) < datetime('now', '-90 days')").run();
    if (res.changes > 0) {
      console.log(`🧹 [Retention Policy] تم تنظيف وتطهير ${res.changes} سجل قياسات تاريخية قديمة (> 90 يوم)`);
    }
    return res.changes;
  } catch (err) {
    console.error('Telemetry retention purge error:', err.message);
    return 0;
  }
}

/**
 * تشغيل المهام الدورية لمراقبة الأجهزة والأرشفة
 */
export function startDeviceMonitoring(broadcast) {
  // فحص الأجهزة غير المتصلة كل 60 ثانية
  const monitorTimer = setInterval(() => {
    checkOfflineDevices(broadcast);
  }, 60000);
  monitorTimer.unref();

  // تنظيف السجلات القديمة كل 24 ساعة
  const retentionTimer = setInterval(() => {
    pruneStaleTelemetryRecords();
  }, 24 * 60 * 60 * 1000);
  retentionTimer.unref();
}
