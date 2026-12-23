// صفحة المشترك (بدون دخول): رابط شخصي /k/<المعرّف>/<التوقيع>. التوقيع HMAC بسرّ في الخادم فلا يمكن تخمين الروابط.
// تعرض فقط: الاسم، الباقة، تاريخ الانتهاء، المتبقي، وطريقة الدفع. لا هاتف ولا اسم مستخدم ولا كلمة مرور.
import { remainingDebtOf } from '../shared/promotions';

const SIG_HEX = 20; // 80 بت

async function portalKey(db: D1Database): Promise<CryptoKey> {
  let row = await db.prepare(`SELECT value FROM meta WHERE key = 'portal_secret'`).first<{ value: string }>();
  if (!row) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const secret = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
    await db.prepare(`INSERT OR IGNORE INTO meta (key, value) VALUES ('portal_secret', ?)`).bind(secret).run();
    row = await db.prepare(`SELECT value FROM meta WHERE key = 'portal_secret'`).first<{ value: string }>();
  }
  return crypto.subtle.importKey('raw', new TextEncoder().encode(row!.value), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

async function sign(key: CryptoKey, id: string): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`sub:${id}`)));
  return [...mac].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, SIG_HEX);
}

/** مقارنة بزمن ثابت */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** تواقيع كل المشتركين (للمكتب: تُبنى منها روابط الواتساب) */
export async function portalSigs(db: D1Database): Promise<Record<string, string>> {
  const key = await portalKey(db);
  const { results } = await db.prepare(`SELECT id FROM records WHERE collection = 'subscribers' AND deleted = 0`).all<{ id: string }>();
  const out: Record<string, string> = {};
  for (const r of results || []) out[r.id] = await sign(key, r.id);
  return out;
}

/** إلغاء كل الروابط القديمة: سرّ جديد */
export async function rotatePortalSecret(db: D1Database): Promise<void> {
  await db.prepare(`DELETE FROM meta WHERE key = 'portal_secret'`).run();
}

export interface PortalAccount {
  ispName: string;
  contactPhone: string;
  currency: 'IQD' | 'USD';
  name: string;
  planName: string;
  expiryDate: string;
  salePrice: number;
  debt: number;
  qi?: { receiveNumber: string; holder: string; qrText?: string };
  /** آخر بلاغ «دفعت» من هذه الصفحة وحالته */
  claim?: { amount: number; date: string; status: ClaimStatus };
}

export type ClaimStatus = 'open' | 'confirmed' | 'already' | 'rejected';
export const MAX_CLAIM_AMOUNT = 10_000_000;

/** «دفعت عبر سوبر كي»: بلاغ فقط، لا يغيّر الدين. المكتب يتأكد من وصول المبلغ ثم يُنشئ الوصل. null = مبلغ غير صالح */
export function buildPayClaim(sub: any, amount: unknown, note: unknown, id: string, now: Date, today: string) {
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0 || amount > MAX_CLAIM_AMOUNT) return null;
  const clean = String(note ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
  return {
    id,
    subscriberId: String(sub.id),
    subscriberName: String(sub.name || 'مشترك'),
    amount,
    ...(clean ? { note: clean } : {}),
    date: today,
    createdAt: now.toISOString(),
    status: 'open' as ClaimStatus,
  };
}

