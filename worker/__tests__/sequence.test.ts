import { beforeEach, describe, expect, it } from 'vitest';
import { fixSequenceNumbers, maxSql, ownersSql, PAID_SINCE_SQL, RECEIPT_INDEXES } from '../sequence';

// real SQLite (built into Node), wrapped like D1
const { DatabaseSync } = (globalThis as any).process.getBuiltinModule('node:sqlite');
let raw: any, queries = 0;
const db = {
  prepare: (sql: string) => {
    const make = (args: unknown[]) => ({
      bind: (...a: unknown[]) => make(a),
      all: async () => { queries++; return { results: raw.prepare(sql).all(...args) }; },
      first: async () => { queries++; return raw.prepare(sql).get(...args) ?? null; },
    });
    return make([]);
  },
} as any;
let v = 0;
const insert = (collection: string, id: string, data: unknown, deleted = 0) =>
  raw.prepare('INSERT INTO records VALUES (?, ?, ?, ?, ?)').run(collection, id, typeof data === 'string' ? data : JSON.stringify(data), deleted, ++v);
const pay = (id: string, receiptNumber: string) => ({ isNew: true, change: { collection: 'payments', id, data: { id, receiptNumber } } });
const plan = (sql: string, ...args: unknown[]) => raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args).map((r: any) => r.detail).join(' | ');

beforeEach(() => {
  raw = new DatabaseSync(':memory:');
  raw.exec('CREATE TABLE records (collection TEXT, id TEXT, data TEXT, deleted INTEGER, version INTEGER, PRIMARY KEY (collection, id))');
  raw.exec('CREATE INDEX records_version ON records(version)');
  v = 0; queries = 0;
  insert('payments', 'bad', '{broken'); // a corrupt record must not break the index or the queries
  for (let i = 1; i <= 40; i++) insert('payments', `p${i}`, { subscriberId: `s${i % 4}`, amount: 1000, receiptNumber: `REC-2026-${String(i).padStart(5, '0')}` });
  RECEIPT_INDEXES.forEach(s => raw.exec(s));
});

describe('receipt numbers', () => {
  it('keeps a free number and needs only one query', async () => {
    const a = [pay('n1', 'REC-2026-00041'), pay('n2', 'REC-2026-00042')];
    await fixSequenceNumbers(db, a);
    expect(a.map(x => x.change.data.receiptNumber)).toEqual(['REC-2026-00041', 'REC-2026-00042']);
    expect(queries).toBe(1);
  });
  it('renames numbers taken on the server or twice in the same push', async () => {
    const a = [pay('n1', 'REC-2026-00040'), pay('n2', 'REC-2026-00041'), pay('n3', 'REC-2026-00041')];
    await fixSequenceNumbers(db, a);
    expect(a.map(x => x.change.data.receiptNumber)).toEqual(['REC-2026-00042', 'REC-2026-00041', 'REC-2026-00043']);
    expect(queries).toBe(2);
  });
  it('compares numerically beyond the padding, per year, and ignores deleted receipts', async () => {
    insert('payments', 'big', { receiptNumber: 'REC-2026-100000' });
    insert('payments', 'gone', { receiptNumber: 'REC-2026-200000' }, 1);
    insert('payments', 'other', { receiptNumber: 'REC-2027-300000' });
    const a = [pay('n1', 'REC-2026-00001')];
    await fixSequenceNumbers(db, a);
    expect(a[0].change.data.receiptNumber).toBe('REC-2026-100001');
  });
  it('handles tickets', async () => {
    insert('tickets', 't1', { ticketNumber: 'TKT-26-0007' });
    const a = [{ isNew: true, change: { collection: 'tickets', id: 't2', data: { ticketNumber: 'TKT-26-0007' } } }];
    await fixSequenceNumbers(db, a);
    expect(a[0].change.data.ticketNumber).toBe('TKT-26-0008');
  });
});

describe('query plans', () => {
  it('uses the indexes instead of reading every receipt', () => {
    expect(plan(ownersSql('payments', 'receiptNumber'), '["REC-2026-00001"]')).toContain('records_receipt_no');
    expect(plan(maxSql('payments', 'receiptNumber'), 10, 'REC-2026-', 'REC-2026-:')).toContain('records_receipt_no');
    expect(plan(PAID_SINCE_SQL, 0, 's1')).toContain('records_receipt_sub');
    expect(raw.prepare(PAID_SINCE_SQL).get(0, 's1').total).toBe(10000);
    expect(raw.prepare(PAID_SINCE_SQL).get(v - 4, 's1').total).toBe(1000);
  });
});
