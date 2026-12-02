import { describe, expect, it } from 'vitest';
import { OUTAGE_KEEP_MS, updateOutages, uptimeStats } from '../../../shared/towerUptime';

const H = 3_600_000;
const D = 24 * H;

describe('updateOutages', () => {
  it('opens an outage when a tower goes down and closes it when it comes back', () => {
    let log = updateOutages(null, [], 0);
    expect(log).toEqual({ since: 0, items: [] });
    log = updateOutages(log, ['برج 1'], 10 * H);
    log = updateOutages(log, ['برج 1', 'برج 2'], 11 * H); // still down: no duplicate
    expect(log.items).toEqual([{ name: 'برج 1', from: 10 * H }, { name: 'برج 2', from: 11 * H }]);
    log = updateOutages(log, ['برج 2'], 12 * H);
    expect(log.items[0]).toEqual({ name: 'برج 1', from: 10 * H, to: 12 * H });
    expect(log.items[1].to).toBeUndefined();
  });

  it('drops closed outages older than the keep window and tolerates broken input', () => {
    const now = 100 * D;
    const log = updateOutages({ since: 0, items: [{ name: 'a', from: 1, to: now - OUTAGE_KEEP_MS - 1 }, { name: 'b', from: 2 }] }, ['b'], now);
    expect(log.items).toEqual([{ name: 'b', from: 2 }]);
    expect(updateOutages({ since: 5 } as never, [], 9)).toEqual({ since: 5, items: [] });
  });
});

describe('uptimeStats', () => {
  it('computes uptime over the last 30 days, counting open outages until now', () => {
    const now = 40 * D;
    const log = { since: 0, items: [
      { name: 'a', from: now - 3 * D, to: now - 3 * D + 6 * H }, // 6 h inside
      { name: 'a', from: now - 31 * D, to: now - 29 * D },        // 1 day inside the window
      { name: 'b', from: now - 3 * H },                            // still down
    ] };
    const r = uptimeStats(log, ['a', 'b', 'c'], now);
    expect(r.a).toEqual({ pct: Math.round((1 - 30 * H / (30 * D)) * 1000) / 10, outages: 2, downMs: 30 * H });
    expect(r.b.outages).toBe(1);
    expect(r.b.downMs).toBe(3 * H);
    expect(r.c).toEqual({ pct: 100, outages: 0, downMs: 0 });
  });

  it('uses the monitoring start when it is newer and has no value in the first hour', () => {
    const now = 10 * D;
    expect(uptimeStats({ since: now - 2 * D, items: [{ name: 'a', from: now - D, to: now - D + 12 * H }] }, ['a'], now).a.pct).toBe(75);
    expect(uptimeStats({ since: now - 10 * 60_000, items: [] }, ['a'], now).a.pct).toBeNull();
    expect(uptimeStats(null, ['a'], now).a.pct).toBeNull();
  });
});
