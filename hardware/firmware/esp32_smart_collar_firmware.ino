/**
 * 🐄 CowMonitor / BOVIMOOVE IoT Smart Collar - Production Firmware v2.1
 * -------------------------------------------------------------------
 * Target Hardware (Selectable via #define in secrets.h):
 *   - BOARD_ESP32_C3_SUPER_MINI (ESP32-C3 Super Mini)
 *   - BOARD_ESP32_DEVKIT        (ESP32-WROOM-32 DevKit)
 * Sensors:
 *   - MLX90614  (IR Non-Contact Body Temperature Sensor via I2C 0x5A)
 *   - DS18B20   (Waterproof Digital Ambient/Skin Probe via OneWire)
 *   - MPU6050   (6-Axis IMU: Accelerometer + Gyroscope via I2C 0x68)
 *   - Battery Fuel Gauge (ADC Voltage Divider OR MAX17043 I2C 0x36)
 *   - Power-Gating P-MOSFET Pin
 * Transport (Selectable via #define in secrets.h):
 *   - TRANSPORT_MQTT (Wi-Fi + PubSubClient MQTT with HMAC-SHA256)
 *   - TRANSPORT_HTTP (Wi-Fi + HTTP POST /api/telemetry/ingest)
 * Power Optimization:
 *   - Deep Sleep with RTC Fast Memory BSSID/Channel cache (<350ms Wi-Fi)
 */

#include <Arduino.h>
#include <WiFi.h>
#include <time.h>
#include <Wire.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <mbedtls/md.h>
#include <driver/gpio.h>
#include "tinyml_behavior_classifier.h"
#include "secrets.h"

// Default feature flags if omitted in legacy secrets.h
#if !defined(BOARD_ESP32_C3_SUPER_MINI) && !defined(BOARD_ESP32_DEVKIT)
  #define BOARD_ESP32_DEVKIT
#endif

#if !defined(TRANSPORT_MQTT) && !defined(TRANSPORT_HTTP)
  #define TRANSPORT_HTTP
#endif

#if !defined(FUEL_GAUGE_ADC) && !defined(FUEL_GAUGE_MAX17043)
  #define FUEL_GAUGE_ADC
#endif

#ifndef ENABLE_MLX90614
  #define ENABLE_MLX90614 1
#endif

// خوادم NTP: غيّرهما في secrets.h إلى عنوان الـ NAS/الراوتر المحلي إذا كانت شبكة التجارب بلا إنترنت
// (بدون وقت صحيح يرفض الخادم الحزم: فرق الوقت المسموح 120 ثانية)
#ifndef NTP_SERVER_PRIMARY
  #define NTP_SERVER_PRIMARY   "pool.ntp.org"
#endif
#ifndef NTP_SERVER_SECONDARY
  #define NTP_SERVER_SECONDARY "time.nist.gov"
#endif

// زمن استقرار الحساسات بعد وصل التغذية عبر MOSFET (MLX90614 يحتاج ~250ms لبيانات صالحة)
#ifndef SENSOR_SETTLE_MS
  #define SENSOR_SETTLE_MS 300
#endif

// 1 = يُسمح باستخدام DS18B20 كحرارة جسم احتياطية. فعّله فقط إذا كان المسبار ملامساً للجلد ومعزولاً حرارياً.
// الافتراضي 0: DS18B20 يُعامَل كحرارة محيط فقط (وإلا قد تُقرأ حرارة الجو الصيفية 35-44°م كحرارة جسم).
#ifndef DS18B20_FALLBACK_AS_BODY
  #define DS18B20_FALLBACK_AS_BODY 0
#endif

// حدود حرارة الجسم المقبولة للأبقار (تطابق فحص الخادم 34-44°م)
#define BODY_TEMP_MIN_C 34.0f
#define BODY_TEMP_MAX_C 44.0f

#if ENABLE_MLX90614
  #include <Adafruit_MLX90614.h>
#endif

#ifdef TRANSPORT_MQTT
  #include <PubSubClient.h>
  #ifndef MQTT_BROKER_HOST
    #define MQTT_BROKER_HOST "192.168.1.100"
  #endif
  #ifndef MQTT_BROKER_PORT
    #define MQTT_BROKER_PORT 1883
  #endif
#else
  #include <HTTPClient.h>
#endif

