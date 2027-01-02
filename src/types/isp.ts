export type PaymentStatus = 'paid' | 'pending' | 'overdue';
export type SubscriptionStatus = 'active' | 'expiring_soon' | 'expired' | 'suspended';
export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type IssueType =
  | 'connection_problem'   // انقطاع الاتصال
  | 'billing_dispute'      // نزاع مالي أو مشكلة بالاشتراك
  | 'slow_speed'           // بطء في السرعة
  | 'router_config'        // إعدادات الراوتر
  | 'nanostation_signal'   // ضعف إشارة النانو
  | 'cable_fiber_cut'      // قطع كيبل أو فايبر
  | 'other';               // أخرى

export interface Subscriber {
  id: string;
  name: string;
  phone: string;
  username: string;
  password?: string;
  upstreamProvider: string;
  planName: string;
  costPrice: number;      // سعر الشراء من المزود (كلفة الجملة) بالدينار العراقي
  salePrice: number;      // سعر البيع للمشترك (رسوم الاشتراك)
  paidAmount: number;     // المبلغ المسدد في هذه الدورة
  startDate: string;      // YYYY-MM-DD
  expiryDate: string;     // YYYY-MM-DD
  status: SubscriptionStatus;
  paymentStatus: PaymentStatus;
  ipAddress?: string;
  macAddress?: string;
  towerName: string;      // البرج / السكتر / الكابينة
  address?: string;
  notes?: string;
  createdAt: string;
  lastPaymentDate?: string;
  cycleDiscount?: number;  // خصم عرض في الدورة الحالية (يُطرح من المستحق؛ الأشهر المجانية داخلة في cycleMonths)
  cyclePromotionId?: string;
  renewedOn?: string;      // تاريخ آخر تجديد (للتحقق من العرض على الخادم)
  referredBy?: string;     // معرّف المشترك الذي دعاه (دعوة الأصدقاء)
  referralRewarded?: boolean; // هل حصل الداعي على مكافأته عن هذا المشترك
  noMarketing?: boolean;   // لا يرغب برسائل العروض
  installFeedback?: Feedback; // تقييم المشترك للتركيب (1–5 نجوم بالواتساب)
  switchedFrom?: string;   // انتقل إلينا من شبكة أخرى (اسمها إن عُرف، أو «شبكة أخرى»)
  promiseDate?: string;    // وعد المشترك بالتسديد في هذا التاريخ (صفحة الديون)
  promiseSetAt?: string;   // تاريخ تسجيل الوعد: أي دفعة بعده تعني أنه وفى
  cycleMonths?: number;    // عدد أشهر الدورة الحالية (افتراضياً 1)
  carriedDebt?: number;    // دين سابق مُرحَّل من الدورات السابقة
  currentCycleId?: string; // معرّف الدورة الحالية لربط الوصولات بها
  debtLog?: DebtAdjustment[]; // سجل تعديلات/إعفاءات الدين اليدوية (للمدير فقط)
  installmentPlan?: InstallmentPlan; // خطة تقسيط الدين القديم (ينشئها المدير فقط)
  cashReceived?: string;   // اسم الفني الذي استلم الدفعة الأولى نقداً (للرفع فقط: الخادم يحوّلها إلى وصل)
  source?: 'import';       // أُضيف من ملف إكسل (لا يُحسب كمشترك جديد في التقارير)
  lat?: number;            // موقع المشترك (للخريطة والملاحة)
  lng?: number;
  archived?: boolean;      // مشترك غادر: خارج القوائم والإحصائيات والتذكيرات (المدير فقط)
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
  pendingPrice?: { salePrice: number; costPrice: number; from: string; by: string }; // سعر جديد يُطبَّق عند التجديد القادم
}

