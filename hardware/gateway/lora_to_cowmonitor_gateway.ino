/**
 * 📡 CowMonitor LoRa-to-HTTP Field Gateway Firmware
 * -------------------------------------------------------------------
 * Target Hardware: ESP32 + SX1276/SX1278/SX1262 LoRa Transceiver
 * (Compatible with Heltec WiFi LoRa 32, TTGO T-Beam, ESP32 + RFM95W)
 * 
 * Function:
 * 1. Listens continuously for Long-Range (LoRa 868MHz / 915MHz) packets from grazing cattle.
 * 2. Receives ultra-compact 12-byte binary telemetry frames from collars up to 10-15 km away.
 * 3. Unpacks and computes HMAC-SHA256 signature.
 * 4. Relays telemetry directly to CowMonitor Backend API over Farm Wi-Fi or LTE.
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <time.h>
#include <SPI.h>
#include <LoRa.h>
#include <mbedtls/md.h>

// ==========================================
// 1. PIN CONFIGURATION FOR LORA (SX1276 / RFM95)
// ==========================================
#define LORA_SCK       5
#define LORA_MISO      19
#define LORA_MOSI      27
#define LORA_SS        18
#define LORA_RST       14
#define LORA_DIO0      26
#define LORA_BAND      868E6 // 868MHz (EU/MENA) or 915E6 (US)

#include "secrets.h"

#ifndef SECRET_KEY
#error "SECRET_KEY (matching server LORA_GATEWAY_SECRET) must be defined in secrets.h"
#endif

// Note: WIFI_SSID, WIFI_PASS, SERVER_ENDPOINT, and SECRET_KEY (LORA_GATEWAY_SECRET) are loaded from secrets.h.
// Security note: Enable RF-layer AES/MIC authentication in production deployments to prevent spoofed LoRa frames.

// Structure of the 12-Byte Binary Frame sent over LoRa
#pragma pack(push, 1)
struct CowLoRaPacket {
  uint32_t deviceHash;       // 4 bytes: Collar identifier (lower 16 bits map to ESP32-CM-XXXX)
  uint16_t temperatureCenti; // 2 bytes: Temp in centi-degrees (e.g., 3865 = 38.65°C)
  uint16_t activityIndex;    // 2 bytes: 0 - 1000
  uint16_t ruminationMins;   // 2 bytes: Optional/legacy field (0 when unused; forwarded if > 0)
  uint8_t  batteryPercent;   // 1 byte:  0 - 100%
  uint8_t  flags;            // 1 byte:  Bit 0: Fever, Bit 1: Estrus, Bit 2: LowBat
};
#pragma pack(pop)

// Forward declaration of LoRa dummy receiver functions (can use RadioLib or LoRa library)
void forwardToBackend(const CowLoRaPacket& packet, int packetRssi, float snr);

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n📡 ========================================================");
  Serial.println("📡 CowMonitor Long-Range (LoRa) Gateway Initializing...");
  Serial.println("📡 Frequency: 868 MHz | Spreading Factor: SF7 | Bandwidth: 125kHz");
  Serial.println("📡 ========================================================\n");

  // Connect Gateway to Farm Wi-Fi (bounded wait so LoRa radio still initializes)
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("🌐 Connecting Gateway to Local Farm Network");
  int wifiAttempts = 0;
  while (WiFi.status() != WL_CONNECTED && wifiAttempts < 30) {
    delay(400);
    Serial.print(".");
    wifiAttempts++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n✅ Gateway Connected! IP Address: %s\n", WiFi.localIP().toString().c_str());
  } else {
    Serial.println("\n⚠️ Wi-Fi connection timed out at boot; will retry on incoming packets.");
  }

  // Setup SPI and LoRa Transceiver
  SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_SS);
  LoRa.setPins(LORA_SS, LORA_RST, LORA_DIO0);
  if (!LoRa.begin(LORA_BAND)) {
    Serial.println("❌ LoRa initialization failed! Check wiring.");
  } else {
    LoRa.setSpreadingFactor(7);
    LoRa.setSignalBandwidth(125E3);
    LoRa.enableCrc();
    Serial.println("📻 LoRa Transceiver Ready (SF7, 125kHz, CRC enabled). Listening for cow telemetry packets...");
  }
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
}

void loop() {
  int packetSize = LoRa.parsePacket();
  if (packetSize == (int)sizeof(CowLoRaPacket)) {
    CowLoRaPacket packet;
    LoRa.readBytes((uint8_t*)&packet, sizeof(CowLoRaPacket));
    forwardToBackend(packet, LoRa.packetRssi(), LoRa.packetSnr());
  }
  delay(10);
}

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

String getGatewayUtcTimestamp() {
  struct tm timeinfo;
  if (!getLocalTime(&timeinfo, 2000)) {
    return "";
  }
  char timeBuffer[32];
  strftime(timeBuffer, sizeof(timeBuffer), "%Y-%m-%dT%H:%M:%S.000Z", &timeinfo);
  return String(timeBuffer);
}

String computeGatewayHMAC(const String& deviceId, const String& timestamp, const String& tempStr, int activity, int ruminationMins, int battery, int rssi) {
  String payload = deviceId + ":" + timestamp + ":" + tempStr + ":" + String(activity);
  if (ruminationMins > 0) {
    payload += ":" + String(ruminationMins);
  }
  payload += ":" + String(battery) + ":" + String(rssi);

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

void forwardToBackend(const CowLoRaPacket& packet, int packetRssi, float snr) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("⚠️ Wi-Fi lost, attempting reconnect...");
    WiFi.reconnect();
    return;
  }

  // Reject obviously corrupted RF payloads before signing/relaying
  if (packet.temperatureCenti < 3400 || packet.temperatureCenti > 4400 ||
      packet.activityIndex > 1000 || packet.batteryPercent > 100) {
    Serial.println("⚠️ [LoRa Gateway] Dropped out-of-range RF packet");
    return;
  }

  float temp = packet.temperatureCenti / 100.0f;
  String tempStr = formatFloatForHmac(temp);
  char devIdBuffer[32];
  snprintf(devIdBuffer, sizeof(devIdBuffer), "ESP32-CM-%04X", (unsigned int)(packet.deviceHash & 0xFFFF));

  String timestampStr = getGatewayUtcTimestamp();
  if (timestampStr.length() == 0) {
    Serial.println("❌ [NTP] Failed to obtain UTC timestamp for LoRa relay");
    return;
  }

  String signature = computeGatewayHMAC(
    devIdBuffer,
    timestampStr,
    tempStr,
    packet.activityIndex,
    packet.ruminationMins,
    packet.batteryPercent,
    packetRssi
  );

  // Build JSON for server ingest
  HTTPClient http;
  http.setTimeout(8000);
  http.begin(SERVER_ENDPOINT);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Signature", signature);

  String jsonBody = "{";
  jsonBody += "\"deviceId\":\"" + String(devIdBuffer) + "\",";
  jsonBody += "\"timestamp\":\"" + timestampStr + "\",";
  jsonBody += "\"temperature\":" + tempStr + ",";
  jsonBody += "\"activityIndex\":" + String(packet.activityIndex) + ",";
  if (packet.ruminationMins > 0) {
    jsonBody += "\"ruminationMinutes\":" + String(packet.ruminationMins) + ",";
  }
  jsonBody += "\"battery\":" + String(packet.batteryPercent) + ",";
  jsonBody += "\"rssi\":" + String(packetRssi) + ",";
  jsonBody += "\"flags\":" + String(packet.flags) + ",";
  jsonBody += "\"snr\":" + String(snr, 1) + ",";
  jsonBody += "\"gatewayProtocol\":\"LoRa-SF7-868MHz\"";
  jsonBody += "}";

  int httpCode = http.POST(jsonBody);
  if (httpCode >= 200 && httpCode < 300) {
    Serial.printf("✅ [LoRa Gateway] Relayed collar %s -> 200 OK (RSSI: %d dBm)\n", devIdBuffer, packetRssi);
  } else {
    Serial.printf("❌ [LoRa Gateway] Forwarding failed with code %d\n", httpCode);
  }
  http.end();
}

