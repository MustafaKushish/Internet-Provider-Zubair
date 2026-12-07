import React, { useContext, useMemo, useState } from 'react';
import {
  ResponsiveContainer, ComposedChart, BarChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts';
import { Expense, Lead, PaymentRecord, StaffUser, Subscriber, SupportTicket, SystemSettings, TowerPoint } from '../../types/isp';
import { formatCurrency, getDaysRemaining, getPaymentCost } from '../../utils/storage';
import { expensesInMonth, sumAmounts, PAYMENT_METHOD_LABELS } from '../../utils/expenses';
import { importedIds, LOST_AFTER_DAYS, lastMonthKeys, subscriberMovement } from '../../utils/growth';
import { costBreakdown, customerValue, debtAging, LOAD_WARN_PCT, marketingExpenses, marketingStats, recentlyLapsed, towerHealth } from '../../utils/dashboardStats';
import { EMPTY_LAYOUT, loadLayout, moveCard, orderedIds, saveLayout, toggleHidden, type DashLayout } from '../../utils/dashboardLayout';
import { useTowerUptime } from '../../hooks/useTowerUptime';
import { feedbackStats } from '../../utils/feedback';
import { formatMonthsAr } from '../../utils/debt';
import { NO_TOWER_LABEL, normTower } from '../../utils/towers';
import { addMonthsToDateStr, diffDays, todayStr } from '../../utils/dates';
import {
  ArrowUpRight, ArrowDownRight, Minus, Target, TrendingUp, CalendarRange, Users, Layers, Wallet, UserCheck, Wrench, Table2, BarChart3, Pencil, Check,
  Megaphone, Star, Hourglass, Send, ChevronLeft, Gem, PieChart, RadioTower, SlidersHorizontal, ArrowUp, ArrowDown, Eye, EyeOff, RotateCcw,
} from 'lucide-react';

/*
 * لوحة التحليلات (تُحمَّل عند الحاجة لأنها تستخدم مكتبة الرسوم).
 * الألوان: لوحة فئوية مُتحقق منها على الخلفية الداكنة (#0f172a) — أزرق، برتقالي، أخضر مائي، أصفر —
 * وألوان الحالة (أخضر/كهرماني/أحمر) محجوزة للحالة فقط وتظهر دائماً مع نص.
 */
const SERIES = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300'];
const GRID = '#1e293b';
const AXIS = '#64748b';
const MONTHS_AR = ['ك2', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'ت1', 'ت2', 'ك1'];

interface Props {
  subscribers: Subscriber[];
  payments: PaymentRecord[];
  expenses: Expense[];
  tickets: SupportTicket[];
  settings: SystemSettings;
  currentUser: StaffUser;
  onSetTarget?: (target: number) => void;
  leads?: Lead[];
  /** يفتح حملة واتساب لفئة (مثلاً المنقطعون) */
  onOpenCampaign?: (segment: 'lost') => void;
  onOpenDebts?: () => void;
  /** المدير فقط: كلفة الإعلانات لشهر YYYY-MM */
  onSetAdSpend?: (month: string, amount: number) => void;
  towers?: TowerPoint[];
  onOpenTowers?: () => void;
}

/** البطاقات القابلة للإخفاء والترتيب (kpi و target تبقيان أعلى اللوحة: إخفاء فقط) */
const CARDS: Array<[string, string]> = [
  ['kpi', 'مؤشرات الشهر والمقارنة'], ['target', 'هدف التحصيل الشهري'],
  ['growth', 'نمو الشبكة'], ['aging', 'عمر الديون'], ['marketing', 'نتيجة التسويق'], ['value', 'قيمة المشترك'], ['satisfaction', 'رضا المشتركين'],
  ['costs', 'أين يذهب المال'], ['towers', 'الأبراج: الحمل والتوفر'], ['trend', 'التحصيل وصافي الربح'], ['forecast', 'التجديدات المتوقعة'],
  ['status', 'حالة المشتركين'], ['plans', 'الباقات والمزودون'], ['methods', 'طرق الدفع'], ['staff', 'تحصيل الموظفين'], ['tickets', 'الدعم الفني'],
];
const TOP_CARDS = ['kpi', 'target'];
const GRID_IDS = CARDS.map(c => c[0]).filter(id => !TOP_CARDS.includes(id));
const LayoutCtx = React.createContext<{ hidden: string[]; order: string[] }>({ hidden: [], order: [] });

const compact = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${(n / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1)}M`;
  if (a >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(Math.round(n));
};

const monthKey = (d: string) => (d || '').slice(0, 7);
const dayOf = (d: string) => Number((d || '').slice(8, 10)) || 0;

function Delta({ now, prev, money, fmt }: { now: number; prev: number; money?: boolean; fmt: (n: number) => string }) {
  const diff = now - prev;
  const pct = prev ? Math.round((diff / Math.abs(prev)) * 100) : null;
  const up = diff > 0;
  const Icon = diff === 0 ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${diff === 0 ? 'text-slate-400' : up ? 'text-emerald-400' : 'text-rose-400'}`}>
      <Icon className="w-3.5 h-3.5" />
      {diff === 0 ? 'بلا تغيير' : `${up ? '+' : ''}${money ? fmt(diff) : diff}${pct !== null ? ` (${up ? '+' : ''}${pct}%)` : ''}`}
    </span>
  );
}

const Card: React.FC<{ cid?: string; title: string; icon: React.ReactNode; sub?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }> = ({ cid, title, icon, sub, right, children, className = '' }) => {
  const layout = useContext(LayoutCtx);
  if (cid && layout.hidden.includes(cid)) return null;
  const order = cid ? layout.order.indexOf(cid) : -1;
  return (
  <section className={`bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-xl min-w-0 ${className}`} style={order >= 0 ? { order } : undefined}>
    <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
      <div>
        <h3 className="text-sm font-bold text-white flex items-center gap-2">{icon}{title}</h3>
        {sub && <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p>}
      </div>
      {right}
    </div>
    {children}
  </section>
  );
};

const tooltipStyle = { background: '#020617', border: '1px solid #334155', borderRadius: 12, fontSize: 12, color: '#e2e8f0' };

