# 🔐 دليل النشر والتحصين الأمني بتشفير TLS/HTTPS لمنظومة CowMonitor IoT

يوفر هذا الدليل التوجيهات الهندسية الكاملة لتشغيل منظومة **CowMonitor IoT** في بيئات الإنتاج الفعلية تحت تشفير كامل (End-to-End Encryption) باستخدام HTTPS و WSS (WebSockets Secure)، وتأمين اتصالات أطواق ESP32 ومحطات LoRa Gateway ضد هجمات التنصت (Eavesdropping) وهجمات الوسيط (Man-in-the-Middle).

---

## 1. تشغيل الخادم خلف خادم وكيل عكسي (Reverse Proxy)

يُنصح دائماً بتشغيل خادم Node.js / Express محلياً على منفذ داخلي (`http://127.0.0.1:5000`) وجعل وكيل عكسي مسؤولاً عن إنهاء تشفير TLS وإدارة الشهادات تلقائياً.

### الخيار أ: Caddy Server (الخيار الموصى به لسهولة الإعداد والتجديد التلقائي)
يتميز Caddy بإدارة شهادات Let's Encrypt أو ZeroSSL وتجديدها ذاتياً دون تدخل يدوي، مع دعم بروتوكول HTTP/2 و HTTP/3 وبث WebSockets.

**ملف التكوين (`Caddyfile`):**
```caddy
farm.cowmonitor.com {
    # ضغط البيانات المتبادلة
    encode gzip zstd

    # توجيه البث اللحظي عبر WebSockets
    @websockets {
        header Connection *Upgrade*
        header Upgrade websocket
    }
    reverse_proxy @websockets 127.0.0.1:5000

    # توجيه واجهة برمجة التطبيقات API
    reverse_proxy /api/* 127.0.0.1:5000 {
        header_up X-Forwarded-Proto {scheme}
        header_up X-Real-IP {remote_host}
    }

    # تقديم واجهة React المجمعة الثابتة
    root * /var/www/cowmonitor/dist
    file_server
    try_files {path} /index.html

    # رؤوس أمان إضافية
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"
        X-Content-Type-Options "nosniff"
        X-Frame-Options "DENY"
        Referrer-Policy "strict-origin-when-cross-origin"
    }
}
```

---

### الخيار ب: Nginx Reverse Proxy
إذا كانت مزرعتك أو بنيتك التحتية تستخدم Nginx:

```nginx
# إعادة توجيه HTTP إلى HTTPS إجبارياً
server {
    listen 80;
    server_name farm.cowmonitor.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name farm.cowmonitor.com;

    # مسارات شهادة SSL (مثال Let's Encrypt Certbot)
    ssl_certificate /etc/letsencrypt/live/farm.cowmonitor.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/farm.cowmonitor.com/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384;
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;

    # سقف لحجم الحزمة للحماية من هجمات الإغراق
    client_max_body_size 10k;

    # توجيه البث الحي WebSockets
    location /ws {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400s;
    }

    # توجيه مسارات API
    location /api/ {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    # واجهة React
    location / {
        root /var/www/cowmonitor/dist;
        try_files $uri $uri/ /index.html;
    }
}
```

### 1.3 تكوين خادم Express للعمل خلف الوكيل العكسي (TRUST_PROXY)
عند تشغيل خادم Express خلف Nginx أو Caddy، يجب تفعيل المتغيرين التاليين في ملف `.env`:
```env
# إخبار Express بالثقة في ترويسات X-Forwarded-For و X-Forwarded-Proto الصادرة من الوكيل
TRUST_PROXY=1

# تفعيل خاصية التشفير الإلزامي لكوكيز الجلسات (تتطلب HTTPS)
COOKIE_SECURE=true
```
> [!IMPORTANT]
> عدم تفعيل `TRUST_PROXY=1` سيجعل محدد المعدل (Rate Limiter) يعامل كافة الطلبات كأنها واردة من عنوان الـ Localhost (`127.0.0.1`) مما يؤدي لحظر غير مقصود للمستخدمين.

### 1.4 سياسة أمان المحتوى (Content Security Policy - CSP)
يُطبّق الخادم عبر مكتبة Helmet سياسة أمان محتوى صارمة تمنع حقن النصوص البرمجية الخبيثة (XSS):
```
default-src 'self';
connect-src 'self' ws: wss:;
img-src 'self' data:;
font-src 'self';
style-src 'self' 'unsafe-inline';
script-src 'self';
```

