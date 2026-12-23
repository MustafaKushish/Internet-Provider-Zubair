/**
 * تخزين بيانات المنظومة على الجهاز (IndexedDB).
 *
 * localStorage يتسع لنحو 5 ميغابايت فقط، وكان يمتلئ بصمت مع كثرة الوصولات. هنا:
 * - كل البيانات في ذاكرة الصفحة (قراءة فورية) وتُحمَّل مرة واحدة قبل عرض التطبيق (`initLocalDb`)
 * - كل كتابة تذهب فوراً إلى IndexedDB، والبيانات وحالة المزامنة في معاملة واحدة:
 *   إما تُحفظ كلها أو لا شيء، فلا تسبق حالة المزامنة البيانات أبداً
 * - نافذة واحدة فقط تكتب (`oneWindow.ts`): نافذة أُخذ مكانها لا تكتب شيئاً بعدها
 * - فشل الحفظ لا يمر بصمت: تبقى المفاتيح معلّقة وتُعاد المحاولة ويظهر تنبيه (`StorageWarning`)
 */

export const LOCAL_KEYS = {
  subscribers: 'sas_plus_subscribers_kashish_v1',
  payments: 'sas_plus_payments_kashish_v1',
  tickets: 'sas_plus_tickets_kashish_v1',
  providers: 'sas_plus_providers_kashish_v1',
  towers: 'sas_plus_towers_kashish_v1',
  expenses: 'sas_plus_expenses_kashish_v1',
  devices: 'sas_plus_devices_kashish_v1',
  leads: 'sas_plus_leads_kashish_v1',
  cashCloses: 'sas_plus_cash_closes_kashish_v1',
  payClaims: 'sas_plus_pay_claims_kashish_v1',
  settings: 'sas_plus_settings_kashish_v1',
  pendingDeletes: 'sas_plus_pending_deletes_v1',
  // الأخير عمداً: في التخزين البديل (localStorage) لا تُحفظ حالة المزامنة قبل البيانات
  syncState: 'sas_plus_sync_state_v1',
} as const;
const ALL_KEYS: string[] = Object.values(LOCAL_KEYS);

type Entry = [key: string, value: unknown];

export interface LocalBackend {
  load(): Promise<Entry[]>;
  /** pick(): ما يُكتب الآن، في معاملة واحدة */
  write(pick: () => Entry[]): Promise<void>;
}

// ---------- الذاكرة والكتابة ----------
let cache = new Map<string, unknown>();
let backend: LocalBackend | null = null;
const dirty = new Set<string>();
let writing = false;
let scheduled = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

