import React, { useEffect, useState } from 'react';
import { CloudDownload, CloudUpload, Loader2, ShieldCheck } from 'lucide-react';
import { API_BASE, PREVIEW_MODE, apiRequest, getToken } from '../sync/api';
import { notify } from './ui/Dialogs';

interface ServerBackup { id: number; at: number; kind: 'auto' | 'manual'; bytes: number; counts: Record<string, number> }

const fmtDate = (t: number) => new Date(t).toLocaleString('ar-IQ', { dateStyle: 'medium', timeStyle: 'short' });
const fmtSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} ك.ب` : `${(b / 1024 / 1024).toFixed(1)} م.ب`);

/** نسخ احتياطية تلقائية على الخادم (كل ليلة، آخر 14): تنزيل أو أخذ نسخة الآن */
export const ServerBackupsCard: React.FC = () => {
  const [list, setList] = useState<ServerBackup[] | null>(null);
  const [busy, setBusy] = useState<number | 'new' | null>(null);

  const load = () => apiRequest<{ backups: ServerBackup[] }>('/api/backups').then(r => setList(r.backups)).catch(() => setList([]));
  useEffect(() => { if (!PREVIEW_MODE) void load(); }, []);

  const createNow = async () => {
    setBusy('new');
    try {
      await apiRequest('/api/backups', { method: 'POST', body: {} });
      notify('تم حفظ نسخة احتياطية على الخادم.', 'success');
      await load();
    } catch (e) {
      notify((e as Error).message || 'تعذر حفظ النسخة.', 'error');
    } finally { setBusy(null); }
  };

  // التنزيل بملف JSON بنفس صيغة «تحميل نسخة احتياطية» (يُستعاد بزر الاستعادة)
  const download = async (b: ServerBackup) => {
    setBusy(b.id);
    try {
      const res = await fetch(`${API_BASE}/api/backups/${b.id}`, { headers: { authorization: `Bearer ${getToken() || ''}` } });
      if (!res.ok) throw new Error('تعذر تنزيل النسخة.');
      const blob = new Blob([await res.text()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `نسخة_الخادم_${new Date(b.at).toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally { setBusy(null); }
  };

  return (
    <div className="rounded-xl border border-slate-700 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheck className="w-5 h-5 text-emerald-300" />
        <h4 className="text-sm font-bold text-white flex-1">نسخ تلقائية على الخادم</h4>
        <button type="button" onClick={() => { void createNow(); }} disabled={PREVIEW_MODE || busy !== null}
          className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm text-slate-100 flex items-center gap-2 cursor-pointer">
          {busy === 'new' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4 text-cyan-300" />} خذ نسخة الآن
        </button>
      </div>
      <p className="text-xs text-slate-400 leading-relaxed">
        كل ليلة يحفظ الخادم نسخة كاملة من المشتركين والوصولات والبلاغات والأبراج والمصاريف والإعدادات، وتبقى آخر 14 نسخة.
        الملف المنزَّل يُستعاد بزر «استعادة نسخة احتياطية». كلمات مرور الموظفين لا تدخل هذه النسخ.
      </p>
      {PREVIEW_MODE ? (
        <p className="text-xs text-amber-200">تعمل فقط في النسخة المنشورة على الخادم.</p>
      ) : list === null ? (
        <p className="text-xs text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> جارٍ التحميل…</p>
      ) : list.length === 0 ? (
        <p className="text-xs text-slate-400">لا توجد نسخ بعد. أول نسخة تلقائية الليلة، أو اضغط «خذ نسخة الآن».</p>
      ) : (
        <ul className="divide-y divide-slate-700/70">
          {list.map(b => (
            <li key={b.id} className="py-2 flex items-center gap-3 text-sm">
              <span className="flex-1 min-w-0">
                <span className="block text-slate-100">{fmtDate(b.at)}</span>
                <span className="block text-xs text-slate-400">
                  {b.kind === 'auto' ? 'تلقائية' : 'يدوية'} • {b.counts.subscribers ?? 0} مشترك • {b.counts.payments ?? 0} وصل • {fmtSize(b.bytes)}
                </span>
              </span>
              <button type="button" onClick={() => { void download(b); }} disabled={busy !== null} aria-label="نزّل النسخة"
                className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 flex items-center gap-1.5 cursor-pointer">
                {busy === b.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudDownload className="w-4 h-4 text-cyan-300" />} نزّل
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
