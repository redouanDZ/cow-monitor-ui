# 🐄 CowMonitor — منصة الرعاية الذكية للماشية وأطواق إنترنت الأشياء (IoT)

منظومة متكاملة لإدارة قطعان الأبقار الذكية، ومراقبة أطواق الاستشعار اللاسلكية (**ESP32 IoT Collars**)، والتشخيص البيطري الاستباقي للشبق والأمراض باستخدام نماذج الذكاء الاصطناعي الإحصائية وتحليل القياسات البيومترية.

---

## 🌟 الميزات المعمارية والتشغيلية

1. **إدارة متعددة المزارع مع عزل تام (Multi-Tenancy & Zero Data Leakage):**
   - عزل صارم لكافة الموارد (الأبقار، التنبيهات، الأجهزة، الملاحظات) بين المزارع مع إرجاع `404 Not Found` الصريح لمنع استكشاف الموارد عبر المزارع.
   - مصفوفة صلاحيات موزعة (**RBAC**) تشمل: المالك (`owner`)، الطبيب البيطري (`vet`)، والفلاح (`farmer`).
   - حماية المالك الأخير من الحذف أو تخفيض الرتبة، وروابط دعوة مشفرة بـ SHA-256 صالحة لـ 72 ساعة.

2. **بوابات استيعاب القياسات الحيوية الآمنة (Secure IoT Gateways):**
   - استيعاب بيانات أطواق Wi-Fi و LoRaWAN عبر حزم ثنائية فائقة الضغط (12 بايت).
   - توقيع رقمي إلزامي **HMAC-SHA256** على كافة الحقول البيومترية؛ الطوق المسجل يُقبل بمفتاحه السري الفردي فقط، والطوق غير المسجل يُرفض فوراً برمز `401 Unauthorized`، ومفتاح البوابة المشترك مقبول حصرياً على مسار `/lora-ingest`.
   - حماية متقدمة ضد هجمات إعادة الإرسال (**Anti-Replay Defense**):
     - تتبع رقم تسلسلي تصاعدي صارم (`seq`) لكل جهاز؛ أي حزمة تحمل `seq <= last_seq` تُرفض برمز `409 Conflict`.
     - دعم إعادة التشغيل النظيفة للأطواق عبر معرّف الإقلاع (`boot_id`)، مما يسمح بتصفير العداد عند إعادة إقلاع الطوق الحقيقي فقط.
     - ذاكرة تخزين مؤقت لحظر تكرار الحزم المتطابقة غير المرقمة برمز `409 Conflict`، مع نافذة زمنية صارمة ($\pm 120$ ثانية) وتحديد معدل الإرسال (Rate Limiting).
   - حفظ كامل لسجلات القياسات الخام (`raw_payload`, `seq`, `firmware_version`) دون فقدان أي بيانات تاريخية.

3. **محرك القواعد الذكي والتشخيص المرجعي (Veterinary Rules & Shadow Mode):**
   - عتبات قواعد مُرقَّمة بإصدار (`rule_version`) متزامنة ومسجلة مع كل تنبيه لتسهيل المقارنة السريرية.
   - وضع الظل (**Shadow Mode**) لاختبار وتقييم القواعد التجريبية الحساسة بصمت دون إزعاج الفلاحين.
   - تحليلات دقة وحساسية واقعية وموثوقة إحصائياً، مدعومة بفواصل ثقة ويلسون 95% (**Wilson 95% Score Intervals**) ومؤشرات واضحة عند عدم كفاية البيانات ($n < 20$).

4. **الأداء وإمكانية الوصول وتجربة المستخدم (Performance & Accessibility):**
   - حزمة أمامية مقسمة ديناميكياً (`React.lazy + Suspense`) مع كتلة دخول رئيسية فائقة الخفة ($\le 33\text{ KB}$).
   - خطوط محلية مستضافة ذاتياً (**Cairo** و **Outfit** بصيغة `woff2`) واستقلالية تامة دون طلبات خارجية.
   - دعم الوضع الداكن التلقائي (`prefers-color-scheme`) مع إمكانية التبديل اليدوي، ومؤشرات بصرية غير معتمدة على اللون وحده، وحبس تركيز النوافذ المنبثقة (**Focus Trap**)، وتنبيهات اهتزازية بديلة للصوت.

---

## 🛠️ التقنيات المستخدمة (Tech Stack)

