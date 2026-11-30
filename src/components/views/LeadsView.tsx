import React, { useMemo, useState } from 'react';
import { CalendarClock, MapPin, MessageSquare, Pencil, Phone, Trash2, UserPlus, UserRoundPlus } from 'lucide-react';
import type { Lead, LeadStatus } from '../../types/isp';
import { LEAD_OPEN, LEAD_STATUS_LABEL, demandByArea, sortLeads } from '../../utils/devices';
import { generateWhatsAppLink } from '../../utils/storage';
import { todayStr, uid } from '../../utils/dates';
import { useEscapeKey } from '../ui/useEscapeKey';
import { BackButton } from '../ui/BackButton';
import { appConfirm, notify } from '../ui/Dialogs';

interface Props {
  leads: Lead[];
  towers: string[];
  ispName: string;
  userName: string;
  canDelete: boolean;
  onSave: (lead: Lead, label: string) => void;
  onDelete: (id: string) => void;
  /** «حوّل إلى مشترك»: يفتح نموذج مشترك جديد معبأ */
  onConvert: (lead: Lead) => void;
}

type Filter = 'open' | LeadStatus | 'all';

const STATUS_CLS: Record<LeadStatus, string> = {
  new: 'bg-cyan-500/15 text-cyan-100',
  contacted: 'bg-slate-700 text-slate-100',
  scheduled: 'bg-amber-500/15 text-amber-200',
  installed: 'bg-emerald-500/15 text-emerald-200',
  lost: 'bg-slate-800 text-slate-400',
};