/** بلاغات الدفع لمشترك واحد، الأحدث أولاً */
export async function claimsOf(db: D1Database, subscriberId: string): Promise<any[]> {
  const { results } = await db
    .prepare(`SELECT data FROM records WHERE collection = 'payClaims' AND deleted = 0 AND json_valid(data) AND json_extract(data, '$.subscriberId') = ?`)
    .bind(subscriberId).all<{ data: string }>();
  return (results || []).map(r => JSON.parse(r.data)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** المشترك صاحب الرابط (بعد التحقق من التوقيع)، أو null */
export async function portalSubscriber(db: D1Database, id: string, sig: string): Promise<any | null> {
  if (!/^[0-9a-f]{20}$/.test(sig) || !id || id.length > 120) return null;
  const key = await portalKey(db);
  if (!same(await sign(key, id), sig)) return null;
  const row = await db.prepare(`SELECT data FROM records WHERE collection = 'subscribers' AND id = ? AND deleted = 0`).bind(id).first<{ data: string }>();
  if (!row?.data) return null;
  const s = JSON.parse(row.data);
  return s.archived ? null : s;
}

export const PORTAL_ISSUES = {
  connection_problem: 'لا يوجد اتصال بالإنترنت',
  slow_speed: 'الإنترنت بطيء',
  other: 'مشكلة أخرى',
} as const;
export type PortalIssue = keyof typeof PORTAL_ISSUES;

/** بلاغ عطل من صفحة المشترك: سجل بلاغ جاهز (دالة صرفة، مختبرة) */
export function buildPortalTicket(sub: any, issue: PortalIssue, note: string, ticketNumber: string, id: string, today: string) {
  const clean = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return {
    id,
    ticketNumber,
    subscriberId: String(sub.id),
    subscriberName: String(sub.name || 'مشترك'),
    phone: String(sub.phone || ''),
    towerName: String(sub.towerName || ''),
    issueType: issue,
    title: PORTAL_ISSUES[issue],
    description: clean ? `من صفحة المشترك: ${clean}` : 'بلاغ من صفحة المشترك',
    priority: issue === 'connection_problem' ? 'high' : 'medium',
    status: 'open',
    technicianName: '',
    createdAt: today,
    resolutionNotes: '',
    reportedBy: 'user',
  };
}

/** رقم البلاغ التالي TKT-26-0001 من الأرقام الموجودة */
export function nextTicketNumberFrom(nums: string[], year2: string): string {
  const prefix = `TKT-${year2}-`;
  let max = 0;
  for (const n of nums) if (n && n.startsWith(prefix)) { const v = parseInt(n.slice(prefix.length), 10); if (!isNaN(v) && v > max) max = v; }
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

/** بيانات صفحة المشترك، أو null إن كان الرابط غير صالح */
export async function portalAccount(db: D1Database, id: string, sig: string): Promise<PortalAccount | null> {
  if (!/^[0-9a-f]{20}$/.test(sig) || !id || id.length > 120) return null;
  const key = await portalKey(db);
  if (!same(await sign(key, id), sig)) return null;
  const row = await db.prepare(`SELECT data FROM records WHERE collection = 'subscribers' AND id = ? AND deleted = 0`).bind(id).first<{ data: string }>();
  if (!row?.data) return null;
  const s = JSON.parse(row.data);
  if (s.archived) return null;
  const st = await db.prepare(`SELECT data FROM records WHERE collection = 'settings' AND deleted = 0 LIMIT 1`).first<{ data: string }>();
  const settings = st?.data ? JSON.parse(st.data) : {};
  const q = settings.qiPay;
  const qiOn = q && q.enabled && /^\d{6,20}$/.test(String(q.receiveNumber || '')) && String(q.holder || '').trim();
  const claim = (await claimsOf(db, id))[0];
  return {
    ispName: String(settings.ispName || ''),
    contactPhone: String(settings.contactPhone || ''),
    currency: settings.currency === 'USD' ? 'USD' : 'IQD',
    name: String(s.name || ''),
    planName: String(s.planName || ''),
    expiryDate: String(s.expiryDate || ''),
    salePrice: Number(s.salePrice) || 0,
    debt: remainingDebtOf(s),
    qi: qiOn ? { receiveNumber: String(q.receiveNumber), holder: String(q.holder).trim(), qrText: q.qrText ? String(q.qrText) : undefined } : undefined,
    claim: claim ? { amount: Number(claim.amount) || 0, date: String(claim.date || ''), status: claim.status } : undefined,
  };
}
