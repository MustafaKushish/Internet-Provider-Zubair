import { useEffect, useState } from 'react';
import type { OutageLog } from '../../shared/towerUptime';
import { apiRequest, PREVIEW_MODE } from '../sync/api';

/** سجل انقطاعات الأبراج من الخادم (آخر 30 يوماً) لنسبة التوفر. null = لا مراقبة أو لا اتصال */
export function useTowerUptime(enabled: boolean): OutageLog | null {
  const [log, setLog] = useState<OutageLog | null>(null);
  useEffect(() => {
    if (!enabled || PREVIEW_MODE) return;
    let alive = true;
    apiRequest<{ since: number | null; items: OutageLog['items'] }>('/api/towers/uptime')
      .then(r => { if (alive && r.since) setLog({ since: r.since, items: r.items || [] }); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [enabled]);
  return log;
}
