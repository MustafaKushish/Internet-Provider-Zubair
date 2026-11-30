import { describe, expect, it } from 'vitest';
import { useRecordHandlers } from '../useRecordHandlers';
import type { Device, Lead, StaffUser, SupportTicket } from '../../types/isp';

/** einfacher Zustandsspeicher wie React-Setter (Wert oder Funktion) */
function store<T>(init: T) {
  let v = init;
  const set = (u: T | ((p: T) => T)) => { v = typeof u === 'function' ? (u as (p: T) => T)(v) : u; };
  return { get: () => v, set: set as any };
}

describe('useRecordHandlers (moved out of App, same behaviour)', () => {
  const user = { id: 'u', name: 'مصطفى', username: 'm', role: 'admin', isActive: true, createdAt: '' } as StaffUser;
  it('tickets: create with sequential number, resolve, close; every change starts an undo step', () => {
    const tickets = store<SupportTicket[]>([]), devices = store<Device[]>([]), leads = store<Lead[]>([]);
    const undo: string[] = [];
    const h = useRecordHandlers({ currentUser: user, beginUndo: l => undo.push(l), setTickets: tickets.set, setDevices: devices.set, setLeads: leads.set, openNewSubscriber: () => {} });
    h.handleSaveTicket({ subscriberId: 's1', subscriberName: 'علي', title: 'انقطاع' });
    h.handleSaveTicket({ subscriberId: 's2', subscriberName: 'حسن' });
    const [second, first] = tickets.get();
    expect(first.ticketNumber).toMatch(/^TKT-\d{2}-0001$/);
    expect(second.ticketNumber).toMatch(/^TKT-\d{2}-0002$/);
    expect(first).toMatchObject({ status: 'open', technicianName: 'مصطفى', title: 'انقطاع' });
    h.handleQuickResolveTicket(first.id);
    h.handleQuickCloseTicket(second.id);
    expect(tickets.get().map(t => t.status)).toEqual(['closed', 'resolved']);
    expect(undo).toEqual(['إضافة بلاغ', 'إضافة بلاغ', 'تحديد البلاغ كمحلول', 'إغلاق بلاغ']);
  });
  it('devices and leads: save/upsert, technician cannot delete, convert opens a prefilled subscriber', () => {
    const tickets = store<SupportTicket[]>([]), devices = store<Device[]>([]), leads = store<Lead[]>([]);
    let opened: unknown = null;
    const tech = { ...user, role: 'technician' } as StaffUser;
    const h = useRecordHandlers({ currentUser: tech, beginUndo: () => {}, setTickets: tickets.set, setDevices: devices.set, setLeads: leads.set, openNewSubscriber: (l, d) => { opened = { l: l.id, d }; } });
    h.handleSaveDevices([{ id: 'd1', kind: 'router', model: 'TP', status: 'stock', updatedAt: '' }], 'x');
    h.handleSaveDevices([{ id: 'd1', kind: 'router', model: 'TP-2', status: 'stock', updatedAt: '' }], 'y');
    expect(devices.get().map(d => d.model)).toEqual(['TP-2']);
    h.handleDeleteDevice('d1');
    expect(devices.get()).toHaveLength(1);
    const lead: Lead = { id: 'l1', name: 'حيدر', phone: '078', area: 'حي الشهداء', status: 'new', createdAt: '' };
    h.handleSaveLead(lead, 'a');
    h.handleSaveLead({ ...lead, status: 'contacted' }, 'b');
    expect(leads.get()).toEqual([{ ...lead, status: 'contacted' }]);
    h.handleConvertLead(lead);
    expect(opened).toEqual({ l: 'l1', d: { name: 'حيدر', phone: '078', towerName: undefined, address: 'حي الشهداء', notes: undefined } });
  });
});
