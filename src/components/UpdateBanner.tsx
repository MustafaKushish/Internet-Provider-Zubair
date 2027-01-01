import React, { useState, useSyncExternalStore } from 'react';
import { RefreshCw } from 'lucide-react';
import { isUpdateAvailable, onUpdateAvailable } from '../utils/appUpdate';
import { flushLocal, getStorageHealth } from '../utils/localDb';
import { appConfirm } from './ui/Dialogs';

/** «توجد نسخة جديدة»: يبقى ظاهراً عند التمرير، والتحديث بضغطة من الموظف فقط */
export const UpdateBanner: React.FC<{ className?: string }> = ({ className = '' }) => {
  const available = useSyncExternalStore(onUpdateAvailable, isUpdateAvailable);
  const [busy, setBusy] = useState(false);
  if (!available) return null;

  const update = async () => {
    setBusy(true);
    await flushLocal();
    if (getStorageHealth() !== 'ok' && !(await appConfirm('تعذر حفظ البيانات على هذا الجهاز. ما لم يُرفع إلى الخادم قد يضيع عند التحديث.\nانتظر علامة «محفوظ على الخادم» أولاً.', { title: 'تحديث التطبيق', confirmLabel: 'حدّث رغم ذلك' }))) {
      setBusy(false);
      return;
    }
    location.reload();
  };

  return (
    <div role="status" className={`no-print ${className}`}>
      <div className="glass-toast max-w-3xl mx-auto rounded-2xl px-3 py-2 flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-slate-100 min-w-0">توجد نسخة جديدة من التطبيق</span>
        <button type="button" onClick={() => { void update(); }} disabled={busy}
          className="flex-shrink-0 min-h-11 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-sm font-bold flex items-center gap-2 cursor-pointer">
          <RefreshCw className="w-4 h-4" /> {busy ? 'جارٍ التحديث…' : 'حدّث الآن'}
        </button>
      </div>
    </div>
  );
};
