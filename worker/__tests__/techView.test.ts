import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn());
vi.mock('../../src/sync/api', async orig => ({ ...(await orig<any>()), apiRequest: request }));

import worker from '../index';
import { ApiError } from '../../src/sync/api';
import { setBackend } from '../../src/utils/localDb';
import { COLLECTIONS, SyncEngine } from '../../src/sync/syncEngine';
import { keepProtected, needsOffice, priceNewSubscriber, redact } from '../../shared/techView';

// The real worker on real SQLite (built into Node), wrapped like D1.
const { DatabaseSync } = (globalThis as any).process.getBuiltinModule('node:sqlite');
let raw: any, env: any;
const stmt = (sql: string, args: any[] = []): any => ({
  bind: (...a: any[]) => stmt(sql, a),
  all: async () => ({ results: raw.prepare(sql).all(...args) }),
  first: async () => raw.prepare(sql).get(...args) ?? null,
  run: async () => { const r = raw.prepare(sql).run(...args); return { results: [], meta: { changes: Number(r.changes) } }; },
});
const tokens: Record<string, string> = {};
async function api(path: string, body?: any, who?: string, method?: string) {
  const res = await worker.fetch(new Request(`http://x${path}`, {
    method: method || (body ? 'POST' : 'GET'), body: body && JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}) },
  }), env);
  const data: any = await res.json();
  if (!res.ok) throw new ApiError(res.status, data.error);
  return data;
}
const push = (who: string, changes: any[], view = who === 'tech' ? 'tech' : 'full') => api('/api/sync', { changes, view }, who);
const pull = (who: string, view = who === 'tech' ? 'tech' : 'full') => api(`/api/sync?since=0&view=${view}`, undefined, who);
const row = (c: string, id: string) => { const r = raw.prepare('SELECT data, deleted FROM records WHERE collection = ? AND id = ?').get(c, id); return r && !r.deleted ? JSON.parse(r.data) : undefined; };
const all = (c: string) => raw.prepare('SELECT data FROM records WHERE collection = ? AND deleted = 0').all(c).map((r: any) => JSON.parse(r.data));

/** All amounts of the test data: none may ever reach a technician device. */
const AMOUNTS = /77700|11100|55500|33300|22200|44400|66600|88800/;
const SUB = { id: 's1', name: 'علي', phone: '0770', username: 'Ali', planName: 'Eco', upstreamProvider: 'E', costPrice: 11100, salePrice: 77700, paidAmount: 33300,
  carriedDebt: 22200, cycleMonths: 1, currentCycleId: 'c1', startDate: '2026-12-01', expiryDate: '2027-01-01', lastPaymentDate: '2026-12-01',
  debtLog: [{ at: 'x', by: 'a', from: 44400, to: 0, reason: 'r' }], installmentPlan: { id: 'i', total: 44400, count: 2, amount: 22200 }, pendingPrice: { salePrice: 88800, costPrice: 1, from: 'x', by: 'a' } };
const PROVIDER = { id: 'pr', name: 'E', plans: [{ id: 'a', name: 'Eco', defaultCost: 11100, defaultSalePrice: 77700 }, { id: 'b', name: 'Max', defaultCost: 22200, defaultSalePrice: 88800 }] };
const change = (collection: string, data: any) => ({ collection, id: data.id, data });

// the worker creates its schema once per start, so all tests share one database
beforeAll(async () => {
  raw = new DatabaseSync(':memory:');
  env = { DB: { prepare: (s: string) => stmt(s), batch: async (l: any[]) => { const out = []; for (const x of l) out.push(await x.all()); return out; }, exec: async (s: string) => raw.exec(s) } };
  await api('/api/setup', { name: 'المدير', username: 'admin', password: 'Test12345!' });
  tokens.admin = (await api('/api/auth/login', { username: 'admin', password: 'Test12345!' })).token;
  for (const [who, role] of [['tech', 'technician'], ['acc', 'accountant']]) {
    await api('/api/users', { name: who, username: who, password: 'Test12345!', role }, 'admin');
    tokens[who] = (await api('/api/auth/login', { username: who, password: 'Test12345!' })).token;
    const r = await api('/api/auth/password', { currentPassword: 'Test12345!', newPassword: 'Test12345!x' }, who);
    if (r.token) tokens[who] = r.token;
  }
}, 30_000);

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  raw.exec('DELETE FROM records');
  await push('admin', [
    change('settings', { id: 'main', ispName: 'N', monthlyTarget: 66600, adSpend: { '2026-12': 66600 }, advisorNotes: '66600', promotions: [], marketingPlan: [{ id: 'm', title: '66600' }] }),
    change('providers', PROVIDER),
    change('payments', { id: 'p1', subscriberId: 's1', amount: 33300, receiptNumber: 'REC-2026-00001', paymentType: 'initial' }),
    change('subscribers', SUB),
    change('devices', { id: 'd1', kind: 'router', model: 'R', status: 'stock', cost: 55500 }),
    change('towers', { id: 'w1', name: 'A', maintenance: [{ id: 'm', lastDone: '2026-01-01', everyDays: 30 }] }),
  ]);
});

