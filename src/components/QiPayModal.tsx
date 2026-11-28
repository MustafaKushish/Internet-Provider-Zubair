import React, { useEffect, useState } from 'react';
import { Copy, CreditCard, MessageSquare } from 'lucide-react';
import type { Subscriber, SystemSettings } from '../types/isp';
import { formatCurrency, generateWhatsAppLink } from '../utils/storage';
import { formatCardNumber, qiAmountDue, qiPayMessage, qiPayReady, qiQrSrc } from '../utils/qiPay';
import { qrSvgDataUrl } from '../utils/qrCode';
import { BackButton } from './ui/BackButton';
import { useEscapeKey } from './ui/useEscapeKey';
import { copyText } from './ui/Dialogs';

/**
 * «ادفع بكي كارد»: QR كبير يمسحه المشترك بتطبيق Super Qi، مع رقم البطاقة والمبلغ ونص الملاحظة.
 * يُفتح من أي مكان بـ openQiPay(sub)؛ النافذة نفسها مثبتة مرة واحدة في App (QiPayHost).
 */
let open: ((s: Subscriber) => void) | null = null;
export const openQiPay = (sub: Subscriber) => open?.(sub);

export const QiPayHost: React.FC<{ settings: SystemSettings }> = ({ settings }) => {
  const [sub, setSub] = useState<Subscriber | null>(null);
  useEffect(() => { open = setSub; return () => { open = null; }; }, []);
  if (!sub || !qiPayReady(settings)) return null;
  return <QiPayModal sub={sub} settings={settings} onClose={() => setSub(null)} />;
};

const QiPayModal: React.FC<{ sub: Subscriber; settings: SystemSettings & { qiPay: NonNullable<SystemSettings['qiPay']> }; onClose: () => void }> = ({ sub, settings, onClose }) => {
  useEscapeKey(onClose);
  const q = settings.qiPay;
  const amount = qiAmountDue(sub);
  const card = formatCardNumber(q.cardNumber);
  const qrSrc = qiQrSrc(q, qrSvgDataUrl);
  return (
    <div className="app-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="الدفع بكي كارد" onClick={e => e.stopPropagation()}
        className="bg-slate-900 w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl overflow-hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white flex items-center gap-2"><CreditCard className="w-5 h-5 text-emerald-300" /> ادفع بكي كارد</h2>
          <BackButton onClick={onClose} />
        </div>
        <div className="p-4 space-y-4 text-center">
          <div>
            <p className="text-sm text-slate-400">{sub.name}</p>
            <p className="text-sm text-slate-400 mt-1">المبلغ المطلوب</p>
            <div className="flex items-center justify-center gap-2 mt-0.5">
              <p className="text-3xl font-black text-white" dir="ltr">{formatCurrency(amount, settings.currency)}</p>
              <button type="button" onClick={() => { void copyText(String(amount)); }} aria-label="انسخ المبلغ" className="h-9 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1 cursor-pointer">
                <Copy className="w-3.5 h-3.5" /> انسخ
              </button>
            </div>
          </div>

          {qrSrc ? (
            <div className="mx-auto w-fit rounded-2xl bg-white p-3 shadow-lg">
              <img src={qrSrc} alt="رمز QR للتحويل إلى بطاقة كي كارد" className="w-56 h-56 object-contain" style={{ imageRendering: 'pixelated' }} />
            </div>
          ) : (
            <p className="text-sm text-amber-200 bg-amber-950/40 border border-amber-800/60 rounded-xl p-3">لم يُرفع رمز QR بعد. يمكن التحويل برقم البطاقة. (المدير يرفع الرمز من الإعدادات)</p>
          )}
          {qrSrc && <p className="text-sm text-slate-300">افتح تطبيق <span className="font-bold">Super Qi</span> ← مسح الرمز، ثم اكتب المبلغ (الرمز لا يحمل المبلغ).</p>}

          <div className="rounded-xl bg-slate-950/60 border border-slate-700 p-3 space-y-1.5 text-right">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-slate-400">رقم البطاقة</span>
              <button type="button" onClick={() => { void copyText(q.cardNumber); }} className="h-9 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1 cursor-pointer">
                <Copy className="w-3.5 h-3.5" /> انسخ
              </button>
            </div>
            <p className="text-xl font-bold text-white tracking-wider font-mono text-center" dir="ltr">{card}</p>
            <p className="text-sm text-slate-300 text-center">باسم: <span className="font-semibold" dir="ltr">{q.holder}</span></p>
            <p className="text-sm text-slate-300 text-center">اكتب في الملاحظة: <span className="font-mono font-bold text-cyan-200" dir="ltr">{sub.username}</span></p>
          </div>

          <a href={generateWhatsAppLink(sub.phone, qiPayMessage(settings, sub))} target="_blank" rel="noreferrer"
            className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-base font-bold flex items-center justify-center gap-2">
            <MessageSquare className="w-5 h-5" /> أرسل التفاصيل بالواتساب
          </a>
          <p className="text-xs text-slate-400">بعد وصول المبلغ سجّل الدفعة بطريقة «كي كارد» كالمعتاد.</p>
        </div>
      </div>
    </div>
  );
};
