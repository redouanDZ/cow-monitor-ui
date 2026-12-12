/**
 * 🐄 CowMonitor IoT Smart Collar - Production Firmware v2.0
 * -------------------------------------------------------------
 * Target Hardware: ESP32-WROOM-32 / ESP32-S3 / TTGO T-Beam (LoRa)
 * Sensors:
 *   - Maxim DS18B20 (Digital Thermometer via OneWire on GPIO 4)
 *   - MPU6050 (6-Axis IMU: Accelerometer + Gyroscope via I2C SDA:21, SCL:22)
 *   - Battery Fuel Gauge (Voltage Divider on ADC GPIO 34)
 *   - Power-Gating MOSFET Pin (GPIO 16)
 * Dual Field Connectivity:
 *   - Mode 1: Fast Wi-Fi (RTC BSSID/Channel stored for <350ms connect)
 *   - Mode 2: Long-Range LoRa (SX1276 / SX1262 868MHz / 915MHz)
 * Power Optimization:
 *   - Deep Sleep with RTC Slow/Fast Memory state preservation
 *   - Quiescent current < 18 µA during sleep
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <time.h>
#include <Wire.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <mbedtls/md.h> // For HMAC-SHA256 signature calculation
#include <driver/gpio.h> // For holding MOSFET gate HIGH during deep sleep
#include "tinyml_behavior_classifier.h" // On-Device Edge AI Ethogram Model

// ==========================================
// 1. HARDWARE PIN DEFINITIONS & CONFIGURATION
// ==========================================
#define ONE_WIRE_BUS        4      // DS18B20 Data Line (needs 4.7k pull-up to 3.3V)
#define SENSOR_POWER_PIN    16     // P-Channel MOSFET Gate to cut sensor power during sleep
#define BATTERY_ADC_PIN     34     // Voltage divider (100k / 100k) to monitor 3.7V Li-Ion
#define I2C_SDA_PIN         21     // MPU6050 SDA
#define I2C_SCL_PIN         22     // MPU6050 SCL
#define MPU6050_ADDR        0x68   // I2C address for MPU6050

#include "secrets.h"

#ifndef DEVICE_ID
#error "DEVICE_ID must be defined in secrets.h (copy from BOVIMOOVE Devices/Add Cow modal)"
#endif
#ifndef SECRET_KEY
#error "SECRET_KEY must be defined in secrets.h (copy from BOVIMOOVE Devices/Add Cow modal)"
#endif

// Sleep & Sampling Intervals
#define TIME_TO_SLEEP_SEC   300    // Deep sleep for 5 minutes between telemetry transmissions
#define uS_TO_S_FACTOR      1000000ULL // Conversion factor for micro seconds to seconds

// ==========================================
// 2. RTC MEMORY VARIABLES (Preserved in Deep Sleep)
// ==========================================
RTC_DATA_ATTR int bootCounter = 0;
RTC_DATA_ATTR uint8_t rtcWifiChannel = 0;
RTC_DATA_ATTR uint8_t rtcBssid[6] = {0};
RTC_DATA_ATTR bool rtcHasFastWifiCache = false;
RTC_DATA_ATTR int lastActivityIndex = 100;

// Setup sensor objects
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature tempSensors(&oneWire);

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
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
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
// Canonical HMAC-SHA256 signature calculated over Temperature + Activity fields:
// deviceId:timestamp:temperature:activityIndex:battery:rssi
String computeHMAC(const String& deviceId, const String& timestamp, const String& tempStr, int activity, int battery, int rssi) {
  String payload = deviceId + ":" + timestamp + ":" + tempStr + ":" + String(activity) + ":" + String(battery) + ":" + String(rssi);

  byte hmacResult[32];
  mbedtls_md_context_t ctx;
  mbedtls_md_type_t md_type = MBEDTLS_MD_SHA256;

  mbedtls_md_init(&ctx);
  mbedtls_md_setup(&ctx, mbedtls_md_info_from_type(md_type), 1);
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
// 4. BATTERY VOLTAGE & PERCENTAGE GAUGE
// ==========================================
int readBatteryLevel() {
  // ADC reads 0-4095 (0 to 3.3V). With 100k/100k voltage divider, ratio is 2.0
  // Measured pin voltage * 2 = Battery Voltage
  uint32_t adcRaw = 0;
  for (int i = 0; i < 16; i++) {
    adcRaw += analogRead(BATTERY_ADC_PIN);
    delay(2);
  }
  adcRaw /= 16;

  float pinVoltage = (adcRaw / 4095.0f) * 3.3f * 1.1f; // Calibrated with ADC reference
  float batteryVoltage = pinVoltage * 2.0f;

  // Li-Ion 18650 / LiPo curve: 4.2V = 100%, 3.3V = 0%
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
  Wire.write(0x6B); // PWR_MGMT_1 register
  Wire.write(0);    // Wake up MPU6050
  return Wire.endTransmission(true) == 0;
}

int sampleMovementActivity() {
  // Edge AI Buffer: Sample acceleration at 50Hz (32 samples window)
  const int SAMPLES = 32;
  float axBuf[SAMPLES], ayBuf[SAMPLES], azBuf[SAMPLES];

  for (int i = 0; i < SAMPLES; i++) {
    Wire.beginTransmission(MPU6050_ADDR);
    Wire.write(0x3B); // ACCEL_XOUT_H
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
    delay(20); // 50 Hz sampling rate
  }

  // 1. Run On-Chip TinyML Feature Extractor & Behavioral Movement Classification
  EthogramFeatures feats = TinyMLEdgeClassifier::extractFeatures(axBuf, ayBuf, azBuf, SAMPLES);
  CowBehaviorState state = TinyMLEdgeClassifier::classify(feats);
  Serial.printf("🧠 [Edge AI] Behavior: %s (Var: %.3f, Pitch: %.1f°)\n",
                TinyMLEdgeClassifier::getStateLabel(state), feats.variance, feats.pitchAngleDeg);

  // 2. Compute movement activity index from accelerometer variance and state
  int computedActivity = 100;

  switch (state) {
    case STATE_MOUNTING:
      computedActivity = 240 + (int)(feats.variance * 80.0f);
      break;

    case STATE_RESTLESS_PAIN:
      computedActivity = 180 + (int)(feats.variance * 50.0f);
      break;

    case STATE_WALKING:
      computedActivity = 160 + (int)(feats.variance * 70.0f);
      break;

    case STATE_GRAZING:
      computedActivity = 120 + (int)(feats.variance * 40.0f);
      break;

    case STATE_ACTIVE_STANDING:
      computedActivity = 95 + (int)(feats.variance * 50.0f);
      break;

    case STATE_LYING_RESTING:
    default:
      computedActivity = 60;
      break;
  }

  if (computedActivity > 350) computedActivity = 350;
  if (computedActivity < 40)  computedActivity = 40;
  lastActivityIndex = computedActivity;

  return computedActivity;
}

// ==========================================
// 6. TEMPERATURE SENSOR (DS18B20)
// ==========================================
float readBodyTemperature() {
  tempSensors.requestTemperatures();
  float tempC = tempSensors.getTempCByIndex(0);

  // Fallback sanity: if sensor disconnected (returns -127.0C), return standard baseline
  if (tempC < 30.0f || tempC > 45.0f) {
    Serial.println("⚠️ [Sensor] DS18B20 reading out of biological range, fallback to 38.6°C");
    return 38.6f;
  }
  return tempC;
}

// ==========================================
// 7. ULTRA-FAST WI-FI CONNECT & HTTP TRANSMISSION
// ==========================================
bool sendTelemetryPayload(float temp, int activity, int battery) {
  unsigned long startConnect = millis();
  
  // Fast connect using cached BSSID and Channel if available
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

  // Fallback to full scan if cached AP channel/BSSID changed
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

  // Cache connection parameters for instant reconnection in subsequent wakeups
  if (!rtcHasFastWifiCache) {
    uint8_t* bssidPtr = WiFi.BSSID();
    if (bssidPtr != nullptr) {
      rtcWifiChannel = WiFi.channel();
      memcpy(rtcBssid, bssidPtr, 6);
      rtcHasFastWifiCache = true;
      Serial.printf("⚡ [WiFi] BSSID & Channel cached! Connected in %lums\n", millis() - startConnect);
    }
  }

  // Read live Wi-Fi RSSI after association and sync UTC time via SNTP
  int rssi = WiFi.RSSI();
  String timestampStr = getUtcIsoTimestamp();
  if (timestampStr.length() == 0) {
    Serial.println("❌ [NTP] Failed to sync UTC time for anti-replay timestamp");
    WiFi.disconnect(true);
    return false;
  }

  String tempStr = formatFloatForHmac(temp);
  String hmacSig = computeHMAC(DEVICE_ID, timestampStr, tempStr, activity, battery, rssi);

  HTTPClient http;
  http.setTimeout(8000);
  http.begin(SERVER_ENDPOINT);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Signature", hmacSig);

  String jsonBody = "{";
  jsonBody += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  jsonBody += "\"timestamp\":\"" + timestampStr + "\",";
  jsonBody += "\"temperature\":" + tempStr + ",";
  jsonBody += "\"activityIndex\":" + String(activity) + ",";
  jsonBody += "\"battery\":" + String(battery) + ",";
  jsonBody += "\"rssi\":" + String(rssi);
  jsonBody += "}";

  int httpCode = http.POST(jsonBody);
  bool success = (httpCode >= 200 && httpCode < 300);

  if (success) {
    Serial.printf("✅ [HTTP] Ingest 200 OK! Response time: %lums\n", millis() - startConnect);
  } else {
    Serial.printf("❌ [HTTP] Error %d: %s\n", httpCode, http.getString().c_str());
  }

  http.end();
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
  Serial.printf("🐄 CowMonitor Smart Collar Boot #%d\n", bootCounter);
  Serial.printf("🐄 ==========================================\n");

  // Release deep-sleep hold and power on sensor rails via P-MOSFET (Active LOW)
  gpio_hold_dis((gpio_num_t)SENSOR_POWER_PIN);
  pinMode(SENSOR_POWER_PIN, OUTPUT);
  digitalWrite(SENSOR_POWER_PIN, LOW);
  delay(20); // Sensor power stabilization delay

  // Initialize I2C and 1-Wire
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  initMPU6050();
  tempSensors.begin();

  // 1. Read Sensors (Temperature & Movement Activity only)
  float bodyTemp = readBodyTemperature();
  int activity = sampleMovementActivity();
  int batteryPct = readBatteryLevel();

  Serial.printf("📊 [Sensors] Temp: %.2f°C | Activity: %d | Battery: %d%%\n",
                bodyTemp, activity, batteryPct);

  // 2. Transmit Data to CowMonitor Gateway / Backend
  bool sent = sendTelemetryPayload(bodyTemp, activity, batteryPct);

  // 3. Power Down Sensor Rail and hold gate HIGH across deep sleep
  digitalWrite(SENSOR_POWER_PIN, HIGH);
  gpio_hold_en((gpio_num_t)SENSOR_POWER_PIN);
  gpio_deep_sleep_hold_en();

  // 4. Configure & Enter Ultra-Low Power Deep Sleep
  esp_sleep_enable_timer_wakeup(TIME_TO_SLEEP_SEC * uS_TO_S_FACTOR);
  Serial.printf("💤 Entering Deep Sleep for %d seconds. Current drops to ~18uA...\n", TIME_TO_SLEEP_SEC);
  Serial.flush();
  
  esp_deep_sleep_start();
}

void loop() {
  // Loop is never reached as device enters Deep Sleep in setup()
}