describe('server: technician data has no amounts', () => {
  it('pull and every push answer', async () => {
    const got = await pull('tech');
    expect(JSON.stringify(got)).not.toMatch(AMOUNTS);
    expect(got.cols).not.toContain('payments');
    expect(got.records.find((r: any) => r.id === 's1').data).toMatchObject({ name: 'علي', currentCycleId: 'c1', expiryDate: '2027-01-01' });
    expect(JSON.stringify(await pull('acc'))).toMatch(/77700/);
    const res = await push('tech', [
      change('subscribers', { ...redact('subscribers', SUB), phone: '0999' }), // accepted
      change('devices', { id: 'd1', kind: 'router', model: 'R2', status: 'stock' }),
      change('providers', redact('providers', PROVIDER)), // rejected with the current record
      change('settings', { id: 'main', ispName: 'X' }),
      change('payments', { id: 'p1', subscriberId: 's1', amount: 1 }),
      change('towers', { id: 'w1', name: 'A' }),
    ]);
    expect(JSON.stringify(res)).not.toMatch(AMOUNTS);
    expect(res.results.filter((r: any) => r.status === 'rejected').map((r: any) => r.collection).sort()).toEqual(['payments', 'providers', 'settings']);
    expect(row('providers', 'pr')).toEqual(PROVIDER);
  });
  it('an old app version gets nothing instead of a copy it could write back as zeros', async () => {
    await expect(pull('tech', 'full')).rejects.toMatchObject({ status: 409 });
    await expect(api('/api/sync?since=0', undefined, 'tech')).rejects.toMatchObject({ status: 409 });
    await expect(api('/api/sync', { changes: [change('subscribers', { ...SUB, salePrice: 0 })] }, 'tech')).rejects.toMatchObject({ status: 409 });
    await expect(api('/api/sync?since=0', undefined, 'admin')).resolves.toBeTruthy(); // office versions keep working
  });
});

describe('server: a technician edit never changes money', () => {
  const money = ({ phone: _a, ...rest }: any) => rest;
  it('keeps all protected fields, whatever is sent', async () => {
    await push('admin', [change('payments', { id: 'p2', subscriberId: 's1', amount: 10000 }), change('subscribers', { ...SUB, paidAmount: 43300 })]);
    const before = row('subscribers', 's1');
    for (const evil of [
      redact('subscribers', SUB),
      { ...SUB, salePrice: 0, costPrice: 0, paidAmount: 999999, carriedDebt: 0, debtLog: [], installmentPlan: undefined },
      { ...redact('subscribers', SUB), currentCycleId: 'new', cycleMonths: 9, expiryDate: '2030-01-01', planName: 'Max', archived: true },
    ]) {
      const { results } = await push('tech', [change('subscribers', { ...evil, phone: '0999' })]);
      expect(results[0].status).toBe('ok');
      expect(money(row('subscribers', 's1'))).toEqual(money(before));
      expect(row('subscribers', 's1').phone).toBe('0999');
    }
    await push('tech', [change('devices', { id: 'd1', kind: 'router', model: 'R2', status: 'faulty', cost: 1 })]);
    expect(row('devices', 'd1')).toMatchObject({ model: 'R2', status: 'faulty', cost: 55500 });
  });
  it('a new plan gets its price from the provider list', async () => {
    await push('tech', [change('subscribers', { ...redact('subscribers', SUB), planName: 'Max' })]);
    expect(row('subscribers', 's1')).toMatchObject({ planName: 'Max', salePrice: 88800, costPrice: 22200, paidAmount: 33300, carriedDebt: 22200 });
  });
  it('an office record without a price keeps the stored one', async () => {
    await push('admin', [change('subscribers', { ...redact('subscribers', SUB), name: 'حسن' })]);
    expect(row('subscribers', 's1')).toEqual({ ...SUB, name: 'حسن' });
  });
});

