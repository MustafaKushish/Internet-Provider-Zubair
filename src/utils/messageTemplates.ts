import type { Subscriber, SupportTicket, SystemSettings } from '../types/isp';
import { formatCurrency, getDaysRemaining, getRemainingDebt } from './storage';
import { digitsOnly, qiAmountDue, qiPayLine, qiPayReady } from './qiPay';
import { portalLink } from './portal';

/**
 * رسائل المشتركين (واتساب) قابلة للتعديل من الإعدادات. دوال صرفة (مختبرة).
 * - المتغيرات بين قوسين معقوفين: {الاسم}، {الباقة} …
 * - السطر الذي يحتوي متغيراً فارغاً (مثلاً لا دين، أو كي كارد غير مفعّل) يُحذف تلقائياً.
 * - النص الأصلي في DEFAULT_TEMPLATES؛ الإعدادات تحفظ فقط ما غيّره المدير.
 */
export type TemplateKey = 'expiry' | 'expired' | 'debt' | 'installment' | 'receipt' | 'credentials' | 'qiPay' | 'feedback' | 'ticket';
export type MessageTemplates = Partial<Record<TemplateKey, string>>;

export const DEFAULT_TEMPLATES: Record<TemplateKey, string> = {
  expiry: `مرحباً {الاسم} 🌹
نذكّرك بأن اشتراكك في {الشبكة} (باقة {الباقة}) ينتهي {الأيام}، بتاريخ {تاريخ_الانتهاء}.
مبلغ التجديد: {سعر_التجديد}
متبقٍ من الدورة الحالية: {الدين}
جدّد الآن لتبقى متصلاً بلا انقطاع.
{كي_كارد}
تفاصيل حسابك والدفع: {رابط_الحساب}

{التذييل}`,
  expired: `مرحباً {الاسم}
انتهى اشتراكك في {الشبكة} (باقة {الباقة}) بتاريخ {تاريخ_الانتهاء}.
المبلغ المطلوب للتجديد: {المبلغ_المطلوب}
سدّد الآن ونعيد تفعيل الخدمة فوراً ✅
{كي_كارد}
تفاصيل حسابك والدفع: {رابط_الحساب}

{التذييل}`,
  debt: `السلام عليكم {الاسم} 🌺
نود تذكيرك بمبلغ متبقٍ على اشتراكك في {الشبكة}.
المبلغ المتبقي: {الدين}
نذكّرك بوعدك بالتسديد بتاريخ {موعد_الوعد}.
يمكنك التسديد على دفعات، ونكتفي الآن بـ {الدفعة_المقترحة}.
نرجو التسديد في أقرب وقت لتجنب إيقاف الخدمة.
{كي_كارد}
تفاصيل حسابك والدفع: {رابط_الحساب}

مع التقدير،
{الشبكة} - {هاتف_الدعم}`,
  installment: `مرحباً {الاسم} 🌹
نذكّرك بقسط الاتفاق على الدين السابق لدى {الشبكة}:
• القسط المستحق: {القسط}
• موعده: {موعد_القسط}
• المسدد حتى الآن: {المسدد} من {إجمالي_الاتفاق} ({الأقساط_المسددة} من {عدد_الأقساط} أقساط)
• المتبقي: {المتبقي}
شكراً لالتزامك 🙏
{كي_كارد}

{التذييل}`,
  receipt: `🧾 وصل استلام من {الشبكة}
مرحباً {الاسم}، استلمنا منك {المدفوع} وشكراً لك.
الباقة: {الباقة}
صالح لغاية: {تاريخ_الانتهاء}
المتبقي بذمتك: {المتبقي_بعد_الدفع}
تفاصيل حسابك: {رابط_الحساب}

{التذييل}`,
  credentials: `مرحباً {الاسم} 🔐
بيانات الدخول لاشتراكك في {الشبكة}:
▫️ اسم المستخدم: {اليوزر}
▫️ كلمة المرور: {كلمة_المرور}
▫️ الباقة: {الباقة}
▫️ صالح لغاية: {تاريخ_الانتهاء}
▫️ البرج: {البرج}
احتفظ بهذه البيانات ولا تشاركها مع أحد.

{التذييل}`,
  qiPay: `مرحباً {الاسم} 🌹
المبلغ المطلوب: {المبلغ_للتحويل}
رقم الاستلام (سوبر كي): {رقم_الاستلام}
الاسم: {اسم_البطاقة}
اكتب في الملاحظة: {اليوزر}
بعد التحويل أرسل لنا صورة الإيصال ليتم التفعيل فوراً.

{الشبكة}`,
  feedback: `مرحباً {الاسم} 🌹
{سبب_التقييم}
كيف تقيّم خدمتنا؟ أرسل لنا رقماً واحداً فقط:
5 ⭐⭐⭐⭐⭐ ممتاز
4 ⭐⭐⭐⭐ جيد جداً
3 ⭐⭐⭐ جيد
2 ⭐⭐ مقبول
1 ⭐ سيئ
رأيك يساعدنا على خدمتك بشكل أفضل 🙏

{الشبكة}`,
  ticket: `مرحباً {الاسم} 🛠️
بخصوص بلاغك: {عنوان_البلاغ}
الحالة: {حالة_البلاغ}
المسؤول: {الفني}
ملاحظات الحل: {ملاحظات_الحل}

شكراً لصبركم معنا!`,
};

