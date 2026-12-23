/**
 * نسخة الفني من البيانات: بلا أي مبلغ. الخادم يحذف الحقول المالية قبل الإرسال (redact)، ويعيدها من
 * النسخة المحفوظة عند الاستلام (keepProtected)، فلا يستطيع جهاز الفني كشف مبلغ أو تغييره أو مسحه.
 * دوال صرفة يستعملها التطبيق والخادم. لا تستورد هنا شيئاً من src أو worker.
 */
import { COLLECTION_RULES, OFFICE_ROLES, type Collection, type Role } from './access';
import { bestNewCustomerOffer, type Promotion } from './promotions';

/** full = المكتب، tech = الفني (بلا مبالغ) */
export type DataView = 'full' | 'tech';
export const viewOf = (role: Role): DataView => (OFFICE_ROLES.includes(role) ? 'full' : 'tech');

const SUB_HIDDEN = ['costPrice', 'salePrice', 'paidAmount', 'carriedDebt', 'cycleDiscount', 'cyclePromotionId', 'debtLog',
  'installmentPlan', 'pendingPrice', 'promiseDate', 'promiseSetAt', 'lastPaymentDate'];
/** يراها الفني ولا يغيّرها: مدة الاشتراك (التجديد للمكتب) والأرشفة ومكافأة الدعوة */
const SUB_FIXED = ['currentCycleId', 'cycleMonths', 'renewedOn', 'startDate', 'expiryDate', 'referralRewarded',
  'archived', 'archivedAt', 'archivedBy', 'archiveReason'];
const PLAN_HIDDEN = ['defaultCost', 'defaultSalePrice'];

const HIDDEN: Partial<Record<Collection, string[]>> = {
  subscribers: SUB_HIDDEN,
  devices: ['cost'],
  settings: ['adSpend', 'monthlyTarget', 'advisorNotes', 'promotions', 'marketingPlan'],
};
const PROTECTED: Partial<Record<Collection, string[]>> = { ...HIDDEN, subscribers: [...SUB_HIDDEN, ...SUB_FIXED] };

const omit = (o: any, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
/** مقارنة لا تتأثر بترتيب المفاتيح (نسخة الظل على الجهاز مرتبة أبجدياً) */
const norm = (_k: string, v: any) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null, norm) === JSON.stringify(b ?? null, norm);

/** السجل كما يراه الفني */
export function redact<T>(collection: Collection, data: T): T {
  const d = data as any;
  if (!d || typeof d !== 'object') return data;
  if (collection === 'providers') {
    return Array.isArray(d.plans) ? { ...d, plans: d.plans.map((p: any) => (p && typeof p === 'object' ? omit(p, PLAN_HIDDEN) : p)) } : data;
  }
  const keys = HIDDEN[collection];
  return keys ? omit(d, keys) as T : data;
}

/** تعديل جاء من نسخة بلا مبالغ: الحقول المحمية تؤخذ دائماً من النسخة الكاملة المحفوظة */
export function keepProtected<T>(collection: Collection, stored: any, incoming: T): T {
  if (!stored || !incoming) return incoming;
  if (collection === 'providers') {
    const old = new Map<string, any>((stored.plans || []).map((p: any) => [p?.id, p]));
    return { ...incoming, plans: ((incoming as any).plans || []).map((p: any) => ({ ...p, ...pick(old.get(p?.id), PLAN_HIDDEN) })) };
  }
  const keys = PROTECTED[collection];
  if (!keys) return incoming;
  const out: any = { ...omit(incoming, keys), ...pick(stored, keys) };
  if (collection === 'subscribers') {
    // على جهاز الفني: مشترك جديد لم يُرفع بعد يبقى عليه أن المبلغ استُلم. نسخة الخادم لا تحمل هذا الحقل أبداً
    if (!stored.cashReceived) delete out.cashReceived;
    // جدّد المكتب الاشتراك بعد آخر مزامنة للفني: الباقة أيضاً من نسخة المكتب
    if (((incoming as any).currentCycleId || '') !== (stored.currentCycleId || '')) {
      out.planName = stored.planName;
      out.upstreamProvider = stored.upstreamProvider;
    }
  }
  return out;
}
const pick = (o: any, keys: string[]) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]));

const trimmed = (v: unknown) => String(v ?? '').trim();
/** هل يحتاج التعديل سعر الباقة من قائمة المزودين؟ */
export const planChanged = (a: any, b: any) =>
  trimmed(a?.planName) !== trimmed(b?.planName) || trimmed(a?.upstreamProvider) !== trimmed(b?.upstreamProvider);

export interface PriceBook { providers: any[]; promotions: Promotion[] }
function planPrice(book: PriceBook, sub: any): { cost: number; sale: number } | null {
  const plan = book.providers.find(p => trimmed(p?.name) === trimmed(sub.upstreamProvider))?.plans
    ?.find((p: any) => trimmed(p?.name) === trimmed(sub.planName));
  return plan ? { cost: Number(plan.defaultCost) || 0, sale: Number(plan.defaultSalePrice) || 0 } : null;
}

