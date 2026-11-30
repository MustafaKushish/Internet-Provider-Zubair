import { describe, expect, it } from 'vitest';
import { buildPortalTicket, nextTicketNumberFrom } from '../portal';

describe('portal ticket', () => {
  it('builds an open ticket from the subscriber, note trimmed and capped', () => {
    const t = buildPortalTicket({ id: 's1', name: 'علي', phone: '077', towerName: 'برج 1' }, 'connection_problem', '  الضوء  أحمر  ', 'TKT-26-0007', 'tkt_x', '2026-12-01');
    expect(t).toMatchObject({ id: 'tkt_x', ticketNumber: 'TKT-26-0007', subscriberId: 's1', towerName: 'برج 1', issueType: 'connection_problem',
      title: 'لا يوجد اتصال بالإنترنت', description: 'من صفحة المشترك: الضوء أحمر', priority: 'high', status: 'open', reportedBy: 'user', createdAt: '2026-12-01' });
    expect(buildPortalTicket({ id: 's', name: 'x' }, 'slow_speed', 'y'.repeat(500), 'n', 'i', 'd').description.length).toBeLessThanOrEqual(320);
    expect(buildPortalTicket({ id: 's', name: 'x' }, 'other', '', 'n', 'i', 'd')).toMatchObject({ priority: 'medium', description: 'بلاغ من صفحة المشترك' });
  });
  it('next ticket number per year', () => {
    expect(nextTicketNumberFrom(['TKT-26-0009', 'TKT-25-0100', '', 'x'], '26')).toBe('TKT-26-0010');
    expect(nextTicketNumberFrom([], '27')).toBe('TKT-27-0001');
  });
});
