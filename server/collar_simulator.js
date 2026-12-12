/**
 * 📡 محاكي أطواق ESP32 ومحطات LoRa اللحظي المتقدم (Hybrid Wi-Fi & LoRa Collar Simulator)
 * --------------------------------------------------------------------------------------
 * هذا السكريبت يحاكي كلا نمطي الاتصال الحقلي:
 * 1. نمط Wi-Fi المباشر المشفر بتوقيع HMAC-SHA256 (داخل الحظائر).
 * 2. نمط LoRa الثنائي المدمج 12-Byte Binary Frame (في المراعي المفتوحة حتى 10 كم).
 *
 * للتشغيل:
 * node server/collar_simulator.js
 */

import crypto from 'crypto';
import dotenv from 'dotenv';
import db from './database.js';

dotenv.config();

const HTTP_INGEST_URL = process.env.HTTP_INGEST_URL || 'http://localhost:5000/api/telemetry/ingest';
const LORA_INGEST_URL = process.env.LORA_INGEST_URL || 'http://localhost:5000/api/telemetry/lora-ingest';
const MASTER_SECRET_KEY = process.env.FARM_SECRET_KEY || process.env.LORA_GATEWAY_SECRET || process.env.IOT_API_KEY;

const simulatedCollars = [
  { deviceId: 'ESP32-CM-9A4B', cowTag: '1042', baseTemp: 38.6, baseAct: 104, mode: 'wifi', seq: 1, bootId: crypto.randomUUID().slice(0, 8) },
  { deviceId: 'ESP32-CM-8B12', cowTag: '1088', baseTemp: 39.1, baseAct: 245, mode: 'lora', seq: 1, bootId: crypto.randomUUID().slice(0, 8) },
  { deviceId: 'ESP32-CM-7C33', cowTag: '1015', baseTemp: 40.2, baseAct: 45,  mode: 'wifi', seq: 1, bootId: crypto.randomUUID().slice(0, 8) },
  { deviceId: 'ESP32-CM-6F91', cowTag: '1104', baseTemp: 38.5, baseAct: 98,  mode: 'lora', seq: 1, bootId: crypto.randomUUID().slice(0, 8) },
];

console.log('🚀 ====================================================================');
console.log('🚀 [CowMonitor IoT Simulator] بدء محاكاة البث الهجين (Wi-Fi + LoRa 868MHz)...');
console.log('🚀 نمط Wi-Fi: توقيع HMAC-SHA256 كامل بمفتاح مشفر خاص بكل طوق');
console.log('🚀 نمط LoRa:  حزم ثنائية فائقة الضغط (12-Byte Hex) موثقة أمنياً لمسافات 10 كم');
console.log('🚀 ====================================================================\n');

function getDeviceSecret(deviceId) {
  try {
    const row = db.prepare('SELECT secret_key FROM devices WHERE device_id = ?').get(deviceId);
    if (row?.secret_key) return row.secret_key;
  } catch {
    // fallback
  }
  return MASTER_SECRET_KEY;
}

function encodeLoRaBinary(deviceId, temp, act, rum, battery) {
  const buf = Buffer.alloc(12);
  const hexPart = deviceId.replace('ESP32-CM-', '');
  const idNum = parseInt(hexPart, 16) || 0x9A4B;

  buf.writeUInt32LE(idNum, 0);
  buf.writeUInt16LE(Math.round(temp * 100), 4);
  buf.writeUInt16LE(act, 6);
  buf.writeUInt16LE(rum, 8);
  buf.writeUInt8(battery, 10);
  buf.writeUInt8(0, 11); // Flags

  return buf.toString('hex');
}

async function sendCollarPulse(collar) {
  const tempVariance = (Math.random() * 0.2 - 0.1);
  const currentTemp = parseFloat((collar.baseTemp + tempVariance).toFixed(2));
  const currentAct = Math.round(collar.baseAct + (Math.random() * 10 - 5));
  const battery = Math.round(85 + Math.random() * 10);
  const rssi = collar.mode === 'lora' ? Math.round(-85 + Math.random() * 15) : Math.round(-65 + Math.random() * 10);
  const timestamp = new Date().toISOString();

  const secretKey = getDeviceSecret(collar.deviceId) || MASTER_SECRET_KEY;
  if (!secretKey) {
    console.warn(`⚠️ [${collar.deviceId}] لم يُعثر على مفتاح سري في قاعدة البيانات أو متغيرات البيئة؛ تم تخطي الإرسال.`);
    return;
  }

  const currentSeq = collar.seq++;

  // --- 1. LoRa Binary Transmission Simulation ---
  if (collar.mode === 'lora') {
    const hexPayload = encodeLoRaBinary(collar.deviceId, currentTemp, currentAct, 0, battery);
    const loraSignature = crypto.createHmac('sha256', secretKey).update(`${hexPayload}:${timestamp}`).digest('hex');
    try {
      const res = await fetch(LORA_INGEST_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': loraSignature
        },
        body: JSON.stringify({
          payload_hex: hexPayload,
          rssi: rssi,
          timestamp: timestamp,
          seq: currentSeq,
          bootId: collar.bootId
        })
      });
      const result = res.headers.get('content-type')?.includes('application/json') ? await res.json() : { success: res.ok, error: `HTTP ${res.status}` };
      if (result.success) {
        console.log(`📻 [LoRa 868MHz] نبضة راديوية موثقة [${collar.deviceId}] لبقرة #${collar.cowTag} -> حرارة: ${currentTemp}°C | حركة: ${currentAct} | RSSI: ${rssi} dBm (12 Bytes Hex: ${hexPayload})`);
      } else {
        console.warn(`⚠️ [LoRa ${collar.deviceId}] فشل:`, result.error);
      }
    } catch (err) {
      console.error(`❌ [LoRa ${collar.deviceId}] تعذر الاتصال بالسيرفر:`, err.message);
    }
    return;
  }

  // --- 2. Wi-Fi JSON + HMAC-SHA256 Simulation ---
  const canonicalStringToSign = `${collar.deviceId}:${timestamp}:${currentTemp}:${currentAct}:${battery}:${rssi}:${currentSeq}:${collar.bootId}`;
  const signature = crypto.createHmac('sha256', secretKey).update(canonicalStringToSign).digest('hex');
  const payload = {
    deviceId: collar.deviceId,
    temperature: currentTemp,
    activityIndex: currentAct,
    battery: battery,
    rssi: rssi,
    timestamp: timestamp,
    seq: currentSeq,
    bootId: collar.bootId
  };

  try {
    const response = await fetch(HTTP_INGEST_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': signature
      },
      body: JSON.stringify(payload)
    });

    const result = response.headers.get('content-type')?.includes('application/json') ? await response.json() : { success: response.ok, error: `HTTP ${response.status}` };
    if (result.success) {
      console.log(`🌐 [Wi-Fi HMAC] نبضة آمنة موثقة [${collar.deviceId}] لبقرة #${collar.cowTag} -> حرارة: ${currentTemp}°C | حركة: ${currentAct}`);
    } else {
      console.warn(`⚠️ [Wi-Fi ${collar.deviceId}] فشل:`, result.error);
    }
  } catch (err) {
    console.error(`❌ [Wi-Fi ${collar.deviceId}] تعذر الاتصال بالسيرفر:`, err.message);
  }
}

// Send pulse every 3.5 seconds alternating between Wi-Fi and LoRa
setInterval(() => {
  const randomCollar = simulatedCollars[Math.floor(Math.random() * simulatedCollars.length)];
  sendCollarPulse(randomCollar).catch(err => console.error('Simulator error:', err.message));
}, 3500);
