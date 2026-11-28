import qrcode from 'qrcode-generator';

/**
 * QR من النص المخزّن (مثل رمز الاستلام من Super Qi): يُرسم كـ SVG حاد بأي حجم، على الشاشة والبون والطابعة الحرارية.
 * التطبيق يقرأ محتوى الرمز فقط، فالرمز المعاد رسمه بنفس النص يعمل مثل الأصلي.
 */
export function qrSvg(text: string, margin = 4): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const size = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

export const qrSvgDataUrl = (text: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(text))}`;

/** قراءة محتوى QR من صورة (لقطة شاشة): BarcodeDetector إن وُجد، وإلا مكتبة jsQR (تُحمَّل عند الحاجة فقط) */
export async function decodeQrFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    type Detector = new (o: { formats: string[] }) => { detect(src: ImageBitmapSource): Promise<Array<{ rawValue: string }>> };
    const BD = (window as unknown as { BarcodeDetector?: Detector }).BarcodeDetector;
    if (BD) {
      try {
        const codes = await new BD({ formats: ['qr_code'] }).detect(img);
        if (codes[0]?.rawValue) return codes[0].rawValue;
      } catch { /* نجرب jsQR */ }
    }
    const scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    const { default: jsQR } = await import('jsqr');
    const res = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' });
    return res?.data || null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
