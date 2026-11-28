import { describe, expect, it } from 'vitest';
import { digitsOnly, formatCardNumber, isValidCardNumber, luhnValid, qiAmountDue, qiPayLine, qiPayMessage, qiPayReady } from '../qiPay';
import { getWhatsAppTemplates } from '../storage';
import type { Subscriber, SystemSettings } from '../../types/isp';

// رقم تجريبي صالح (Luhn)، ليس بطاقة حقيقية
const CARD = '4111111111111111';
const base = { ispName: 'شبكة', agentName: '', contactPhone: '077', address: '', currency: 'IQD', warningDaysBeforeExpiry: 3, whatsappFooter: 'شكراً' } as SystemSettings;
const on = { ...base, qiPay: { enabled: true, receiveNumber: '8000000001', holder: ' ALI H. ' } } as SystemSettings;
const sub = { id: 's', name: 'علي', phone: '077', username: 'Ali', planName: 'Eco', salePrice: 35000, paidAmount: 35000, cycleMonths: 1, carriedDebt: 0, expiryDate: '2026-12-01' } as Subscriber;

describe('Qi card payments', () => {
  it('card number: digits (also Arabic-Indic), groups of 4, Luhn', () => {
    expect(digitsOnly('٤١١١ 1111-1111 1111')).toBe(CARD);
    expect(formatCardNumber(CARD)).toBe('4111 1111 1111 1111');
    expect(luhnValid(CARD)).toBe(true);
    expect(isValidCardNumber('4111111111111112')).toBe(false);
    expect(isValidCardNumber('411111111111111')).toBe(false);
  });
  it('receive number: digits only, 6-20; the old 16-digit card field no longer makes it ready', async () => {
    const { isValidReceiveNumber } = await import('../qiPay');
    expect(isValidReceiveNumber('8008889217')).toBe(true);
    expect(isValidReceiveNumber('12345')).toBe(false);
    expect(qiPayReady({ qiPay: { enabled: true, receiveNumber: '', cardNumber: CARD, holder: 'X' } })).toBe(false);
  });
  it('ready only when enabled with a valid number and a name', () => {
    expect(qiPayReady(base)).toBe(false);
    expect(qiPayReady(on)).toBe(true);
    expect(qiPayReady({ qiPay: { ...on.qiPay!, enabled: false } })).toBe(false);
    expect(qiPayReady({ qiPay: { ...on.qiPay!, holder: ' ' } })).toBe(false);
  });
  it('amount: debt first, else renewal price', () => {
    expect(qiAmountDue(sub)).toBe(35000);
    expect(qiAmountDue({ ...sub, paidAmount: 10000 })).toBe(25000);
  });
  it('WhatsApp reminders carry the card line only when enabled', () => {
    expect(qiPayLine(on, sub)).toBe('💳 للدفع عبر سوبر كي (كي كارد): حوّل إلى رقم الاستلام 8000000001 باسم ALI H.، واكتب في الملاحظة: Ali، ثم أرسل لنا صورة التحويل.');
    expect(getWhatsAppTemplates(sub, on).expiryReminder).toContain('رقم الاستلام 8000000001');
    expect(qiPayMessage(on, sub)).toContain('رقم الاستلام (سوبر كي): 8000000001');
    expect(qiPayMessage(on, sub)).not.toMatch(/\d{4} \d{4} \d{4}/);
    expect(getWhatsAppTemplates(sub, base).expiryReminder).not.toContain('كي كارد');
    expect(qiPayMessage(on, sub)).toContain('المبلغ المطلوب: 35,000 د.ع');
    expect(qiPayMessage(base, sub)).toBe('');
  });
});

describe('self-made QR detection', () => {
  it('a QR holding only the card number is rejected; the real 26-digit Super Qi code is accepted', async () => {
    const { isSelfMadeCardQr, qiQrSrc } = await import('../qiPay');
    expect(isSelfMadeCardQr('4111111111111111')).toBe(true);
    expect(isSelfMadeCardQr('4111 1111 1111 1111')).toBe(true);
    expect(isSelfMadeCardQr('1234', '1234')).toBe(true);
    expect(isSelfMadeCardQr('28101501202505239322884993')).toBe(false);
    expect(isSelfMadeCardQr('https://qi.iq/r/abc123')).toBe(false);
    expect(isSelfMadeCardQr('')).toBe(false);
    const svg = (t: string) => `svg:${t}`;
    expect(qiQrSrc({ enabled: true, receiveNumber: '', holder: '', qrText: ' 281 ', qr: 'data:png' }, svg)).toBe('svg:281');
    expect(qiQrSrc({ enabled: true, receiveNumber: '', holder: '', qr: 'data:png' }, svg)).toBe('data:png');
  });
  it('builds a crisp SVG QR from text', async () => {
    const { qrSvg } = await import('../qrCode');
    const s = qrSvg('28101501202505239322884993');
    expect(s.startsWith('<svg')).toBe(true);
    expect(s).toContain('shape-rendering="crispEdges"');
    expect((s.match(/h1v1h-1z/g) || []).length).toBeGreaterThan(100);
  });
});
