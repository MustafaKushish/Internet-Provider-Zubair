import type { TowerPoint } from '../types/isp';
import { isPrivateIPv4 } from './printer';

/**
 * حالة الأبراج (من تطبيق ويندوز في المحل): مخزن صغير في الذاكرة + دوال صرفة للانتقالات (مختبرة).
 * «متوقف» فقط بعد فحصين فاشلين متتاليين حتى لا تُطلق إنذارات من انقطاع لحظي.
 */
export interface TowerState { up: boolean; ms?: number; since: number; fails: number }
export type TowerStatus = Record<string, TowerState>;

export const monitoredTowers = (towers: TowerPoint[]) => towers.filter(t => t.monitorHost && isPrivateIPv4(t.monitorHost));

export const DOWN_AFTER_FAILS = 2;

/** يدمج نتيجة فحص جديدة ويعيد الأبراج التي توقفت أو عادت للتو */
export function applyCheck(prev: TowerStatus, towers: TowerPoint[], results: Record<string, { up: boolean; ms: number }>, now: number) {
  const next: TowerStatus = {};
  const wentDown: string[] = [];
  const cameUp: string[] = [];
  for (const t of monitoredTowers(towers)) {
    const r = results[t.monitorHost!.trim()];
    const old = prev[t.id];
    if (!r) { if (old) next[t.id] = old; continue; }
    const fails = r.up ? 0 : (old?.fails ?? 0) + 1;
    const wasUp = old ? old.up : true;
    const isUp = r.up || fails < DOWN_AFTER_FAILS;
    next[t.id] = { up: isUp, ms: r.up ? r.ms : undefined, fails, since: old && old.up === isUp ? old.since : now };
    if (wasUp && !isUp) wentDown.push(t.id);
    if (old && !old.up && isUp) cameUp.push(t.id);
  }
  return { next, wentDown, cameUp };
}

export const downTowerNames = (status: TowerStatus, towers: TowerPoint[]) =>
  towers.filter(t => status[t.id] && !status[t.id].up).map(t => t.name);

let state: { status: TowerStatus; lastCheck: number | null; active: boolean } = { status: {}, lastCheck: null, active: false };
const listeners = new Set<() => void>();
export const subscribeTowers = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getTowerState = () => state;
export function setTowerState(next: Partial<typeof state>) { state = { ...state, ...next }; listeners.forEach(l => l()); }
