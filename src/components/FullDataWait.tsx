import React from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import type { SyncStatus } from '../sync/syncEngine';

/** كان الفني يستعمل هذا الجهاز (بيانات بلا مبالغ): المكتب ينتظر حتى تصل النسخة الكاملة */
export const FullDataWait: React.FC<{ status: SyncStatus; onRetry: () => void; onLogout: () => void }> = ({ status, onRetry, onLogout }) => {
  const failed = status.phase === 'offline' || status.phase === 'error';
  return (
    <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 bg-slate-950 text-slate-200">
      <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-2xl p-6 space-y-4 text-center">
        <RefreshCw className={`w-10 h-10 mx-auto text-cyan-300 ${failed ? '' : 'animate-spin'}`} />
        <h1 className="text-xl font-bold">{failed ? 'تعذر تحميل بيانات المكتب' : 'جارٍ تحميل بيانات المكتب…'}</h1>
        <p className="text-sm text-slate-300">كان الفني يستعمل هذا الجهاز، وبياناته بلا أسعار وديون. تُحمَّل النسخة الكاملة مرة واحدة.</p>
        {failed && <p role="alert" className="text-sm text-amber-200">{status.phase === 'offline' ? 'لا يوجد اتصال بالإنترنت.' : status.message}</p>}
        {failed && <button type="button" onClick={onRetry} className="w-full py-3 rounded-xl bg-cyan-600 text-white font-bold cursor-pointer">أعد المحاولة</button>}
        <button type="button" onClick={onLogout} className="w-full py-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 font-bold cursor-pointer flex items-center justify-center gap-2">
          <LogOut className="w-4 h-4 text-rose-300" />تسجيل الخروج
        </button>
      </div>
    </div>
  );
};
