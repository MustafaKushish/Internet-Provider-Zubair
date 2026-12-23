import { describe, expect, it } from 'vitest';
import type { PayClaim, PaymentRecord, Subscriber } from '../../types/isp';
import { buildAlerts } from '../alerts';
import { buildPayment, buildRenewal } from '../ledger';
import { claimReceiptId, claimRoute, closeClaim, openClaims, recentReceipt } from '../payClaims';

const claim = (o: Partial<PayClaim> = {}): PayClaim => ({ id: 'clm_1', subscriberId: 's1', subscriberName: 'علي', amount: 10000, date: '2026-12-20', createdAt: '2026-12-20T09:00:00Z', status: 'open', ...o });
const sub = { id: 's1', name: 'علي', salePrice: 30000, costPrice: 20000, paidAmount: 20000, startDate: '2026-12-01', expiryDate: '2027-01-01', cycleMonths: 1, currentCycleId: 'c' } as Subscriber;
const ctx = { warningDays: 3, collectedBy: 'x', today: '2026-12-20' };

describe('payment claims', () => {
  it('covers debt with a payment, anything above it needs a renewal', () => {
    expect(claimRoute(10000, 10000)).toBe('payment');
    expect(claimRoute(10001, 10000)).toBe('renewal');
    expect(claimRoute(30000, 0)).toBe('renewal');
  });
  it('gives the same receipt id on every device', () => {
    const id = claimReceiptId('clm_1');
    expect(buildPayment(sub, [], { id, amount: 10000 }, ctx)!.payment.id).toBe(id);
    expect(buildRenewal(sub, [], { paymentId: id, durationMonths: 1, amountPaid: 40000, paymentMethod: 'qi_card', notes: '' }, ctx).payment.id).toBe(id);
    expect(buildPayment(sub, [], { amount: 1 }, ctx)!.payment.id).not.toBe(id);
  });
  it('lists open claims oldest first and closes one', () => {
    const list = [claim({ id: 'b', createdAt: '2026-12-21' }), claim({ id: 'a' }), claim({ id: 'gone', subscriberId: 'deleted' }), claim({ id: 'done', status: 'confirmed' })];
    expect(openClaims(list, [sub]).map(x => x.claim.id)).toEqual(['a', 'b']);
    expect(openClaims(closeClaim(list, 'a', 'rejected', 'me'), [sub]).map(x => x.claim.id)).toEqual(['b']);
  });
  it('warns about a receipt from the day before the claim or later', () => {
    const pay = (date: string, o = {}) => ({ id: date, subscriberId: 's1', amount: 5, date, ...o }) as PaymentRecord;
    expect(recentReceipt(claim(), [pay('2026-12-18'), pay('2026-12-20', { subscriberId: 's2' }), pay('2026-12-20', { amount: 0 })])).toBeUndefined();
    expect(recentReceipt(claim(), [pay('2026-12-19'), pay('2026-12-22')])!.date).toBe('2026-12-22');
  });
  it('shows in the bell for the office only', () => {
    const opts = { today: '2026-12-20', warningDays: 3, payClaims: [{ id: 'clm_1', name: 'علي' }] };
    expect(buildAlerts([], [], { ...opts, showMoney: true })).toMatchObject([{ kind: 'claim', tab: 'home', count: 1, detail: 'علي' }]);
    expect(buildAlerts([], [], { ...opts, showMoney: false })).toEqual([]);
  });
});
