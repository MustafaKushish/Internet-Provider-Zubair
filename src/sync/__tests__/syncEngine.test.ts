import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn());
vi.mock('../api', async orig => ({ ...(await orig<typeof import('../api')>()), apiRequest: request }));

import { flushLocal, LOCAL_KEYS, readLocal, setBackend, writeLocal, type LocalBackend } from '../../utils/localDb';
import { ApiError } from '../api';
import { COLLECTIONS, SyncEngine, type CollectionAdapter, type CollectionName, type SyncStatus } from '../syncEngine';

type Item = { id: string; [k: string]: any };
type Change = { collection: CollectionName; id: string; deleted?: boolean; data?: Item };

/** Device storage that survives a restart, like IndexedDB (values are copied). */
const disk = new Map<string, unknown>();
let diskFull = false;
const backend: LocalBackend = {
  load: async () => structuredClone([...disk]) as [string, unknown][],
  write: async pick => {
    const entries = structuredClone(pick());
    if (diskFull) throw new Error('QuotaExceededError');
    entries.forEach(([k, v]) => disk.set(k, v));
  },
};

/** Small server with the rule that matters: paidAmount may only rise when receipts cover it. */
function makeServer() {
  const records = new Map<string, { collection: CollectionName; id: string; data: Item | null; deleted: boolean; version: number }>();
  const failing = new Set<string>();
  const s = { records, failing, hidden: [] as string[], offline: false, version: 0, pushes: [] as Change[],
    put(collection: CollectionName, data: Item) { records.set(`${collection}/${data.id}`, { collection, id: data.id, data, deleted: false, version: ++s.version }); },
    get: (key: string) => { const r = records.get(key); return r && !r.deleted ? r.data! : undefined; } };
  const receipts = (sid: string) => [...records.values()].filter(r => r.collection === 'payments' && !r.deleted && r.data!.subscriberId === sid).reduce((a, r) => a + r.data!.amount, 0);
  request.mockImplementation(async (path: string, opts?: { body?: { changes: Change[] } }) => {
    if (s.offline) throw Object.assign(new ApiError(0, 'offline'), { offline: true });
    if (!opts?.body) {
      const since = Number(new URL(path, 'http://x').searchParams.get('since'));
      const out = [...records.values()].filter(r => r.version > since).sort((a, b) => a.version - b.version);
      return structuredClone({ epoch: 'e', cols: COLLECTIONS.filter(c => !s.hidden.includes(c)), records: out.filter(r => !s.hidden.includes(r.collection)), cursor: out.at(-1)?.version ?? since, hasMore: false });
    }
    const { changes } = structuredClone(opts.body);
    if (changes.some(c => failing.has(c.id))) throw new ApiError(500, 'خطأ داخلي.');
    s.pushes.push(...changes);
    return {
      results: changes.map(c => {
        const key = `${c.collection}/${c.id}`, cur = records.get(key);
        if (c.collection === 'subscribers' && !c.deleted && cur && (c.data!.paidAmount || 0) > receipts(c.id)) {
          return { collection: c.collection, id: c.id, status: 'rejected', reason: 'no receipt', current: cur };
        }
        records.set(key, { collection: c.collection, id: c.id, data: c.data ?? null, deleted: !!c.deleted, version: ++s.version });
        return { collection: c.collection, id: c.id, status: 'ok', data: c.data, deleted: c.deleted };
      }),
    };
  });
  return s;
}

/** Opens the app on this device: loads the disk, builds the engine. edit() = a user change, as React does it. */
async function open() {
  await setBackend(backend);
  const local = Object.fromEntries(COLLECTIONS.map(c => [c, readLocal<Item[]>(LOCAL_KEYS[c]) || []])) as Record<CollectionName, Item[]>;
  const statuses: SyncStatus[] = [], rejected: string[] = [], recovered: number[] = [];
  const adapters = Object.fromEntries(COLLECTIONS.map(c => [c, {
    get: () => local[c],
    set: (u: (p: Item[]) => Item[]) => { local[c] = u(local[c]); writeLocal(LOCAL_KEYS[c], local[c]); },
  }])) as Record<CollectionName, CollectionAdapter>;
  let authErrors = 0;
  const engine = new SyncEngine(() => adapters, s => statuses.push(s), () => { authErrors++; }, m => rejected.push(...m), n => recovered.push(n));
  engine.trackDeletes();
  const edit = (c: CollectionName, items: Item[]) => { local[c] = items; writeLocal(LOCAL_KEYS[c], items); engine.trackDeletes(); };
  const sync = async () => { await engine.sync(); await flushLocal(); };
  return { get authErrors() { return authErrors; }, local, rejected, recovered, engine, edit, sync, last: () => statuses[statuses.length - 1] };
}
const settle = () => new Promise(r => setTimeout(r));

