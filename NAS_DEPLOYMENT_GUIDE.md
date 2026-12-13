# 🗄️ دليل التشغيل المحلي والنشر على Synology DS1522+ NAS

تم إعداد هذا الدليل لتشغيل منظومة **BOVIMOOVE / CowMonitor** بالكامل (واجهة الويب + خادم Node.js + قاعدة البيانات SQLite + وسيط `MQTT Mosquitto`) سواء على الحاسوب المحلي أو مباشرة على **Synology DiskStation DS1522+**.

---

## 1. المتطلبات المسبقة
- التأكد من تركيب أقراص صلبة (`HDD/SSD`) داخل جهاز **Synology DS1522+** وتفعيل **Container Manager** من مركز الحزم (Package Center).
- على الحاسوب المحلي: تثبيت **Docker Desktop**.
- إنشاء ملف `.env` انطلاقاً من `.env.example` وتوليد المفاتيح الأمنية:
  - `SESSION_SECRET` (64 حرفاً عشوائياً hex)
  - `FARM_SECRET_KEY` (64 حرفاً عشوائياً hex)
  - `ALLOWED_ORIGINS=http://<NAS_OR_PC_IP>:5000`
  - `COOKIE_SECURE=false` (عند التشغيل عبر HTTP على الشبكة المحلية للمزرعة، أو `true` مع HTTPS Reverse Proxy).

---

## 2. التشغيل عبر Docker Compose

```bash
# بناء وتشغيل السيرفر + وسيط MQTT Mosquitto
docker compose up -d --build
```

بعد التشغيل:
- **واجهة الويب و الـ API:** `http://<NAS_OR_PC_IP>:5000`
- **منفذ MQTT للأطواق:** `<NAS_OR_PC_IP>:1883`
- **موضوع القياسات (Topic):** `bovimoove/collars/<DEVICE_ID>/telemetry`
- **مسار حفظ قاعدة البيانات الدائم:** `./data/cowmonitor.db` (يمكن ربطه بمجلد مشترك على Synology مثل `/volume1/docker/bovimoove/data`).

---

## 3. إنشاء حساب المدير الأول

```bash
docker exec -it bovimoove-server npm run create-admin -- admin@farm.local StrongPass123!
```

---

## 4. التحقق من عمل النظام و MQTT

1. فحص حالة الخادم:
   `GET http://<NAS_OR_PC_IP>:5000/api/health` (يجب أن يُظهر `"mqttEnabled": true`).
2. ضبط `MQTT_BROKER_HOST` في `hardware/firmware/secrets.h` إلى عنوان الـ IP الخاص بالـ NAS أو الحاسوب.
3. تأكد من فتح المنفذين `5000` (HTTP/WebSocket) و`1883` (MQTT) في جدار الحماية على الشبكة المحلية.
