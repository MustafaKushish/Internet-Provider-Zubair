import { describe, expect, it } from 'vitest';
import { buildBackupObject, gunzip, gzip } from '../backup';

describe('server backup', () => {
  it('builds the same shape as the manual backup (restorable), settings as object', () => {
    const { backup, counts } = buildBackupObject([
      { collection: 'subscribers', data: JSON.stringify({ id: 's1', name: 'علي' }) },
      { collection: 'subscribers', data: JSON.stringify({ id: 's2', name: 'حسن' }) },
      { collection: 'payments', data: JSON.stringify({ id: 'p1', amount: 35000 }) },
      { collection: 'settings', data: JSON.stringify({ ispName: 'شبكة' }) },
      { collection: 'subscribers', data: null },
      { collection: 'subscribers', data: '{broken' },
    ], new Date('2026-11-30T04:00:00Z'));
    expect(backup).toMatchObject({ version: '1.2', exportedAt: '2026-11-30T04:00:00.000Z', source: 'server', settings: { ispName: 'شبكة' }, tickets: [], towers: [], expenses: [], providers: [] });
    expect((backup.subscribers as unknown[]).length).toBe(2);
    expect(counts).toEqual({ subscribers: 2, payments: 1, tickets: 0, providers: 0, towers: 0, expenses: 0, devices: 0, leads: 0, cashCloses: 0, payClaims: 0 });
    expect(backup).not.toHaveProperty('staffUsers');
  });
  it('gzip round trip keeps Arabic text', async () => {
    const text = JSON.stringify({ name: 'شبكة أولاد كشيش', n: 'x'.repeat(5000) });
    const packed = await gzip(text);
    expect(packed.length).toBeLessThan(text.length / 5);
    expect(await gunzip(packed)).toBe(text);
  });
});
