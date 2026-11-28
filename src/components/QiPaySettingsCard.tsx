import React, { useEffect, useState } from 'react';
import { CreditCard, ImageUp, ShieldAlert, Trash2 } from 'lucide-react';
import type { QiPaySettings, SystemSettings } from '../types/isp';
import { digitsOnly, isSelfMadeCardQr, isValidReceiveNumber, qiQrSrc } from '../utils/qiPay';
import { processQrImage, readQrText } from '../utils/qrImage';
import { decodeQrFile, qrSvgDataUrl } from '../utils/qrCode';
import { notify } from './ui/Dialogs';

const MAX_QR_BYTES = 40_000; // الإعدادات سجل واحد يُزامن (حد الخادم 100 ك.ب)

/** الإعدادات: استلام التحويلات على بطاقة كي كارد (رقم + اسم + QR من تطبيق Super Qi) */
export const QiPaySettingsCard: React.FC<{ settings: SystemSettings; onSave: (q: QiPaySettings) => void }> = ({ settings, onSave }) => {
  const [d, setD] = useState<QiPaySettings>(() => settings.qiPay ? { ...settings.qiPay, receiveNumber: settings.qiPay.receiveNumber ?? '' } : { enabled: true, receiveNumber: '', holder: '' });
  const [busy, setBusy] = useState(false);
  /** الرمز المحفوظ رقم فقط (صُنع يدوياً): لا يعمل مع Super Qi */
  const [badQr, setBadQr] = useState(false);
  useEffect(() => {
    let alive = true;
    if (d.qrText?.trim()) { setBadQr(isSelfMadeCardQr(d.qrText)); return; }
    if (!d.qr) { setBadQr(false); return; }
    readQrText(d.qr).then(t => { if (alive) setBadQr(!!t && isSelfMadeCardQr(t)); });
    return () => { alive = false; };
  }, [d.qr, d.qrText]);
  const qrSrc = qiQrSrc(d, qrSvgDataUrl);
  const digits = digitsOnly(d.receiveNumber);
  const valid = isValidReceiveNumber(digits);

  const onFile = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      // الأفضل: قراءة محتوى الرمز وإعادة رسمه حاداً؛ إن تعذّرت القراءة نحفظ الصورة نفسها
      const text = await decodeQrFile(f);
      if (text) {
        if (isSelfMadeCardQr(text)) {
          notify('هذا الرمز يحتوي رقم البطاقة فقط، وتطبيق Super Qi يرفضه («الرمز غير متاح»). ارفع رمز «استلام» من تطبيق Super Qi نفسه.', 'error');
          return;
        }
        setD(x => ({ ...x, qrText: text, qr: undefined }));
        notify('تمت قراءة الرمز بنجاح.', 'success');
        return;
      }
      const qr = await processQrImage(f);
      if (qr.length > MAX_QR_BYTES) { notify('الصورة كبيرة. قصّ لقطة الشاشة حول رمز QR فقط ثم أعد المحاولة.', 'warning'); return; }
      setD(x => ({ ...x, qr, qrText: undefined }));
      notify('تعذرت قراءة محتوى الرمز، فحُفظت الصورة كما هي. تأكد أنها واضحة.', 'warning');
    } catch (e) {
      notify((e as Error).message || 'تعذرت قراءة الصورة.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (d.enabled && !valid) { notify('اكتب رقم الاستلام من تطبيق سوبر كي (أرقام فقط).', 'warning'); return; }
    if (d.enabled && !d.holder.trim()) { notify('اكتب الاسم كما هو على البطاقة.', 'warning'); return; }
    if (d.qrText?.trim() && isSelfMadeCardQr(d.qrText)) { notify('محتوى الرمز هو رقم البطاقة، وهذا لا يعمل مع Super Qi. انسخ محتوى رمز «استلام» من التطبيق.', 'warning'); return; }
    // رقم البطاقة القديم (16 رقماً) لا يُحفظ بعد الآن
    onSave({ ...d, receiveNumber: digits, cardNumber: undefined, holder: d.holder.trim(), qrText: d.qrText?.trim() || undefined });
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
        يظهر رمز QR ورقم الاستلام في نافذة «ادفع بكي كارد» (قائمة ⋯ عند المشترك)، وعلى البون، وفي رسائل التذكير بالواتساب.
      </p>
      <div className="flex gap-2 items-start text-sm text-rose-100 bg-rose-950/40 border border-rose-800/70 rounded-xl p-3 leading-relaxed">
        <ShieldAlert className="w-5 h-5 flex-shrink-0 text-rose-300" />
        <span>للاستلام يكفي رقم الاستلام والاسم، لا حاجة لرقم البطاقة. <b>لا تكتب ولا تصوّر أبداً</b> تاريخ الانتهاء أو الرمز السري (CVV) خلف البطاقة، ولا ترسلهما لأحد.</span>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-sm text-slate-300 space-y-1">
          <span className="block font-semibold">رقم الاستلام في سوبر كي</span>
          <input value={d.receiveNumber} onChange={e => setD({ ...d, receiveNumber: digitsOnly(e.target.value).slice(0, 20) })}
            inputMode="numeric" dir="ltr" placeholder="8000000000" autoComplete="off" autoCorrect="off" spellCheck={false}
            className={`${input} font-mono tracking-wider ${digits && !valid ? 'border-rose-500' : ''}`} />
          {digits && !valid && <span className="block text-xs text-rose-300">أرقام فقط (6 إلى 20 رقماً).</span>}
        </label>
        <label className="block text-sm text-slate-300 space-y-1">
          <span className="block font-semibold">اسم صاحب الحساب</span>
          <input value={d.holder} onChange={e => setD({ ...d, holder: e.target.value.slice(0, 60) })} dir="ltr" placeholder="NAME ON CARD" autoCorrect="off" spellCheck={false} className={input} />
        </label>
      </div>

      <div className="flex flex-col sm:flex-row gap-4 items-start">
        <div className={`w-36 h-36 rounded-xl bg-white flex ${badQr ? 'ring-4 ring-rose-500' : ''} items-center justify-center flex-shrink-0 overflow-hidden`}>
          {qrSrc ? <img src={qrSrc} alt="رمز QR" className="w-full h-full object-contain" style={{ imageRendering: 'pixelated' }} /> : <span className="text-xs text-slate-500 px-2 text-center">لا يوجد رمز</span>}
        </div>
        <div className="space-y-2 text-sm text-slate-400 leading-relaxed">
          <p>في تطبيق <b className="text-slate-200">Super Qi</b> افتح «استلام» / رمز QR الخاص بك، خذ لقطة شاشة وقصّها حول الرمز، ثم ارفعها هنا. تتحول تلقائياً إلى أبيض وأسود للطباعة.</p>
          <label className="block space-y-1">
            <span className="block text-slate-300 font-semibold">أو اكتب محتوى الرمز</span>
            <input value={d.qrText ?? ''} onChange={e => setD({ ...d, qrText: e.target.value.slice(0, 300), qr: e.target.value ? undefined : d.qr })}
              dir="ltr" placeholder="28101501…" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              className={`w-full h-11 bg-slate-950 border rounded-xl px-3 text-base text-white font-mono focus:outline-none focus:border-cyan-500 ${badQr ? 'border-rose-500' : 'border-slate-700'}`} />
            <span className="block text-xs">يظهر عند مسح رمز «استلام» بأي قارئ QR (ليس بتطبيق Super Qi). الرمز يُرسم منه تلقائياً بدقة عالية.</span>
          </label>
          <p className="text-amber-200">مهم: يقبل التطبيق رموزه هو فقط. رمز تصنعه بنفسك من رقم البطاقة يظهر عند المسح «الرمز غير متاح». بدون رمز يبقى التحويل برقم الاستلام متاحاً.</p>
          {badQr && <p className="text-rose-300 font-semibold">الرمز الحالي هو رقم البطاقة فقط ولا يعمل مع Super Qi. احذفه أو ارفع رمز «استلام» من التطبيق.</p>}
          <div className="flex flex-wrap gap-2">
            <label className={`h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 flex items-center gap-2 cursor-pointer ${busy ? 'opacity-60' : ''}`}>
              <ImageUp className="w-4 h-4 text-cyan-300" /> {qrSrc ? 'غيّر الرمز (لقطة شاشة)' : 'ارفع رمز QR (لقطة شاشة)'}
              <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={e => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {qrSrc && (
              <button type="button" onClick={() => setD({ ...d, qr: undefined, qrText: undefined })} className="h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-2 cursor-pointer">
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
