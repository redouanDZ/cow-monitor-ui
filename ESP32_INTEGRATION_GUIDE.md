# 📡 دليل ربط أطواق ESP32 الذكية بمنصة BOVIMOOVE
**دليل المهندسين لتطوير الفيرموير (Firmware) وتكامل العتاد (Hardware Integration)**

هذا الدليل مخصص لفريق الهاردوير لبرمجة شريحة **ESP32** (سواء عبر Arduino IDE أو PlatformIO أو ESP-IDF) وإرسال القياسات الحيوية (درجة الحرارة + مؤشر الحركة) إلى خادم المنصة بأمان.

> [!IMPORTANT]
> يجب تسجيل البقرة/الطوق أولاً عبر واجهة BOVIMOOVE للحصول على `DEVICE_ID` والمفتاح السري الفريد `SECRET_KEY` الخاص بالطوق. أي طوق غير مسجّل أو بدون توقيع HMAC صالح يُرفض برمز `401`.

---

## 1. نموذج حزمة البيانات (JSON Payload Specification)

يرسل كل طوق حزمة JSON عبر طلب `POST` إلى المسار التالي:
* **الرابط:** `https://<SERVER_DOMAIN>/api/telemetry/ingest` (أو `http://<SERVER_IP>:5000/api/telemetry/ingest` للاختبار المحلي فقط)
* **نوع المحتوى:** `application/json`
* **الترويسة الأمنية الإلزامية (`401` عند غيابها):**  
  `X-Signature: <HMAC-SHA256(deviceId:timestamp:temperature:activityIndex:battery:rssi, DEVICE_SECRET_KEY)>`  
  *(ملاحظة مهمة: يجب تنسيق `temperature` دون أصفار زائدة مثل `38.5` لا `"38.50"` ليطابق تحويل JSON في Node.js؛ كما يمكن إلحاق `:seq:boot_id` عند إرسالهما)*

### بنية الحزمة (Payload Structure):

```json
{
  "deviceId": "ESP32-CM-1042",
  "timestamp": "2026-10-27T12:00:00.000Z",
  "temperature": 38.65,
  "activityIndex": 115,
  "battery": 88,
  "rssi": -62
}
```

### شرح الحقول:
| الحقل | النوع | الإلزامية | الوصف | مثال |
| :--- | :--- | :--- | :--- | :--- |
| `deviceId` | `string` | إلزامي | المعرّف الفريد لطوق البقرة المسجّل في النظام | `"ESP32-CM-1042"` |
| `timestamp` | `ISO string` | إلزامي | توقيت UTC بصيغة ISO-8601 (يُرفض الطلب بـ `400` عند غيابه أو انحرافه > 120 ثانية) | `"2026-10-27T12:00:00.000Z"` |
| `temperature` | `float` | إلزامي | درجة حرارة جسم البقرة المئوية (النطاق البيولوجي: `34.0` إلى `44.0`) | `38.65` |
| `activityIndex` | `integer` | موصى به | مؤشر شدة الحركة والتسارع من حساس MPU6050 (`0` إلى `1000`) | `115` |
| `battery` | `integer` | موصى به | النسبة المئوية لشحن بطارية الطوق (`0` - `100%`) | `88` |
| `rssi` | `integer` | موصى به | قوة إشارة Wi-Fi أو LoRa بالديسيبل (`dBm`) | `-65` |

---

## 2. كود برمجة ESP32 (Arduino C++ Firmware Example)

يوضح المثال التالي الحد الأدنى الصحيح المتوافق مع متطلبات الأمان في الخادم (راجع الفيرموير الإنتاجي الكامل في `hardware/firmware/esp32_smart_collar_firmware.ino`):