export type StorageHealth = 'ok' | 'failing';
let health: StorageHealth = 'ok';
const listeners = new Set<() => void>();
export const getStorageHealth = () => health;
export function onStorageHealth(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
function setHealth(h: StorageHealth) {
  if (h === health) return;
  health = h;
  listeners.forEach(fn => fn());
}

export function readLocal<T>(key: string): T | undefined {
  return cache.get(key) as T | undefined;
}

export function writeLocal(key: string, value: unknown): void {
  cache.set(key, value);
  dirty.add(key);
  if (scheduled) return;
  scheduled = true;
  // كل ما يتغير في نفس اللحظة يذهب في معاملة واحدة
  queueMicrotask(() => { scheduled = false; void flushLocal(); });
}

/** مثل writeLocal، لكن بلا كتابة إن كانت القائمة نفسها محفوظة (الحالة في React لا تُعدَّل في مكانها) */
export function writeLocalIfChanged(key: string, value: unknown): void {
  if (cache.get(key) !== value) writeLocal(key, value);
}

// ---------- النافذة الفعالة ----------
/** النافذة التي يحق لها الكتابة (في localStorage لأن قراءته فورية) */
const OWNER_KEY = 'sas_plus_local_db_owner';
let windowId: string | null = null;
let onLost: ((unsaved: boolean) => void) | null = null;

/** هذه النافذة هي الفعالة من الآن. lost: تُستدعى مرة واحدة عندما تأخذ نافذة أخرى مكانها */
export function claimWindow(lost: (unsaved: boolean) => void): void {
  windowId ||= Math.random().toString(36).slice(2) + Date.now().toString(36);
  onLost = lost;
  try { localStorage.setItem(OWNER_KEY, windowId); } catch { windowId = null; /* ممتلئ أو غير متاح: تُعاد بعد النقل */ }
}

/** هل ما زالت هذه النافذة هي الفعالة؟ إن لم تكن: توقف الكتابة فوراً وأبلغ */
export function checkWindow(): boolean {
  if (!windowId) return true;
  let owner: string | null = null;
  try { owner = localStorage.getItem(OWNER_KEY); } catch { /* غير متاح */ }
  if (!owner || owner === windowId) return true;
  loseWindow();
  return false;
}

export function loseWindow(): void {
  const cb = onLost;
  onLost = null;
  backend = null;
  clearTimeout(retryTimer);
  cb?.(dirty.size > 0);
}

async function writeOnce(): Promise<boolean> {
  if (!backend || !checkWindow()) return false;
  let taken: string[] = [];
  try {
    await backend.write(() => {
      taken = [...dirty];
      dirty.clear();
      return ALL_KEYS.filter(k => taken.includes(k)).map(k => [k, cache.get(k)]);
    });
    return true;
  } catch (e) {
    console.error('local save failed', e);
    taken.forEach(k => dirty.add(k));
    return false;
  }
}

/** يحفظ كل ما هو معلّق. now: عند إخفاء الصفحة لا ننتظر الكتابة الجارية (IndexedDB يرتّب المعاملات بنفسه) */
export async function flushLocal(now = false): Promise<void> {
  if (!backend || !dirty.size) return;
  if (now) { await writeOnce(); return; }
  if (writing) return;
  writing = true;
  clearTimeout(retryTimer);
  try {
    while (dirty.size) {
      if (await writeOnce() || await writeOnce()) { setHealth('ok'); continue; }
      if (!backend) break; // نافذة أخرى أصبحت الفعالة
      setHealth('failing');
      retryTimer = setTimeout(() => { void flushLocal(); }, 10_000);
      break;
    }
  } finally {
    writing = false;
  }
}

export async function setBackend(b: LocalBackend | null): Promise<void> {
  const entries = b ? await b.load() : [];
  cache = new Map(entries);
  dirty.clear();
  clearTimeout(retryTimer);
  backend = b;
  setHealth('ok');
}

/** بلا تخزين على الجهاز: البيانات تأتي من الخادم وتبقى ما دامت الصفحة مفتوحة */
export async function startMemoryOnly(): Promise<void> {
  await setBackend(null);
  setHealth('failing');
}

// ---------- التخزين القديم (localStorage) ----------
/**
 * فوق هذا الحجم (حرفاً) ربما فشل الحفظ القديم بصمت، فنراجع البيانات مع الخادم مرة واحدة بعد النقل.
 * أقل بكثير من الحد (نحو 5 ملايين) عمداً: قد يحسب بعض المتصفحات الحرف العربي بايتين، والمراجعة الزائدة لا تضر.
 */
export const NEAR_FULL_CHARS = 2_000_000;

export function readLegacy(ls: Pick<Storage, 'getItem'>): Entry[] {
  const out: Entry[] = [];
  let chars = 0;
  for (const key of ALL_KEYS) {
    const raw = ls.getItem(key);
    if (raw === null) continue;
    chars += raw.length;
    try { out.push([key, JSON.parse(raw)]); } catch { /* تالف: يُعامل كغير موجود */ }
  }
  const state = out.find(([k]) => k === LOCAL_KEYS.syncState)?.[1] as { initialized?: boolean; verify?: boolean } | undefined;
  if (state?.initialized && chars > NEAR_FULL_CHARS) state.verify = true;
  return out;
}

export const localStorageBackend = (ls: Pick<Storage, 'getItem' | 'setItem'>): LocalBackend => ({
  load: async () => readLegacy(ls),
  write: async pick => { for (const [k, v] of pick()) ls.setItem(k, JSON.stringify(v)); },
});

// ---------- IndexedDB ----------
const DB_NAME = 'kashish';
const STORE = 'kv';
const MIGRATED = '__migrated';
/** علامة في localStorage: بيانات هذا الجهاز في IndexedDB (فلا نبدأ فارغين إن تعذر فتحه) */
const MOVED_FLAG = 'sas_plus_local_db';

const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = tx.onerror = () => reject(tx.error || new Error('transaction aborted'));
});

