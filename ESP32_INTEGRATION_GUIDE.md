# 📡 دليل ربط أطواق ESP32 الذكية بمنصة CowMonitor
**دليل المهندسين لتطوير الفيرموير (Firmware) وتكامل العتاد (Hardware Integration)**

هذا الدليل مخصص لفريق الهاردوير في المؤسسة الناشئة لبرمجة شريحة **ESP32** (سواء عبر Arduino IDE، PlatformIO، أو ESP-IDF) وإرسال القياسات الحيوية إلى خادم المنصة.

---

## 1. نموذج حزمة البيانات (JSON Payload Specification)

يرسل كل طوق حزمة JSON عبر طلب `POST` إلى المسار التالي:
* **الرابط:** `http://<SERVER_IP>:5000/api/telemetry/ingest`
* **نوع المحتوى:** `application/json`
* **الترويسة الأمنية (موصى بها للغاية):** `X-Signature: <HMAC-SHA256(deviceId:timestamp:temperature, SECRET_KEY)>`
  *(يحمي الطوق من التزوير وانتحال الهوية)*

### بنية الحزمة (Payload Structure):

```json
{
  "deviceId": "ESP32-CM-9A4B",
  "temperature": 38.65,
  "activityIndex": 115,
  "ruminationMinutes": 485,
  "battery": 88,
  "rssi": -62,
  "timestamp": "2026-10-27T12:00:00.000Z"
}
```

### شرح الحقول:
| الحقل | النوع | الوصف | مثال |
| :--- | :--- | :--- | :--- |
| `deviceId` | `string` | المعرّف الفريد لطوق البقرة (مثل عنوان MAC أو كود المصنع) | `"ESP32-CM-9A4B"` |
| `temperature` | `float` | درجة حرارة جسم البقرة المئوية (من حساس DS18B20 أو MLX90614) | `38.6` |
| `activityIndex` | `integer` | مؤشر شدة الحركة والتسارع من حساس MPU6050 (100 = طبيعي، >200 = نشاط شبق فائق، <50 = خمول ومرض) | `115` |
| `ruminationMinutes` | `integer` | دقائق الاجترار المقدرة خلال 24 ساعة (طبيعي: 400-550 دقيقة) | `485` |
| `battery` | `integer` | النسبة المئوية لشحن بطارية الطوق (0 - 100%) | `88` |
| `rssi` | `integer` | قوة إشارة Wi-Fi أو LoRa بالديسيبل (dBm) | `-65` |
| `timestamp` | `ISO string` | *(اختياري)* توقيت أخذ القياس؛ في حال عدم إرساله، سيعتمد السيرفر التوقيت الحالي. | `"2026-10-27T12:00:00Z"` |

---

## 2. كود برمجة ESP32 (Arduino C++ Firmware Example)

فيما يلي كود جاهز ومختبر للـ ESP32 للاتصال بالشبكة وإرسال الحزمة كل 60 ثانية:

```cpp
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h> // تثبيت مكتبة ArduinoJson v6 أو v7

// بيانات شبكة المزرعة
const char* ssid = "FARM_WIFI_SSID";
const char* password = "FARM_WIFI_PASSWORD";

// رابط خادم CowMonitor
const char* serverEndpoint = "http://192.168.1.100:5000/api/telemetry/ingest";

// معرّف الطوق الفريد
const char* collarDeviceId = "ESP32-CM-9A4B";

void setup() {
  Serial.begin(115200);
  delay(1000);

  Serial.println("🐄 [CowMonitor] بدء تشغيل طوق الماشية الذكي...");

  // الاتصال بشبكة الواي فاي
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }

  Serial.println("\n✅ متصل بالشبكة بنجاح! IP: " + WiFi.localIP().toString());
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(serverEndpoint);
    http.addHeader("Content-Type", "application/json");

    // 1. قراءة الحساسات الحقيقية (هنا قيم تجريبية)
    float bodyTemp = 38.6;       // قراءة حساس الحرارة (DS18B20)
    int activityIndex = 110;     // حساب الحركة من حساس التسارع (MPU6050)
    int ruminationMinutes = 480; // حساب دقائق المضغ
    int batteryPct = 90;         // قياس جهد البطارية عبر ADC Pin
    int signalRssi = WiFi.RSSI();

    // 2. تجهيز حزمة الـ JSON
    StaticJsonDocument<256> doc;
    doc["deviceId"] = collarDeviceId;
    doc["temperature"] = bodyTemp;
    doc["activityIndex"] = activityIndex;
    doc["ruminationMinutes"] = ruminationMinutes;
    doc["battery"] = batteryPct;
    doc["rssi"] = signalRssi;

    String requestBody;
    serializeJson(doc, requestBody);

    // 3. إرسال الطلب عبر POST
    int httpResponseCode = http.POST(requestBody);

    if (httpResponseCode > 0) {
      String response = http.getString();
      Serial.println("📡 تم إرسال نبضة الطوق بنجاح. رد السيرفر: " + response);
    } else {
      Serial.printf("❌ خطأ أثناء الإرسال: %s\n", http.errorToString(httpResponseCode).c_str());
    }

    http.end();
  }

  // وضع الطوق في النوم الخفيف (Deep Sleep أو Delay) لتوفير البطارية
  // إرسال حزمة كل 60 ثانية (أو حسب رغبة المزرعة)
  delay(60000);
}
```

---

## 3. اختبار الاتصال عبر السيرفر المحلي قبل نزول الحظيرة

لتجربة السيرفر والتأكد من استجابته، يمكنك إرسال حزمة اختبارية عبر موجه الأوامر (PowerShell / cURL):

```powershell
Invoke-RestMethod -Uri "http://localhost:5000/api/telemetry/ingest" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{"deviceId": "ESP32-CM-9A4B", "temperature": 39.4, "activityIndex": 120, "ruminationMinutes": 460, "battery": 91, "rssi": -60}'
```

ستلاحظ على الفور:
1. تسجيل القراءة في جدول `telemetry_records`.
2. تحديث درجة حرارة البقرة #1042 على لوحة التحكم تلقائياً عبر الـ WebSocket.
3. إطلاق إنذار حمى إذا تجاوزت الحرارة عتبة 39.3°C.