```cpp
#include <WiFi.h>
#include <HTTPClient.h>
#include <time.h>
#include <ArduinoJson.h> // ArduinoJson v7
#include <mbedtls/md.h>

// بيانات شبكة المزرعة
const char* ssid = "FARM_WIFI_SSID";
const char* password = "FARM_WIFI_PASSWORD";

// رابط خادم BOVIMOOVE وبيانات الطوق المسجّل
const char* serverEndpoint = "http://192.168.1.100:5000/api/telemetry/ingest";
const char* collarDeviceId = "ESP32-CM-1042";
const char* deviceSecretKey = "REPLACE_WITH_64_HEX_DEVICE_SECRET_KEY";

String formatFloatForHmac(float val) {
  char buf[16];
  dtostrf(val, 1, 2, buf);
  String s(buf);
  s.trim();
  while (s.indexOf('.') != -1 && s.endsWith("0")) s.remove(s.length() - 1);
  if (s.endsWith(".")) s.remove(s.length() - 1);
  return s;
}

String computeHmacHex(const String& payload, const char* key) {
  byte hmacResult[32];
  mbedtls_md_context_t ctx;
  mbedtls_md_init(&ctx);
  mbedtls_md_setup(&ctx, mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), 1);
  mbedtls_md_hmac_starts(&ctx, (const unsigned char*)key, strlen(key));
  mbedtls_md_hmac_update(&ctx, (const unsigned char*)payload.c_str(), payload.length());
  mbedtls_md_hmac_finish(&ctx, hmacResult);
  mbedtls_md_free(&ctx);

  char hexSig[65];
  for (int i = 0; i < 32; i++) sprintf(hexSig + (i * 2), "%02x", hmacResult[i]);
  hexSig[64] = 0;
  return String(hexSig);
}

void setup() {
  Serial.begin(115200);
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  Serial.println("\n✅ متصل بالشبكة بنجاح! IP: " + WiFi.localIP().toString());
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    struct tm timeinfo;
    if (!getLocalTime(&timeinfo, 5000)) {
      Serial.println("❌ تعذر مزامنة وقت NTP");
      delay(5000);
      return;
    }

    char tsBuf[32];
    strftime(tsBuf, sizeof(tsBuf), "%Y-%m-%dT%H:%M:%S.000Z", &timeinfo);
    String timestamp(tsBuf);

    float bodyTemp = 38.6;
    int activityIndex = 110;
    int batteryPct = 90;
    int signalRssi = WiFi.RSSI();

    String tempStr = formatFloatForHmac(bodyTemp);
    String canonical = String(collarDeviceId) + ":" + timestamp + ":" + tempStr + ":" +
                       String(activityIndex) + ":" + String(batteryPct) + ":" + String(signalRssi);
    String signature = computeHmacHex(canonical, deviceSecretKey);

    JsonDocument doc;
    doc["deviceId"] = collarDeviceId;
    doc["timestamp"] = timestamp;
    doc["temperature"] = serialized(tempStr);
    doc["activityIndex"] = activityIndex;
    doc["battery"] = batteryPct;
    doc["rssi"] = signalRssi;

    String requestBody;
    serializeJson(doc, requestBody);

    HTTPClient http;
    http.setTimeout(8000);
    http.begin(serverEndpoint);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Signature", signature);

    int httpResponseCode = http.POST(requestBody);
    Serial.printf("📡 HTTP %d -> %s\n", httpResponseCode, http.getString().c_str());
    http.end();
  }

  delay(60000);
}
```

---

## 3. اختبار الاتصال عبر السيرفر المحلي قبل نزول الحظيرة

لتجربة السيرفر والتأكد من استجابته مع التوقيع التشفيري الإلزامي عبر PowerShell (استبدل `$deviceId` و`$secretKey` بالقيم المسجّلة للطوق):

```powershell
$deviceId = "ESP32-CM-1042"
$secretKey = "REPLACE_WITH_64_HEX_DEVICE_SECRET_KEY"
$timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
$temperature = 39.4
$activityIndex = 120
$battery = 91
$rssi = -60

$canonical = "${deviceId}:${timestamp}:${temperature}:${activityIndex}:${battery}:${rssi}"
$hmac = [System.Security.Cryptography.HMACSHA256]::new([System.Text.Encoding]::UTF8.GetBytes($secretKey))
$sig = -join ($hmac.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($canonical)) | ForEach-Object { $_.ToString("x2") })

$body = @{
  deviceId = $deviceId
  timestamp = $timestamp
  temperature = $temperature
  activityIndex = $activityIndex
  battery = $battery
  rssi = $rssi
} | ConvertTo-Json

Invoke-RestMethod -Uri "http://localhost:5000/api/telemetry/ingest" `
  -Method POST `
  -ContentType "application/json" `
  -Headers @{ "X-Signature" = $sig } `
  -Body $body
```

ستلاحظ على الفور:
1. تسجيل القراءة في جدول `telemetry_records`.
2. تحديث درجة حرارة البقرة المرتبطة بالطوق على لوحة التحكم تلقائياً عبر الـ WebSocket.
3. إطلاق إنذار حمى إذا تجاوزت الحرارة عتبة 39.3°C.
