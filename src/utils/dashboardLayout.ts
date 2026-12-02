/*
 * ترتيب وإخفاء بطاقات لوحة المؤشرات لكل مستخدم على هذا الجهاز. دوال صرفة (مختبرة) + حفظ آمن.
 */

export interface DashLayout { order: string[]; hidden: string[] }

const key = (user: string) => `sas_plus_dash_layout_v1_${user}`;

/** الترتيب الفعلي: المحفوظ أولاً (المعروف منه فقط)، ثم البطاقات الجديدة بترتيبها الافتراضي */
export function orderedIds(ids: string[], layout: DashLayout): string[] {
  const known = layout.order.filter(id => ids.includes(id));
  return [...known, ...ids.filter(id => !known.includes(id))];
}

export function toggleHidden(layout: DashLayout, id: string): DashLayout {
  const hidden = layout.hidden.includes(id) ? layout.hidden.filter(x => x !== id) : [...layout.hidden, id];
  return { ...layout, hidden };
}

/** ينقل بطاقة خطوة للأعلى (-1) أو للأسفل (+1) */
export function moveCard(layout: DashLayout, ids: string[], id: string, dir: -1 | 1): DashLayout {
  const order = orderedIds(ids, layout);
  const i = order.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return { ...layout, order };
  [order[i], order[j]] = [order[j], order[i]];
  return { ...layout, order };
}

export const EMPTY_LAYOUT: DashLayout = { order: [], hidden: [] };

export function loadLayout(user: string): DashLayout {
  try {
    const v = JSON.parse(localStorage.getItem(key(user)) || 'null');
    if (v && Array.isArray(v.order) && Array.isArray(v.hidden)) return { order: v.order.map(String), hidden: v.hidden.map(String) };
  } catch { /* تخزين غير متاح */ }
  return EMPTY_LAYOUT;
}

export function saveLayout(user: string, layout: DashLayout): void {
  try { localStorage.setItem(key(user), JSON.stringify(layout)); } catch { /* تخزين غير متاح */ }
}
