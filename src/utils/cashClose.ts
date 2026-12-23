import type { CashClose } from '../types/isp';

/*
 * استلام الصندوق مساءً: الموظف يسلّم النقد، والمكتب يكتب المبلغ الذي عدّه فعلاً.
 * التطبيق يقارنه بالمطلوب حسب الوصولات ويحفظ الفرق. دوال صرفة (مختبرة).
 */

/** بصمة 53 بت للاسم الكامل (cyrb53): قصيرة وثابتة، ولا تقصّ الأسماء العربية الطويلة */
function nameHash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** معرّف سجل جديد: ثابت لكل موظف ويوم (جهازان يسجلان نفس الاستلام = سجل واحد) */
export const closeId = (date: string, staff: string) => `cc_${date}_h${nameHash(staff.trim())}`;

/**
 * استلام موظف في يوم: يُطابَق بالتاريخ والاسم الكامل لا بالمعرّف
 * (المعرّفات القديمة كانت تقصّ الاسم، فيتشابه «محمد عبد الله» و«محمد عبد الرحمن»). عند التكرار: الأحدث.
 */
export function findClose(closes: CashClose[], date: string, staff: string): CashClose | undefined {
  const name = staff.trim();
  let best: CashClose | undefined;
  for (const c of closes) {
    if (c.date !== date || c.staffName.trim() !== name) continue;
    if (!best || c.createdAt > best.createdAt) best = c;
  }
  return best;
}

export type DiffKind = 'exact' | 'short' | 'over';
/** فرق أقل من 250 د.ع (فكة) يُعدّ مطابقاً */
export const DIFF_TOLERANCE = 250;
export function diffKind(expected: number, counted: number): DiffKind {
  const d = counted - expected;
  if (Math.abs(d) < DIFF_TOLERANCE) return 'exact';
  return d < 0 ? 'short' : 'over';
}

export const DIFF_LABEL: Record<DiffKind, string> = { exact: 'مطابق', short: 'عجز', over: 'زيادة' };

export interface CloseRowState {
  name: string;
  expected: number;
  close?: CashClose;
  /** تغيّرت الوصولات بعد الاستلام (وصل جديد أو حذف) */
  changed: boolean;
}

export function closeState(rows: { name: string; handOver: number }[], closes: CashClose[], date: string): CloseRowState[] {
  return rows.map(r => {
    const close = findClose(closes, date, r.name);
    return { name: r.name, expected: r.handOver, close, changed: !!close && close.expected !== r.handOver };
  });
}

export interface CloseSummary { open: string[]; closedCount: number; short: number; over: number }

/** من لم يُستلم منه بعد، ومجموع العجز والزيادة لليوم */
export function closeSummary(states: CloseRowState[]): CloseSummary {
  const out: CloseSummary = { open: [], closedCount: 0, short: 0, over: 0 };
  for (const s of states) {
    if (!s.close) { if (s.expected > 0) out.open.push(s.name); continue; }
    out.closedCount++;
    const d = s.close.counted - s.close.expected;
    if (diffKind(s.close.expected, s.close.counted) === 'short') out.short += -d;
    else if (diffKind(s.close.expected, s.close.counted) === 'over') out.over += d;
  }
  return out;
}

/** العجز المتراكم لكل موظف خلال شهر (YYYY-MM): لمعرفة من يتكرر عنده العجز */
export function monthlyShortages(closes: CashClose[], month: string): { name: string; short: number; days: number }[] {
  const m = new Map<string, { short: number; days: number }>();
  for (const c of closes) {
    if (!c.date.startsWith(month) || diffKind(c.expected, c.counted) !== 'short') continue;
    if (findClose(closes, c.date, c.staffName) !== c) continue; // سجل مكرر لنفس اليوم: الأحدث فقط
    const e = m.get(c.staffName) || { short: 0, days: 0 };
    e.short += c.expected - c.counted;
    e.days++;
    m.set(c.staffName, e);
  }
  return [...m.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.short - a.short);
}

/** أسماء من قبض نقداً في `date` ولم يُستلم منه الصندوق بعد (لتنبيه الجرس مساءً) */
export function openHandovers(
  payments: { date?: string; collectedBy?: string; paymentMethod?: string; amount?: number }[],
  expenses: { date?: string; paidBy?: string; amount?: number }[],
  closes: CashClose[],
  date: string,
): string[] {
  const cash = new Map<string, number>();
  for (const p of payments) {
    if ((p.date || '').slice(0, 10) !== date || p.paymentMethod !== 'cash') continue;
    const k = p.collectedBy || 'غير محدد';
    cash.set(k, (cash.get(k) || 0) + (p.amount || 0));
  }
  for (const e of expenses) {
    if ((e.date || '').slice(0, 10) !== date || !e.paidBy || !cash.has(e.paidBy)) continue;
    cash.set(e.paidBy, cash.get(e.paidBy)! - (e.amount || 0));
  }
  return [...cash.entries()].filter(([name, v]) => v > 0 && !findClose(closes, date, name)).map(([name]) => name);
}

/** من هذه الساعة (بتوقيت الجهاز) يذكّر الجرس باستلام الصندوق */
export const CASH_ALERT_HOUR = 20;
