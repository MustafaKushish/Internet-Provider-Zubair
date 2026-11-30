// الطباعة بدون نافذة من تطبيق ويندوز:
// 1) طابعة شبكة بعنوان IP (منفذ 9100): البون يُرسم كصورة بعرض نقاط الطابعة ويُرسل بأوامر ESC/POS
// 2) طابعة ويندوز مثبتة: طباعة صامتة للصفحة (الصفحة تُظهر البون وحده أثناء الطباعة)
'use strict';
const { BrowserWindow, ipcMain } = require('electron');
const net = require('net');
const { toMonoRaster, trimBottom, buildJob, isPrivateIPv4 } = require('./escpos');
const { checkHosts } = require('./probe');

const DOTS_PER_CSS_PX = 203 / 96; // 203 dpi ↔ 96 px لكل إنش: 72 مم = 576 نقطة
const WIDTHS = new Set([384, 576]);  // 58 مم / 80 مم

async function renderToRaster(html, widthDots) {
  const w = new BrowserWindow({
    show: false, width: widthDots, height: 1200, useContentSize: true,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    w.webContents.setZoomFactor(DOTS_PER_CSS_PX);
    const cssHeight = await w.webContents.executeJavaScript(`(async () => {
      await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 4000))]);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return Math.ceil(document.documentElement.scrollHeight);
    })()`);
    const height = Math.min(6000, Math.ceil(cssHeight * DOTS_PER_CSS_PX) + 4);
    w.setContentSize(widthDots, height);
    await new Promise(r => setTimeout(r, 300));
    let img = await w.webContents.capturePage();
    if (img.getSize().width !== widthDots) img = img.resize({ width: widthDots, quality: 'best' });
    const { width, height: h } = img.getSize();
    return trimBottom(toMonoRaster(img.toBitmap(), width, h));
  } finally {
    w.destroy();
  }
}

function sendRaw(host, port, data) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    const fail = msg => { socket.destroy(); reject(new Error(msg)); };
    socket.setTimeout(10000, () => fail('timeout'));
    socket.on('error', e => fail(e.code || e.message));
    socket.on('connect', () => socket.end(data));
    socket.on('close', hadError => { if (!hadError) resolve(); });
  });
}

const ERR_AR = {
  timeout: 'الطابعة لا ترد. تأكد أنها مشغلة وعلى نفس الشبكة.',
  ECONNREFUSED: 'الطابعة رفضت الاتصال. تأكد من رقم المنفذ (عادة 9100).',
  EHOSTUNREACH: 'لا يمكن الوصول إلى عنوان الطابعة. تأكد من عنوان IP والشبكة.',
  ENETUNREACH: 'الشبكة غير متاحة. تأكد من اتصال الحاسوب بالشبكة.',
};

function registerPrintIpc(isInternal) {
  const allowed = e => !!e.senderFrame && isInternal(e.senderFrame.url);

  ipcMain.handle('kashish:list-printers', async e => {
    if (!allowed(e)) return [];
    const list = await e.sender.getPrintersAsync();
    return list.map(p => ({ name: p.name, displayName: p.displayName || p.name, isDefault: !!p.isDefault }));
  });

  ipcMain.handle('kashish:print-windows', (e, opts) => new Promise(resolve => {
    if (!allowed(e)) return resolve({ ok: false, error: 'غير مسموح' });
    const deviceName = typeof opts?.deviceName === 'string' ? opts.deviceName.slice(0, 200) : '';
    e.sender.print(
      { silent: true, printBackground: true, deviceName: deviceName || undefined, margins: { marginType: 'none' }, copies: 1 },
      (ok, reason) => resolve(ok ? { ok: true } : { ok: false, error: reason || 'فشلت الطباعة' }),
    );
  }));

  // مراقبة الأبراج: عناوين محلية فقط
  ipcMain.handle('kashish:check-hosts', async (e, hosts) => (allowed(e) ? checkHosts(hosts) : {}));

  ipcMain.handle('kashish:print-network', async (e, opts) => {
    if (!allowed(e)) return { ok: false, error: 'غير مسموح' };
    const host = String(opts?.host || '').trim();
    const port = Number(opts?.port) || 9100;
    const widthDots = Number(opts?.widthDots);
    const htmls = Array.isArray(opts?.htmls) ? opts.htmls : [];
    if (!isPrivateIPv4(host)) return { ok: false, error: 'عنوان الطابعة يجب أن يكون عنوان شبكة محلية مثل 192.168.1.100' };
    if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: 'رقم المنفذ غير صحيح' };
    if (!WIDTHS.has(widthDots)) return { ok: false, error: 'عرض الورق غير مدعوم' };
    if (!htmls.length || htmls.length > 3 || htmls.some(h => typeof h !== 'string' || h.length > 300000)) return { ok: false, error: 'بيانات البون غير صحيحة' };
    try {
      const rasters = [];
      for (const html of htmls) rasters.push(await renderToRaster(html, widthDots));
      await sendRaw(host, port, buildJob(rasters));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: ERR_AR[err.message] || `تعذرت الطباعة (${err.message})` };
    }
  });
}

module.exports = { registerPrintIpc };
