import { describe, expect, it } from 'vitest';
import { computeMonthly, monthlyText, previousMonth } from '../../shared/digest';

describe('monthly report', () => {
  it('previous month across the year boundary', () => {
    expect(previousMonth('2026-12-01')).toBe('2026-11');
    expect(previousMonth('2027-01-01')).toBe('2026-12');
  });
  it('sums only the month, profit = revenue − cost − expenses', () => {
    const m = computeMonthly('2026-11',
      [{ date: '2026-11-03', amount: 35000, costAmount: 25000 }, { date: '2026-11-20', amount: 70000, costAmount: 50000 }, { date: '2026-10-30', amount: 99999 }],
      [{ date: '2026-11-05', amount: 10000 }, { date: '2026-12-01', amount: 5000 }],
      [{ createdAt: '2026-11-10', salePrice: 35000, paidAmount: 0, cycleMonths: 1 }, { createdAt: '2026-01-01', salePrice: 35000, paidAmount: 35000 }, { createdAt: '2026-11-11', archived: true }]);
    expect(m).toMatchObject({ revenue: 105000, cost: 75000, expenses: 10000, profit: 20000, receipts: 2, newSubscribers: 1, debtTotal: 35000, debtors: 1 });
    expect(monthlyText(m, 'شبكة')).toEqual({
      title: '📊 تقرير شبكة لشهر 11/2026',
      body: 'المقبوضات: 105,000 د.ع (2 وصل) • الصافي: 20,000 د.ع • المصاريف: 10,000 د.ع • مشتركون جدد: 1 • ديون: 35,000 د.ع',
    });
  });
});
