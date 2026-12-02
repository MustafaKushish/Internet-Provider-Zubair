/*
 * سجل انقطاعات الأبراج (من تطبيق ويندوز عبر /api/towers/status) ونسبة التوفر.
 * دوال صرفة يستعملها الخادم (لتحديث السجل) والواجهة (لحساب النسبة). لا تستورد من src أو worker.
 */

export interface Outage { name: string; from: number; to?: number }
export interface OutageLog { since: number; items: Outage[] }

const DAY_MS = 86_400_000;
export const OUTAGE_KEEP_MS = 60 * DAY_MS;
const MAX_ITEMS = 500;

/** يفتح انقطاعاً لكل برج توقف للتو ويغلق انقطاع كل برج عاد، ثم يحذف القديم */
export function updateOutages(log: OutageLog | null, down: string[], now: number): OutageLog {
  const cur: OutageLog = { since: log?.since || now, items: Array.isArray(log?.items) ? log!.items.map(o => ({ ...o })) : [] };
  const downSet = new Set(down);
  for (const o of cur.items) if (o.to === undefined && !downSet.has(o.name)) o.to = now;
  for (const name of downSet) if (!cur.items.some(o => o.name === name && o.to === undefined)) cur.items.push({ name, from: now });
  cur.items = cur.items.filter(o => o.to === undefined || o.to >= now - OUTAGE_KEEP_MS).slice(-MAX_ITEMS);
  return cur;
}

export interface UptimeStat { pct: number | null; outages: number; downMs: number }

/**
 * نسبة التوفر لكل برج خلال آخر `days` يوماً (أو منذ بدء المراقبة إن كان أقرب).
 * أقل من ساعة مراقبة = لا نسبة بعد (null).
 */
export function uptimeStats(log: OutageLog | null, names: string[], now: number, days = 30): Record<string, UptimeStat> {
  const out: Record<string, UptimeStat> = {};
  const start = Math.max(now - days * DAY_MS, log?.since ?? now);
  const span = now - start;
  for (const name of names) {
    let downMs = 0, outages = 0;
    for (const o of log?.items || []) {
      if (o.name !== name) continue;
      const a = Math.max(o.from, start), b = Math.min(o.to ?? now, now);
      if (b > a) { downMs += b - a; outages++; }
    }
    out[name] = { pct: span < 3_600_000 ? null : Math.round((1 - downMs / span) * 1000) / 10, outages, downMs };
  }
  return out;
}
