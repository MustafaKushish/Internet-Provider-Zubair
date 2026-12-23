/**
 * الصلاحيات في مكان واحد: يستخدمها المتصفح (src) والخادم (worker) معاً،
 * فلا يمكن أن يختلف ما تعرضه الواجهة عمّا يسمح به الخادم.
 * لا تستورد هنا شيئاً من src أو worker.
 */

export type Role = 'admin' | 'accountant' | 'technician';
export const ROLES: readonly Role[] = ['admin', 'accountant', 'technician'];

export const ALL_ROLES: Role[] = ['admin', 'accountant', 'technician'];
/** المكتب: المدير والمحاسب (الفني لا يرى الأموال) */
export const OFFICE_ROLES: Role[] = ['admin', 'accountant'];
export const ADMIN_ONLY: Role[] = ['admin'];

export const isRole = (r: unknown): r is Role => typeof r === 'string' && (ROLES as readonly string[]).includes(r);

// ---------- أقسام الواجهة ----------

export const TAB_ACCESS: Record<string, Role[]> = {
  home: ALL_ROLES,
  more: ALL_ROLES,
  subscribers: ALL_ROLES,
  reminders: ALL_ROLES,
  tickets: ALL_ROLES,
  towers: ALL_ROLES,
  devices: ALL_ROLES,
  leads: ALL_ROLES,
  map: ALL_ROLES,
  dashboard: OFFICE_ROLES,
  reports: OFFICE_ROLES,
  providers: OFFICE_ROLES,
  cash: OFFICE_ROLES,
  debts: OFFICE_ROLES,
  marketing: OFFICE_ROLES,
  users: ADMIN_ONLY,
  settings: ADMIN_ONLY,
};

/** المستشار الذكي (زر عائم لا صفحة): للمدير والمحاسب فقط */
export const canUseAdvisor = (role: Role): boolean => OFFICE_ROLES.includes(role);

/** الفني لا يرى أي مبلغ (سعر، دين، ربح) في الواجهة */
export const canSeeMoney = (role: Role): boolean => OFFICE_ROLES.includes(role);

export const canAccessTab = (role: Role, tab: string): boolean => (TAB_ACCESS[tab] || []).includes(role);

// ---------- مجموعات البيانات ----------

export type Collection = 'subscribers' | 'payments' | 'tickets' | 'providers' | 'towers' | 'settings' | 'expenses' | 'devices' | 'leads' | 'cashCloses' | 'payClaims';
export const COLLECTION_NAMES: Collection[] = ['subscribers', 'payments', 'tickets', 'providers', 'towers', 'settings', 'expenses', 'devices', 'leads', 'cashCloses', 'payClaims'];

/** من يحق له الإنشاء / التعديل / الحذف في كل مجموعة (الخادم يفرضها، والواجهة تستعملها لإخفاء الأزرار) */
export const COLLECTION_RULES: Record<Collection, { create: Role[]; update: Role[]; delete: Role[] }> = {
  subscribers: { create: ALL_ROLES, update: ALL_ROLES, delete: ADMIN_ONLY },
  payments: { create: ALL_ROLES, update: OFFICE_ROLES, delete: ADMIN_ONLY },
  tickets: { create: ALL_ROLES, update: ALL_ROLES, delete: ALL_ROLES },
  providers: { create: OFFICE_ROLES, update: OFFICE_ROLES, delete: OFFICE_ROLES },
  towers: { create: OFFICE_ROLES, update: OFFICE_ROLES, delete: OFFICE_ROLES },
  settings: { create: ADMIN_ONLY, update: ADMIN_ONLY, delete: [] },
  // المصاريف التشغيلية (إيجار، مولد، رواتب…): يسجلها المكتب، والحذف للمدير فقط
  expenses: { create: OFFICE_ROLES, update: OFFICE_ROLES, delete: ADMIN_ONLY },
  // الأجهزة والمهتمون: الفني يركّب الأجهزة ويسمع الطلبات، الحذف للمكتب
  devices: { create: ALL_ROLES, update: ALL_ROLES, delete: OFFICE_ROLES },
  leads: { create: ALL_ROLES, update: ALL_ROLES, delete: OFFICE_ROLES },
  // استلام الصندوق مساءً: يسجله المكتب، والحذف للمدير فقط
  cashCloses: { create: OFFICE_ROLES, update: OFFICE_ROLES, delete: ADMIN_ONLY },
  // «دفعت» من صفحة المشترك: الخادم ينشئها والمكتب يؤكدها (إنشاء المدير: للتراجع والاستعادة فقط)
  payClaims: { create: ADMIN_ONLY, update: OFFICE_ROLES, delete: ADMIN_ONLY },
};

/** مجموعات مالية لا تُرسل لهذه الأدوار عند السحب */
export const HIDDEN_FROM: Partial<Record<Collection, Role[]>> = {
  payments: ['technician'],
  expenses: ['technician'],
  cashCloses: ['technician'],
  payClaims: ['technician'],
};