- **واجهة المستخدم (Frontend):** React 19 + Vite + CSS Design Tokens + Lucide Icons
- **الواجهة الخلفية (Backend):** Node.js 22 + Express 5 + WebSockets (`ws`)
- **قاعدة البيانات (Database):** SQLite3 عالية التزامن بنمط WAL (`better-sqlite3`)
- **الأمان والتشفير:** `scrypt` لتشفير كلمات المرور، `HMAC-SHA256` لتوقيع حزم IoT، كوكيز `SameSite=Strict/Lax` و `HttpOnly`، وحماية CSRF صارمة.

---

## 🚀 دليل التشغيل المحلي السريع (Quickstart)

### 1. تثبيت الحزم وإعداد متغيرات البيئة:
```bash
# تثبيت الاعتماديات
npm ci

# نسخ ملف البيئة وضبط الأسرار
cp .env.example .env
```

### 2. إنشاء حساب المدير الأولي والمزرعة الأولى:
```bash
# تشغيل سكريبت الإعداد التفاعلي لإنشاء مدير النظام
npm run create-admin
```

### 3. تشغيل الخادم والواجهة ومحاكي الأطواق:
افتح نوافذ منفصلة في سطر الأوامر لتشغيل الخدمات:

```bash
# النافذة 1: تشغيل خادم Express مع الـ WebSockets (المنفذ 5000)
npm run server

# النافذة 2: تشغيل خادم تطوير Vite للواجهة الأمامية (المنفذ 5173)
npm run dev

# النافذة 3: (اختياري) تشغيل محاكي الأطواق الميدانية وتوليد قياسات حية موقعة بـ HMAC
npm run simulate:collars
```

- افتح متصفحك على: `http://localhost:5173`
- سجّل الدخول ببيانات المدير التي أنشأتها عبر `npm run create-admin` (لا توجد حسابات أو كلمات مرور افتراضية ثابتة في النظام).

---

## 🔒 متغيرات البيئة والأمان (.env)

لتوليد مفاتيح تشفير عشوائية آمنة 64 خانة سداسية عشرية (32 بايت خوارزمياً):
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

| المتغير | الوصف | مثال |
| :--- | :--- | :--- |
| `PORT` | منفذ تشغيل الخادم الخلفي | `5000` |
| `NODE_ENV` | بيئة التشغيل (`development` أو `production` أو `test`) | `production` |
| `TRUST_PROXY` | تفعيل الثقة برؤوس البروكسي العكسي Nginx/Caddy (`1` عند التشغيل خلف بروكسي) | `1` |
| `SESSION_SECRET` | مفتاح تشفير كوكيز الجلسات والتوقيع الرقمي ($\ge 32$ حرفاً) | `9f8e7d6c5b4a3928...` |
| `COOKIE_SECURE` | تفعيل خاصية HTTPS للكوكيز (`true` إلزامياً في الإنتاج) | `true` |
| `COOKIE_SAME_SITE` | سياسة ملفات تعريف الارتباط ضد هجمات CSRF | `Lax` (افتراضي) أو `Strict` أو `None` |
| `ALLOWED_ORIGINS` | قائمة النطاقات المصرح بها لطلبات API | `https://your-bovimoove-domain.example` |
| `FARM_SECRET_KEY` | مفتاح تهيئة إلزامي عند بدء تشغيل الخادم (طول $\ge 32$) | مفتاح سداسي عشري 64 خانة |
| `LORA_GATEWAY_SECRET`| مفتاح بوابات LoRa الميدانية المعتمدة (مقبول على `/lora-ingest` فقط؛ أما أطواق Wi-Fi فتستخدم `devices.secret_key` الفردي) | مفتاح سداسي عشري 64 خانة |

---

## 🌐 النشر خلف بروكسي عكسي وHTTPS (Production Deployment)

في بيئات الإنتاج، يجب تشغيل الخادم خلف وكيل عكسي مثل **Nginx** أو **Caddy** لإدارة شهادات SSL/TLS وتفعيل `COOKIE_SECURE=true`:

### نموذج إعداد Nginx:
```nginx
server {
    listen 443 ssl http2;
    server_name farm.cowmonitor.com;

    ssl_certificate /etc/letsencrypt/live/farm.cowmonitor.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/farm.cowmonitor.com/privkey.pem;

    # توجيه واجهة الـ API
    location /api/ {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    # توجيه قنوات البث اللحظي WebSocket
    location /ws {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "Upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 86400s;
    }

    # خدمة ملفات الواجهة المجمعة (Vite Build)
    location / {
        root /var/www/cowmonitor/dist;
        try_files $uri $uri/ /index.html;
    }
}
```

