/**
 * إعدادات طباعة البون على هذا الجهاز + الجسر إلى تطبيق ويندوز (desktop/preload.js).
 * المتصفح لا يسمح بالطباعة بدون نافذة؛ تطبيق ويندوز يطبع مباشرة على طابعة الشبكة (IP) أو طابعة ويندوز.
 */
export type Paper = 80 | 58;
export type PrintMode = 'network' | 'windows';

export interface PrinterPrefs {
  paper: Paper;
  ads: boolean;
  copies: 1 | 2 | 3;
  mode: PrintMode;
  host: string;
  port: number;
  printerName: string;
}

export const DEFAULT_PRINTER_PREFS: PrinterPrefs = { paper: 80, ads: true, copies: 2, mode: 'network', host: '', port: 9100, printerName: '' };
const KEY = 'sas_plus_receipt_prefs_v1';

export function parsePrinterPrefs(raw: unknown): PrinterPrefs {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<PrinterPrefs>;
  const port = Number(p.port);
  return {
    paper: p.paper === 58 ? 58 : 80,
    ads: p.ads !== false,
    copies: p.copies === 1 || p.copies === 3 ? p.copies : 2,
    mode: p.mode === 'windows' ? 'windows' : 'network',
    host: typeof p.host === 'string' ? p.host.trim() : '',
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 9100,
    printerName: typeof p.printerName === 'string' ? p.printerName : '',
  };
}

export function loadPrinterPrefs(): PrinterPrefs {
  try { return parsePrinterPrefs(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return { ...DEFAULT_PRINTER_PREFS }; }
}
export function savePrinterPrefs(p: PrinterPrefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* التخزين غير متاح */ }
}

/** نفس قاعدة تطبيق ويندوز: عناوين الشبكة المحلية فقط */
export function isPrivateIPv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host.trim());
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some(n => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** عنوان كل نسخة: الأولى للمشترك والثانية للمحل */
export function copyLabels(copies: number): Array<string | undefined> {
  if (copies <= 1) return [undefined];
  return ['نسخة المشترك', 'نسخة المحل', 'نسخة إضافية'].slice(0, copies);
}

export function copiesAr(n: number): string {
  return n === 1 ? 'نسخة واحدة' : n === 2 ? 'نسختين' : `${n} نسخ`;
}

/** عرض الطباعة بالنقاط (203 dpi): 80 مم → 72 مم قابلة للطباعة */
export const paperDots = (paper: Paper) => (paper === 58 ? 384 : 576);

export interface DesktopPrinter { name: string; displayName: string; isDefault: boolean }
export interface PrintResult { ok: boolean; error?: string }
export interface DesktopBridge {
  version: number;
  listPrinters(): Promise<DesktopPrinter[]>;
  printWindows(o: { deviceName?: string }): Promise<PrintResult>;
  printNetwork(o: { host: string; port: number; widthDots: number; htmls: string[] }): Promise<PrintResult>;
  /** من الإصدار 1.2: فحص أجهزة الأبراج في الشبكة المحلية */
  checkHosts?(hosts: string[]): Promise<Record<string, { up: boolean; ms: number }>>;
}

export function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const b = (window as unknown as { kashishDesktop?: DesktopBridge }).kashishDesktop;
  return b && typeof b.printNetwork === 'function' ? b : null;
}

/** قواعد CSS الخاصة بالبون من صفحة المنظومة (لرسم البون في نافذة الطباعة الخفية) */
export function collectThermalCss(): string {
  const out: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const r of Array.from(rules)) {
      if (r instanceof CSSStyleRule && r.selectorText.includes('thermal')) out.push(r.cssText);
    }
  }
  return out.join('\n');
}

/** مستند HTML كامل لبون واحد (للطباعة عبر الشبكة) */
export function receiptHtmlDocument(receiptHtml: string, css: string): string {
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;900&display=block" rel="stylesheet">
<style>*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}svg{display:block}${css}</style></head>
<body>${receiptHtml}</body></html>`;
}
