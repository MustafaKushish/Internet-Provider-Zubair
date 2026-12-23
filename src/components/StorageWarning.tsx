import React, { useSyncExternalStore } from 'react';
import { HardDrive } from 'lucide-react';
import { flushLocal, getStorageHealth, onStorageHealth, startMemoryOnly } from '../utils/localDb';

/** تنبيه ثابت ما دام الحفظ على الجهاز يفشل (يختفي وحده عند نجاحه) */
export const StorageWarning: React.FC = () => {
  const health = useSyncExternalStore(onStorageHealth, getStorageHealth);
  if (health === 'ok') return null;
  return (
    <div role="alert" className="mb-4 bg-rose-950/60 border border-rose-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm no-print">
      <span className="flex items-start gap-2 text-rose-200 min-w-0">
        <HardDrive className="w-5 h-5 flex-shrink-0 mt-0.5" />
        <span>تعذر حفظ البيانات على هذا الجهاز. لا تغلق التطبيق حتى تظهر علامة «محفوظ على الخادم»، وأفرغ مساحة على الجهاز.</span>
      </span>
      <button type="button" onClick={() => { void flushLocal(); }} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer">
        حاول الحفظ الآن
      </button>
    </div>
  );
};

/** بيانات الجهاز موجودة لكن تعذر فتحها: لا نعرض تطبيقاً فارغاً */
export const StorageBlocked: React.FC<{ onContinue: () => void }> = ({ onContinue }) => (
  <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 bg-slate-950 text-slate-200">
    <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-2xl p-6 space-y-4 text-center">
      <HardDrive className="w-10 h-10 mx-auto text-amber-400" />
      <h1 className="text-xl font-bold">تعذر فتح بيانات هذا الجهاز</h1>
      <p className="text-sm text-slate-300">بياناتك لم تُحذف. أغلق النوافذ الأخرى للتطبيق ثم أعد المحاولة.</p>
      <button type="button" onClick={() => location.reload()} className="w-full py-3 rounded-xl bg-cyan-600 text-white font-bold cursor-pointer">أعد المحاولة</button>
      <button type="button" onClick={() => { void startMemoryOnly().then(onContinue); }} className="w-full py-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer">
        تابع ببيانات الخادم (يحتاج إنترنت)
      </button>
    </div>
  </div>
);