describe('server: a technician registers a subscriber', () => {
  const NEW = { id: 'n1', name: 'جديد', username: 'New', planName: 'Eco', upstreamProvider: 'E', startDate: '2026-12-10', expiryDate: '2027-06-10', currentCycleId: 'cn' };
  it('price from the plan, one month, open until paid', async () => {
    const res = await push('tech', [change('subscribers', NEW)]);
    expect(JSON.stringify(res)).not.toMatch(AMOUNTS);
    expect(row('subscribers', 'n1')).toMatchObject({ salePrice: 77700, costPrice: 11100, paidAmount: 0, carriedDebt: 0, expiryDate: '2027-01-10' });
    expect(all('payments')).toHaveLength(1);
  });
  it('cash received: one receipt in the technician name, also when sent twice', async () => {
    for (let i = 0; i < 2; i++) {
      const res = await push('tech', [change('subscribers', { ...NEW, cashReceived: 'tech' })]);
      expect(res.results.map((r: any) => r.collection)).toEqual(['subscribers']);
      expect(JSON.stringify(res)).not.toMatch(AMOUNTS);
    }
    const receipts = all('payments').filter((p: any) => p.subscriberId === 'n1');
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ amount: 77700, collectedBy: 'tech', cycleId: 'cn', paymentType: 'initial' });
    expect(receipts[0].receiptNumber).toMatch(/^REC-\d{4}-\d{5}$/);
    expect(new Set(all('payments').map((p: any) => p.receiptNumber)).size).toBe(2);
    expect(row('subscribers', 'n1')).toMatchObject({ paidAmount: 77700 });
    expect(row('subscribers', 'n1')).not.toHaveProperty('cashReceived');
  });
  it('cash with a plan that no longer exists is written down, not lost', async () => {
    await push('tech', [change('subscribers', { ...NEW, planName: 'Old', notes: 'قرب المدرسة', createdAt: '2026-12-10', cashReceived: 'tech' })]);
    expect(row('subscribers', 'n1').notes).toMatch(/^قرب المدرسة\n.*«Old».*tech نقداً بتاريخ 2026-12-10/);
    expect(all('payments')).toHaveLength(1);
  });
  it('understands the first released format (true): the receipt gets the name of the sender', async () => {
    await push('tech', [change('subscribers', { ...NEW, cashReceived: true })]);
    expect(all('payments').find((p: any) => p.subscriberId === 'n1')).toMatchObject({ amount: 77700, collectedBy: 'tech' });
  });
  it('the receipt does not cover a second payment', async () => {
    await push('tech', [change('subscribers', { ...NEW, cashReceived: 'tech' })]);
    const { results } = await push('acc', [change('subscribers', { ...row('subscribers', 'n1'), paidAmount: 100000 })]);
    expect(results[0].status).toBe('rejected');
  });
  it('applies the new-customer offer, and counts a receipt an old version already made', () => {
    const book = { providers: [PROVIDER], promotions: [{ id: 'o', name: 'O', kind: 'new_price', active: true, value: 0, startDate: '2026-12-01', endDate: '2026-12-31', planPrices: [{ planName: 'Eco', price: 50000 }] } as any] };
    expect(priceNewSubscriber({ ...NEW, cashReceived: 'tech' }, book, 0, '2026-12-10')).toMatchObject({ cash: { amount: 50000, by: 'tech', date: '2026-12-10' }, sub: { salePrice: 77700, cycleDiscount: 27700, cyclePromotionId: 'o', paidAmount: 50000 } });
    expect(priceNewSubscriber({ ...NEW, salePrice: 5, paidAmount: 5 }, book, 40000, '2026-12-10')).toMatchObject({ cash: null, sub: { salePrice: 77700, paidAmount: 40000 } });
    expect(priceNewSubscriber({ ...NEW, startDate: '2027-01-31', expiryDate: '' }, book, 0, '2026-12-10').sub.expiryDate).toBe('2027-02-28');
  });
});

