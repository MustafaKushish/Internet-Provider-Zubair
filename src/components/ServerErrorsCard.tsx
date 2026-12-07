import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type { ServerErrorEntry } from '../../shared/serverErrors';
import { PREVIEW_MODE, apiRequest } from '../sync/api';
import { notify } from './ui/Dialogs';

const fmt = (t: number) => new Date(t).toLocaleString('ar-IQ', { dateStyle: 'medium', timeStyle: 'short' });

/** سجل أخطاء الخادم (للمدير): يساعد على معرفة سبب «خطأ داخلي في الخادم» */
export const ServerErrorsCard: React.FC = () => {
  const [list, setList] = useState<ServerErrorEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => {
    setBusy(true);
    apiRequest<{ errors: ServerErrorEntry[] }>('/api/errors').then(r => setList(r.errors || [])).catch(() => setList([])).finally(() => setBusy(false));
  };
  useEffect(() => { if (!PREVIEW_MODE) load(); }, []);
  const clear = async () => {
    try { await apiRequest('/api/errors', { method: 'DELETE' }); setList([]); notify('تم مسح سجل الأخطاء.', 'success'); }
    catch (e) { notify((e as Error).message, 'error'); }
  };
  const real = (list || []).filter(e => !e.transient);

  return (
    <div className="rounded-xl border border-slate-700 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle className="w-5 h-5 text-amber-300" />
        <h4 className="text-sm font-bold text-white flex-1">سجل أخطاء الخادم</h4>
        <button type="button" onClick={load} disabled={busy || PREVIEW_MODE} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm text-slate-100 flex items-center gap-2 cursor-pointer">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} حدّث
        </button>
        {!!list?.length && (
          <button type="button" onClick={() => { void clear(); }} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-300 flex items-center gap-2 cursor-pointer">
            <Trash2 className="w-4 h-4" /> امسح السجل
          </button>
        )}
      </div>
      <p className="text-xs text-slate-400 leading-relaxed">
        عند ظهور «خطأ داخلي في الخادم» يُحفظ هنا وقته ورمزه وسببه التقني. أرسل صورة من هذا السجل للمطوّر ليعرف السبب. الأخطاء المؤقتة (الخادم مشغول) تُعاد تلقائياً.
      </p>
      {list === null ? null : list.length === 0 ? (
        <p className="text-sm text-emerald-300 flex items-center gap-2"><CheckCircle2 className="w-4 h-4" /> لا أخطاء مسجلة.</p>
      ) : (
        <ul className="space-y-1.5 max-h-72 overflow-y-auto">
          {list.map(e => (
            <li key={`${e.at}-${e.ref}`} className="rounded-lg bg-slate-950/60 border border-slate-800 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-400">
                <span>{fmt(e.at)}</span>
                <span className="font-mono" dir="ltr">{e.method} {e.path}</span>
                <span className="font-mono text-slate-300" dir="ltr">#{e.ref}</span>
                {e.transient && <span className="px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-300">مؤقت</span>}
              </div>
              <div className="mt-1 font-mono text-slate-200 break-all" dir="ltr">{e.message}</div>
            </li>
          ))}
        </ul>
      )}
      {real.length > 0 && <p className="text-[11px] text-amber-200">{real.length} خطأ غير مؤقت في السجل.</p>}
    </div>
  );
};
