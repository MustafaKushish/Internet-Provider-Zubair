import {
  Subscriber,
  PaymentRecord,
  SupportTicket,
  UpstreamProvider,
  SystemSettings,
  SubscriptionStatus,
  PaymentStatus,
  ReportPeriod,
  ReportSummary,
  StaffUser,
  Expense
} from '../types/isp';
import {
  INITIAL_SUBSCRIBERS,
  INITIAL_PAYMENTS,
  INITIAL_TICKETS,
  INITIAL_PROVIDERS,
  INITIAL_SETTINGS,
  INITIAL_STAFF_USERS,
  INITIAL_TOWERS
} from '../data/initialData';
import { CashClose, Device, Lead, PayClaim, TowerPoint } from '../types/isp';
// مكتبة الإكسل كبيرة؛ تُحمَّل فقط عند الاستيراد أو التصدير
const loadXlsx = () => import('xlsx');
import { LOCAL_KEYS, readLocal, writeLocalIfChanged } from './localDb';
import { toLocalDateStr, todayStr, parseLocalDate, diffDays } from './dates';
import { renderMessage, type MessageExtra } from './messageTemplates';

// Clean production storage keys for شبكة أولاد كشيش لخدمات الإنترنت (البصرة - الزبير)
const ACTIVE_USER_KEY = 'sas_plus_active_user_kashish_v1';

// Purge any legacy demo mock data from earlier tests
const LEGACY_KEYS = [
  'sas_plus_subscribers_v1',
  'sas_plus_subscribers_v2',
  'sas_plus_subscribers_v3',
  'sas_plus_payments_v1',
  'sas_plus_payments_v2',
  'sas_plus_payments_v3',
  'sas_plus_tickets_v1',
  'sas_plus_tickets_v2',
  'sas_plus_tickets_v3',
  'sas_plus_subscribers',
  'sas_plus_payments',
  'sas_plus_tickets',
  'isp_subscribers',
  'isp_payments',
  'isp_tickets',
  // قائمة الموظفين القديمة كانت تحفظ كلمات المرور كنص واضح في المتصفح؛ أصبحت على الخادم
  'sas_plus_staff_users_kashish_v1',
];
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    LEGACY_KEYS.forEach(k => localStorage.removeItem(k));
  }
} catch (e) {
  // Ignore in SSR
}

export function calculateSubscriptionStatus(expiryDate: string, warningDays: number = 3): SubscriptionStatus {
  if (!expiryDate) return 'expired';
  const daysLeft = getDaysRemaining(expiryDate);
  if (daysLeft < 0) return 'expired';
  if (daysLeft <= warningDays) return 'expiring_soon';
  return 'active';
}

/** المبلغ المستحق في الدورة الحالية = سعر البيع × عدد الأشهر + الدين المُرحَّل */
export function getAmountDue(s: Pick<Subscriber, 'salePrice' | 'cycleMonths' | 'carriedDebt'> & { cycleDiscount?: number }): number {
  // خصم العرض (أو قيمة الأشهر المجانية) يُطرح من مستحق الدورة
  return Math.max(0, (s.salePrice || 0) * (s.cycleMonths && s.cycleMonths > 0 ? s.cycleMonths : 1) + (s.carriedDebt || 0) - (s.cycleDiscount || 0));
}

/** المتبقي بذمة المشترك */
export function getRemainingDebt(s: Pick<Subscriber, 'salePrice' | 'cycleMonths' | 'carriedDebt' | 'paidAmount'> & { cycleDiscount?: number }): number {
  return Math.max(0, getAmountDue(s) - (s.paidAmount || 0));
}

/**
 * حالة الدفع:
 * - مدفوع: المسدد >= المستحق
 * - قيد الدفع: دفع جزءاً، أو لم يدفع بعد لكن الاشتراك ما زال سارياً
 * - متأخر: لم يسدد كامل المستحق والاشتراك منتهٍ
 */
