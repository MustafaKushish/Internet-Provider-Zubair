import type { Expense, Lead, PaymentRecord, Subscriber, TowerPoint } from '../types/isp';
import { uptimeStats, type OutageLog } from '../../shared/towerUptime';
import { diffDays } from './dates';
import { EXPENSE_CATEGORIES, expensesInMonth } from './expenses';
import { importedIds, LOST_AFTER_DAYS, type MonthMovement } from './growth';
import { getPaymentCost, getRemainingDebt } from './storage';
import { normTower } from './towers';

/*
 * حسابات صرفة للوحة المؤشرات (مختبرة): عمر الديون، المنقطعون مؤخراً، ونتيجة التسويق.
 */

export type AgingKey = 'fresh' | 'month' | 'old';
export interface AgingBucket { key: AgingKey; label: string; amount: number; count: number }

const bucketOf = (age: number): AgingKey => (age <= 30 ? 'fresh' : age <= 60 ? 'month' : 'old');

/**
 * عمر الديون: الدفعات تسدّد الأقدم أولاً، فالدين المرحّل يبقى بعد خصم المدفوع منه.
 * جزء الدورة الحالية مستحق منذ بدايتها، والجزء المرحّل أقدم منها بدورة على الأقل (+30 يوماً).
 * المشترك يُعدّ في فئة أقدم جزء من دينه.
 */
export function debtAging(subscribers: Subscriber[], today: string): { buckets: AgingBucket[]; total: number } {
  const buckets: Record<AgingKey, AgingBucket> = {
    fresh: { key: 'fresh', label: 'حتى 30 يوماً', amount: 0, count: 0 },
    month: { key: 'month', label: '31–60 يوماً', amount: 0, count: 0 },
    old: { key: 'old', label: 'أكثر من 60 يوماً', amount: 0, count: 0 },
  };
  let total = 0;
  for (const s of subscribers) {
    if (s.archived) continue;
    const debt = getRemainingDebt(s);
    if (debt <= 0) continue;
    total += debt;
    const carried = Math.min(debt, Math.max(0, (s.carriedDebt || 0) - (s.paidAmount || 0)));
    const cycleAge = s.startDate ? Math.max(0, diffDays(s.startDate, today)) : 0;
    const cyclePart = debt - carried;
    if (cyclePart > 0) buckets[bucketOf(cycleAge)].amount += cyclePart;
    if (carried > 0) buckets[bucketOf(cycleAge + 30)].amount += carried;
    buckets[bucketOf(carried > 0 ? cycleAge + 30 : cycleAge)].count++;
  }
  return { buckets: [buckets.fresh, buckets.month, buckets.old], total };
}

/** انتهى اشتراكهم منذ 7–30 يوماً ولم يجددوا: ما زال استرجاعهم سهلاً قبل أن يُعدّوا «مفقودين» */
export function recentlyLapsed(subscribers: Subscriber[], today: string): Subscriber[] {
  return subscribers.filter(s => {
    if (s.archived || s.status === 'suspended' || !s.expiryDate) return false;
    const d = diffDays(s.expiryDate, today);
    return d >= 7 && d <= LOST_AFTER_DAYS;
  });
}

export interface MarketingStats {
  newCount: number;
  withOffer: number;
  switched: number;
  referred: number;
  leads: { total: number; contacted: number; scheduled: number; installed: number; lost: number };
  adSpend: number;
  costPerNew: number | null;
}

/** نتيجة التسويق لشهر (YYYY-MM): الجدد ومصدرهم، مسار المهتمين، وكلفة المشترك الجديد من الإعلانات */
export function marketingStats(subscribers: Subscriber[], leads: Lead[], month: string, adSpend = 0): MarketingStats {
  const imported = importedIds(subscribers);
  const fresh = subscribers.filter(s => !imported.has(s.id) && (s.createdAt || '').slice(0, 7) === month);
  const monthLeads = leads.filter(l => (l.createdAt || '').slice(0, 7) === month);
  const reached = (...st: Lead['status'][]) => monthLeads.filter(l => st.includes(l.status)).length;
  return {
    newCount: fresh.length,
    withOffer: fresh.filter(s => !!s.cyclePromotionId).length,
    switched: fresh.filter(s => !!s.switchedFrom).length,
    referred: fresh.filter(s => !!s.referredBy).length,
    leads: {
      total: monthLeads.length,
      contacted: reached('contacted', 'scheduled', 'installed'),
      scheduled: reached('scheduled', 'installed'),
      installed: reached('installed'),
      lost: reached('lost'),
    },
    adSpend,
    costPerNew: adSpend > 0 && fresh.length ? Math.round(adSpend / fresh.length) : null,
  };
}