/** One device: the real sync engine against the real worker. The logged-in person can change. */
async function device(who: string) {
  let store: [string, unknown][] = [];
  await setBackend({ load: async () => structuredClone(store), write: async pick => { const m = new Map(store); structuredClone(pick()).forEach(([k, v]) => m.set(k, v)); store = [...m]; } });
  const d = { who, offline: false, pushes: [] as any[], order: [] as string[], views: [] as string[], messages: [] as string[], rejected: [] as string[], local: Object.fromEntries(COLLECTIONS.map(c => [c, [] as any[]])) as Record<string, any[]>, onPull: null as null | (() => void) };
  request.mockImplementation(async (path: string, opts?: any) => {
    if (d.offline) throw new ApiError(0, 'offline', true);
    d.order.push(opts?.body ? 'push' : 'pull');
    if (opts?.body) d.pushes.push(...opts.body.changes);
    const res = await api(path, opts?.body, d.who);
    if (!opts?.body) d.onPull?.();
    return res;
  });
  const adapters = Object.fromEntries(COLLECTIONS.map(c => [c, { get: () => d.local[c], set: (u: any) => { d.local[c] = u(d.local[c]); } }])) as any;
  const role = () => (({ admin: 'admin', acc: 'accountant', tech: 'technician' }) as any)[d.who];
  const engine = new SyncEngine(() => adapters, s => { if (s.message) d.messages.push(s.message); }, () => {}, m => d.rejected.push(...m), () => {}, role, v => d.views.push(v));
  const edit = (c: string, id: string, patch: any) => { d.local[c] = d.local[c].map(x => (x.id === id ? { ...x, ...patch } : x)); };
  const reset = () => { d.pushes = []; d.order = []; d.messages = []; };
  return Object.assign(d, { engine, edit, reset, sync: () => engine.sync() });
}

describe('one device, office and technician', () => {
  it('an existing technician device loses all amounts and deletes nothing on the server', async () => {
    const d = await device('admin');
    await d.sync();
    (d.engine as any).state.view = undefined; // saved by the version before this change
    d.who = 'tech';
    d.edit('subscribers', 's1', { phone: '0888' });
    await d.sync();
    expect(JSON.stringify([d.local, (d.engine as any).state])).not.toMatch(AMOUNTS);
    expect(d.pushes.some(c => c.deleted)).toBe(false);
    expect(d.views).toEqual(['tech']);
    expect(row('subscribers', 's1')).toEqual({ ...SUB, phone: '0888' });
    d.reset(); await d.sync();
    expect(d.pushes).toEqual([]);
    expect(d.rejected).toEqual([]);
    expect(all('payments')).toHaveLength(1);
  });
  it('technician → office: full data before any work, the technician edit survives', async () => {
    const d = await device('tech');
    await d.sync();
    expect(d.engine.needsFullData()).toBe(false);
    d.edit('subscribers', 's1', { phone: '0777' });
    d.local.subscribers = [{ id: 'n2', name: 'جديد', planName: 'Eco', upstreamProvider: 'E', startDate: '2026-12-10', currentCycleId: 'x', cashReceived: 'tech' }, ...d.local.subscribers];
    d.edit('devices', 'd1', { model: 'R9' });
    d.who = 'admin'; d.offline = true;
    await d.sync();
    expect(d.engine.needsFullData()).toBe(true); // still blocked without internet
    d.offline = false; d.reset(); await d.sync();
    expect(d.engine.needsFullData()).toBe(false);
    expect(row('subscribers', 's1')).toEqual({ ...SUB, phone: '0777' });
    expect(row('subscribers', 'n2')).toMatchObject({ salePrice: 77700, paidAmount: 77700 });
    expect(row('devices', 'd1')).toMatchObject({ model: 'R9', cost: 55500 });
    expect(row('settings', 'main')).toMatchObject({ monthlyTarget: 66600, promotions: [] });
    expect(d.local.subscribers.find(s => s.id === 's1')).toEqual({ ...SUB, phone: '0777' });
    expect(d.local.payments).toHaveLength(2);
    d.reset(); await d.sync();
    expect(d.pushes).toEqual([]);
  });
  it('office → technician: an unsent renewal waits for the office and is not lost', async () => {
    const d = await device('admin');
    await d.sync();
    const renewed = { ...SUB, currentCycleId: 'c2', carriedDebt: 66600, paidAmount: 77700, expiryDate: '2027-02-01' };
    d.edit('subscribers', 's1', renewed);
    d.local.payments = [{ id: 'p9', subscriberId: 's1', amount: 77700, paymentType: 'renewal' }, ...d.local.payments];
    d.who = 'tech'; d.reset(); await d.sync();
    expect(d.order).toEqual([]);
    expect(d.messages.at(-1)).toContain('لم تُرفع بعد');
    expect(d.local.subscribers[0].paidAmount).toBe(77700);
    d.who = 'admin'; await d.sync();
    expect(row('subscribers', 's1')).toEqual(renewed);
    expect(row('payments', 'p9')).toBeTruthy();
    d.who = 'tech'; await d.sync();
    expect(d.views).toEqual(['tech']);
    expect(d.local.payments).toEqual([]);
  });
  it('the same with data saved by the previous version', async () => {
    const d = await device('admin');
    await d.sync();
    (d.engine as any).state.view = undefined;
    const renewed = { ...SUB, currentCycleId: 'c2', carriedDebt: 66600, paidAmount: 77700, expiryDate: '2027-02-01' };
    d.edit('subscribers', 's1', renewed);
    d.local.payments = [{ id: 'p9', subscriberId: 's1', amount: 77700, paymentType: 'renewal' }, ...d.local.payments];
    d.who = 'tech'; d.reset(); await d.sync();
    expect(d.order).toEqual([]);
    d.who = 'admin'; await d.sync();
    expect(row('subscribers', 's1')).toEqual(renewed);
    expect(row('payments', 'p9')).toBeTruthy();
  });
  it.each(['tech', 'admin'])('cash taken offline, then the phone corrected: one receipt for the technician (sent by %s)', async sender => {
    const d = await device('tech');
    await d.sync();
    d.offline = true;
    const fresh = { id: 'n3', name: 'جديد', phone: '1', planName: 'Eco', upstreamProvider: 'E', startDate: '2026-12-10', createdAt: '2026-12-10', currentCycleId: 'x', cashReceived: 'tech' };
    d.local.subscribers = [keepProtected('subscribers', fresh, { ...fresh, phone: '2' }), ...d.local.subscribers]; // as handleSaveSubscriber does
    await d.sync();
    d.offline = false; d.who = sender;
    await d.sync();
    expect(row('subscribers', 'n3')).toMatchObject({ phone: '2', paidAmount: 77700, lastPaymentDate: '2026-12-10' });
    expect(all('payments').filter((p: any) => p.subscriberId === 'n3')).toMatchObject([{ amount: 77700, collectedBy: 'tech', date: '2026-12-10' }]);
  });
  it('settings from the server always reach a technician, local defaults do not block them', async () => {
    const d = await device('tech');
    await d.sync();
    d.edit('settings', 'main', { currency: 'IQD' });
    await push('admin', [change('settings', { ...row('settings', 'main'), ispName: 'Neu' })]);
    await d.sync();
    expect(d.local.settings[0].ispName).toBe('Neu');
    expect(d.rejected).toEqual([]);
  });
  it('an edit made while the new copy is loading is kept and sent', async () => {
    const d = await device('admin');
    await d.sync();
    d.who = 'tech';
    d.onPull = () => { d.onPull = null; d.edit('subscribers', 's1', { address: 'الزبير' }); };
    await d.sync(); await d.sync();
    expect(row('subscribers', 's1')).toEqual({ ...SUB, address: 'الزبير' });
    expect(JSON.stringify(d.local)).not.toMatch(AMOUNTS);
  });
});