export const DashboardInsights: React.FC<Props> = ({ subscribers, payments, expenses, tickets, settings, currentUser, onSetTarget, leads = [], onOpenCampaign, onOpenDebts, onSetAdSpend, towers = [], onOpenTowers }) => {
  const fmt = (n: number) => formatCurrency(Math.round(n), settings.currency);
  const today = todayStr();
  const thisMonth = today.slice(0, 7);
  const lastMonth = addMonthsToDateStr(`${thisMonth}-01`, -1).slice(0, 7);
  const dayNow = dayOf(today);
  const daysInMonth = new Date(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)), 0).getDate();
  const [tables, setTables] = useState<Record<string, boolean>>({});
  const toggleTable = (k: string) => setTables(t => ({ ...t, [k]: !t[k] }));
  const [editTarget, setEditTarget] = useState(false);
  const [targetDraft, setTargetDraft] = useState('');
  /** فترة المقارنة: الشهر الحالي حتى اليوم، أو الشهر الماضي كاملاً */
  const [period, setPeriod] = useState<'mtd' | 'last'>('mtd');
  const [editSpend, setEditSpend] = useState(false);
  const [spendDraft, setSpendDraft] = useState('');
  // ترتيب البطاقات وإخفاؤها: لكل مستخدم على هذا الجهاز
  const [layout, setLayoutRaw] = useState<DashLayout>(() => loadLayout(currentUser.username));
  const setLayout = (l: DashLayout) => { setLayoutRaw(l); saveLayout(currentUser.username, l); };
  const [customize, setCustomize] = useState(false);
  const gridOrder = orderedIds(GRID_IDS, layout);
  const layoutCtx = useMemo(() => ({ hidden: layout.hidden, order: gridOrder }), [layout.hidden, gridOrder.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const outageLog = useTowerUptime(towers.some(t => !!t.monitorHost));

  // ---------- مؤشرات الشهر حتى اليوم مقارنة بنفس الفترة من الشهر الماضي ----------
  const kpi = useMemo(() => {
    const imported = importedIds(subscribers);
    const upTo = (month: string, day: number) => payments.filter(p => monthKey(p.date) === month && dayOf(p.date) <= day);
    const calc = (month: string, day: number) => {
      const list = upTo(month, day);
      const collected = sumAmounts(list);
      const cost = list.reduce((a, p) => a + getPaymentCost(p, subscribers), 0);
      const exp = sumAmounts(expensesInMonth(expenses, month).filter(e => dayOf(e.date) <= day));
      const payers = new Set(list.map(p => p.subscriberId)).size;
      return {
        collected,
        net: collected - cost - exp,
        renewals: list.filter(p => p.paymentType === 'renewal' || p.paymentType === 'initial').length,
        fresh: subscribers.filter(s => !imported.has(s.id) && monthKey(s.createdAt) === month && dayOf(s.createdAt) <= day).length,
        arpu: payers ? collected / payers : 0,
        receipts: list.length,
      };
    };
    if (period === 'last') return { now: calc(lastMonth, 31), prev: calc(addMonthsToDateStr(`${lastMonth}-01`, -1).slice(0, 7), 31) };
    return { now: calc(thisMonth, dayNow), prev: calc(lastMonth, dayNow) };
  }, [payments, subscribers, expenses, thisMonth, lastMonth, dayNow, period]);

  // ---------- النمو: الجدد مقابل المفقودين (6 أشهر) ----------
  const movement = useMemo(() => subscriberMovement(subscribers, payments, lastMonthKeys(6, today), today)
    .map(m => ({ ...m, label: `${MONTHS_AR[Number(m.month.slice(5, 7)) - 1]}`, gained: m.newCount + m.returnedCount, lostNeg: -m.lostCount })), [subscribers, payments, today]);
  const lapsed = useMemo(() => recentlyLapsed(subscribers, today), [subscribers, today]);
  const lostTotal = useMemo(() => subscribers.filter(s => s.status !== 'suspended' && !!s.expiryDate && diffDays(s.expiryDate, today) > LOST_AFTER_DAYS).length, [subscribers, today]);
  const lastFull = movement[movement.length - 2];
  const growth6 = movement.reduce((a, m) => a + m.net, 0);

  // ---------- عمر الديون ----------
  const aging = useMemo(() => debtAging(subscribers, today), [subscribers, today]);

  // ---------- نتيجة التسويق هذا الشهر ----------
  const manualSpend = settings.adSpend?.[thisMonth] || 0;
  // بدون إدخال يدوي: مصاريف «تسويق وإعلان» المسجلة في الصندوق
  const spendThisMonth = manualSpend || marketingExpenses(expenses, thisMonth);
  const mkt = useMemo(() => marketingStats(subscribers, leads, thisMonth, spendThisMonth), [subscribers, leads, thisMonth, spendThisMonth]);

  // ---------- قيمة المشترك، المصاريف، الأبراج ----------
  const value = useMemo(() => customerValue(subscribers, movement), [subscribers, movement]);
  const costs = useMemo(() => costBreakdown(expenses, payments, subscribers, thisMonth), [expenses, payments, subscribers, thisMonth]);
  const health = useMemo(() => towerHealth(subscribers, towers, outageLog, Date.now()), [subscribers, towers, outageLog]);
  const sat = useMemo(() => feedbackStats(subscribers, tickets, addMonthsToDateStr(todayStr(), -3)), [subscribers, tickets]);
  const loaded = health.filter(h => h.load !== null).sort((a, b) => b.load! - a.load!);
  const overloaded = loaded.filter(h => h.load! >= LOAD_WARN_PCT);
  const monitoredUp = health.filter(h => h.uptime !== null);
  const avgUptime = monitoredUp.length ? Math.round(monitoredUp.reduce((a, h) => a + h.uptime!, 0) / monitoredUp.length * 10) / 10 : null;
  const providerRows = useMemo(() => {
    const m = new Map<string, number>();
    subscribers.forEach(s => { const k = s.upstreamProvider || 'غير محدد'; m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [subscribers]);

  // ---------- هدف الشهر ----------
  const expectedMonthly = subscribers.filter(s => s.status !== 'suspended').reduce((a, s) => a + (s.pendingPrice?.salePrice ?? s.salePrice ?? 0), 0);
  const target = settings.monthlyTarget || expectedMonthly;
  const collectedMonth = sumAmounts(payments.filter(p => monthKey(p.date) === thisMonth));
  const projection = dayNow ? Math.round((collectedMonth / dayNow) * daysInMonth) : 0;
  const pct = target ? Math.min(100, Math.round((collectedMonth / target) * 100)) : 0;
  const pacePct = Math.round((dayNow / daysInMonth) * 100);

  // ---------- اتجاه 12 شهراً ----------
  const trend = useMemo(() => {
    const out = [];
    for (let i = 11; i >= 0; i--) {
      const m = addMonthsToDateStr(`${thisMonth}-01`, -i).slice(0, 7);
      const list = payments.filter(p => monthKey(p.date) === m);
      const collected = sumAmounts(list);
      const cost = list.reduce((a, p) => a + getPaymentCost(p, subscribers), 0);
      const exp = sumAmounts(expensesInMonth(expenses, m));
      out.push({ m, label: `${MONTHS_AR[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`, collected, net: collected - cost - exp, receipts: list.length });
    }
    return out;
  }, [payments, subscribers, expenses, thisMonth]);
  const hasTrend = trend.some(t => t.collected > 0);

  // ---------- توقع التحصيل 30 يوماً ----------
  const forecast = useMemo(() => {
    const days = Array.from({ length: 30 }, (_, i) => {
      const d = new Date(`${today}T12:00:00`);
      d.setDate(d.getDate() + i);
      return { i, date: d.toISOString().slice(0, 10), label: `${d.getDate()}/${d.getMonth() + 1}`, amount: 0, count: 0 };
    });
    subscribers.forEach(s => {
      const left = getDaysRemaining(s.expiryDate);
      if (left < 0 || left >= 30 || s.status === 'suspended') return;
      days[left].amount += s.pendingPrice?.salePrice ?? s.salePrice ?? 0;
      days[left].count++;
    });
    return days;
  }, [subscribers, today]);
  const forecastTotal = forecast.reduce((a, d) => a + d.amount, 0);
  const forecastCount = forecast.reduce((a, d) => a + d.count, 0);
  const weeks = [0, 7, 14, 21].map(start => {
    const slice = forecast.slice(start, start === 21 ? 30 : start + 7);
    return { label: start === 0 ? 'هذا الأسبوع' : `بعد ${start / 7} أسبوع`, amount: slice.reduce((a, d) => a + d.amount, 0), count: slice.reduce((a, d) => a + d.count, 0) };
  });

  // ---------- الحالة ----------
  const statusRows = [
    { key: 'active', label: 'نشط', cls: 'bg-emerald-500', n: subscribers.filter(s => s.status === 'active').length },
    { key: 'soon', label: 'ينتهي قريباً', cls: 'bg-amber-500', n: subscribers.filter(s => s.status === 'expiring_soon').length },
    { key: 'expired', label: 'منتهٍ', cls: 'bg-rose-500', n: subscribers.filter(s => s.status === 'expired').length },
    { key: 'suspended', label: 'موقوف', cls: 'bg-slate-500', n: subscribers.filter(s => s.status === 'suspended').length },
  ].filter(r => r.n > 0);
  const statusTotal = statusRows.reduce((a, r) => a + r.n, 0) || 1;

  // ---------- الباقات ----------
  const planRows = useMemo(() => {
    const m = new Map<string, { plan: string; n: number; revenue: number; profit: number }>();
    subscribers.forEach(s => {
      const r = m.get(s.planName) || { plan: s.planName, n: 0, revenue: 0, profit: 0 };
      r.n++;
      r.revenue += s.salePrice || 0;
      r.profit += (s.salePrice || 0) - (s.costPrice || 0);
      m.set(s.planName, r);
    });
    return [...m.values()].sort((a, b) => b.revenue - a.revenue);
  }, [subscribers]);
  const maxPlanRevenue = Math.max(1, ...planRows.map(r => r.revenue));

  // ---------- طرق الدفع والموظفون هذا الشهر ----------
  const monthPayments = payments.filter(p => monthKey(p.date) === thisMonth);
  const methods = ['cash', 'zain_cash', 'qi_card', 'transfer'].map((k, i) => ({ k, label: PAYMENT_METHOD_LABELS[k], color: SERIES[i], v: sumAmounts(monthPayments.filter(p => p.paymentMethod === k)) })).filter(x => x.v > 0);
  const methodsTotal = methods.reduce((a, x) => a + x.v, 0) || 1;
  const staff = useMemo(() => {
    const m = new Map<string, { name: string; amount: number; receipts: number }>();
    monthPayments.forEach(p => {
      const name = p.collectedBy || 'غير محدد';
      const r = m.get(name) || { name, amount: 0, receipts: 0 };
      r.amount += p.amount || 0;
      r.receipts++;
      m.set(name, r);
    });
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  }, [monthPayments]);
  const maxStaff = Math.max(1, ...staff.map(s => s.amount));

  // ---------- البلاغات ----------
  const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const recentTickets = tickets.filter(t => (t.createdAt || '') >= since30);
  const openTickets = tickets.filter(t => t.status === 'open' || t.status === 'in_progress');
  const resolved = recentTickets.filter(t => t.resolvedAt && t.createdAt);
  const avgDays = resolved.length
    ? Math.round(resolved.reduce((a, t) => a + Math.max(0, (new Date(t.resolvedAt!).getTime() - new Date(t.createdAt).getTime()) / 86_400_000), 0) / resolved.length * 10) / 10
    : null;
  const openByTower = Object.entries(openTickets.reduce<Record<string, number>>((acc, t) => {
    const k = normTower(t.towerName) || NO_TOWER_LABEL;
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {})).sort((a, b) => b[1] - a[1]);

  const tableBtn = (k: string) => (
    <button type="button" onClick={() => toggleTable(k)} aria-pressed={!!tables[k]}
      className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px] flex items-center gap-1 cursor-pointer">
      {tables[k] ? <BarChart3 className="w-3.5 h-3.5" /> : <Table2 className="w-3.5 h-3.5" />}{tables[k] ? 'رسم' : 'جدول'}
    </button>
  );

  const tiles = [
    { label: period === 'mtd' ? 'المقبوض هذا الشهر' : 'المقبوض', now: kpi.now.collected, prev: kpi.prev.collected, money: true },
    { label: 'صافي الربح الحقيقي', now: kpi.now.net, prev: kpi.prev.net, money: true },
    { label: 'تجديدات واشتراكات', now: kpi.now.renewals, prev: kpi.prev.renewals },
    { label: 'مشتركون جدد', now: kpi.now.fresh, prev: kpi.prev.fresh },
    { label: 'متوسط دفع المشترك', now: kpi.now.arpu, prev: kpi.prev.arpu, money: true },
    { label: 'عدد الوصولات', now: kpi.now.receipts, prev: kpi.prev.receipts },
  ];

  return (
    <LayoutCtx.Provider value={layoutCtx}>
    <div className="space-y-4" style={{ fontVariantNumeric: 'tabular-nums' }}>
      {/* تخصيص اللوحة */}
      <div className="flex justify-end -mb-2">
        <button type="button" onClick={() => setCustomize(c => !c)} aria-expanded={customize}
          className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-xs flex items-center gap-1.5 cursor-pointer hover:bg-slate-700">
          <SlidersHorizontal className="w-4 h-4" /> {customize ? 'أغلق التخصيص' : 'خصّص اللوحة'}
        </button>
      </div>
      {customize && (
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4" aria-label="تخصيص اللوحة">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-white">اختر البطاقات وترتيبها</h3>
              <p className="text-[11px] text-slate-500">يُحفظ لك على هذا الجهاز فقط. البطاقات الفارغة تُخفى تلقائياً.</p>
            </div>
            <button type="button" onClick={() => setLayout(EMPTY_LAYOUT)} className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px] flex items-center gap-1 cursor-pointer">
              <RotateCcw className="w-3.5 h-3.5" /> أعد الترتيب الافتراضي
            </button>
          </div>
          <ul className="grid sm:grid-cols-2 gap-1.5">
            {[...TOP_CARDS, ...gridOrder].map(id => {
              const title = CARDS.find(c => c[0] === id)?.[1] || id;
              const shown = !layout.hidden.includes(id);
              const i = gridOrder.indexOf(id);
              return (
                <li key={id} className={`flex items-center gap-1.5 rounded-xl border px-2 py-1.5 ${shown ? 'border-slate-700 bg-slate-950/40' : 'border-slate-800 opacity-60'}`}>
                  <button type="button" onClick={() => setLayout(toggleHidden(layout, id))} aria-pressed={shown}
                    className="flex-1 flex items-center gap-2 text-right text-xs text-slate-200 cursor-pointer min-h-9">
                    {shown ? <Eye className="w-4 h-4 text-cyan-300" /> : <EyeOff className="w-4 h-4 text-slate-500" />}{title}
                  </button>
                  {i >= 0 && <>
                    <button type="button" disabled={i === 0} onClick={() => setLayout(moveCard(layout, GRID_IDS, id, -1))} aria-label={`انقل «${title}» للأعلى`}
                      className="w-9 h-9 rounded-lg text-slate-300 hover:bg-slate-800 flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-default"><ArrowUp className="w-4 h-4" /></button>
                    <button type="button" disabled={i === gridOrder.length - 1} onClick={() => setLayout(moveCard(layout, GRID_IDS, id, 1))} aria-label={`انقل «${title}» للأسفل`}
                      className="w-9 h-9 rounded-lg text-slate-300 hover:bg-slate-800 flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-default"><ArrowDown className="w-4 h-4" /></button>
                  </>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* مؤشرات مع المقارنة */}
      {!layout.hidden.includes('kpi') && <div>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-bold text-white flex items-center gap-2"><TrendingUp className="w-4 h-4 text-cyan-400" /> {period === 'mtd' ? 'هذا الشهر حتى اليوم' : 'الشهر الماضي كاملاً'}</h2>
          <div className="flex rounded-lg bg-slate-800 border border-slate-700 p-0.5 text-[11px]" role="group" aria-label="فترة المقارنة">
            {([['mtd', 'هذا الشهر'], ['last', 'الشهر الماضي']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setPeriod(k)} aria-pressed={period === k}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${period === k ? 'bg-cyan-600 text-white' : 'text-slate-300'}`}>{l}</button>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-slate-500 mb-2">{period === 'mtd' ? `مقارنة بنفس الفترة (1–${dayNow}) من الشهر الماضي` : 'مقارنة بالشهر الذي قبله'}</p>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {tiles.map(t => (
            <div key={t.label} className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">{t.label}</div>
              <div className="text-base font-bold text-white mt-0.5 truncate">{t.money ? fmt(t.now) : t.now}</div>
              <Delta now={t.now} prev={t.prev} money={t.money} fmt={fmt} />
            </div>
          ))}
        </div>
      </div>}

      {/* هدف الشهر */}
      <Card
        cid="target"
        title="هدف التحصيل الشهري"
        icon={<Target className="w-4 h-4 text-cyan-400" />}
        sub={settings.monthlyTarget ? 'هدف يحدده المدير' : 'الهدف الافتراضي = رسوم شهر لكل المشتركين غير الموقوفين'}
        right={onSetTarget && (editTarget ? (
          <form className="flex items-center gap-1.5" onSubmit={e => { e.preventDefault(); onSetTarget(Math.max(0, Math.round(Number(targetDraft) || 0))); setEditTarget(false); }}>
            <input id="target-input" type="number" inputMode="numeric" min={0} step={50000} autoFocus value={targetDraft} onChange={e => setTargetDraft(e.target.value)}
              className="w-36 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-white" placeholder="0 = تلقائي" />
            <button type="submit" aria-label="حفظ الهدف" className="p-1.5 rounded-lg bg-cyan-600 text-white cursor-pointer"><Check className="w-4 h-4" /></button>
          </form>
        ) : (
          <button type="button" onClick={() => { setTargetDraft(String(settings.monthlyTarget || '')); setEditTarget(true); }}
            className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px] flex items-center gap-1 cursor-pointer">
            <Pencil className="w-3.5 h-3.5" /> تحديد الهدف
          </button>
        ))}
      >
        <div className="flex flex-wrap items-end justify-between gap-2 text-xs mb-2">
          <span className="text-slate-300">مقبوض <b className="text-white text-base">{fmt(collectedMonth)}</b> من <b className="text-white">{fmt(target)}</b></span>
          <span className={`font-bold ${pct >= pacePct ? 'text-emerald-400' : 'text-amber-300'}`}>{pct}% {pct >= pacePct ? '— متقدم على الجدول' : '— متأخر عن الجدول'}</span>
        </div>
        <div className="relative h-3 bg-slate-800 rounded-full overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-[#3987e5] rounded-full" style={{ width: `${pct}%` }} />
          <div className="absolute top-0 bottom-0 w-0.5 bg-white/70" style={{ right: `${pacePct}%` }} title="أين يجب أن تكون اليوم" />
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-400 mt-2">
          <span>الخط الأبيض: المطلوب حتى اليوم ({pacePct}% من الشهر)</span>
          <span>بهذا المعدل نهاية الشهر: <b className={projection >= target ? 'text-emerald-400' : 'text-amber-300'}>{fmt(projection)}</b></span>
          <span>المتبقي للهدف: <b className="text-white">{fmt(Math.max(0, target - collectedMonth))}</b> • يومياً {fmt(Math.max(0, target - collectedMonth) / Math.max(1, daysInMonth - dayNow + 1))}</span>
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* النمو: الجدد والمسترجعون مقابل المفقودين */}
        <Card cid="growth" title="نمو الشبكة — 6 أشهر" icon={<Users className="w-4 h-4 text-cyan-400" />}
          sub={`الصافي خلال 6 أشهر: ${growth6 > 0 ? '+' : ''}${growth6} مشترك • المفقود = انتهى ولم يجدد خلال 30 يوماً`} right={tableBtn('growth')}>
          {tables.growth ? (
            <table className="w-full text-xs text-right">
              <thead className="text-slate-400"><tr><th className="py-1">الشهر</th><th>جدد</th><th>مسترجعون</th><th>مفقودون</th><th>الصافي</th><th>الاحتفاظ</th></tr></thead>
              <tbody className="divide-y divide-slate-800">{[...movement].reverse().map(m => (
                <tr key={m.month}><td className="py-1 font-mono" dir="ltr">{m.month}</td><td>{m.newCount}</td><td>{m.returnedCount}</td><td>{m.lostCount}</td>
                  <td className={m.net < 0 ? 'text-rose-400' : m.net > 0 ? 'text-emerald-400' : ''}>{m.net > 0 ? '+' : ''}{m.net}</td><td>{m.retention === null ? '—' : `${m.retention}%`}</td></tr>
              ))}</tbody>
            </table>
          ) : (
            <div className="h-48" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={movement} stackOffset="sign" margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="label" stroke={AXIS} fontSize={10} tickLine={false} />
                  <YAxis stroke={AXIS} fontSize={10} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v: number) => String(Math.abs(v))} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(148,163,184,0.08)' }} formatter={(v: any, name: any) => [Math.abs(Number(v)), name]} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="gained" name="جدد ومسترجعون" stackId="a" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={22} />
                  <Bar dataKey="lostNeg" name="مفقودون" stackId="a" fill={SERIES[1]} radius={[0, 0, 4, 4]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 mt-3 text-[11px]">
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2 py-1.5">
              <div className="text-slate-400">نسبة التجديد (الشهر الماضي)</div>
              <div className="text-white font-bold text-sm">{lastFull?.retention == null ? '—' : `${lastFull.retention}%`}</div>
            </div>
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2 py-1.5">
              <div className="text-slate-400">انقطعوا منذ 7–30 يوماً</div>
              <div className={`font-bold text-sm ${lapsed.length ? 'text-amber-300' : 'text-white'}`}>{lapsed.length}</div>
            </div>
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2 py-1.5">
              <div className="text-slate-400">مفقودون (أكثر من 30 يوماً)</div>
              <div className="text-white font-bold text-sm">{lostTotal}</div>
            </div>
          </div>
          {onOpenCampaign && lostTotal > 0 && (
            <button type="button" onClick={() => onOpenCampaign('lost')}
              className="mt-3 w-full min-h-10 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer hover:bg-slate-700">
              <Send className="w-4 h-4" /> افتح حملة استرجاع المنقطعين
            </button>
          )}
        </Card>

        {/* عمر الديون */}
        {aging.total > 0 && <Card cid="aging" title="عمر الديون" icon={<Hourglass className="w-4 h-4 text-cyan-400" />}
          sub={`مجموع الديون ${fmt(aging.total)} • الأقدم أصعب تحصيلاً`}
          right={onOpenDebts && (
            <button type="button" onClick={onOpenDebts} className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px] flex items-center gap-1 cursor-pointer">
              افتح الديون <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}>
          <div className="flex h-4 rounded-full overflow-hidden gap-0.5 bg-slate-800">
            {aging.buckets.filter(b => b.amount > 0).map((b, i) => (
              <div key={b.key} className="h-full" style={{ width: `${(b.amount / aging.total) * 100}%`, background: ['#c98500', '#d95926', '#e11d48'][aging.buckets.indexOf(b)] ?? SERIES[i] }} title={`${b.label}: ${fmt(b.amount)}`} />
            ))}
          </div>
          <ul className="mt-3 space-y-2 text-xs">
            {aging.buckets.map((b, i) => (
              <li key={b.key} className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: ['#c98500', '#d95926', '#e11d48'][i] }} />
                <span className="text-slate-300 flex-1">{b.label}</span>
                <span className="text-slate-400">{b.count} مشترك</span>
                <b className={`w-28 text-left ${b.key === 'old' && b.amount > 0 ? 'text-rose-300' : 'text-white'}`}>{fmt(b.amount)}</b>
                <span className="w-10 text-left text-slate-500">{Math.round((b.amount / aging.total) * 100)}%</span>
              </li>
            ))}
          </ul>
          {aging.buckets[2].amount > 0 && (
            <p className="mt-3 text-[11px] text-rose-200 bg-rose-950/30 border border-rose-900/60 rounded-lg px-2.5 py-1.5">
              {fmt(aging.buckets[2].amount)} عمرها أكثر من شهرين: تابعها اليوم بخطة تقسيط أو موعد وعد.
            </p>
          )}
        </Card>}

        {/* نتيجة التسويق */}
        <Card cid="marketing" title="نتيجة التسويق هذا الشهر" icon={<Megaphone className="w-4 h-4 text-cyan-400" />} className="lg:col-span-2"
          sub="مشتركون جدد فعلاً (بدون الاستيراد) ومن أين جاؤوا، ومسار المهتمين"
          right={onSetAdSpend && (editSpend ? (
            <form className="flex items-center gap-1.5" onSubmit={e => { e.preventDefault(); onSetAdSpend(thisMonth, Math.max(0, Math.round(Number(spendDraft) || 0))); setEditSpend(false); }}>
              <label htmlFor="ad-spend" className="text-[11px] text-slate-400">كلفة الإعلانات</label>
              <input id="ad-spend" type="number" inputMode="numeric" min={0} step={5000} autoFocus value={spendDraft} onChange={e => setSpendDraft(e.target.value)}
                className="w-32 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-white" placeholder="0" />
              <button type="submit" aria-label="حفظ كلفة الإعلانات" className="p-1.5 rounded-lg bg-cyan-600 text-white cursor-pointer"><Check className="w-4 h-4" /></button>
            </form>
          ) : (
            <button type="button" onClick={() => { setSpendDraft(String(manualSpend || '')); setEditSpend(true); }}
              className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px] flex items-center gap-1 cursor-pointer">
              <Pencil className="w-3.5 h-3.5" /> {manualSpend ? 'عدّل كلفة الإعلانات' : 'أدخل كلفة الإعلانات'}
            </button>
          ))}>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            {[
              { l: 'مشتركون جدد', v: String(mkt.newCount) },
              { l: 'بعرض المشترك الجديد', v: String(mkt.withOffer) },
              { l: 'انتقلوا من شبكة أخرى', v: String(mkt.switched) },
              { l: 'جاؤوا بدعوة صديق', v: String(mkt.referred) },
              { l: 'كلفة المشترك الجديد', v: mkt.costPerNew === null ? '—' : fmt(mkt.costPerNew), hint: mkt.adSpend ? `الإعلانات ${fmt(mkt.adSpend)}${manualSpend ? '' : ' (من مصاريف التسويق)'}` : 'أدخل كلفة الإعلانات' },
            ].map(t => (
              <div key={t.l} className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
                <div className="text-slate-400">{t.l}</div>
                <div className="text-lg font-bold text-white">{t.v}</div>
                {t.hint && <div className="text-[11px] text-slate-500">{t.hint}</div>}
              </div>
            ))}
          </div>
          {mkt.leads.total > 0 ? (
            <div className="mt-4">
              <div className="text-[11px] text-slate-400 mb-2 flex items-center gap-1">مسار المهتمين المسجلين هذا الشهر ({mkt.leads.total}){mkt.leads.lost ? ` • خسرنا ${mkt.leads.lost}` : ''}</div>
              <div className="space-y-1.5">
                {[
                  { l: 'سُجّلوا', n: mkt.leads.total },
                  { l: 'تواصلنا معهم', n: mkt.leads.contacted },
                  { l: 'حُدد موعد', n: mkt.leads.scheduled },
                  { l: 'رُكّب لهم', n: mkt.leads.installed },
                ].map((r, i) => (
                  <div key={r.l} className="flex items-center gap-2 text-xs">
                    <span className="w-24 text-slate-300 flex-shrink-0">{r.l}</span>
                    <div className="flex-1 h-3 bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${(r.n / mkt.leads.total) * 100}%`, background: SERIES[i === 3 ? 2 : 0] }} />
                    </div>
                    <b className="w-8 text-left text-white">{r.n}</b>
                    <span className="w-10 text-left text-slate-500">{Math.round((r.n / mkt.leads.total) * 100)}%</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="mt-3 text-[11px] text-slate-500">لا مهتمين مسجلين هذا الشهر. سجّل كل اتصال من الإعلان في صفحة «المهتمون» لترى أين يتوقفون.</p>
          )}
        </Card>

        {/* قيمة المشترك */}
        {value.arpu > 0 && <Card cid="value" title="قيمة المشترك" icon={<Gem className="w-4 h-4 text-cyan-400" />}
          sub="كم يربح المشترك شهرياً وطوال بقائه، وكم يستحق أن تصرف لكسب مشترك جديد">
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3"><div className="text-slate-400">متوسط الباقة شهرياً</div><div className="text-lg font-bold text-white">{fmt(value.arpu)}</div></div>
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3"><div className="text-slate-400">متوسط الربح شهرياً</div><div className="text-lg font-bold text-white">{fmt(value.profitPerMonth)}</div></div>
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
              <div className="text-slate-400">مدة بقاء المشترك المتوقعة</div>
              <div className="text-lg font-bold text-white">{value.lifetimeMonths === null ? '—' : value.lifetimeMonths >= 60 ? '+5 سنوات' : formatMonthsAr(value.lifetimeMonths)}</div>
              {value.churnPct !== null && <div className="text-[11px] text-slate-500">نفقد {value.churnPct}% شهرياً</div>}
            </div>
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3"><div className="text-slate-400">ربح المشترك طوال بقائه</div><div className="text-lg font-bold text-emerald-300">{value.lifetimeValue === null ? '—' : fmt(value.lifetimeValue)}</div></div>
          </div>
          {value.maxCostPerNew !== null && value.maxCostPerNew > 0 && (
            <p className="mt-3 text-[11px] text-cyan-100 bg-cyan-950/30 border border-cyan-900/60 rounded-lg px-2.5 py-1.5">
              الإعلان مربح ما دامت كلفة المشترك الجديد أقل من <b>{fmt(value.maxCostPerNew)}</b> (ثلث ربحه طوال بقائه){mkt.costPerNew !== null ? ` • الآن ${fmt(mkt.costPerNew)}` : ''}.
            </p>
          )}
        </Card>}

        {(sat.count > 0 || sat.waiting > 0) && <Card cid="satisfaction" title="رضا المشتركين" icon={<Star className="w-4 h-4 text-cyan-400" />}
          sub="تقييمات 1–5 بعد التركيب وحل الأعطال — آخر 3 أشهر">
          <div className="flex items-end gap-3">
            <div className="text-3xl font-bold text-white">{sat.avg ?? '—'}<span className="text-sm text-slate-400"> / 5</span></div>
            <div className="text-xs text-slate-400 pb-1">{sat.count} تقييم{sat.waiting ? ` • ${sat.waiting} بانتظار الرد` : ''}</div>
          </div>
          <div className="mt-3 space-y-1">
            {[5, 4, 3, 2, 1].map(n => {
              const c = sat.dist[n - 1];
              return (
                <div key={n} className="flex items-center gap-2 text-[11px]">
                  <span className="w-8 text-slate-400">{n} ★</span>
                  <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div className={`h-full rounded-full ${n <= 2 ? 'bg-rose-500' : n === 3 ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${sat.count ? (c / sat.count) * 100 : 0}%` }} />
                  </div>
                  <span className="w-6 text-left text-slate-300">{c}</span>
                </div>
              );
            })}
          </div>
          {sat.unhappy.length > 0 && (
            <p className="mt-3 text-[11px] text-rose-200 bg-rose-950/30 border border-rose-900/60 rounded-lg px-2.5 py-1.5">
              غير راضين (اتصل بهم): {sat.unhappy.slice(0, 4).map(u => `${u.name} (${u.stars}★${u.source === 'install' ? '، تركيب' : ''})`).join('، ')}{sat.unhappy.length > 4 ? ` و${sat.unhappy.length - 4} آخرين` : ''}
            </p>
          )}
        </Card>}

        {/* أين يذهب المال */}
        {costs.total > 0 && <Card cid="costs" title="أين يذهب المال هذا الشهر" icon={<PieChart className="w-4 h-4 text-cyan-400" />}
          sub={`مجموع التكاليف ${fmt(costs.total)} • من الوصولات والصندوق`}>
          <div className="flex h-4 rounded-full overflow-hidden gap-0.5 bg-slate-800">
            {costs.rows.map(r => <div key={r.key} className={`h-full ${r.color}`} style={{ width: `${(r.amount / costs.total) * 100}%` }} title={`${r.label}: ${fmt(r.amount)}`} />)}
          </div>
          <ul className="mt-3 space-y-1.5 text-xs">
            {costs.rows.map(r => (
              <li key={r.key} className="flex items-center gap-2">
                <span className={`w-2.5 h-2.5 rounded-sm flex-shrink-0 ${r.color}`} />
                <span className="text-slate-300 flex-1 truncate">{r.label}</span>
                <b className="text-white">{fmt(r.amount)}</b>
                <span className="w-10 text-left text-slate-500">{Math.round((r.amount / costs.total) * 100)}%</span>
              </li>
            ))}
          </ul>
        </Card>}

        {/* الأبراج: الحمل والتوفر (ملخص؛ التفاصيل في صفحة الأبراج) */}
        {(loaded.length > 0 || avgUptime !== null) && <Card cid="towers" title="الأبراج: الحمل والتوفر" icon={<RadioTower className="w-4 h-4 text-cyan-400" />}
          sub="التوفر = نسبة عمل البرج خلال 30 يوماً حسب مراقبة تطبيق ويندوز"
          right={onOpenTowers && (
            <button type="button" onClick={onOpenTowers} className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px] flex items-center gap-1 cursor-pointer">
              افتح الأبراج <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}>
          <div className="grid grid-cols-3 gap-2 text-[11px]">
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2 py-1.5"><div className="text-slate-400">متوسط التوفر</div><div className="text-white font-bold text-sm">{avgUptime === null ? '—' : `${avgUptime}%`}</div></div>
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2 py-1.5"><div className="text-slate-400">انقطاعات 30 يوماً</div><div className="text-white font-bold text-sm">{monitoredUp.reduce((a, h) => a + h.outages, 0)}</div></div>
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 px-2 py-1.5"><div className="text-slate-400">أبراج فوق {LOAD_WARN_PCT}%</div><div className={`font-bold text-sm ${overloaded.length ? 'text-amber-300' : 'text-white'}`}>{overloaded.length}</div></div>
          </div>
          {loaded.length > 0 ? (
            <ul className="mt-3 space-y-2 text-xs">
              {loaded.slice(0, 4).map(h => (
                <li key={h.name}>
                  <div className="flex justify-between gap-2 mb-1">
                    <span className="text-slate-300 truncate">{h.name} <span className="text-slate-500">• {h.subscribers} من {h.capacity}</span></span>
                    <b className={h.load! >= LOAD_WARN_PCT ? 'text-amber-300' : 'text-white'}>{h.load}%</b>
                  </div>
                  <div className="h-2 bg-slate-800 rounded-full overflow-hidden"><div className={`h-full rounded-full ${h.load! >= LOAD_WARN_PCT ? 'bg-amber-500' : 'bg-[#3987e5]'}`} style={{ width: `${Math.min(100, h.load!)}%` }} /></div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-[11px] text-slate-500">أدخل سعة كل برج (عند تعديل البرج) لترى نسبة الحمل ومتى يحتاج توسعة.</p>
          )}
        </Card>}

        {/* اتجاه 12 شهراً */}
        <Card cid="trend" title="التحصيل وصافي الربح — 12 شهراً" icon={<BarChart3 className="w-4 h-4 text-cyan-400" />} sub="الصافي = المقبوض − كلفة الجملة − المصاريف" right={tableBtn('trend')}>
          {!hasTrend ? <p className="text-xs text-slate-500 py-10 text-center">لا توجد وصولات بعد.</p> : tables.trend ? (
            <table className="w-full text-xs text-right">
              <thead className="text-slate-400"><tr><th className="py-1">الشهر</th><th>المقبوض</th><th>الصافي</th><th>وصولات</th></tr></thead>
              <tbody className="divide-y divide-slate-800">{[...trend].reverse().map(t => (
                <tr key={t.m}><td className="py-1 font-mono" dir="ltr">{t.m}</td><td>{fmt(t.collected)}</td><td className={t.net < 0 ? 'text-rose-400' : ''}>{fmt(t.net)}</td><td>{t.receipts}</td></tr>
              ))}</tbody>
            </table>
          ) : (
            <div className="h-64" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trend} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="label" stroke={AXIS} fontSize={10} tickLine={false} interval="preserveStartEnd" />
                  <YAxis stroke={AXIS} fontSize={10} tickFormatter={compact} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name]} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="collected" name="المقبوض" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={22} />
                  <Line dataKey="net" name="صافي الربح" stroke={SERIES[1]} strokeWidth={2} dot={{ r: 3, strokeWidth: 2, fill: '#0f172a' }} activeDot={{ r: 5 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* توقع 30 يوماً */}
        <Card cid="forecast" title="التجديدات المتوقعة — 30 يوماً" icon={<CalendarRange className="w-4 h-4 text-cyan-400" />}
          sub={`${forecastCount} مشترك ينتهي اشتراكه = ${fmt(forecastTotal)} متوقع (بالأسعار الجديدة إن وجدت)`} right={tableBtn('forecast')}>
          {tables.forecast ? (
            <table className="w-full text-xs text-right">
              <thead className="text-slate-400"><tr><th className="py-1">الفترة</th><th>مشتركون</th><th>المبلغ المتوقع</th></tr></thead>
              <tbody className="divide-y divide-slate-800">{weeks.map(w => (
                <tr key={w.label}><td className="py-1">{w.label}</td><td>{w.count}</td><td>{fmt(w.amount)}</td></tr>
              ))}</tbody>
            </table>
          ) : (
            <>
              <div className="h-48" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={forecast} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="label" stroke={AXIS} fontSize={10} tickLine={false} interval={4} />
                    <YAxis stroke={AXIS} fontSize={10} tickFormatter={compact} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                      formatter={(v: any, _n: any, item: any) => [`${fmt(Number(v))} • ${item?.payload?.count || 0} مشترك`, 'متوقع']} labelFormatter={(l: any) => `يوم ${l}`} />
                    <Bar dataKey="amount" name="متوقع" fill={SERIES[2]} radius={[4, 4, 0, 0]} maxBarSize={14} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 text-[11px]">
                {weeks.map(w => (
                  <div key={w.label} className="rounded-lg bg-slate-950/60 border border-slate-800 px-2 py-1.5">
                    <div className="text-slate-400">{w.label}</div>
                    <div className="text-white font-bold">{fmt(w.amount)}</div>
                    <div className="text-slate-500">{w.count} مشترك</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>

        {/* حالة المشتركين */}
        <Card cid="status" title="حالة المشتركين" icon={<Users className="w-4 h-4 text-cyan-400" />} sub={`${statusTotal} مشترك (بدون المؤرشفين)`}>
          <div className="flex h-4 rounded-full overflow-hidden gap-0.5 bg-slate-800">
            {statusRows.map(r => <div key={r.key} className={`${r.cls} h-full`} style={{ width: `${(r.n / statusTotal) * 100}%` }} title={`${r.label}: ${r.n}`} />)}
          </div>
          <ul className="grid grid-cols-2 gap-2 mt-3 text-xs">
            {statusRows.map(r => (
              <li key={r.key} className="flex items-center justify-between rounded-lg bg-slate-950/60 border border-slate-800 px-2.5 py-1.5">
                <span className="flex items-center gap-1.5 text-slate-300"><span className={`w-2.5 h-2.5 rounded-sm ${r.cls}`} />{r.label}</span>
                <span className="text-white font-bold">{r.n} <span className="text-slate-500 font-normal">({Math.round((r.n / statusTotal) * 100)}%)</span></span>
              </li>
            ))}
          </ul>
        </Card>

        {/* الباقات */}
        <Card cid="plans" title="الباقات والمزودون" icon={<Layers className="w-4 h-4 text-cyan-400" />} sub="الإيراد المتوقع شهرياً لكل باقة وربحه، وتوزيع الخطوط على المزودين">
          <ul className="space-y-2.5 text-xs">
            {planRows.slice(0, 8).map(r => (
              <li key={r.plan}>
                <div className="flex justify-between gap-2 text-slate-300 mb-1">
                  <span className="truncate">{r.plan} <span className="text-slate-500">• {r.n} مشترك</span></span>
                  <span className="text-white font-bold whitespace-nowrap">{fmt(r.revenue)} <span className="text-slate-500 font-normal">ربح {fmt(r.profit)}</span></span>
                </div>
                <div className="h-2 bg-slate-800 rounded-full overflow-hidden"><div className="h-full rounded-full bg-[#3987e5]" style={{ width: `${(r.revenue / maxPlanRevenue) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
          {providerRows.length > 1 && (
            <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-slate-800 text-[11px]">
              <span className="text-slate-400">المزودون:</span>
              {providerRows.map(([prov, n]) => <span key={prov} className="px-2 py-0.5 rounded-lg bg-slate-800 text-slate-200">{prov}: {n} ({Math.round((n / subscribers.length) * 100)}%)</span>)}
            </div>
          )}
        </Card>

        {/* طرق الدفع (تُخفى إن لم تكن هناك وصولات) */}
        {methods.length > 0 && <Card cid="methods" title="طرق الدفع هذا الشهر" icon={<Wallet className="w-4 h-4 text-cyan-400" />} sub={`${monthPayments.length} وصل`}>
          {methods.length === 0 ? <p className="text-xs text-slate-500">لا وصولات هذا الشهر بعد.</p> : (
            <>
              <div className="flex h-4 rounded-full overflow-hidden gap-0.5 bg-slate-800">
                {methods.map(m => <div key={m.k} className="h-full" style={{ width: `${(m.v / methodsTotal) * 100}%`, background: m.color }} title={`${m.label}: ${fmt(m.v)}`} />)}
              </div>
              <ul className="grid grid-cols-2 gap-2 mt-3 text-xs">
                {methods.map(m => (
                  <li key={m.k} className="flex items-center justify-between rounded-lg bg-slate-950/60 border border-slate-800 px-2.5 py-1.5">
                    <span className="flex items-center gap-1.5 text-slate-300"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: m.color }} />{m.label}</span>
                    <span className="text-white font-bold">{fmt(m.v)} <span className="text-slate-500 font-normal">({Math.round((m.v / methodsTotal) * 100)}%)</span></span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>}

        {/* الموظفون */}
        {staff.length > 0 && <Card cid="staff" title="تحصيل الموظفين هذا الشهر" icon={<UserCheck className="w-4 h-4 text-cyan-400" />} sub="من قبض كم (حسب الوصولات)">
          {staff.length === 0 ? <p className="text-xs text-slate-500">لا وصولات هذا الشهر بعد.</p> : (
            <ul className="space-y-2.5 text-xs">
              {staff.map(s => (
                <li key={s.name}>
                  <div className="flex justify-between gap-2 text-slate-300 mb-1">
                    <span className="truncate">{s.name} <span className="text-slate-500">• {s.receipts} وصل</span></span>
                    <span className="text-white font-bold whitespace-nowrap">{fmt(s.amount)}</span>
                  </div>
                  <div className="h-2 bg-slate-800 rounded-full overflow-hidden"><div className="h-full rounded-full bg-[#199e70]" style={{ width: `${(s.amount / maxStaff) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>}

        {/* البلاغات (تُخفى إن لم يكن هناك بلاغات) */}
        {(openTickets.length > 0 || recentTickets.length > 0) && <Card cid="tickets" title="الدعم الفني" icon={<Wrench className="w-4 h-4 text-cyan-400" />} sub="آخر 30 يوماً" className="lg:col-span-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3"><div className="text-slate-400">مفتوحة الآن</div><div className={`text-lg font-bold ${openTickets.length ? 'text-amber-300' : 'text-white'}`}>{openTickets.length}</div></div>
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3"><div className="text-slate-400">بلاغات جديدة</div><div className="text-lg font-bold text-white">{recentTickets.length}</div></div>
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3"><div className="text-slate-400">متوسط وقت الحل</div><div className="text-lg font-bold text-white">{avgDays === null ? '—' : `${avgDays} يوم`}</div></div>
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3"><div className="text-slate-400">لكل 100 مشترك</div><div className="text-lg font-bold text-white">{subscribers.length ? Math.round((recentTickets.length / subscribers.length) * 1000) / 10 : 0}</div></div>
          </div>
          {openByTower.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3 text-[11px]">
              <span className="text-slate-400">المفتوحة حسب البرج:</span>
              {openByTower.map(([t, n]) => <span key={t} className="px-2 py-0.5 rounded-lg bg-amber-950/40 border border-amber-900 text-amber-200">{t}: {n}</span>)}
            </div>
          )}
        </Card>}
      </div>
    </div>
    </LayoutCtx.Provider>
  );
};

export default DashboardInsights;
