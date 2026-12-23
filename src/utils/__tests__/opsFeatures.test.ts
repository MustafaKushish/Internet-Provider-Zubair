import { describe, expect, it } from 'vitest';
import type { CashClose, Subscriber, SupportTicket, SystemSettings, TowerPoint } from '../../types/isp';
import { feedbackMessage, feedbackStats, rate, showInstallFeedback, ticketMessage } from '../feedback';
import { dueLabel, dueTasks, markDone, nextDue } from '../maintenance';
import { closeId, closeState, closeSummary, diffKind, findClose, monthlyShortages, openHandovers } from '../cashClose';
import { buildAlerts } from '../alerts';

const sub = (over: Partial<Subscriber> = {}): Subscriber => ({
  id: 's1', name: 'أحمد', phone: '0780', username: 'Ali', upstreamProvider: 'E', planName: 'Economy', costPrice: 20000, salePrice: 30000,
  paidAmount: 30000, startDate: '2026-12-01', expiryDate: '2027-01-01', status: 'active', paymentStatus: 'paid', towerName: 'برج 1', createdAt: '2026-12-01', ...over,
});
const ticket = (over: Partial<SupportTicket> = {}): SupportTicket => ({
  id: 't1', ticketNumber: 'TK-7', subscriberId: 's1', subscriberName: 'أحمد', phone: '0780', issueType: 'connection_problem', title: 'x', description: '',
  priority: 'medium', status: 'resolved', createdAt: '2026-12-01', ...over,
});
const settings = { ispName: 'شبكة أولاد كشيش', currency: 'IQD', whatsappFooter: '', contactPhone: '' } as unknown as SystemSettings;

describe('feedback', () => {
  it('renders the template with the reason and never the username', () => {
    const msg = feedbackMessage(sub(), settings, 'ticket', ticket());
    expect(msg).toContain('أحمد');
    expect(msg).toContain('TK-7');
    expect(msg).toContain('5 ⭐⭐⭐⭐⭐');
    expect(msg).not.toContain('Ali');
  });
  it('clamps stars and shows install feedback only for new, non-imported subscribers', () => {
    expect(rate(undefined, 9, '2026-12-07', 'x').stars).toBe(5);
    expect(showInstallFeedback(sub({ createdAt: '2026-11-20' }), '2026-12-07')).toBe(true);
    expect(showInstallFeedback(sub({ createdAt: '2026-10-01' }), '2026-12-07')).toBe(false);
    expect(showInstallFeedback(sub({ createdAt: '2026-12-01', source: 'import' }), '2026-12-07')).toBe(false);
    expect(showInstallFeedback(sub({ createdAt: '2025-01-01', installFeedback: { stars: 4 } }), '2026-12-07')).toBe(true);
  });
  it('averages ratings since a date and lists unhappy customers', () => {
    const r = feedbackStats(
      [sub({ installFeedback: { stars: 5, at: '2026-12-02' } }), sub({ id: 's2', name: 'علي', installFeedback: { sentAt: '2026-12-03' } })],
      [ticket({ feedback: { stars: 2, at: '2026-12-05' } }), ticket({ id: 't2', feedback: { stars: 1, at: '2026-08-01' } })],
      '2026-09-07',
    );
    expect(r).toMatchObject({ count: 2, avg: 3.5, waiting: 1, dist: [0, 1, 0, 0, 1] });
    expect(r.unhappy).toEqual([{ name: 'أحمد', stars: 2, source: 'ticket', at: '2026-12-05' }]);
  });
});

describe('ticket message', () => {
  it('drops empty lines, works without a subscriber record and honours the edited template', () => {
    const msg = ticketMessage(ticket({ title: 'انقطاع', technicianName: 'حسين' }), undefined, settings);
    expect(msg).toContain('المسؤول: حسين');
    expect(msg).toContain('تم حل المشكلة');
    expect(msg).not.toContain('ملاحظات الحل');
    expect(msg).not.toContain('{');
    const custom = { ...settings, messageTemplates: { ticket: '{الاسم}: {حالة_البلاغ}' } } as SystemSettings;
    expect(ticketMessage(ticket({ status: 'closed' }), sub(), custom)).toBe('أحمد: تم إغلاق البلاغ 🔒');
  });
});