export const TEMPLATE_META: Record<TemplateKey, { label: string; hint: string; vars: string[] }> = {
  expiry: { label: 'تذكير قبل انتهاء الاشتراك', hint: 'يُرسل قبل الانتهاء بأيام (صفحة التذكيرات، زر واتساب).', vars: ['رابط_الحساب', 'الاسم', 'الشبكة', 'الباقة', 'الأيام', 'تاريخ_الانتهاء', 'سعر_التجديد', 'الدين', 'كي_كارد', 'التذييل'] },
  expired: { label: 'الاشتراك انتهى', hint: 'لمن انتهى اشتراكه.', vars: ['رابط_الحساب', 'الاسم', 'الشبكة', 'الباقة', 'تاريخ_الانتهاء', 'المبلغ_المطلوب', 'كي_كارد', 'التذييل'] },
  debt: { label: 'تذكير بالدين', hint: 'صفحة الديون وزر واتساب. سطرا الوعد والدفعة المقترحة يظهران فقط عند الحاجة.', vars: ['رابط_الحساب', 'الاسم', 'الشبكة', 'الدين', 'موعد_الوعد', 'الدفعة_المقترحة', 'كي_كارد', 'هاتف_الدعم', 'التذييل'] },
  installment: { label: 'تذكير بقسط', hint: 'لمن عنده خطة تقسيط بدل تذكير الدين.', vars: ['رابط_الحساب', 'الاسم', 'الشبكة', 'القسط', 'موعد_القسط', 'المسدد', 'إجمالي_الاتفاق', 'الأقساط_المسددة', 'عدد_الأقساط', 'المتبقي', 'كي_كارد', 'التذييل'] },
  receipt: { label: 'وصل الدفع بالواتساب', hint: 'بعد التجديد عند اختيار «إرسال الوصل بالواتساب».', vars: ['رابط_الحساب', 'الاسم', 'الشبكة', 'المدفوع', 'الباقة', 'تاريخ_الانتهاء', 'المتبقي_بعد_الدفع', 'هاتف_الدعم', 'التذييل'] },
  credentials: { label: 'بيانات الدخول', hint: 'اسم المستخدم وكلمة المرور.', vars: ['الاسم', 'الشبكة', 'اليوزر', 'كلمة_المرور', 'الباقة', 'تاريخ_الانتهاء', 'البرج', 'التذييل'] },
  feedback: { label: 'طلب تقييم الخدمة', hint: 'بعد حل عطل أو تركيب جديد: المشترك يرد برقم من 1 إلى 5.', vars: ['الاسم', 'الشبكة', 'سبب_التقييم', 'هاتف_الدعم', 'التذييل'] },
  ticket: { label: 'حالة بلاغ العطل', hint: 'زر الواتساب في البلاغات. سطرا المسؤول وملاحظات الحل يظهران فقط إذا كُتبا.', vars: ['الاسم', 'عنوان_البلاغ', 'حالة_البلاغ', 'الفني', 'ملاحظات_الحل', 'الشبكة', 'هاتف_الدعم', 'التذييل'] },
  qiPay: { label: 'تفاصيل التحويل بكي كارد', hint: 'زر الواتساب في نافذة «ادفع بكي كارد».', vars: ['الاسم', 'المبلغ_للتحويل', 'رقم_الاستلام', 'اسم_البطاقة', 'اليوزر', 'الشبكة', 'هاتف_الدعم'] },
};

export const TEMPLATE_KEYS = Object.keys(DEFAULT_TEMPLATES) as TemplateKey[];

/** «اليوم» / «غداً» / «خلال يومين» / «خلال 5 أيام» / «خلال 12 يوماً» */
export function daysPhraseAr(days: number): string {
  if (days <= 0) return 'اليوم';
  if (days === 1) return 'غداً';
  if (days === 2) return 'خلال يومين';
  return days <= 10 ? `خلال ${days} أيام` : `خلال ${days} يوماً`;
}

