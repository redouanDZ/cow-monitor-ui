/**
 * 🩺 CowMonitor Shared Telemetry Rules Engine (Wi-Fi & LoRa)
 * -----------------------------------------------------------
 * محرك موحد لقواعد الإنذار المبكر (حمى، شبق، هبوط بطارية، تحديث ملف البقرة، وبث الأحداث)
 * يُستدعى بالتساوي لكل من أطواق Wi-Fi وأطواق LoRa دون تكرار للكود.
 */

import db from '../database.js';

export function processCowTelemetry({
  cow,
  deviceId,
  tempVal,
  ambientTempVal = null,
  rumVal,
  actVal,
  batVal,
  rssiVal,
  _recordedAt,
  targetFarmId,
  broadcast,
  deferBroadcast = false,
  networkMode = 'Wi-Fi'
}) {
  if (!cow) {
    return {
      cowAssigned: false,
      triggeredAlert: null,
      pendingBroadcasts: []
    };
  }
  const pendingBroadcasts = [];
  const emitOrQueue = (payload, farmId) => {
    if (deferBroadcast) {
      pendingBroadcasts.push({ payload, farmId });
    } else if (broadcast) {
      broadcast(payload, farmId);
    }
  };

  // 1. Fetch farm settings & versioned rule configurations (Production + Shadow Mode)
  const settings = db.prepare('SELECT * FROM farm_settings WHERE farm_id = ?').get(targetFarmId) || {
    fever_threshold: 39.3,
    rumination_min_threshold: 320
  };

  let activeRules = [];
  try {
    activeRules = db.prepare('SELECT * FROM rule_configurations WHERE farm_id = ? AND is_active = 1').all(targetFarmId);
  } catch {
    // fallback if table is newly migrating
  }

  if (!activeRules || activeRules.length === 0) {
    activeRules = [
      {
        version: 'v2.4-production',
        name: 'قواعد الإنتاج الميداني',
        is_shadow: 0,
        fever_threshold: settings.fever_threshold || 39.3,
        rumination_drop_min: settings.rumination_min_threshold || 320,
        estrus_activity_min: 210,
        estrus_rumination_max: 360,
        battery_warning_threshold: 15
      },
      {
        version: 'v3.0-shadow-experimental',
        name: 'قواعد تجريبية فائقة الحساسية',
        is_shadow: 1,
        fever_threshold: 39.1,
        rumination_drop_min: 340,
        estrus_activity_min: 190,
        estrus_rumination_max: 380,
        battery_warning_threshold: 15
      }
    ];
  }

  let newStatus = cow.status;
  let newStatusLabel = cow.status_label;
  let estrusProb = cow.estrus_probability;
  let healthScore = cow.health_score ?? 95;
  let triggeredAlert = null;
  let hasProductionFever = false;
  let hasProductionEstrus = false;

  // Process all versioned rule sets (Production and Shadow Mode)
  for (const rule of activeRules) {
    const isShadow = Boolean(rule.is_shadow);
    const ruleVer = rule.version || (isShadow ? 'v3.0-shadow-experimental' : 'v2.4-production');
    const feverThresh = rule.fever_threshold ?? settings.fever_threshold ?? 39.3;
    const estrusActMin = rule.estrus_activity_min ?? 210;
    const batThresh = rule.battery_warning_threshold ?? 15;

    // Rule A: Fever / Illness detection
    if (tempVal !== null && tempVal >= feverThresh) {
      if (!isShadow) {
        hasProductionFever = true;
        newStatus = 'treatment';
        newStatusLabel = 'تحت العلاج (اشتباه حمى)';
        healthScore = Math.max(30, 100 - Math.round((tempVal - feverThresh) * 35));
      }

      const existingAlert = db.prepare(`
        SELECT id FROM alerts WHERE cow_id = ? AND type = 'fever' AND rule_version = ? AND acknowledged = 0 AND farm_id = ?
      `).get(cow.id, ruleVer, targetFarmId);

      if (!existingAlert) {
        const featuresSnapshot = JSON.stringify({
          temperature: tempVal,
          threshold: feverThresh,
          activity: actVal,
          networkMode,
          ruleVersion: ruleVer,
          isShadow
        });
        const alertTitle = `${isShadow ? '[Shadow Mode] ' : ''}ارتفاع في درجة الحرارة (${tempVal}°C)`;
        const alertDesc = `سجل طوق ${deviceId} (${networkMode}) تجاوز عتبة الحمى (${feverThresh}°C) بقواعد ${rule.name || ruleVer}.`;
        const alertTip = isShadow ? 'تنبيه صامت للمقارنة والتقييم السريري من قبل الطبيب دون إظهاره للفلاح.' : 'عزل البقرة فوراً وفحصها من قبل الطبيب البيطري لتجنب انتشار العدوى.';
        const nowIso = new Date().toISOString();
        const alertRes = db.prepare(`
          INSERT INTO alerts (cow_id, tag_number, cow_name, type, severity, title, description, action_tip, farm_id, rule_version, features_snapshot, is_shadow)
          VALUES (?, ?, ?, 'fever', 'critical', ?, ?, ?, ?, ?, ?, ?)
        `).run(
          cow.id,
          cow.tag_number,
          cow.name,
          alertTitle,
          alertDesc,
          alertTip,
          targetFarmId,
          ruleVer,
          featuresSnapshot,
          isShadow ? 1 : 0
        );

        const createdAlertObj = {
          id: alertRes.lastInsertRowid,
          cowId: cow.id,
          tagNumber: cow.tag_number,
          cowName: cow.name,
          type: 'fever',
          severity: 'critical',
          title: alertTitle,
          desc: alertDesc,
          actionTip: alertTip,
          acknowledged: false,
          time: nowIso.slice(0, 16).replace('T', ' '),
          createdAt: nowIso,
          ruleVersion: ruleVer,
          isShadow,
          featuresSnapshot: JSON.parse(featuresSnapshot)
        };

        if (!isShadow) {
          triggeredAlert = createdAlertObj;
        } else {
          emitOrQueue({ event: 'NEW_SHADOW_ALERT', data: createdAlertObj }, targetFarmId);
        }
      }
    }

    // Rule B: Estrus (Heat) Detection (based purely on Activity + Temperature, without requiring rumination)
    if (actVal !== null && actVal >= estrusActMin) {
      const calcProb = Math.min(98, Math.round((actVal / 240) * 90));
      if (!isShadow) {
        hasProductionEstrus = true;
        if (!hasProductionFever && cow.status !== 'pregnant' && cow.status !== 'dry' && cow.status !== 'treatment') {
          newStatus = 'estrus';
          newStatusLabel = 'فترة شبق (جاهزة للتلقيح)';
        }
        estrusProb = calcProb;
      }

      const existingAlert = db.prepare(`
        SELECT id FROM alerts WHERE cow_id = ? AND type = 'estrus' AND rule_version = ? AND acknowledged = 0 AND farm_id = ?
      `).get(cow.id, ruleVer, targetFarmId);

      if (!existingAlert) {
        const featuresSnapshot = JSON.stringify({
          activityIndex: actVal,
          activityThreshold: estrusActMin,
          estrusProbability: calcProb,
          temperature: tempVal,
          networkMode,
          ruleVersion: ruleVer,
          isShadow
        });
        const alertTitle = `${isShadow ? '[Shadow Mode] ' : ''}رصد ذروة شبق (احتمالية ${calcProb}%)`;
        const alertDesc = `قفزة واضحة في مؤشر الحركة (${actVal} >= ${estrusActMin}) بقواعد ${rule.name || ruleVer}.`;
        const alertTip = isShadow ? 'تنبيه تجريبي صامت لاختبار حساسية كشف الشياع دون إزعاج الفلاح.' : 'النافذة المثالية للتلقيح الاصطناعي هي خلال الساعات الـ 12 القادمة.';
        const nowIso = new Date().toISOString();
        const alertRes = db.prepare(`
          INSERT INTO alerts (cow_id, tag_number, cow_name, type, severity, title, description, action_tip, farm_id, rule_version, features_snapshot, is_shadow)
          VALUES (?, ?, ?, 'estrus', 'warning', ?, ?, ?, ?, ?, ?, ?)
        `).run(
          cow.id,
          cow.tag_number,
          cow.name,
          alertTitle,
          alertDesc,
          alertTip,
          targetFarmId,
          ruleVer,
          featuresSnapshot,
          isShadow ? 1 : 0
        );

        const createdAlertObj = {
          id: alertRes.lastInsertRowid,
          cowId: cow.id,
          tagNumber: cow.tag_number,
          cowName: cow.name,
          type: 'estrus',
          severity: 'warning',
          title: alertTitle,
          desc: alertDesc,
          actionTip: alertTip,
          acknowledged: false,
          time: nowIso.slice(0, 16).replace('T', ' '),
          createdAt: nowIso,
          ruleVersion: ruleVer,
          isShadow,
          featuresSnapshot: JSON.parse(featuresSnapshot)
        };

        if (!isShadow) {
          if (!triggeredAlert) triggeredAlert = createdAlertObj;
        } else {
          emitOrQueue({ event: 'NEW_SHADOW_ALERT', data: createdAlertObj }, targetFarmId);
        }
      }
    }

    // Rule C: Low Battery Detection (Only for production rule set to avoid duplicate hardware alerts)
    if (!isShadow && batVal !== null && batVal <= batThresh) {
      const existingBatAlert = db.prepare(`
        SELECT id FROM alerts WHERE cow_id = ? AND type = 'battery' AND acknowledged = 0 AND farm_id = ?
      `).get(cow.id, targetFarmId);

      if (!existingBatAlert) {
        const featuresSnapshot = JSON.stringify({
          battery: batVal,
          threshold: batThresh,
          networkMode,
          ruleVersion: ruleVer
        });
        const alertTitle = `انخفاض حرج في بطارية الطوق (${batVal}%)`;
        const alertDesc = `طوق البقرة ${cow.name} (${deviceId}) أوشك على النفاد (${networkMode}).`;
        const alertTip = 'يرجى استبدال أو إعادة شحن بطارية الطوق لضمان استمرار المراقبة.';
        const nowIso = new Date().toISOString();
        const alertRes = db.prepare(`
          INSERT INTO alerts (cow_id, tag_number, cow_name, type, severity, title, description, action_tip, farm_id, rule_version, features_snapshot, is_shadow)
          VALUES (?, ?, ?, 'battery', 'warning', ?, ?, ?, ?, ?, ?, 0)
        `).run(
          cow.id,
          cow.tag_number,
          cow.name,
          alertTitle,
          alertDesc,
          alertTip,
          targetFarmId,
          ruleVer,
          featuresSnapshot
        );

        if (!triggeredAlert) {
          triggeredAlert = {
            id: alertRes.lastInsertRowid,
            cowId: cow.id,
            tagNumber: cow.tag_number,
            cowName: cow.name,
            type: 'battery',
            severity: 'warning',
            title: alertTitle,
            desc: alertDesc,
            actionTip: alertTip,
            acknowledged: false,
            time: nowIso.slice(0, 16).replace('T', ' '),
            createdAt: nowIso,
            ruleVersion: ruleVer,
            isShadow: false,
            featuresSnapshot: JSON.parse(featuresSnapshot)
          };
        }
      }
    }
  }

  // استعادة الحالة الصحية تدريجياً عند زوال الحمى أو الشبق وعدم وجود حالة خاصة (مثل pregnant أو dry)
  // الحالة 'treatment' التي عيّنها الطبيب/المالك يدوياً لا تُصفَّر تلقائياً؛ نتراجع فقط عن حالة "اشتباه حمى" التي ولّدها المحرك نفسه
  const isAutoFeverTreatment = cow.status === 'treatment' && String(cow.status_label || '').includes('اشتباه حمى');
  if (!hasProductionFever && isAutoFeverTreatment) {
    newStatus = hasProductionEstrus ? 'estrus' : 'lactating';
    newStatusLabel = hasProductionEstrus ? 'فترة شبق (جاهزة للتلقيح)' : 'حلوب نشطة';
    healthScore = Math.max(healthScore, 90);
  } else if (!hasProductionEstrus && cow.status === 'estrus') {
    newStatus = 'lactating';
    newStatusLabel = 'حلوب نشطة';
    estrusProb = Math.min(estrusProb || 10, 15);
  } else if (!hasProductionFever && healthScore < 90) {
    healthScore = Math.min(96, healthScore + 10);
  }

  // Track real estrus onset timestamp so stage progression works accurately over time
  const estrusStartedAt = newStatus === 'estrus'
    ? (cow.estrus_started_at || _recordedAt || new Date().toISOString())
    : null;

  // 5. Update Cow record strictly without fake fallbacks
  db.prepare(`
    UPDATE cows SET
      temperature = COALESCE(?, temperature),
      ambient_temperature = COALESCE(?, ambient_temperature),
      rumination = COALESCE(?, rumination),
      activity_index = COALESCE(?, activity_index),
      collar_battery = COALESCE(?, collar_battery),
      signal_rssi = COALESCE(?, signal_rssi),
      status = ?,
      status_label = ?,
      health_score = ?,
      estrus_probability = ?,
      estrus_started_at = ?,
      last_check = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND farm_id = ?
  `).run(
    tempVal, ambientTempVal, rumVal, actVal, batVal, rssiVal,
    newStatus, newStatusLabel, healthScore, estrusProb, estrusStartedAt,
    `الآن (${networkMode})`,
    cow.id, targetFarmId
  );

  // 6. Broadcast (or queue until transaction commits) scoped to target farm
  emitOrQueue({
    event: 'TELEMETRY_UPDATE',
    data: {
      cowId: cow.id,
      tagNumber: cow.tag_number,
      temperature: tempVal !== null ? tempVal : cow.temperature,
      ambientTemperature: ambientTempVal !== null ? ambientTempVal : (cow.ambient_temperature ?? null),
      rumination: rumVal !== null ? rumVal : cow.rumination,
      activityIndex: actVal !== null ? actVal : cow.activity_index,
      battery: batVal !== null ? batVal : cow.collar_battery,
      rssi: rssiVal !== null ? rssiVal : cow.signal_rssi,
      status: newStatus,
      statusLabel: newStatusLabel,
      healthScore,
      estrusProbability: estrusProb,
      estrusStartedAt,
      networkMode,
      lastCheck: `الآن (${networkMode})`
    }
  }, targetFarmId);

  if (triggeredAlert) {
    emitOrQueue({
      event: 'NEW_ALERT',
      data: triggeredAlert
    }, targetFarmId);
  }

  return {
    cowAssigned: true,
    triggeredAlert,
    pendingBroadcasts,
    newStatus,
    newStatusLabel,
    healthScore,
    estrusProb
  };
}
