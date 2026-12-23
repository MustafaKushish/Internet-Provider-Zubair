import type { PayClaim, PaymentRecord, Subscriber } from '../types/isp';
import { diffDays } from './dates';

/*
 * بلاغات «دفعت» من صفحة المشترك. دوال صرفة (مختبرة).
 * المبلغ الذي كتبه المشترك تلميح فقط: يُقارن بالدين الحالي عند التأكيد.
 */

/** معرّف ثابت للوصل: لو أكّد جهازان نفس البلاغ يبقى وصل واحد */
export const claimReceiptId = (claimId: string) => `pay_${claimId}`;

export interface OpenClaim { claim: PayClaim; sub: Subscriber }

/** البلاغات المفتوحة مع مشتركيها، الأقدم أولاً */
export function openClaims(claims: PayClaim[], subscribers: Subscriber[]): OpenClaim[] {
  const open = claims.filter(c => c.status === 'open');
  if (!open.length) return [];
  const byId = new Map(subscribers.map(s => [s.id, s]));
  return open
    .flatMap(claim => { const sub = byId.get(claim.subscriberId); return sub ? [{ claim, sub }] : []; })
    .sort((a, b) => a.claim.createdAt.localeCompare(b.claim.createdAt));
}

/** المبلغ يغطيه الدين → دفعة على الدين. أكثر من الدين → تجديد، وإلا زاد «المدفوع» عن المستحق واختفى الفرق */
export const claimRoute = (amount: number, debt: number): 'payment' | 'renewal' => (amount <= debt ? 'payment' : 'renewal');

/** وصل سُجّل للمشترك من يوم قبل البلاغ: قد يكون نفس التحويل سجّله موظف من واتساب */
export function recentReceipt(claim: PayClaim, payments: PaymentRecord[]): PaymentRecord | undefined {
  return payments
    .filter(p => p.subscriberId === claim.subscriberId && p.amount > 0 && diffDays(claim.date, p.date) >= -1)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}

export const closeClaim = (claims: PayClaim[], id: string, status: PayClaim['status'], by: string, now = new Date()): PayClaim[] =>
  claims.map(c => (c.id === id ? { ...c, status, handledBy: by, handledAt: now.toISOString() } : c));
