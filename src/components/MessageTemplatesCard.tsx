import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, MessageSquareText, RotateCcw } from 'lucide-react';
import type { Subscriber, SystemSettings } from '../types/isp';
import {
  DEFAULT_TEMPLATES, TEMPLATE_KEYS, TEMPLATE_META, messageVars, renderTemplate, templateText, unknownVars,
  type MessageTemplates, type TemplateKey,
} from '../utils/messageTemplates';
import { toLocalDateStr } from '../utils/dates';
import { PREVIEW_MODE, apiRequest } from '../sync/api';
import { setPortalSigs } from '../utils/portal';
import { appConfirm, notify } from './ui/Dialogs';

/** مشترك تجريبي للمعاينة عندما لا يوجد مشتركون */
function sampleSubscriber(): Subscriber {
  const d = new Date(); d.setDate(d.getDate() + 3);
  return {
    id: 'sample', name: 'علي حسن', phone: '07700000000', username: 'Ali.H', password: '123456', upstreamProvider: '', planName: 'Economy 30',
    costPrice: 25000, salePrice: 35000, paidAmount: 10000, startDate: toLocalDateStr(new Date()), expiryDate: toLocalDateStr(d),
    status: 'active', paymentStatus: 'pending', towerName: 'برج الرينج', createdAt: '', cycleMonths: 1, carriedDebt: 0,
  } as Subscriber;
}

const SAMPLE_EXTRA = {
  feedbackReason: 'تم إصلاح العطل الذي أبلغت عنه (بلاغ TKT-26-0001).',
  ticket: { title: 'انقطاع الإنترنت', status: 'resolved' as const, technicianName: 'حسين', resolutionNotes: 'تبديل كيبل النانو' },
  paid: 35000, brokenPromise: '2026-11-20', suggested: 10000,
  installment: { nextAmount: 25000, nextDate: '2026-12-05', paid: 50000, total: 100000, paidCount: 2, count: 4, remaining: 50000 },
};