describe('tower maintenance', () => {
  const tower: TowerPoint = { id: 'w1', name: 'برج 1', maintenance: [
    { id: 'a', kind: 'generator', everyDays: 30, lastDone: '2026-11-01' }, // due 12-01 → late 6 days
    { id: 'b', kind: 'battery', everyDays: 90, lastDone: '2026-11-01' },   // due 01-30 → not soon
    { id: 'c', kind: 'sector', everyDays: 60, lastDone: '2026-10-09' },    // due 12-08 → tomorrow
    { id: 'd', kind: 'other', everyDays: 30 },                             // never done → today
  ] };
  it('finds due and soon tasks, oldest first', () => {
    expect(nextDue(tower.maintenance![0], '2026-12-07')).toBe('2026-12-01');
    expect(dueTasks([tower], '2026-12-07').map(d => [d.task.id, d.days])).toEqual([['a', -6], ['d', 0], ['c', 1]]);
    expect(dueTasks([tower], '2026-12-07', 0).map(d => d.task.id)).toEqual(['a', 'd']);
  });
  it('marks a task done and labels the due date', () => {
    const t = markDone(tower, 'a', '2026-12-07', 'حسين');
    expect(t.maintenance![0]).toMatchObject({ lastDone: '2026-12-07', lastBy: 'حسين' });
    expect(dueLabel(-6)).toBe('متأخرة 6 أيام');
    expect(dueLabel(0)).toBe('مستحقة اليوم');
    expect(dueLabel(2)).toBe('بعد يومين');
  });
  it('raises a grouped bell alert', () => {
    const a = buildAlerts([], [], { today: '2026-12-07', warningDays: 3, showMoney: false, dueMaintenance: ['برج 1: مولد', 'برج 2: بطارية'] });
    expect(a.find(x => x.kind === 'maintenance')).toMatchObject({ count: 2, tab: 'towers' });
  });
});

describe('cash close', () => {
  const close = (staff: string, expected: number, counted: number, date = '2026-12-07'): CashClose =>
    ({ id: closeId(date, staff), date, staffName: staff, expected, counted, closedBy: 'المدير', createdAt: '' });
  it('compares counted cash with the receipts', () => {
    expect(diffKind(100000, 100000)).toBe('exact');
    expect(diffKind(100000, 99900)).toBe('exact'); // small change tolerated
    expect(diffKind(100000, 95000)).toBe('short');
    expect(diffKind(100000, 101000)).toBe('over');
  });
  it('keeps staff with a similar long Arabic name apart, also for records with old truncated ids', () => {
    const a = 'محمد عبد الله', b = 'محمد عبد الرحمن', d = '2026-12-07';
    expect(closeId(d, a)).not.toBe(closeId(d, b));
    expect(closeId(d, 'ع'.repeat(200)).length).toBeLessThan(120); // server limit for ids
    const old: CashClose = { ...close(a, 50000, 50000), id: `cc_${d}_${encodeURIComponent(a).slice(0, 60)}` };
    expect(findClose([old], d, a)).toBe(old);
    expect(findClose([old], d, b)).toBeUndefined();
  });
  it('uses the newest record when a day was recorded twice', () => {
    const first = { ...close('علي', 90000, 80000), id: 'old', createdAt: '2026-12-07T20:00:00Z' };
    const recount = { ...close('علي', 90000, 85000), createdAt: '2026-12-07T21:00:00Z' };
    expect(findClose([first, recount], '2026-12-07', 'علي')).toBe(recount);
    expect(monthlyShortages([first, recount], '2026-12')).toEqual([{ name: 'علي', short: 5000, days: 1 }]);
  });
  it('summarises open handovers, shortages and receipt changes', () => {
    const states = closeState([{ name: 'علي', handOver: 100000 }, { name: 'سجاد', handOver: 50000 }, { name: 'حسن', handOver: 0 }],
      [close('علي', 90000, 85000)], '2026-12-07');
    expect(states[0].changed).toBe(true);
    expect(closeSummary(states)).toEqual({ open: ['سجاد'], closedCount: 1, short: 5000, over: 0 });
    expect(monthlyShortages([close('علي', 90000, 85000), close('علي', 10000, 8000, '2026-12-01'), close('علي', 1, 0, '2026-11-30')], '2026-12'))
      .toEqual([{ name: 'علي', short: 7000, days: 2 }]);
  });
  it('lists staff with unclosed cash for the evening alert', () => {
    const pays = [
      { date: '2026-12-07', collectedBy: 'علي', paymentMethod: 'cash', amount: 30000 },
      { date: '2026-12-07', collectedBy: 'سجاد', paymentMethod: 'qi_card', amount: 30000 },
      { date: '2026-12-07', collectedBy: 'حسن', paymentMethod: 'cash', amount: 10000 },
      { date: '2026-12-07', collectedBy: 'زهراء', paymentMethod: 'cash', amount: 10000 },
    ];
    const exps = [{ date: '2026-12-07', paidBy: 'حسن', amount: 10000 }];
    expect(openHandovers(pays, exps, [close('زهراء', 10000, 10000)], '2026-12-07')).toEqual(['علي']);
    const a = buildAlerts([], [], { today: '2026-12-07', warningDays: 3, showMoney: true, openCash: ['علي'] });
    expect(a.find(x => x.kind === 'cash')).toMatchObject({ count: 1, tab: 'cash' });
  });
});
