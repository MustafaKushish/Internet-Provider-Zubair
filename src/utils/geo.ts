/**
 * مواقع المشتركين والأبراج: قراءة إحداثيات من نص أو رابط خرائط، ورابط ملاحة. دوال صرفة (مختبرة).
 */
export interface LatLng { lat: number; lng: number }

export const ZUBAIR_CENTER: LatLng = { lat: 30.3892, lng: 47.7018 };

const valid = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

/** «30.39, 47.70» أو رابط Google/Apple Maps فيه الإحداثيات (@lat,lng أو q=lat,lng أو ll=lat,lng) */
export function parseLatLng(text: string): LatLng | null {
  const t = (text || '').trim().replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/،/g, ',');
  const patterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|query|destination|daddr)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/,
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (m) {
      const lat = Number(m[1]), lng = Number(m[2]);
      if (valid(lat, lng)) return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
    }
  }
  return null;
}

export const hasLocation = (x: { lat?: number; lng?: number }): x is { lat: number; lng: number } =>
  typeof x.lat === 'number' && typeof x.lng === 'number' && valid(x.lat, x.lng);

/** المسافة المستقيمة بالكيلومتر (هافرسين) */
export function distanceKm(a: LatLng, b: LatLng): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** ملاحة من موقع الهاتف إلى الهدف */
export const navigationUrl = (p: LatLng) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;

export const formatLatLng = (p: LatLng) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
