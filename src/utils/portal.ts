/**
 * روابط صفحة المشترك (/k/<المعرّف>/<التوقيع>): التواقيع يحسبها الخادم (سرّ HMAC) وتُخزَّن هنا مؤقتاً للمكتب،
 * فتبقى رسائل الواتساب دوالاً متزامنة. بدون توقيع (مثلاً وضع المعاينة أو الفني) يختفي سطر الرابط من الرسالة.
 */
const KEY = 'sas_plus_portal_sigs_v1';
let sigs: Record<string, string> = (() => {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
})();

export function setPortalSigs(next: Record<string, string>): void {
  sigs = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* التخزين غير متاح */ }
}

export function portalLink(id: string, origin = typeof location !== 'undefined' ? location.origin : ''): string {
  const s = sigs[id];
  return s && origin ? `${origin}/k/${encodeURIComponent(id)}/${s}` : '';
}

/** يقرأ المعرّف والتوقيع من مسار الصفحة، أو null */
export function parsePortalPath(path: string): { id: string; sig: string } | null {
  const m = /^\/k\/([^/]+)\/([0-9a-f]{20})\/?$/.exec(path);
  if (!m) return null;
  try { return { id: decodeURIComponent(m[1]), sig: m[2] }; } catch { return null; }
}
