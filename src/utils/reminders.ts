import { PaymentRecord, Subscriber, SystemSettings } from '../types/isp';
import { installmentMessage, planProgress } from './installments';
import { renderMessage } from './messageTemplates';

export type ReminderType = 'expiry' | 'expired' | 'debt';

/**
 * نص رسالة التذكير: من عنده خطة تقسيط تُرسل له رسالة القسط، ومن أخلف وعداً يُذكَّر به،
 * ومن ديونه كبيرة يُعرض عليه التسديد على دفعات (suggested = المبلغ المقترح الآن).
 */
export function reminderMessage(
  sub: Subscriber, type: ReminderType, settings: SystemSettings, payments: PaymentRecord[],
  extra: { suggested?: number; brokenPromise?: string | null; hideMoney?: boolean } = {},
): string {
  const pr = type === 'debt' ? planProgress(sub, payments) : null;
  if (pr && pr.status !== 'done') return installmentMessage(sub, pr, settings);
  if (type !== 'debt') return renderMessage(type === 'expired' ? 'expired' : 'expiry', sub, settings, { hideMoney: extra.hideMoney });
  return renderMessage('debt', sub, settings, { brokenPromise: extra.brokenPromise, suggested: extra.suggested });
}
