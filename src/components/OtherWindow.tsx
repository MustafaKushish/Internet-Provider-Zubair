import React from 'react';
import { AppWindow } from 'lucide-react';

/** التطبيق يعمل في نافذة أخرى على هذا الجهاز (moved: كانت هذه هي الفعالة) */
export const OtherWindow: React.FC<{ moved?: boolean; unsaved?: boolean; onUse: () => void }> = ({ moved, unsaved, onUse }) => (
  <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 bg-slate-950 text-slate-200">
    <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-2xl p-6 space-y-4 text-center">
      <AppWindow className="w-10 h-10 mx-auto text-cyan-300" />
      <h1 className="text-xl font-bold">{moved ? 'انتقل التطبيق إلى نافذة أخرى' : 'التطبيق مفتوح في نافذة أخرى'}</h1>
      <p className="text-sm text-slate-300">يعمل التطبيق في نافذة واحدة فقط على كل جهاز، حتى لا يضيع أي وصل.</p>
      {unsaved && <p role="alert" className="text-sm text-amber-200">آخر تغيير في هذه النافذة لم يُحفظ على الجهاز. تأكد منه في النافذة الأخرى.</p>}
      <button type="button" onClick={onUse} className="w-full py-3 rounded-xl bg-cyan-600 text-white font-bold cursor-pointer">استخدمه هنا</button>
      {!moved && <p className="text-xs text-slate-400">ما كتبته في النافذة الأخرى ولم تحفظه سيضيع.</p>}
    </div>
  </div>
);
