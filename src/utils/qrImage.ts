/**
 * تجهيز صورة QR المرفوعة (لقطة شاشة من تطبيق Super Qi): أبيض وأسود صافٍ، قص الهوامش البيضاء،
 * وتصغير بحيث تبقى المربعات حادة (بدون تنعيم) وحجمها صغير لحفظه في الإعدادات ومزامنته.
 */
export async function processQrImage(file: File, maxSide = 360): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('تعذرت قراءة الصورة'));
      i.src = url;
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    const src = document.createElement('canvas');
    src.width = w; src.height = h;
    const sctx = src.getContext('2d', { willReadFrequently: true })!;
    sctx.drawImage(img, 0, 0);
    const px = sctx.getImageData(0, 0, w, h).data;
    // عتبة بين أغمق وأفتح لون في الصورة
    let min = 255, max = 0;
    for (let i = 0; i < px.length; i += 4) {
      const l = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      if (l < min) min = l;
      if (l > max) max = l;
    }
    const t = (min + max) / 2;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    const dark = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < t) {
        dark[y * w + x] = 1;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) throw new Error('لا يوجد رمز في الصورة');
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const pad = Math.round(Math.max(cw, ch) * 0.06); // هامش هادئ حول الرمز
    const scale = Math.min(1, maxSide / (Math.max(cw, ch) + 2 * pad));
    const ow = Math.round((cw + 2 * pad) * scale), oh = Math.round((ch + 2 * pad) * scale);
    const out = document.createElement('canvas');
    out.width = ow; out.height = oh;
    const octx = out.getContext('2d')!;
    const od = octx.createImageData(ow, oh);
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      const sx = Math.floor(x / scale) - pad + x0, sy = Math.floor(y / scale) - pad + y0;
      const isDark = sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1 && dark[sy * w + sx] === 1;
      const o = (y * ow + x) * 4;
      const v = isDark ? 0 : 255;
      od.data[o] = od.data[o + 1] = od.data[o + 2] = v; od.data[o + 3] = 255;
    }
    octx.putImageData(od, 0, 0);
    return out.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** قراءة محتوى QR إن كان المتصفح يدعم BarcodeDetector (كروم أندرويد وماك)؛ وإلا null */
export async function readQrText(dataUrl: string): Promise<string | null> {
  const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(src: ImageBitmapSource): Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
  if (!BD) return null;
  try {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const codes = await new BD({ formats: ['qr_code'] }).detect(img);
    return codes[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}