/** خطة تقسيط دين: أقساط شهرية متساوية تبدأ من تاريخ أول قسط */
export interface InstallmentPlan {
  id: string;
  total: number;       // الدين المقسّط وقت إنشاء الخطة
  count: number;       // عدد الأقساط
  amount: number;      // قيمة القسط (الأخير قد يكون أقل)
  startDate: string;   // تاريخ أول قسط YYYY-MM-DD
  createdAt: string;
  createdBy: string;
  note?: string;
}

/** تعديل يدوي على دين مشترك (يقوم به المدير فقط) */
export interface DebtAdjustment {
  at: string;          // تاريخ ووقت التعديل ISO
  by: string;          // اسم المدير
  from: number;        // الدين قبل التعديل
  to: number;          // الدين بعد التعديل
  reason: string;
}

export interface PaymentRecord {
  id: string;
  receiptNumber: string;
  subscriberId: string;
  subscriberName: string;
  amount: number;
  date: string;
  paymentMethod: 'cash' | 'zain_cash' | 'qi_card' | 'transfer';
  paymentType: 'renewal' | 'debt_installment' | 'initial' | 'addon';
  cycleMonths?: number;
  notes?: string;
  collectedBy?: string;
  remainingBalanceAfter?: number;
  costAmount?: number;     // كلفة الجملة المرتبطة بهذه الدفعة وقت تسجيلها
  provider?: string;       // المزود وقت الدفع (للتقارير حتى لو حُذف المشترك)
  towerName?: string;      // البرج وقت الدفع
  cycleId?: string;        // الدورة التي يتبع لها الوصل
  lateDays?: number;       // عند التجديد: كم يوماً كان الاشتراك منتهياً (لحساب المسترجعين)
  promotionId?: string;    // العرض المطبَّق على هذا التجديد
  promotionName?: string;
  discount?: number;       // قيمة الخصم/الأشهر المجانية بالدينار
  freeMonths?: number;
  extraCharge?: number;    // مبلغ إضافي أُضيف على الحساب مع التجديد (راوتر، كيبل…)
  extraChargeNote?: string;
  bonusDays?: number;      // أيام مكافأة دعوة الأصدقاء
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  subscriberId: string;
  subscriberName: string;
  phone: string;
  towerName?: string;
  issueType: IssueType;
  title: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  technicianName?: string;
  createdAt: string;
  resolvedAt?: string;
  resolutionNotes?: string;
  reportedBy?: 'user' | 'support_staff';
  feedback?: Feedback;     // تقييم المشترك بعد حل العطل
}

/** تقييم المشترك: طُلب بالواتساب (sentAt) وسجّل الموظف رده (stars 1–5) */
export interface Feedback {
  sentAt?: string;   // YYYY-MM-DD
  stars?: number;    // 1..5
  at?: string;       // تاريخ تسجيل الرد
  by?: string;
}

export interface ProviderPlan {
  id: string;
  name: string;
  defaultCost: number;
  defaultSalePrice: number;
  speed?: string;
}

export interface UpstreamProvider {
  id: string;
  name: string;
  contact?: string;
  plans: ProviderPlan[];
}

export interface TowerPoint {
  id: string;
  name: string;
  location?: string;
  notes?: string;
  ipRange?: string;
  lat?: number;
  lng?: number;
  capacity?: number;    // أقصى عدد مشتركين يتحمله البرج (لنسبة الحمل)
  monitorHost?: string; // عنوان IP محلي لجهاز البرج: تطبيق ويندوز في المحل يفحصه ويبلّغ عند التوقف
  maintenance?: MaintenanceTask[]; // خطة صيانة دورية (مولد، بطارية، سكتر…)
}

export type MaintenanceKind = 'generator' | 'battery' | 'sector' | 'cleaning' | 'other';
/** مهمة صيانة دورية: تتكرر كل everyDays يوماً بعد آخر تنفيذ */
export interface MaintenanceTask {
  id: string;
  kind: MaintenanceKind;
  label?: string;
  everyDays: number;
  lastDone?: string;  // YYYY-MM-DD
  lastBy?: string;
}

