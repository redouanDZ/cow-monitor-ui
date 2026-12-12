# 🔐 دليل المصادقة والصلاحيات (Authentication & RBAC Guide)

وثيقة مرجعية شاملة لهندسة الأمان، ونموذج البيانات، ومصفوفة الصلاحيات الموزعة لمشروع **CowMonitor**.

---

## 1. نموذج البيانات والهندسة متعددة المستأجرين (Multi-Tenant Architecture)

تعتمد منظومة CowMonitor تصميماً صارماً لعزل البيانات بين المزارع المختلفة لمنع أي تسريب للمعلومات (Data Leakage):

```
       ┌─────────────────┐
       │      User       │
       └────────┬────────┘
                │ 1..*
                ▼
       ┌─────────────────┐       1..*       ┌─────────────────┐
       │   Membership    │ ───────────────► │      Farm       │
       │ (farm_id, role) │                  └────────┬────────┘
       └─────────────────┘                           │ 1
                                                     │
                                                     ▼
                                            ┌─────────────────┐
                                            │ Cows, Alerts,   │
                                            │ Devices, Notes  │
                                            └─────────────────┘
```

### الجداول الأساسية:
1. **`users`**: الحسابات الموحدة (البريد الإلكتروني، الاسم، تجزئة كلمة المرور بـ `scrypt`، حقول قفل الحساب `failed_attempts` و `locked_until`).
2. **`farms`**: المنشآت والمزارع المسجلة.
3. **`memberships`**: الرابط بين المستخدم والمزرعة ودوره داخلها (`owner`, `vet`, `farmer`). يمتلك المستخدم دوراً محدداً في كل مزرعة ينتمي إليها.
4. **`sessions`**: الجلسات النشطة المشفرة (لا يُخزن التوكن بصيغته الصريحة؛ يُخزن حصراً كـ `token_hash` بـ SHA-256، مع نافذة انزلاقية 12 ساعة وسقف أقصى 7 أيام).
5. **`invitations`**: دعوات الانضمام (صلاحية 72 ساعة، التوكن مشفر بـ SHA-256، يرتبط بمزرعة ودور محددين).
6. **`password_resets`**: رموز إعادة التعيين لمرة واحدة (صلاحية ساعة واحدة، مشفرة بـ SHA-256).

---

## 2. مصفوفة الصلاحيات (RBAC Permission Matrix)

| الصلاحية | الرمز البرمجي | المالك (`owner`) | الطبيب البيطري (`vet`) | الفلاح (`farmer`) |
| :--- | :--- | :---: | :---: | :---: |
| استعراض القطيع واللوحات الأساسية | `VIEW_HERD_AND_DASHBOARD` | ✅ | ✅ | ✅ |
| تأكيد الاطلاع على التنبيهات | `ACKNOWLEDGE_ALERTS` | ✅ | ✅ | ✅ |
| استعراض تقارير جودة ودقة التنبيهات | `VIEW_ALERT_QUALITY` | ✅ | ✅ | ❌ |
| إضافة بقرة جديدة للقطيع | `ADD_COW` | ✅ | ✅ | ✅ *(مسموح ميدانياً)* |
| تعديل أو حذف بقرة | `EDIT_COW` | ✅ | ❌ | ❌ |
| معايرة خط الأساس البيومتري | `EDIT_COW_BASELINES` | ✅ | ✅ | ❌ |
| ربط الأطواق وإدارة الأجهزة | `PAIR_COLLAR` / `MANAGE_DEVICES` | ✅ | ❌ | ❌ |
| إضافة ملاحظات وعلاجات بيطرية | `WRITE_MEDICAL_NOTES` | ✅ | ✅ | ✅ *(ميدانياً)* |
| مراجعة التنبيهات والأحداث السريرية والتلقيح | `REVIEW_ALERTS_AND_EVENTS` | ✅ | ✅ | ❌ |
| تعديل إعدادات وعتبات المزرعة | `EDIT_FARM_SETTINGS` | ✅ | ❌ | ❌ |
| إدارة الأعضاء وإرسال الدعوات | `MANAGE_USERS_AND_INVITES`| ✅ | ❌ | ❌ |
| تصدير حزم البيانات الخام (Datasets)| `EXPORT_DATA` | ✅ | ✅ | ❌ |
| استعراض سجلات التدقيق الأمني | `VIEW_AUDIT_LOGS` | ✅ | ❌ | ❌ |
| إدارة المزارع ومفاتيح الأطواق المركزية | `MANAGE_FARMS_AND_COLLAR_KEYS` | *(مدير النظام)* | ❌ | ❌ |

> [!NOTE]
> **مدير المنظومة (`is_system_admin = 1`)**: يتجاوز قيود المزرعة ويمتلك صلاحيات شاملة لكافة المزارع لأغراض الدعم الفني والصيانة.

---

## 3. تدفقات الدعوة وإعادة التعيين (Invite & Reset Flows)

