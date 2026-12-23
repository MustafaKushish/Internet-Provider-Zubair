import { describe, expect, it } from 'vitest';
import { buildPayClaim, MAX_CLAIM_AMOUNT } from '../portal';

describe('payment claim from the portal', () => {
  const sub = { id: 's1', name: 'علي', phone: '077', username: 'Ali' }, now = new Date('2026-12-20T09:00:00Z');
  it('is an open notice without phone or username', () => {
    expect(buildPayClaim(sub, 10000, '  أبو   علي ', 'clm_1', now, '2026-12-20'))
      .toEqual({ id: 'clm_1', subscriberId: 's1', subscriberName: 'علي', amount: 10000, note: 'أبو علي', date: '2026-12-20', createdAt: now.toISOString(), status: 'open' });
    expect(buildPayClaim(sub, 1, 'x'.repeat(500), 'c', now, 'd')!.note).toHaveLength(100);
  });
  it('accepts only whole positive amounts', () => {
    for (const bad of [0, -5, 1.5, NaN, '10000', null, undefined, MAX_CLAIM_AMOUNT + 1]) expect(buildPayClaim(sub, bad, '', 'c', now, 'd')).toBeNull();
  });
});
