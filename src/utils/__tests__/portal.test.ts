import { describe, expect, it } from 'vitest';
import { parsePortalPath, portalLink, setPortalSigs } from '../portal';
import { renderMessage } from '../messageTemplates';
import type { Subscriber, SystemSettings } from '../../types/isp';

describe('customer portal links', () => {
  it('parses only well-formed paths', () => {
    expect(parsePortalPath('/k/sub_1/0123456789abcdef0123')).toEqual({ id: 'sub_1', sig: '0123456789abcdef0123' });
    expect(parsePortalPath('/k/a%20b/0123456789abcdef0123/')).toEqual({ id: 'a b', sig: '0123456789abcdef0123' });
    expect(parsePortalPath('/k/sub_1/xyz')).toBeNull();
    expect(parsePortalPath('/subscribers')).toBeNull();
  });
  it('builds the link from the cached signature; without one the WhatsApp line disappears', () => {
    const sub = { id: 's1', name: 'علي', username: 'Ali', planName: 'Eco', salePrice: 35000, paidAmount: 35000, cycleMonths: 1, carriedDebt: 0, expiryDate: '2026-12-03' } as Subscriber;
    const st = { ispName: 'شبكة', currency: 'IQD', whatsappFooter: '' } as SystemSettings;
    setPortalSigs({});
    expect(renderMessage('expiry', sub, st)).not.toContain('تفاصيل حسابك');
    setPortalSigs({ s1: 'abcabcabcabcabcabcab' });
    expect(portalLink('s1', 'https://x.dev')).toBe('https://x.dev/k/s1/abcabcabcabcabcabcab');
  });
});