### تدفق دعوة عضو جديد:
1. يرسل المالك طلب `POST /api/auth/farms/:farmId/invitations` مع البريد والدور المطلوب.
2. يُنشئ الخادم رمزاً عشوائياً مشفراً بـ 32 بايت (`base64url`).
3. يُحسب تجزئة الرمز `SHA-256(rawToken)` وتُخزن في جدول `invitations` مع `expires_at = now + 72h`.
4. يستلم المالك الرابط: `/invite?token=<rawToken>` لمشاركته مع العضو.
5. عند فتح الرابط، يتحقق الخادم عبر `GET /api/auth/invitations/:token`:
   - الرمز غير موجود ➔ `404 Not Found`.
   - مستخدم مسبقاً ➔ `410 Gone`.
   - منتهي الصلاحية (> 72 ساعة) ➔ `410 Gone`.
6. عند القبول `POST /api/auth/accept-invitation`، يُسجل المستخدم وتُنشأ عضويته في المزرعة.

### تدفق إعادة تعيين كلمة المرور:
1. عند امتلاك رمز إعادة تعيين صالح من جدول `password_resets` (صالح لساعة واحدة فقط، ومخزن كـ SHA-256 Hash)،
2. يُرسل طلب `POST /api/auth/reset-password` مع `token` و`newPassword` المستوفي لمعايير القوة.
3. تأكيد التغيير ينهي كافة الجلسات النشطة للمستخدم فوراً ويغلق اتصالات WebSocket المفتوحة.

---

## 4. إعدادات البيئة (Environment Variables)

| المتغير | الوصف | القيمة الافتراضية / الموصى بها |
| :--- | :--- | :--- |
| `SESSION_SECRET` | مفتاح تشفير كوكيز الجلسات والتوقيع الرقمي | قيمة سرية قوية عشوائية $\ge 32$ حرفاً |
| `COOKIE_SECURE` | تفعيل علامة `Secure` للكوكيز (تتطلب HTTPS) | `true` في الإنتاج، `false` في التطوير المحلي |
| `COOKIE_SAME_SITE` | سياسة ملفات تعريف الارتباط لمنع CSRF | `Lax` (افتراضي) أو `Strict` أو `None` |
| `ALLOWED_ORIGINS` | قائمة النطاقات المسموح لها بإرسال طلبات وOrigin | `https://your-bovimoove-domain.example` |
| `FARM_SECRET_KEY` | مفتاح تهيئة إلزامي عند تشغيل الخادم (طول $\ge 32$) | مفتاح سداسي عشري 64 خانة |
| `LORA_GATEWAY_SECRET` | المفتاح المشترك لبوابات LoRa على `/api/telemetry/lora-ingest` (بينما أطواق Wi-Fi تستخدم `devices.secret_key` الفردي) | مفتاح سداسي عشري 64 خانة |

---

## 5. كيفية إنشاء أول مدير للمنظومة (Initial Admin Setup)

عند تثبيت المنظومة لأول مرة على خادم جديد، قم بتشغيل سكريبت الإعداد الأولي:

```bash
# إنشاء أو ترقية مدير النظام والمزرعة الافتراضية الأولى
npm run create-admin -- <email> <password> [name]
```

أو عبر تعيين متغيري البيئة `ADMIN_EMAIL` و`ADMIN_PASSWORD` في `.env` ثم تشغيل `npm run create-admin`. يجب ألا تقل كلمة المرور عن 10 أحرف وألا تكون من كلمات المرور الشائعة المحظورة.

---

## 6. كيفية إضافة صلاحية جديدة لمنظومة RBAC

لإضافة صلاحية جديدة (مثلاً: `EXPORT_FINANCIAL_REPORTS`):

1. **في [server/auth/permissions.js](file:///d:/CowMonitorUI/server/auth/permissions.js)**:
   ```javascript
   export const PERMISSIONS = {
     // ...
     EXPORT_FINANCIAL_REPORTS: 'export_financial_reports',
   };

   const FARMER_PERMISSIONS = new Set([
     // ...
   ]);

   const VET_PERMISSIONS = new Set([
     ...FARMER_PERMISSIONS,
     PERMISSIONS.EXPORT_FINANCIAL_REPORTS
   ]);

   const OWNER_PERMISSIONS = new Set([
     ...VET_PERMISSIONS,
     // ...
   ]);
   ```

2. **في المسار البرمجي (Route)**:
   ```javascript
   import { requirePermission } from '../middleware/auth.js';
   import { PERMISSIONS } from '../auth/permissions.js';

   router.get('/reports/finance', requirePermission(PERMISSIONS.EXPORT_FINANCIAL_REPORTS), (req, res) => {
     // منطق التنفيذ...
   });
   ```

3. **في واجهة المستخدم React**:
   استخدم الخطاف `useAuth()` لفحص امتلاك المستخدم للصلاحية قبل إظهار الأزرار أو الروابط:
   ```jsx
   const { hasPermission } = useAuth();
   if (hasPermission('export_financial_reports')) {
     return <ExportFinanceButton />;
   }
   ```

