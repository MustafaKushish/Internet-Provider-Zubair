import React, { useEffect, useState } from 'react';
import { CreditCard, ImageUp, ShieldAlert, Trash2 } from 'lucide-react';
import type { QiPaySettings, SystemSettings } from '../types/isp';
import { digitsOnly, formatCardNumber, isPlainNumberQr, isValidCardNumber } from '../utils/qiPay';
import { processQrImage, readQrText } from '../utils/qrImage';
import { notify } from './ui/Dialogs';

const MAX_QR_BYTES = 40_000; // الإعدادات سجل واحد يُزامن (حد الخادم 100 ك.ب)

/** الإعدادات: استلام التحويلات على بطاقة كي كارد (رقم + اسم + QR من تطبيق Super Qi) */
export const QiPaySettingsCard: React.FC<{ settings: SystemSettings; onSave: (q: QiPaySettings) => void }> = ({ settings, onSave }) => {
  const [d, setD] = useState<QiPaySettings>(() => settings.qiPay ?? { enabled: true, cardNumber: '', holder: '' });
  const [busy, setBusy] = useState(false);
  /** الرمز المحفوظ رقم فقط (صُنع يدوياً): لا يعمل مع Super Qi */
  const [badQr, setBadQr] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!d.qr) { setBadQr(false); return; }
    readQrText(d.qr).then(t => { if (alive) setBadQr(!!t && isPlainNumberQr(t)); });
    return () => { alive = false; };
  }, [d.qr]);
  const digits = digitsOnly(d.cardNumber);
  const valid = isValidCardNumber(digits);

  const onFile = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      const qr = await processQrImage(f);
      if (qr.length > MAX_QR_BYTES) { notify('الصورة كبيرة. قصّ لقطة الشاشة حول رمز QR فقط ثم أعد المحاولة.', 'warning'); return; }
      const text = await readQrText(qr);
      if (text && isPlainNumberQr(text)) {
        notify('هذا الرمز يحتوي رقماً فقط، وتطبيق Super Qi يرفضه («الرمز غير متاح»). ارفع رمز «استلام» من تطبيق Super Qi نفسه.', 'error');
        return;
      }
      setD(x => ({ ...x, qr }));
    } catch (e) {
      notify((e as Error).message || 'تعذرت قراءة الصورة.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (d.enabled && !valid) { notify('رقم البطاقة غير صحيح. تأكد من الأرقام الـ16.', 'warning'); return; }
    if (d.enabled && !d.holder.trim()) { notify('اكتب الاسم كما هو على البطاقة.', 'warning'); return; }
    onSave({ ...d, cardNumber: digits, holder: d.holder.trim() });
  };

  const input = 'w-full h-11 bg-slate-950 border border-slate-700 rounded-xl px-3 text-base text-white focus:outline-none focus:border-cyan-500';
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-slate-800">
        <h3 className="text-sm font-bold text-emerald-300 flex items-center gap-2"><CreditCard className="w-4 h-4" /> الدفع بالتحويل (كي كارد)</h3>
        <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
          <input type="checkbox" checked={d.enabled} onChange={e => setD({ ...d, enabled: e.target.checked })} className="w-4 h-4 accent-emerald-500" />
          مفعّل
        </label>
      </div>
      <p className="text-sm text-slate-400 leading-relaxed">
        يظهر رمز QR ورقم البطاقة في نافذة «ادفع بكي كارد» (قائمة ⋯ عند المشترك)، وعلى البون، وفي رسائل التذكير بالواتساب.
      </p>
      <div className="flex gap-2 items-start text-sm text-rose-100 bg-rose-950/40 border border-rose-800/70 rounded-xl p-3 leading-relaxed">
        <ShieldAlert className="w-5 h-5 flex-shrink-0 text-rose-300" />
        <span>للاستلام يكفي رقم البطاقة والاسم. <b>لا تكتب ولا تصوّر أبداً</b> تاريخ الانتهاء أو الرمز السري (CVV) خلف البطاقة، ولا ترسلهما لأحد.</span>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-sm text-slate-300 space-y-1">
          <span className="block font-semibold">رقم البطاقة (16 رقماً)</span>
          <input value={formatCardNumber(d.cardNumber)} onChange={e => setD({ ...d, cardNumber: digitsOnly(e.target.value).slice(0, 16) })}
            inputMode="numeric" dir="ltr" placeholder="4177 0000 0000 0000" autoComplete="off" autoCorrect="off" spellCheck={false}
            className={`${input} font-mono tracking-wider ${digits && !valid ? 'border-rose-500' : ''}`} />
          {digits.length === 16 && !valid && <span className="block text-xs text-rose-300">الرقم غير صحيح (خطأ في أحد الأرقام).</span>}
        </label>
        <label className="block text-sm text-slate-300 space-y-1">
          <span className="block font-semibold">الاسم على البطاقة</span>
          <input value={d.holder} onChange={e => setD({ ...d, holder: e.target.value.slice(0, 60) })} dir="ltr" placeholder="NAME ON CARD" autoCorrect="off" spellCheck={false} className={input} />
        </label>
      </div>

      <div className="flex flex-col sm:flex-row gap-4 items-start">
        <div className={`w-36 h-36 rounded-xl bg-white flex ${badQr ? 'ring-4 ring-rose-500' : ''} items-center justify-center flex-shrink-0 overflow-hidden`}>
          {d.qr ? <img src={d.qr} alt="رمز QR" className="w-full h-full object-contain" style={{ imageRendering: 'pixelated' }} /> : <span className="text-xs text-slate-500 px-2 text-center">لا يوجد رمز</span>}
        </div>
        <div className="space-y-2 text-sm text-slate-400 leading-relaxed">
          <p>في تطبيق <b className="text-slate-200">Super Qi</b> افتح «استلام» / رمز QR الخاص بك، خذ لقطة شاشة وقصّها حول الرمز، ثم ارفعها هنا. تتحول تلقائياً إلى أبيض وأسود للطباعة.</p>
          <p className="text-amber-200">مهم: يقبل التطبيق رموزه هو فقط. رمز تصنعه بنفسك من رقم البطاقة يظهر عند المسح «الرمز غير متاح». بدون رمز يبقى التحويل برقم البطاقة متاحاً.</p>
          {badQr && <p className="text-rose-300 font-semibold">الرمز المحفوظ يحتوي رقماً فقط ولا يعمل مع Super Qi. احذفه أو ارفع رمز «استلام» من التطبيق.</p>}
          <div className="flex flex-wrap gap-2">
            <label className={`h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 flex items-center gap-2 cursor-pointer ${busy ? 'opacity-60' : ''}`}>
              <ImageUp className="w-4 h-4 text-cyan-300" /> {d.qr ? 'غيّر الرمز' : 'ارفع رمز QR'}
              <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={e => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {d.qr && (
              <button type="button" onClick={() => setD({ ...d, qr: undefined })} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-2 cursor-pointer">
                <Trash2 className="w-4 h-4 text-rose-300" /> احذف الرمز
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button type="button" onClick={save} className="px-6 h-11 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-bold cursor-pointer">احفظ بيانات الدفع</button>
      </div>
    </div>
  );
};
