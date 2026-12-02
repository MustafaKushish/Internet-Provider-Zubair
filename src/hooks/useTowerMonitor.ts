import { useEffect } from 'react';
import type { TowerPoint } from '../types/isp';
import { desktopBridge } from '../utils/printer';
import { applyCheck, downTowerNames, getTowerState, monitoredTowers, setTowerState } from '../utils/towerMonitor';
import { notify } from '../components/ui/Dialogs';
import { apiRequest } from '../sync/api';

const EVERY_MS = 2 * 60_000;

/** يفحص أجهزة الأبراج كل دقيقتين من تطبيق ويندوز (الشبكة المحلية) ويبلّغ عند التوقف والعودة */
export function useTowerMonitor(towers: TowerPoint[], active: boolean) {
  const key = JSON.stringify(towers.map(t => [t.id, t.name, t.monitorHost || '']));
  useEffect(() => {
    const bridge = desktopBridge();
    if (!active || !bridge?.checkHosts) { setTowerState({ active: false }); return; }
    setTowerState({ active: true });
    const list = monitoredTowers(towers);
    if (!list.length) return;
    let stopped = false;
    // أول فحص يُبلَّغ دائماً حتى يبدأ الخادم سجل التوفر من لحظة تشغيل المراقبة
    let reported = false;
    const run = async () => {
      let results: Record<string, { up: boolean; ms: number }>;
      try { results = await bridge.checkHosts!(list.map(t => t.monitorHost!.trim())); } catch { return; }
      if (stopped) return;
      const { next, wentDown, cameUp } = applyCheck(getTowerState().status, towers, results, Date.now());
      setTowerState({ status: next, lastCheck: Date.now() });
      const name = (id: string) => towers.find(t => t.id === id)?.name || '';
      wentDown.forEach(id => notify(`البرج «${name(id)}» لا يستجيب. تحقق من الكهرباء والجهاز.`, 'error'));
      cameUp.forEach(id => notify(`البرج «${name(id)}» عاد للعمل.`, 'success'));
      // إشعار فوري لهاتف المدير والمحاسب عبر الخادم
      if (!reported || wentDown.length || cameUp.length) {
        reported = true;
        apiRequest('/api/towers/status', { method: 'POST', body: { down: downTowerNames(next, towers) } }).catch(() => undefined);
      }
    };
    void run();
    const iv = setInterval(() => { void run(); }, EVERY_MS);
    return () => { stopped = true; clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);
}
