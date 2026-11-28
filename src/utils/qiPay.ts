import type { QiPaySettings, Subscriber, SystemSettings } from '../types/isp';
import { getRemainingDebt } from './storage';
import { renderMessage } from './messageTemplates';

/**
 * الدفع بالتحويل عبر سوبر كي / كي كارد: المرسل يحتاج رقم الاستلام (أو QR من تطبيق Super Qi) والاسم فقط.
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

/** رقم الاستلام في سوبر كي: أرقام فقط (عادة 10) */
export const isValidReceiveNumber = (num: string) => /^\d{6,20}$/.test(digitsOnly(num));

export function qiPayReady(s: Pick<SystemSettings, 'qiPay'>): s is { qiPay: QiPaySettings } {
  const q = s.qiPay;
  return !!q && q.enabled && isValidReceiveNumber(q.receiveNumber || '') && !!q.holder.trim();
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
  return `💳 للدفع عبر سوبر كي (كي كارد): حوّل إلى رقم الاستلام ${digitsOnly(s.qiPay.receiveNumber)} باسم ${s.qiPay.holder.trim()}${ref}، ثم أرسل لنا صورة التحويل.`;
}

/** رسالة كاملة بتفاصيل التحويل (زر الواتساب في نافذة الدفع؛ النص من الإعدادات) */
export function qiPayMessage(s: SystemSettings, sub: Subscriber): string {
  return qiPayReady(s) ? renderMessage('qiPay', sub, s) : '';
}

/**
 * QR صنعه المستخدم بنفسه من رقم البطاقة: تطبيق Super Qi يرفضه («الرمز غير متاح»).
 * رمز الاستلام الحقيقي من التطبيق قد يكون أرقاماً أيضاً (مثلاً 26 رقماً)، لذلك نرفض فقط ما يشبه رقم بطاقة.
 */
export function isSelfMadeCardQr(text: string, cardNumber?: string): boolean {
  const t = (text || '').trim();
  if (!/^[\d\s-]+$/.test(t)) return false;
  const d = t.replace(/[\s-]/g, '');
  if (cardNumber && d === digitsOnly(cardNumber)) return true;
  return d.length >= 13 && d.length <= 19 && luhnValid(d);
}

/** مصدر صورة QR للعرض والطباعة: الرمز المعاد رسمه من النص أولاً، وإلا الصورة المرفوعة */
export function qiQrSrc(q: QiPaySettings | undefined, toSvg: (t: string) => string): string | undefined {
  if (!q) return undefined;
  if (q.qrText?.trim()) return toSvg(q.qrText.trim());
  return q.qr;
}