/** يملأ المتغيرات؛ السطر الذي فيه متغير فارغ يُحذف؛ متغير غير معروف يبقى كما هو ليلاحظه المدير */
export function renderTemplate(template: string, vars: Record<string, string>): string {
  const lines: string[] = [];
  for (const line of template.replace(/\r\n/g, '\n').split('\n')) {
    let emptyVar = false;
    const filled = line.replace(/\{([^{}\n]+)\}/g, (m, k: string) => {
      const key = k.trim();
      if (!(key in vars)) return m;
      const v = vars[key];
      if (!v) emptyVar = true;
      return v;
    });
    if (!emptyVar) lines.push(filled);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export type TicketMessageInfo = Pick<SupportTicket, 'title' | 'status' | 'technicianName' | 'resolutionNotes'>;

const TICKET_STATUS_TEXT: Record<SupportTicket['status'], string> = {
  open: 'تم استلام البلاغ وسيتم الفحص فوراً 📌',
  in_progress: 'فريق الدعم الفني يتابع البلاغ حالياً ⏳',
  resolved: 'تم حل المشكلة بنجاح والخدمة تعمل الآن ✅',
  closed: 'تم إغلاق البلاغ 🔒',
};

export interface MessageExtra {
  /** رسالة يرسلها الفني: الأسطر التي فيها مبلغ تُحذف */
  hideMoney?: boolean;
  /** المبلغ المدفوع في هذا الوصل */
  paid?: number;
  brokenPromise?: string | null;
  suggested?: number;
  /** سطر سبب طلب التقييم (عطل أو تركيب) */
  feedbackReason?: string;
  ticket?: TicketMessageInfo;
  installment?: { nextAmount: number; nextDate: string | null; paid: number; total: number; paidCount: number; count: number; remaining: number };
}

const MONEY_VARS = ['سعر_التجديد', 'الدين', 'المبلغ_المطلوب', 'الدفعة_المقترحة', 'المدفوع', 'المتبقي_بعد_الدفع', 'المبلغ_للتحويل', 'القسط', 'المسدد', 'إجمالي_الاتفاق', 'المتبقي'];

export function messageVars(sub: Subscriber, s: SystemSettings, x: MessageExtra = {}): Record<string, string> {
  const fmt = (n: number) => formatCurrency(n, s.currency);
  const debt = getRemainingDebt(sub);
  const q = qiPayReady(s) ? s.qiPay : null;
  const inst = x.installment;
  const vars: Record<string, string> = {
    'الاسم': sub.name,
    'الشبكة': s.ispName,
    'الباقة': sub.planName,
    'الأيام': daysPhraseAr(getDaysRemaining(sub.expiryDate)),
    'تاريخ_الانتهاء': sub.expiryDate,
    'سعر_التجديد': fmt(sub.salePrice),
    'الدين': debt > 0 ? fmt(debt) : '',
    'المبلغ_المطلوب': fmt(sub.salePrice + debt),
    'موعد_الوعد': x.brokenPromise || '',
    'الدفعة_المقترحة': x.suggested && x.suggested < debt ? fmt(x.suggested) : '',
    'المدفوع': fmt(x.paid ?? sub.paidAmount ?? 0),
    'المتبقي_بعد_الدفع': debt > 0 ? fmt(debt) : 'لا شيء (خالص) ✅',
    'اليوزر': sub.username,
    'كلمة_المرور': sub.password || '',
    'البرج': sub.towerName || '',
    'هاتف_الدعم': s.contactPhone || '',
    'التذييل': s.whatsappFooter || '',
    'كي_كارد': qiPayLine(s, sub),
    'رابط_الحساب': portalLink(sub.id),
    'المبلغ_للتحويل': fmt(qiAmountDue(sub)),
    'رقم_الاستلام': q ? digitsOnly(q.receiveNumber) : '',
    // اسم قديم في نصوص معدّلة سابقاً: يُعرض رقم الاستلام
    'رقم_البطاقة': q ? digitsOnly(q.receiveNumber) : '',
    'اسم_البطاقة': q ? q.holder.trim() : '',
    'سبب_التقييم': x.feedbackReason || '',
    'عنوان_البلاغ': x.ticket?.title || '',
    'حالة_البلاغ': x.ticket ? TICKET_STATUS_TEXT[x.ticket.status] : '',
    'الفني': x.ticket?.technicianName || '',
    'ملاحظات_الحل': x.ticket?.resolutionNotes || '',
    'القسط': inst ? fmt(inst.nextAmount) : '',
    'موعد_القسط': inst?.nextDate || '',
    'المسدد': inst ? fmt(inst.paid) : '',
    'إجمالي_الاتفاق': inst ? fmt(inst.total) : '',
    'الأقساط_المسددة': inst ? String(inst.paidCount) : '',
    'عدد_الأقساط': inst ? String(inst.count) : '',
    'المتبقي': inst ? fmt(inst.remaining) : '',
  };
  if (x.hideMoney) for (const k of MONEY_VARS) vars[k] = '';
  return vars;
}

export const templateText = (key: TemplateKey, s: Pick<SystemSettings, 'messageTemplates'>) =>
  s.messageTemplates?.[key]?.trim() ? s.messageTemplates[key]! : DEFAULT_TEMPLATES[key];

export function renderMessage(key: TemplateKey, sub: Subscriber, s: SystemSettings, x: MessageExtra = {}): string {
  return renderTemplate(templateText(key, s), messageVars(sub, s, x));
}

/** متغيرات في النص غير معروفة لهذه الرسالة (للتنبيه في الإعدادات) */
export const ALL_VARS = new Set([...Object.values(TEMPLATE_META).flatMap(m => m.vars), 'رقم_البطاقة']);
export function unknownVars(text: string): string[] {
  const allowed = ALL_VARS;
  const found = [...text.matchAll(/\{([^{}\n]+)\}/g)].map(m => m[1].trim());
  return [...new Set(found.filter(v => !allowed.has(v)))];
}
