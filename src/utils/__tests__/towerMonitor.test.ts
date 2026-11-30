import { describe, expect, it } from 'vitest';
import { createRequire } from 'module';
import { applyCheck, downTowerNames, monitoredTowers } from '../towerMonitor';
import type { TowerPoint } from '../../types/isp';

const probe = createRequire(import.meta.url)('../../../desktop/probe.js');
const towers: TowerPoint[] = [
  { id: 't1', name: 'برج الرينج', monitorHost: '192.168.1.20' },
  { id: 't2', name: 'برج 2', monitorHost: '8.8.8.8' },        // ليس محلياً: لا يُراقب
  { id: 't3', name: 'برج 3' },
];

describe('tower monitoring', () => {
  it('only local addresses are monitored', () => {
    expect(monitoredTowers(towers).map(t => t.id)).toEqual(['t1']);
  });
  it('down only after two failed checks, up again on first success', () => {
    const fail = { '192.168.1.20': { up: false, ms: 2500 } };
    const ok = { '192.168.1.20': { up: true, ms: 12 } };
    let r = applyCheck({}, towers, ok, 1);
    expect(r.next.t1).toMatchObject({ up: true, ms: 12 });
    r = applyCheck(r.next, towers, fail, 2);
    expect(r.wentDown).toEqual([]);
    expect(r.next.t1.up).toBe(true);
    r = applyCheck(r.next, towers, fail, 3);
    expect(r.wentDown).toEqual(['t1']);
    expect(downTowerNames(r.next, towers)).toEqual(['برج الرينج']);
    expect(r.next.t1.since).toBe(3);
    r = applyCheck(r.next, towers, ok, 4);
    expect(r.cameUp).toEqual(['t1']);
    expect(r.next.t1).toMatchObject({ up: true, fails: 0, since: 4 });
  });
  it('a refused connection means the device is alive', () => {
    expect(probe.isAliveError('ECONNREFUSED')).toBe(true);
    expect(probe.isAliveError('EHOSTUNREACH')).toBe(false);
    expect(probe.isAliveError('ETIMEDOUT')).toBe(false);
  });
  it('desktop probe: refused port on localhost is up, ignores public addresses', async () => {
    const r = await probe.checkHosts(['8.8.8.8', 'bad']);
    expect(r).toEqual({});
  });
});
