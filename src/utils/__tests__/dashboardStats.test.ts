import { describe, expect, it } from 'vitest';
import type { Lead, Subscriber } from '../../types/isp';
import { debtAging, marketingStats, recentlyLapsed } from '../dashboardStats';

const T = '2026-12-15';
const sub = (over: Partial<Subscriber> = {}): Subscriber => ({
  id: 's1', name: 'أحمد', phone: '0780', username: 'u', upstreamProvider: 'E', planName: 'Economy', costPrice: 20000, salePrice: 30000,
  paidAmount: 30000, startDate: '2026-12-01', expiryDate: '2027-01-01', status: 'active', paymentStatus: 'paid', towerName: 'برج 1', createdAt: '2026-01-01', ...over,
});
const lead = (status: Lead['status'], createdAt = '2026-12-03'): Lead => ({ id: Math.random().toString(36), name: 'x', phone: '07', status, createdAt });

describe('debtAging', () => {
  it('buckets the current cycle by its start date and carried debt one cycle older', () => {
    const r = debtAging([
      sub({ id: 'a', paidAmount: 0 }),                                       // 30k, 14 days → fresh
      sub({ id: 'b', paidAmount: 0, startDate: '2026-10-20' }),              // 30k, 56 days → month
      sub({ id: 'c', paidAmount: 0, carriedDebt: 30000, startDate: '2026-11-20' }), // 30k cycle 25d fresh + 30k carried 55d month
      sub({ id: 'd' }),                                                      // paid → ignored
      sub({ id: 'e', paidAmount: 0, archived: true }),                       // archived → ignored
    ], T);
    expect(r.total).toBe(120000);
    expect(r.buckets.map(b => b.amount)).toEqual([60000, 60000, 0]);
    expect(r.buckets.map(b => b.count)).toEqual([1, 2, 0]); // c is counted by its oldest part
  });

  it('applies payments to the carried (oldest) debt first', () => {
    const r = debtAging([sub({ carriedDebt: 30000, paidAmount: 40000, startDate: '2026-09-01' })], T);
    // due 60k, paid 40k → 20k left, all from the current cycle (105 days → old)
    expect(r.total).toBe(20000);
    expect(r.buckets[2]).toMatchObject({ amount: 20000, count: 1 });
  });
});

describe('recentlyLapsed', () => {
  it('returns subscribers expired 7–30 days ago, not suspended or archived', () => {
    const list = recentlyLapsed([
      sub({ id: 'a', expiryDate: '2026-12-10' }), // 5 days
      sub({ id: 'b', expiryDate: '2026-12-08' }), // 7 days
      sub({ id: 'c', expiryDate: '2026-11-15' }), // 30 days
      sub({ id: 'd', expiryDate: '2026-11-14' }), // 31 → lost
      sub({ id: 'e', expiryDate: '2026-12-01', status: 'suspended' }),
      sub({ id: 'f', expiryDate: '2026-12-01', archived: true }),
    ], T);
    expect(list.map(s => s.id)).toEqual(['b', 'c']);
  });
});

describe('marketingStats', () => {
  it('counts new subscribers by source, the lead funnel and cost per new subscriber', () => {
    const subs = [
      sub({ id: 'a', createdAt: '2026-12-02', cyclePromotionId: 'p1', switchedFrom: 'شبكة أخرى' }),
      sub({ id: 'b', createdAt: '2026-12-05', referredBy: 'a' }),
      sub({ id: 'c', createdAt: '2026-12-09' }),
      sub({ id: 'd', createdAt: '2026-11-30', cyclePromotionId: 'p1' }), // other month
      sub({ id: 'e', createdAt: '2026-12-10', source: 'import' }),     // import, not new
    ];
    const leads = [lead('new'), lead('contacted'), lead('scheduled'), lead('installed'), lead('installed'), lead('lost'), lead('installed', '2026-11-20')];
    const r = marketingStats(subs, leads, '2026-12', 300000);
    expect(r).toMatchObject({ newCount: 3, withOffer: 1, switched: 1, referred: 1, adSpend: 300000, costPerNew: 100000 });
    expect(r.leads).toEqual({ total: 6, contacted: 4, scheduled: 3, installed: 2, lost: 1 });
  });

  it('has no cost per new subscriber without ad spend or new subscribers', () => {
    expect(marketingStats([], [], '2026-12', 100000).costPerNew).toBeNull();
    expect(marketingStats([sub({ createdAt: '2026-12-02' })], [], '2026-12').costPerNew).toBeNull();
  });
});
