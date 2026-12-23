// نسخ احتياطية تلقائية على الخادم: كل ليلة (cron) تُحفظ نسخة مضغوطة من كل البيانات في D1، وتبقى آخر 14 نسخة.
// صيغة الملف نفس صيغة «تحميل نسخة احتياطية» في الإعدادات، فتُستعاد بنفس الزر. كلمات مرور الموظفين لا تدخل النسخة.

export const BACKUP_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS backups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    kind TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    raw_bytes INTEGER NOT NULL,
    counts TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS backup_chunks (
    backup_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (backup_id, seq)
  )`,
];

export const BACKUP_KEEP = 14;
const CHUNK_BYTES = 800_000; // حد صف D1 حوالي 2 ميغابايت

const ARRAY_KEYS = ['subscribers', 'payments', 'tickets', 'providers', 'towers', 'expenses', 'devices', 'leads', 'cashCloses', 'payClaims'] as const;

/** يبني كائن النسخة من صفوف records (دالة صرفة، مختبرة) */
export function buildBackupObject(rows: Array<{ collection: string; data: string | null }>, now = new Date()) {
  const out: Record<string, unknown> = { version: '1.2', exportedAt: now.toISOString(), source: 'server' };
  const lists: Record<string, unknown[]> = Object.fromEntries(ARRAY_KEYS.map(k => [k, []]));
  let settings: unknown = undefined;
  for (const r of rows) {
    if (!r.data) continue;
    let d: unknown;
    try { d = JSON.parse(r.data); } catch { continue; }
    if (r.collection === 'settings') { if (settings === undefined) settings = d; continue; }
    if (r.collection in lists) lists[r.collection].push(d);
  }
  Object.assign(out, lists);
  if (settings !== undefined) out.settings = settings;
  const counts = Object.fromEntries(ARRAY_KEYS.map(k => [k, lists[k].length]));
  return { backup: out, counts };
}

export async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

export async function createBackup(db: D1Database, kind: 'auto' | 'manual') {
  const { results } = await db.prepare('SELECT collection, data FROM records WHERE deleted = 0').all<{ collection: string; data: string | null }>();
  const { backup, counts } = buildBackupObject(results || []);
  const text = JSON.stringify(backup);
  const packed = await gzip(text);
  const at = Date.now();
  const row = await db
    .prepare('INSERT INTO backups (at, kind, bytes, raw_bytes, counts) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(at, kind, packed.length, text.length, JSON.stringify(counts))
    .first<{ id: number }>();
  const id = row!.id;
  const stmts: D1PreparedStatement[] = [];
  for (let seq = 0, off = 0; off < packed.length; seq++, off += CHUNK_BYTES) {
    stmts.push(db.prepare('INSERT INTO backup_chunks (backup_id, seq, data) VALUES (?, ?, ?)').bind(id, seq, packed.subarray(off, off + CHUNK_BYTES)));
  }
  // آخر 14 نسخة فقط
  const old = await db.prepare('SELECT id FROM backups ORDER BY at DESC LIMIT -1 OFFSET ?').bind(BACKUP_KEEP).all<{ id: number }>();
  for (const o of old.results || []) {
    stmts.push(db.prepare('DELETE FROM backup_chunks WHERE backup_id = ?').bind(o.id));
    stmts.push(db.prepare('DELETE FROM backups WHERE id = ?').bind(o.id));
  }
  if (stmts.length) await db.batch(stmts);
  return { id, at, kind, bytes: packed.length, counts };
}

export async function listBackups(db: D1Database) {
  const { results } = await db.prepare('SELECT id, at, kind, bytes, raw_bytes, counts FROM backups ORDER BY at DESC LIMIT ?').bind(BACKUP_KEEP).all<{
    id: number; at: number; kind: string; bytes: number; raw_bytes: number; counts: string;
  }>();
  return (results || []).map(r => ({ id: r.id, at: r.at, kind: r.kind, bytes: r.bytes, rawBytes: r.raw_bytes, counts: JSON.parse(r.counts || '{}') }));
}

/** محتوى النسخة كنص JSON (أو null إن لم توجد) */
export async function readBackup(db: D1Database, id: number): Promise<string | null> {
  const { results } = await db.prepare('SELECT data FROM backup_chunks WHERE backup_id = ? ORDER BY seq').bind(id).all<{ data: ArrayBuffer | number[] }>();
  if (!results?.length) return null;
  const parts = results.map(r => new Uint8Array(r.data as ArrayBuffer));
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { all.set(p, off); off += p.length; }
  return gunzip(all);
}
