import { describe, expect, it } from 'vitest';
import { areaDemand, averageMargin, averageTowerCost, calcTower } from '../towerPlan';
import type { Expense, Lead, Subscriber, TowerPoint } from '../../types/isp';

const l = (id: string, over: Partial<Lead>): Lead => ({ id, name: id, phone: '', status: 'new', createdAt: '2026-11-01', ...over });
const tower = (name: string, over: Partial<TowerPoint> = {}): TowerPoint => ({ id: name, name, ...over });
const exp = (date: string, amount: number, towerName: string, category: Expense['category'] = 'generator') => ({ id: date + towerName + category, date, amount, towerName, category }) as Expense;

describe('tower plan', () => {
  it('ranks areas by demand without coverage and merges spellings of one area', () => {
    const r = areaDemand([
      l('1', { area: 'حي الشهداء', noCoverage: true }),
      l('2', { area: 'حى الشهداء ', noCoverage: true, status: 'lost' }),
      l('3', { area: 'الشهداء' }), l('3b', { area: 'حي الشهداء' }),
      l('4', { area: 'الرينج' }), l('5', { area: 'الرينج' }), l('6', { area: 'الرينج' }), l('7', { area: 'الرينج' }),
      l('8', { area: 'الرينج', status: 'lost' }),
      l('9', { area: 'الرينج', noCoverage: true, status: 'installed' }),
    ]);
    expect(r.areas).toEqual([
      { area: 'حي الشهداء', uncovered: 2, covered: 2, nearest: null },
      { area: 'الرينج', uncovered: 0, covered: 4, nearest: null },
    ]);
  });
  it('the nearest tower is no area: leads without an area are counted separately', () => {
    const r = areaDemand([l('1', { towerName: 'برج 1' }), l('2', { area: ' ', noCoverage: true, status: 'lost' })]);
    expect(r).toEqual({ areas: [], noArea: 2, noAreaUncovered: 1 });
  });
  it('distance to the nearest located tower', () => {
    const r = areaDemand([l('1', { area: 'أ', noCoverage: true, lat: 30.4, lng: 47.7 })], [tower('بعيد', { lat: 30.5, lng: 47.7 }), tower('قريب', { lat: 30.42, lng: 47.7 }), tower('بلا موقع')]);
    expect(r.areas[0].nearest).toEqual({ name: 'قريب', km: 2.2 });
  });
  it('average margin skips archived, suspended and unpriced subscribers', () => {
    const s = (over: Partial<Subscriber>) => ({ salePrice: 30000, costPrice: 20000, status: 'active', ...over }) as Subscriber;
    expect(averageMargin([s({}), s({ salePrice: 40000 }), s({ archived: true, salePrice: 90000 }), s({ status: 'suspended', salePrice: 90000 }), s({ salePrice: 0 })])).toBe(15000);
    expect(averageMargin([])).toBe(0);
  });
  it('running cost uses full months only, without equipment and unlinked expenses', () => {
    const towers = [tower('أ'), tower('ب')];
    const list = [
      exp('2027-01-01', 999, 'أ'), exp('2026-09-30', 999, 'أ'),
      exp('2026-12-05', 100000, 'أ'), exp('2026-11-05', 200000, 'أ'), exp('2026-12-07', 60000, 'ب'),
      exp('2026-12-08', 5000000, 'ب', 'equipment'), exp('2026-12-09', 70000, ''), exp('2026-12-09', 70000, 'محذوف'),
    ];
    expect(averageTowerCost(list, towers, '2027-01-02')).toBe(90000); // 360000 ÷ شهرين ÷ برجين
    expect(averageTowerCost([exp('2027-01-01', 999, 'أ')], towers, '2027-01-02')).toBeNull();
  });
  it('break-even and payback, also when it never pays back', () => {
    expect(calcTower({ margin: 10000, monthlyCost: 155000, buildCost: 2000000, subscribers: 40 })).toEqual({ breakEven: 16, monthlyProfit: 245000, paybackMonths: 9 });
    expect(calcTower({ margin: 10000, monthlyCost: 155000, buildCost: 2000000, subscribers: 10 })).toMatchObject({ monthlyProfit: -55000, paybackMonths: null });
    expect(calcTower({ margin: 0, monthlyCost: 100, buildCost: 100, subscribers: 10 })).toMatchObject({ breakEven: null, paybackMonths: null });
    expect(calcTower({ margin: 10000, monthlyCost: 0, buildCost: 0, subscribers: 10 })).toMatchObject({ breakEven: 0, paybackMonths: null });
  });
});