---

## 📡 ربط فيرموير أطواق ESP32 (Firmware Connection Guide)

تدعم المنظومة بروتوكولين للاتصال بالأطواق:

### 1. عبر شبكة Wi-Fi المباشرة (REST API):
يرسل الطوق طلب `POST /api/telemetry/ingest` مع الترويسة `X-Signature` المتضمنة توقيع `HMAC-SHA256` بمفتاح الطوق الفردي (`devices.secret_key`) فوق السلسلة المعيارية (6 حقول، مع دعم `:seq:boot_id` الاختياري):
`deviceId:timestamp:temperature:activityIndex:battery:rssi`

```cpp
// كود ESP32 C++ لحساب التوقيع المعياري (مع إزالة الأصفار الزائدة من الحرارة)
String tempStr = formatFloatForHmac(temp); // مثل "38.5" وليس "38.50"
String canonical = String(DEVICE_ID) + ":" + timestamp + ":" + tempStr + ":" +
                   String(activity) + ":" + String(battery) + ":" + String(rssi);

String signature = calculateHmacSha256(canonical, SECRET_KEY);
http.addHeader("X-Signature", signature);
http.addHeader("Content-Type", "application/json");
```

### 2. عبر بوابات LoRa / LoRaWAN (حزمة ثنائية 12 بايت):
حزمة فائقة الضغط توفر استهلاك البطارية والنطاق الترددي الميداني:
- البايتات 0-3: معرّف الجهاز المجزأ (`UInt32LE`).
- البايتات 4-5: درجة الحرارة بالسنتيغراد (`UInt16LE`، مثال: `3850` تمثل `38.50°C`).
- البايتات 6-7: مؤشر النشاط الحركي (`UInt16LE`).
- البايتات 8-9: حقل احتياطي/اختياري (`UInt16LE`، يُضبط على `0` عند الاعتماد على الحرارة والحركة فقط).
- البايت 10: نسبة شحن البطارية (`UInt8` من 0 إلى 100).
- البايت 11: رايات الحالة والإنذار (`UInt8 flags`).

---

## 🧪 الاختبارات الآلية والتحقق (Automated Testing)

تتضمن المنظومة حزمة اختبارات شاملة تغطي كافة متطلبات الأمان والمصادقة والذكاء الاصطناعي:

```bash
# تشغيل كافة حزم الفحص والتدقيق دفعة واحدة
npm run test:all

# تشغيل الفحص البصري التفاعلي وفحص عدم تجاوز العرض (Playwright):
npm run test:visual

# أو تشغيل فحص محدد:
npm run test:security    # فحوصات أمان البوابات، التوقيع، ومقاومة إعادة الإرسال Monotonic Seq
npm run test:auth        # فحوصات نظام الصلاحيات RBAC، وعزل المزارع، وغلق الجلسات الفوري
npm run test:stage6      # فحص متطلبات المرحلة 6 الشامل (30 اختباراً)
npm run test:ai          # فحوصات نماذج الذكاء الاصطناعي وكشف الشبق والحمى
npm run test:reviews     # فحوصات مراجعات التنبيهات وفواصل ثقة ويلسون
npm run test:lora        # فحوصات فك تشفير حزم LoRa الثنائية (12 بايت)
npm run test:stage2      # فحوصات معالجة القياسات ومراقبة انقطاع الأطواق
npm run test:e2e         # الفحص التكاملي الشامل للواجهة الخلفية وWebSockets
npm run lint             # فحص جودة وشفرة الكود عبر OxLint (0 warnings / 0 errors)
npm run build            # التأكد من نجاح تجميع الحزمة الإنتاجية
```

---

## 📚 وثائق إضافية
- [دليل المصادقة ونظام الصلاحيات (docs/AUTH_AND_PERMISSIONS.md)](docs/AUTH_AND_PERMISSIONS.md)
- [سياسة الأمان ونموذج التهديد وتدوير المفاتيح (SECURITY.md)](SECURITY.md)

---

## 📄 الترخيص
مرخص تحت رخصة MIT للاستخدام في المشروعات الزراعية والبحثية الذكية.
