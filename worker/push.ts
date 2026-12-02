/**
 * إشعارات الخلفية (Web Push) بلا خدمة خارجية:
 * - كل جهاز يسجّل اشتراكه (endpoint) بعد تفعيل الجرس؛ المستلمون: المدير والمحاسب فقط
 * - cron يومي (07:00 بغداد) يحسب الملخص من بيانات D1 ويرسل «نبضة» فارغة موقّعة بـ VAPID
 * - المتصفح يستيقظ (حتى لو كان التطبيق مغلقاً أو مقفلاً) ويجلب النص من /api/push/digest
 * - مفاتيح VAPID تُنشأ تلقائياً عند أول استخدام وتُحفظ في جدول meta
 */
import { baghdadToday, computeDigest, computeMonthly, digestText, monthlyText, previousMonth, worthSending, type Digest, type DigestSubscriber, type MonthlySummary } from '../shared/digest';
import { generateVapidKeys, vapidAuthorization, type VapidKeys } from '../shared/vapid';
import { updateOutages, type OutageLog } from '../shared/towerUptime';

export const PUSH_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS push_subs (
    endpoint_hash TEXT PRIMARY KEY,
    endpoint TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_ok INTEGER
  )`,
];

const MAX_PER_RUN = 40; // الخطة المجانية: 50 طلباً خارجياً لكل تشغيل
// خدمات الإشعارات المعروفة فقط (حتى لا يُستعمل الخادم لطلبات إلى عناوين أخرى)
const PUSH_HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function isAllowedEndpoint(endpoint: unknown, allowLocal: boolean): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 600) return false;
  try {
    const u = new URL(endpoint);
    if (allowLocal && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true;
    return u.protocol === 'https:' && PUSH_HOSTS.some(re => re.test(u.hostname));
  } catch {
    return false;
  }
}

async function readMeta(db: D1Database, key: string): Promise<string | null> {
  const r = await db.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>();
  return r?.value ?? null;
}

export async function getVapid(db: D1Database): Promise<VapidKeys> {
  let jwk = await readMeta(db, 'vapid_private_jwk');
  let pub = await readMeta(db, 'vapid_public');
  if (!jwk || !pub) {
    const fresh = await generateVapidKeys();
    // INSERT OR IGNORE: لو أنشأ طلبان متزامنان مفاتيح، يفوز الأول ويقرأ الآخر مفتاحه
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO meta (key, value) VALUES ('vapid_private_jwk', ?)`).bind(JSON.stringify(fresh.privateJwk)),
      db.prepare(`INSERT OR IGNORE INTO meta (key, value) VALUES ('vapid_public', ?)`).bind(fresh.publicKey),
    ]);
    jwk = await readMeta(db, 'vapid_private_jwk');
    pub = await readMeta(db, 'vapid_public');
  }
  return { privateJwk: JSON.parse(jwk!), publicKey: pub! };
}

