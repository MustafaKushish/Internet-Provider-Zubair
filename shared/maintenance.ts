/**
 * الفني يسجّل تنفيذ صيانة البرج فقط: نأخذ نسخة البرج الحالية ونطبّق عليها تواريخ التنفيذ الأحدث لا غير.
 * نسخة الفني قد تكون قديمة (بلا إنترنت عند البرج)، فلا تُعتمد بقية حقولها ولا تُرفض عمليته بسببها.
 * دالة صرفة يستعملها التطبيق والخادم. تعيد null إن لم يكن هناك تنفيذ جديد صالح.
 */
export function mergeMaintenanceDone<T extends { maintenance?: any[] }>(current: T, incoming: any, by: string, today: string): T | null {
  const sent = new Map<string, string>();
  for (const t of Array.isArray(incoming?.maintenance) ? incoming.maintenance : []) {
    if (t && typeof t.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(t.lastDone || ''))) sent.set(t.id, t.lastDone);
  }
  let changed = false;
  const maintenance = (current.maintenance || []).map(t => {
    const done = sent.get(t.id);
    if (!done || done > today || done <= (t.lastDone || '')) return t;
    changed = true;
    return { ...t, lastDone: done, lastBy: by };
  });
  return changed ? { ...current, maintenance } : null;
}
