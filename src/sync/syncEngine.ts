import { apiRequest, ApiError } from './api';
import { COLLECTION_NAMES, COLLECTION_RULES, type Collection, type Role } from '../../shared/access';
import { keepProtected, needsOffice, redact, viewOf, type DataView } from '../../shared/techView';
import { LOCAL_KEYS, readLocal, writeLocal } from '../utils/localDb';

/**
 * مزامنة تلقائية بين بيانات المتصفح والخادم
 *
 * - "الظل" (shadow) يحفظ آخر نسخة يعرفها الجهاز من الخادم لكل سجل
 * - أي اختلاف بين البيانات المحلية والظل = تغيير محلي يُرفع للخادم
 * - السحب يجلب ما تغيّر على الخادم منذ آخر رقم نسخة (cursor)
 * - التعديل المحلي غير المرفوع لا يُستبدل بنسخة الخادم (آخر تعديل هو الذي يُعتمد)
 * - البيانات تبقى محفوظة في المتصفح، فالعمل يستمر بدون إنترنت ويُرفع عند عودة الاتصال
 * - الحذف يُرفع فقط إذا رأيناه يحدث على هذا الجهاز (`pendingDeletes`). سجل ناقص عند فتح التطبيق
 *   بلا حذف مسجّل = ضاع من التخزين، فيُستعاد من الظل ولا يُحذف من الخادم (`recover`)
 * - الفني يستلم نسخة بلا مبالغ (`view: 'tech'`). دخول دور آخر على نفس الجهاز يبدّل النسخة كلها (`switchView`)
 */

export type CollectionName = Collection;
export const COLLECTIONS: CollectionName[] = COLLECTION_NAMES;

type Item = { id: string; [key: string]: any };

export interface CollectionAdapter {
  get: () => Item[];
  set: (updater: (prev: Item[]) => Item[]) => void;
  /** حفظ القائمة على الجهاز فوراً (في نفس معاملة حالة المزامنة) */
  save?: (items: Item[]) => void;
  /** تحويل البيانات القادمة من الخادم (مثلاً إعادة حساب حالة المشترك) */
  fromServer?: (data: any) => Item;
}

export type SyncPhase = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  lastSyncAt: number | null;
  pending: number;
  message?: string;
}

interface PersistedState {
  epoch: string | null;
  cursor: number;
  initialized: boolean;
  /** بيانات نُقلت من تخزين ممتلئ: تُراجع كلها مع الخادم مرة واحدة قبل أي رفع */
  verify?: boolean;
  /** المجموعات التي سُحبت حتى الآن (حسب دور المستخدم ونسخة التطبيق) */
  cols?: string[];
  /** نسخة البيانات على الجهاز: كاملة للمكتب أو بلا مبالغ للفني (بلا قيمة = حفظها إصدار قديم، وهي كاملة) */
  view?: DataView;
  shadow: Record<string, Record<string, string>>;
}

interface ServerRecord {
  collection: CollectionName;
  id: string;
  version: number;
  deleted: boolean;
  data: any;
}

interface PushResult {
  collection: CollectionName;
  id: string;
  status: 'ok' | 'rejected';
  deleted?: boolean;
  data?: any;
  reason?: string;
  current?: ServerRecord | null;
}

const PUSH_CHUNK = 20;