function openDb(timeoutMs = 6000): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => { late = true; reject(new Error('indexedDB open timeout')); }, timeoutMs);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => { clearTimeout(timer); if (late) req.result.close(); else resolve(req.result); };
    req.onerror = () => { clearTimeout(timer); reject(req.error); };
  });
}

function idbBackend(first: IDBDatabase): LocalBackend {
  let db: IDBDatabase | null = null;
  const attach = (d: IDBDatabase) => {
    d.onclose = () => { db = null; };
    d.onversionchange = () => { d.close(); db = null; };
    db = d;
    return d;
  };
  attach(first);
  const rw = async () => {
    try {
      return (db || attach(await openDb())).transaction(STORE, 'readwrite', { durability: 'strict' });
    } catch {
      // الاتصال انقطع (يحدث على iPhone بعد بقاء التطبيق في الخلفية): نفتحه من جديد
      db = null;
      return attach(await openDb()).transaction(STORE, 'readwrite', { durability: 'strict' });
    }
  };
  return {
    load: async () => {
      // readwrite: ينتظر اكتمال آخر كتابة للنافذة السابقة
      const store = db!.transaction(STORE, 'readwrite').objectStore(STORE);
      const keys = store.getAllKeys(), values = store.getAll();
      await done(store.transaction);
      return keys.result.map((k, i): Entry => [String(k), values.result[i]]).filter(([k]) => ALL_KEYS.includes(k));
    },
    // بلا أي انتظار بين التغيير والحفظ: المعاملة كلها تُسلَّم للمتصفح في نفس اللحظة، فتكتمل ولو أُغلقت الصفحة فوراً
    write: async pick => {
      const tx = await rw();
      const finished = done(tx);
      try {
        const store = tx.objectStore(STORE);
        for (const [k, v] of pick()) store.put(v, k);
        tx.commit?.();
      } catch (e) {
        tx.abort();
        await finished.catch(() => undefined);
        throw e;
      }
      await finished;
    },
  };
}

/** نقل البيانات من localStorage مرة واحدة: كلها مع العلامة في معاملة واحدة، ثم تُحذف النسخة القديمة */
async function migrateLegacy(db: IDBDatabase): Promise<void> {
  const check = db.transaction(STORE).objectStore(STORE).get(MIGRATED);
  await done(check.transaction!);
  if (!check.result) {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    const store = tx.objectStore(STORE);
    for (const [k, v] of readLegacy(localStorage)) store.put(v, k);
    store.put(1, MIGRATED);
    await done(tx);
  }
  // الحذف أولاً: في تخزين ممتلئ تماماً لا تُقبل حتى العلامة. ولا يُلغي فشلها نقلاً اكتمل
  ALL_KEYS.forEach(k => localStorage.removeItem(k));
  try { localStorage.setItem(MOVED_FLAG, '1'); } catch (e) { console.error(e); }
}

/**
 * يُستدعى مرة واحدة قبل عرض التطبيق.
 * يعيد false فقط إذا كانت بيانات الجهاز في IndexedDB وتعذر فتحه (لا نعرض عندها تطبيقاً فارغاً).
 */
export async function initLocalDb(preview: boolean, lost: (unsaved: boolean) => void = () => {}): Promise<boolean> {
  // وضع المعاينة بلا خادم: يبقى على localStorage
  if (preview) { await setBackend(localStorageBackend(localStorage)); return true; }
  claimWindow(lost);
  try {
    const db = await openDb().catch(() => openDb());
    await migrateLegacy(db);
    if (!windowId) claimWindow(lost);
    await setBackend(idbBackend(db));
    navigator.storage?.persist?.().catch(() => undefined);
  } catch (e) {
    console.error('indexedDB unavailable', e);
    let moved = false;
    try { moved = localStorage.getItem(MOVED_FLAG) === '1'; } catch { /* التخزين غير متاح */ }
    if (moved) return false;
    try { await setBackend(localStorageBackend(localStorage)); } catch { await startMemoryOnly(); }
  }
  return true;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flushLocal(true); else checkWindow(); });
  // نافذة مجمّدة في الخلفية قد لا تعلم أن نافذة أخرى أخذت مكانها إلا عند عودتها
  for (const ev of ['pageshow', 'focus', 'storage']) window.addEventListener(ev, () => { checkWindow(); });
  window.addEventListener('pagehide', () => { void flushLocal(true); });
}
