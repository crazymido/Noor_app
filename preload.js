const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('noor', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: patch => ipcRenderer.invoke('settings:set', patch),
  getPrayerTimes: () => ipcRenderer.invoke('prayer:today'),
  detectLocation: () => ipcRenderer.invoke('location:detect'),
  getReciters: () => ipcRenderer.invoke('reciters:get'),
  testNotification: () => ipcRenderer.invoke('notify:test'),
  notifyAdhkar: (title, body) => ipcRenderer.invoke('notify:adhkar', { title, body }),
  sampleReminder: () => ipcRenderer.invoke('remind:sample'),
  remindStatus: () => ipcRenderer.invoke('remind:status'),
  // ويندوز فقط (غير معرّف على أندرويد → الواجهة تخفي العنصر)
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  setAutostart: on => ipcRenderer.invoke('autostart:set', on),
  // التحديث التلقائي (أيضًا ويندوز فقط)
  getVersion: () => ipcRenderer.invoke('app:version'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  onUpdateStatus: cb => {
    const h = (_e, s) => cb(s);
    ipcRenderer.on('update:status', h);
    return () => ipcRenderer.removeListener('update:status', h);
  },
  onTick: cb => {
    const h = () => cb();
    ipcRenderer.on('prayer:tick', h);
    return () => ipcRenderer.removeListener('prayer:tick', h);
  },
  // تنزيل التلاوات (استماع بدون إنترنت)
  dlDownload: (server, surah) => ipcRenderer.invoke('dl:one', { server, surah }),
  dlList: () => ipcRenderer.invoke('dl:list'),
  dlUri: (server, surah) => ipcRenderer.invoke('dl:uri', { server, surah }),
  dlDelete: opts => ipcRenderer.invoke('dl:delete', opts || {}),
  onDl: cb => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('dl:progress', h);
    ipcRenderer.on('dl:done', h);
    ipcRenderer.on('dl:error', h);
    return () => {
      ipcRenderer.removeListener('dl:progress', h);
      ipcRenderer.removeListener('dl:done', h);
      ipcRenderer.removeListener('dl:error', h);
    };
  },
  onAdhan: cb => {
    const h = (_e, url) => cb(url);
    ipcRenderer.on('adhan:play', h);
    return () => ipcRenderer.removeListener('adhan:play', h);
  },
});
