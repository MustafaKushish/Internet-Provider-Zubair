import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Copy, CreditCard, Loader2, MessageSquare, Wifi } from 'lucide-react';
import { API_BASE } from '../sync/api';
import { formatCurrency, generateWhatsAppLink } from '../utils/storage';
import { daysPhraseAr } from '../utils/messageTemplates';
import { qrSvgDataUrl } from '../utils/qrCode';
import { todayStr, diffDays } from '../utils/dates';
import { PoweredBy } from './PoweredBy';

interface Account {
  ispName: string;
  contactPhone: string;
  currency: 'IQD' | 'USD';
  name: string;
  planName: string;
  expiryDate: string;
  salePrice: number;
  debt: number;
  qi?: { receiveNumber: string; holder: string; qrText?: string };
}

async function copy(text: string, done: () => void) {
  try { await navigator.clipboard.writeText(text); done(); } catch { /* المستخدم ينسخ يدوياً */ }
}

/** صفحة المشترك (رابط شخصي من رسالة الواتساب): الحالة، المتبقي، وطريقة الدفع. بدون دخول. */
export const CustomerPortal: React.FC<{ id: string; sig: string }> = ({ id, sig }) => {
  const [acc, setAcc] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'حسابي';
    fetch(`${API_BASE}/api/public/account/${encodeURIComponent(id)}/${sig}`)
      .then(async r => {
        const d = await r.json().catch(() => null);
        if (!r.ok) throw new Error(d?.error || 'تعذر فتح الحساب.');
        setAcc(d);
        if (d?.ispName) document.title = `حسابي • ${d.ispName}`;
      })
      .catch(e => setError(e.message || 'تعذر فتح الحساب.'));
  }, [id, sig]);

  const days = useMemo(() => (acc?.expiryDate ? diffDays(todayStr(), acc.expiryDate) : 0), [acc]);
  const flash = (k: string) => { setCopied(k); setTimeout(() => setCopied(null), 1800); };

  const shell = (children: React.ReactNode) => (
    <div className="relative isolate min-h-screen text-slate-100 flex flex-col items-center px-4 py-8" dir="rtl">
      <div className="app-aurora" aria-hidden="true" />
      <main className="w-full max-w-md space-y-4 flex-1">{children}</main>
      <PoweredBy className="mt-8 text-center" />
    </div>
  );

  if (error) return shell(
    <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 text-center space-y-2">
      <p className="text-lg font-bold text-white">تعذر فتح الحساب</p>
      <p className="text-sm text-slate-400">{error} اطلب رابطاً جديداً من الشبكة.</p>
    </div>,
  );
  if (!acc) return shell(<p className="text-center text-slate-400 flex items-center justify-center gap-2 pt-20"><Loader2 className="w-5 h-5 animate-spin" /> جارٍ التحميل…</p>);

  const fmt = (n: number) => formatCurrency(n, acc.currency);
  const status = days < 0
    ? { text: `انتهى منذ ${daysPhraseAr(-days).replace('خلال ', '')}`, cls: 'bg-rose-500/15 text-rose-200 border-rose-500/40' }
    : days <= 3
      ? { text: `ينتهي ${daysPhraseAr(days)}`, cls: 'bg-amber-500/15 text-amber-200 border-amber-500/40' }
      : { text: `ساري • ينتهي ${daysPhraseAr(days)}`, cls: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40' };
  const toPay = acc.debt > 0 ? acc.debt : acc.salePrice;
  const waText = `مرحباً، أنا ${acc.name}. أريد ${days < 0 ? 'تجديد اشتراكي' : 'الاستفسار عن اشتراكي'}.`;

  return shell(
    <>
      <div className="flex items-center gap-3">
        <span className="logo-glow w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-600 via-blue-600 to-indigo-600 flex items-center justify-center text-white flex-shrink-0">
          <Wifi className="w-6 h-6" />
        </span>
        <div className="min-w-0">
          <p className="text-lg font-bold gradient-text truncate">{acc.ispName}</p>
          <p className="text-sm text-slate-400">حسابي</p>
        </div>
      </div>

      <section className="bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4">
        <div>
          <p className="text-sm text-slate-400">مرحباً</p>
          <p className="text-2xl font-bold text-white">{acc.name}</p>
          <p className="text-sm text-slate-300 mt-1">باقة {acc.planName}</p>
        </div>
        <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-sm font-semibold ${status.cls}`}>
          <CalendarClock className="w-4 h-4" /> {status.text}
        </span>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-slate-950/50 border border-slate-700 p-3">
            <p className="text-xs text-slate-400">صالح لغاية</p>
            <p className="text-lg font-bold text-white" dir="ltr">{acc.expiryDate}</p>
          </div>
          <div className="rounded-xl bg-slate-950/50 border border-slate-700 p-3">
            <p className="text-xs text-slate-400">المتبقي عليك</p>
            {acc.debt > 0
              ? <p className="text-lg font-bold text-amber-300" dir="ltr">{fmt(acc.debt)}</p>
              : <p className="text-lg font-bold text-emerald-300 flex items-center gap-1"><CheckCircle2 className="w-5 h-5" /> لا شيء</p>}
          </div>
        </div>
        <p className="text-sm text-slate-400">سعر التجديد الشهري: <span className="text-slate-200 font-semibold" dir="ltr">{fmt(acc.salePrice)}</span></p>
      </section>

      {acc.qi && (
        <section className="bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 text-center">
          <h2 className="text-base font-bold text-white flex items-center justify-center gap-2"><CreditCard className="w-5 h-5 text-emerald-300" /> ادفع عبر سوبر كي</h2>
          <div>
            <p className="text-sm text-slate-400">المبلغ</p>
            <div className="flex items-center justify-center gap-2">
              <p className="text-3xl font-black text-white" dir="ltr">{fmt(toPay)}</p>
              <button type="button" onClick={() => { void copy(String(toPay), () => flash('amount')); }} className="h-9 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs flex items-center gap-1 cursor-pointer">
                <Copy className="w-3.5 h-3.5" /> {copied === 'amount' ? 'نُسخ ✓' : 'انسخ'}
              </button>
            </div>
          </div>
          {acc.qi.qrText && (
            <div className="mx-auto w-fit rounded-2xl bg-white p-3">
              <img src={qrSvgDataUrl(acc.qi.qrText)} alt="رمز QR للتحويل عبر سوبر كي" className="w-52 h-52" />
            </div>
          )}
          {acc.qi.qrText && <p className="text-sm text-slate-300">افتح تطبيق Super Qi وامسح الرمز من هاتف آخر، أو حوّل بالرقم:</p>}
          <div className="rounded-xl bg-slate-950/60 border border-slate-700 p-3 space-y-1">
            <p className="text-sm text-slate-400">رقم الاستلام</p>
            <p className="text-2xl font-bold tracking-wider font-mono text-white" dir="ltr">{acc.qi.receiveNumber}</p>
            <p className="text-sm text-slate-300">باسم: <span dir="ltr">{acc.qi.holder}</span></p>
            <button type="button" onClick={() => { void copy(acc.qi!.receiveNumber, () => flash('num')); }} className="mt-1 h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm inline-flex items-center gap-1.5 cursor-pointer">
              <Copy className="w-4 h-4" /> {copied === 'num' ? 'نُسخ ✓' : 'انسخ الرقم'}
            </button>
          </div>
          <p className="text-xs text-slate-400">اكتب اسمك في ملاحظة التحويل، ثم أرسل لنا صورة الإيصال.</p>
        </section>
      )}

      {acc.contactPhone && (
        <a href={generateWhatsAppLink(acc.contactPhone, waText)} target="_blank" rel="noreferrer"
          className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-base font-bold flex items-center justify-center gap-2">
          <MessageSquare className="w-5 h-5" /> راسلنا على واتساب
        </a>
      )}
    </>,
  );
};