// ==========================================
// 1. HARDWARE PIN DEFINITIONS (BOARD-SPECIFIC)
// ==========================================
#ifdef BOARD_ESP32_C3_SUPER_MINI
  // ESP32-C3 Super Mini Pinout
  #define BOARD_NAME        "ESP32-C3-SuperMini"
  #define ONE_WIRE_BUS      4   // DS18B20 Data (4.7k pull-up to 3.3V)
  #define SENSOR_POWER_PIN  3   // P-Channel MOSFET Gate (Active LOW)
  #define BATTERY_ADC_PIN   2   // ADC1_CH2 Voltage divider (100k/100k)
  #define I2C_SDA_PIN       8   // I2C SDA (MPU6050 + MLX90614 + optional MAX17043)
  #define I2C_SCL_PIN       9   // I2C SCL
#else
  // ESP32-WROOM-32 DevKit Pinout
  #define BOARD_NAME        "ESP32-DevKit"
  #define ONE_WIRE_BUS      4   // DS18B20 Data (4.7k pull-up to 3.3V)
  #define SENSOR_POWER_PIN  16  // P-Channel MOSFET Gate (Active LOW)
  #define BATTERY_ADC_PIN   34  // ADC1_CH6 Voltage divider (100k/100k)
  #define I2C_SDA_PIN       21  // I2C SDA (MPU6050 + MLX90614 + optional MAX17043)
  #define I2C_SCL_PIN       22  // I2C SCL
#endif

#define MPU6050_ADDR        0x68
#define MAX17043_ADDR       0x36
#define FW_VERSION          "v2.1-wifi-mqtt"

#ifndef DEVICE_ID
#error "DEVICE_ID must be defined in secrets.h"
#endif
#ifndef SECRET_KEY
#error "SECRET_KEY must be defined in secrets.h"
#endif

// Sleep & Sampling Intervals
#define TIME_TO_SLEEP_SEC   300
#define uS_TO_S_FACTOR      1000000ULL

// ==========================================
// 2. RTC MEMORY VARIABLES (Preserved in Deep Sleep)
// ==========================================
RTC_DATA_ATTR int bootCounter = 0;
RTC_DATA_ATTR uint8_t rtcWifiChannel = 0;
RTC_DATA_ATTR uint8_t rtcBssid[6] = {0};
RTC_DATA_ATTR bool rtcHasFastWifiCache = false;
RTC_DATA_ATTR int lastActivityIndex = 100;

OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature ds18b20Sensors(&oneWire);

#if ENABLE_MLX90614
Adafruit_MLX90614 mlx = Adafruit_MLX90614();
bool mlxReady = false;
#endif

// Format float identically to JavaScript Number.prototype.toString() (strips trailing zeros)
String formatFloatForHmac(float val) {
  char buf[16];
  dtostrf(val, 1, 2, buf);
  String s(buf);
  s.trim();
  while (s.indexOf('.') != -1 && s.endsWith("0")) {
    s.remove(s.length() - 1);
  }
  if (s.endsWith(".")) {
    s.remove(s.length() - 1);
  }
  return s;
}

String getUtcIsoTimestamp() {
  configTime(0, 0, NTP_SERVER_PRIMARY, NTP_SERVER_SECONDARY);
  struct tm timeinfo;
  if (!getLocalTime(&timeinfo, 5000)) {
    return "";
  }
  char timeBuffer[32];
  strftime(timeBuffer, sizeof(timeBuffer), "%Y-%m-%dT%H:%M:%S.000Z", &timeinfo);
  return String(timeBuffer);
}

// ==========================================
// 3. CRYPTOGRAPHIC HMAC-SHA256 SIGNATURE
// ==========================================
String computeHMAC(const String& deviceId, const String& timestamp, const String& tempStr, int activity, int battery, int rssi) {
  String payload = deviceId + ":" + timestamp + ":" + tempStr + ":" + String(activity) + ":" + String(battery) + ":" + String(rssi);

  byte hmacResult[32];
  mbedtls_md_context_t ctx;
  mbedtls_md_init(&ctx);
  mbedtls_md_setup(&ctx, mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), 1);
  mbedtls_md_hmac_starts(&ctx, (const unsigned char*)SECRET_KEY, strlen(SECRET_KEY));
  mbedtls_md_hmac_update(&ctx, (const unsigned char*)payload.c_str(), payload.length());
  mbedtls_md_hmac_finish(&ctx, hmacResult);
  mbedtls_md_free(&ctx);

  char hexSignature[65];
  for (int i = 0; i < 32; i++) {
    sprintf(hexSignature + (i * 2), "%02x", hmacResult[i]);
  }
  hexSignature[64] = 0;
  return String(hexSignature);
}

