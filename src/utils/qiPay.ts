import type { QiPaySettings, Subscriber, SystemSettings } from '../types/isp';
import { getRemainingDebt } from './storage';
import { renderMessage } from './messageTemplates';

/**
 * الدفع بالتحويل إلى بطاقة كي كارد: المرسل يحتاج رقم البطاقة (أو QR من تطبيق Super Qi) والاسم فقط.
 * دوال صرفة (مختبرة). لا تُخزَّن أبداً بيانات سرية (CVV / تاريخ الانتهاء).
 */
export const digitsOnly = (s: string) => (s || '').replace(/[^\d٠-٩]/g, '').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/** 4177 6302 0269 9388 */
export const formatCardNumber = (s: string) => digitsOnly(s).replace(/(\d{4})(?=\d)/g, '$1 ');

/** خوارزمية Luhn: تكشف خطأ رقم واحد أو تبديل رقمين متجاورين */
export function luhnValid(num: string): boolean {
  const d = digitsOnly(num);
  if (!d) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

export const isValidCardNumber = (num: string) => digitsOnly(num).length === 16 && luhnValid(num);

export function qiPayReady(s: Pick<SystemSettings, 'qiPay'>): s is { qiPay: QiPaySettings } {
  const q = s.qiPay;
  return !!q && q.enabled && isValidCardNumber(q.cardNumber) && !!q.holder.trim();
}

/** المبلغ الذي يُطلب تحويله: الدين إن وُجد، وإلا سعر التجديد */
export function qiAmountDue(sub: Subscriber): number {
  const debt = getRemainingDebt(sub);
  return debt > 0 ? debt : sub.salePrice;
}

/** سطر يُضاف لرسائل الواتساب */
export function qiPayLine(s: SystemSettings, sub?: Subscriber): string {
  if (!qiPayReady(s)) return '';
  const ref = sub ? `، واكتب في الملاحظة: ${sub.username}` : '';
  return `💳 للدفع عبر كي كارد: حوّل إلى البطاقة ${formatCardNumber(s.qiPay.cardNumber)} باسم ${s.qiPay.holder.trim()}${ref}، ثم أرسل لنا صورة التحويل.`;
}

/** رسالة كاملة بتفاصيل التحويل (زر الواتساب في نافذة الدفع؛ النص من الإعدادات) */
export function qiPayMessage(s: SystemSettings, sub: Subscriber): string {
  return qiPayReady(s) ? renderMessage('qiPay', sub, s) : '';
}

/**
 * QR يحتوي رقماً فقط (مثل رقم البطاقة) صنعه المستخدم بنفسه: تطبيق Super Qi يرفضه («الرمز غير متاح»).
 * المقبول فقط رمز الاستلام الذي يعرضه التطبيق نفسه.
 */
export const isPlainNumberQr = (text: string) => /^[\d\s-]{8,24}$/.test((text || '').trim());
