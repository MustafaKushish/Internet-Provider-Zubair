import type { Lead, Subscriber } from '../types/isp';
import { diffDays } from './dates';
import { importedIds, LOST_AFTER_DAYS } from './growth';
import { getRemainingDebt } from './storage';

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
