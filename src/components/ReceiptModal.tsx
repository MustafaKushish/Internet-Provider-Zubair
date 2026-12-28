import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Printer, Settings2, Wifi } from 'lucide-react';
import { notify } from './ui/Dialogs';
import { useEscapeKey } from './ui/useEscapeKey';
import { CREDIT_LABEL, DEVELOPER } from './PoweredBy';
import { BackButton } from './ui/BackButton';
import type { PaymentRecord, Subscriber, SystemSettings } from '../types/isp';
import { todayStr } from '../utils/dates';
import { buildReceipt, type ReceiptData } from '../utils/receipt';
import { digitsOnly, qiPayReady, qiQrSrc } from '../utils/qiPay';
import { qrSvgDataUrl } from '../utils/qrCode';
import {
  collectThermalCss, copiesAr, copyLabels, desktopBridge, isPrivateIPv4, loadPrinterPrefs, paperDots,
  receiptHtmlDocument, savePrinterPrefs, type DesktopPrinter, type Paper, type PrinterPrefs,
} from '../utils/printer';

interface ReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  subscriber: Subscriber | null;
  settings: SystemSettings;
  /** سجل الدفعة (المصدر الأساسي: المبلغ والطريقة والعرض والمتبقي) */
  payment?: PaymentRecord;
  customAmount?: number;
}

// الغلاف يضمن استدعاء الـ hooks دائماً بنفس الترتيب (قواعد React)
export const ReceiptModal: React.FC<ReceiptModalProps> = (props) =>
  props.isOpen && props.subscriber ? <ReceiptModalInner {...props} subscriber={props.subscriber} /> : null;

