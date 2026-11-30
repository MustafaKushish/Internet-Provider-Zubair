import React, { useEffect, useState } from 'react';
import { Copy, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { PREVIEW_MODE, apiRequest } from '../sync/api';
import { qrSvgDataUrl } from '../utils/qrCode';
import { copyText, notify } from './ui/Dialogs';

type Step = 'loading' | 'off' | 'scan' | 'codes' | 'on';

/** الدخول بخطوتين للحساب الحالي: QR لتطبيق المصادقة، تأكيد بالرمز، رموز استعادة تُعرض مرة واحدة */
export const TwoFactorCard: React.FC = () => {
  const [step, setStep] = useState<Step>(PREVIEW_MODE ? 'off' : 'loading');
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (PREVIEW_MODE) return;
    apiRequest<{ enabled: boolean }>('/api/auth/totp').then(r => setStep(r.enabled ? 'on' : 'off')).catch(() => setStep('off'));
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const start = () => run(async () => {
    setSetup(await apiRequest<{ secret: string; uri: string }>('/api/auth/totp/setup', { method: 'POST', body: {} }));
    setCode('');
    setStep('scan');
  });
  const confirm = () => run(async () => {
    const r = await apiRequest<{ recoveryCodes: string[] }>('/api/auth/totp/enable', { body: { code: code.trim() } });
    setCodes(r.recoveryCodes);
    setStep('codes');
  });
  const disable = () => run(async () => {
    await apiRequest('/api/auth/totp/disable', { body: { password } });
    setPassword('');
    setStep('off');
    notify('تم إيقاف الدخول بخطوتين.', 'success');
  });

  const btn = 'h-11 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50';
  const input = 'w-full h-11 bg-slate-950 border border-slate-700 rounded-xl px-3 text-base text-white font-mono focus:outline-none focus:border-cyan-500';

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
      <h3 className="text-sm font-bold text-emerald-300 pb-2 border-b border-slate-800 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4" /> الدخول بخطوتين (حماية حسابك)
      </h3>
      <p className="text-sm text-slate-400 leading-relaxed">
        بعد كلمة المرور يُطلب رمز من 6 أرقام من تطبيق على هاتفك (Google Authenticator أو Microsoft Authenticator).
        حتى لو عرف أحد كلمة المرور لا يستطيع الدخول بدون هاتفك.
      </p>

      {PREVIEW_MODE && <p className="text-sm text-amber-200">يعمل فقط في النسخة المنشورة على الخادم.</p>}
      {step === 'loading' && <p className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> جارٍ التحميل…</p>}

      {step === 'off' && !PREVIEW_MODE && (
        <button type="button" onClick={() => { void start(); }} disabled={busy} className={`${btn} bg-emerald-600 hover:bg-emerald-500 text-white`}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />} فعّل الدخول بخطوتين
        </button>
      )}

      {step === 'scan' && setup && (
        <div className="space-y-3">
          <ol className="text-sm text-slate-300 space-y-1 list-decimal pr-5">
            <li>ثبّت تطبيق Google Authenticator أو Microsoft Authenticator على هاتفك.</li>
            <li>في التطبيق اختر «إضافة» ثم «مسح رمز QR» وامسح الرمز أدناه.</li>
            <li>اكتب الرمز المكوّن من 6 أرقام الظاهر في التطبيق.</li>
          </ol>
          <div className="flex flex-col sm:flex-row gap-4 items-center">
            <div className="rounded-2xl bg-white p-3 flex-shrink-0">
              <img src={qrSvgDataUrl(setup.uri)} alt="رمز QR لتطبيق المصادقة" className="w-44 h-44" />
            </div>
            <div className="space-y-2 text-sm text-slate-400 w-full">
              <p>لا تستطيع المسح؟ أدخل هذا المفتاح يدوياً في التطبيق:</p>
              <p className="font-mono text-slate-100 break-all bg-slate-950/60 border border-slate-700 rounded-xl p-2" dir="ltr">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</p>
              <label className="block space-y-1">
                <span className="block text-slate-300 font-semibold">الرمز من التطبيق</span>
                <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
                  dir="ltr" placeholder="123456" className={`${input} text-center tracking-[0.4em]`} />
              </label>
              <div className="flex gap-2">
                <button type="button" onClick={() => { void confirm(); }} disabled={busy || code.length !== 6} className={`${btn} bg-emerald-600 hover:bg-emerald-500 text-white flex-1`}>
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />} تأكيد وتفعيل
                </button>
                <button type="button" onClick={() => setStep('off')} className={`${btn} bg-slate-800 hover:bg-slate-700 text-slate-200`}>إلغاء</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {step === 'codes' && (
        <div className="space-y-3">
          <p className="text-sm text-emerald-200 font-semibold">✅ تم التفعيل. احفظ رموز الاستعادة الآن (تظهر مرة واحدة فقط):</p>
          <p className="text-sm text-slate-400">إذا فقدت هاتفك، اكتب أحدها بدل رمز التطبيق. كل رمز يعمل مرة واحدة. اكتبها على ورقة واحفظها في مكان آمن.</p>
          <div className="grid grid-cols-2 gap-2 font-mono text-base text-white" dir="ltr">
            {codes.map(c => <span key={c} className="bg-slate-950/60 border border-slate-700 rounded-lg px-3 py-2 text-center">{c}</span>)}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => { void copyText(codes.join('\n')); }} className={`${btn} bg-slate-800 hover:bg-slate-700 text-slate-100`}><Copy className="w-4 h-4" /> انسخ الرموز</button>
            <button type="button" onClick={() => { setCodes([]); setStep('on'); }} className={`${btn} bg-emerald-600 hover:bg-emerald-500 text-white`}>حفظتها</button>
          </div>
        </div>
      )}

      {step === 'on' && (
        <div className="space-y-3">
          <p className="text-sm text-emerald-200 font-semibold flex items-center gap-2"><ShieldCheck className="w-4 h-4" /> الدخول بخطوتين مفعّل لهذا الحساب.</p>
          <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
            <label className="block text-sm text-slate-300 space-y-1 flex-1">
              <span className="block">لإيقافه اكتب كلمة المرور</span>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" dir="ltr" className={input} />
            </label>
            <button type="button" onClick={() => { void disable(); }} disabled={busy || !password} className={`${btn} bg-slate-800 hover:bg-slate-700 text-rose-200`}>أوقف الدخول بخطوتين</button>
          </div>
        </div>
      )}
    </div>
  );
};
