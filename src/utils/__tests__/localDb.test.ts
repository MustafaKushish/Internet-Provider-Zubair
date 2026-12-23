import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkWindow, claimWindow, flushLocal, getStorageHealth, LOCAL_KEYS as K, localStorageBackend, NEAR_FULL_CHARS, readLegacy, readLocal, setBackend, writeLocal, writeLocalIfChanged } from '../localDb';

const settle = () => new Promise(r => setTimeout(r));
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('localDb', () => {
  it('writes data and sync state changed together in one transaction', async () => {
    const writes: string[][] = [];
    await setBackend({ load: async () => [], write: async pick => { writes.push(pick().map(([k]) => k)); } });
    writeLocal(K.syncState, { cursor: 1 });
    writeLocal(K.payments, [1]);
    await settle();
    expect(writes).toEqual([[K.payments, K.syncState]]);
    const list = readLocal(K.payments);
    writeLocalIfChanged(K.payments, list);
    await settle();
    expect(writes).toHaveLength(1);
  });

  it('stops writing as soon as another window took over', async () => {
    const ls = new Map<string, string>(), writes: string[][] = [], lost = vi.fn();
    vi.stubGlobal('localStorage', { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => { ls.set(k, v); } });
    await setBackend({ load: async () => [], write: async pick => { writes.push(pick().map(([k]) => k)); } });
    claimWindow(lost);
    writeLocal(K.payments, [1]);
    await settle();
    expect(checkWindow()).toBe(true);
    ls.set('sas_plus_local_db_owner', 'other window');
    writeLocal(K.payments, [2]);
    await settle();
    expect(writes).toHaveLength(1);
    expect(lost).toHaveBeenCalledExactlyOnceWith(true); // the last change was not saved here
    expect(getStorageHealth()).toBe('ok');
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('reports a failing save, keeps the change and saves it later', async () => {
    let full = true;
    const saved = new Map<string, unknown>();
    await setBackend({ load: async () => [], write: async pick => { const e = pick(); if (full) throw new Error('quota'); e.forEach(([k, v]) => saved.set(k, v)); } });
    writeLocal(K.payments, ['receipt']);
    await settle();
    expect(getStorageHealth()).toBe('failing');
    full = false;
    await flushLocal();
    expect(getStorageHealth()).toBe('ok');
    expect(saved.get(K.payments)).toEqual(['receipt']);
  });

  it('never stores the sync state when the data did not fit (localStorage fallback)', async () => {
    const m = new Map<string, string>();
    await setBackend(localStorageBackend({ getItem: k => m.get(k) ?? null, setItem: (k, v) => { if (k === K.payments) throw new Error('quota'); m.set(k, v); } }));
    writeLocal(K.syncState, { cursor: 9 });
    writeLocal(K.payments, [1]);
    await settle();
    expect(m.has(K.syncState)).toBe(false);
  });

  it('asks for a check with the server when the old storage was nearly full', () => {
    const read = (payments: string) => {
      const m: Record<string, string> = { [K.payments]: payments, [K.syncState]: '{"initialized":true}', [K.tickets]: '{broken' };
      return Object.fromEntries(readLegacy({ getItem: k => m[k] ?? null })) as any;
    };
    expect(read('[1]')).toEqual({ [K.payments]: [1], [K.syncState]: { initialized: true } });
    expect(read(`["${'x'.repeat(NEAR_FULL_CHARS)}"]`)[K.syncState].verify).toBe(true);
  });
});
