import { describe, expect, it } from 'vitest';
import type { Expense, Lead, PaymentRecord, Subscriber } from '../../types/isp';
import { costBreakdown, customerValue, debtAging, marketingExpenses, marketingStats, recentlyLapsed, towerHealth } from '../dashboardStats';
import { EMPTY_LAYOUT, moveCard, orderedIds, toggleHidden } from '../dashboardLayout';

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

describe('customerValue', () => {
  const mv = (lostCount: number) => ({ month: 'x', newCount: 0, renewedCount: 0, returnedCount: 0, lostCount, pendingCount: 0, net: 0, retention: null });
  it('derives lifetime from the average monthly loss of the last 3 full months', () => {
    const subs = Array.from({ length: 20 }, (_, i) => sub({ id: 's' + i }));
    // last element = current month (ignored); 2+2+2 lost of 20 = 10%/month → 10 months
    const r = customerValue(subs, [mv(9), mv(2), mv(2), mv(2), mv(7)]);
    expect(r).toEqual({ arpu: 30000, profitPerMonth: 10000, churnPct: 10, lifetimeMonths: 10, lifetimeValue: 100000, maxCostPerNew: 33333 });
  });
  it('caps lifetime at 60 months without losses and has no value without history', () => {
    expect(customerValue([sub()], [mv(0), mv(0)]).lifetimeMonths).toBe(60);
    expect(customerValue([sub()], [mv(0)]).lifetimeMonths).toBeNull();
  });
});

describe('costBreakdown', () => {
  it('lists wholesale cost and expense categories of the month, largest first', () => {
    const subs = [sub()];
    const pays = [
      { id: 'p1', subscriberId: 's1', subscriberName: 'x', amount: 30000, date: '2026-12-03', paymentType: 'renewal', paymentMethod: 'cash' },
      { id: 'p2', subscriberId: 's1', subscriberName: 'x', amount: 30000, date: '2026-11-03', paymentType: 'renewal', paymentMethod: 'cash' },
    ] as PaymentRecord[];
    const exps = [
      { id: 'e1', date: '2026-12-05', amount: 50000, category: 'generator', createdAt: '' },
      { id: 'e2', date: '2026-12-06', amount: 5000, category: 'marketing', createdAt: '' },
      { id: 'e3', date: '2026-11-06', amount: 9000, category: 'marketing', createdAt: '' },
    ] as Expense[];
    const r = costBreakdown(exps, pays, subs, '2026-12');
    expect(r.rows.map(x => [x.key, x.amount])).toEqual([['generator', 50000], ['wholesale', 20000], ['marketing', 5000]]);
    expect(r.total).toBe(75000);
    expect(marketingExpenses(exps, '2026-12')).toBe(5000);
  });
});

describe('towerHealth', () => {
  it('computes load from capacity and uptime only for monitored towers', () => {
    const now = Date.parse('2026-12-15T12:00:00Z');
    const towers = [
      { id: 't1', name: 'برج 1', capacity: 4, monitorHost: '192.168.1.2' },
      { id: 't2', name: 'برج 2' },
    ];
    const subs = [sub({ id: 'a' }), sub({ id: 'b' }), sub({ id: 'c', towerName: ' برج 1 ' }), sub({ id: 'd', towerName: 'برج 2' }), sub({ id: 'e', archived: true })];
    const log = { since: now - 30 * 86_400_000, items: [{ name: 'برج 1', from: now - 3_600_000 * 72, to: now - 3_600_000 * 72 + 7.2 * 3_600_000 }] };
    const [t1, t2] = towerHealth(subs, towers, log, now);
    expect(t1).toMatchObject({ subscribers: 3, load: 75, uptime: 99, outages: 1, monitored: true });
    expect(t2).toMatchObject({ subscribers: 1, load: null, uptime: null, outages: 0, monitored: false });
  });
});

describe('dashboard layout', () => {
  const ids = ['a', 'b', 'c'];
  it('keeps the saved order, drops unknown ids and appends new cards', () => {
    expect(orderedIds(ids, { order: ['c', 'x', 'a'], hidden: [] })).toEqual(['c', 'a', 'b']);
  });
  it('moves cards and toggles visibility', () => {
    let l = moveCard(EMPTY_LAYOUT, ids, 'c', -1);
    expect(l.order).toEqual(['a', 'c', 'b']);
    expect(moveCard(l, ids, 'a', -1).order).toEqual(['a', 'c', 'b']); // already first
    l = toggleHidden(l, 'b');
    expect(l.hidden).toEqual(['b']);
    expect(toggleHidden(l, 'b').hidden).toEqual([]);
  });
});
