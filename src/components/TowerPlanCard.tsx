import React, { useMemo, useState } from 'react';
import { Calculator, MapPinned, RadioTower } from 'lucide-react';
import type { Expense, Lead, Subscriber, TowerPoint } from '../types/isp';
import { todayStr } from '../utils/dates';
import { formatMonthsAr } from '../utils/debt';
import { LOAD_WARN_PCT, type TowerHealth } from '../utils/dashboardStats';
import { digitsOnly } from '../utils/qiPay';
import { areaDemand, averageMargin, averageTowerCost, calcTower, MIN_UNCOVERED } from '../utils/towerPlan';

interface Props {
  leads: Lead[];
  subscribers: Subscriber[];
  towers: TowerPoint[];
  expenses: Expense[];
  health: TowerHealth[];
  money: (n: number) => string;
  onOpenLeads: () => void;
  onOpenMap: () => void;
}

const SHOWN = 5;
const link = 'h-10 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-semibold text-slate-100 cursor-pointer';

/** «أين البرج القادم؟»: مناطق الطلب خارج التغطية، الأبراج الممتلئة، وحاسبة استرجاع الكلفة (للمكتب فقط) */
export const TowerPlanCard: React.FC<Props> = ({ leads, subscribers, towers, expenses, health, money, onOpenLeads, onOpenMap }) => {
  const demand = useMemo(() => areaDemand(leads, towers), [leads, towers]);
  const avgMargin = useMemo(() => averageMargin(subscribers), [subscribers]);
  const avgCost = useMemo(() => averageTowerCost(expenses, towers, todayStr()), [expenses, towers]);
  const areas = demand.areas.filter(a => a.uncovered > 0);
  const top = areas[0];
  const ready = !!top && top.uncovered >= MIN_UNCOVERED;
  const tie = ready && areas[1]?.uncovered === top.uncovered;
  const full = health.filter(h => h.load !== null && h.load >= LOAD_WARN_PCT).sort((a, b) => b.load! - a.load!);
  const noCapacity = health.filter(h => h.load === null).length;

  const [open, setOpen] = useState(false);
  // null = لم يغيّرها المستخدم: تُعرض القيمة المقترحة من بياناتنا
  const [monthly, setMonthly] = useState<string | null>(null);
  const [margin, setMargin] = useState<string | null>(null);
  // كلفة البناء والعدد المتوقع لا نخمّنهما: الطلبات المسجلة حد أدنى وليست توقعاً
  const [build, setBuild] = useState('');
  const [subs, setSubs] = useState('');
  const v = {
    monthly: monthly ?? (avgCost ? String(avgCost) : ''),
    margin: margin ?? (avgMargin > 0 ? String(avgMargin) : ''),
  };
  const calc = calcTower({ margin: Number(v.margin), monthlyCost: Number(v.monthly), buildCost: Number(build), subscribers: Number(subs) });
  const field = (label: string, value: string, set: (s: string) => void, hint: string) => (
    <label className="block space-y-1 text-sm text-slate-300">
      <span>{label}</span>
      <input value={value ? Number(value).toLocaleString('en-US') : ''} onChange={e => set(digitsOnly(e.target.value).slice(0, 12))} inputMode="numeric" dir="ltr"
        className="w-full h-11 bg-slate-950 border border-slate-700 rounded-xl px-3 text-base text-white focus:outline-none focus:border-cyan-500" />
      <span className="block text-xs text-slate-400">{hint}</span>
    </label>
  );

  return (
    <section aria-labelledby="tower-plan-title" className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
      <div className="flex items-center gap-3">
        <span className="w-11 h-11 rounded-2xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center flex-shrink-0"><RadioTower className="w-5 h-5" /></span>
        <div>
          <h2 id="tower-plan-title" className="text-base font-bold text-white">أين البرج القادم؟</h2>
          <p className="text-sm text-slate-400">حسب من طلب الاشتراك ولا تصله تغطيتنا.</p>
        </div>
      </div>

      {areas.length === 0 ? (
        <div className="rounded-xl bg-slate-950/50 border border-slate-700 p-4 space-y-3">
          <p className="text-sm text-slate-200">لا توجد طلبات خارج التغطية مسجلة بمنطقتها بعد.</p>
          <p className="text-sm text-slate-400">كل من يسأل عن الإنترنت ولا نقدر نوصله: أضفه في «المهتمون» مع اسم منطقته، ثم اضغط «خارج التغطية». بعدها تظهر هنا المناطق الأكثر طلباً.</p>
          <button type="button" onClick={onOpenLeads} className={link}>افتح المهتمين</button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-200">
            {!ready ? `الطلبات قليلة حتى الآن. من ${MIN_UNCOVERED} طلبات في منطقة واحدة نسميها مرشحة.`
              : tie ? 'أكثر من منطقة بنفس العدد الأعلى من الطلبات، قارن بينها.'
                : <>المنطقة الأكثر طلباً خارج التغطية: <b className="text-cyan-200">{top.area}</b></>}
          </p>
          <ul className="space-y-2">
            {areas.slice(0, SHOWN).map(a => (
              <li key={a.area} className="rounded-xl bg-slate-950/50 border border-slate-700 px-3 py-2.5 space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-bold text-white">{a.area}</span>
                  <span className="text-sm text-slate-200 whitespace-nowrap">خارج التغطية: <b className="text-cyan-200">{a.uncovered}</b></span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden" aria-hidden="true"><div className="h-full rounded-full bg-cyan-500" style={{ width: `${(a.uncovered / top.uncovered) * 100}%` }} /></div>
                {(a.covered > 0 || a.nearest) && (
                  <p className="text-xs text-slate-400 flex flex-wrap gap-x-3">
                    {a.covered > 0 && <span>تصلهم التغطية وقيد المتابعة: {a.covered}</span>}
                    {a.nearest && <span>أقرب برج: {a.nearest.name} (<span dir="ltr">{a.nearest.km}</span> كم)</span>}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {areas.length > SHOWN && <p className="text-xs text-slate-400">ومناطق أخرى أقل طلباً: {areas.length - SHOWN}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onOpenLeads} className={link}>افتح المهتمين</button>
            <button type="button" onClick={onOpenMap} className={`${link} flex items-center gap-1.5`}><MapPinned className="w-4 h-4 text-cyan-300" /> افتح الخريطة</button>
          </div>
        </div>
      )}
      {demand.noAreaUncovered > 0 && <p className="text-sm text-amber-200">طلبات خارج التغطية بدون اسم منطقة: {demand.noAreaUncovered}. اكتب منطقتهم حتى تُحسب.</p>}

      {(full.length > 0 || noCapacity > 0) && (
        <div className="border-t border-slate-800 pt-3 space-y-1.5 text-sm">
          {full.length > 0 && (
            <p className="text-slate-200">أبراج شبه ممتلئة، قد تكفيها توسعة بدل برج جديد: {full.map((h, i) => (
              <React.Fragment key={h.name}>{i > 0 && '، '}<b className="text-amber-200">{h.name} ({h.load}%)</b></React.Fragment>
            ))}</p>
          )}
          {noCapacity > 0 && <p className="text-xs text-slate-400">أبراج بدون سعة مسجلة: {noCapacity}. اكتب السعة في «تعديل البرج» حتى نعرف الممتلئ منها.</p>}
        </div>
      )}

      <div className="border-t border-slate-800 pt-3 space-y-3">
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className={`${link} flex items-center gap-1.5`}>
          <Calculator className="w-4 h-4 text-cyan-300" /> {open ? 'أغلق الحاسبة' : 'احسب متى يرجّع البرج كلفته'}
        </button>
        {open && (
          <>
            <div className="grid sm:grid-cols-2 gap-3">
              {field('كلفة البناء والأجهزة', build, setBuild, 'مرة واحدة: البرج والسكترات والبطاريات والتركيب.')}
              {field('المصروف الشهري للبرج', v.monthly, setMonthly, avgCost && monthly === null ? 'تقدير: متوسط أبراجنا في الأشهر الماضية. عدّله إذا لزم.' : 'إيجار ومولد وصيانة.')}
              {field('المشتركون المتوقعون', subs, setSubs, top ? `الطلبات المسجلة في ${top.area} حتى الآن: ${top.uncovered}.` : 'كم مشتركاً تتوقع على هذا البرج.')}
              {field('ربح المشترك الواحد شهرياً', v.margin, setMargin, margin === null && avgMargin > 0 ? 'متوسط مشتركينا: سعر البيع ناقص الجملة.' : 'سعر البيع ناقص الجملة.')}
            </div>
            <div className="rounded-xl bg-slate-950/50 border border-slate-700 p-4 space-y-2 text-sm text-slate-200" aria-live="polite">
              {calc.breakEven === null ? <p>اكتب ربح المشترك الواحد حتى نحسب.</p> : !Number(v.monthly) ? <p>اكتب المصروف الشهري للبرج حتى نحسب.</p> : (
                <>
                  <p>أقل عدد مشتركين يغطي المصروف الشهري: <b className="text-cyan-200">{calc.breakEven}</b></p>
                  {Number(subs) > 0 && (
                    <p>{calc.monthlyProfit >= 0 ? 'الربح الشهري المتوقع' : 'خسارة شهرية متوقعة'}: <b className={calc.monthlyProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{money(Math.abs(calc.monthlyProfit))}</b></p>
                  )}
                  {Number(subs) > 0 && (
                    calc.paybackMonths !== null ? <p>يرجّع كلفته بعد: <b className="text-cyan-200">{formatMonthsAr(calc.paybackMonths)}</b></p>
                      : calc.monthlyProfit <= 0 ? <p className="text-amber-200">بهذا العدد لا يرجّع البرج كلفته.</p>
                        : <p className="text-slate-400">اكتب كلفة البناء حتى نحسب متى ترجع.</p>
                  )}
                  {Number(subs) > 0 && <p className="text-xs text-slate-400">حساب تقريبي يفترض أن هذا العدد مشترك من أول شهر.</p>}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
};