// ==========================================
// 4. BATTERY FUEL GAUGE (ADC OR MAX17043 I2C)
// ==========================================
int readBatteryLevel() {
#ifdef FUEL_GAUGE_MAX17043
  Wire.beginTransmission(MAX17043_ADDR);
  Wire.write(0x04); // SOC register
  if (Wire.endTransmission(false) == 0 && Wire.requestFrom(MAX17043_ADDR, 2) == 2) {
    uint8_t msb = Wire.read();
    Wire.read();
    int pct = (int)msb;
    if (pct > 100) pct = 100;
    if (pct < 0) pct = 0;
    return pct;
  }
  Serial.println("⚠️ [FuelGauge] MAX17043 not detected, falling back to ADC");
#endif

  uint32_t adcRaw = 0;
  for (int i = 0; i < 16; i++) {
    adcRaw += analogRead(BATTERY_ADC_PIN);
    delay(2);
  }
  adcRaw /= 16;

  float pinVoltage = (adcRaw / 4095.0f) * 3.3f * 1.1f;
  float batteryVoltage = pinVoltage * 2.0f; // 100k/100k divider

  float pct = ((batteryVoltage - 3.3f) / (4.2f - 3.3f)) * 100.0f;
  if (pct > 100.0f) pct = 100.0f;
  if (pct < 0.0f) pct = 0.0f;
  return (int)pct;
}

// ==========================================
// 5. MPU6050 ACCELEROMETER & MOVEMENT ENGINE
// ==========================================
bool initMPU6050() {
  Wire.beginTransmission(MPU6050_ADDR);
  Wire.write(0x6B);
  Wire.write(0);
  return Wire.endTransmission(true) == 0;
}

int sampleMovementActivity() {
  const int SAMPLES = 32;
  float axBuf[SAMPLES], ayBuf[SAMPLES], azBuf[SAMPLES];

  for (int i = 0; i < SAMPLES; i++) {
    Wire.beginTransmission(MPU6050_ADDR);
    Wire.write(0x3B);
    Wire.endTransmission(false);
    Wire.requestFrom(MPU6050_ADDR, 6, true);

    if (Wire.available() >= 6) {
      int16_t ax = Wire.read() << 8 | Wire.read();
      int16_t ay = Wire.read() << 8 | Wire.read();
      int16_t az = Wire.read() << 8 | Wire.read();

      axBuf[i] = ax / 16384.0f;
      ayBuf[i] = ay / 16384.0f;
      azBuf[i] = az / 16384.0f;
    } else {
      axBuf[i] = 0.0f; ayBuf[i] = 0.0f; azBuf[i] = 1.0f;
    }
    delay(20);
  }

  EthogramFeatures feats = TinyMLEdgeClassifier::extractFeatures(axBuf, ayBuf, azBuf, SAMPLES);
  CowBehaviorState state = TinyMLEdgeClassifier::classify(feats);
  Serial.printf("🧠 [Edge AI] Behavior: %s (Var: %.3f, Pitch: %.1f°)\n",
                TinyMLEdgeClassifier::getStateLabel(state), feats.variance, feats.pitchAngleDeg);

  int computedActivity = 100;
  switch (state) {
    case STATE_MOUNTING:       computedActivity = 240 + (int)(feats.variance * 80.0f); break;
    case STATE_RESTLESS_PAIN:  computedActivity = 180 + (int)(feats.variance * 50.0f); break;
    case STATE_WALKING:        computedActivity = 160 + (int)(feats.variance * 70.0f); break;
    case STATE_GRAZING:        computedActivity = 120 + (int)(feats.variance * 40.0f); break;
    case STATE_ACTIVE_STANDING:computedActivity = 95  + (int)(feats.variance * 50.0f); break;
    case STATE_LYING_RESTING:
    default:                   computedActivity = 60; break;
  }

  if (computedActivity > 350) computedActivity = 350;
  if (computedActivity < 40)  computedActivity = 40;
  lastActivityIndex = computedActivity;
  return computedActivity;
}

