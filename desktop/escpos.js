// ESC/POS للطابعات الحرارية (Xprinter وغيرها): الصورة تتحول إلى نقاط سوداء/بيضاء وتُرسل كأمر GS v 0.
// العربية تُطبع كصورة، فلا حاجة لصفحات ترميز أو خطوط داخل الطابعة. دوال صرفة (مختبرة).
'use strict';

/** BGRA (من nativeImage.toBitmap) → صفوف بت: 1 = نقطة سوداء */
function toMonoRaster(bgra, width, height, threshold = 170) {
  const widthBytes = Math.ceil(width / 8);
  const data = Buffer.alloc(widthBytes * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = bgra[i + 3] / 255;
      // الشفاف = أبيض
      const lum = (0.114 * bgra[i] + 0.587 * bgra[i + 1] + 0.299 * bgra[i + 2]) * a + 255 * (1 - a);
      if (lum < threshold) data[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { widthBytes, height, data };
}

/** يحذف الأسطر البيضاء في آخر الصورة (توفير ورق) */
function trimBottom(r) {
  let h = r.height;
  while (h > 1) {
    const row = r.data.subarray((h - 1) * r.widthBytes, h * r.widthBytes);
    if (row.some(b => b !== 0)) break;
    h--;
  }
  return { widthBytes: r.widthBytes, height: h, data: r.data.subarray(0, h * r.widthBytes) };
}

const BAND = 128; // صفوف لكل أمر (ذاكرة الطابعات الصغيرة)

/** نسخ متتالية، كل نسخة: صورة ثم تغذية ثم قص */
function buildJob(rasters, opts = {}) {
  const feed = opts.feed ?? 4;
  const parts = [Buffer.from([0x1b, 0x40])]; // ESC @ تهيئة
  for (const r of rasters) {
    for (let y = 0; y < r.height; y += BAND) {
      const rows = Math.min(BAND, r.height - y);
      parts.push(Buffer.from([0x1d, 0x76, 0x30, 0x00, r.widthBytes & 0xff, r.widthBytes >> 8, rows & 0xff, rows >> 8]));
      parts.push(r.data.subarray(y * r.widthBytes, (y + rows) * r.widthBytes));
    }
    parts.push(Buffer.from([0x1b, 0x64, feed])); // ESC d n: تغذية
    if (opts.cut !== false) parts.push(Buffer.from([0x1d, 0x56, 0x42, 0x00])); // GS V B: قص
  }
  return Buffer.concat(parts);
}

/** فقط عناوين الشبكة المحلية (لا يُرسل شيء إلى الإنترنت) */
function isPrivateIPv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(host || '').trim());
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some(n => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

module.exports = { toMonoRaster, trimBottom, buildJob, isPrivateIPv4 };
