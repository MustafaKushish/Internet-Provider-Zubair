/**
 * واجهة المزامنة لمنظومة ساس بلس على Cloudflare Workers + D1
 *
 * - تسجيل الدخول والصلاحيات تُفحص هنا على الخادم (لا في المتصفح)
 * - كلمات مرور الموظفين محفوظة كـ PBKDF2 (لا تُرسل للمتصفح أبداً)
 * - البيانات (مشتركين، وصولات، تذاكر، مزودين، أبراج، إعدادات) تُخزَّن كسجلات JSON
 *   لكل منها رقم نسخة متصاعد، والأجهزة تسحب ما تغيّر منذ آخر رقم رأته
 */

import { mergeMaintenanceDone } from '../shared/maintenance';
import { firstReceipt, keepProtected, planChanged, priceNewSubscriber, redact, repriceForPlan, type PriceBook } from '../shared/techView';
import { fixSequenceNumbers, PAID_SINCE_SQL, RECEIPT_INDEXES } from './sequence';
import { appendError, isTransientError, safePath, type ServerErrorEntry } from '../shared/serverErrors';
import { handleAdvisorChat, advisorStatus } from './advisor';
import { BACKUP_SCHEMA, createBackup, listBackups, readBackup } from './backup';
import { PORTAL_ISSUES, buildPayClaim, buildPortalTicket, claimsOf, nextTicketNumberFrom, portalAccount, portalSigs, portalSubscriber, rotatePortalSecret, type PortalIssue } from './portal';
import { TOTP_SCHEMA, newRecoveryCodes, newSecret, normalizeRecovery, otpauthUri, verifyTotp } from './totp';
import { COLLECTION_NAMES, COLLECTION_RULES, HIDDEN_FROM, OFFICE_ROLES, isRole, type Collection, type Role } from '../shared/access';
import { remainingDebtOf, verifyCycleDiscount, verifyNewCustomerDiscount, type Promotion } from '../shared/promotions';
import { baghdadToday } from '../shared/digest';
import { PUSH_SCHEMA, digestForDevice, getVapid, isAllowedEndpoint, removePushSubscription, runDailyPush, savePushSubscription, sendTestToUser , monthlySummary, readOutageLog, reportTowers, runMonthlyPush, sendLiveAlert } from './push';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  ANTHROPIC_API_KEY?: string; // سرّ في Cloudflare للمستشار الذكي (اختياري، مدفوع)
  GEMINI_API_KEY?: string;    // سرّ في Cloudflare (Google AI Studio، مجاني ضمن حدود)
  GEMINI_MODEL?: string;
  WORKERS_AI_MODEL?: string;
  AI?: { run: (model: string, input: any) => Promise<any> }; // Cloudflare Workers AI
}

const RULES = COLLECTION_RULES;

const SESSION_HOURS = 24;
// «تذكرني على هذا الجهاز»: جلسة طويلة تتجدد عند الاستعمال (فتح التطبيق أو المزامنة)
const REMEMBER_DAYS = 60;
const DAY_MS = 86_400_000;
// الخطة المجانية في Cloudflare تسمح بـ 10ms من وقت المعالج لكل طلب؛ 5000 دورة ≈ 3ms.
// الحماية من التخمين يوفرها أيضاً قفل الحساب بعد 10 محاولات خاطئة.
const PBKDF2_ITERATIONS = 5_000;
const MAX_FAILED_LOGINS = 10;
const LOCKOUT_MINUTES = 15;
const MAX_CHANGES_PER_PUSH = 20; // الخطة المجانية: 50 استعلاماً لكل طلب
const MAX_RECORD_BYTES = 100_000;
const PULL_LIMIT = 200;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS staff_users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    role TEXT NOT NULL,
    phone TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_login TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS login_failures (
    username TEXT PRIMARY KEY COLLATE NOCASE,
    count INTEGER NOT NULL,
    last_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS records (
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT,
    deleted INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by TEXT,
    PRIMARY KEY (collection, id)
  )`,
  `CREATE INDEX IF NOT EXISTS records_version ON records(version)`,
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `INSERT OR IGNORE INTO meta (key, value) VALUES ('version', '0')`,
  `INSERT OR IGNORE INTO meta (key, value) VALUES ('epoch', lower(hex(randomblob(8))))`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    user_id TEXT,
    user_name TEXT,
    collection TEXT NOT NULL,
    record_id TEXT NOT NULL,
    action TEXT NOT NULL,
    summary TEXT,
    fields TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log(at)`,
  ...PUSH_SCHEMA,
  ...BACKUP_SCHEMA,
  ...TOTP_SCHEMA,
  `CREATE TABLE IF NOT EXISTS ai_usage (
    user_id TEXT NOT NULL,
    day TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (user_id, day)
  )`,
];

