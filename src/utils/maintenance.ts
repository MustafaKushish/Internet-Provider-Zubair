import type { MaintenanceKind, MaintenanceTask, TowerPoint } from '../types/isp';
import { diffDays, parseLocalDate, toLocalDateStr } from './dates';

/*
 * خطة صيانة الأبراج: مهام دورية (زيت المولد، البطاريات، فحص السكترات، تنظيف…). دوال صرفة (مختبرة).
 * الموعد التالي = آخر تنفيذ + كل كم يوماً. مهمة بلا تنفيذ سابق مستحقة فوراً.
 */

export const MAINT_KINDS: Record<MaintenanceKind, { label: string; everyDays: number }> = {
  generator: { label: 'صيانة المولد (زيت وفلتر)', everyDays: 30 },
  battery: { label: 'فحص البطاريات / UPS', everyDays: 90 },
  sector: { label: 'فحص السكترات والإشارة', everyDays: 60 },
  cleaning: { label: 'تنظيف وفحص الكيبلات والتأريض', everyDays: 90 },
  other: { label: 'مهمة أخرى', everyDays: 30 },
};

/** قبل كم يوماً يظهر التذكير */
export const MAINT_SOON_DAYS = 3;

export const taskLabel = (t: MaintenanceTask) => (t.label?.trim() || MAINT_KINDS[t.kind]?.label || 'صيانة');

export function nextDue(t: MaintenanceTask, today: string): string {
  if (!t.lastDone) return today;
  const d = parseLocalDate(t.lastDone);
  d.setDate(d.getDate() + Math.max(1, Math.round(t.everyDays || 1)));
  return toLocalDateStr(d);
}

export interface DueTask { tower: TowerPoint; task: MaintenanceTask; due: string; days: number }

/** المهام المستحقة أو القريبة (خلال soonDays)، الأقدم أولاً */
export function dueTasks(towers: TowerPoint[], today: string, soonDays = MAINT_SOON_DAYS): DueTask[] {
  const out: DueTask[] = [];
  for (const tower of towers) for (const task of tower.maintenance || []) {
    const due = nextDue(task, today);
    const days = diffDays(today, due);
    if (days <= soonDays) out.push({ tower, task, due, days });
  }
  return out.sort((a, b) => a.days - b.days || a.tower.name.localeCompare(b.tower.name, 'ar'));
}

/** «متأخرة 3 أيام» / «اليوم» / «بعد يومين» */
export function dueLabel(days: number): string {
  if (days === 0) return 'مستحقة اليوم';
  const n = Math.abs(days);
  const w = n === 1 ? 'يوم' : n === 2 ? 'يومين' : n <= 10 ? `${n} أيام` : `${n} يوماً`;
  return days < 0 ? `متأخرة ${w}` : `بعد ${w}`;
}

export const markDone = (tower: TowerPoint, taskId: string, today: string, by: string): TowerPoint => ({
  ...tower,
  maintenance: (tower.maintenance || []).map(t => (t.id === taskId ? { ...t, lastDone: today, lastBy: by } : t)),
});
