import type { Expense, Lead, Subscriber, TowerPoint } from '../types/isp';
import { addMonthsToDateStr } from './dates';
import { LEAD_OPEN } from './devices';
import { monthOf } from './expenses';
import { distanceKm, hasLocation, type LatLng } from './geo';
import { normalizeNameKey } from './storage';
import { normTower } from './towers';

/*
 * أين يستحق البرج القادم؟ دوال صرفة (مختبرة).
 * المعيار الوحيد للترتيب: من طلب الاشتراك ولا تصله تغطيتنا. لا أوزان مخترعة.
 */

/** أقل عدد طلبات خارج التغطية في منطقة واحدة حتى نسميها مرشحة */
export const MIN_UNCOVERED = 5;

/** طلب خارج التغطية: يُحسب حتى لو أُغلق «لم يكمل»، لأنه ما زال بلا خدمة منا */
export const isUncovered = (l: Lead) => !!l.noCoverage && l.status !== 'installed';

export interface AreaDemand {
  area: string;
  uncovered: number;   // خارج التغطية
  covered: number;     // قيد المتابعة وتصلهم التغطية
  nearest: { name: string; km: number } | null; // أقرب برج مسجل الموقع (للعلم فقط، لا يعني وجود تغطية)
}

/** «حي الشهداء» و«الشهداء» و«منطقة الشهداء» مكان واحد */
const areaKey = (a: string) => normalizeNameKey(a.trim().replace(/^(ح[يى]|منطق[ةه])\s+/, ''));

/** الطلب حسب المنطقة المكتوبة؛ من لم تُكتب منطقته يُعدّ وحده (أقرب برج ليس منطقة) */
export function areaDemand(leads: Lead[], towers: TowerPoint[] = []): { areas: AreaDemand[]; noArea: number; noAreaUncovered: number } {
  const groups = new Map<string, { names: Map<string, number>; uncovered: number; covered: number; points: LatLng[] }>();
  let noArea = 0, noAreaUncovered = 0;
  for (const l of leads) {
    const unc = isUncovered(l);
    if (!unc && !LEAD_OPEN.includes(l.status)) continue;
    const name = (l.area || '').trim();
    const key = areaKey(name);
    if (!key) { noArea++; if (unc) noAreaUncovered++; continue; }
    let g = groups.get(key);
    if (!g) groups.set(key, g = { names: new Map(), uncovered: 0, covered: 0, points: [] });
    g.names.set(name, (g.names.get(name) || 0) + 1);
    if (unc) { g.uncovered++; if (hasLocation(l)) g.points.push({ lat: l.lat, lng: l.lng }); } else g.covered++;
  }
  const located = towers.filter((t): t is TowerPoint & LatLng => hasLocation(t));
  const areas = [...groups.values()].map(g => ({
    area: [...g.names].sort((a, b) => b[1] - a[1])[0][0],
    uncovered: g.uncovered, covered: g.covered,
    nearest: nearestTower(g.points, located),
  }));
  areas.sort((a, b) => b.uncovered - a.uncovered || b.covered - a.covered || a.area.localeCompare(b.area, 'ar'));
  return { areas, noArea, noAreaUncovered };
}

function nearestTower(points: LatLng[], towers: Array<TowerPoint & LatLng>): AreaDemand['nearest'] {
  if (!points.length || !towers.length) return null;
  const c = { lat: points.reduce((a, p) => a + p.lat, 0) / points.length, lng: points.reduce((a, p) => a + p.lng, 0) / points.length };
  return towers.map(t => ({ name: t.name, km: Math.round(distanceKm(c, t) * 10) / 10 })).sort((a, b) => a.km - b.km)[0];
}

/** متوسط ربح المشترك شهرياً قبل مصاريف الأبراج (البيع − الجملة)، بدون المؤرشفين والموقوفين */
export function averageMargin(subscribers: Subscriber[]): number {
  const list = subscribers.filter(s => !s.archived && s.status !== 'suspended' && s.salePrice > 0);
  return list.length ? Math.round(list.reduce((a, s) => a + s.salePrice - (s.costPrice || 0), 0) / list.length) : 0;
}

/**
 * متوسط المصروف الشهري لبرج واحد من آخر 3 أشهر كاملة (الشهر الجاري ناقص دائماً).
 * الأجهزة والمعدات لا تدخل لأنها كلفة بناء لمرة واحدة. null = لا توجد مصاريف مربوطة بأبراج.
 */
export function averageTowerCost(expenses: Expense[], towers: TowerPoint[], today: string): number | null {
  const first = `${today.slice(0, 7)}-01`;
  const months = [1, 2, 3].map(i => monthOf(addMonthsToDateStr(first, -i)));
  const names = new Set(towers.map(t => normTower(t.name)));
  const list = expenses.filter(e => e.category !== 'equipment' && e.amount > 0 && months.includes(monthOf(e.date)) && names.has(normTower(e.towerName)));
  if (!list.length) return null;
  const withData = new Set(list.map(e => monthOf(e.date))).size;
  const withCost = new Set(list.map(e => normTower(e.towerName))).size;
  return Math.round(list.reduce((a, e) => a + e.amount, 0) / withData / withCost);
}

export interface TowerCalc {
  breakEven: number | null;      // أقل عدد مشتركين يغطي المصروف الشهري؛ null = لا ربح من المشترك أصلاً
  monthlyProfit: number;
  paybackMonths: number | null;  // null = كلفة البناء غير مكتوبة أو لا تُسترجع
}

export function calcTower(i: { margin: number; monthlyCost: number; buildCost: number; subscribers: number }): TowerCalc {
  const monthlyProfit = i.subscribers * i.margin - i.monthlyCost;
  return {
    breakEven: i.margin > 0 ? Math.ceil(i.monthlyCost / i.margin) : null,
    monthlyProfit,
    paybackMonths: i.buildCost > 0 && monthlyProfit > 0 ? Math.ceil(i.buildCost / monthlyProfit) : null,
  };
}