/** بصمة المخطط: تتغير وحدها مع أي تعديل في SCHEMA أو الفهارس */
const SCHEMA_TAG = (() => {
  let h = 5381;
  for (const ch of [...SCHEMA, ...RECEIPT_INDEXES].join(';')) h = (Math.imul(h, 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
})();

/** استعلام واحد عادةً؛ إنشاء الجداول والفهارس فقط عند أول تشغيل أو بعد تغيير المخطط (حد 50 استعلاماً لكل طلب) */
async function prepareSchema(db: D1Database): Promise<void> {
  const tag = await db.prepare(`SELECT value FROM meta WHERE key = 'schema'`).first<{ value: string }>().catch(() => null);
  if (tag?.value === SCHEMA_TAG) return;
  await db.batch(SCHEMA.map(s => db.prepare(s)));
  try {
    // الفهارس للسرعة فقط: فشلها لا يوقف المنظومة، وتُعاد المحاولة مع أول تشغيل قادم
    await db.batch([
      ...RECEIPT_INDEXES.map(s => db.prepare(s)),
      db.prepare(`INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(SCHEMA_TAG),
    ]);
  } catch (e) { console.error('receipt indexes', e); }
}

let schemaReady: Promise<void> | null = null;
function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaReady) {
    schemaReady = prepareSchema(db);
    schemaReady.catch(() => { schemaReady = null; });
  }
  return schemaReady;
}

// ---------- أدوات عامة ----------

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'طلب غير صالح.');
  }
}

const enc = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function sha256(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

async function pbkdf2(password: string, saltHex: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g)!.map(h => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return toHex(bits);
}

/** يُخزَّن عدد الدورات مع الهاش (pbkdf2$5000$...) حتى يمكن تغييره لاحقاً دون كسر الحسابات */
async function hashPassword(password: string, saltHex: string): Promise<string> {
  return `pbkdf2$${PBKDF2_ITERATIONS}$${await pbkdf2(password, saltHex, PBKDF2_ITERATIONS)}`;
}

async function verifyPassword(password: string, saltHex: string, stored: string): Promise<boolean> {
  const m = /^pbkdf2\$(\d+)\$([0-9a-f]+)$/.exec(stored);
  const iterations = m ? Number(m[1]) : 100_000; // صيغة قديمة بدون بادئة
  const expected = m ? m[2] : stored;
  return timingSafeEqual(await pbkdf2(password, saltHex, iterations), expected);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function validatePassword(pw: unknown): string {
  const p = typeof pw === 'string' ? pw.trim() : '';
  if (p.length < 8) throw new HttpError(400, 'يجب أن تتكون كلمة المرور من 8 خانات على الأقل.');
  if (p.length > 200) throw new HttpError(400, 'كلمة المرور طويلة جداً.');
  return p;
}

function validateRole(r: unknown): Role {
  if (isRole(r)) return r;
  throw new HttpError(400, 'الدور غير صالح.');
}

// ---------- المستخدمون والجلسات ----------

interface UserRow {
  id: string;
  name: string;
  username: string;
  password_hash: string;
  password_salt: string;
  role: Role;
  phone: string | null;
  is_active: number;
  must_change_password: number;
  created_at: string;
  last_login: string | null;
}

function publicUser(u: UserRow) {
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    phone: u.phone || '',
    isActive: !!u.is_active,
    mustChangePassword: !!u.must_change_password,
    createdAt: u.created_at,
    lastLogin: u.last_login || undefined,
  };
}

async function createSession(db: D1Database, userId: string, remember = false) {
  const token = randomHex(32);
  const now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256(token), userId, now + (remember ? REMEMBER_DAYS * DAY_MS : SESSION_HOURS * 3600_000)),
    db.prepare('UPDATE staff_users SET last_login = ? WHERE id = ?').bind(new Date(now).toISOString(), userId),
  ]);
  return token;
}

async function authenticate(req: Request, db: D1Database): Promise<{ user: UserRow; tokenHash: string }> {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) throw new HttpError(401, 'يجب تسجيل الدخول.');
  const tokenHash = await sha256(token);
  const now = Date.now();
  const user = await db
    .prepare(`SELECT u.*, s.expires_at AS session_expires FROM sessions s JOIN staff_users u ON u.id = s.user_id
              WHERE s.token_hash = ? AND s.expires_at > ?`)
    .bind(tokenHash, now)
    .first<UserRow & { session_expires: number }>();
  if (!user || !user.is_active) throw new HttpError(401, 'انتهت الجلسة، يرجى تسجيل الدخول من جديد.');
  // جلسة «تذكرني» (أطول من جلسة اليوم العادية) تتجدد لـ 60 يوماً، وبكتابة واحدة في اليوم على الأكثر
  const left = user.session_expires - now;
  if (left > SESSION_HOURS * 3600_000 && left < (REMEMBER_DAYS - 1) * DAY_MS) {
    await db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now + REMEMBER_DAYS * DAY_MS, tokenHash).run();
  }
  return { user, tokenHash };
}

function requireAdmin(user: UserRow) {
  if (user.role !== 'admin') throw new HttpError(403, 'هذه العملية مخصصة للمدير العام فقط.');
}

async function countUsers(db: D1Database): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM staff_users').first<{ n: number }>();
  return r?.n ?? 0;
}

async function handleSetup(req: Request, db: D1Database) {
  const body = await readJson<{ name?: string; username?: string; password?: string; remember?: boolean }>(req);
  const username = (body.username || '').trim();
  const name = (body.name || '').trim() || 'المدير العام';
  if (!username) throw new HttpError(400, 'اسم المستخدم مطلوب.');
  const password = validatePassword(body.password);
  if ((await countUsers(db)) > 0) throw new HttpError(409, 'تم إعداد المنظومة مسبقاً.');

  const salt = randomHex(16);
  const id = `user_${randomHex(8)}`;
  // INSERT مشروط حتى لا ينجح طلبا إعداد متزامنان معاً
  const res = await db
    .prepare(`INSERT INTO staff_users (id, name, username, password_hash, password_salt, role, phone, is_active, must_change_password, created_at)
              SELECT ?, ?, ?, ?, ?, 'admin', '', 1, 0, ? WHERE NOT EXISTS (SELECT 1 FROM staff_users)`)
    .bind(id, name, username, await hashPassword(password, salt), salt, new Date().toISOString().slice(0, 10))
    .run();
  if (!res.meta.changes) throw new HttpError(409, 'تم إعداد المنظومة مسبقاً.');
  const user = await db.prepare('SELECT * FROM staff_users WHERE id = ?').bind(id).first<UserRow>();
  return json({ token: await createSession(db, id, body.remember === true), user: publicUser(user!) });
}

async function handleLogin(req: Request, db: D1Database) {
  const body = await readJson<{ username?: string; password?: string; remember?: boolean; totp?: string }>(req);
  const username = (body.username || '').trim();
  const password = (body.password || '').trim();
  if (!username || !password) throw new HttpError(400, 'أدخل اسم المستخدم وكلمة المرور.');

  const now = Date.now();
  const fail = await db.prepare('SELECT count, last_at FROM login_failures WHERE username = ?')
    .bind(username).first<{ count: number; last_at: number }>();
  if (fail && fail.count >= MAX_FAILED_LOGINS && now - fail.last_at < LOCKOUT_MINUTES * 60_000) {
    throw new HttpError(429, `محاولات دخول خاطئة كثيرة. حاول مجدداً بعد ${LOCKOUT_MINUTES} دقيقة.`);
  }

  const user = await db.prepare('SELECT * FROM staff_users WHERE username = ?').bind(username).first<UserRow>();
  const ok = user ? await verifyPassword(password, user.password_salt, user.password_hash) : false;
  const recordFailure = async () => {
    const reset = !fail || now - fail.last_at >= LOCKOUT_MINUTES * 60_000;
    await db.prepare(`INSERT INTO login_failures (username, count, last_at) VALUES (?, 1, ?)
                      ON CONFLICT(username) DO UPDATE SET count = ${reset ? '1' : 'count + 1'}, last_at = excluded.last_at`)
      .bind(username, now).run();
  };
  if (!user || !ok) {
    await recordFailure();
    throw new HttpError(401, 'اسم المستخدم أو كلمة المرور غير صحيحة.');
  }
  if (!user.is_active) throw new HttpError(403, 'هذا الحساب معطل حالياً من قبل إدارة المنظومة.');

  // الدخول بخطوتين: رمز التطبيق (مرة واحدة لكل خطوة زمنية) أو رمز استعادة يُستهلك
  const twoFa = await db.prepare('SELECT secret, recovery, last_step FROM totp WHERE user_id = ? AND enabled = 1')
    .bind(user.id).first<{ secret: string; recovery: string; last_step: number }>();
  if (twoFa) {
    const code = String(body.totp || '').trim();
    if (!code) return json({ error: 'أدخل رمز التحقق من تطبيق المصادقة.', totpRequired: true }, 401);
    const step = await verifyTotp(twoFa.secret, code, now);
    let passed = false;
    if (step !== null && step > twoFa.last_step) {
      await db.prepare('UPDATE totp SET last_step = ? WHERE user_id = ?').bind(step, user.id).run();
      passed = true;
    } else {
      const hashes: string[] = JSON.parse(twoFa.recovery || '[]');
      const h = await sha256(normalizeRecovery(code));
      if (normalizeRecovery(code).length === 10 && hashes.includes(h)) {
        await db.prepare('UPDATE totp SET recovery = ? WHERE user_id = ?').bind(JSON.stringify(hashes.filter(x => x !== h)), user.id).run();
        passed = true;
      }
    }
    if (!passed) {
      await recordFailure();
      return json({ error: 'رمز التحقق غير صحيح أو مستعمل.', totpRequired: true }, 401);
    }
  }

  await db.prepare('DELETE FROM login_failures WHERE username = ?').bind(username).run();
  const token = await createSession(db, user.id, body.remember === true);
  return json({ token, user: publicUser({ ...user, last_login: new Date(now).toISOString() }) });
}

/** يكتب سجلاً من الخادم نفسه (مثل بلاغ من صفحة المشترك) بنفس ترقيم النسخ في المزامنة، ويسجله في سجل العمليات */
async function writeServerRecord(db: D1Database, collection: Collection, id: string, data: unknown, byName: string, summary: string) {
  const now = Date.now();
  await db.batch([
    db.prepare(`UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'version'`),
    db.prepare(`INSERT INTO records (collection, id, data, deleted, version, updated_at, updated_by)
                VALUES (?, ?, ?, 0, (SELECT CAST(value AS INTEGER) FROM meta WHERE key = 'version'), ?, NULL)
                ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, deleted = 0, version = excluded.version, updated_at = excluded.updated_at`)
      .bind(collection, id, JSON.stringify(data), now),
    db.prepare(`INSERT INTO audit_log (at, user_id, user_name, collection, record_id, action, summary, fields) VALUES (?, NULL, ?, ?, ?, 'create', ?, '')`)
      .bind(now, byName, collection, id, summary.slice(0, 300)),
  ]);
}

/** بلاغ عطل من صفحة المشترك: بلاغ مفتوح واحد في كل مرة، وحد 3 بلاغات يومياً لكل مشترك */
async function handlePortalTicket(req: Request, db: D1Database, id: string, sig: string) {
  const sub = await portalSubscriber(db, id, sig);
  if (!sub) throw new HttpError(404, 'الرابط غير صالح أو منتهي.');
  const body = await readJson<{ issue?: string; note?: string }>(req);
  const issue = (Object.keys(PORTAL_ISSUES) as PortalIssue[]).includes(body.issue as PortalIssue) ? body.issue as PortalIssue : 'other';
  const { results } = await db.prepare(`SELECT data FROM records WHERE collection = 'tickets' AND deleted = 0`).all<{ data: string }>();
  const tickets = (results || []).map(r => { try { return JSON.parse(r.data); } catch { return null; } }).filter(Boolean);
  const mine = tickets.filter((t: any) => t.subscriberId === sub.id);
  const open = mine.find((t: any) => t.status === 'open' || t.status === 'in_progress');
  if (open) return json({ ok: true, ticketNumber: open.ticketNumber, existing: true });
  const today = baghdadDate();
  if (mine.filter((t: any) => String(t.createdAt || '').slice(0, 10) === today).length >= 3) {
    throw new HttpError(429, 'وصل عدد البلاغات اليوم إلى الحد. راسلنا على واتساب.');
  }
  const number = nextTicketNumberFrom(tickets.map((t: any) => String(t.ticketNumber || '')), today.slice(2, 4));
  const ticket = buildPortalTicket(sub, issue, String(body.note || ''), number, `tkt_${randomHex(8)}`, today);
  await writeServerRecord(db, 'tickets', ticket.id, ticket, 'صفحة المشترك', `${number} • ${ticket.title} • ${ticket.subscriberName}`);
  // إشعار فوري للمكتب: بلا اسم المشترك على شاشة القفل
  await sendLiveAlert(db, '🔧 بلاغ عطل جديد', `${ticket.title}${ticket.towerName ? ` • ${ticket.towerName}` : ''}`).catch(() => 0);
  return json({ ok: true, ticketNumber: number, existing: false });
}

/** «دفعت عبر سوبر كي» من صفحة المشترك: بلاغ واحد مفتوح في كل مرة، وحد 3 يومياً. لا يمس الدين ولا الوصولات */
async function handlePortalPaid(req: Request, db: D1Database, id: string, sig: string) {
  const sub = await portalSubscriber(db, id, sig);
  if (!sub) throw new HttpError(404, 'الرابط غير صالح أو منتهي.');
  const body = await readJson<{ amount?: number; note?: string }>(req);
  const mine = await claimsOf(db, String(sub.id));
  const view = (c: any, existing: boolean) => json({ ok: true, existing, claim: { amount: c.amount, date: c.date, status: c.status } });
  const open = mine.find(c => c.status === 'open');
  if (open) return view(open, true);
  const today = baghdadDate();
  if (mine.filter(c => c.date === today).length >= 3) throw new HttpError(429, 'وصل عدد البلاغات اليوم إلى الحد. راسلنا على واتساب.');
  const claim = buildPayClaim(sub, body.amount, body.note, `clm_${randomHex(8)}`, new Date(), today);
  if (!claim) throw new HttpError(400, 'اكتب المبلغ الذي حوّلته بالأرقام.');
  await writeServerRecord(db, 'payClaims', claim.id, claim, 'صفحة المشترك', auditSummary('payClaims', claim));
  // بلا اسم ولا مبلغ على شاشة القفل
  await sendLiveAlert(db, '💳 مشترك أبلغ أنه دفع', 'تأكد من وصول المبلغ في سوبر كي ثم أكّده من الرئيسية.').catch(() => 0);
  return view(claim, false);
}

/** تاريخ اليوم في بغداد (UTC+3) */
const baghdadDate = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

async function handleTotp(req: Request, db: D1Database, user: UserRow, path: string, method: string) {
  const row = await db.prepare('SELECT secret, enabled FROM totp WHERE user_id = ?').bind(user.id).first<{ secret: string; enabled: number }>();
  if (path === '/api/auth/totp' && method === 'GET') return json({ enabled: !!row?.enabled });
  if (path === '/api/auth/totp/setup' && method === 'POST') {
    if (row?.enabled) throw new HttpError(409, 'الدخول بخطوتين مفعّل مسبقاً.');
    const secret = newSecret();
    await db.prepare(`INSERT INTO totp (user_id, secret, enabled, recovery, last_step, created_at) VALUES (?, ?, 0, '[]', 0, ?)
                      ON CONFLICT(user_id) DO UPDATE SET secret = excluded.secret, enabled = 0, recovery = '[]', last_step = 0`)
      .bind(user.id, secret, Date.now()).run();
    const st = await db.prepare(`SELECT data FROM records WHERE collection = 'settings' AND deleted = 0 LIMIT 1`).first<{ data: string }>();
    let issuer = 'Kashish ISP';
    try { const n = st?.data ? String(JSON.parse(st.data).ispName || '').trim() : ''; if (n) issuer = n; } catch { /* الافتراضي */ }
    return json({ secret, uri: otpauthUri(secret, user.username, issuer) });
  }
  if (path === '/api/auth/totp/enable' && method === 'POST') {
    if (!row || row.enabled) throw new HttpError(400, 'ابدأ الإعداد أولاً.');
    const body = await readJson<{ code?: string }>(req);
    const step = await verifyTotp(row.secret, String(body.code || ''));
    if (step === null) throw new HttpError(400, 'الرمز غير صحيح. تأكد من وقت الهاتف وأعد المحاولة.');
    const codes = newRecoveryCodes();
    const hashes = await Promise.all(codes.map(c => sha256(normalizeRecovery(c))));
    await db.prepare('UPDATE totp SET enabled = 1, recovery = ?, last_step = ? WHERE user_id = ?').bind(JSON.stringify(hashes), step, user.id).run();
    return json({ recoveryCodes: codes });
  }
  if (path === '/api/auth/totp/disable' && method === 'POST') {
    const body = await readJson<{ password?: string }>(req);
    if (!(await verifyPassword(String(body.password || '').trim(), user.password_salt, user.password_hash))) {
      throw new HttpError(400, 'كلمة المرور غير صحيحة.');
    }
    await db.prepare('DELETE FROM totp WHERE user_id = ?').bind(user.id).run();
    return json({ ok: true });
  }
  throw new HttpError(404, 'المسار غير موجود.');
}

async function handleChangeOwnPassword(req: Request, db: D1Database, user: UserRow, tokenHash: string) {
  const body = await readJson<{ currentPassword?: string; newPassword?: string }>(req);
  // عند التغيير الإجباري (أول دخول) تكفي الجلسة التي أُنشئت للتو بكلمة المرور المؤقتة
  // حد أقصى عمليتا تشفير لكل طلب حتى يبقى ضمن حد وقت المعالج
  const next = validatePassword(body.newPassword);
  if (!user.must_change_password) {
    const current = (body.currentPassword || '').trim();
    if (!(await verifyPassword(current, user.password_salt, user.password_hash))) {
      throw new HttpError(400, 'كلمة المرور الحالية غير صحيحة.');
    }
    if (next === current) throw new HttpError(400, 'كلمة المرور الجديدة يجب أن تختلف عن الحالية.');
  } else if (await verifyPassword(next, user.password_salt, user.password_hash)) {
    throw new HttpError(400, 'كلمة المرور الجديدة يجب أن تختلف عن الحالية.');
  }
  const salt = randomHex(16);
  await db.batch([
    db.prepare('UPDATE staff_users SET password_hash = ?, password_salt = ?, must_change_password = 0 WHERE id = ?')
      .bind(await hashPassword(next, salt), salt, user.id),
    // تسجيل خروج بقية الأجهزة بعد تغيير كلمة المرور
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, tokenHash),
  ]);
  return json({ user: publicUser({ ...user, must_change_password: 0 }) });
}

async function listUsers(db: D1Database) {
  const { results } = await db.prepare('SELECT * FROM staff_users ORDER BY created_at, name').all<UserRow>();
  const twoFa = await db.prepare('SELECT user_id FROM totp WHERE enabled = 1').all<{ user_id: string }>();
  const on = new Set((twoFa.results || []).map(r => r.user_id));
  return results.map(u => ({ ...publicUser(u), twoFactor: on.has(u.id) }));
}

async function activeAdminsExcept(db: D1Database, id: string): Promise<number> {
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM staff_users WHERE role = 'admin' AND is_active = 1 AND id != ?`)
    .bind(id).first<{ n: number }>();
  return r?.n ?? 0;
}

async function usernameTaken(db: D1Database, username: string, exceptId: string): Promise<boolean> {
  const r = await db.prepare('SELECT id FROM staff_users WHERE username = ? AND id != ?').bind(username, exceptId).first();
  return !!r;
}

async function handleCreateUser(req: Request, db: D1Database) {
  const body = await readJson<any>(req);
  const name = String(body.name || '').trim();
  const username = String(body.username || '').trim();
  if (!name || !username) throw new HttpError(400, 'الاسم واسم المستخدم مطلوبان.');
  const password = validatePassword(body.password);
  const role = validateRole(body.role);
  if (await usernameTaken(db, username, '')) throw new HttpError(409, 'اسم المستخدم مستخدم مسبقاً لحساب آخر.');
  const salt = randomHex(16);
  const id = `user_${randomHex(8)}`;
  await db.prepare(`INSERT INTO staff_users (id, name, username, password_hash, password_salt, role, phone, is_active, must_change_password, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`)
    .bind(id, name, username, await hashPassword(password, salt), salt, role, String(body.phone || '').trim(),
      body.isActive === false ? 0 : 1, new Date().toISOString().slice(0, 10))
    .run();
  return json({ users: await listUsers(db) });
}

async function handleUpdateUser(req: Request, db: D1Database, me: UserRow, id: string) {
  const body = await readJson<any>(req);
  const target = await db.prepare('SELECT * FROM staff_users WHERE id = ?').bind(id).first<UserRow>();
  if (!target) throw new HttpError(404, 'الحساب غير موجود.');

  const name = body.name !== undefined ? String(body.name).trim() : target.name;
  const username = body.username !== undefined ? String(body.username).trim() : target.username;
  const role = body.role !== undefined ? validateRole(body.role) : target.role;
  const isActive = body.isActive !== undefined ? !!body.isActive : !!target.is_active;
  if (!name || !username) throw new HttpError(400, 'الاسم واسم المستخدم مطلوبان.');
  if (await usernameTaken(db, username, id)) throw new HttpError(409, 'اسم المستخدم مستخدم مسبقاً لحساب آخر.');
  if (target.role === 'admin' && (role !== 'admin' || !isActive) && (await activeAdminsExcept(db, id)) === 0) {
    throw new HttpError(400, 'لا يمكن تعطيل أو تغيير دور آخر حساب مدير نشط في المنظومة.');
  }

  const stmts = [
    db.prepare('UPDATE staff_users SET name = ?, username = ?, role = ?, phone = ?, is_active = ? WHERE id = ?')
      .bind(name, username, role, body.phone !== undefined ? String(body.phone).trim() : target.phone, isActive ? 1 : 0, id),
  ];
  const newPassword = typeof body.password === 'string' && body.password.trim() ? validatePassword(body.password) : null;
  if (newPassword) {
    const salt = randomHex(16);
    // كلمة مرور يضعها المدير لموظف آخر تُعتبر مؤقتة ويُطلب تغييرها عند الدخول
    stmts.push(db.prepare('UPDATE staff_users SET password_hash = ?, password_salt = ?, must_change_password = ? WHERE id = ?')
      .bind(await hashPassword(newPassword, salt), salt, id === me.id ? 0 : 1, id));
  }
  if (newPassword || !isActive) {
    stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ? AND user_id != ?').bind(id, me.id));
  }
  await db.batch(stmts);
  return json({ users: await listUsers(db) });
}

async function handleDeleteUser(db: D1Database, me: UserRow, id: string) {
  if (id === me.id) throw new HttpError(400, 'لا يمكنك حذف الحساب الذي تستخدمه حالياً.');
  const target = await db.prepare('SELECT * FROM staff_users WHERE id = ?').bind(id).first<UserRow>();
  if (!target) throw new HttpError(404, 'الحساب غير موجود.');
  if (target.role === 'admin' && (await activeAdminsExcept(db, id)) === 0) {
    throw new HttpError(400, 'لا يمكن حذف آخر حساب مدير في المنظومة.');
  }
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM staff_users WHERE id = ?').bind(id),
  ]);
  return json({ users: await listUsers(db) });
}

// ---------- المزامنة ----------

const COLLECTIONS = Object.keys(RULES) as Collection[];

interface RecordRow {
  collection: Collection;
  id: string;
  data: string | null;
  deleted: number;
  version: number;
}

function safeParse(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

/**
 * الفني يستلم نسخة بلا مبالغ. نسخة قديمة من التطبيق لا تعرف ذلك وقد تعيد المبالغ الناقصة أصفاراً،
 * لذلك لا نعطيها شيئاً حتى تُحدَّث. جهاز المكتب يطلب tech أيضاً وهو يرفع آخر ما سجّله الفني عليه.
 */
function isTechView(role: Role, view: unknown): boolean {
  if (role === 'technician' && view !== 'tech') throw new HttpError(409, 'يوجد تحديث للتطبيق: أغلقه وافتحه من جديد لتكمل المزامنة.');
  return view === 'tech';
}

function outRecord(r: RecordRow, tech = false) {
  const data = r.deleted || !r.data ? null : safeParse(r.data);
  return {
    collection: r.collection,
    id: r.id,
    version: r.version,
    deleted: !!r.deleted,
    data: tech ? redact(r.collection, data) : data,
  };
}

async function getMeta(db: D1Database) {
  const { results } = await db.prepare(`SELECT key, value FROM meta WHERE key IN ('version', 'epoch')`).all<{ key: string; value: string }>();
  const m = Object.fromEntries(results.map(r => [r.key, r.value]));
  return { version: Number(m.version || 0), epoch: m.epoch || '' };
}

async function handlePull(url: URL, db: D1Database, user: UserRow) {
  const tech = isTechView(user.role, url.searchParams.get('view'));
  const role: Role = tech ? 'technician' : user.role;
  const since = Math.max(0, Number(url.searchParams.get('since') || 0) || 0);
  const meta = await getMeta(db);
  const { results } = await db
    .prepare('SELECT collection, id, data, deleted, version FROM records WHERE version > ? ORDER BY version LIMIT ?')
    .bind(since, PULL_LIMIT)
    .all<RecordRow>();
  const cursor = results.length ? results[results.length - 1].version : since;
  // سجل تالف (JSON غير صالح) لا يوقف المزامنة: يُتخطى ويتقدم المؤشر
  const visible = results.filter(r => !HIDDEN_FROM[r.collection]?.includes(role) && (r.deleted || !r.data || safeParse(r.data) !== null));
  return json({
    epoch: meta.epoch,
    records: visible.map(r => outRecord(r, tech)),
    // ما يحق لهذا الدور رؤيته: جهاز كان لا يرى إحداها يسحبها كاملة مرة واحدة
    cols: COLLECTION_NAMES.filter(c => !HIDDEN_FROM[c]?.includes(role)),
    cursor,
    hasMore: results.length === PULL_LIMIT,
  });
}

interface IncomingChange {
  collection: Collection;
  id: string;
  deleted?: boolean;
  data?: any;
}

/**
 * زيادة "المبلغ المدفوع" لغير المدير مقبولة فقط بقدر الوصولات التي سُجلت بعد آخر تحديث للمشترك
 * (في قاعدة البيانات أو في نفس الطلب)، حتى لا يُمسح دين بدون وصل.
 */
async function paidIncreaseNotCovered(
  db: D1Database,
  cur: RecordRow,
  next: any,
  batchPayments: Map<string, number>,
): Promise<string | null> {
  let prev: any;
  try { prev = JSON.parse(cur.data || '{}'); } catch { return null; }
  if ((prev.currentCycleId || '') !== (next?.currentCycleId || '')) return null; // تجديد = دورة جديدة
  const increase = (Number(next?.paidAmount) || 0) - (Number(prev.paidAmount) || 0);
  if (increase <= 0) return null;
  const row = await db
    .prepare(PAID_SINCE_SQL)
    .bind(cur.version, cur.id)
    .first<{ total: number }>();
  const covered = (row?.total || 0) + (batchPayments.get(cur.id) || 0);
  return increase > covered ? 'تسديد الدين يتم فقط بتسجيل وصل دفع. تعديل الدين للمدير فقط.' : null;
}

/**
 * تعديل الديون وحذفها للمدير فقط: غير المدير لا يستطيع خفض الدين المرحّل أو المبلغ المدفوع
 * أو عدد أشهر الدورة، ولا تغيير سجل تعديلات الدين، ضمن نفس الدورة.
 * المسموح له: الدفعات (زيادة المدفوع) والتجديد (دورة جديدة بمعرّف جديد).
 */
function reducesDebtWithoutPayment(oldJson: string | null, next: any): string | null {
  // ملاحظة: زيادة "المدفوع" تُفحص منفصلة مقابل الوصولات (paidIncreaseNotCovered)
  if (!oldJson || !next) return null;
  let prev: any;
  try { prev = JSON.parse(oldJson); } catch { return null; }
  const num = (v: unknown) => Number(v) || 0;
  if (JSON.stringify(prev.debtLog || []) !== JSON.stringify(next.debtLog || [])) {
    return 'تعديل الديون وحذفها مخصص للمدير العام فقط.';
  }
  // خطط التقسيط اتفاق على الدين: إنشاؤها وإلغاؤها للمدير فقط (تسجيل الأقساط متاح للجميع)
  if (JSON.stringify(prev.installmentPlan ?? null) !== JSON.stringify(next.installmentPlan ?? null)) {
    return 'إنشاء خطط تقسيط الديون وإلغاؤها مخصص للمدير العام فقط.';
  }
  const sameCycle = (prev.currentCycleId || '') === (next.currentCycleId || '');
  // الأرشفة (مشترك غادر) للمدير فقط؛ التجديد (دورة جديدة) يعيد المشترك من الأرشيف تلقائياً
  if (!!prev.archived !== !!next.archived && !(sameCycle === false && !next.archived)) {
    return 'أرشفة المشتركين مخصصة للمدير العام فقط.';
  }
  if (!sameCycle) return null;
  if (num(next.carriedDebt) < num(prev.carriedDebt) || num(next.paidAmount) < num(prev.paidAmount)
    || num(next.cycleMonths || 1) < num(prev.cycleMonths || 1) || num(next.cycleDiscount) > num(prev.cycleDiscount)) {
    return 'تعديل الديون وحذفها مخصص للمدير العام فقط.';
  }
  return null;
}

/**
 * تجديد (دورة جديدة) من غير المدير:
 * - الدين غير المسدد من الدورة السابقة يجب أن يُرحَّل كاملاً (لا يختفي بالتجديد)
 * - الخصم مسموح فقط إذا طابق بالضبط عرضاً فعالاً في الإعدادات (نفس قواعد التطبيق)
 */
async function renewalViolation(db: D1Database, oldJson: string | null, next: any): Promise<string | null> {
  if (!oldJson || !next) return null;
  let prev: any;
  try { prev = JSON.parse(oldJson); } catch { return null; }
  if ((prev.currentCycleId || '') === (next.currentCycleId || '')) return null;
  if ((Number(next.carriedDebt) || 0) + 1 < remainingDebtOf(prev)) {
    return 'لا يمكن إسقاط الدين السابق عند التجديد: يجب ترحيله كاملاً.';
  }
  const discount = Number(next.cycleDiscount) || 0;
  if (discount <= 0) return null;
  const promo = (await loadPromotions(db)).find(p => p.id === next.cyclePromotionId);
  // «موقوف» يخفي العرض من نافذة التجديد فقط؛ لا نرفض تجديداً سُجّل (ربما دون إنترنت) قبل إيقافه
  const ok = !!promo && verifyCycleDiscount({ ...promo, active: true }, {
    cycleMonths: Number(next.cycleMonths) || 1,
    cycleDiscount: discount,
    salePrice: Number(next.salePrice) || 0,
    renewedOn: typeof next.renewedOn === 'string' ? next.renewedOn : baghdadToday(),
    prevExpiry: String(prev.expiryDate || ''),
  });
  return ok ? null : 'الخصم لا يطابق عرضاً فعالاً. حدّث الصفحة وحاول ثانية.';
}

// العروض تُقرأ مرة واحدة لكل طلب (حد الخطة المجانية: 50 استعلاماً لكل طلب)
const promoCache = new WeakMap<D1Database, Promise<Promotion[]>>();
function loadPromotions(db: D1Database): Promise<Promotion[]> {
  let p = promoCache.get(db);
  if (!p) {
    p = db.prepare(`SELECT data FROM records WHERE collection = 'settings' AND deleted = 0 LIMIT 1`).first<{ data: string }>()
      .then(row => { try { return row ? (JSON.parse(row.data).promotions || []) : []; } catch { return []; } });
    promoCache.set(db, p);
  }
  return p;
}

async function loadPriceBook(db: D1Database): Promise<PriceBook> {
  const { results } = await db.prepare(`SELECT data FROM records WHERE collection = 'providers' AND deleted = 0`).all<{ data: string }>();
  return { providers: results.map(r => safeParse(r.data)).filter(Boolean) as any[], promotions: await loadPromotions(db) };
}

async function receiptsTotal(db: D1Database, subscriberId: string): Promise<number> {
  return (await db.prepare(PAID_SINCE_SQL).bind(0, subscriberId).first<{ total: number }>())?.total || 0;
}

async function newCustomerViolation(db: D1Database, next: any): Promise<string | null> {
  const promo = (await loadPromotions(db)).find(p => p.id === next.cyclePromotionId);
  const ok = !!promo && verifyNewCustomerDiscount(promo, {
    planName: String(next.planName || ''),
    salePrice: Number(next.salePrice) || 0,
    cycleDiscount: Number(next.cycleDiscount) || 0,
    today: typeof next.renewedOn === 'string' ? next.renewedOn : baghdadToday(),
  });
  return ok ? null : 'خصم المشترك الجديد لا يطابق عرضاً للمشتركين الجدد. حدّث الصفحة وحاول ثانية.';
}

// ---------- سجل العمليات (من غيّر ماذا ومتى) ----------
const AUDIT_KEEP_DAYS = 365;
// حقول تُسجل قيمتها القديمة والجديدة؛ غيرها يُسجل اسمه فقط (وكلمات المرور لا تُسجل قيمتها أبداً)
const AUDIT_VALUE_FIELDS = new Set([
  'name', 'phone', 'username', 'planName', 'upstreamProvider', 'towerName', 'salePrice', 'costPrice', 'paidAmount',
  'carriedDebt', 'cycleMonths', 'startDate', 'expiryDate', 'archived', 'amount', 'date', 'paymentMethod', 'category',
  'status', 'priority', 'technicianName', 'ipAddress', 'macAddress',
]);
const AUDIT_SKIP_FIELDS = new Set(['paymentStatus', 'updatedAt']);

function auditSummary(collection: Collection, d: any): string {
  if (!d) return '';
  const num = (v: unknown) => (Number(v) || 0).toLocaleString('en-US');
  switch (collection) {
    case 'subscribers': return String(d.name || '');
    case 'payments': return `${d.receiptNumber || ''} • ${d.subscriberName || ''} • ${num(d.amount)}`;
    case 'tickets': return `${d.ticketNumber || ''} • ${d.subscriberName || ''}`;
    case 'devices': return `${d.model || ''}${d.serial ? ` • ${d.serial}` : ''}${d.subscriberName ? ` • ${d.subscriberName}` : ''}`;
    case 'leads': return `${d.name || ''} • ${d.status || ''}`;
    case 'payClaims': return `${d.subscriberName || ''} • ${num(d.amount)}${d.status && d.status !== 'open' ? ` • ${({ confirmed: 'تم التأكيد', already: 'مسجّل سابقاً', rejected: 'لم يصل' } as Record<string, string>)[d.status] || ''}` : ''}`;
    case 'cashCloses': return `${d.date || ''} • ${d.staffName || ''} • ${num(d.counted)} / ${num(d.expected)}`;
    case 'expenses': return `${d.category || ''} • ${num(d.amount)}${d.towerName ? ` • ${d.towerName}` : ''}`;
    case 'settings': return 'إعدادات المنظومة';
    default: return String(d.name || '');
  }
}

function auditFields(prev: any, next: any): string {
  if (!prev || !next) return '';
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  const out: string[] = [];
  const short = (v: unknown) => {
    const t = typeof v === 'object' ? JSON.stringify(v) : String(v ?? '');
    return t.length > 40 ? `${t.slice(0, 40)}…` : t;
  };
  for (const k of keys) {
    if (AUDIT_SKIP_FIELDS.has(k)) continue;
    if (JSON.stringify(prev[k] ?? null) === JSON.stringify(next[k] ?? null)) continue;
    out.push(AUDIT_VALUE_FIELDS.has(k) ? `${k}: ${short(prev[k])} → ${short(next[k])}` : k);
    if (out.length >= 12) break;
  }
  return out.join(' | ').slice(0, 800);
}

async function handleAudit(url: URL, db: D1Database) {
  const before = Math.max(0, Number(url.searchParams.get('before') || 0) || 0);
  const limit = Math.min(200, Math.max(10, Number(url.searchParams.get('limit') || 100) || 100));
  const { results } = await db
    .prepare(`SELECT id, at, user_name, collection, record_id, action, summary, fields FROM audit_log
              WHERE (? = 0 OR id < ?) ORDER BY id DESC LIMIT ?`)
    .bind(before, before, limit)
    .all();
  return json({ entries: results, hasMore: results.length === limit });
}

async function handlePush(req: Request, db: D1Database, user: UserRow) {
  const body = await readJson<{ changes?: IncomingChange[]; view?: string }>(req);
  const tech = isTechView(user.role, body.view);
  const changes = Array.isArray(body.changes) ? body.changes : [];
  if (changes.length > MAX_CHANGES_PER_PUSH) throw new HttpError(400, `الحد الأقصى ${MAX_CHANGES_PER_PUSH} تغييراً في الطلب الواحد.`);

  for (const c of changes) {
    if (!COLLECTIONS.includes(c.collection) || typeof c.id !== 'string' || !c.id || c.id.length > 120) {
      throw new HttpError(400, 'تغيير غير صالح في الطلب.');
    }
    if (!c.deleted) {
      if (!c.data || typeof c.data !== 'object' || Array.isArray(c.data)) throw new HttpError(400, 'بيانات غير صالحة.');
      if (JSON.stringify(c.data).length > MAX_RECORD_BYTES) throw new HttpError(400, 'السجل كبير جداً.');
    }
  }

  // الحالة الحالية على الخادم لكل السجلات المعنية (استعلام واحد عبر json_each)
  const keys = JSON.stringify(changes.map(c => [c.collection, c.id]));
  const { results: existingRows } = await db
    .prepare(`SELECT r.collection, r.id, r.data, r.deleted, r.version FROM records r
              JOIN json_each(?) j ON r.collection = json_extract(j.value, '$[0]') AND r.id = json_extract(j.value, '$[1]')`)
    .bind(keys)
    .all<RecordRow>();
  const existing = new Map(existingRows.map(r => [`${r.collection}\u0000${r.id}`, r]));

  const results: any[] = [];
  const accepted: { change: IncomingChange; isNew: boolean }[] = [];
  const batchPayments = new Map<string, number>();
  const firstReceipts = new Set<IncomingChange>();
  let book: Promise<PriceBook> | null = null;
  const priceBook = () => (book ||= loadPriceBook(db));
  for (const c of changes) {
    const cur = existing.get(`${c.collection}\u0000${c.id}`);
    const live = !!cur && !cur.deleted;
    const rule = RULES[c.collection];
    if (c.deleted && !live) {
      results.push({ collection: c.collection, id: c.id, status: 'ok', version: cur?.version ?? 0, deleted: true, data: null });
      continue;
    }
    const allowed = c.deleted ? rule.delete : live ? rule.update : rule.create;
    // الفني عند البرج: يُحفظ تاريخ تنفيذ الصيانة فقط فوق النسخة الحالية، وأي تغيير آخر في السجل يُهمل
    let maintenanceOnly = false;
    if (c.collection === 'towers' && live && !c.deleted && !allowed.includes(user.role)) {
      const stored = safeParse(cur!.data || '') as { maintenance?: any[] } | null;
      const merged = stored && mergeMaintenanceDone(stored, c.data, user.name, baghdadDate());
      if (!merged) {
        results.push({ collection: c.collection, id: c.id, status: 'ok', version: cur!.version, deleted: false, data: tech ? redact(c.collection, stored) : stored });
        continue;
      }
      c.data = merged;
      maintenanceOnly = true;
    }
    // نسخة بلا مبالغ (الفني، أو سجل ينقصه السعر): المبالغ والمدة تبقى كما هي على الخادم مهما أُرسل
    let receipt: IncomingChange | null = null;
    const noPrices = tech || (c.collection === 'subscribers' && !c.deleted && c.data?.salePrice === undefined);
    if (noPrices && !c.deleted && live) {
      const stored = safeParse(cur!.data || '');
      if (stored) {
        const kept = keepProtected(c.collection, stored, c.data);
        c.data = c.collection === 'subscribers' && planChanged(stored, kept) ? repriceForPlan(stored, kept, await priceBook()) : kept;
      }
    } else if (noPrices && !c.deleted && c.collection === 'subscribers') {
      const today = baghdadDate();
      const { promotions } = await priceBook();
      const { sub, cash } = priceNewSubscriber({ ...c.data, id: c.id }, await priceBook(), batchPayments.get(c.id) || await receiptsTotal(db, c.id), today);
      c.data = sub;
      if (cash) {
        // الوصل باسم من استلم المبلغ، لا من رفع البيانات (قد يرفعها المدير على جهاز مشترك)
        const staff = await db.prepare('SELECT name FROM staff_users WHERE name = ? LIMIT 1').bind(cash.by).first<{ name: string }>();
        const data = firstReceipt(sub, cash.amount, staff?.name || user.name, cash.date, promotions);
        receipt = { collection: 'payments', id: data.id, data };
      }
    } else if (noPrices && !c.deleted && c.collection === 'devices') {
      c.data = redact('devices', c.data);
    }
    let debtViolation = live && !c.deleted && c.collection === 'subscribers' && user.role !== 'admin'
      ? reducesDebtWithoutPayment(cur!.data, c.data)
      : null;
    if (!debtViolation && live && !c.deleted && c.collection === 'subscribers' && user.role !== 'admin') {
      debtViolation = await paidIncreaseNotCovered(db, cur!, c.data, batchPayments);
    }
    if (!debtViolation && live && !c.deleted && c.collection === 'subscribers' && user.role !== 'admin') {
      debtViolation = await renewalViolation(db, cur!.data, c.data);
    }
    // مشترك جديد بخصم (عرض المشتركين الجدد): يجب أن يطابق عرضاً معرّفاً
    if (!debtViolation && !live && !c.deleted && c.collection === 'subscribers' && user.role !== 'admin' && (Number(c.data?.cycleDiscount) || 0) > 0) {
      debtViolation = await newCustomerViolation(db, c.data);
    }
    // الفني لا يستلم دفعات: فقط الدفعة الأولى التي كانت نسخة قديمة من التطبيق تسجلها مع المشترك الجديد
    if (user.role === 'technician' && c.collection === 'payments' && !c.deleted && c.data?.paymentType !== 'initial') {
      debtViolation = 'تسجيل الدفعات مخصص للمكتب.';
    }
    if ((!allowed.includes(user.role) && !maintenanceOnly) || debtViolation) {
      results.push({
        collection: c.collection,
        id: c.id,
        status: 'rejected',
        reason: debtViolation || 'لا تملك صلاحية هذه العملية.',
        current: cur && !(tech && HIDDEN_FROM[c.collection]?.includes('technician')) ? outRecord(cur, tech) : null,
      });
      continue;
    }
    // الوصل قبل مشتركه: نسخته أقدم، فلا يُحسب ثانية تغطيةً لزيادة لاحقة في «المدفوع»
    if (receipt) { accepted.push({ change: receipt, isNew: true }); firstReceipts.add(receipt); }
    accepted.push({ change: c, isNew: !live });
    // وصولات جديدة في نفس الطلب تغطي زيادة "المدفوع" للمشترك
    if (c.collection === 'payments' && !c.deleted && !live && c.data?.subscriberId) {
      const sid = String(c.data.subscriberId);
      batchPayments.set(sid, (batchPayments.get(sid) || 0) + (Number(c.data.amount) || 0));
    }
  }

  await fixSequenceNumbers(db, accepted);

  if (accepted.length) {
    const n = accepted.length;
    const now = Date.now();
    const stmts: D1PreparedStatement[] = [
      db.prepare(`UPDATE meta SET value = CAST(value AS INTEGER) + ? WHERE key = 'version'`).bind(n),
    ];
    accepted.forEach(({ change }, k) => {
      stmts.push(
        db.prepare(`INSERT INTO records (collection, id, data, deleted, version, updated_at, updated_by)
                    VALUES (?, ?, ?, ?, (SELECT CAST(value AS INTEGER) FROM meta WHERE key = 'version') - ?, ?, ?)
                    ON CONFLICT(collection, id) DO UPDATE SET
                      data = excluded.data, deleted = excluded.deleted, version = excluded.version,
                      updated_at = excluded.updated_at, updated_by = excluded.updated_by
                    RETURNING version`)
          .bind(change.collection, change.id, change.deleted ? null : JSON.stringify(change.data),
            change.deleted ? 1 : 0, n - 1 - k, now, user.id),
      );
    });
    // سجل العمليات: استعلام واحد لكل الطلب (حد الخطة المجانية 50 استعلاماً)
    const entries = accepted.map(({ change, isNew }) => {
      const cur = existing.get(`${change.collection}\u0000${change.id}`);
      let prev: any = null;
      try { prev = cur?.data ? JSON.parse(cur.data) : null; } catch { prev = null; }
      return {
        c: change.collection,
        id: change.id,
        a: change.deleted ? 'delete' : isNew ? 'create' : 'update',
        s: auditSummary(change.collection, change.deleted ? prev : change.data).slice(0, 300),
        f: change.deleted || isNew ? '' : auditFields(prev, change.data),
      };
    });
    stmts.push(
      db.prepare(`INSERT INTO audit_log (at, user_id, user_name, collection, record_id, action, summary, fields)
                  SELECT ?, ?, ?, json_extract(value, '$.c'), json_extract(value, '$.id'), json_extract(value, '$.a'),
                         json_extract(value, '$.s'), json_extract(value, '$.f')
                  FROM json_each(?)`)
        .bind(now, user.id, user.name, JSON.stringify(entries)),
    );
    if (Math.random() < 0.02) {
      stmts.push(db.prepare('DELETE FROM audit_log WHERE at < ?').bind(now - AUDIT_KEEP_DAYS * 86_400_000));
    }
    // دفعة واحدة = معاملة واحدة، فلا تتداخل أرقام النسخ بين طلبين متزامنين
    const out = await db.batch<{ version: number }>(stmts);
    accepted.forEach(({ change }, k) => {
      if (firstReceipts.has(change)) return; // أنشأه الخادم: يصل للمكتب بالسحب
      results.push({
        collection: change.collection,
        id: change.id,
        status: 'ok',
        version: out[k + 1].results[0]?.version,
        deleted: !!change.deleted,
        data: change.deleted ? null : tech ? redact(change.collection, change.data) : change.data,
      });
    });
  }

  return json({ results });
}

// ---------- التوجيه ----------

async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const db = env.DB;
  promoCache.delete(db); // كاش العروض صالح لطلب واحد فقط
  await ensureSchema(db);
  const path = url.pathname.replace(/\/+$/, '');
  const method = req.method;

  if (path === '/api/status' && method === 'GET') {
    return json({ ok: true, needsSetup: (await countUsers(db)) === 0 });
  }
  if (path === '/api/setup' && method === 'POST') return handleSetup(req, db);
  // صفحة المشترك العامة: الرابط الموقّع هو الصلاحية
  const portalMatch = /^\/api\/public\/account\/([^/]+)\/([0-9a-f]+)$/.exec(path);
  if (portalMatch && method === 'GET') {
    const acc = await portalAccount(db, decodeURIComponent(portalMatch[1]), portalMatch[2]);
    if (!acc) throw new HttpError(404, 'الرابط غير صالح أو منتهي.');
    return json(acc);
  }
  const portalTicket = /^\/api\/public\/account\/([^/]+)\/([0-9a-f]+)\/ticket$/.exec(path);
  if (portalTicket && method === 'POST') return handlePortalTicket(req, db, decodeURIComponent(portalTicket[1]), portalTicket[2]);
  const portalPaid = /^\/api\/public\/account\/([^/]+)\/([0-9a-f]+)\/paid$/.exec(path);
  if (portalPaid && method === 'POST') return handlePortalPaid(req, db, decodeURIComponent(portalPaid[1]), portalPaid[2]);
  if (path === '/api/auth/login' && method === 'POST') return handleLogin(req, db);
  // نص إشعار الخلفية: عام لكنه مرتبط بجهاز مسجّل (هاش عنوان الاشتراك غير القابل للتخمين) ويحوي أرقاماً فقط
  if (path === '/api/push/digest' && method === 'GET') {
    const h = url.searchParams.get('h') || '';
    if (!/^[0-9a-f]{64}$/.test(h)) throw new HttpError(400, 'طلب غير صالح.');
    const d = await digestForDevice(db, h);
    if (!d) throw new HttpError(404, 'جهاز غير مسجل.');
    return json(d);
  }

  const { user, tokenHash } = await authenticate(req, db);

  if (path === '/api/auth/me' && method === 'GET') return json({ user: publicUser(user) });
  if (path === '/api/auth/logout' && method === 'POST') {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return json({ ok: true });
  }
  if (path === '/api/auth/password' && method === 'POST') return handleChangeOwnPassword(req, db, user, tokenHash);
  if (path.startsWith('/api/auth/totp')) return handleTotp(req, db, user, path, method);

  // الموظف الملزم بتغيير كلمة المرور لا يصل للبيانات قبل تغييرها
  if (user.must_change_password) throw new HttpError(403, 'يجب تغيير كلمة المرور أولاً.');

  if (path === '/api/users' && method === 'GET') return json({ users: await listUsers(db) });
  if (path === '/api/users' && method === 'POST') { requireAdmin(user); return handleCreateUser(req, db); }
  const userMatch = /^\/api\/users\/([^/]+)$/.exec(path);
  if (userMatch && method === 'PUT') { requireAdmin(user); return handleUpdateUser(req, db, user, decodeURIComponent(userMatch[1])); }
  if (userMatch && method === 'DELETE') { requireAdmin(user); return handleDeleteUser(db, user, decodeURIComponent(userMatch[1])); }
  const totpReset = /^\/api\/users\/([^/]+)\/totp$/.exec(path);
  if (totpReset && method === 'DELETE') {
    requireAdmin(user);
    await db.prepare('DELETE FROM totp WHERE user_id = ?').bind(decodeURIComponent(totpReset[1])).run();
    return json({ ok: true });
  }

  if (path.startsWith('/api/push/')) {
    if (!OFFICE_ROLES.includes(user.role)) throw new HttpError(403, 'الإشعارات مخصصة للمدير والمحاسب.');
    const allowLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (path === '/api/push/key' && method === 'GET') return json({ key: (await getVapid(db)).publicKey });
    if (path === '/api/push/subscribe' && method === 'POST') {
      const body = await readJson<{ endpoint?: string }>(req);
      if (!isAllowedEndpoint(body.endpoint, allowLocal)) throw new HttpError(400, 'عنوان الإشعارات غير مدعوم.');
      await savePushSubscription(db, user.id, user.role, body.endpoint, url.origin);
      return json({ ok: true });
    }
    if (path === '/api/push/unsubscribe' && method === 'POST') {
      const body = await readJson<{ endpoint?: string }>(req);
      if (typeof body.endpoint === 'string') await removePushSubscription(db, body.endpoint);
      return json({ ok: true });
    }
    if (path === '/api/push/test' && method === 'POST') return json({ results: await sendTestToUser(db, user.id) });
  }
  if (path === '/api/audit' && method === 'GET') { requireAdmin(user); return handleAudit(url, db); }
  if (path === '/api/towers/status' && method === 'POST') {
    if (!OFFICE_ROLES.includes(user.role)) throw new HttpError(403, 'غير مسموح.');
    const body = await readJson<{ down?: unknown }>(req);
    return json(await reportTowers(db, Array.isArray(body.down) ? body.down.map(String) : []));
  }
  if (path === '/api/towers/uptime' && method === 'GET') {
    if (!OFFICE_ROLES.includes(user.role)) throw new HttpError(403, 'غير مسموح.');
    const log = await readOutageLog(db);
    const from = Date.now() - 31 * 86_400_000;
    return json({ since: log?.since ?? null, items: (log?.items || []).filter(o => o.to === undefined || o.to >= from) });
  }
  if (path === '/api/errors' && method === 'GET') {
    requireAdmin(user);
    const row = await db.prepare(`SELECT value FROM meta WHERE key = 'error_log'`).first<{ value: string }>();
    let log: ServerErrorEntry[] = [];
    try { log = row ? JSON.parse(row.value) : []; } catch { log = []; }
    return json({ errors: log });
  }
  if (path === '/api/errors' && method === 'DELETE') {
    requireAdmin(user);
    await db.prepare(`DELETE FROM meta WHERE key = 'error_log'`).run();
    return json({ ok: true });
  }
  if (path === '/api/reports/monthly' && method === 'GET') {
    if (!OFFICE_ROLES.includes(user.role)) throw new HttpError(403, 'غير مسموح.');
    const month = url.searchParams.get('month') || '';
    if (!/^\d{4}-\d{2}$/.test(month)) throw new HttpError(400, 'الشهر بصيغة YYYY-MM.');
    return json((await monthlySummary(db, month)).summary);
  }
  if (path === '/api/portal/sigs' && method === 'GET') {
    if (!OFFICE_ROLES.includes(user.role)) throw new HttpError(403, 'غير مسموح.');
    return json({ sigs: await portalSigs(db) });
  }
  if (path === '/api/portal/rotate' && method === 'POST') { requireAdmin(user); await rotatePortalSecret(db); return json({ ok: true }); }
  if (path === '/api/backups' && method === 'GET') { requireAdmin(user); return json({ backups: await listBackups(db) }); }
  if (path === '/api/backups' && method === 'POST') { requireAdmin(user); return json({ backup: await createBackup(db, 'manual') }); }
  const backupMatch = /^\/api\/backups\/(\d+)$/.exec(path);
  if (backupMatch && method === 'GET') {
    requireAdmin(user);
    const text = await readBackup(db, Number(backupMatch[1]));
    if (text === null) throw new HttpError(404, 'النسخة غير موجودة.');
    return new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }
  if (path === '/api/sync' && method === 'GET') return handlePull(url, db, user);
  if (path === '/api/sync' && method === 'POST') return handlePush(req, db, user);
  if (path === '/api/ai/chat' && method === 'POST') return handleAdvisorChat(req, env, user);
  if (path === '/api/ai/status' && method === 'GET') return json(advisorStatus(env));

  throw new HttpError(404, 'المسار غير موجود.');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(req, env, url);
      } catch (err) {
        if (err instanceof HttpError) return json({ error: err.message }, err.status);
        console.error(err);
        const message = String((err as Error)?.message || err).slice(0, 300);
        const transient = isTransientError(message);
        const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
        try {
          const row = await env.DB.prepare(`SELECT value FROM meta WHERE key = 'error_log'`).first<{ value: string }>();
          let log: ServerErrorEntry[] | null = null;
          try { log = row ? JSON.parse(row.value) : null; } catch { log = null; }
          const next = appendError(log, { at: Date.now(), method: req.method, path: safePath(url.pathname), message, ref, transient });
          await env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('error_log', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
            .bind(JSON.stringify(next)).run();
        } catch { /* السجل اختياري */ }
        // مؤقت (قاعدة البيانات مشغولة): 503 فتعيد الواجهة المحاولة بصمت
        if (transient) return json({ error: 'الخادم مشغول لحظياً، ستُعاد المحاولة تلقائياً.', ref }, 503);
        return json({ error: `خطأ داخلي في الخادم (رمز ${ref}).`, ref }, 500);
      }
    }
    if (env.ASSETS) return env.ASSETS.fetch(req);
    return new Response('Not found', { status: 404 });
  },
  // cron يومي (انظر triggers في wrangler.jsonc): إشعارات الخلفية للاشتراكات القريبة من الانتهاء
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      await ensureSchema(env.DB);
      // النسخة الاحتياطية أولاً: لا تتأثر إن فشلت الإشعارات
      try { console.log('daily backup', JSON.stringify(await createBackup(env.DB, 'auto'))); } catch (e) { console.error('backup failed', e); }
      // أول الشهر: التقرير الشهري بدل الملخص اليومي (نبضة واحدة فقط)
      let monthly = false;
      try { monthly = await runMonthlyPush(env.DB); } catch (e) { console.error('monthly failed', e); }
      if (monthly) console.log('monthly report sent');
      else console.log('daily push', JSON.stringify(await runDailyPush(env.DB)));
    })());
  },
};
