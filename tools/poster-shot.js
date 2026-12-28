// التقاط صورة ملصق HTML بدقة ثابتة — رسم خارج الشاشة (offscreen)
// لا يتأثر بحجم الشاشة أو شريط المهام أو موضع النافذة.
// الاستخدام: npx electron tools/poster-shot.js <out.png> <src.html> [w] [h]
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const OUT = process.argv[2] || path.join(os.tmpdir(), 'noor-poster.png');
const SRC = process.argv[3] || path.join(os.tmpdir(), 'noor-poster.html');
const W = Number(process.argv[4]) || 1080;
const H = Number(process.argv[5]) || 1080;

app.disableHardwareAcceleration();

function waitPaint(win, ms = 6000) {
  return new Promise(resolve => {
    const t = setTimeout(() => { win.webContents.removeListener('paint', onPaint); resolve('timeout'); }, ms);
    function onPaint() { clearTimeout(t); win.webContents.removeListener('paint', onPaint); resolve('painted'); }
    win.webContents.on('paint', onPaint);
  });
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 400,
    height: 300,
    show: false,          // رسم خارج الشاشة: لا قيود موضع
    frame: false,
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // الحدود تُضبط بعد الإنشاء لأن التهيئة تُقيّد الارتفاع بمساحة العمل (شريط المهام)
  win.setBounds({ x: 0, y: -200, width: W, height: H });
  win.webContents.setFrameRate(60);

  await win.loadFile(SRC);

  const state = await win.webContents.executeJavaScript(`
    (async () => {
      try { await document.fonts.ready; } catch (e) {}
      const imgs = [...document.images];
      await Promise.all(imgs.map(i => i.complete && i.naturalWidth
        ? null
        : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 8000); })));
      await new Promise(r => setTimeout(r, 300));
      const cta = document.querySelector('.cta');
      const dedi = document.querySelector('.dedi');
      return JSON.stringify({
        imgs: imgs.length,
        broken: imgs.filter(i => !i.naturalWidth).map(i => i.getAttribute('src')),
        fonts: document.fonts.status,
        dediTop: dedi ? Math.round(dedi.getBoundingClientRect().top) : null,
        ctaBottom: cta ? Math.round(cta.getBoundingClientRect().bottom) : null,
        viewport: [innerWidth, innerHeight],
      });
    })()
  `).catch(e => String(e));
  console.log('POSTER_STATE:' + state);

  await waitPaint(win);
  await new Promise(r => setTimeout(r, 700)); // إطار مستقر قبل الالتقاط

  const image = await win.webContents.capturePage();
  const sz = image.getSize();
  if (sz.width !== W || sz.height !== H) {
    console.log(`POSTER_SIZE_MISMATCH: got ${sz.width}x${sz.height} expected ${W}x${H}`);
  }
  fs.writeFileSync(OUT, image.toPNG());
  console.log(`POSTER_SAVED:${OUT} ${sz.width}x${sz.height} ${fs.statSync(OUT).size} bytes`);
  app.quit();
});