describe('rules', () => {
  it('needsOffice: only work a technician account could not send', () => {
    const c = (collection: any, data: any, deleted = false) => ({ collection, data, deleted });
    expect(needsOffice(c('subscribers', { ...SUB, phone: '1' }), SUB)).toBe(false);
    expect(needsOffice(c('subscribers', { ...SUB, paidAmount: 1 }), SUB)).toBe(true);
    expect(needsOffice(c('subscribers', SUB), { ...SUB, installmentPlan: { amount: 22200, count: 2, id: 'i', total: 44400 } })).toBe(false); // key order
    expect(needsOffice(c('subscribers', { ...SUB, archived: true }), SUB)).toBe(true);
    expect(needsOffice(c('subscribers', { id: 'x', startDate: 'a', currentCycleId: 'c' }), undefined)).toBe(false);
    expect(needsOffice(c('subscribers', { id: 'x', salePrice: 1 }), undefined)).toBe(true);
    expect(needsOffice(c('payments', { id: 'p' }), undefined)).toBe(true);
    expect(needsOffice(c('expenses', { id: 'e' }), undefined)).toBe(true);
    expect(needsOffice(c('towers', { id: 'w', name: 'A', maintenance: [1] }), { name: 'A', id: 'w' })).toBe(false);
    expect(needsOffice(c('towers', { id: 'w', name: 'B' }), { name: 'A', id: 'w' })).toBe(true);
    expect(needsOffice(c('tickets', undefined, true), { id: 't' })).toBe(false);
    expect(needsOffice(c('settings', { id: 'main', ispName: 'N', currency: 'IQD' }), { id: 'main', ispName: 'N' })).toBe(false);
    expect(needsOffice(c('settings', { id: 'main', ispName: 'X' }), { id: 'main', ispName: 'N' })).toBe(true);
  });
  it('keepProtected restores plan prices by plan', () => {
    expect(keepProtected('providers', PROVIDER, redact('providers', PROVIDER))).toEqual(PROVIDER);
  });
});
