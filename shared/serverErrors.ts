/*
 * سجل أخطاء الخادم (آخر 30) حتى نعرف سبب «خطأ داخلي في الخادم» دون الوصول إلى سجلات Cloudflare.
 * دوال صرفة يستعملها الخادم والواجهة. لا تستورد من src أو worker.
 */

export interface ServerErrorEntry { at: number; method: string; path: string; message: string; ref: string; transient: boolean }

export const ERROR_LOG_MAX = 30;

/** أخطاء مؤقتة من قاعدة البيانات أو الشبكة: يكفي إعادة المحاولة بعد لحظات */
const TRANSIENT = [/overloaded/i, /network connection lost/i, /connection reset/i, /timed? ?out/i, /temporarily/i, /try again/i, /storage operation exceeded/i, /internal error.*reference/i];

export function isTransientError(message: string): boolean {
  return TRANSIENT.some(re => re.test(message));
}

/** مسار بلا معرّفات أو توقيعات (لا بيانات شخصية في السجل) */
export function safePath(path: string): string {
  return path
    .replace(/^(\/api\/public\/account\/)[^/]+\/[0-9a-f]+/, '$1:id/:sig')
    .replace(/\/\d+(?=\/|$)/g, '/:n')
    .replace(/(\/api\/users\/)[^/]+/, '$1:id')
    .slice(0, 80);
}

export function appendError(log: ServerErrorEntry[] | null, entry: ServerErrorEntry): ServerErrorEntry[] {
  const list = Array.isArray(log) ? log : [];
  return [entry, ...list].slice(0, ERROR_LOG_MAX);
}