/** استلام الصندوق مساءً: ما يجب أن يسلّمه الموظف نقداً (من الوصولات) مقابل ما سُلّم فعلاً */
export interface CashClose {
  id: string;
  date: string;        // YYYY-MM-DD
  staffName: string;   // من قبض المبالغ
  expected: number;    // النقد المطلوب حسب الوصولات (بعد المصاريف)
  counted: number;     // ما استُلم فعلاً
  note?: string;
  closedBy: string;
  createdAt: string;
}

/** «دفعت» من صفحة المشترك: بلاغ ينتظر تأكيد المكتب. المال يُسجَّل بوصل فقط (معرّفه `claimReceiptId`) */
export interface PayClaim {
  id: string;
  subscriberId: string;
  subscriberName: string;
  amount: number;
  note?: string;       // اسم صاحب الحساب الذي حوّل
  date: string;        // YYYY-MM-DD بتوقيت بغداد
  createdAt: string;
  status: 'open' | 'confirmed' | 'already' | 'rejected';
  handledBy?: string;
  handledAt?: string;
}

/** جهاز (راوتر، أنتين…): في المخزن أو عند مشترك (إعارة أو بيع) */
export type DeviceKind = 'router' | 'antenna' | 'switch' | 'other';
export type DeviceStatus = 'stock' | 'installed' | 'faulty';
export interface Device {
  id: string;
  kind: DeviceKind;
  model: string;
  serial?: string;
  mac?: string;
  status: DeviceStatus;
  ownership?: 'loan' | 'sold';   // عند المشترك: إعارة (يُسترجع عند الإلغاء) أو بيع
  subscriberId?: string;
  subscriberName?: string;
  cost?: number;
  note?: string;
  installedAt?: string;
  updatedAt: string;
}

/** مهتم بالاشتراك (طلب جديد) حتى التركيب */
export type LeadStatus = 'new' | 'contacted' | 'scheduled' | 'installed' | 'lost';
export interface Lead {
  id: string;
  name: string;
  phone: string;
  area?: string;
  towerName?: string;
  source?: string;
  status: LeadStatus;
  noCoverage?: boolean;   // تغطيتنا لا تصل إليه: يُحسب في «أين البرج القادم؟» حتى لو أُغلق
  appointment?: string;   // YYYY-MM-DD
  note?: string;
  lat?: number;
  lng?: number;
  createdAt: string;
  createdBy?: string;
  updatedAt?: string;
}

/** مصروف تشغيلي (إيجار برج، مولد، رواتب…) لحساب صافي الربح الحقيقي */
export type ExpenseCategory = 'rent' | 'generator' | 'electricity' | 'maintenance' | 'equipment' | 'salaries' | 'bandwidth' | 'marketing' | 'transport' | 'other';

export interface Expense {
  id: string;
  date: string;              // YYYY-MM-DD
  amount: number;
  category: ExpenseCategory;
  towerName?: string;        // اختياري: لربط المصروف ببرج (فارغ = مصروف عام)
  note?: string;
  paidBy?: string;           // من دفعه من الصندوق (لتسليم الصندوق اليومي)
  recurring?: boolean;       // مصروف شهري ثابت يُنسخ للشهر التالي بضغطة
  createdBy?: string;
  createdAt: string;
}

