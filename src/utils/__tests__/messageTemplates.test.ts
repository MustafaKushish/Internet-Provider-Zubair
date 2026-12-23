import { describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATES, TEMPLATE_KEYS, TEMPLATE_META, daysPhraseAr, renderMessage, renderTemplate, unknownVars } from '../messageTemplates';
import { reminderMessage } from '../reminders';
import { getWhatsAppTemplates } from '../storage';
import { toLocalDateStr } from '../dates';
import type { Subscriber, SystemSettings } from '../../types/isp';

const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return toLocalDateStr(d); };
const settings = { ispName: 'شبكة أولاد كشيش', agentName: '', contactPhone: '0771', address: '', currency: 'IQD', warningDaysBeforeExpiry: 3, whatsappFooter: 'للدعم: 0771' } as SystemSettings;
const sub = { id: 's', name: 'علي', phone: '077', username: 'Ali', password: 'p1', planName: 'Eco', salePrice: 35000, paidAmount: 35000, cycleMonths: 1, carriedDebt: 0, expiryDate: day(3), towerName: 'برج 1' } as Subscriber;

describe('message templates', () => {
  it('fills variables, drops lines whose variable is empty, keeps unknown ones visible', () => {
    expect(renderTemplate('مرحباً {الاسم}\nالدين: {الدين}\n\n\n{مجهول}', { 'الاسم': 'علي', 'الدين': '' })).toBe('مرحباً علي\n\n{مجهول}');
  });
  it('expiry: days phrase, no debt line when nothing is owed, no Qi line when disabled', () => {
    const m = renderMessage('expiry', sub, settings);
    expect(m).toContain('ينتهي خلال 3 أيام');
    expect(m).not.toContain('متبقٍ من الدورة');
    expect(m).not.toContain('كي كارد');
    expect(m.endsWith('للدعم: 0771')).toBe(true);
    expect(renderMessage('expiry', { ...sub, paidAmount: 10000 }, settings)).toContain('متبقٍ من الدورة الحالية: 25,000 د.ع');
  });
  it('technician messages contain no amount', () => {
    const owing = { ...sub, paidAmount: 0 };
    for (const t of ['expiry', 'expired'] as const) {
      expect(reminderMessage(owing, t, settings, [])).toContain('د.ع');
      const m = reminderMessage(owing, t, settings, [], { hideMoney: true });
      expect(m).toContain('علي');
      expect(m).not.toMatch(/د\.ع|35,000/);
    }
    // on a technician device the prices are missing completely
    const { salePrice: _s, paidAmount: _p, carriedDebt: _c, ...noPrices } = owing;
    expect(reminderMessage(noPrices as Subscriber, 'expiry', settings, [], { hideMoney: true })).toContain('علي');
    for (const m of Object.values(getWhatsAppTemplates(owing, settings, { hideMoney: true }))) expect(m).not.toMatch(/د\.ع|35,000/);
  });
  it('debt: promise and suggested-payment lines only when given', () => {
    const owing = { ...sub, paidAmount: 0 };
    expect(reminderMessage(owing, 'debt', settings, [])).not.toContain('وعدك');
    const m = reminderMessage(owing, 'debt', settings, [], { brokenPromise: '2026-11-20', suggested: 10000 });
    expect(m).toContain('بوعدك بالتسديد بتاريخ 2026-11-20');
    expect(m).toContain('ونكتفي الآن بـ 10,000 د.ع');
  });
  it('custom text from settings wins; empty custom text falls back to default', () => {
    const s = { ...settings, messageTemplates: { expiry: 'هلا {الاسم}، اشتراكك ينتهي {الأيام}' } };
    expect(getWhatsAppTemplates(sub, s).expiryReminder).toBe('هلا علي، اشتراكك ينتهي خلال 3 أيام');
    expect(getWhatsAppTemplates(sub, { ...settings, messageTemplates: { expiry: '  ' } }).expiryReminder).toContain('نذكّرك');
  });
  it('receipt uses the amount of this payment', () => {
    expect(getWhatsAppTemplates(sub, settings, { paid: 70000 }).paymentReceipt).toContain('استلمنا منك 70,000 د.ع');
  });
  it('defaults only use known variables; Arabic day phrases', () => {
    for (const k of TEMPLATE_KEYS) expect(unknownVars(DEFAULT_TEMPLATES[k])).toEqual([]);
    expect(Object.keys(TEMPLATE_META).sort()).toEqual([...TEMPLATE_KEYS].sort());
    expect([0, 1, 2, 5, 12].map(daysPhraseAr)).toEqual(['اليوم', 'غداً', 'خلال يومين', 'خلال 5 أيام', 'خلال 12 يوماً']);
    expect(unknownVars('{الاسم} {خطأ}')).toEqual(['خطأ']);
  });
});