export function calculatePaymentStatus(paidAmount: number, amountDue: number, expiryDate?: string): PaymentStatus {
  if ((paidAmount || 0) >= (amountDue || 0)) return 'paid';
  if (expiryDate && getDaysRemaining(expiryDate) < 0) return 'overdue';
  return 'pending';
}

/** يعيد حساب حالة الاشتراك والدفع لمشترك واحد */
export function refreshSubscriberStatus(s: Subscriber, warningDays: number = 3): Subscriber {
  return {
    ...s,
    status: s.status === 'suspended' ? 'suspended' : calculateSubscriptionStatus(s.expiryDate, warningDays),
    paymentStatus: calculatePaymentStatus(s.paidAmount, getAmountDue(s), s.expiryDate),
  };
}

export function getDaysRemaining(expiryDate: string): number {
  if (!expiryDate) return 0;
  return diffDays(todayStr(), expiryDate);
}

// بيانات المنظومة على الجهاز (انظر localDb.ts): قراءة من الذاكرة، والحفظ في IndexedDB
// نميّز بين "لا توجد بيانات محفوظة" (أول تشغيل) و"قائمة فارغة محفوظة عمداً" (بعد المسح)
function loadList<T>(key: string, initial: T[] = []): T[] {
  const v = readLocal<T[]>(key);
  return Array.isArray(v) ? v : initial;
}
export const loadSubscribers = (warningDays: number = 3): Subscriber[] =>
  loadList(LOCAL_KEYS.subscribers, INITIAL_SUBSCRIBERS).map(s => refreshSubscriberStatus(s, warningDays));
export const saveSubscribers = (l: Subscriber[]) => writeLocalIfChanged(LOCAL_KEYS.subscribers, l);
export const loadPayments = (): PaymentRecord[] => loadList(LOCAL_KEYS.payments, INITIAL_PAYMENTS);
export const savePayments = (l: PaymentRecord[]) => writeLocalIfChanged(LOCAL_KEYS.payments, l);
export const loadTickets = (): SupportTicket[] => loadList(LOCAL_KEYS.tickets, INITIAL_TICKETS);
export const saveTickets = (l: SupportTicket[]) => writeLocalIfChanged(LOCAL_KEYS.tickets, l);
export const loadProviders = (): UpstreamProvider[] => loadList(LOCAL_KEYS.providers, INITIAL_PROVIDERS);
export const saveProviders = (l: UpstreamProvider[]) => writeLocalIfChanged(LOCAL_KEYS.providers, l);
export const loadTowers = (): TowerPoint[] => loadList(LOCAL_KEYS.towers, INITIAL_TOWERS);
export const saveTowers = (l: TowerPoint[]) => writeLocalIfChanged(LOCAL_KEYS.towers, l);
export const loadExpenses = (): Expense[] => loadList<Expense>(LOCAL_KEYS.expenses);
export const saveExpenses = (l: Expense[]) => writeLocalIfChanged(LOCAL_KEYS.expenses, l);
export const loadDevices = (): Device[] => loadList<Device>(LOCAL_KEYS.devices);
export const saveDevices = (l: Device[]) => writeLocalIfChanged(LOCAL_KEYS.devices, l);
export const loadLeads = (): Lead[] => loadList<Lead>(LOCAL_KEYS.leads);
export const saveLeads = (l: Lead[]) => writeLocalIfChanged(LOCAL_KEYS.leads, l);
export const loadCashCloses = (): CashClose[] => loadList<CashClose>(LOCAL_KEYS.cashCloses);
export const saveCashCloses = (l: CashClose[]) => writeLocalIfChanged(LOCAL_KEYS.cashCloses, l);

export const loadPayClaims = (): PayClaim[] => loadList<PayClaim>(LOCAL_KEYS.payClaims);
export const savePayClaims = (l: PayClaim[]) => writeLocalIfChanged(LOCAL_KEYS.payClaims, l);

// دمج مع القيم الافتراضية حتى لا تنقص حقول أضيفت لاحقاً
export const loadSettings = (): SystemSettings => ({ ...INITIAL_SETTINGS, ...(readLocal<SystemSettings>(LOCAL_KEYS.settings) || {}) });
export const saveSettings = (settings: SystemSettings) => writeLocalIfChanged(LOCAL_KEYS.settings, settings);

