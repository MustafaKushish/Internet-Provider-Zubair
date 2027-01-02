import type React from 'react';
import type { Device, Lead, StaffUser, Subscriber, SupportTicket } from '../types/isp';
import { nextTicketNumber } from '../utils/storage';
import { todayStr, uid } from '../utils/dates';
import { appConfirm, notify } from '../components/ui/Dialogs';
import { markSent, rate } from '../utils/feedback';

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;

interface Ctx {
  currentUser: StaffUser;
  beginUndo: (label: string) => void;
  setTickets: Setter<SupportTicket[]>;
  setDevices: Setter<Device[]>;
  setLeads: Setter<Lead[]>;
  /** «حوّل إلى مشترك»: يفتح نموذج مشترك جديد معبأ */
  openNewSubscriber: (lead: Lead, data: Partial<Subscriber>) => void;
}

/** معالجات البلاغات والأجهزة والمهتمين (منقولة من App بدون تغيير في السلوك) */
export function useRecordHandlers({ currentUser, beginUndo, setTickets, setDevices, setLeads, openNewSubscriber }: Ctx) {
  // Handlers: Tickets
  const handleSaveTicket = (ticketData: Partial<SupportTicket>) => {
    beginUndo(ticketData.id ? 'تعديل بلاغ' : 'إضافة بلاغ');
    if (ticketData.id) {
      setTickets(prev => prev.map(t => t.id === ticketData.id ? ({ ...t, ...ticketData } as SupportTicket) : t));
    } else {
      setTickets(prev => {
        const newTicket: SupportTicket = {
          id: uid('tkt'),
          ticketNumber: nextTicketNumber(prev),
          subscriberId: ticketData.subscriberId || '',
          subscriberName: ticketData.subscriberName || 'مشترك',
          phone: ticketData.phone || '',
          towerName: ticketData.towerName || '',
          issueType: ticketData.issueType || 'connection_problem',
          title: ticketData.title || 'بلاغ صيانة',
          description: ticketData.description || '',
          priority: ticketData.priority || 'medium',
          status: ticketData.status || 'open',
          technicianName: ticketData.technicianName || currentUser.name || 'فريق الصيانة',
          resolutionNotes: ticketData.resolutionNotes || '',
          reportedBy: ticketData.reportedBy || 'user',
          createdAt: todayStr(),
          resolvedAt: ticketData.resolvedAt,
        };
        return [newTicket, ...prev];
      });
    }
  };

  const handleQuickResolveTicket = (ticketId: string) => {
    beginUndo('تحديد البلاغ كمحلول');
    setTickets(prev => prev.map(t => {
      if (t.id === ticketId) {
        return {
          ...t,
          status: 'resolved',
          resolvedAt: todayStr(),
          resolutionNotes: t.resolutionNotes || 'تم حل المشكلة بنجاح والتأكد من استقرار الخدمة في الزبير.',
        };
      }
      return t;
    }));
  };

  const handleQuickCloseTicket = (ticketId: string) => {
    beginUndo('إغلاق بلاغ');
    setTickets(prev => prev.map(t => {
      if (t.id === ticketId) {
        return {
          ...t,
          status: 'closed',
          resolvedAt: t.resolvedAt || todayStr(),
          resolutionNotes: t.resolutionNotes || 'تم إغلاق التذكرة بعد التأكيد مع المشترك.',
        };
      }
      return t;
    }));
  };

  const handleTicketFeedback = (ticketId: string, action: { sent: true } | { stars: number }) => {
    beginUndo('stars' in action ? 'تسجيل تقييم بلاغ' : 'طلب تقييم بلاغ');
    setTickets(prev => prev.map(t => t.id !== ticketId ? t : {
      ...t, feedback: 'stars' in action ? rate(t.feedback, action.stars, todayStr(), currentUser.name) : markSent(t.feedback, todayStr()),
    }));
    if ('stars' in action) notify(action.stars <= 2 ? 'تم تسجيل التقييم. تقييم منخفض: تواصل مع المشترك.' : 'تم تسجيل تقييم المشترك.', action.stars <= 2 ? 'info' : 'success');
  };

  const handleDeleteTicket = async (ticketId: string) => {
    if (await appConfirm('هل أنت متأكد من حذف هذه التذكرة؟')) {
      beginUndo('حذف بلاغ');
      setTickets(prev => prev.filter(t => t.id !== ticketId));
    }
  };

  // الأجهزة والمهتمون
  const handleSaveDevices = (list: Device[], label: string) => {
    beginUndo(label);
    const byId = new Map(list.map(d => [d.id, d]));
    setDevices(prev => [...prev.filter(d => !byId.has(d.id)), ...list]);
    notify(`${label}.`, 'success');
  };
  const handleDeleteDevice = (id: string) => {
    if (currentUser.role === 'technician') return;
    beginUndo('حذف جهاز');
    setDevices(prev => prev.filter(d => d.id !== id));
  };
  const handleSaveLead = (lead: Lead, label: string) => {
    beginUndo(label);
    setLeads(prev => (prev.some(l => l.id === lead.id) ? prev.map(l => (l.id === lead.id ? lead : l)) : [lead, ...prev]));
  };
  const handleDeleteLead = (id: string) => {
    if (currentUser.role === 'technician') return;
    beginUndo('حذف مهتم');
    setLeads(prev => prev.filter(l => l.id !== id));
  };
  const handleConvertLead = (lead: Lead) => {
    openNewSubscriber(lead, { name: lead.name, phone: lead.phone, towerName: lead.towerName, address: lead.area, notes: lead.note, lat: lead.lat, lng: lead.lng });
  };


  return {
    handleSaveTicket, handleQuickResolveTicket, handleQuickCloseTicket, handleDeleteTicket, handleTicketFeedback,
    handleSaveDevices, handleDeleteDevice, handleSaveLead, handleDeleteLead, handleConvertLead,
  };
}
