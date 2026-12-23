import { loseWindow } from './localDb';

/**
 * نافذة واحدة فعالة لكل جهاز (Web Locks). نافذتان مفتوحتان كانتا تكتبان فوق بعضهما،
 * فيضيع وصل سُجّل بلا إنترنت. القفل يتحرر وحده عند إغلاق النافذة أو تعطلها.
 * متصفح بلا Web Locks: تبقى حماية `checkWindow` (آخر نافذة فُتحت هي الفعالة).
 */
const LOCK = 'kashish-window';
/** عند إعادة تحميل الصفحة قد يتأخر تحرير القفل القديم لحظة، فلا نعدّها نافذة أخرى */
const WAIT_MS = 1200;

let queued: AbortController | null = null;

function request(options: LockOptions, granted: () => void): void {
  let held = false;
  navigator.locks.request(LOCK, options, () => {
    held = true;
    granted();
    return new Promise<void>(() => {}); // يبقى محجوزاً ما دامت النافذة مفتوحة
  }).catch(() => { if (held) loseWindow(); }); // نافذة أخرى أخذت القفل
}

/**
 * start: عند الحصول على القفل (فوراً عادةً، أو لاحقاً عند إغلاق النافذة الأخرى).
 * busy: نافذة أخرى مفتوحة الآن.
 */
export function waitForWindow(start: () => void, busy: () => void): void {
  if (!navigator.locks) { start(); return; }
  const timer = setTimeout(busy, WAIT_MS);
  queued = new AbortController();
  request({ signal: queued.signal }, () => { clearTimeout(timer); queued = null; start(); });
}

/** «استخدمه هنا»: تتوقف النافذة الأخرى فوراً */
let taking = false;
export function takeWindow(start: () => void): void {
  if (taking) return; // نقرة مزدوجة: لا نأخذ القفل من أنفسنا
  taking = true;
  if (!navigator.locks) { start(); return; }
  queued?.abort();
  queued = null;
  request({ steal: true }, start);
}

// بعد إعادة التحميل من شاشة «انتقل التطبيق» تأخذ هذه النافذة مكانها دون سؤال ثانٍ
const TAKEOVER = 'sas_plus_takeover';
export function requestTakeover(): void { try { sessionStorage.setItem(TAKEOVER, '1'); } catch { /* تظهر شاشة السؤال */ } }
export function takeoverRequested(): boolean {
  try {
    const on = sessionStorage.getItem(TAKEOVER) === '1';
    sessionStorage.removeItem(TAKEOVER);
    return on;
  } catch { return false; }
}
