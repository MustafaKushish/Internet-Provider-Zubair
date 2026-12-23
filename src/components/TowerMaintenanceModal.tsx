import React, { useState } from 'react';
import { CalendarCheck, CheckCircle2, Plus, Trash2, Wrench } from 'lucide-react';
import type { MaintenanceKind, MaintenanceTask, TowerPoint } from '../types/isp';
import { MAINT_KINDS, dueLabel, markDone, nextDue, taskLabel } from '../utils/maintenance';
import { diffDays, todayStr, uid } from '../utils/dates';
import { useEscapeKey } from './ui/useEscapeKey';
import { BackButton } from './ui/BackButton';
import { appConfirm } from './ui/Dialogs';

const KINDS = Object.keys(MAINT_KINDS) as MaintenanceKind[];

/** خطة صيانة برج: مهام دورية مع موعدها التالي و«تمّت اليوم» */
export const TowerMaintenanceModal: React.FC<{
  tower: TowerPoint;
  /** إضافة المهام وحذفها (المكتب)؛ تسجيل التنفيذ متاح للجميع */
  canEdit: boolean;
  userName: string;
  onSave: (tower: TowerPoint, label: string) => void;
  onClose: () => void;
}> = ({ tower, canEdit, userName, onSave, onClose }) => {
  useEscapeKey(onClose);
  const today = todayStr();
  const [kind, setKind] = useState<MaintenanceKind>('generator');
  const [label, setLabel] = useState('');
  const [every, setEvery] = useState(String(MAINT_KINDS.generator.everyDays));
  const [last, setLast] = useState(today);
  const tasks = [...(tower.maintenance || [])].sort((a, b) => nextDue(a, today).localeCompare(nextDue(b, today)));

  const add = () => {
    const everyDays = Math.round(Number(every));
    if (!(everyDays > 0)) return;
    const task: MaintenanceTask = { id: uid('mnt'), kind, everyDays, label: label.trim() || undefined, lastDone: last || undefined };
    onSave({ ...tower, maintenance: [...(tower.maintenance || []), task] }, `إضافة مهمة صيانة لـ ${tower.name}`);
    setLabel('');
  };
  const done = async (t: MaintenanceTask) => {
    // الفني لا يملك زر التراجع، فنسأله أولاً
    if (!canEdit && !(await appConfirm(`هل نُفّذت «${taskLabel(t)}» في ${tower.name} اليوم؟`, { confirmLabel: 'نعم، نُفّذت', danger: false }))) return;
    onSave(markDone(tower, t.id, today, userName), `تنفيذ صيانة ${tower.name}`);
  };
  const remove = async (t: MaintenanceTask) => {
    if (!(await appConfirm(`حذف مهمة «${taskLabel(t)}» من خطة ${tower.name}؟`))) return;
    onSave({ ...tower, maintenance: (tower.maintenance || []).filter(x => x.id !== t.id) }, `حذف مهمة صيانة من ${tower.name}`);
  };

  const field = 'w-full bg-slate-950 border border-slate-700 rounded-lg px-3 h-11 text-sm text-white';
  return (
    <div className="app-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80">
      <div className="bg-slate-900 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-slate-700 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wrench className="w-5 h-5 text-cyan-400" />
            <div>
              <h3 className="text-sm font-bold text-white">خطة صيانة {tower.name}</h3>
              <p className="text-[11px] text-slate-400">تذكير في الجرس قبل الموعد بـ 3 أيام</p>
            </div>
          </div>
          <BackButton onClick={onClose} />
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tasks.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-4">لا توجد مهام صيانة لهذا البرج بعد.</p>
          ) : (
            <ul className="space-y-2">
              {tasks.map(t => {
                const due = nextDue(t, today);
                const days = diffDays(today, due);
                const tone = days < 0 ? 'text-rose-300' : days <= 3 ? 'text-amber-300' : 'text-emerald-300';
                return (
                  <li key={t.id} className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-[10rem]">
                      <div className="text-sm font-bold text-white">{taskLabel(t)}</div>
                      <div className="text-[11px] text-slate-400">
                        كل {t.everyDays} يوماً • آخر مرة: <span dir="ltr">{t.lastDone || '—'}</span>{t.lastBy ? ` (${t.lastBy})` : ''}
                      </div>
                      <div className={`text-[11px] font-bold ${tone}`}>{dueLabel(days)} • <span dir="ltr">{due}</span></div>
                    </div>
                    <button type="button" disabled={t.lastDone === today} onClick={() => { void done(t); }}
                      className="h-10 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
                      <CheckCircle2 className="w-4 h-4" /> {t.lastDone === today ? 'نُفّذت اليوم' : 'سجّل التنفيذ اليوم'}
                    </button>
                    {canEdit && (
                      <button type="button" onClick={() => { void remove(t); }} aria-label="حذف المهمة"
                        className="h-10 w-10 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {canEdit ? (
            <div className="rounded-xl border border-slate-700 p-3 space-y-3">
              <div className="text-xs font-bold text-slate-200 flex items-center gap-1.5"><CalendarCheck className="w-4 h-4 text-cyan-400" /> إضافة مهمة دورية</div>
              <label className="block text-[11px] text-slate-400">النوع
                <select value={kind} onChange={e => { const k = e.target.value as MaintenanceKind; setKind(k); setEvery(String(MAINT_KINDS[k].everyDays)); }} className={`${field} mt-1`}>
                  {KINDS.map(k => <option key={k} value={k}>{MAINT_KINDS[k].label}</option>)}
                </select>
              </label>
              <label className="block text-[11px] text-slate-400">الوصف (اختياري)
                <input value={label} onChange={e => setLabel(e.target.value)} placeholder={MAINT_KINDS[kind].label} className={`${field} mt-1`} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] text-slate-400">تتكرر كل (يوم)
                  <input type="number" inputMode="numeric" min={1} value={every} onChange={e => setEvery(e.target.value)} className={`${field} mt-1`} />
                </label>
                <label className="block text-[11px] text-slate-400">آخر تنفيذ
                  <input type="date" value={last} max={today} onChange={e => setLast(e.target.value)} className={`${field} mt-1`} />
                </label>
              </div>
              <button type="button" onClick={add} disabled={!(Number(every) > 0)}
                className="w-full h-11 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer">
                <Plus className="w-4 h-4" /> أضف المهمة
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">سجّل التنفيذ بعد إنجاز العمل. إضافة المهام وحذفها للمكتب.</p>
          )}
        </div>
      </div>
    </div>
  );
};