/** الإعدادات: كل رسائل المشتركين (واتساب) في مكان واحد، مع معاينة حية */
export const MessageTemplatesCard: React.FC<{
  settings: SystemSettings;
  subscribers: Subscriber[];
  onSave: (p: { messageTemplates: MessageTemplates; whatsappFooter: string }) => void;
}> = ({ settings, subscribers, onSave }) => {
  const [drafts, setDrafts] = useState<Record<TemplateKey, string>>(
    () => Object.fromEntries(TEMPLATE_KEYS.map(k => [k, templateText(k, settings)])) as Record<TemplateKey, string>,
  );
  const [footer, setFooter] = useState(settings.whatsappFooter || '');
  const [open, setOpen] = useState<TemplateKey | 'footer' | null>('expiry');
  const areas = useRef<Partial<Record<TemplateKey, HTMLTextAreaElement | null>>>({});
  const sample = useMemo(() => subscribers.find(s => !s.archived) ?? sampleSubscriber(), [subscribers]);
  const previewSettings = { ...settings, whatsappFooter: footer };
  const dirty = footer !== (settings.whatsappFooter || '') || TEMPLATE_KEYS.some(k => drafts[k] !== templateText(k, settings));

  const insertVar = (k: TemplateKey, v: string) => {
    const el = areas.current[k];
    const token = `{${v}}`;
    const text = drafts[k];
    const start = el?.selectionStart ?? text.length, end = el?.selectionEnd ?? text.length;
    setDrafts({ ...drafts, [k]: text.slice(0, start) + token + text.slice(end) });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length); });
  };

  const save = () => {
    // نحفظ فقط ما يختلف عن النص الأصلي، فتصل التحسينات المستقبلية للنصوص غير المعدّلة
    const messageTemplates: MessageTemplates = {};
    for (const k of TEMPLATE_KEYS) if (drafts[k].trim() && drafts[k].trim() !== DEFAULT_TEMPLATES[k].trim()) messageTemplates[k] = drafts[k];
    onSave({ messageTemplates, whatsappFooter: footer.trim() });
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
      <h3 className="text-sm font-bold text-cyan-300 pb-2 border-b border-slate-800 flex items-center gap-2">
        <MessageSquareText className="w-4 h-4" /> رسائل المشتركين (واتساب)
      </h3>
      <p className="text-sm text-slate-400 leading-relaxed">
        كل الرسائل التي تصل للمشتركين. اضغط على متغير ليُضاف مكان المؤشر. <b className="text-slate-200">السطر الذي فيه متغير فارغ يختفي تلقائياً</b>
        (مثلاً سطر الدين عند من لا دين عليه، أو سطر كي كارد إن لم يكن مفعّلاً).
      </p>

      <div className="space-y-2">
        {TEMPLATE_KEYS.map(k => {
          const meta = TEMPLATE_META[k];
          const isOpen = open === k;
          const changed = drafts[k].trim() !== DEFAULT_TEMPLATES[k].trim();
          const unknown = unknownVars(drafts[k]);
          return (
            <div key={k} className="rounded-xl border border-slate-700 overflow-hidden">
              <button type="button" onClick={() => setOpen(isOpen ? null : k)} aria-expanded={isOpen}
                className="w-full flex items-center gap-2 px-3 py-3 text-right hover:bg-white/5 cursor-pointer">
                <span className="flex-1 text-base text-slate-100 font-semibold">{meta.label}</span>
                {changed && <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-200">معدّلة</span>}
                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {isOpen && (
                <div className="px-3 pb-3 space-y-3">
                  <p className="text-xs text-slate-400">{meta.hint}</p>
                  <div className="grid gap-3 lg:grid-cols-2">
                    <label className="block text-sm text-slate-300 space-y-1">
                      <span className="block font-semibold">النص</span>
                      <textarea
                        ref={el => { areas.current[k] = el; }}
                        value={drafts[k]}
                        onChange={e => setDrafts({ ...drafts, [k]: e.target.value })}
                        rows={11} dir="rtl"
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-base sm:text-sm text-white leading-relaxed focus:outline-none focus:border-cyan-500"
                      />
                    </label>
                    <div className="space-y-1">
                      <span className="block text-sm font-semibold text-slate-300">معاينة ({sample.id === 'sample' ? 'مشترك تجريبي' : sample.name})</span>
                      <div className="rounded-xl bg-emerald-950/40 border border-emerald-800/50 p-3 text-sm text-emerald-50 whitespace-pre-wrap leading-relaxed min-h-[12rem]">
                        {renderTemplate(drafts[k], messageVars(sample, previewSettings, SAMPLE_EXTRA)) || '—'}
                      </div>
                    </div>
                  </div>
                  {unknown.length > 0 && <p className="text-xs text-amber-300">متغير غير معروف: {unknown.map(v => `{${v}}`).join('، ')}. تحقق من الكتابة.</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {meta.vars.map(v => (
                      <button key={v} type="button" onClick={() => insertVar(k, v)}
                        className="h-9 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-cyan-100 font-mono cursor-pointer">{`{${v}}`}</button>
                    ))}
                  </div>
                  {changed && (
                    <button type="button" onClick={() => setDrafts({ ...drafts, [k]: DEFAULT_TEMPLATES[k] })}
                      className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-200 flex items-center gap-2 cursor-pointer">
                      <RotateCcw className="w-4 h-4" /> استرجع النص الأصلي
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        <div className="rounded-xl border border-slate-700 overflow-hidden">
          <button type="button" onClick={() => setOpen(open === 'footer' ? null : 'footer')} aria-expanded={open === 'footer'}
            className="w-full flex items-center gap-2 px-3 py-3 text-right hover:bg-white/5 cursor-pointer">
            <span className="flex-1 text-base text-slate-100 font-semibold">التذييل والتوقيع <span className="text-xs text-slate-400 font-normal font-mono">{'{التذييل}'}</span></span>
            <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${open === 'footer' ? 'rotate-180' : ''}`} />
          </button>
          {open === 'footer' && (
            <label className="block px-3 pb-3 text-sm text-slate-300 space-y-1">
              <span className="block text-xs text-slate-400">يظهر مكان {'{التذييل}'} في الرسائل وأسفل البون.</span>
              <textarea value={footer} onChange={e => setFooter(e.target.value)} rows={3}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-base sm:text-sm text-white focus:outline-none focus:border-cyan-500" />
            </label>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-700 p-3 text-sm text-slate-300 space-y-2">
        <p><b className="text-slate-100">{'{رابط_الحساب}'}</b>: رابط شخصي لكل مشترك يفتح صفحة فيها تاريخ الانتهاء والمتبقي وطريقة الدفع، بدون دخول. لا يظهر فيها الهاتف ولا اسم المستخدم.</p>
        <button type="button" disabled={PREVIEW_MODE} onClick={async () => {
          if (!(await appConfirm('ستتوقف كل روابط الحساب المرسلة سابقاً عن العمل، وتُرسل الروابط الجديدة مع الرسائل القادمة. متابعة؟', { confirmLabel: 'ألغِ الروابط القديمة' }))) return;
          try {
            await apiRequest('/api/portal/rotate', { method: 'POST', body: {} });
            const r = await apiRequest<{ sigs: Record<string, string> }>('/api/portal/sigs');
            setPortalSigs(r.sigs);
            notify('تم إلغاء الروابط القديمة.', 'success');
          } catch (e) { notify((e as Error).message, 'error'); }
        }} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm text-slate-200 cursor-pointer">ألغِ كل روابط الحساب القديمة</button>
      </div>

      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={!dirty}
          className="px-6 h-11 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white rounded-xl text-sm font-bold cursor-pointer">احفظ الرسائل</button>
      </div>
    </div>
  );
};
