import type { Feedback, Subscriber, SupportTicket, SystemSettings } from '../types/isp';
import { renderMessage, type TicketMessageInfo } from './messageTemplates';
import { diffDays } from './dates';

/*
 * تقييم المشتركين (1–5 نجوم) بعد التركيب أو حل العطل. دوال صرفة (مختبرة).
 * الطلب يُرسل بالواتساب (قالب «feedback»)، والموظف يسجّل الرقم الذي ردّ به المشترك.
 */

export const STAR_LABELS = ['', 'سيئ', 'مقبول', 'جيد', 'جيد جداً', 'ممتاز'];

/** كم يوماً بعد التركيب نعرض «اطلب تقييم التركيب» في ملف المشترك */
export const INSTALL_FEEDBACK_DAYS = 30;

export function feedbackReason(kind: 'install' | 'ticket', ticket?: Pick<SupportTicket, 'ticketNumber'>): string {
  return kind === 'install'
    ? 'تم تركيب خدمة الإنترنت لديك، نتمنى أن تكون راضياً عنها.'
    : `تم إصلاح العطل الذي أبلغت عنه${ticket?.ticketNumber ? ` (بلاغ ${ticket.ticketNumber})` : ''}.`;
}

export function feedbackMessage(sub: Subscriber, s: SystemSettings, kind: 'install' | 'ticket', ticket?: SupportTicket): string {
  return renderMessage('feedback', sub, s, { feedbackReason: feedbackReason(kind, ticket) });
}

type TicketContact = Pick<SupportTicket, 'subscriberId' | 'subscriberName' | 'phone' | 'towerName'>;

/** رسالة حالة البلاغ (قالب «ticket»)؛ الاسم كما كُتب في البلاغ */
export function ticketMessage(t: TicketContact & TicketMessageInfo, sub: Subscriber | undefined, s: SystemSettings): string {
  return renderMessage('ticket', { ...(sub || subscriberStub(t)), name: t.subscriberName }, s, { ticket: t });
}

/** مشترك بلا سجل (بلاغ لمشترك محذوف): يكفي الاسم والهاتف للرسالة */
export const subscriberStub = (t: TicketContact): Subscriber => ({
  id: t.subscriberId, name: t.subscriberName, phone: t.phone, username: '', upstreamProvider: '', planName: '', costPrice: 0, salePrice: 0,
  paidAmount: 0, startDate: '', expiryDate: '', status: 'active', paymentStatus: 'paid', towerName: t.towerName || '', createdAt: '',
});

export const markSent = (f: Feedback | undefined, today: string): Feedback => ({ ...f, sentAt: today });
export const rate = (f: Feedback | undefined, stars: number, today: string, by: string): Feedback =>
  ({ ...f, stars: Math.min(5, Math.max(1, Math.round(stars))), at: today, by });

/** هل يُعرض طلب تقييم التركيب؟ مشترك جديد (آخر 30 يوماً، ليس مستورداً) أو عنده تقييم */
export function showInstallFeedback(sub: Subscriber, today: string): boolean {
  if (sub.installFeedback?.sentAt || sub.installFeedback?.stars) return true;
  if (sub.archived || sub.source === 'import' || !sub.createdAt) return false;
  const d = diffDays(sub.createdAt.slice(0, 10), today);
  return d >= 0 && d <= INSTALL_FEEDBACK_DAYS;
}

export interface FeedbackStats {
  count: number;
  avg: number | null;
  /** عدد كل تقييم من 1 إلى 5 (الفهرس 0 = نجمة واحدة) */
  dist: number[];
  /** طلبات أُرسلت ولم يُسجّل لها رد */
  waiting: number;
  /** تقييمات 1–2: يجب الاتصال بهم */
  unhappy: { name: string; stars: number; source: 'install' | 'ticket'; at: string }[];
}

/** رضا المشتركين من تقييمات مسجّلة منذ `since` (YYYY-MM-DD) */
export function feedbackStats(subscribers: Subscriber[], tickets: SupportTicket[], since: string): FeedbackStats {
  const items: { name: string; f: Feedback; source: 'install' | 'ticket' }[] = [
    ...subscribers.filter(s => s.installFeedback).map(s => ({ name: s.name, f: s.installFeedback!, source: 'install' as const })),
    ...tickets.filter(t => t.feedback).map(t => ({ name: t.subscriberName, f: t.feedback!, source: 'ticket' as const })),
  ];
  const dist = [0, 0, 0, 0, 0];
  let sum = 0, count = 0, waiting = 0;
  const unhappy: FeedbackStats['unhappy'] = [];
  for (const { name, f, source } of items) {
    if (f.stars && (f.at || '') >= since) {
      dist[f.stars - 1]++;
      sum += f.stars;
      count++;
      if (f.stars <= 2) unhappy.push({ name, stars: f.stars, source, at: f.at || '' });
    } else if (!f.stars && f.sentAt && f.sentAt >= since) waiting++;
  }
  unhappy.sort((a, b) => b.at.localeCompare(a.at));
  return { count, avg: count ? Math.round((sum / count) * 10) / 10 : null, dist, waiting, unhappy };
}