beforeEach(() => { disk.clear(); diskFull = false; request.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('SyncEngine push', () => {
  it('uploads everything else when one record fails on the server', async () => {
    const s = makeServer(), t = await open();
    t.edit('towers', [{ id: 'w1', name: 'A' }, { id: 'bad', name: 'B' }, { id: 'w2', name: 'C' }]);
    s.failing.add('bad');
    await t.sync();
    expect([...s.records.keys()].sort()).toEqual(['towers/w1', 'towers/w2']);
    expect(t.last()).toMatchObject({ phase: 'error', pending: 1 });
    s.failing.clear();
    await t.sync();
    expect(s.get('towers/bad')).toBeTruthy();
    expect(t.last()).toMatchObject({ phase: 'synced', pending: 0 });
  });

  it('never brings a paid debt back when the receipt itself fails to upload', async () => {
    const s = makeServer(), t = await open();
    t.edit('subscribers', [{ id: 's1', name: 'x', paidAmount: 0 }, { id: 's2', name: 'y', paidAmount: 0 }]);
    await t.sync();
    t.edit('payments', [{ id: 'p1', subscriberId: 's1', amount: 30000 }, { id: 'p2', subscriberId: 's2', amount: 10000 }]);
    t.edit('subscribers', [{ id: 's1', name: 'x', paidAmount: 30000 }, { id: 's2', name: 'y', paidAmount: 10000 }]);
    s.failing.add('p1');
    await t.sync();
    expect(t.rejected).toEqual([]);
    expect(t.local.subscribers.find(x => x.id === 's1')!.paidAmount).toBe(30000); // still paid on this device
    expect(s.get('subscribers/s1')!.paidAmount).toBe(0);                         // waits for its receipt
    expect(s.get('subscribers/s2')!.paidAmount).toBe(10000);                     // others are not blocked
    s.failing.clear();
    await t.sync();
    expect(s.get('subscribers/s1')!.paidAmount).toBe(30000);
    expect(t.last()).toMatchObject({ phase: 'synced', pending: 0 });
  });
});

describe('SyncEngine with a newly visible collection', () => {
  it('gets older records after a role change or an app update, and keeps unsent edits', async () => {
    const s = makeServer(); let t = await open();
    s.hidden = ['payClaims'];
    s.put('payClaims', { id: 'c1', amount: 5 });
    s.put('towers', { id: 'w1', name: 'A' });
    await t.sync(); // technician: the cursor is now past the claim
    expect(t.local.payClaims).toEqual([]);
    s.hidden = [];
    t.edit('towers', [{ id: 'w1', name: 'edited' }]);
    await t.sync(); // office user on the same device
    expect(t.local.payClaims).toEqual([{ id: 'c1', amount: 5 }]);
    expect(s.get('towers/w1')!.name).toBe('edited');
    request.mockClear();
    await t.sync();
    expect(request).toHaveBeenCalledTimes(1); // full pull only once

    // state written by the previous app version has no `cols`
    const st = disk.get(LOCAL_KEYS.syncState) as any; delete st.cols; delete st.shadow.payClaims; disk.delete(LOCAL_KEYS.payClaims);
    t = await open();
    await t.sync();
    expect(t.local.payClaims).toEqual([{ id: 'c1', amount: 5 }]);
    expect(t.local.towers).toEqual([{ id: 'w1', name: 'edited' }]);
  });
});

describe('SyncEngine in a replaced window', () => {
  it('sends nothing more and does not log out', async () => {
    const s = makeServer(), t = await open();
    t.edit('towers', Array.from({ length: 45 }, (_, i) => ({ id: `w${i}` })));
    const run = t.engine.sync();
    t.engine.stop(); // taken over while the first request is on its way
    await run;
    await t.engine.sync();
    expect(s.pushes).toEqual([]);
    expect(t.authErrors).toBe(0);
  });
});

describe('SyncEngine after a restart', () => {
  async function seeded() {
    const s = makeServer(), t = await open();
    t.edit('payments', [{ id: 'p1', subscriberId: 's1', amount: 100 }, { id: 'p2', subscriberId: 's1', amount: 200 }]);
    t.edit('subscribers', [{ id: 's1', name: 'x', paidAmount: 300 }]);
    await t.sync();
    s.pushes.length = 0;
    return { s, t };
  }

  it('restores records missing on the device instead of deleting them on the server', async () => {
    const { s } = await seeded();
    // the old storage kept the sync state but lost newer data
    disk.set(LOCAL_KEYS.payments, [{ id: 'p1', subscriberId: 's1', amount: 100 }]);
    disk.set(LOCAL_KEYS.subscribers, [{ id: 's1', name: 'x', paidAmount: 100 }]);
    const t = await open();
    await t.sync();
    expect(s.pushes).toEqual([]); // neither a delete nor the old, lower paidAmount
    expect(s.get('payments/p2')).toBeTruthy();
    expect(t.local.payments).toHaveLength(2);
    expect(t.local.subscribers[0].paidAmount).toBe(300);
    expect(t.recovered).toEqual([2]);
  });

  it('keeps a subscriber whose receipt was not uploaded yet', async () => {
    const { s } = await seeded();
    disk.set(LOCAL_KEYS.payments, [{ id: 'p9', subscriberId: 's1', amount: 50 }, { id: 'p1', subscriberId: 's1', amount: 100 }]);
    disk.set(LOCAL_KEYS.subscribers, [{ id: 's1', name: 'x', paidAmount: 350 }]);
    const t = await open();
    await t.sync();
    expect(s.get('subscribers/s1')!.paidAmount).toBe(350);
    expect(s.get('payments/p2')).toBeTruthy();
  });

  it('still uploads a delete made offline just before closing the app', async () => {
    const { s, t } = await seeded();
    s.offline = true;
    t.edit('payments', t.local.payments.filter(p => p.id !== 'p2'));
    await settle(); // no sync ran: closed right after the click
    s.offline = false;
    const t2 = await open();
    await t2.sync();
    expect(t2.recovered).toEqual([]);
    expect(s.get('payments/p2')).toBeUndefined();
    expect(s.get('payments/p1')).toBeTruthy();
  });

  it('clears all data offline and uploads it after a restart; undo before that keeps the data', async () => {
    const { s, t } = await seeded();
    s.offline = true;
    const before = t.local.payments;
    t.edit('payments', []); t.edit('payments', before); // undone
    t.edit('subscribers', []);
    await t.sync();
    s.offline = false;
    const t2 = await open();
    await t2.sync();
    expect(s.get('subscribers/s1')).toBeUndefined();
    expect(s.get('payments/p1')).toBeTruthy();
  });

  it('a failed save leaves the older, consistent pair and loses nothing on the server', async () => {
    const { s, t } = await seeded();
    diskFull = true;
    t.edit('payments', [{ id: 'p3', subscriberId: 's1', amount: 5 }, ...t.local.payments]);
    await t.sync();
    expect(s.get('payments/p3')).toBeTruthy();
    diskFull = false;
    s.pushes.length = 0;
    const t2 = await open(); // reopened from the older save
    await t2.sync();
    expect(t2.recovered).toEqual([]);
    expect(s.pushes).toEqual([]);
    expect(t2.local.payments.map(p => p.id).sort()).toEqual(['p1', 'p2', 'p3']);
  });

  it('checks everything with the server once after moving out of a full storage', async () => {
    const { s } = await seeded();
    s.put('subscribers', { id: 's1', name: 'renamed elsewhere', paidAmount: 300 });
    disk.set(LOCAL_KEYS.subscribers, [{ id: 's1', name: 'older copy', paidAmount: 300 }]);
    disk.set(LOCAL_KEYS.syncState, { ...(disk.get(LOCAL_KEYS.syncState) as object), verify: true });
    const t = await open();
    await t.sync();
    expect(s.pushes).toEqual([]);
    expect(t.local.subscribers[0].name).toBe('renamed elsewhere');
    expect((disk.get(LOCAL_KEYS.syncState) as any).verify).toBeUndefined();
  });

  it('an old sync state from a full storage does not push an older paid amount', async () => {
    const { s } = await seeded();
    const oldState = structuredClone(disk.get(LOCAL_KEYS.syncState)) as object;
    // this device paid p3 and uploaded it (the sync state could not be saved any more) ...
    s.put('payments', { id: 'p3', subscriberId: 's1', amount: 50 });
    s.put('subscribers', { id: 's1', name: 'x', paidAmount: 350 });
    disk.set(LOCAL_KEYS.payments, [{ id: 'p3', subscriberId: 's1', amount: 50 }, ...(disk.get(LOCAL_KEYS.payments) as Item[])]);
    disk.set(LOCAL_KEYS.subscribers, [{ id: 's1', name: 'x', paidAmount: 350 }]);
    // ... then another device took p4
    s.put('payments', { id: 'p4', subscriberId: 's1', amount: 100 });
    s.put('subscribers', { id: 's1', name: 'x', paidAmount: 450 });
    disk.set(LOCAL_KEYS.syncState, { ...oldState, verify: true });
    const t = await open();
    await t.sync();
    expect(s.pushes).toEqual([]);
    expect(t.local.subscribers[0].paidAmount).toBe(450);
    expect(t.local.payments.map(p => p.id).sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
  });
});
