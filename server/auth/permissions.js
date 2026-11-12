/**
 * 👑 CowMonitor Single Source of Truth for Role-Based Access Control (RBAC)
 * --------------------------------------------------------------------------
 * مصفوفة الصلاحيات الموحدة لكافة أدوار المنظومة:
 * Roles: 'owner' | 'vet' | 'farmer' بالإضافة إلى المدير العام 'system_admin'
 */

export const PERMISSIONS = {
  // عرض البيانات واللوحات الأساسية (لوحة التحكم، الأبقار، التنبيهات، الـ Telemetry)
  VIEW_HERD_AND_DASHBOARD: 'view_herd_and_dashboard',
  // تأكيد التنبيهات
  ACKNOWLEDGE_ALERTS: 'acknowledge_alerts',
  // تسجيل وإضافة بقرة جديدة
  ADD_COW: 'add_cow',
  // تعديل بيانات بقرة أساسية (الاسم، المجموعة...)
  EDIT_COW: 'edit_cow',
  // كتابة الملاحظات الطبية أو التدوينات
  WRITE_MEDICAL_NOTES: 'write_medical_notes',
  // تشخيصات طبية، تقييم شياع وصحة، ومراجعة التنبيهات
  REVIEW_ALERTS_AND_EVENTS: 'review_alerts_and_events',
  // تعديل خطوط الأساس الحيوية للأبقار (Baselines)
  EDIT_COW_BASELINES: 'edit_cow_baselines',
  // عرض لوحة جودة وكفاءة التنبيهات
  VIEW_ALERT_QUALITY: 'view_alert_quality',
  // تصدير التقارير والبيانات
  EXPORT_DATA: 'export_data',
  // ربط الأطواق وإدارة أسطول الأجهزة
  PAIR_COLLAR: 'pair_collar',
  MANAGE_DEVICES: 'manage_devices',
  // تعديل إعدادات وعتبات المزرعة
  EDIT_FARM_SETTINGS: 'edit_farm_settings',
  // إدارة أعضاء المزرعة والدعوات
  MANAGE_USERS_AND_INVITES: 'manage_users_and_invites',
  // استعراض سجلات التدقيق الأمني
  VIEW_AUDIT_LOGS: 'view_audit_logs',
  // إدارة المزارع المركزية ومفاتيح الأطواق
  MANAGE_FARMS_AND_COLLAR_KEYS: 'manage_farms_and_collar_keys'
};

const FARMER_PERMISSIONS = new Set([
  PERMISSIONS.VIEW_HERD_AND_DASHBOARD,
  PERMISSIONS.ACKNOWLEDGE_ALERTS,
  PERMISSIONS.ADD_COW,
  PERMISSIONS.WRITE_MEDICAL_NOTES
]);

const VET_PERMISSIONS = new Set([
  ...FARMER_PERMISSIONS,
  PERMISSIONS.REVIEW_ALERTS_AND_EVENTS,
  PERMISSIONS.EDIT_COW_BASELINES,
  PERMISSIONS.VIEW_ALERT_QUALITY,
  PERMISSIONS.EXPORT_DATA
]);

const OWNER_PERMISSIONS = new Set([
  ...VET_PERMISSIONS,
  PERMISSIONS.EDIT_COW,
  PERMISSIONS.PAIR_COLLAR,
  PERMISSIONS.MANAGE_DEVICES,
  PERMISSIONS.EDIT_FARM_SETTINGS,
  PERMISSIONS.MANAGE_USERS_AND_INVITES,
  PERMISSIONS.VIEW_AUDIT_LOGS
]);

// تعريف مصفوفة الصلاحيات لكل دور
const ROLE_PERMISSIONS = {
  farmer: FARMER_PERMISSIONS,
  vet: VET_PERMISSIONS,
  owner: OWNER_PERMISSIONS
};

/**
 * التحقق من امتلاك دور معين لصلاحية محددة
 */
export function hasPermission(role, permission, isSystemAdmin = false) {
  // مدير النظام يمتلك كافة الصلاحيات بدون استثناء
  if (isSystemAdmin) return true;

  if (!role || typeof role !== 'string') return false;
  const roleSet = ROLE_PERMISSIONS[role.toLowerCase()];
  if (!roleSet) return false;

  return roleSet.has(permission);
}

/**
 * جلب قائمة الصلاحيات المتاحة للمستخدم لإرسالها للواجهة (لتخصيص عناصر التحكم وإخفاء الأزرار)
 */
export function getUserPermissionsList(role, isSystemAdmin = false) {
  if (isSystemAdmin) {
    return Object.values(PERMISSIONS);
  }
  if (!role) return [];
  const roleSet = ROLE_PERMISSIONS[role.toLowerCase()];
  return roleSet ? Array.from(roleSet) : [];
}