/** المهتمون بالاشتراك: من سأل عن الإنترنت حتى التركيب، وأين يكثر الطلب */
export const LeadsView: React.FC<Props> = ({ leads, towers, ispName, userName, canDelete, onSave, onDelete, onConvert }) => {
  const [filter, setFilter] = useState<Filter>('open');
  const [edit, setEdit] = useState<Lead | 'new' | null>(null);
  const today = todayStr();
  const list = useMemo(() => sortLeads(leads.filter(l =>
    filter === 'all' ? true : filter === 'open' ? LEAD_OPEN.includes(l.status) : l.status === filter), today), [leads, filter, today]);
  const demand = useMemo(() => demandByArea(leads).slice(0, 6), [leads]);
  const count = (f: Filter) => leads.filter(l => f === 'all' || (f === 'open' ? LEAD_OPEN.includes(l.status) : l.status === f)).length;
  const chip = (on: boolean) => `h-10 px-3 rounded-xl text-sm font-semibold cursor-pointer whitespace-nowrap ${on ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`;
  const setStatus = (l: Lead, status: LeadStatus) => onSave({ ...l, status, updatedAt: new Date().toISOString() }, `${l.name}: ${LEAD_STATUS_LABEL[status]}`);

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center"><UserRoundPlus className="w-5 h-5" /></span>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold text-white">المهتمون بالاشتراك</h1>
            <p className="text-sm text-slate-400">كل من سأل عن الإنترنت: تواصل، موعد تركيب، ثم حوّله إلى مشترك بضغطة.</p>
          </div>
          <button type="button" onClick={() => setEdit('new')} className="h-11 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold flex items-center gap-2 cursor-pointer">
            <UserPlus className="w-5 h-5" /> أضف مهتماً
          </button>
        </div>
        {demand.length > 0 && (
          <div className="rounded-xl bg-slate-950/50 border border-slate-700 p-3">
            <p className="text-xs text-slate-400 mb-2 flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> أين يكثر الطلب (مهتمون لم يُركَّب لهم بعد)</p>
            <div className="flex flex-wrap gap-2">
              {demand.map(d => <span key={d.area} className="text-sm px-2.5 py-1 rounded-full bg-slate-800 text-slate-100">{d.area} <b className="text-cyan-200">{d.count}</b></span>)}
            </div>
          </div>
        )}
      </div>

      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3">
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {(['open', 'scheduled', 'installed', 'lost', 'all'] as Filter[]).map(f => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={chip(filter === f)} aria-pressed={filter === f}>
              {f === 'open' ? 'قيد المتابعة' : f === 'all' ? 'الكل' : LEAD_STATUS_LABEL[f as LeadStatus]} ({count(f)})
            </button>
          ))}
        </div>
        {list.length === 0 ? (
          <p className="text-center text-slate-400 py-8">{leads.length ? 'لا يوجد أحد بهذا الفلتر.' : 'لا يوجد مهتمون بعد. كل من يسأل عن الإنترنت أضفه هنا حتى لا يضيع.'}</p>
        ) : (
          <ul className="divide-y divide-slate-700/70">
            {list.map(l => {
              const due = l.status === 'scheduled' && l.appointment && l.appointment <= today;
              const msg = `مرحباً ${l.name}، معك ${ispName}. بخصوص طلبك للاشتراك بالإنترنت`;
              return (
                <li key={l.id} className="py-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-base font-semibold text-white flex-1 min-w-[10rem]">{l.name}</p>
                    <span className={`text-xs px-2 py-1 rounded-full ${STATUS_CLS[l.status]}`}>{LEAD_STATUS_LABEL[l.status]}</span>
                    {l.appointment && LEAD_OPEN.includes(l.status) && (
                      <span className={`text-xs px-2 py-1 rounded-full flex items-center gap-1 ${due ? 'bg-amber-500/20 text-amber-100' : 'bg-slate-800 text-slate-300'}`}>
                        <CalendarClock className="w-3.5 h-3.5" /> <span dir="ltr">{l.appointment}</span>{due ? ' • اليوم' : ''}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-400 flex flex-wrap gap-x-3">
                    {l.phone && <span dir="ltr">{l.phone}</span>}
                    {(l.area || l.towerName) && <span>{[l.area, l.towerName].filter(Boolean).join(' • ')}</span>}
                    {l.source && <span>المصدر: {l.source}</span>}
                    {l.note && <span className="text-slate-300">{l.note}</span>}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {l.phone && <a href={`tel:${l.phone}`} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-100 flex items-center gap-1.5"><Phone className="w-4 h-4 text-cyan-300" /> اتصل</a>}
                    {l.phone && <a href={generateWhatsAppLink(l.phone, msg)} target="_blank" rel="noreferrer" onClick={() => { if (l.status === 'new') setStatus(l, 'contacted'); }} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-100 flex items-center gap-1.5"><MessageSquare className="w-4 h-4 text-emerald-300" /> واتساب</a>}
                    {LEAD_OPEN.includes(l.status) && (
                      <button type="button" onClick={() => onConvert(l)} className="h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer"><UserPlus className="w-4 h-4" /> حوّل إلى مشترك</button>
                    )}
                    {LEAD_OPEN.includes(l.status) && (
                      <button type="button" onClick={() => setStatus(l, 'lost')} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-300 cursor-pointer">لم يكمل</button>
                    )}
                    {!LEAD_OPEN.includes(l.status) && (
                      <button type="button" onClick={() => setStatus(l, 'contacted')} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-300 cursor-pointer">أعد للمتابعة</button>
                    )}
                    <button type="button" onClick={() => setEdit(l)} aria-label="عدّل" className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"><Pencil className="w-4 h-4 text-slate-200" /></button>
                    {canDelete && <button type="button" onClick={async () => { if (await appConfirm(`حذف ${l.name} من قائمة المهتمين؟`)) onDelete(l.id); }} aria-label="احذف" className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"><Trash2 className="w-4 h-4 text-rose-300" /></button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {edit && <LeadDialog lead={edit === 'new' ? null : edit} towers={towers} userName={userName} onClose={() => setEdit(null)} onSave={(l, label) => { onSave(l, label); setEdit(null); }} />}
    </div>
  );
};

const input = 'w-full h-11 bg-slate-950 border border-slate-700 rounded-xl px-3 text-base text-white focus:outline-none focus:border-cyan-500';

const LeadDialog: React.FC<{ lead: Lead | null; towers: string[]; userName: string; onClose: () => void; onSave: (l: Lead, label: string) => void }> = ({ lead, towers, userName, onClose, onSave }) => {
  useEscapeKey(onClose);
  const [d, setD] = useState<Lead>(() => lead ?? { id: uid('lead'), name: '', phone: '', status: 'new', createdAt: todayStr(), createdBy: userName });
  const set = (p: Partial<Lead>) => setD(x => ({ ...x, ...p }));
  const save = () => {
    if (!d.name.trim()) { notify('اكتب اسم المهتم.', 'warning'); return; }
    const status: LeadStatus = d.appointment && (d.status === 'new' || d.status === 'contacted') ? 'scheduled' : d.status;
    onSave({ ...d, name: d.name.trim(), phone: d.phone.trim(), status, updatedAt: new Date().toISOString() }, lead ? `تعديل المهتم ${d.name}` : `إضافة مهتم ${d.name}`);
  };
  return (
    <div className="app-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="مهتم" onClick={e => e.stopPropagation()} className="bg-slate-900 w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl overflow-hidden max-h-[92vh] overflow-y-auto" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between"><h2 className="text-base font-bold text-white">{lead ? 'تعديل مهتم' : 'مهتم جديد'}</h2><BackButton onClick={onClose} /></div>
        <div className="p-4 space-y-3 text-sm text-slate-300">
          <label className="block space-y-1"><span>الاسم</span><input value={d.name} onChange={e => set({ name: e.target.value })} className={input} /></label>
          <label className="block space-y-1"><span>الهاتف</span><input value={d.phone} onChange={e => set({ phone: e.target.value })} inputMode="tel" dir="ltr" className={input} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1"><span>المنطقة / الحي</span><input value={d.area || ''} onChange={e => set({ area: e.target.value })} className={input} /></label>
            <label className="block space-y-1"><span>أقرب برج</span>
              <select value={d.towerName || ''} onChange={e => set({ towerName: e.target.value || undefined })} className={input}>
                <option value="">غير محدد</option>
                {towers.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1"><span>موعد التركيب</span><input type="date" value={d.appointment || ''} onChange={e => set({ appointment: e.target.value || undefined })} className={input} /></label>
            <label className="block space-y-1"><span>كيف عرف بنا</span><input value={d.source || ''} onChange={e => set({ source: e.target.value })} placeholder="جار، فيسبوك، لافتة…" className={input} /></label>
          </div>
          <label className="block space-y-1"><span>ملاحظة</span><input value={d.note || ''} onChange={e => set({ note: e.target.value })} className={input} /></label>
          {lead && (
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(LEAD_STATUS_LABEL) as LeadStatus[]).map(s => (
                <button key={s} type="button" onClick={() => set({ status: s })} className={`h-10 px-3 rounded-xl text-xs font-semibold cursor-pointer ${d.status === s ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50' : 'bg-slate-800 text-slate-300'}`}>{LEAD_STATUS_LABEL[s]}</button>
              ))}
            </div>
          )}
          <button type="button" onClick={save} className="w-full h-12 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-base font-bold cursor-pointer">احفظ</button>
        </div>
      </div>
    </div>
  );
};
