/**
 * أرقام الوصولات والتذاكر، والبحث السريع في الوصولات.
 *
 * الفهرسان يعتمدان على تعبير json_valid حتى لا يوقف سجل تالف إنشاءهما، والاستعلام يجب أن يستعمل
 * التعبير نفسه حرفياً (والشرط `collection = 'payments'` نصاً لا متغيراً) حتى تستعمله قاعدة البيانات.
 */
const field = (name: string) => `CASE WHEN json_valid(data) THEN json_extract(data, '$.${name}') END`;

export const RECEIPT_INDEXES = [
  `CREATE INDEX IF NOT EXISTS records_receipt_no ON records(collection, ${field('receiptNumber')}) WHERE collection = 'payments'`,
  `CREATE INDEX IF NOT EXISTS records_receipt_sub ON records(collection, ${field('subscriberId')}, version) WHERE collection = 'payments'`,
];

/** مجموع وصولات مشترك بعد نسخة معيّنة: (version, subscriberId) */
export const PAID_SINCE_SQL = `SELECT COALESCE(SUM(CAST(json_extract(data, '$.amount') AS INTEGER)), 0) AS total FROM records
  WHERE collection = 'payments' AND deleted = 0 AND version > ? AND ${field('subscriberId')} = ?`;

const SPECS = [
  { collection: 'payments', name: 'receiptNumber', re: /^(REC-\d{4}-)(\d+)$/, pad: 5 },
  { collection: 'tickets', name: 'ticketNumber', re: /^(TKT-\d{2}-)(\d+)$/, pad: 4 },
] as const;

/** أصحاب أرقام محددة (json) — لا يقرأ بقية الوصولات */
export const ownersSql = (collection: string, name: string) =>
  `SELECT id, ${field(name)} AS num FROM records
   WHERE collection = '${collection}' AND deleted = 0 AND ${field(name)} IN (SELECT value FROM json_each(?))`;
/** أعلى رقم لبادئة: (بداية الرقم، البادئة، نهاية المجال) — فقط عند وجود تكرار */
export const maxSql = (collection: string, name: string) =>
  `SELECT MAX(CAST(substr(${field(name)}, ?) AS INTEGER)) AS top FROM records
   WHERE collection = '${collection}' AND deleted = 0 AND ${field(name)} >= ? AND ${field(name)} < ?`;

interface SeqChange { collection: string; id: string; deleted?: boolean; data?: any }

/** يمنع تكرار أرقام الوصولات والتذاكر عندما تنشئ أجهزة مختلفة وصولاً في نفس الوقت */
export async function fixSequenceNumbers(db: D1Database, accepted: { change: SeqChange; isNew: boolean }[]): Promise<void> {
  for (const spec of SPECS) {
    const fresh = accepted
      .filter(a => a.isNew && !a.change.deleted && a.change.collection === spec.collection)
      .map(a => ({ change: a.change, m: spec.re.exec(String(a.change.data?.[spec.name] || '')) }))
      .filter((f): f is { change: SeqChange; m: RegExpExecArray } => !!f.m);
    if (!fresh.length) continue;
    const { results } = await db.prepare(ownersSql(spec.collection, spec.name))
      .bind(JSON.stringify(fresh.map(f => f.m[0]))).all<{ id: string; num: string }>();
    const used = new Map(results.map(r => [r.num, r.id]));
    const top = new Map<string, number>();
    for (const { change, m } of fresh) {
      const [num, prefix] = m;
      const owner = used.get(num);
      if (!owner || owner === change.id) { used.set(num, change.id); continue; }
      if (!top.has(prefix)) {
        const row = await db.prepare(maxSql(spec.collection, spec.name)).bind(prefix.length + 1, prefix, `${prefix}:`).first<{ top: number | null }>();
        top.set(prefix, Math.max(row?.top || 0, ...fresh.filter(f => f.m[1] === prefix).map(f => parseInt(f.m[2], 10))));
      }
      const next = top.get(prefix)! + 1;
      top.set(prefix, next);
      const renamed = `${prefix}${String(next).padStart(spec.pad, '0')}`;
      change.data = { ...change.data, [spec.name]: renamed };
      used.set(renamed, change.id);
    }
  }
}
