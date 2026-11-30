// فحص الأبراج من حاسوب المحل (الشبكة المحلية): اتصال TCP بجهاز البرج.
// الجهاز يعمل إذا قبل الاتصال أو رفضه (رفض = الجهاز موجود ويرد)، ومتوقف إذا لم يرد أو لا يمكن الوصول إليه.
'use strict';
const net = require('net');
const { isPrivateIPv4 } = require('./escpos');

/** رمز خطأ الاتصال → هل الجهاز يرد؟ (دالة صرفة، مختبرة) */
function isAliveError(code) {
  return code === 'ECONNREFUSED' || code === 'ECONNRESET';
}

function probe(host, port = 80, timeoutMs = 2500) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const s = net.connect({ host, port });
    let done = false;
    const finish = up => { if (done) return; done = true; s.destroy(); resolve({ up, ms: Date.now() - t0 }); };
    s.setTimeout(timeoutMs, () => finish(false));
    s.on('connect', () => finish(true));
    s.on('error', e => finish(isAliveError(e.code)));
  });
}

/** يفحص حتى 40 عنواناً محلياً بالتوازي (عنوانان إضافيان لكل جهاز: 80 ثم 8291 لميكروتك) */
async function checkHosts(hosts) {
  const list = [...new Set((Array.isArray(hosts) ? hosts : []).map(h => String(h).trim()).filter(isPrivateIPv4))].slice(0, 40);
  const out = {};
  await Promise.all(list.map(async h => {
    let r = await probe(h, 80);
    if (!r.up) r = await probe(h, 8291);
    out[h] = r;
  }));
  return out;
}

module.exports = { isAliveError, probe, checkHosts };
