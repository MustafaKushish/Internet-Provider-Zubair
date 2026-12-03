import { todayStr } from './dates';

const SNOOZE_KEY = 'sas_plus_backup_snooze_until_v1';

/** تنزيل نسخة احتياطية كاملة (JSON) على هذا الجهاز */
export function downloadFullBackup(data: Record<string, unknown>): void {
  const backup = { version: '1.2', exportedAt: new Date().toISOString(), ...data };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `منظومة_إنترنت_نسخة_احتياطية_${todayStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * هل يظهر تذكير النسخ الاحتياطي؟ (دالة صرفة، مختبرة)
 * الخادم يأخذ نسخة كل ليلة، فالمرجع هو آخر نسخة على الخادم لا التنزيل على هذا الجهاز:
 * - serverLastAt = undefined: لا نعرف (بلا اتصال أو فشل الطلب) → لا تذكير، لا نزعج بلا سبب.
 * - serverLastAt = null: لا توجد أي نسخة على الخادم → تذكير.
 * - أقدم من SERVER_STALE_HOURS: النسخ الليلية متوقفة → تذكير.
 * التأجيل («لاحقاً») يوقفه حتى موعده.
 */
export const SERVER_STALE_HOURS = 50;

export function backupReminder(serverLastAt: number | null | undefined, now: number, snoozedUntil = 0): { due: boolean; days: number | null } {
  if (serverLastAt === undefined || snoozedUntil > now) return { due: false, days: null };
  if (serverLastAt === null) return { due: true, days: null };
  const hours = (now - serverLastAt) / 3_600_000;
  return { due: hours >= SERVER_STALE_HOURS, days: Math.floor(hours / 24) };
}

export function backupSnoozedUntil(): number {
  try { return Number(localStorage.getItem(SNOOZE_KEY)) || 0; } catch { return 0; }
}

/** «قبل يومين» / «قبل 5 أيام» / «قبل 12 يوماً» */
export function daysAgoAr(d: number): string {
  if (d <= 0) return 'اليوم';
  if (d === 1) return 'أمس';
  if (d === 2) return 'قبل يومين';
  return `قبل ${d} ${d <= 10 ? 'أيام' : 'يوماً'}`;
}

export function snoozeBackupReminder(days = 3): void {
  try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + days * 86_400_000)); } catch { /* ignore */ }
}