// ==========================================
// 6. DUAL TEMPERATURE SENSORS (MLX90614 + DS18B20)
// ==========================================
// يُعيد true فقط عند الحصول على قراءة حرارة جسم حقيقية صالحة.
// ⚠️ لا تُختلق قيمة بديلة أبداً (كانت النسخة السابقة تُرسل 38.6°م ثابتة عند فشل الحساسات
//    فتُخفي الحمى الحقيقية وتُظهر البقرة سليمة).
bool readDualTemperatures(float& bodyTempOut, float& ambientTempOut, bool& hasAmbientOut) {
  // 1. Read DS18B20 (Ambient / Skin probe)
  ds18b20Sensors.requestTemperatures();
  float dsTemp = ds18b20Sensors.getTempCByIndex(0);
  hasAmbientOut = (dsTemp >= -20.0f && dsTemp <= 60.0f);
  ambientTempOut = hasAmbientOut ? dsTemp : 0.0f;

  // 2. Read MLX90614 (IR Non-Contact Body Temp)
  float irBodyTemp = NAN;
#if ENABLE_MLX90614
  if (mlxReady) {
    irBodyTemp = mlx.readObjectTempC();
  }
#endif

  if (!isnan(irBodyTemp) && irBodyTemp >= BODY_TEMP_MIN_C && irBodyTemp <= BODY_TEMP_MAX_C) {
    bodyTempOut = irBodyTemp;
    return true;
  }
#if DS18B20_FALLBACK_AS_BODY
  if (hasAmbientOut && dsTemp >= BODY_TEMP_MIN_C && dsTemp <= BODY_TEMP_MAX_C) {
    Serial.println("⚠️ [Sensor] MLX90614 invalid, using skin-contact DS18B20 as body temp");
    bodyTempOut = dsTemp;
    return true;
  }
#endif
  Serial.printf("❌ [Sensor] No valid body temperature (MLX=%.2f). Skipping transmission this cycle.\n", irBodyTemp);
  return false;
}

// ==========================================
// 7. FAST WI-FI + MQTT / HTTP TRANSMISSION
// ==========================================
bool connectFastWifi(unsigned long startConnect) {
  if (rtcHasFastWifiCache) {
    WiFi.begin(WIFI_SSID, WIFI_PASS, rtcWifiChannel, rtcBssid, true);
  } else {
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 25) {
    delay(100);
    attempts++;
  }

  if (WiFi.status() != WL_CONNECTED && rtcHasFastWifiCache) {
    Serial.println("⚠️ [WiFi] Fast cache missed, retrying full Wi-Fi scan...");
    rtcHasFastWifiCache = false;
    WiFi.disconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 35) {
      delay(100);
      attempts++;
    }
  }

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("❌ [WiFi] Connection timed out!");
    rtcHasFastWifiCache = false;
    return false;
  }

  if (!rtcHasFastWifiCache) {
    uint8_t* bssidPtr = WiFi.BSSID();
    if (bssidPtr != nullptr) {
      rtcWifiChannel = WiFi.channel();
      memcpy(rtcBssid, bssidPtr, 6);
      rtcHasFastWifiCache = true;
      Serial.printf("⚡ [WiFi] BSSID & Channel cached! Connected in %lums\n", millis() - startConnect);
    }
  }
  return true;
}

