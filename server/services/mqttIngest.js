import mqtt from 'mqtt';
import { verifyTelemetryPacket } from '../middleware/security.js';
import { ingestTelemetryRecord } from './telemetryIngest.js';

/**
 * معالجة رسالة MQTT واردة من طوق ESP32 والتحقق الأمني منها ثم تخزينها وبثها.
 * مفصولة كدالة مستقلة لتسهيل الاختبار المباشر دون وسيط خارجي.
 */
export function processMqttTelemetryMessage(rawMessage, { broadcast = null, topic = '' } = {}) {
  let payload;
  try {
    const text = Buffer.isBuffer(rawMessage) ? rawMessage.toString('utf8') : String(rawMessage ?? '');
    payload = JSON.parse(text);
  } catch {
    return { ok: false, status: 400, error: 'MQTT_MALFORMED_JSON: Invalid JSON telemetry payload' };
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, status: 400, error: 'MQTT_MALFORMED_PAYLOAD: Expected JSON object' };
  }

  // استخراج deviceId من الموضوع عند غيابه في الحزمة: bovimoove/collars/<deviceId>/telemetry
  if (!payload.deviceId && topic) {
    const parts = String(topic).split('/');
    if (parts.length >= 3 && parts[2] && parts[2] !== '+') {
      payload.deviceId = parts[2];
    }
  }

  const clientSignature = payload.signature || payload.hmac || null;
  const check = verifyTelemetryPacket(payload, {
    clientIp: 'mqtt-broker',
    clientSignature,
    isLoraRoute: false,
    skipIpRateLimit: true
  });

  if (!check.ok) {
    return check;
  }

  const cleanPayload = { ...payload };
  delete cleanPayload.signature;
  delete cleanPayload.hmac;

  const result = ingestTelemetryRecord(cleanPayload, {
    broadcast,
    networkMode: 'Wi-Fi/MQTT',
    defaultFwVersion: 'v2.1-mqtt'
  });

  return { ok: true, status: 200, ...result };
}

/**
 * تشغيل مشترك MQTT عند تهيئة MQTT_BROKER_URL في متغيرات البيئة.
 */
export function startMqttSubscriber(broadcast, options = {}) {
  const brokerUrl = options.brokerUrl || process.env.MQTT_BROKER_URL;
  if (!brokerUrl) {
    return null;
  }

  const topic = options.topic || process.env.MQTT_TOPIC || 'bovimoove/collars/+/telemetry';
  const connectOpts = {
    clientId: options.clientId || `bovimoove-server-${process.pid}`,
    clean: true,
    reconnectPeriod: 5000
  };
  if (process.env.MQTT_USERNAME) connectOpts.username = process.env.MQTT_USERNAME;
  if (process.env.MQTT_PASSWORD) connectOpts.password = process.env.MQTT_PASSWORD;

  const client = mqtt.connect(brokerUrl, connectOpts);

  client.on('connect', () => {
    console.log(`📡 [MQTT] Connected to broker ${brokerUrl}, subscribing to ${topic}`);
    client.subscribe(topic, { qos: 1 }, (err) => {
      if (err) {
        console.error('❌ [MQTT] Subscription error:', err.message);
      }
    });
  });

  client.on('message', (msgTopic, messageBuf) => {
    try {
      const res = processMqttTelemetryMessage(messageBuf, { broadcast, topic: msgTopic });
      if (!res.ok) {
        console.warn(`⚠️ [MQTT] Rejected telemetry on ${msgTopic}: ${res.error}`);
      }
    } catch (err) {
      console.error('❌ [MQTT] Unhandled message processing error:', err.message);
    }
  });

  client.on('error', (err) => {
    console.error('❌ [MQTT] Client error:', err.message);
  });

  return {
    client,
    stop: () => new Promise((resolve) => client.end(false, () => resolve()))
  };
}