const ReceiptModalInner: React.FC<ReceiptModalProps & { subscriber: Subscriber }> = ({ onClose, subscriber, settings, payment, customAmount }) => {
  useEscapeKey(onClose);
  const desktop = desktopBridge();
  const [prefs, setPrefs] = useState<PrinterPrefs>(loadPrinterPrefs);
  const [busy, setBusy] = useState(false);
  const [showSetup, setShowSetup] = useState(() => !!desktop && prefs.mode === 'network' && !prefs.host);
  const [printers, setPrinters] = useState<DesktopPrinter[]>([]);
  const printRef = useRef<HTMLDivElement>(null);
  const setPref = (p: Partial<PrinterPrefs>) => setPrefs(prev => {
    const next = { ...prev, ...p };
    savePrinterPrefs(next);
    return next;
  });
  useEffect(() => {
    if (desktop) desktop.listPrinters().then(setPrinters).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const data = useMemo(
    () => buildReceipt(subscriber, payment, settings, { today: todayStr(), customAmount, showAds: prefs.ads }),
    [subscriber, payment, settings, customAmount, prefs.ads],
  );
  const labels = copyLabels(prefs.copies);
  const hostOk = isPrivateIPv4(prefs.host);

  /** نافذة الطباعة في المتصفح: كل النسخ في مهمة واحدة، كل نسخة على صفحة (قص بينها) */
  const withPrintPage = async (run: () => Promise<void> | void) => {
    const style = document.createElement('style');
    style.textContent = `@page { size: ${prefs.paper}mm auto; margin: 0; }`;
    document.head.appendChild(style);
    document.body.classList.add('receipt-printing');
    const done = () => { document.body.classList.remove('receipt-printing'); style.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    try { await run(); } finally { if (desktop) done(); }
  };

  const handlePrint = async () => {
    if (busy) return;
    if (!desktop) { void withPrintPage(() => window.print()); return; }
    setBusy(true);
    try {
      let res;
      if (prefs.mode === 'network') {
        if (!hostOk) { setShowSetup(true); notify('اكتب عنوان IP للطابعة أولاً (مثل 192.168.1.100).', 'warning'); return; }
        const css = collectThermalCss();
        const htmls = Array.from(printRef.current?.querySelectorAll<HTMLElement>('.thermal') || []).map(el => receiptHtmlDocument(el.outerHTML, css));
        res = await desktop.printNetwork({ host: prefs.host, port: prefs.port, widthDots: paperDots(prefs.paper), htmls });
      } else {
        await withPrintPage(async () => { res = await desktop.printWindows({ deviceName: prefs.printerName || undefined }); });
      }
      if (res?.ok) notify(`تم إرسال ${copiesAr(prefs.copies)} إلى الطابعة.`, 'success');
      else notify(res?.error || 'تعذرت الطباعة.', 'error');
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => () => document.body.classList.remove('receipt-printing'), []);

  const chip = (on: boolean) => `h-10 px-3 rounded-xl text-sm font-semibold cursor-pointer ${on ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`;
  const where = !desktop ? 'نافذة الطباعة'
    : prefs.mode === 'network' ? (hostOk ? `طابعة الشبكة ${prefs.host}` : 'طابعة الشبكة (لم تُضبط)')
    : (prefs.printerName || 'طابعة ويندوز الافتراضية');

  return (
    <div className="app-overlay fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="طباعة بون القبض" className="bg-slate-900 rounded-2xl w-full max-w-md overflow-hidden my-4" onClick={e => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white">بون القبض</h2>
          <BackButton onClick={onClose} />
        </div>

        <div className="px-4 py-3 border-b border-slate-700 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-400 w-20">عرض الورق</span>
            <button type="button" onClick={() => setPref({ paper: 80 })} className={chip(prefs.paper === 80)} aria-pressed={prefs.paper === 80}>80 مم</button>
            <button type="button" onClick={() => setPref({ paper: 58 })} className={chip(prefs.paper === 58)} aria-pressed={prefs.paper === 58}>58 مم</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-400 w-20">عدد النسخ</span>
            {([1, 2, 3] as const).map(n => (
              <button key={n} type="button" onClick={() => setPref({ copies: n })} className={chip(prefs.copies === n)} aria-pressed={prefs.copies === n}>{n}</button>
            ))}
            <label className="ms-auto flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
              <input type="checkbox" checked={prefs.ads} onChange={e => setPref({ ads: e.target.checked })} className="w-4 h-4 accent-cyan-500" />
              العروض والإعلان
            </label>
          </div>
          <button type="button" onClick={() => setShowSetup(v => !v)} aria-expanded={showSetup} className="w-full flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-sm text-slate-200 cursor-pointer">
            <Settings2 className="w-4 h-4 text-cyan-300" />
            <span className="flex-1 text-right">الطابعة: <span className="font-semibold">{where}</span></span>
            <span className="text-xs text-slate-400">{showSetup ? 'إخفاء' : 'ضبط'}</span>
          </button>
          {showSetup && (
            desktop ? (
              <div className="rounded-xl border border-slate-700 p-3 space-y-3">
                <div className="flex gap-2">
                  <button type="button" onClick={() => setPref({ mode: 'network' })} className={`flex-1 ${chip(prefs.mode === 'network')}`} aria-pressed={prefs.mode === 'network'}>طابعة شبكة (IP)</button>
                  <button type="button" onClick={() => setPref({ mode: 'windows' })} className={`flex-1 ${chip(prefs.mode === 'windows')}`} aria-pressed={prefs.mode === 'windows'}>طابعة ويندوز</button>
                </div>
                {prefs.mode === 'network' ? (
                  <>
                    <div className="grid grid-cols-[1fr_6rem] gap-2">
                      <label className="text-xs text-slate-300 space-y-1">
                        <span className="block">عنوان IP للطابعة</span>
                        <input
                          value={prefs.host}
                          onChange={e => setPref({ host: e.target.value.trim() })}
                          inputMode="decimal" dir="ltr" placeholder="192.168.1.100"
                          autoCapitalize="none" autoCorrect="off" spellCheck={false}
                          className={`w-full h-11 rounded-xl bg-slate-950 border px-3 text-base text-white font-mono focus:outline-none focus:border-cyan-500 ${prefs.host && !hostOk ? 'border-rose-500' : 'border-slate-700'}`}
                        />
                      </label>
                      <label className="text-xs text-slate-300 space-y-1">
                        <span className="block">المنفذ</span>
                        <input
                          value={prefs.port}
                          onChange={e => setPref({ port: Math.min(65535, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 9100)) })}
                          inputMode="numeric" dir="ltr"
                          className="w-full h-11 rounded-xl bg-slate-950 border border-slate-700 px-3 text-base text-white font-mono focus:outline-none focus:border-cyan-500"
                        />
                      </label>
                    </div>
                    {prefs.host && !hostOk && <p className="text-xs text-rose-300">اكتب عنوان شبكة محلية، مثل 192.168.1.100.</p>}
                    <p className="text-xs text-slate-400 leading-relaxed">
                      لمعرفة العنوان: أطفئ طابعة Xprinter، اضغط زر FEED مطولاً وشغّلها، فتطبع ورقة إعدادات فيها <span dir="ltr">IP Address</span>.
                      الحاسوب والطابعة يجب أن يكونا على نفس الراوتر. المنفذ عادة 9100.
                    </p>
                  </>
                ) : (
                  <label className="block text-xs text-slate-300 space-y-1">
                    <span className="block">الطابعة</span>
                    <select value={prefs.printerName} onChange={e => setPref({ printerName: e.target.value })} className="w-full h-11 rounded-xl bg-slate-950 border border-slate-700 px-3 text-base text-white">
                      <option value="">الطابعة الافتراضية في ويندوز</option>
                      {printers.map(p => <option key={p.name} value={p.name}>{p.displayName}{p.isDefault ? ' (الافتراضية)' : ''}</option>)}
                    </select>
                    <span className="block text-slate-400 pt-1">الطابعة يجب أن تكون مثبتة في ويندوز مع تعريفها (Driver). اضبط ورقها على 80 مم مع القص التلقائي.</span>
                  </label>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-amber-800/70 bg-amber-950/30 p-3 text-xs text-amber-100 leading-relaxed">
                المتصفح لا يسمح بالطباعة بدون نافذة. للطباعة المباشرة على طابعة Xprinter عبر الشبكة بضغطة واحدة استخدم
                <span className="font-bold"> تطبيق ويندوز «أولاد كشيش»</span> (من صفحة الإصدارات). من المتصفح تُطبع كل النسخ معاً في نافذة طباعة واحدة.
              </div>
            )
          )}
        </div>

        {/* معاينة بحجم الورق الحقيقي (النسخة الأولى) */}
        <div className="bg-slate-950 px-3 py-6 flex justify-center overflow-x-auto">
          <div className="receipt-paper-preview">
            <ThermalReceipt data={data} settings={settings} paper={prefs.paper} copyLabel={labels[0]} />
          </div>
        </div>

        <div className="p-3 border-t border-slate-700">
          <button type="button" onClick={() => { void handlePrint(); }} disabled={busy} className="w-full h-12 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-base font-bold flex items-center justify-center gap-2 cursor-pointer">
            {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Printer className="w-5 h-5" />}
            {busy ? 'جارٍ الطباعة…' : `اطبع ${copiesAr(prefs.copies)}`}
          </button>
          {!desktop && <p className="text-xs text-slate-400 text-center mt-2">في نافذة الطباعة اختر الطابعة الحرارية، وأوقف «الرأس والتذييل» إن ظهرا.</p>}
        </div>
      </div>

      {/* نسخ الطباعة: خارج النافذة حتى لا يُطبع غيرها، كل نسخة على صفحة */}
      {createPortal(
        <div className="receipt-print" dir="rtl" ref={printRef}>
          {labels.map((label, i) => <ThermalReceipt key={i} data={data} settings={settings} paper={prefs.paper} copyLabel={label} />)}
        </div>,
        document.body,
      )}
    </div>
  );
};

const Row: React.FC<{ label: string; children: React.ReactNode; strong?: boolean; ltr?: boolean }> = ({ label, children, strong, ltr }) => (
  <div className={`thermal-row ${strong ? 'thermal-strong' : ''}`}>
    <span>{label}</span>
    <span dir={ltr ? 'ltr' : undefined} className="thermal-val">{children}</span>
  </div>
);

/** البون نفسه: أسود على أبيض، خطوط عريضة، فواصل متقطعة (مناسب للطابعات الحرارية) */
export const ThermalReceipt: React.FC<{ data: ReceiptData; settings: SystemSettings; paper: Paper; copyLabel?: string }> = ({ data: d, settings, paper, copyLabel }) => (
  <div className={`thermal ${paper === 58 ? 'thermal-58' : 'thermal-80'}`}>
    {copyLabel && <div className="thermal-copy">{copyLabel}</div>}
    <div className="thermal-center">
      <div className="thermal-logo"><Wifi /></div>
      <div className="thermal-brand">{settings.ispName}</div>
      <div className="thermal-sub">خدمات الإنترنت اللاسلكي</div>
      {settings.address && <div className="thermal-sub">{settings.address}</div>}
      {settings.contactPhone && <div className="thermal-sub">هاتف وواتساب: <span dir="ltr" className="thermal-num">{settings.contactPhone}</span></div>}
    </div>

    <div className="thermal-title">وصل قبض</div>
    <Row label="رقم الوصل" ltr><span className="thermal-num">{d.number}</span></Row>
    <Row label="التاريخ" ltr><span className="thermal-num">{d.date} {d.time}</span></Row>

    <hr className="thermal-hr" />
    <Row label="المشترك">{d.customer.name}</Row>
    {d.customer.tower && <Row label="البرج">{d.customer.tower}</Row>}

    <hr className="thermal-hr" />
    <Row label="البيان" strong>{d.purpose}</Row>
    <Row label="الباقة">{d.plan}{d.provider ? ` • ${d.provider}` : ''}</Row>
    <Row label="سعر الشهر">{d.unitPrice}</Row>
    {d.months && <Row label="المدة">{d.months}</Row>}
    {d.freeMonths && <Row label="أشهر مجانية (هدية)">{d.freeMonths}</Row>}
    {d.bonusDays && <Row label="أيام مكافأة الدعوة">{d.bonusDays}</Row>}
    {d.promoName && <Row label="العرض">{d.promoName}</Row>}
    {d.discount && <Row label="قيمة الخصم">{d.discount}</Row>}
    {d.extraCharge && <Row label={d.extraChargeNote ? `إضافي: ${d.extraChargeNote}` : 'مبلغ إضافي'}>{d.extraCharge}</Row>}

    <div className="thermal-total">
      <span>المبلغ المستلم</span>
      <span className="thermal-num">{d.paid}</span>
    </div>
    {d.method && <Row label="طريقة الدفع">{d.method}</Row>}
    <Row label="المتبقي بذمتك" strong>{d.remainingText}</Row>
    <Row label="صالح لغاية" strong ltr><span className="thermal-num">{d.validUntil}</span></Row>
    {d.collectedBy && <Row label="المستلم">{d.collectedBy}</Row>}
    {d.notes && <div className="thermal-note">ملاحظة: {d.notes}</div>}

    <div className="thermal-box">
      جدّد قبل <span dir="ltr" className="thermal-num">{d.validUntil}</span> لتبقى متصلاً بلا انقطاع.
      {settings.contactPhone && <> للتجديد والدعم الفني راسلنا على واتساب.</>}
    </div>

    {qiPayReady(settings) && (
      <div className="thermal-qi">
        <div className="thermal-ad-head">ادفع بكي كارد</div>
        {qiQrSrc(settings.qiPay, qrSvgDataUrl) && <img className="thermal-qr" src={qiQrSrc(settings.qiPay, qrSvgDataUrl)} alt="" />}
        <div className="thermal-sub">{qiQrSrc(settings.qiPay, qrSvgDataUrl) ? 'امسح الرمز بتطبيق Super Qi أو حوّل إلى رقم الاستلام:' : 'حوّل عبر Super Qi إلى رقم الاستلام:'}</div>
        <div className="thermal-card" dir="ltr">{digitsOnly(settings.qiPay.receiveNumber)}</div>
        <div className="thermal-sub">باسم: <span dir="ltr">{settings.qiPay.holder}</span></div>
        <div className="thermal-sub">اكتب اسمك في ملاحظة التحويل</div>
      </div>
    )}

    {d.ads.length > 0 && (
      <>
        <div className="thermal-ad-head">★ عروضنا لك ★</div>
        <ul className="thermal-ads">
          {d.ads.map(a => <li key={a}>{a}</li>)}
        </ul>
      </>
    )}

    <hr className="thermal-hr" />
    <div className="thermal-center thermal-foot">
      {settings.whatsappFooter && <div>{settings.whatsappFooter}</div>}
      <div className="thermal-strong">شكراً لثقتكم بنا</div>
    </div>
    <div className="thermal-keep">هذا الوصل هو الإثبات الوحيد لدفعك،<br />يُرجى الاحتفاظ به.</div>
    <div className="thermal-credit">{CREDIT_LABEL} <span dir="ltr">{DEVELOPER.name} · {DEVELOPER.host}</span></div>
    <div className="thermal-cut" aria-hidden="true">✂ - - - - - - - - - - - - - -</div>
  </div>
);