export async function savePushSubscription(db: D1Database, userId: string, role: string, endpoint: string, origin: string): Promise<void> {
  await db.batch([
    db.prepare(`INSERT INTO push_subs (endpoint_hash, endpoint, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(endpoint_hash) DO UPDATE SET user_id = excluded.user_id, role = excluded.role`)
      .bind(await sha256Hex(endpoint), endpoint, userId, role, Date.now()),
    db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('app_origin', ?)`).bind(origin),
  ]);
}

export async function removePushSubscription(db: D1Database, endpoint: string): Promise<void> {
  await db.prepare('DELETE FROM push_subs WHERE endpoint_hash = ?').bind(await sha256Hex(endpoint)).run();
}

interface SubRow { endpoint_hash: string; endpoint: string }

async function loadDigest(db: D1Database): Promise<{ digest: Digest; ispName: string }> {
  const { results } = await db.prepare(`SELECT data FROM records WHERE collection = 'subscribers' AND deleted = 0`).all<{ data: string }>();
  const subs = (results || []).map(r => { try { return JSON.parse(r.data) as DigestSubscriber; } catch { return {}; } });
  const settingsRow = await db.prepare(`SELECT data FROM records WHERE collection = 'settings' AND deleted = 0 LIMIT 1`).first<{ data: string }>();
  let warn = 3, ispName = 'أولاد كشيش';
  try {
    const st = settingsRow ? JSON.parse(settingsRow.data) : {};
    if (Number.isFinite(st.warningDaysBeforeExpiry)) warn = st.warningDaysBeforeExpiry;
    if (typeof st.ispName === 'string' && st.ispName.trim()) ispName = st.ispName.trim();
  } catch { /* الإعدادات الافتراضية */ }
  return { digest: computeDigest(subs, warn, baghdadToday()), ispName };
}

// ---------- أبراج متوقفة (يبلّغ عنها تطبيق ويندوز في المحل) ----------
const TOWER_ALERT_FRESH_MS = 30 * 60_000;

interface TowerAlert { down: string[]; at: number }

async function readTowerAlert(db: D1Database): Promise<TowerAlert | null> {
  const v = await readMeta(db, 'tower_alert');
  try { return v ? JSON.parse(v) as TowerAlert : null; } catch { return null; }
}

/** سجل الانقطاعات (لنسبة توفر الأبراج في اللوحة) */
export async function readOutageLog(db: D1Database): Promise<OutageLog | null> {
  const v = await readMeta(db, 'tower_outages');
  try { return v ? JSON.parse(v) as OutageLog : null; } catch { return null; }
}

/** يحفظ قائمة الأبراج المتوقفة؛ عند توقف برج جديد يُرسل إشعاراً فورياً للمدير والمحاسب */
export async function reportTowers(db: D1Database, down: string[]): Promise<{ sent: number }> {
  const names = [...new Set(down.map(n => String(n).trim().slice(0, 60)).filter(Boolean))].slice(0, 40);
  const prev = await readTowerAlert(db);
  await db.prepare(`INSERT INTO meta (key, value) VALUES ('tower_alert', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    .bind(JSON.stringify({ down: names, at: Date.now() })).run();
  const log = updateOutages(await readOutageLog(db), names, Date.now());
  await db.prepare(`INSERT INTO meta (key, value) VALUES ('tower_outages', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    .bind(JSON.stringify(log)).run();
  const fresh = names.filter(n => !(prev?.down || []).includes(n));
  if (!fresh.length) return { sent: 0 };
  const { results } = await db.prepare(`SELECT endpoint_hash, endpoint FROM push_subs WHERE role IN ('admin', 'accountant') LIMIT ${MAX_PER_RUN}`).all<SubRow>();
  if (!results?.length) return { sent: 0 };
  const keys = await getVapid(db), subject = await subjectFor(db);
  const codes = await Promise.all(results.map(r => sendTickle(db, keys, r, subject)));
  return { sent: codes.filter(c => c >= 200 && c < 300).length };
}

// ---------- إشعار فوري عام (بلاغ من مشترك، تقرير شهري…): النص يُحفظ ويُعرض عند وصول النبضة ----------
const LIVE_ALERT_FRESH_MS = 30 * 60_000;

export async function sendLiveAlert(db: D1Database, title: string, body: string, freshMs = LIVE_ALERT_FRESH_MS): Promise<number> {
  await db.prepare(`INSERT INTO meta (key, value) VALUES ('live_alert', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    .bind(JSON.stringify({ title, body, at: Date.now(), until: Date.now() + freshMs })).run();
  const { results } = await db.prepare(`SELECT endpoint_hash, endpoint FROM push_subs WHERE role IN ('admin', 'accountant') LIMIT ${MAX_PER_RUN}`).all<SubRow>();
  if (!results?.length) return 0;
  const keys = await getVapid(db), subject = await subjectFor(db);
  const codes = await Promise.all(results.map(r => sendTickle(db, keys, r, subject)));
  return codes.filter(c => c >= 200 && c < 300).length;
}

/** نص الإشعار لجهاز مسجّل (يطلبه الـ service worker عند وصول النبضة) */
export async function digestForDevice(db: D1Database, endpointHash: string): Promise<{ title: string; body: string } | null> {
  const row = await db.prepare('SELECT endpoint_hash FROM push_subs WHERE endpoint_hash = ?').bind(endpointHash).first();
  if (!row) return null;
  // إنذار أبراج حديث له الأولوية على الملخص اليومي (أسماء الأبراج ليست بيانات مشتركين)
  const alert = await readTowerAlert(db);
  if (alert && alert.down.length && Date.now() - alert.at < TOWER_ALERT_FRESH_MS) {
    return { title: alert.down.length === 1 ? '⚠️ برج لا يستجيب' : `⚠️ ${alert.down.length} أبراج لا تستجيب`, body: alert.down.join('، ') };
  }
  const live = await readMeta(db, 'live_alert');
  try {
    const a = live ? JSON.parse(live) as { title: string; body: string; until: number } : null;
    if (a && Date.now() < a.until) return { title: a.title, body: a.body };
  } catch { /* الملخص العادي */ }
  const { digest, ispName } = await loadDigest(db);
  return digestText(digest, ispName);
}

async function sendTickle(db: D1Database, keys: VapidKeys, row: SubRow, subject: string): Promise<number> {
  try {
    const res = await fetch(row.endpoint, {
      method: 'POST',
      headers: { Authorization: await vapidAuthorization(keys, row.endpoint, subject), TTL: '43200', Urgency: 'normal' },
    });
    if (res.status === 404 || res.status === 410) {
      await db.prepare('DELETE FROM push_subs WHERE endpoint_hash = ?').bind(row.endpoint_hash).run(); // الجهاز ألغى الاشتراك
    } else if (res.ok) {
      await db.prepare('UPDATE push_subs SET last_ok = ? WHERE endpoint_hash = ?').bind(Date.now(), row.endpoint_hash).run();
    }
    return res.status;
  } catch {
    return 0;
  }
}

async function subjectFor(db: D1Database): Promise<string> {
  return (await readMeta(db, 'app_origin')) || 'mailto:admin@example.com';
}

/** تجربة فورية لأجهزة المستخدم الحالي */
export async function sendTestToUser(db: D1Database, userId: string): Promise<number[]> {
  const { results } = await db.prepare('SELECT endpoint_hash, endpoint FROM push_subs WHERE user_id = ? LIMIT 10').bind(userId).all<SubRow>();
  const keys = await getVapid(db), subject = await subjectFor(db);
  return Promise.all((results || []).map(r => sendTickle(db, keys, r, subject)));
}

/** يعمل من cron يومياً: يرسل فقط إذا وُجد من ينتهي اشتراكه قريباً أو انتهى مؤخراً */
export async function runDailyPush(db: D1Database): Promise<{ sent: number; skipped: string | null }> {
  const { digest } = await loadDigest(db);
  if (!worthSending(digest)) return { sent: 0, skipped: 'لا تنبيهات اليوم' };
  const { results } = await db.prepare(`SELECT endpoint_hash, endpoint FROM push_subs WHERE role IN ('admin', 'accountant') LIMIT ${MAX_PER_RUN}`).all<SubRow>();
  if (!results?.length) return { sent: 0, skipped: 'لا توجد أجهزة مسجلة' };
  const keys = await getVapid(db), subject = await subjectFor(db);
  const codes = await Promise.all(results.map(r => sendTickle(db, keys, r, subject)));
  return { sent: codes.filter(c => c >= 200 && c < 300).length, skipped: null };
}

// ---------- التقرير الشهري: أول كل شهر (بتوقيت بغداد) مرة واحدة ----------
async function loadAll(db: D1Database, collection: string): Promise<any[]> {
  const { results } = await db.prepare('SELECT data FROM records WHERE collection = ? AND deleted = 0').bind(collection).all<{ data: string }>();
  return (results || []).map(r => { try { return JSON.parse(r.data); } catch { return {}; } });
}

export async function monthlySummary(db: D1Database, month: string): Promise<{ summary: MonthlySummary; ispName: string }> {
  const [payments, expenses, subs] = await Promise.all([loadAll(db, 'payments'), loadAll(db, 'expenses'), loadAll(db, 'subscribers')]);
  const { ispName } = await loadDigest(db);
  return { summary: computeMonthly(month, payments, expenses, subs), ispName };
}

/** يعيد true إذا أُرسل تقرير الشهر اليوم */
export async function runMonthlyPush(db: D1Database, today = baghdadToday()): Promise<boolean> {
  if (!today.endsWith('-01')) return false;
  const month = previousMonth(today);
  if ((await readMeta(db, 'monthly_sent')) === month) return false;
  const { summary, ispName } = await monthlySummary(db, month);
  const t = monthlyText(summary, ispName);
  await db.prepare(`INSERT INTO meta (key, value) VALUES ('monthly_sent', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(month).run();
  await sendLiveAlert(db, t.title, t.body, 12 * 3600_000);
  return true;
}