bool sendTelemetryPayload(float bodyTemp, float ambientTemp, bool hasAmbient, int activity, int battery) {
  unsigned long startConnect = millis();
  if (!connectFastWifi(startConnect)) {
    return false;
  }

  int rssi = WiFi.RSSI();
  String timestampStr = getUtcIsoTimestamp();
  if (timestampStr.length() == 0) {
    Serial.println("❌ [NTP] Failed to sync UTC time for anti-replay timestamp");
    WiFi.disconnect(true);
    return false;
  }

  String tempStr = formatFloatForHmac(bodyTemp);
  String hmacSig = computeHMAC(DEVICE_ID, timestampStr, tempStr, activity, battery, rssi);

  String jsonBody = "{";
  jsonBody += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  jsonBody += "\"timestamp\":\"" + timestampStr + "\",";
  jsonBody += "\"temperature\":" + tempStr + ",";
  if (hasAmbient) {
    jsonBody += "\"ambientTemperature\":" + formatFloatForHmac(ambientTemp) + ",";
  }
  jsonBody += "\"activityIndex\":" + String(activity) + ",";
  jsonBody += "\"battery\":" + String(battery) + ",";
  jsonBody += "\"rssi\":" + String(rssi) + ",";
  jsonBody += "\"firmwareVersion\":\"" + String(FW_VERSION) + "-" + String(BOARD_NAME) + "\"";
#ifdef TRANSPORT_MQTT
  jsonBody += ",\"signature\":\"" + hmacSig + "\"";
#endif
  jsonBody += "}";

  bool success = false;

#ifdef TRANSPORT_MQTT
  WiFiClient wifiClient;
  PubSubClient mqttClient(wifiClient);
  mqttClient.setServer(MQTT_BROKER_HOST, MQTT_BROKER_PORT);
  mqttClient.setBufferSize(512);

  String clientId = String(DEVICE_ID) + "-" + String(bootCounter);
  bool connected = false;
  #if defined(MQTT_USER) && defined(MQTT_PASS)
    if (strlen(MQTT_USER) > 0) {
      connected = mqttClient.connect(clientId.c_str(), MQTT_USER, MQTT_PASS);
    } else {
      connected = mqttClient.connect(clientId.c_str());
    }
  #else
    connected = mqttClient.connect(clientId.c_str());
  #endif

  if (connected) {
    String topic = "bovimoove/collars/" + String(DEVICE_ID) + "/telemetry";
    success = mqttClient.publish(topic.c_str(), jsonBody.c_str());
    mqttClient.loop();
    delay(50);
    mqttClient.disconnect();
    if (success) {
      Serial.printf("✅ [MQTT] Published to %s in %lums\n", topic.c_str(), millis() - startConnect);
    } else {
      Serial.println("❌ [MQTT] Publish failed!");
    }
  } else {
    Serial.printf("❌ [MQTT] Broker connect failed, rc=%d\n", mqttClient.state());
  }
#else
  HTTPClient http;
  http.setTimeout(8000);
  http.begin(SERVER_ENDPOINT);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Signature", hmacSig);

  int httpCode = http.POST(jsonBody);
  success = (httpCode >= 200 && httpCode < 300);
  if (success) {
    Serial.printf("✅ [HTTP] Ingest 200 OK! Response time: %lums\n", millis() - startConnect);
  } else {
    Serial.printf("❌ [HTTP] Error %d: %s\n", httpCode, http.getString().c_str());
  }
  http.end();
#endif

  WiFi.disconnect(true);
  return success;
}

// ==========================================
// 8. MAIN EXECUTION FLOW (WAKE -> READ -> SEND -> DEEP SLEEP)
// ==========================================
void setup() {
  Serial.begin(115200);
  bootCounter++;
  Serial.printf("\n🐄 ==========================================\n");
  Serial.printf("🐄 CowMonitor Collar (%s) Boot #%d\n", BOARD_NAME, bootCounter);
  Serial.printf("🐄 ==========================================\n");

  gpio_hold_dis((gpio_num_t)SENSOR_POWER_PIN);
  pinMode(SENSOR_POWER_PIN, OUTPUT);
  digitalWrite(SENSOR_POWER_PIN, LOW);
  delay(SENSOR_SETTLE_MS); // استقرار MLX90614 (~250ms) + DS18B20

  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  initMPU6050();
  ds18b20Sensors.begin();

#if ENABLE_MLX90614
  mlxReady = mlx.begin();
  if (!mlxReady) {
    Serial.println("⚠️ [MLX90614] Sensor not detected on I2C (0x5A)");
  }
#endif

  float bodyTemp = NAN;
  float ambientTemp = 0.0f;
  bool hasAmbient = false;
  bool bodyTempValid = readDualTemperatures(bodyTemp, ambientTemp, hasAmbient);
  int activity = sampleMovementActivity();
  int batteryPct = readBatteryLevel();

  Serial.printf("📊 [Sensors] Body(MLX): %.2f°C | Ambient(DS18B20): %.2f°C | Activity: %d | Battery: %d%%\n",
                bodyTemp, hasAmbient ? ambientTemp : -99.0f, activity, batteryPct);

  if (bodyTempValid) {
    sendTelemetryPayload(bodyTemp, ambientTemp, hasAmbient, activity, batteryPct);
  } else {
    Serial.println("⏭️ [Collar] Sensor fault: no packet sent (server will flag device offline if it persists).");
  }

  digitalWrite(SENSOR_POWER_PIN, HIGH);
  gpio_hold_en((gpio_num_t)SENSOR_POWER_PIN);
  gpio_deep_sleep_hold_en();

  esp_sleep_enable_timer_wakeup(TIME_TO_SLEEP_SEC * uS_TO_S_FACTOR);
  Serial.printf("💤 Entering Deep Sleep for %d seconds...\n", TIME_TO_SLEEP_SEC);
  Serial.flush();
  esp_deep_sleep_start();
}

void loop() {
  // Never reached due to deep sleep
}