// Storage loader for Active Logged-in Staff User
export function loadActiveStaffUser(): StaffUser {
  try {
    const raw = localStorage.getItem(ACTIVE_USER_KEY);
    if (!raw) return INITIAL_STAFF_USERS[0];
    const parsed: StaffUser = JSON.parse(raw);
    if (!parsed) return INITIAL_STAFF_USERS[0];
    // نسخ قديمة كانت تحفظ كلمة المرور هنا؛ لا نبقيها في المتصفح
    const { password: _pw, ...rest } = parsed;
    return rest as StaffUser;
  } catch (e) {
    return INITIAL_STAFF_USERS[0];
  }
}

export function saveActiveStaffUser(user: StaffUser): void {
  try {
    const { password: _pw, ...rest } = user;
    localStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(rest));
  } catch (e) {
    console.error('Error saving active user:', e);
  }
}

// أرقام وصولات تسلسلية بدون تكرار: REC-2026-00001
export function nextReceiptNumber(payments: PaymentRecord[], date: string = todayStr()): string {
  const prefix = `REC-${date.slice(0, 4)}-`;
  let max = 0;
  payments.forEach(p => {
    if (p.receiptNumber && p.receiptNumber.startsWith(prefix)) {
      const n = parseInt(p.receiptNumber.slice(prefix.length), 10);
      if (!isNaN(n) && n > max) max = n;
    }
  });
  return `${prefix}${String(max + 1).padStart(5, '0')}`;
}

