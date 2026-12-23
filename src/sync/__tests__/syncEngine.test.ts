import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
});

const request = vi.hoisted(() => vi.fn());
vi.mock('../api', async orig => ({ ...(await orig<typeof import('../api')>()), apiRequest: request }));

import { ApiError } from '../api';
import { COLLECTIONS, SyncEngine, type CollectionAdapter, type CollectionName, type SyncStatus } from '../syncEngine';

type Item = { id: string; [k: string]: any };
type Change = { collection: CollectionName; id: string; deleted?: boolean; data?: Item };

/** Small server with the rule that matters: paidAmount may only rise when receipts cover it. */
function setup() {
  const server = new Map<string, { collection: CollectionName; id: string; data: Item }>();
  const failing = new Set<string>();
  const local = Object.fromEntries(COLLECTIONS.map(c => [c, [] as Item[]])) as Record<CollectionName, Item[]>;
  const statuses: SyncStatus[] = [];
  const rejected: string[] = [];
  const receipts = (sid: string) => [...server.values()].filter(r => r.collection === 'payments' && r.data.subscriberId === sid).reduce((a, r) => a + r.data.amount, 0);

  request.mockImplementation(async (_path: string, opts?: { body?: { changes: Change[] } }) => {
    if (!opts?.body) return { epoch: 'e', records: [], cursor: 1, hasMore: false };
    const { changes } = opts.body;
    if (changes.some(c => failing.has(c.id))) throw new ApiError(500, 'خطأ داخلي.');
    return {
      results: changes.map(c => {
        const key = `${c.collection}/${c.id}`, cur = server.get(key);
        if (c.collection === 'subscribers' && cur && (c.data!.paidAmount || 0) > receipts(c.id)) {
          return { collection: c.collection, id: c.id, status: 'rejected', reason: 'no receipt', current: { ...cur, version: 1, deleted: false } };
        }
        server.set(key, { collection: c.collection, id: c.id, data: c.data! });
        return { collection: c.collection, id: c.id, status: 'ok', data: c.data };
      }),
    };
  });

  const adapters = Object.fromEntries(COLLECTIONS.map(c => [c, {
    get: () => local[c],
    set: (u: (p: Item[]) => Item[]) => { local[c] = u(local[c]); },
  }])) as Record<CollectionName, CollectionAdapter>;
  const engine = new SyncEngine(() => adapters, s => statuses.push(s), () => {}, m => rejected.push(...m));
  return { server, failing, local, rejected, engine, last: () => statuses[statuses.length - 1] };
}

beforeEach(() => { store.clear(); request.mockReset(); });

describe('SyncEngine push', () => {
  it('uploads everything else when one record fails on the server', async () => {
    const t = setup();
    t.local.towers = [{ id: 'w1', name: 'A' }, { id: 'bad', name: 'B' }, { id: 'w2', name: 'C' }];
    t.failing.add('bad');
    await t.engine.sync();
    expect([...t.server.keys()].sort()).toEqual(['towers/w1', 'towers/w2']);
    expect(t.last()).toMatchObject({ phase: 'error', pending: 1 });
    t.failing.clear();
    await t.engine.sync();
    expect(t.server.has('towers/bad')).toBe(true);
    expect(t.last()).toMatchObject({ phase: 'synced', pending: 0 });
  });

  it('never brings a paid debt back when the receipt itself fails to upload', async () => {
    const t = setup();
    t.local.subscribers = [{ id: 's1', name: 'x', paidAmount: 0 }, { id: 's2', name: 'y', paidAmount: 0 }];
    await t.engine.sync();

    t.local.payments = [{ id: 'p1', subscriberId: 's1', amount: 30000 }, { id: 'p2', subscriberId: 's2', amount: 10000 }];
    t.local.subscribers = [{ id: 's1', name: 'x', paidAmount: 30000 }, { id: 's2', name: 'y', paidAmount: 10000 }];
    t.failing.add('p1');
    await t.engine.sync();
    expect(t.rejected).toEqual([]);
    expect(t.local.subscribers.find(s => s.id === 's1')!.paidAmount).toBe(30000); // still paid on this device
    expect(t.server.get('subscribers/s1')!.data.paidAmount).toBe(0);              // waits for its receipt
    expect(t.server.get('subscribers/s2')!.data.paidAmount).toBe(10000);          // others are not blocked

    t.failing.clear();
    await t.engine.sync();
    expect(t.server.get('subscribers/s1')!.data.paidAmount).toBe(30000);
    expect(t.last()).toMatchObject({ phase: 'synced', pending: 0 });
  });
});
