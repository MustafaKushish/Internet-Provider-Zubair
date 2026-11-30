import { describe, expect, it } from 'vitest';
import { assignDevice, demandByArea, deviceSummary, loanedDevicesOf, normalizeMac, sortLeads } from '../devices';
import type { Device, Lead } from '../../types/isp';

const dev = (id: string, over: Partial<Device> = {}): Device => ({ id, kind: 'router', model: 'TP-Link', status: 'stock', updatedAt: '', ...over });

describe('devices', () => {
  it('normalizes MAC addresses', () => {
    expect(normalizeMac('c4-6e-1f-aa-bb-cc')).toBe('C4:6E:1F:AA:BB:CC');
    expect(normalizeMac('C46E1FAABBCC')).toBe('C4:6E:1F:AA:BB:CC');
    expect(normalizeMac('C4:6E')).toBeNull();
  });
  it('summary, loaned devices of a subscriber, assign and return', () => {
    const list = [dev('a', { cost: 20000 }), dev('b', { status: 'installed', subscriberId: 's1', ownership: 'loan' }), dev('c', { status: 'installed', subscriberId: 's1', ownership: 'sold' }), dev('d', { status: 'faulty' })];
    expect(deviceSummary(list)).toEqual({ stock: 1, installed: 2, faulty: 1, loaned: 1, sold: 1, stockValue: 20000 });
    expect(loanedDevicesOf(list, 's1').map(d => d.id)).toEqual(['b']);
    const given = assignDevice(list[0], { id: 's2', name: 'حسن' }, 'loan', '2026-12-01', 'T');
    expect(given).toMatchObject({ status: 'installed', subscriberId: 's2', subscriberName: 'حسن', ownership: 'loan', installedAt: '2026-12-01' });
    const back = assignDevice(given, null, 'loan', '2026-12-02', 'T2');
    expect(back.status).toBe('stock');
    expect(back).not.toHaveProperty('subscriberId');
  });
});

describe('leads', () => {
  const l = (id: string, over: Partial<Lead>): Lead => ({ id, name: id, phone: '', status: 'new', createdAt: '2026-11-01', ...over });
  it('due appointments first, then new; demand by area counts open leads only', () => {
    const list = [l('lost', { status: 'lost' }), l('new', {}), l('later', { status: 'scheduled', appointment: '2026-12-09' }), l('due', { status: 'scheduled', appointment: '2026-12-01' })];
    expect(sortLeads(list, '2026-12-01').map(x => x.id)).toEqual(['due', 'later', 'new', 'lost']);
    expect(demandByArea([l('a', { area: 'حي الشهداء' }), l('b', { area: 'حي الشهداء' }), l('c', { area: 'الرينج', status: 'installed' })])).toEqual([{ area: 'حي الشهداء', count: 2 }]);
  });
});
