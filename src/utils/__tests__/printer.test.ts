import { describe, expect, it } from 'vitest';
import { createRequire } from 'module';
import { copiesAr, copyLabels, isPrivateIPv4, paperDots, parsePrinterPrefs } from '../printer';

const require = createRequire(import.meta.url);
const escpos = require('../../../desktop/escpos.js');

describe('printer prefs', () => {
  it('defaults: 80 mm, 2 copies, network mode, port 9100', () => {
    expect(parsePrinterPrefs(null)).toEqual({ paper: 80, ads: true, copies: 2, mode: 'network', host: '', port: 9100, printerName: '' });
    expect(parsePrinterPrefs({ paper: 58, copies: 3, mode: 'windows', host: ' 192.168.1.50 ', port: 'x', ads: false }))
      .toMatchObject({ paper: 58, copies: 3, mode: 'windows', host: '192.168.1.50', port: 9100, ads: false });
  });
  it('labels, Arabic copies, dots', () => {
    expect(copyLabels(1)).toEqual([undefined]);
    expect(copyLabels(2)).toEqual(['نسخة المشترك', 'نسخة المحل']);
    expect([1, 2, 3].map(copiesAr)).toEqual(['نسخة واحدة', 'نسختين', '3 نسخ']);
    expect([paperDots(80), paperDots(58)]).toEqual([576, 384]);
  });
  it('only local network addresses (web and desktop agree)', () => {
    for (const h of ['192.168.1.87', '192.168.123.100', '10.0.0.5', '172.20.1.1']) {
      expect(isPrivateIPv4(h)).toBe(true); expect(escpos.isPrivateIPv4(h)).toBe(true);
    }
    for (const h of ['8.8.8.8', '172.32.0.1', '192.168.1.300', 'printer.local', '']) {
      expect(isPrivateIPv4(h)).toBe(false); expect(escpos.isPrivateIPv4(h)).toBe(false);
    }
  });
});

describe('ESC/POS raster', () => {
  it('turns dark pixels into bits, trims white bottom, adds feed + cut per copy', () => {
    const w = 16, h = 3;
    const bgra = Buffer.alloc(w * h * 4, 255);
    const black = (x: number, y: number) => { const i = (y * w + x) * 4; bgra[i] = bgra[i + 1] = bgra[i + 2] = 0; };
    black(0, 0); black(9, 0); black(15, 1); // row 2 stays white
    const r = escpos.trimBottom(escpos.toMonoRaster(bgra, w, h));
    expect(r.widthBytes).toBe(2);
    expect(r.height).toBe(2);
    expect([...r.data]).toEqual([0x80, 0x40, 0x00, 0x01]);
    const job: Buffer = escpos.buildJob([r, r]);
    expect([...job.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...job.subarray(2, 10)]).toEqual([0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0]);
    const cuts = [...job].map((_, i) => job.subarray(i, i + 4).equals(Buffer.from([0x1d, 0x56, 0x42, 0x00]))).filter(Boolean).length;
    expect(cuts).toBe(2);
  });
});
