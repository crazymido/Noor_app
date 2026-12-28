// يرسم أيقونة التطبيق (PNG) عبر Electron canvas ثم يخرج
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const OUT = path.join(__dirname, '..', 'assets', 'icon.png');

const HTML = `
<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;overflow:hidden;background:transparent;width:512px;height:512px}
canvas{display:block}
</style></head><body>
<canvas id="c" width="512" height="512"></canvas>
<script>
const c = document.getElementById('c'), x = c.getContext('2d');
// خلفية متدرجة
const g = x.createLinearGradient(0, 0, 512, 512);
g.addColorStop(0, '#123529'); g.addColorStop(0.5, '#0e1f19'); g.addColorStop(1, '#0a1310');
x.fillStyle = g; x.fillRect(0, 0, 512, 512);
// إطار مزدوج
x.strokeStyle = 'rgba(226,194,117,0.85)'; x.lineWidth = 10;
roundRect(x, 34, 34, 444, 444, 88); x.stroke();
x.strokeStyle = 'rgba(226,194,117,0.35)'; x.lineWidth = 3;
roundRect(x, 56, 56, 400, 400, 70); x.stroke();
// نجمة ثمانية باهتة
x.save(); x.translate(256, 256); x.rotate(Math.PI / 8);
x.strokeStyle = 'rgba(226,194,117,0.16)'; x.lineWidth = 6;
x.strokeRect(-150, -150, 300, 300);
x.rotate(Math.PI / 4);
x.strokeRect(-150, -150, 300, 300);
x.restore();
// توهج
const glow = x.createRadialGradient(256, 250, 10, 256, 250, 240);
glow.addColorStop(0, 'rgba(226,194,117,0.28)'); glow.addColorStop(1, 'rgba(226,194,117,0)');
x.fillStyle = glow; x.fillRect(0, 0, 512, 512);
// الحرف ن
x.font = '700 300px "Segoe UI", "Traditional Arabic", sans-serif';
x.textAlign = 'center'; x.textBaseline = 'middle';
x.shadowColor = 'rgba(226,194,117,0.9)'; x.shadowBlur = 40;
const tg = x.createLinearGradient(0, 130, 0, 400);
tg.addColorStop(0, '#f6e6bd'); tg.addColorStop(1, '#d9b463');
x.fillStyle = tg;
x.fillText('ن', 256, 250);
x.shadowBlur = 0;

function roundRect(ctx, a, b, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(a + r, b);
  ctx.arcTo(a + w, b, a + w, b + h, r);
  ctx.arcTo(a + w, b + h, a, b + h, r);
  ctx.arcTo(a, b + h, a, b, r);
  ctx.arcTo(a, b, a + w, b, r);
  ctx.closePath();
}
</script>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(HTML));
  await new Promise(r => setTimeout(r, 600));
  const img = await win.webContents.capturePage();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, img.toPNG());
  console.log('ICON_SAVED:' + OUT);
  app.quit();
});
