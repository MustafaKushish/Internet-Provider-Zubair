/**
 * اكتشاف نسخة جديدة من التطبيق: الهاتف يبقي التطبيق مفتوحاً أياماً، فيستمر بالنسخة القديمة بعد كل تحديث.
 * نقارن ملفات النسخة العاملة (أسماؤها تتغير مع كل نشر) بما يقدمه الخادم الآن. لا تحديث تلقائي أبداً:
 * قد يكون الموظف في منتصف تسجيل دفعة، فيظهر تنبيه (`UpdateBanner`) وهو يختار الوقت.
 */

/** بصمة النسخة: ملفات /assets/ الأساسية في الصفحة. فارغة = ليست صفحة التطبيق (تطوير، بوابة واي فاي، خطأ) */
export function buildTag(html: string): string {
  const files: string[] = [];
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
    const url = /\s(?:src|href)="(\/assets\/[^"]+)"/.exec(tag)?.[1];
    if (url && (tag.startsWith('<script') || /\srel="stylesheet"/.test(tag))) files.push(url);
  }
  return files.some(f => f.endsWith('.js')) ? files.sort().join('|') : '';
}

const FIRST_CHECK = 5_000;
const EVERY = 10 * 60_000;
const MIN_GAP = 60_000;

let available = false;
const listeners = new Set<() => void>();
export const isUpdateAvailable = () => available;
export function onUpdateAvailable(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

export async function checkForUpdate(running: string, get: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await get('/', { cache: 'no-store' });
    if (!res.ok) return false;
    const latest = buildTag(await res.text());
    return !!latest && latest !== running;
  } catch { return false; } // بلا إنترنت
}

/** يُستدعى مرة واحدة عند بدء التطبيق: يفحص بعد الفتح، وعند العودة إليه أو عودة الإنترنت، وكل 10 دقائق */
export function watchForUpdates(): void {
  const running = buildTag(document.documentElement.outerHTML);
  if (!running) return;
  let last = 0;
  const check = async () => {
    if (available || document.visibilityState !== 'visible' || Date.now() - last < MIN_GAP) return;
    last = Date.now();
    if (!(await checkForUpdate(running))) return;
    available = true;
    listeners.forEach(l => l());
  };
  const run = () => { void check(); };
  setTimeout(run, FIRST_CHECK);
  setInterval(run, EVERY);
  document.addEventListener('visibilitychange', run);
  window.addEventListener('online', run);
}