export interface CustomerValue {
  /** متوسط سعر الباقة الشهري للمشترك */
  arpu: number;
  /** متوسط الربح الشهري للمشترك (البيع − الجملة) */
  profitPerMonth: number;
  /** نسبة المفقودين شهرياً (متوسط آخر 3 أشهر كاملة) */
  churnPct: number | null;
  /** كم شهراً يبقى المشترك في المتوسط = 1 ÷ نسبة الفقد (بحد أقصى 60) */
  lifetimeMonths: number | null;
  /** ما يربحه المشترك طوال بقائه */
  lifetimeValue: number | null;
  /** أقصى كلفة إعلان معقولة لكسب مشترك (ثلث قيمته) */
  maxCostPerNew: number | null;
}

/** قيمة المشترك: `movement` = حركة الأشهر الأخيرة (آخر عنصر = الشهر الحالي غير المكتمل) */
export function customerValue(subscribers: Subscriber[], movement: MonthMovement[]): CustomerValue {
  const live = subscribers.filter(s => !s.archived && s.status !== 'suspended');
  const n = live.length;
  const arpu = n ? Math.round(live.reduce((a, s) => a + (s.salePrice || 0), 0) / n) : 0;
  const profitPerMonth = n ? Math.round(live.reduce((a, s) => a + (s.salePrice || 0) - (s.costPrice || 0), 0) / n) : 0;
  const full = movement.slice(0, -1).slice(-3);
  const lost = full.reduce((a, m) => a + m.lostCount, 0);
  const churn = n && full.length ? lost / full.length / n : null;
  const churnPct = churn === null ? null : Math.round(churn * 1000) / 10;
  const lifetimeMonths = churn === null ? null : churn > 0 ? Math.min(60, Math.round((1 / churn) * 10) / 10) : 60;
  const lifetimeValue = lifetimeMonths === null ? null : Math.round(profitPerMonth * lifetimeMonths);
  return { arpu, profitPerMonth, churnPct, lifetimeMonths, lifetimeValue, maxCostPerNew: lifetimeValue === null ? null : Math.round(lifetimeValue / 3) };
}

export interface CostRow { key: string; label: string; amount: number; color: string }

/** أين يذهب المال في شهر: كلفة الجملة (من الوصولات) + المصاريف حسب الفئة، الأكبر أولاً */
export function costBreakdown(expenses: Expense[], payments: PaymentRecord[], subscribers: Subscriber[], month: string): { rows: CostRow[]; total: number } {
  const wholesale = payments.filter(p => (p.date || '').slice(0, 7) === month).reduce((a, p) => a + getPaymentCost(p, subscribers), 0);
  const list = expensesInMonth(expenses, month);
  const rows: CostRow[] = [{ key: 'wholesale', label: 'كلفة الجملة (المزودون)', amount: wholesale, color: 'bg-indigo-500' }];
  for (const c of EXPENSE_CATEGORIES) {
    const amount = list.filter(e => e.category === c.id).reduce((a, e) => a + (e.amount || 0), 0);
    rows.push({ key: c.id, label: c.label, amount, color: c.color });
  }
  const kept = rows.filter(r => r.amount > 0).sort((a, b) => b.amount - a.amount);
  return { rows: kept, total: kept.reduce((a, r) => a + r.amount, 0) };
}

/** مصاريف فئة «تسويق وإعلان» في شهر (بديل تلقائي لكلفة الإعلانات) */
export const marketingExpenses = (expenses: Expense[], month: string) =>
  expensesInMonth(expenses, month).filter(e => e.category === 'marketing').reduce((a, e) => a + (e.amount || 0), 0);

export const LOAD_WARN_PCT = 85;

export interface TowerHealth { name: string; subscribers: number; capacity?: number; load: number | null; uptime: number | null; outages: number; monitored: boolean }

/** حمل كل برج (المشتركون ÷ السعة) وتوفره خلال 30 يوماً من سجل الانقطاعات */
export function towerHealth(subscribers: Subscriber[], towers: TowerPoint[], log: OutageLog | null, now: number): TowerHealth[] {
  const counts = new Map<string, number>();
  for (const s of subscribers) {
    if (s.archived) continue;
    const k = normTower(s.towerName);
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  }
  const stats = uptimeStats(log, towers.map(t => t.name), now);
  return towers.map(t => {
    const n = counts.get(normTower(t.name)) || 0;
    const monitored = !!t.monitorHost && !!log;
    const st = stats[t.name];
    return {
      name: t.name, subscribers: n, capacity: t.capacity,
      load: t.capacity ? Math.round((n / t.capacity) * 100) : null,
      uptime: monitored ? st.pct : null, outages: monitored ? st.outages : 0, monitored,
    };
  });
}
