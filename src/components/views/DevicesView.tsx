import React, { useMemo, useState } from 'react';
import { Boxes, PackagePlus, Pencil, RotateCcw, Search, Trash2, UserPlus, Wrench } from 'lucide-react';
import type { Device, DeviceKind, Subscriber } from '../../types/isp';
import { DEVICE_KIND_LABEL, DEVICE_STATUS_LABEL, assignDevice, deviceSummary, normalizeMac } from '../../utils/devices';
import { formatCurrency } from '../../utils/storage';
import { todayStr, uid } from '../../utils/dates';
import { matchesSubscriber } from '../../utils/search';
import { useEscapeKey } from '../ui/useEscapeKey';
import { BackButton } from '../ui/BackButton';
import { appConfirm, notify } from '../ui/Dialogs';

interface Props {
  devices: Device[];
  subscribers: Subscriber[];
  currency: 'IQD' | 'USD';
  canDelete: boolean;
  showMoney: boolean;
  onSave: (devices: Device[], label: string) => void;
  onDelete: (id: string) => void;
}

type Filter = 'all' | 'stock' | 'installed' | 'faulty';

/** الأجهزة: المخزن، ما عند المشتركين (إعارة/بيع)، والعاطل */
export const DevicesView: React.FC<Props> = ({ devices, subscribers, currency, canDelete, showMoney, onSave, onDelete }) => {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Device | 'new' | null>(null);
  const [assign, setAssign] = useState<Device | null>(null);
  const sum = deviceSummary(devices);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return devices
      .filter(d => filter === 'all' || d.status === filter)
      .filter(d => !t || [d.model, d.serial, d.mac, d.subscriberName, d.note].some(x => (x || '').toLowerCase().includes(t)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [devices, filter, q]);

  const now = () => new Date().toISOString();
  const chip = (on: boolean) => `h-10 px-3 rounded-xl text-sm font-semibold cursor-pointer whitespace-nowrap ${on ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`;
  const statusCls = (d: Device) => d.status === 'stock' ? 'bg-emerald-500/15 text-emerald-200' : d.status === 'faulty' ? 'bg-rose-500/15 text-rose-200' : 'bg-cyan-500/15 text-cyan-100';

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center"><Boxes className="w-5 h-5" /></span>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold text-white">الأجهزة والمخزن</h1>
            <p className="text-sm text-slate-400">الراوترات والأنتينات: ما في المخزن، وما عند كل مشترك، وما يجب استرجاعه.</p>
          </div>
          <button type="button" onClick={() => setEdit('new')} className="h-11 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold flex items-center gap-2 cursor-pointer">
            <PackagePlus className="w-5 h-5" /> أضف أجهزة
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { k: 'في المخزن', v: sum.stock, cls: 'text-emerald-300' },
            { k: 'معارة عند مشتركين', v: sum.loaned, cls: 'text-cyan-300' },
            { k: 'مباعة', v: sum.sold, cls: 'text-slate-200' },
            { k: 'عاطلة', v: sum.faulty, cls: 'text-rose-300' },
          ].map(c => (
            <div key={c.k} className="rounded-xl bg-slate-950/50 border border-slate-700 p-3">
              <p className="text-xs text-slate-400">{c.k}</p>
              <p className={`text-2xl font-bold ${c.cls}`}>{c.v}</p>
            </div>
          ))}
        </div>
        {showMoney && sum.stockValue > 0 && <p className="text-sm text-slate-400">قيمة المخزن: <span className="text-slate-200 font-semibold" dir="ltr">{formatCurrency(sum.stockValue, currency)}</span></p>}
      </div>

      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {(['all', 'stock', 'installed', 'faulty'] as Filter[]).map(f => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={chip(filter === f)} aria-pressed={filter === f}>
              {f === 'all' ? `الكل (${devices.length})` : `${DEVICE_STATUS_LABEL[f]} (${sum[f]})`}
            </button>
          ))}
        </div>
        <label className="relative block">
          <Search className="w-4 h-4 text-slate-500 absolute right-3 top-3.5" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="ابحث بالموديل أو الرقم التسلسلي أو MAC أو اسم المشترك"
            autoCapitalize="none" autoCorrect="off" spellCheck={false}
            className="w-full h-11 bg-slate-950 border border-slate-700 rounded-xl pr-9 pl-3 text-base text-white focus:outline-none focus:border-cyan-500" />
        </label>

        {list.length === 0 ? (
          <p className="text-center text-slate-400 py-8">{devices.length ? 'لا توجد أجهزة بهذا الفلتر.' : 'لا توجد أجهزة بعد. أضف أول دفعة من الأجهزة للمخزن.'}</p>
        ) : (
          <ul className="divide-y divide-slate-700/70">
            {list.map(d => (
              <li key={d.id} className="py-3 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-base font-semibold text-white">{d.model} <span className="text-xs text-slate-400 font-normal">• {DEVICE_KIND_LABEL[d.kind]}</span></p>
                  <p className="text-xs text-slate-400 flex flex-wrap gap-x-3" dir="ltr">
                    {d.serial && <span>S/N {d.serial}</span>}
                    {d.mac && <span>{d.mac}</span>}
                  </p>
                  {d.status === 'installed' && d.subscriberName && (
                    <p className="text-sm text-slate-300 mt-0.5">عند: <b>{d.subscriberName}</b> • {d.ownership === 'sold' ? 'مباع' : 'إعارة'}{d.installedAt ? ` • منذ ${d.installedAt}` : ''}</p>
                  )}
                </div>
                <span className={`text-xs px-2 py-1 rounded-full ${statusCls(d)}`}>{DEVICE_STATUS_LABEL[d.status]}</span>
                <div className="flex gap-1.5">
                  {d.status !== 'installed' && (
                    <button type="button" onClick={() => setAssign(d)} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-100 flex items-center gap-1.5 cursor-pointer"><UserPlus className="w-4 h-4 text-cyan-300" /> سلّم لمشترك</button>
                  )}
                  {d.status === 'installed' && (
                    <button type="button" onClick={() => onSave([assignDevice(d, null, 'loan', todayStr(), now())], `إرجاع ${d.model} للمخزن`)} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-100 flex items-center gap-1.5 cursor-pointer"><RotateCcw className="w-4 h-4 text-emerald-300" /> أرجع للمخزن</button>
                  )}
                  {d.status !== 'faulty' && (
                    <button type="button" onClick={() => onSave([{ ...assignDevice(d, null, 'loan', todayStr(), now()), status: 'faulty' }], `تعليم ${d.model} عاطلاً`)} aria-label="علّمه عاطلاً" title="علّمه عاطلاً" className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"><Wrench className="w-4 h-4 text-amber-300" /></button>
                  )}
                  <button type="button" onClick={() => setEdit(d)} aria-label="عدّل" className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"><Pencil className="w-4 h-4 text-slate-200" /></button>
                  {canDelete && (
                    <button type="button" onClick={async () => { if (await appConfirm(`حذف الجهاز ${d.model}${d.serial ? ` (${d.serial})` : ''}؟`)) onDelete(d.id); }} aria-label="احذف" className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"><Trash2 className="w-4 h-4 text-rose-300" /></button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {edit && <DeviceDialog device={edit === 'new' ? null : edit} showMoney={showMoney} onClose={() => setEdit(null)} onSave={(l, label) => { onSave(l, label); setEdit(null); }} />}
      {assign && <AssignDialog device={assign} subscribers={subscribers} onClose={() => setAssign(null)} onSave={(d, label) => { onSave([d], label); setAssign(null); }} />}
    </div>
  );
};

const input = 'w-full h-11 bg-slate-950 border border-slate-700 rounded-xl px-3 text-base text-white focus:outline-none focus:border-cyan-500';

const DeviceDialog: React.FC<{ device: Device | null; showMoney: boolean; onClose: () => void; onSave: (l: Device[], label: string) => void }> = ({ device, showMoney, onClose, onSave }) => {
  useEscapeKey(onClose);
  const [kind, setKind] = useState<DeviceKind>(device?.kind || 'router');
  const [model, setModel] = useState(device?.model || '');
  const [serial, setSerial] = useState(device?.serial || '');
  const [mac, setMac] = useState(device?.mac || '');
  const [cost, setCost] = useState(device?.cost ? String(device.cost) : '');
  const [note, setNote] = useState(device?.note || '');
  const [count, setCount] = useState('1');
  const save = () => {
    if (!model.trim()) { notify('اكتب الموديل (مثلاً TP-Link C6).', 'warning'); return; }
    const m = mac.trim() ? normalizeMac(mac) : undefined;
    if (mac.trim() && !m) { notify('عنوان MAC غير صحيح (12 خانة).', 'warning'); return; }
    const base = { kind, model: model.trim(), note: note.trim() || undefined, cost: Number(cost) || undefined, updatedAt: new Date().toISOString() };
    if (device) { onSave([{ ...device, ...base, serial: serial.trim() || undefined, mac: m || undefined }], `تعديل جهاز ${base.model}`); return; }
    const n = serial.trim() || m ? 1 : Math.min(200, Math.max(1, Number(count) || 1));
    onSave(Array.from({ length: n }, () => ({ id: uid('dev'), status: 'stock' as const, ...base, serial: serial.trim() || undefined, mac: m || undefined })), `إضافة ${n} جهاز ${base.model}`);
  };
  return (
    <div className="app-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="جهاز" onClick={e => e.stopPropagation()} className="bg-slate-900 w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl overflow-hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between"><h2 className="text-base font-bold text-white">{device ? 'تعديل جهاز' : 'إضافة أجهزة للمخزن'}</h2><BackButton onClick={onClose} /></div>
        <div className="p-4 space-y-3 text-sm text-slate-300">
          <div className="grid grid-cols-4 gap-1.5">
            {(Object.keys(DEVICE_KIND_LABEL) as DeviceKind[]).map(k => (
              <button key={k} type="button" onClick={() => setKind(k)} className={`min-h-11 rounded-xl text-xs font-semibold cursor-pointer ${kind === k ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50' : 'bg-slate-800 text-slate-300'}`}>{DEVICE_KIND_LABEL[k]}</button>
            ))}
          </div>
          <label className="block space-y-1"><span>الموديل</span><input value={model} onChange={e => setModel(e.target.value)} placeholder="TP-Link Archer C6" dir="ltr" className={input} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1"><span>الرقم التسلسلي</span><input value={serial} onChange={e => setSerial(e.target.value)} dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${input} font-mono`} /></label>
            <label className="block space-y-1"><span>MAC</span><input value={mac} onChange={e => setMac(e.target.value)} dir="ltr" placeholder="AA:BB:CC:DD:EE:FF" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${input} font-mono`} /></label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {showMoney && <label className="block space-y-1"><span>كلفة الجهاز</span><input value={cost} onChange={e => setCost(e.target.value.replace(/\D/g, ''))} inputMode="numeric" dir="ltr" className={input} /></label>}
            {!device && !serial.trim() && !mac.trim() && <label className="block space-y-1"><span>العدد (بدون أرقام تسلسلية)</span><input value={count} onChange={e => setCount(e.target.value.replace(/\D/g, ''))} inputMode="numeric" dir="ltr" className={input} /></label>}
          </div>
          <label className="block space-y-1"><span>ملاحظة</span><input value={note} onChange={e => setNote(e.target.value)} className={input} /></label>
          <button type="button" onClick={save} className="w-full h-12 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-base font-bold cursor-pointer">احفظ</button>
        </div>
      </div>
    </div>
  );
};

const AssignDialog: React.FC<{ device: Device; subscribers: Subscriber[]; onClose: () => void; onSave: (d: Device, label: string) => void }> = ({ device, subscribers, onClose, onSave }) => {
  useEscapeKey(onClose);
  const [q, setQ] = useState('');
  const [own, setOwn] = useState<'loan' | 'sold'>('loan');
  const hits = q.trim() ? subscribers.filter(s => !s.archived && matchesSubscriber(s, q)).slice(0, 8) : [];
  return (
    <div className="app-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="تسليم جهاز" onClick={e => e.stopPropagation()} className="bg-slate-900 w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl overflow-hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between"><h2 className="text-base font-bold text-white">تسليم {device.model} لمشترك</h2><BackButton onClick={onClose} /></div>
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {(['loan', 'sold'] as const).map(o => (
              <button key={o} type="button" onClick={() => setOwn(o)} className={`min-h-11 rounded-xl text-sm font-semibold cursor-pointer ${own === o ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50' : 'bg-slate-800 text-slate-300'}`}>{o === 'loan' ? 'إعارة (يُسترجع)' : 'بيع للمشترك'}</button>
            ))}
          </div>
          <input value={q} onChange={e => setQ(e.target.value)} autoFocus placeholder="ابحث عن المشترك بالاسم أو الهاتف أو اليوزر" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={input} />
          <ul className="space-y-1 max-h-72 overflow-y-auto">
            {hits.map(s => (
              <li key={s.id}>
                <button type="button" onClick={() => onSave(assignDevice(device, { id: s.id, name: s.name }, own, todayStr(), new Date().toISOString()), `تسليم ${device.model} إلى ${s.name}`)}
                  className="w-full text-right p-3 rounded-xl hover:bg-slate-800 cursor-pointer">
                  <span className="block text-base text-white">{s.name}</span>
                  <span className="block text-xs text-slate-400">{s.towerName || 'بدون برج'} • {s.planName}</span>
                </button>
              </li>
            ))}
            {q.trim() && !hits.length && <li className="text-sm text-slate-400 p-2">لا نتائج.</li>}
          </ul>
        </div>
      </div>
    </div>
  );
};