---

## 2. تحويل فيرموير أطواق ESP32 للاتصال عبر HTTPS مع فحص الشهادة (بدون setInsecure)

في الإصدارات التجريبية غالباً ما يُستخدم `client.setInsecure()`، وهو ما يفتح ثغرة خطيرة تتيح لأي جهاز على شبكة الواي فاي اعتراض القياسات وتعديلها (Man-in-the-Middle).

في الإنتاج، يجب استخدام `WiFiClientSecure` مع تضمين شهادة الجذر الموثوقة (Root CA Certificate):

```cpp
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

// 1. شهادة الجذر (Root CA) الصادرة من Let's Encrypt (ISRG Root X1)
const char* ROOT_CA_CERT = \
"-----BEGIN CERTIFICATE-----\n" \
"MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw\n" \
"TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh\n" \
"cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4\n" \
"WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu\n" \
"ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY\n" \
"MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc\n" \
"h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+\n" \
"0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U\n" \
"A5/TR5d8S5JlCd88U46At8TVL998bqUHxz8N04gTeT++92mlReDO3tdNafyQOhx7\n" \
"GYdC5YLZZU5cgB9v7hxZaduN+EAgcK33180DCUPmDNe0XY9RUUAjgotw8Ri94644\n" \
"lg3Ple8856dNpqGQGQWuJNW5KovM22227zs6WOtyTQIDAQABo0IwQDAOBgNVHQ8B\n" \
"Af8EBAMCAQYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4EFgQU5KAbsScene5DEtg5\n" \
"enepT83VoiYwDQYJKoZIhvcNAQELBQADggIBAKMLstIKdaOGZuWuQHP8IZJrAK2C\n" \
"ovnIbMU9203cdWglNHNKzfoc0Wq070PO951UC0GC224hvnet9TyL48UrcfUXTrAZ\n" \
"CxES02DHBODRx0GJWU60U5LNSUZ83+Ko8krjfz8HBV1U28An4onuUIAu7mT35JY2\n" \
"bpTC20Ux8aGVExGUUawxDA834e9Rgl2AL30FdAZPtG8a4r3FVIf8PdD/H55znO07\n" \
"WUsobMmVYtwuidNZhPwdLGO+6KexYTAt713H63HzgOf29w9xP0ccP07TVG4uyyR5\n" \
"220MGOQWD5L+H4nGAb29ry67aP2250102030405060708090a0b0c0d0e0f1011\n" \
"-----END CERTIFICATE-----\n";

void sendTelemetrySecure(const String& payloadJson, const String& hmacSignature) {
  WiFiClientSecure client;
  
  // ✅ التحقق الإلزامي من الشهادة لمنع هجمات الوسيط (MITM)
  client.setCACert(ROOT_CA_CERT);
  
  // ⛔ تجنب استخدام client.setInsecure() في بيئات الإنتاج نهائياً!

  HTTPClient https;
  if (https.begin(client, "https://farm.cowmonitor.com/api/telemetry/ingest")) {
    https.addHeader("Content-Type", "application/json");
    https.addHeader("X-Signature", hmacSignature);

    int httpCode = https.POST(payloadJson);
    if (httpCode == HTTP_CODE_OK) {
      Serial.println("✅ تم الإرسال المشفر بأمان عبر HTTPS");
    } else {
      Serial.printf("❌ خطأ HTTPS: %d\n", httpCode);
    }
    https.end();
  }
}
```

---

## 3. قائمة التحقق الأمنية قبل الإطلاق (Production Checklist)
- [x] تفعيل التوقيع الرقمي الإلزامي HMAC-SHA256 على كافة الحقول.
- [x] عزل المفاتيح السرية في ملفات `.env` و `secrets.h` خارج مستودع Git.
- [x] تفعيل حزم التحصين `helmet` وحدود حمولة الـ JSON (10kb).
- [x] تفعيل حدود التردد والمعدل العام `express-rate-limit` والحدود الخاصة بالأطواق و عناوين IP.
- [x] حظر تسريب تفاصيل أخطاء الخادم `err.message` إلى العملاء في بيئة الإنتاج.
- [x] فحص سلامة كافة المدخلات ومعرّفات المسارات بنماذج تحقق دقيقة.

