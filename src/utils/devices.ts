import type { Device, DeviceKind, DeviceStatus, Lead, LeadStatus } from '../types/isp';

/** الأجهزة والمهتمون: تسميات وحسابات صرفة (مختبرة) */
export const DEVICE_KIND_LABEL: Record<DeviceKind, string> = { router: 'راوتر', antenna: 'أنتين / نانو', switch: 'سويج', other: 'جهاز آخر' };
export const DEVICE_STATUS_LABEL: Record<DeviceStatus, string> = { stock: 'في المخزن', installed: 'عند مشترك', faulty: 'عاطل' };

/** MAC بصيغة AA:BB:CC:DD:EE:FF (يقبل - أو بدون فواصل) */
export function normalizeMac(s: string): string | null {
  const hex = (s || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
  if (hex.length !== 12) return null;
  return hex.match(/.{2}/g)!.join(':');
}

export function deviceSummary(devices: Device[]) {
  const c = { stock: 0, installed: 0, faulty: 0, loaned: 0, sold: 0, stockValue: 0 };
  for (const d of devices) {
    c[d.status]++;
    if (d.status === 'installed') d.ownership === 'sold' ? c.sold++ : c.loaned++;
    if (d.status === 'stock') c.stockValue += d.cost || 0;
  }
  return c;
}

export const devicesOf = (devices: Device[], subscriberId: string) => devices.filter(d => d.status === 'installed' && d.subscriberId === subscriberId);
/** أجهزة معارة يجب استرجاعها عند إلغاء الاشتراك */
export const loanedDevicesOf = (devices: Device[], subscriberId: string) => devicesOf(devices, subscriberId).filter(d => d.ownership !== 'sold');

/** تسليم جهاز لمشترك / إرجاعه للمخزن */
export function assignDevice(d: Device, sub: { id: string; name: string } | null, ownership: 'loan' | 'sold', today: string, now: string): Device {
  if (!sub) {
    const { subscriberId: _a, subscriberName: _b, ownership: _c, installedAt: _d, ...rest } = d;
    return { ...rest, status: 'stock', updatedAt: now };
  }
  return { ...d, status: 'installed', subscriberId: sub.id, subscriberName: sub.name, ownership, installedAt: today, updatedAt: now };
}

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = { new: 'جديد', contacted: 'تم التواصل', scheduled: 'موعد تركيب', installed: 'تم التركيب', lost: 'لم يكمل' };
export const LEAD_OPEN: LeadStatus[] = ['new', 'contacted', 'scheduled'];

/** ترتيب المهتمين: مواعيد اليوم والمتأخرة أولاً، ثم الجدد، ثم الباقي */
export function sortLeads(leads: Lead[], today: string): Lead[] {
  const rank = (l: Lead) => {
    if (l.status === 'scheduled') return l.appointment && l.appointment <= today ? 0 : 1;
    if (l.status === 'new') return 2;
    if (l.status === 'contacted') return 3;
    return l.status === 'installed' ? 5 : 6;
  };
  return [...leads].sort((a, b) => rank(a) - rank(b) || (a.appointment || '9').localeCompare(b.appointment || '9') || b.createdAt.localeCompare(a.createdAt));
}

/** الطلب حسب المنطقة: أين يستحق برج جديد؟ (المهتمون المفتوحون فقط) */
export function demandByArea(leads: Lead[]): Array<{ area: string; count: number }> {
  const m = new Map<string, number>();
  for (const l of leads) {
    if (!LEAD_OPEN.includes(l.status)) continue;
    const a = (l.area || l.towerName || 'غير محدد').trim() || 'غير محدد';
    m.set(a, (m.get(a) || 0) + 1);
  }
  return [...m].map(([area, count]) => ({ area, count })).sort((a, b) => b.count - a.count);
}
