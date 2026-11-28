// جسر صغير وآمن بين المنظومة وتطبيق ويندوز: الطباعة فقط (لا وصول للملفات أو النظام)
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kashishDesktop', {
  version: 1,
  listPrinters: () => ipcRenderer.invoke('kashish:list-printers'),
  printWindows: opts => ipcRenderer.invoke('kashish:print-windows', opts),
  printNetwork: opts => ipcRenderer.invoke('kashish:print-network', opts),
});