// أرقام تذاكر تسلسلية: TKT-26-0001
export function nextTicketNumber(tickets: SupportTicket[]): string {
  const prefix = `TKT-${new Date().getFullYear().toString().slice(-2)}-`;
  let max = 0;
  tickets.forEach(t => {
    if (t.ticketNumber && t.ticketNumber.startsWith(prefix)) {
      const n = parseInt(t.ticketNumber.slice(prefix.length), 10);
      if (!isNaN(n) && n > max) max = n;
    }
  });
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

/**
 * كلفة الجملة المرتبطة بدفعة:
 * - الوصولات الجديدة تحفظ الكلفة وقت التسجيل (costAmount)
 * - الوصولات القديمة: التجديد/الاشتراك الأولي = كلفة الباقة × عدد الأشهر، وأقساط الديون والإضافات بلا كلفة جديدة
 */
export function getPaymentCost(p: PaymentRecord, subscribers: Subscriber[]): number {
  if (typeof p.costAmount === 'number') return p.costAmount;
  if (p.paymentType !== 'renewal' && p.paymentType !== 'initial') return 0;
  const sub = subscribers.find(s => s.id === p.subscriberId);
  return sub ? sub.costPrice * (p.cycleMonths || 1) : 0;
}

// Format Iraqi currency (e.g. 35,000 د.ع)
export function formatCurrency(amount: number, currency: 'IQD' | 'USD' = 'IQD'): string {
  amount = Number(amount) || 0; // على جهاز الفني لا توجد أسعار
  if (currency === 'USD') {
    return `$${amount.toLocaleString('en-US')}`;
  }
  return `${amount.toLocaleString('en-US')} د.ع`;
}

// Convert Iraqi phone to international WhatsApp link format
export function formatIraqiPhoneForWhatsApp(phone: string): string {
  let cleaned = phone.replace(/[^0-9]/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '964' + cleaned.substring(1);
  } else if (!cleaned.startsWith('964') && cleaned.length === 10) {
    cleaned = '964' + cleaned;
  }
  return cleaned;
}

export function generateWhatsAppLink(phone: string, message: string): string {
  const formattedPhone = formatIraqiPhoneForWhatsApp(phone);
  return `https://wa.me/${formattedPhone}?text=${encodeURIComponent(message)}`;
}

// رسائل الواتساب للمشترك: النصوص قابلة للتعديل من الإعدادات (utils/messageTemplates.ts)
export function getWhatsAppTemplates(sub: Subscriber, settings: SystemSettings, extra: MessageExtra = {}) {
  return {
    expiryReminder: renderMessage('expiry', sub, settings, extra),
    expiredNotice: renderMessage('expired', sub, settings, extra),
    debtReminder: renderMessage('debt', sub, settings, extra),
    credentialsMessage: renderMessage('credentials', sub, settings, extra),
    paymentReceipt: renderMessage('receipt', sub, settings, extra),
  };
}

// Generate Financial & Periodic Reports
export function generatePeriodReport(
  subscribers: Subscriber[],
  payments: PaymentRecord[],
  period: ReportPeriod,
  customStart?: string,
  customEnd?: string
): ReportSummary {
  const now = new Date();
  let start = new Date();
  let end = new Date();
  let periodLabel = 'هذا الشهر';

  if (period === 'this_month') {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
    end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
    periodLabel = `هذا الشهر (${start.toLocaleDateString('ar-IQ', { month: 'long', year: 'numeric' })})`;
  } else if (period === 'last_month') {
    start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
    periodLabel = `الشهر السابق (${start.toLocaleDateString('ar-IQ', { month: 'long', year: 'numeric' })})`;
  } else if (period === 'this_quarter') {
    const currentQ = Math.floor(now.getMonth() / 3);
    start = new Date(now.getFullYear(), currentQ * 3, 1);
    end = new Date(now.getFullYear(), (currentQ + 1) * 3, 0, 23, 59, 59);
    periodLabel = `الربع الحالي (Q${currentQ + 1} - ${now.getFullYear()})`;
  } else if (period === 'last_quarter') {
    const currentQ = Math.floor(now.getMonth() / 3);
    const lastQ = currentQ === 0 ? 3 : currentQ - 1;
    const year = currentQ === 0 ? now.getFullYear() - 1 : now.getFullYear();
    start = new Date(year, lastQ * 3, 1);
    end = new Date(year, (lastQ + 1) * 3, 0, 23, 59, 59);
    periodLabel = `الربع السابق (Q${lastQ + 1} - ${year})`;
  } else if (period === 'this_year') {
    start = new Date(now.getFullYear(), 0, 1);
    end = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
    periodLabel = `العام المالي الحالي (${now.getFullYear()})`;
  } else if (period === 'custom' && customStart && customEnd) {
    start = parseLocalDate(customStart);
    end = parseLocalDate(customEnd);
    periodLabel = `فترة مخصصة من ${customStart} إلى ${customEnd}`;
  }

  const startStr = toLocalDateStr(start);
  const endStr = toLocalDateStr(end);

  const periodPayments = payments.filter(p => p.date >= startStr && p.date <= endStr);
  const totalRevenue = periodPayments.reduce((acc, p) => acc + p.amount, 0);

  const activeUsersCount = subscribers.filter(s => s.status === 'active' || s.status === 'expiring_soon').length;
  const overdueUsers = subscribers.filter(s => s.paymentStatus === 'overdue' || (s.status === 'expired' && getRemainingDebt(s) > 0));
  const overdueUsersCount = overdueUsers.length;
  const overdueTotalAmount = overdueUsers.reduce((acc, s) => acc + getRemainingDebt(s), 0);

  // الكلفة تُحسب لكل دفعة (وليس لكل مشترك)، بدون أي تقدير وهمي
  const totalWholesaleCost = periodPayments.reduce((acc, p) => acc + getPaymentCost(p, subscribers), 0);
  const totalNetProfit = totalRevenue - totalWholesaleCost;

  const DELETED_LABEL = 'غير محدد (مشترك محذوف)';
  const providerMap: Record<string, { revenue: number; cost: number; count: number }> = {};
  const towerMap: Record<string, { userCount: number; revenue: number }> = {};

  subscribers.forEach(s => {
    if (!providerMap[s.upstreamProvider]) providerMap[s.upstreamProvider] = { revenue: 0, cost: 0, count: 0 };
    providerMap[s.upstreamProvider].count += 1;
    const towerKey = (s.towerName || '').trim() || 'بدون برج';
    if (!towerMap[towerKey]) towerMap[towerKey] = { userCount: 0, revenue: 0 };
    towerMap[towerKey].userCount += 1;
  });

  // توزيع كل الدفعات (جميعها وليس أول دفعة فقط) حتى تتطابق المجاميع مع إجمالي الإيرادات
  periodPayments.forEach(p => {
    const sub = subscribers.find(s => s.id === p.subscriberId);
    const provider = p.provider || sub?.upstreamProvider || DELETED_LABEL;
    const tower = (p.towerName || '').trim() || (sub ? (sub.towerName || '').trim() || 'بدون برج' : DELETED_LABEL);
    if (!providerMap[provider]) providerMap[provider] = { revenue: 0, cost: 0, count: 0 };
    providerMap[provider].revenue += p.amount;
    providerMap[provider].cost += getPaymentCost(p, subscribers);
    if (!towerMap[tower]) towerMap[tower] = { userCount: 0, revenue: 0 };
    towerMap[tower].revenue += p.amount;
  });

  const providerBreakdown = Object.entries(providerMap).map(([provider, data]) => ({
    provider,
    revenue: data.revenue,
    cost: data.cost,
    profit: data.revenue - data.cost,
    count: data.count,
  }));

  const towerBreakdown = Object.entries(towerMap).map(([tower, data]) => ({
    tower,
    userCount: data.userCount,
    revenue: data.revenue,
  }));

  return {
    periodLabel,
    startDate: startStr,
    endDate: endStr,
    totalRevenue,
    totalWholesaleCost,
    totalNetProfit,
    totalTransactionsCount: periodPayments.length,
    activeUsersCount,
    overdueUsersCount,
    overdueTotalAmount,
    providerBreakdown,
    towerBreakdown,
  };
}

// Export to Excel (XLSX)
export async function exportSubscribersToExcel(subscribers: Subscriber[], filename = 'مشتركي_الإنترنت.xlsx'): Promise<void> {
  const XLSX = await loadXlsx();
  const data = subscribers.map((s, idx) => ({
    'ت': idx + 1,
    'اسم المشترك': s.name,
    'رقم الهاتف': s.phone,
    'اسم المستخدم (User)': s.username,
    'كلمة المرور (Pass)': s.password || '',
    'المزود الرئيسي': s.upstreamProvider,
    'الباقة': s.planName,
    'كلفة الشراء (الجملة)': s.costPrice,
    'سعر البيع': s.salePrice,
    'الربح الصافي': s.salePrice - s.costPrice,
    'المبلغ المدفوع': s.paidAmount,
    'المستحق للدورة': getAmountDue(s),
    'المتبقي (المتأخر/الدين)': getRemainingDebt(s),
    'تاريخ البدء': s.startDate,
    'تاريخ الانتهاء': s.expiryDate,
    'الأيام المتبقية': getDaysRemaining(s.expiryDate),
    'حالة الاشتراك': s.status === 'active' ? 'نشط' : s.status === 'expiring_soon' ? 'قريب الانتهاء' : s.status === 'expired' ? 'منتهي' : 'معلق',
    'حالة الدفع': s.paymentStatus === 'paid' ? 'مدفوع' : s.paymentStatus === 'pending' ? 'قيد الدفع (جزئي)' : 'متأخر (Overdue)',
    'البرج / النقطة': s.towerName,
    'آي بي': s.ipAddress || '',
    'ماك': s.macAddress || '',
    'العنوان': s.address || '',
    'ملاحظات': s.notes || '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'المشتركين');
  XLSX.writeFile(workbook, filename);
}

// Export Period Report to Excel
export async function exportReportToExcel(report: ReportSummary, filename = 'تقرير_الأرباح_والإيرادات.xlsx'): Promise<void> {
  const XLSX = await loadXlsx();
  const summaryData = [
    { 'البيان': 'الفترة الزمنية', 'القيمة': report.periodLabel },
    { 'البيان': 'من تاريخ', 'القيمة': report.startDate },
    { 'البيان': 'إلى تاريخ', 'القيمة': report.endDate },
    { 'البيان': 'إجمالي الإيرادات المحصلة', 'القيمة': report.totalRevenue },
    { 'البيان': 'إجمالي كلفة المزودين (الجملة)', 'القيمة': report.totalWholesaleCost },
    { 'البيان': 'صافي الأرباح المحققة', 'القيمة': report.totalNetProfit },
    { 'البيان': 'عدد المشتركين النشطين', 'القيمة': report.activeUsersCount },
    { 'البيان': 'عدد الحسابات المتأخرة (Overdue)', 'القيمة': report.overdueUsersCount },
    { 'البيان': 'إجمالي المبالغ المتأخرة بالسوق', 'القيمة': report.overdueTotalAmount },
    { 'البيان': 'عدد عمليات الدفع المسجلة', 'القيمة': report.totalTransactionsCount },
  ];

  const providersData = report.providerBreakdown.map(p => ({
    'المزود الرئيسي': p.provider,
    'عدد المشتركين': p.count,
    'الإيرادات المحصلة': p.revenue,
    'كلفة الجملة': p.cost,
    'صافي الربح': p.profit,
  }));

  const towersData = report.towerBreakdown.map(t => ({
    'البرج / النقطة': t.tower,
    'عدد المشتركين': t.userCount,
    'إجمالي الإيراد': t.revenue,
  }));

  const workbook = XLSX.utils.book_new();
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  const providersSheet = XLSX.utils.json_to_sheet(providersData);
  const towersSheet = XLSX.utils.json_to_sheet(towersData);

  XLSX.utils.book_append_sheet(workbook, summarySheet, 'الملخص العام');
  XLSX.utils.book_append_sheet(workbook, providersSheet, 'حسب المزود');
  XLSX.utils.book_append_sheet(workbook, towersSheet, 'حسب الأبراج');

  XLSX.writeFile(workbook, filename);
}

// Import from Excel file
function formatExcelDate(raw: any, defaultDays = 30): string {
  const fallback = () => {
    const d = new Date();
    d.setDate(d.getDate() + defaultDays);
    return toLocalDateStr(d);
  };
  if (raw === undefined || raw === null || raw === '') return fallback();

  // خلية تاريخ (cellDates: true) تأتي ككائن Date
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return fallback();
    // تقريب لأقرب منتصف ليل محلي لتفادي انزياح اليوم بسبب فروقات التوقيت في SheetJS
    return toLocalDateStr(new Date(raw.getTime() + 12 * 3600 * 1000));
  }
  // رقم تسلسلي لإكسل (مثلاً 45290)
  if (typeof raw === 'number' && raw > 30000 && raw < 70000) {
    const utc = new Date(Math.round((raw - 25569) * 86400 * 1000));
    return `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
  }
  const str = String(raw).trim();
  // DD/MM/YYYY أو DD-MM-YYYY أو DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  // YYYY-MM-DD أو YYYY/MM/DD
  const ymdMatch = str.match(/^(\d{4})[\/\.-](\d{1,2})[\/\.-](\d{1,2})/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
  }
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) return toLocalDateStr(parsed);
  return fallback();
}

/** يرجع أول قيمة موجودة فعلاً (يقبل الصفر، ويتجاهل الفراغ) */
function pickCell(row: any, keys: string[]): any {
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return undefined;
}

function pickText(row: any, keys: string[], fallback = ''): string {
  const v = pickCell(row, keys);
  return v === undefined ? fallback : String(v).trim();
}

function pickNumber(row: any, keys: string[], fallback: number): number {
  const v = pickCell(row, keys);
  if (v === undefined) return fallback;
  const n = Number(String(v).replace(/[,\s]/g, ''));
  return isNaN(n) ? fallback : n;
}

/** إعادة الصفر الأول لأرقام الهواتف العراقية التي حوّلها إكسل إلى رقم (7701234567 → 07701234567) */
function normalizeIraqiPhone(raw: any): string {
  if (raw === undefined || raw === null) return '';
  let p = String(raw).trim().replace(/\s+/g, '');
  if (/^7\d{9}$/.test(p)) p = '0' + p;
  return p;
}

/** مفتاح مقارنة الأسماء: يتجاهل المسافات والهمزات والتاء المربوطة حتى لا يُستورد المشترك مرتين */
export function normalizeNameKey(name: string): string {
  return (name || '')
    .trim()
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u0652ـ]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function parseExcelSubscribers(file: File): Promise<Partial<Subscriber>[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const XLSX = await loadXlsx();
        const buffer = e.target?.result;
        const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
        const firstSheet = workbook.SheetNames[0];
        const sheet = workbook.Sheets[firstSheet];
        const rows = XLSX.utils.sheet_to_json(sheet) as any[];

        const parsed: Partial<Subscriber>[] = rows.map((row, idx) => {
          const ipAddress = pickText(row, ['آي بي', 'الاي بي', 'عنوان IP', 'IP', 'ip', 'IP Address']);
          const macAddress = pickText(row, ['ماك', 'الماك', 'MAC', 'mac', 'MAC Address']);
          const address = pickText(row, ['العنوان', 'المنطقة', 'السكن', 'Address', 'address']);

          return {
            name: pickText(row, ['اسم المشترك', 'الاسم', 'الاسم الكامل', 'Name', 'name', 'Customer'], `مشترك ${idx + 1}`),
            phone: normalizeIraqiPhone(pickCell(row, ['رقم الهاتف', 'الهاتف', 'الموبايل', 'Phone', 'phone', 'Mobile'])),
            username: pickText(row, ['اسم المستخدم (User)', 'اسم المستخدم', 'اليوزر', 'User', 'Username', 'username', 'PPPoE']),
            // لا نضع كلمة مرور افتراضية مكشوفة؛ تبقى فارغة إذا لم تكن في الملف
            password: pickText(row, ['كلمة المرور (Pass)', 'كلمة المرور', 'الباسورد', 'Password', 'password', 'pass']),
            costPrice: pickNumber(row, ['كلفة الشراء (الجملة)', 'كلفة الشراء', 'كلفة المزود', 'سعر الجملة', 'Cost', 'cost'], 24000),
            salePrice: pickNumber(row, ['سعر البيع', 'السعر', 'قيمة الاشتراك', 'الاشتراك', 'Price', 'price'], 35000),
            paidAmount: pickNumber(row, ['المبلغ المدفوع', 'المدفوع', 'الواصل', 'Paid', 'paid'], 0),
            carriedDebt: pickNumber(row, ['دين سابق', 'الدين السابق', 'ديون سابقة', 'Debt', 'debt'], 0),
            upstreamProvider: pickText(row, ['المزود الرئيسي', 'المزود', 'الشركة', 'الوكيل', 'سيرفر', 'Provider', 'provider'], 'إيرثلنك (Earthlink)'),
            planName: pickText(row, ['الباقة', 'نوع الباقة', 'النوع', 'Plan', 'plan'], 'ستاندرد (Standard)'),
            towerName: pickText(row, ['البرج / النقطة', 'البرج', 'السكتر', 'الكابينة', 'Tower', 'tower']),
            ipAddress: ipAddress || undefined,
            macAddress: macAddress || undefined,
            startDate: formatExcelDate(pickCell(row, ['تاريخ البدء', 'تاريخ التفعيل', 'Start Date', 'start_date']), 0),
            expiryDate: formatExcelDate(pickCell(row, ['تاريخ الانتهاء', 'تاريخ التجديد', 'نهاية الاشتراك', 'Expiry Date', 'expiry_date']), 30),
            address: address || undefined,
            notes: pickText(row, ['ملاحظات', 'تفاصيل', 'Notes', 'notes'], 'مستورد من ملف إكسل'),
          };
        });

        resolve(parsed);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}