/** JSON بترتيب مفاتيح ثابت حتى تكون المقارنة موثوقة */
function stable(value: any): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(v => (v === undefined ? 'null' : stable(v))).join(',')}]`;
  const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
}

/** الحقول المحسوبة تلقائياً لا تُرفع (تتغير يومياً على كل جهاز) */
function normalize(collection: CollectionName, item: Item): Item {
  if (collection === 'subscribers') {
    const { paymentStatus: _p, status, ...rest } = item;
    return status === 'suspended' ? { ...rest, status } : (rest as Item);
  }
  return item;
}

function canonical(collection: CollectionName, item: Item): string {
  return stable(normalize(collection, item));
}

function emptyState(): PersistedState {
  return { epoch: null, cursor: 0, initialized: false, shadow: {} };
}

function loadState(): PersistedState {
  const s = readLocal<Partial<PersistedState>>(LOCAL_KEYS.syncState);
  return { ...emptyState(), ...s, shadow: s?.shadow || {} };
}

type Op = { id: string; item: Item | null };

/** تطبيق عمليات على مصفوفة: استبدال/حذف بالمعرّف، والجديد يُضاف في الأعلى */
function applyOps(prev: Item[], ops: Op[]): Item[] {
  if (!ops.length) return prev;
  const byId = new Map(ops.map(o => [o.id, o.item]));
  const out: Item[] = [];
  const seen = new Set<string>();
  for (const it of prev) {
    if (byId.has(it.id)) {
      seen.add(it.id);
      const rep = byId.get(it.id);
      if (rep) out.push(rep);
    } else {
      out.push(it);
    }
  }
  const added = ops.filter(o => o.item && !seen.has(o.id)).map(o => o.item as Item);
  return [...added, ...out];
}

export class SyncEngine {
  private state: PersistedState = loadState();
  private running = false;
  private again = false;
  private status: SyncStatus = { phase: 'idle', lastSyncAt: null, pending: 0 };
  /** تغييرات رفضها الخادم بخطأ داخلي في آخر رفع (تبقى معلقة وتُعاد في الدورة التالية) */
  private stuck: string[] = [];

  constructor(
    private adapters: () => Record<CollectionName, CollectionAdapter>,
    private onStatus: (s: SyncStatus) => void,
    private onAuthError: () => void,
    private onRejected: (messages: string[]) => void,
    private onRecovered: (count: number) => void = () => {},
    private role: () => Role = () => 'admin',
    private onViewChanged: (view: DataView) => void = () => {},
  ) {}

  private canEditSettings() { return COLLECTION_RULES.settings.update.includes(this.role()); }
  private view(): DataView { return viewOf(this.role()); }

  /** المكتب دخل على جهاز بياناته بلا مبالغ: لا يُسمح بالعمل حتى تصل النسخة الكاملة */
  needsFullData(): boolean {
    return this.state.initialized && this.state.view === 'tech' && this.view() === 'full';
  }

  private save() {
    writeLocal(LOCAL_KEYS.syncState, this.state);
  }

  /** ما حذفه المستخدم على هذا الجهاز ولم يُرفع بعد (محفوظ، فيبقى بعد إعادة فتح التطبيق) */
  private deletes = new Map<CollectionName, Set<string>>(
    Object.entries(readLocal<Record<string, string[]>>(LOCAL_KEYS.pendingDeletes) || {}).map(([c, ids]) => [c as CollectionName, new Set(ids)]),
  );
  private recovered = false;

  /**
   * يُستدعى بعد كل تغيير محلي وقبل كل رفع. في المرة الأولى بعد فتح التطبيق: السجلات الناقصة بلا حذف مسجّل
   * ضاعت من التخزين وتُستعاد. بعدها: كل نقص جديد هو حذف قام به المستخدم.
   */
  trackDeletes() {
    if (!this.recovered) { this.recovered = true; this.recover(); }
    let changed = false;
    for (const c of COLLECTIONS) {
      const shadow = this.shadowOf(c);
      const local = new Set(this.adapters()[c].get().map(it => it.id));
      const known = this.deletes.get(c);
      for (const id of known || []) if (local.has(id) || !(id in shadow)) { known!.delete(id); changed = true; }
      for (const id of Object.keys(shadow)) {
        if (local.has(id) || known?.has(id)) continue;
        if (!this.deletes.has(c)) this.deletes.set(c, new Set());
        this.deletes.get(c)!.add(id);
        changed = true;
      }
    }
    if (changed) writeLocal(LOCAL_KEYS.pendingDeletes, Object.fromEntries([...this.deletes].map(([c, ids]) => [c, [...ids]])));
  }

  /**
   * مشتركون لهم وصولات لم تصل للخادم بعد: نسختهم المحلية هي الصحيحة دائماً.
   * onServer: وصولات رأيناها على الخادم الآن (الظل القديم قد لا يعرفها)
   */
  private unsentPayers(onServer: Set<string> = new Set()): Set<string> {
    const shadow = this.shadowOf('payments');
    return new Set(this.adapters().payments.get().filter(p => !(p.id in shadow) && !onServer.has(p.id)).map(p => String(p.subscriberId)));
  }

  private recover() {
    const adapters = this.adapters();
    const lost = new Map<CollectionName, string[]>();
    for (const c of COLLECTIONS) {
      const local = new Set(adapters[c].get().map(it => it.id));
      const ids = Object.keys(this.shadowOf(c)).filter(id => !local.has(id) && !this.deletes.get(c)?.has(id));
      if (ids.length) lost.set(c, ids);
    }
    if (!lost.size) return;
    // وصولات ناقصة = حفظ البيانات فشل بعد حفظ حالة المزامنة، فقد تكون بقية السجلات قديمة أيضاً
    const stale = lost.has('payments');
    const unsent = this.unsentPayers();
    let count = 0;
    for (const c of COLLECTIONS) {
      const shadow = this.shadowOf(c);
      const ad = adapters[c];
      const ids = [...(lost.get(c) || [])];
      if (stale) {
        for (const it of ad.get()) {
          if (it.id in shadow && canonical(c, it) !== shadow[it.id] && !(c === 'subscribers' && unsent.has(it.id))) ids.push(it.id);
        }
      }
      const ops = ids.map((id): Op => {
        const data = JSON.parse(shadow[id]);
        return { id, item: ad.fromServer ? ad.fromServer(data) : data };
      });
      if (ops.length) ad.set(prev => applyOps(prev, ops));
      count += ops.length;
    }
    this.onRecovered(count);
  }

  private setStatus(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    this.onStatus(this.status);
  }

  private shadowOf(c: CollectionName) {
    return (this.state.shadow[c] ||= {});
  }

  /** عدد التغييرات المحلية التي لم تُرفع بعد */
  pendingCount(): number {
    return COLLECTIONS.reduce((n, c) => n + this.diff(c).length, 0);
  }

  private diff(c: CollectionName) {
    const adapter = this.adapters()[c];
    const shadow = this.shadowOf(c);
    const changes: { collection: CollectionName; id: string; deleted?: boolean; data?: Item }[] = [];
    // الإعدادات للمدير فقط: القيم الافتراضية التي يكملها الجهاز ليست تعديلاً من الفني أو المحاسب
    if (c === 'settings' && !this.canEditSettings()) return changes;
    const seen = new Set<string>();
    for (const item of adapter.get()) {
      if (!item || !item.id) continue;
      seen.add(item.id);
      if (shadow[item.id] !== canonical(c, item)) {
        changes.push({ collection: c, id: item.id, data: normalize(c, item) });
      }
    }
    for (const id of Object.keys(shadow)) {
      if (!seen.has(id)) changes.push({ collection: c, id, deleted: true });
    }
    return changes;
  }

  private stopped = false;
  /** النافذة لم تعد الفعالة: لا رفع ولا سحب ولا تسجيل خروج بعد الآن */
  stop() { this.stopped = true; }

  /** دورة مزامنة كاملة: رفع ثم سحب. الاستدعاءات المتزامنة تُدمج في دورة واحدة */
  async sync(): Promise<void> {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    this.setStatus({ phase: 'syncing', message: undefined });
    try {
      do {
        this.again = false;
        if (!this.state.initialized) {
          await this.initialSync();
        } else if ((this.state.view || 'full') !== this.view()) {
          this.trackDeletes();
          await this.switchView();
        } else {
          if (!this.state.view) { this.state.view = this.view(); this.save(); }
          this.trackDeletes();
          if (this.state.verify) await this.pull(true);
          await this.push();
          await this.pull();
        }
      } while (this.again);
      if (this.stuck.length) {
        this.setStatus({
          phase: 'error',
          lastSyncAt: Date.now(),
          pending: this.pendingCount(),
          message: `تمت المزامنة، لكن تعذر رفع ${this.stuck.length === 1 ? 'تغيير واحد' : `${this.stuck.length} تغييرات`}: ${this.stuck[0]} ستُعاد المحاولة تلقائياً.`,
        });
      } else {
        this.setStatus({ phase: 'synced', lastSyncAt: Date.now(), pending: 0 });
      }
    } catch (err) {
      if (this.stopped) return;
      const e = err as ApiError;
      if (e?.status === 401) {
        this.setStatus({ phase: 'error', message: e.message });
        this.onAuthError();
      } else {
        this.setStatus({
          phase: e?.offline ? 'offline' : 'error',
          message: e?.message,
          pending: this.pendingCount(),
        });
      }
    } finally {
      this.running = false;
    }
  }

  /** كل طلبات المزامنة تمر من هنا: بعد التوقف لا يُرسل شيء ولا تُطبَّق نتيجة وصلت متأخرة */
  private async request<T>(path: string, options?: Parameters<typeof apiRequest>[1]): Promise<T> {
    if (this.stopped) throw new Error('stopped');
    const res = await apiRequest<T>(path, options);
    if (this.stopped) throw new Error('stopped');
    return res;
  }

  private async fetchAll(since: number): Promise<{ epoch: string; records: ServerRecord[]; cursor: number; cols?: string[] }> {
    const all: ServerRecord[] = [];
    let cursor = since;
    let epoch = '';
    let cols: string[] | undefined;
    for (;;) {
      const res = await this.request<{ cols?: string[]; epoch: string; records: ServerRecord[]; cursor: number; hasMore: boolean }>(
        `/api/sync?since=${cursor}&view=${this.view()}`,
      );
      epoch = res.epoch;
      cols = res.cols?.filter(c => (COLLECTIONS as string[]).includes(c));
      all.push(...res.records);
      cursor = res.cursor;
      if (!res.hasMore) break;
    }
    return { epoch, records: all, cursor, cols };
  }

  /**
   * أول مزامنة على هذا الجهاز:
   * - الخادم فارغ → تُرفع بيانات هذا الجهاز (نقل البيانات القديمة للسحابة)
   * - الخادم فيه بيانات → تحل محل البيانات المحلية
   */
  private async initialSync() {
    const { epoch, records, cursor, cols } = await this.fetchAll(0);
    const live = records.filter(r => !r.deleted);
    this.state = { epoch, cursor, cols, view: this.view(), initialized: true, shadow: {} };
    if (live.length > 0) {
      this.replaceAll(live);
      this.save();
      // الإعدادات المحلية غير الموجودة على الخادم تُرفع في الدورة القادمة
      return;
    }
    this.save();
    await this.push();
  }

  /** نسخة الخادم تحل محل كل البيانات المحلية. pending: تعديلات لم تُرفع بعد تبقى فوقها وتُرفع لاحقاً */
  private replaceAll(live: ServerRecord[], pending: { collection: CollectionName; id: string; deleted?: boolean; data?: Item }[] = []) {
    const adapters = this.adapters();
    // الأحدث أولاً كما تعرضه المنظومة
    const sorted = [...live].sort((a, b) => b.version - a.version);
    for (const c of COLLECTIONS) {
      const own = sorted.filter(r => r.collection === c);
      const shadow = this.shadowOf(c);
      own.forEach(r => { shadow[r.id] = canonical(c, r.data); });
      const ad = adapters[c];
      // الإعدادات غير الموجودة على الخادم تبقى المحلية (وتُرفع)
      if (c === 'settings' && own.length === 0) continue;
      const mine = new Map(pending.filter(p => p.collection === c).map(p => [p.id, p]));
      const items: Item[] = [];
      for (const r of own) {
        const p = mine.get(r.id);
        mine.delete(r.id);
        if (p?.deleted) continue;
        items.push(p ? keepProtected(c, r.data, p.data!) : r.data);
      }
      const added = [...mine.values()].filter(p => p.data).map(p => (this.view() === 'tech' ? redact(c, p.data!) : p.data!));
      ad.set(() => [...added, ...items].map(d => (ad.fromServer ? ad.fromServer(d) : d)));
    }
  }

  /**
   * دخل دور آخر على هذا الجهاز (مكتب ↔ فني): يُرفع ما لم يُرفع، ثم تُستبدل كل البيانات بنسخة الدور الجديد.
   * الحذف من الجهاز هنا ليس حذفاً من الخادم، لأن الظل يُبنى من جديد مع البيانات.
   */
  private async switchView() {
    const to = this.view();
    const all = () => COLLECTIONS.flatMap(c => this.diff(c));
    // عمل المكتب لا يُرفع بحساب الفني: يضيع التجديد أو يُرفض الوصل
    if (to === 'tech') {
      const known = (c: CollectionName, id: string) => { const s = this.shadowOf(c)[id]; return s ? JSON.parse(s) : undefined; };
      if (all().some(ch => needsOffice(ch, known(ch.collection, ch.id), !this.state.view))) {
        throw new ApiError(409, 'على هذا الجهاز عمليات مالية لم تُرفع بعد. ليدخل المدير أو المحاسب أولاً حتى تُرفع، ثم الفني.');
      }
    }
    await this.push();
    if (to === 'tech' && this.stuck.length) throw new ApiError(500, this.stuck[0]);
    const { epoch, records, cursor, cols } = await this.fetchAll(0);
    if (this.view() !== to) { this.again = true; return; }
    const pending = all();
    this.state = { epoch, cursor, cols, view: to, initialized: true, shadow: {} };
    this.replaceAll(records.filter(r => !r.deleted), pending);
    this.save();
    this.onViewChanged(to);
  }

  /** verify: يراجع كل سجلات الخادم، وعند تعارض مع نسخة محلية قديمة تُعتمد نسخة الخادم */
  private async pull(verify = false) {
    let { epoch, records, cursor, cols } = await this.fetchAll(verify ? 0 : this.state.cursor);
    if (this.state.epoch && epoch && epoch !== this.state.epoch) {
      // قاعدة البيانات على الخادم أُعيد إنشاؤها: نبدأ من جديد
      this.state = emptyState();
      this.save();
      await this.initialSync();
      return;
    }
    // مجموعة جديدة على هذا الجهاز (تحديث التطبيق أو مستخدم بصلاحية أوسع): المؤشر تجاوز سجلاتها القديمة، فنسحب الكل مرة واحدة
    const newCols = !!cols?.some(c => !this.state.cols?.includes(c));
    if (newCols && !verify) ({ epoch, records, cursor, cols } = await this.fetchAll(0));
    const sameCols = !cols || (!newCols && cols.length === this.state.cols?.length);
    // لا جديد: لا داعي لإعادة كتابة حالة المزامنة كل 15 ثانية
    if (!verify && sameCols && !records.length && cursor === this.state.cursor && this.state.epoch) return;
    this.applyRemote(records, verify);
    delete this.state.verify;
    if (cols) this.state.cols = cols;
    this.state.cursor = Math.max(this.state.cursor, cursor);
    this.state.epoch = epoch || this.state.epoch;
    this.save();
  }

  private applyRemote(records: ServerRecord[], preferServer = false) {
    if (!records.length) return;
    const adapters = this.adapters();
    const unsent = preferServer ? this.unsentPayers(new Set(records.filter(r => r.collection === 'payments').map(r => r.id))) : null;
    for (const c of COLLECTIONS) {
      const own = records.filter(r => r.collection === c);
      if (!own.length) continue;
      const ad = adapters[c];
      const shadow = this.shadowOf(c);
      const local = new Map(ad.get().map(it => [it.id, it]));
      const ops: Op[] = [];
      for (const r of own) {
        const li = local.get(r.id);
        // تعديل محلي لم يُرفع بعد يبقى كما هو وسيُرفع في الدورة القادمة
        let pending = li ? canonical(c, li) !== shadow[r.id] : shadow[r.id] !== undefined;
        // الخادم تغيّر عما نعرفه والنسخة المحلية مختلفة: نسخة الخادم أحدث، إلا لمشترك له وصل لم يُرفع
        if (pending && li && unsent && !(c === 'subscribers' && unsent.has(r.id))
          && (r.deleted ? undefined : canonical(c, r.data)) !== shadow[r.id]) pending = false;
        // من لا يعدّل الإعدادات يأخذ نسخة الخادم دائماً (الاختلاف المحلي قيم افتراضية فقط)
        if (c === 'settings' && !this.canEditSettings()) pending = false;
        if (r.deleted) {
          delete shadow[r.id];
          if (!pending || !li) ops.push({ id: r.id, item: null });
        } else {
          shadow[r.id] = canonical(c, r.data);
          if (!pending) ops.push({ id: r.id, item: ad.fromServer ? ad.fromServer(r.data) : r.data });
        }
      }
      if (ops.length) ad.set(prev => applyOps(prev, ops));
    }
  }

  private async push() {
    // الوصولات تُرفع قبل المشتركين: الخادم يقبل زيادة "المدفوع" فقط إذا وُجدت وصولات تغطيها
    const order: CollectionName[] = ['payments', ...COLLECTIONS.filter(c => c !== 'payments')];
    const changes = order.flatMap(c => this.diff(c));
    if (!changes.length) return;
    this.setStatus({ pending: changes.length });
    const rejected: string[] = [];

    this.stuck = [];
    // خطأ خادم (500) في دفعة: تُرسل تغييراتها واحداً واحداً، والتغيير الذي يفشل وحده يبقى معلقاً
    // ولا يوقف بقية المزامنة (كان سجل واحد يوقف رفع وسحب كل شيء)
    const queue: typeof changes[] = [];
    for (let i = 0; i < changes.length; i += PUSH_CHUNK) queue.push(changes.slice(i, i + PUSH_CHUNK));
    // وصل عالق: يُؤجَّل رفع مشتركه معه، وإلا رفض الخادم زيادة «المدفوع» (بلا وصل يغطيها) وعاد الدين على الجهاز
    const held = new Set<string>();
    while (queue.length) {
      const chunk = queue.shift()!.filter(ch => !(ch.collection === 'subscribers' && held.has(ch.id)));
      if (!chunk.length) continue;
      const sent = new Map(chunk.map(ch => [`${ch.collection}\u0000${ch.id}`, ch.data ? canonical(ch.collection, ch.data) : null]));
      let results: PushResult[];
      try {
        ({ results } = await this.request<{ results: PushResult[] }>('/api/sync', { body: { changes: chunk, view: this.state.view === 'tech' ? 'tech' : this.view() } }));
      } catch (err) {
        const e = err as ApiError;
        if (e?.offline || e?.status === 401 || !(e?.status >= 500)) throw err;
        if (chunk.length > 1) { queue.unshift(...chunk.map(ch => [ch])); continue; }
        this.stuck.push(e.message);
        if (chunk[0].collection === 'payments' && chunk[0].data?.subscriberId) held.add(String(chunk[0].data.subscriberId));
        continue;
      }

      const adapters = this.adapters();
      const opsBy: Partial<Record<CollectionName, Op[]>> = {};
      for (const r of results) {
        const shadow = this.shadowOf(r.collection);
        const ad = adapters[r.collection];
        const ops = (opsBy[r.collection] ||= []);
        if (r.status === 'ok') {
          if (r.deleted) {
            delete shadow[r.id];
          } else {
            const serverCanon = canonical(r.collection, r.data);
            shadow[r.id] = serverCanon;
            // الخادم عدّل السجل (مثلاً رقم وصل مكرر) → نأخذ نسخته
            if (serverCanon !== sent.get(`${r.collection}\u0000${r.id}`)) {
              ops.push({ id: r.id, item: ad.fromServer ? ad.fromServer(r.data) : r.data });
            }
          }
        } else {
          // مرفوض (صلاحيات): نعيد السجل إلى حالته على الخادم
          if (r.current && !r.current.deleted) {
            shadow[r.id] = canonical(r.collection, r.current.data);
            ops.push({ id: r.id, item: ad.fromServer ? ad.fromServer(r.current.data) : r.current.data });
          } else {
            delete shadow[r.id];
            ops.push({ id: r.id, item: null });
          }
          if (r.reason) rejected.push(r.reason);
        }
      }
      for (const c of COLLECTIONS) {
        const ops = opsBy[c];
        if (ops && ops.length) adapters[c].set(prev => applyOps(prev, ops));
      }
      this.save();
    }
    if (rejected.length) this.onRejected([...new Set(rejected)]);
  }

  /** عند تسجيل خروج نهائي أو تغيير الخادم */
  reset() {
    this.state = emptyState();
    this.save();
  }
}