export interface SystemSettings {
  ispName: string;
  agentName: string;
  contactPhone: string;
  address: string;
  currency: 'IQD' | 'USD';
  warningDaysBeforeExpiry: number;
  whatsappFooter: string;
  advisorProvider?: 'auto' | 'gemini' | 'workers' | 'claude'; // محرك المستشار الذكي
  monthlyTarget?: number;  // هدف التحصيل الشهري (لوحة المؤشرات)
  adSpend?: Record<string, number>; // كلفة الإعلانات لكل شهر YYYY-MM (كلفة المشترك الجديد في اللوحة)
  advisorNotes?: string;   // «معلومات عملي» للمستشار: كلف، منافسون، سعة الأبراج، أهداف (بدون بيانات شخصية)
  promotions?: Promotion[];      // العروض (يديرها المدير)
  marketingPlan?: PlanItem[];    // خطة التسويق (يديرها المدير، يقرؤها المكتب)
  referralRewardDays?: number;   // أيام مجانية للداعي عن كل مشترك جديد يدفع
  marketingDailyLimit?: number;  // حد رسائل العروض يومياً (حماية رقم الواتساب)
  qiPay?: QiPaySettings;
  /** نصوص رسائل المشتركين المعدّلة (الباقي من النص الأصلي في utils/messageTemplates.ts) */
  messageTemplates?: Partial<Record<'expiry' | 'expired' | 'debt' | 'installment' | 'receipt' | 'credentials' | 'qiPay' | 'feedback' | 'ticket', string>>;         // استلام التحويلات على بطاقة كي كارد (رقم + QR فقط، أبداً لا CVV ولا تاريخ انتهاء)
}

/** بيانات استلام التحويل: ما يحتاجه المرسل فقط */
export interface QiPaySettings {
  enabled: boolean;
  receiveNumber: string; // رقم الاستلام في سوبر كي (المحفظة)، أرقام فقط
  cardNumber?: string;   // قديم: رقم البطاقة (16 رقماً)، لم يعد يُستعمل
  holder: string;      // الاسم على البطاقة
  qrText?: string;     // محتوى رمز الاستلام من Super Qi (يُرسم منه QR حاد)؛ الأفضل
  qr?: string;         // بديل قديم: صورة QR (PNG أبيض وأسود مصغّر، data URL) إن تعذّرت قراءة المحتوى
}

import type { Promotion } from '../../shared/promotions';

/** بند في خطة التسويق: فكرة من المكتبة (أو مخصصة) بتاريخ بدء وانتهاء */
export interface PlanItem {
  id: string;
  ideaId: string;            // معرّف الفكرة في المكتبة، أو 'custom'
  title: string;
  startDate: string;         // YYYY-MM-DD
  endDate?: string;
  note?: string;
  promotionId?: string;      // العرض الذي أنشأته الخطة تلقائياً لهذا البند
  segment?: 'lost' | 'loyal' | 'upgrade' | 'tower'; // للحملات: الفئة المستهدفة
  skipped?: boolean;         // قرّر المدير عدم تنفيذه
  templateKey?: string;      // من الخطة الجاهزة (يمنع إضافتها مرتين)
  createdAt: string;
}
export type { Promotion } from '../../shared/promotions';

export type ReportPeriod = 'this_month' | 'last_month' | 'this_quarter' | 'last_quarter' | 'this_year' | 'custom';

export interface ReportSummary {
  periodLabel: string;
  startDate: string;
  endDate: string;
  totalRevenue: number;         // إجمالي الإيرادات المحصلة
  totalWholesaleCost: number;   // إجمالي كلفة المزودين
  totalNetProfit: number;       // صافي الأرباح
  totalTransactionsCount: number;
  activeUsersCount: number;     // عدد المشتركين النشطين
  overdueUsersCount: number;    // عدد الحسابات المتأخرة (Overdue)
  overdueTotalAmount: number;   // إجمالي المبالغ المتأخرة
  providerBreakdown: { provider: string; revenue: number; cost: number; profit: number; count: number }[];
  towerBreakdown: { tower: string; userCount: number; revenue: number }[];
}

export type { Role as UserRole } from '../../shared/access';
import type { Role as UserRole } from '../../shared/access';

export interface StaffUser {
  id: string;
  name: string;
  username: string;
  password?: string;      // تُستخدم فقط عند إرسال كلمة مرور جديدة للخادم، ولا تُحفظ في المتصفح
  role: UserRole;
  phone?: string;
  isActive: boolean;
  createdAt: string;
  lastLogin?: string;
  mustChangePassword?: boolean; // إجبار تغيير كلمة المرور عند أول دخول
  twoFactor?: boolean;          // الدخول بخطوتين مفعّل (من الخادم، للعرض فقط)
}