/** الفني غيّر باقة مشترك: السعر الجديد من قائمة الباقات (كما كان النموذج يفعل) */
export function repriceForPlan(stored: any, next: any, book: PriceBook): any {
  if (!planChanged(stored, next)) return next;
  const price = planPrice(book, next);
  return price ? { ...next, costPrice: price.cost, salePrice: price.sale } : next;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function plusOneMonth(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * مشترك جديد سجّله الفني (بلا أسعار): السعر وعرض المشتركين الجدد من الخادم، والمدة شهر واحد.
 * received = مجموع وصولاته الموجودة فعلاً (نسخ قديمة من التطبيق كانت ترسل وصلاً). cash = وصل المبلغ الذي
 * استلمه الفني نقداً (cashReceived = اسمه)، وإلا يبقى الاشتراك مفتوحاً حتى يسجله المكتب. التاريخ = يوم التسجيل
 * عند المشترك (createdAt) لا يوم الرفع، لأن الفني قد يكون بلا إنترنت.
 */
export function priceNewSubscriber(incoming: any, book: PriceBook, received: number, now: string): { sub: any; cash: { amount: number; by: string; date: string } | null } {
  const { cashReceived, ...rest } = omit(incoming, SUB_HIDDEN) as any;
  const today = DATE.test(rest.createdAt) && rest.createdAt <= now ? rest.createdAt : now;
  const price = planPrice(book, rest) || { cost: 0, sale: 0 };
  const offer = bestNewCustomerOffer(book.promotions, { planName: trimmed(rest.planName), salePrice: price.sale, today });
  const startDate = DATE.test(rest.startDate) ? rest.startDate : today;
  const limit = plusOneMonth(startDate);
  const due = Math.max(0, price.sale - (offer?.discount || 0));
  const by = received <= 0 && cashReceived ? (cashReceived === true ? 'الفني' : String(cashReceived).slice(0, 80)) : ''; // true = أول إصدار
  const cash = by && due > 0 ? { amount: due, by, date: today } : null;
  const paid = received > 0 ? received : cash?.amount || 0;
  // الباقة حُذفت أو تغيّر اسمها: لا سعر ولا وصل، فيُكتب ذلك في الملاحظات حتى لا يضيع مبلغ مستلم
  const missing = price.sale > 0 ? '' : `⚠️ الباقة «${trimmed(rest.planName)}» بلا سعر في قائمة الباقات: حدّد السعر${by ? ` وسجّل المبلغ الذي استلمه ${by} نقداً بتاريخ ${today}` : ''}.`;
  return {
    cash,
    sub: {
      ...rest,
      ...(missing ? { notes: [trimmed(rest.notes), missing].filter(Boolean).join('\n') } : {}),
      costPrice: price.cost, salePrice: price.sale, paidAmount: paid, carriedDebt: 0, cycleMonths: 1,
      startDate, expiryDate: DATE.test(rest.expiryDate) && rest.expiryDate <= limit ? rest.expiryDate : limit,
      ...(paid > 0 ? { lastPaymentDate: today } : {}),
      ...(offer ? { cycleDiscount: offer.discount, cyclePromotionId: offer.promo.id, renewedOn: today } : {}),
    },
  };
}

/** وصل الدفعة الأولى التي استلمها الفني. المعرّف ثابت، فإعادة الإرسال لا تكرر الوصل */
export function firstReceipt(sub: any, amount: number, by: string, today: string, promotions: Promotion[]) {
  const promo = sub.cyclePromotionId ? promotions.find(p => p.id === sub.cyclePromotionId) : undefined;
  return {
    id: `pay_first_${sub.id}`.slice(0, 120),
    receiptNumber: `REC-${today.slice(0, 4)}-00001`, // الخادم يعطيه الرقم التالي الحر
    subscriberId: sub.id, subscriberName: sub.name, amount, date: today, paymentMethod: 'cash', paymentType: 'initial', cycleMonths: 1,
    notes: `دفعة الاشتراك الأولي • استلمها الفني${promo ? ` • عرض: ${promo.name}` : ''}`,
    ...(promo ? { promotionId: promo.id, promotionName: promo.name, discount: sub.cycleDiscount } : {}),
    collectedBy: by, remainingBalanceAfter: 0, costAmount: sub.costPrice, provider: sub.upstreamProvider, towerName: sub.towerName,
    ...(sub.currentCycleId ? { cycleId: sub.currentCycleId } : {}),
  };
}

/**
 * جهاز مشترك بين المكتب والفني: هل هذا التغيير غير المرفوع من عمل المكتب؟ لو رُفع بحساب الفني
 * لضاع (تجديد، وصل، سعر…)، لذلك ينتظر حتى يدخل المكتب ثانية.
 */
export function needsOffice(change: { collection: Collection; deleted?: boolean; data?: any }, known: any, legacy = false): boolean {
  const { collection: c, data } = change;
  if (legacy) {
    // بيانات حفظها إصدار قديم: لا نعرف هل الجهاز للفني، فنوقف فقط ما لا يستطيع الفني عمله أصلاً
    if (c === 'settings' || (c === 'towers' && known)) return false;
    if (c === 'payments') return change.deleted || data?.paymentType !== 'initial';
    if (c === 'subscribers' && known && data) return ['currentCycleId', 'debtLog', 'installmentPlan'].some(k => !same(known[k], data[k]));
    return !COLLECTION_RULES[c][change.deleted ? 'delete' : known ? 'update' : 'create'].includes('technician');
  }
  if (c === 'settings') return !!known && Object.keys(known).some(k => !same(known[k], data?.[k]));
  if (c === 'towers' && known && data) return !same(omit(known, ['maintenance']), omit(data, ['maintenance']));
  if (c === 'payments' || !COLLECTION_RULES[c][change.deleted ? 'delete' : known ? 'update' : 'create'].includes('technician')) return true;
  if (change.deleted) return false;
  return (PROTECTED[c] || []).some(k => (known || !SUB_FIXED.includes(k)) && !same(known?.[k], data?.[k]));
}
