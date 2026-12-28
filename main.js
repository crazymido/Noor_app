const { app, BrowserWindow, Notification, Tray, Menu, ipcMain, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const adhan = require('adhan');

const IS_SHOT = process.argv.includes('--screenshot');
const SHOT_VIEW = (process.argv.find(a => a.startsWith('--view=')) || '').slice('--view='.length) || 'home';
// بدء التشغيل التلقائي مع ويندوز: يبدأ مباشرة في الشريط الجانبي بدون إظهار النافذة
const IS_HIDDEN = process.argv.includes('--hidden');

// في وضع لقطات الشاشة: مجلد ملفات مستقل حتى لا يتعارض مع نسخة مفتوحة أخرى
if (IS_SHOT) {
  const shotProfile = path.join(require('os').tmpdir(), 'noor-shot-profile');
  app.commandLine.appendSwitch('user-data-dir', shotProfile);
}

// محتوى التذكير الدوري (آيات · أدعية · أذكار)
const REMIND = require('./src/data/reminders.json');

app.setAppUserModelId('com.noor.app');

/* ------------------------- إعدادات ------------------------- */
const DEFAULT_SETTINGS = require('./src/data/defaults.json');

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    return deepMerge(structuredClone(DEFAULT_SETTINGS), raw);
  } catch {
    // نقل الإعدادات من النسخة السابقة (noor-app) عند أول تشغيل بعد التثبيت
    try {
      const legacyFile = path.join(app.getPath('appData'), 'noor-app', 'settings.json');
      if (legacyFile !== settingsFile()) {
        const raw = JSON.parse(fs.readFileSync(legacyFile, 'utf8'));
        const merged = deepMerge(structuredClone(DEFAULT_SETTINGS), raw);
        fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
        fs.writeFileSync(settingsFile(), JSON.stringify(merged, null, 2), 'utf8');
        return merged;
      }
    } catch (e) {}
    return structuredClone(DEFAULT_SETTINGS);
  }
}

function deepMerge(base, extra) {
  if (!extra || typeof extra !== 'object') return base;
  for (const k of Object.keys(extra)) {
    const v = extra[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      deepMerge(base[k], v);
    } else {
      base[k] = v;
    }
  }
  return base;
}

let settings = loadSettings();

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2), 'utf8');
  } catch (e) {
    console.error('save settings failed', e);
  }
}

/* ------------------------- أوقات الصلاة ------------------------- */
const PRAYERS = [
  { key: 'fajr', label: 'الفجر' },
  { key: 'sunrise', label: 'الشروق', silent: true },
  { key: 'dhuhr', label: 'الظهر' },
  { key: 'asr', label: 'العصر' },
  { key: 'maghrib', label: 'المغرب' },
  { key: 'isha', label: 'العشاء' },
];

function calcParams() {
  const Method = adhan.CalculationMethod[settings.method] || adhan.CalculationMethod.MuslimWorldLeague;
  const params = Method();
  params.madhab = settings.madhab === 'Hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  return params;
}

function prayerTimesFor(date) {
  const { lat, lng } = settings.location;
  const times = new adhan.PrayerTimes(new adhan.Coordinates(lat, lng), date, calcParams());
  const out = {};
  for (const p of PRAYERS) out[p.key] = times[p.key];
  return out;
}

/* ------------------------- إشعارات ------------------------- */
let fired = new Set();      // معرّفات الإشعارات المُرسلة اليوم
let firedDay = '';

function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function notify(title, body, opts = {}) {
  if (!Notification.isSupported()) return;
  // opts.adhan: ملف الأذان — الإشعار يصمت عن صوت النظام ويُشغَّل الأذان من المشغّل
  new Notification({ title, body, icon: path.join(__dirname, 'assets', 'icon.png'), silent: !!opts.adhan }).show();
  if (opts.adhan && win && !win.isDestroyed()) {
    const url = pathToFileURL(path.join(__dirname, 'assets', opts.adhan)).href;
    win.webContents.send('adhan:play', url);
  }
}

// اختيار ملف الأذان حسب وضع الإعداد: كامل (الفجر بصوته الخاص) أو تكبيرتان فقط
function adhanFileFor(prayerKey) {
  const takbir = settings.notify && settings.notify.adhanMode === 'takbir';
  if (takbir && fs.existsSync(path.join(__dirname, 'assets', 'adhan_takbir.mp3'))) return 'adhan_takbir.mp3';
  return prayerKey === 'fajr' ? 'adhan_fajr.mp3' : 'adhan.mp3';
}

function checkNotifications() {
  const now = new Date();
  if (firedDay !== dayKey(now)) {
    firedDay = dayKey(now);
    fired = new Set();
  }
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const within = (target, windowMs) => now >= target && now - target <= windowMs;

  // أوقات الصلاة
  if (settings.notify.prayer) {
    const times = prayerTimesFor(now);
    for (const p of PRAYERS) {
      if (p.silent) continue;
      const t = times[p.key];
      const id = `${dayKey()}|${p.key}`;
      if (!fired.has(id) && within(t, 70000)) {
        fired.add(id);
        const adhanOn = settings.notify.adhan !== false;
        notify(`حان الآن وقت صلاة ${p.label} 🕌`, `الوقت ${fmt(t)} — ${settings.location.city}`,
          adhanOn ? { adhan: adhanFileFor(p.key) } : {});
      }
      const before = Number(settings.notify.minutesBefore) || 0;
      if (before > 0) {
        const preId = `${dayKey()}|${p.key}|pre${before}`;
        const target = new Date(t.getTime() - before * 60000);
        if (!fired.has(preId) && within(target, 70000)) {
          fired.add(preId);
          notify(`بعد ${before} دقائق صلاة ${p.label}`, `موعد ${p.label} على ${fmt(t)} — ${settings.location.city}`);
        }
      }
    }
  }

  // تذكير الأذكار
  if (settings.notify.adhkar) {
    const titles = {
      morning: ['أذكار الصباح 🌅', 'حان وقت أذكار الصباح — لا تنسها إن شاء الله'],
      evening: ['أذكار المساء 🌙', 'حان وقت أذكار المساء — حافظ على وردك اليومي'],
      sleep: ['أذكار النوم 😴', 'حان وقت أذكار النوم — نم على ذكر وتسبيح'],
    };
    for (const [key, cfg] of Object.entries(settings.reminders || {})) {
      if (!cfg || !cfg.enabled) continue;
      const id = `${dayKey()}|adhkar|${key}|${cfg.time}`;
      if (!fired.has(id) && hhmm === cfg.time) {
        fired.add(id);
        notify(titles[key][0], titles[key][1]);
      }
    }
  }

  // نوافل: قيام الليل (الثلث الأخير فعليًا) + صلاة الضحى
  const nf = settings.nawafil || {};
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const day1 = new Date(day0); day1.setDate(day1.getDate() + 1);
  if (nf.qiyam && nf.qiyam.enabled) {
    const id = `${dayKey()}|qiyam`;
    if (!fired.has(id)) {
      const times = prayerTimesFor(day0);
      const mag = times.maghrib.getTime();
      const fajr = prayerTimesFor(day1).fajr.getTime();
      const third = fajr - (fajr - mag) / 3; // بداية الثلث الأخير من الليل
      const at = third - (Number(nf.qiyam.offset) || 0) * 60000;
      if (within(new Date(at), 70000)) {
        fired.add(id);
        notify('قيام الليل 🌙', `حان وقت الثلث الأخير من الليل (${fmt(new Date(third))}) — أحب الأوقات للدعاء — لا تنسَ الوتر`);
      }
    }
  }
  if (nf.duha && nf.duha.enabled) {
    const id = `${dayKey()}|duha`;
    if (!fired.has(id)) {
      const at = prayerTimesFor(day0).sunrise.getTime() + (Number(nf.duha.offset) || 20) * 60000;
      if (within(new Date(at), 70000)) {
        fired.add(id);
        notify('صلاة الضحى ☀️', `حان وقت الضحى (${fmt(new Date(at))}) — ركعتان أو أكثر، وقت النافلة بعد ارتفاع الشمس`);
      }
    }
  }

  // التذكير الدوري بأيات وأدعية وأذكار
  checkReminders();
}

/* ------------------------- التذكير الدوري (آيات · أدعية · أذكار) ------------------------- */
let nextRemindAt = 0;
let lastRemindIdx = -1;

function armReminders() {
  const mins = Number(settings.remind && settings.remind.interval) || 30;
  nextRemindAt = Date.now() + Math.max(1, mins) * 60000;
}

function pickReminder() {
  const kind = (settings.remind && settings.remind.kind) || 'mix';
  let pool;
  if (kind === 'verse') pool = REMIND.verses;
  else if (kind === 'dua') pool = REMIND.duas;
  else if (kind === 'adhkar') pool = REMIND.adhkar;
  else pool = [...REMIND.verses, ...REMIND.duas, ...REMIND.adhkar];

  let i = Math.floor(Math.random() * pool.length);
  if (pool.length > 1 && i === lastRemindIdx) i = (i + 1) % pool.length;
  lastRemindIdx = i;
  return pool[i];
}

function fireReminder() {
  const it = pickReminder();
  const titles = { verse: 'آية من كتاب الله 📖', dua: 'دعاء اليوم 🤲', adhkar: 'ذكر ومسبحة 📿' };
  const tail = it.ref || it.source || '';
  notify(titles[it.type] || 'تذكير', tail ? `${it.text}\n${tail}` : it.text);
  return it;
}

function checkReminders() {
  const cfg = settings.remind;
  if (!cfg || !cfg.enabled || !cfg.interval) return;
  if (!nextRemindAt) { armReminders(); return; }
  if (Date.now() >= nextRemindAt) {
    fireReminder();
    armReminders();
  }
}

function fmt(d) {
  try {
    return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
      hour: '2-digit', minute: '2-digit', hour12: true,
      timeZone: settings.location.tz || undefined,
    }).format(d);
  } catch {
    return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
  }
}

/* ------------------------- النوافذ والشريط الجانبي ------------------------- */
let win = null;
let tray = null;
let quitting = false;
let trayNoticeShown = false;

function hideToTray() {
  if (!win || win.isDestroyed()) return;
  win.hide(); // النافذة المخفية لا تظهر في شريط المهام
  if (!trayNoticeShown) {
    trayNoticeShown = true;
    try {
      tray && tray.displayBalloon({
        title: 'نور يعمل في الخلفية ✨',
        content: 'ستستمر إشعارات الصلاة والأذكار. انقر على أيقونة نور بجانب الساعة لفتح التطبيق.',
      });
    } catch (e) {}
  }
}

function createWindow() {
  const sizeArg = (process.argv.find(a => a.startsWith('--size=')) || '').split('=')[1];
  const [sw, sh] = sizeArg ? sizeArg.split('x').map(Number) : [0, 0];
  win = new BrowserWindow({
    width: sw || 1180,
    height: sh || 780,
    minWidth: sw || 940,
    minHeight: sw ? sh || 600 : 640,
    show: false,
    backgroundColor: '#0b1512',
    title: 'نور — أذكار وأوقات الصلاة',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      // في وضع اللقطات: رسم برمجي (offscreen) — لا يعتمد على سطح المكتب ولا يتجمّد
      offscreen: IS_SHOT,
      backgroundThrottling: !IS_SHOT,
    },
  });

  win.once('ready-to-show', () => { if (!IS_HIDDEN && !IS_SHOT) win.show(); }); // اللقطات: رسم offscreen بلا إظهار

  const url = IS_SHOT
    ? `file://${path.join(__dirname, 'src', 'index.html')}#/${SHOT_VIEW}`
    : `file://${path.join(__dirname, 'src', 'index.html')}`;

  win.loadURL(url);

  if (IS_SHOT) {
    win.webContents.once('did-finish-load', async () => {
      try { win.webContents.startPainting(); } catch (e) {} // بدء الرسم البرمجي في وضع offscreen
      // حقن حالة تفاعلية قبل الالتقاط (لقطات الوظائف الجديدة)
      if (process.argv.includes('--tafsirshot')) {
        await win.webContents.executeJavaScript(`setQuranMode('read', { silent: true }).then(() => openTafsir(2, 255)).catch(() => {})`).catch(() => {});
        await new Promise(r => setTimeout(r, 3200));
      }
      if (process.argv.includes('--circleshot')) {
        await win.webContents.executeJavaScript(`location.hash = '#/adhkar'; openCircle();`).catch(() => {});
        await new Promise(r => setTimeout(r, 900));
      }
      if (process.argv.includes('--hifzshot')) {
        await win.webContents.executeJavaScript(`
          (async () => {
            await loadQuranText();
            hifzData().plans = hifzData().plans.length ? hifzData().plans : [{ id: 'demo', name: 'سورة الإخلاص', from: { s: 112, a: 1 }, to: { s: 112, a: 4 }, mode: 'words' }];
            HZ.planId = hifzData().plans[0].id;
            hifzData().prog['112:1'] = { st: 2, due: Date.now() + 86400000, pass: 2 };
            hifzData().prog['112:2'] = { st: 4, due: Date.now() + 86400000, pass: 4 };
            hzStart('new');
          })()
        `).catch(() => {});
        await new Promise(r => setTimeout(r, 1800));
      }
      await new Promise(r => setTimeout(r, 2500));
      if (process.argv.includes('--bottom')) {
        await win.webContents.executeJavaScript(`document.querySelector('.content').scrollTop = 999999`).catch(() => {});
        await new Promise(r => setTimeout(r, 500));
      }
      const scrollTo = (process.argv.find(a => a.startsWith('--scrollto=')) || '').split('=').slice(1).join('=');
      if (scrollTo) {
        const ok = await win.webContents.executeJavaScript(`(() => {
          let el = document.querySelector(${JSON.stringify(scrollTo)});
          if (el && !el.getBoundingClientRect().height) el = el.closest('label') || el.parentElement; // المفاتيح display:none → نمرّر للعنصر الأب
          if (!el) return JSON.stringify({ err: 'NO_EL' });
          const c = document.querySelector('.content');
          const r = el.getBoundingClientRect();
          c.scrollTop = c.scrollTop + r.top - 140;
          const r2 = el.getBoundingClientRect();
          return JSON.stringify({ id: el.id || el.className, scrollTop: Math.round(c.scrollTop), rectY: Math.round(r2.top) });
        })()`).catch(e => String(e));
        console.log('SCROLLTO:' + ok);
        await new Promise(r => setTimeout(r, 500));
      }
      if (process.argv.includes('--diag')) {
        const diag = await win.webContents.executeJavaScript(`JSON.stringify({
          hash: location.hash,
          active: [...document.querySelectorAll('.view')].filter(v => v.classList.contains('active')).map(v => v.id),
          modal: (document.getElementById('waqfModal') || {}).className || 'MISSING',
          modalCss: (() => { const el = document.getElementById('waqfModal'); if (!el) return null; const c = getComputedStyle(el); const r = el.getBoundingClientRect(); const card = document.querySelector('.modal-card'); const cr = card.getBoundingClientRect(); const cc = getComputedStyle(card); return { display: c.display, opacity: c.opacity, z: c.zIndex, rect: [r.x, r.y, r.width, r.height], cardRect: [cr.x, cr.y, cr.width, cr.height], cardOpacity: cc.opacity, cardVis: cc.visibility, anims: document.getAnimations().map(a => a.playState).join(',') }; })(),
          initErr: window.__initErr || null
        })`).catch(e => String(e));
        console.log('DIAG:' + diag);
      }
      if (process.argv.includes('--compasstest')) {
        // محاكاة مستشعر الاتجاه: heading=270 ثم heading=164 (زاوية القبلة هنا≈164)
        await win.webContents.executeJavaScript(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { absolute: true, alpha: 90, beta: 0, gamma: 0 })); 'ok'`).catch(e => console.log('ct1 err', e));
        await new Promise(r => setTimeout(r, 900));
        const c1 = await win.webContents.executeJavaScript(`JSON.stringify({ ring: document.querySelector('.compass-ring').style.transform, hint: document.getElementById('qiblaHint').textContent })`).catch(e => String(e));
        console.log('COMPASS1:' + c1);
        await win.webContents.executeJavaScript(`window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { absolute: true, alpha: 196, beta: 0, gamma: 0 })); 'ok'`).catch(e => console.log('ct2 err', e));
        await new Promise(r => setTimeout(r, 1400));
        const c2 = await win.webContents.executeJavaScript(`JSON.stringify({ ring: document.querySelector('.compass-ring').style.transform, hint: document.getElementById('qiblaHint').textContent, kaba: document.querySelector('.compass-kaba').className })`).catch(e => String(e));
        console.log('COMPASS2:' + c2);
      }
      // إحضار النافذة للأمام — وإلا قد يلتقط Electron إطاراً قديماً (النافذة مخفيّة خلف نوافذ أخرى)
      try { win.show(); win.setAlwaysOnTop(true); win.focus(); } catch (e) {}
      // تأخير أخير قبل الالتقاط حتى يصل آخر إطار محدّث للصورة
      await new Promise(r => setTimeout(r, 900));
      const preCap = await win.webContents.executeJavaScript(`JSON.stringify({
        h: location.hash,
        active: [...document.querySelectorAll('.view')].filter(v => v.classList.contains('active')).map(v => v.id),
        circle: !document.getElementById('circleOverlay').hidden,
        tafsir: !document.getElementById('tafsirSheet').hidden,
        vis: document.visibilityState
      })`).catch(e => String(e));
      console.log('PRECAP:' + preCap);
      console.log('WINSTATE:' + JSON.stringify({ visible: win.isVisible(), focused: win.isFocused(), bounds: win.getBounds(), windows: require('electron').BrowserWindow.getAllWindows().length }));
      // الالتقاط عبر CDP (دقيق مع الأنظمة بلا تأطير مباشر) مع رجوع لـcapturePage
      let image = null;
      let capMethod = 'cdp';
      try {
        win.webContents.debugger.attach('1.3');
        const shot = await win.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png' });
        win.webContents.debugger.detach();
        image = { toPNG: () => Buffer.from(shot.data, 'base64') };
      } catch (e) {
        capMethod = 'capturePage:' + String(e && e.message || e);
        try { win.webContents.debugger.detach(); } catch (e2) {}
        image = await win.webContents.capturePage();
      }
      console.log('CAPMETHOD:' + capMethod);
      console.log('CAP_URL:' + win.webContents.getURL() + ' BOUNDS:' + JSON.stringify(win.getBounds()));
      if (process.argv.includes('--diag')) {
        const diag2 = await win.webContents.executeJavaScript(`JSON.stringify({
          hash: location.hash,
          active: [...document.querySelectorAll('.view')].filter(v => v.classList.contains('active')).map(v => v.id),
          modal: (document.getElementById('waqfModal') || {}).className || 'MISSING'
        })`).catch(e => String(e));
        console.log('DIAG2:' + diag2);
      }
      const out = path.join(require('os').tmpdir(), `noor-${String(SHOT_VIEW).replace(/[^\w-]+/g, '_')}.png`);
      fs.writeFileSync(out, image.toPNG());
      console.log('SHOT_SAVED:' + out);
      app.quit();
    });
    win.webContents.on('console-message', e => console.log('[renderer]', e.message));
  }

  if (process.argv.includes('--traytest')) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1500));
      win.minimize();
      await new Promise(r => setTimeout(r, 800));
      const hiddenAfterMinimize = !win.isVisible();
      const inTaskbarWhileHidden = win.isVisible();
      win.show();
      await new Promise(r => setTimeout(r, 500));
      const shownAfterShow = win.isVisible();
      console.log('TRAYTEST:' + JSON.stringify({ hiddenAfterMinimize, inTaskbarWhileHidden, shownAfterShow }));
      app.quit();
    });
  }

  if (process.argv.includes('--remindtest')) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1200));
      const it = fireReminder();
      console.log('REMINDTEST:' + JSON.stringify(it));
      setTimeout(() => app.quit(), 3000);
    });
  }

  if (process.argv.includes('--notifytest')) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1500));
      notify('نور — إشعار تجريبي 🕌', 'إشعارات أوقات الصلاة والأذكار جاهزة');
      setTimeout(() => app.quit(), 7000);
    });
  }

  if (process.argv.includes('--adhantest')) {
    // اختبار الأذان: إشعار دخول وقت الفجر بصوت أذان + التحقق من تشغيل الملف في المشغّل
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1500));
      const files = ['adhan.mp3', 'adhan_fajr.mp3', 'adhan_takbir.mp3'].map(f => {
        const p = path.join(__dirname, 'assets', f);
        return { f, exists: fs.existsSync(p), kb: fs.existsSync(p) ? Math.round(fs.statSync(p).size / 1024) : 0 };
      });
      console.log('ADHANFILES:' + JSON.stringify(files));
      // اختيار الملف حسب الوضع: كامل ثم تكبيرتان
      const pickFull = [adhanFileFor('dhuhr'), adhanFileFor('fajr')];
      settings.notify.adhanMode = 'takbir';
      const pickTakbir = [adhanFileFor('dhuhr'), adhanFileFor('fajr')];
      settings.notify.adhanMode = 'full';
      console.log('ADHANPICK:' + JSON.stringify({ full: pickFull, takbir: pickTakbir }));
      notify('حان الآن وقت صلاة الفجر 🕌', 'الوقت 4:32 ص — الرياض', { adhan: adhanFileFor('fajr') });
      await new Promise(r => setTimeout(r, 2500));
      const st = await win.webContents.executeJavaScript(`JSON.stringify({ has: !!state.adhanAudio, playing: state.adhanAudio ? !state.adhanAudio.paused : false, t: state.adhanAudio ? Math.round(state.adhanAudio.currentTime) : -1, src: state.adhanAudio ? state.adhanAudio.src.split('/').pop() : null })`).catch(e => String(e));
      console.log('ADHANPLAY:' + st);
      // تقدّم الزمن = فكّ الترميز فعليًا (لا مجرد paused=false)
      await new Promise(r => setTimeout(r, 1600));
      const st1b = await win.webContents.executeJavaScript(`JSON.stringify({ t: state.adhanAudio ? Math.round(state.adhanAudio.currentTime) : -1, ready: state.adhanAudio ? state.adhanAudio.readyState : -1, net: state.adhanAudio ? state.adhanAudio.networkState : -1, diag: state.adhanDiag })`).catch(e => String(e));
      console.log('ADHANPROG:' + st1b);
      // النافذة مخفية في الصينية: الصوت يجب أن يستمر
      win.hide();
      await new Promise(r => setTimeout(r, 400));
      notify('حان الآن وقت صلاة الظهر 🕌', 'الوقت 12:15 م — الرياض', { adhan: adhanFileFor('dhuhr') });
      await new Promise(r => setTimeout(r, 2500));
      const st3 = await win.webContents.executeJavaScript(`JSON.stringify({ hidden: true, playing: state.adhanAudio ? !state.adhanAudio.paused : false, t: state.adhanAudio ? Math.round(state.adhanAudio.currentTime) : -1, src: state.adhanAudio ? state.adhanAudio.src.split('/').pop() : null })`).catch(e => String(e));
      console.log('ADHANHIDDEN:' + st3);
      win.show();
      // إشعار عادي (بلا أذان) يجب ألا يشغّل صوتًا جديدًا
      notify('إشعار عادي', 'بدون أذان');
      await new Promise(r => setTimeout(r, 1200));
      const st2 = await win.webContents.executeJavaScript(`JSON.stringify({ src: state.adhanAudio ? state.adhanAudio.src.split('/').pop() : null })`).catch(e => String(e));
      console.log('ADHANOFF:' + st2);
      setTimeout(() => app.quit(), 1500);
    });
  }

  if (process.argv.includes('--tafsirtest')) {
    // اختبار التفسير: فتح وضع القراءة → فتح لوحة تفسير آية → التحقق من تحميل النصوص
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1800));
      const open = await win.webContents.executeJavaScript(`
        (async () => {
          await setQuranMode('read', { silent: true });
          openTafsir(2, 255);
          await new Promise(r => setTimeout(r, 2500));
          const m = document.getElementById('tsBody').textContent.trim();
          const ref = document.getElementById('tsRef').textContent;
          // تبديل إلى الجلالين
          document.querySelector('#tsTabs .ts-tab[data-t="jalalayn"]').click();
          await new Promise(r => setTimeout(r, 2500));
          const j = document.getElementById('tsBody').textContent.trim();
          return { ref, muyassar: m.slice(0, 70), jalalayn: j.slice(0, 70),
                   sheet: document.getElementById('tafsirSheet').className };
        })()
      `).catch(e => ({ err: String(e) }));
      console.log('TAFSIRTEST:' + JSON.stringify(open));
      app.quit();
    });
  }

  if (process.argv.includes('--imagetest')) {
    // اختبار توليد صورة الآية (يمنع النقر الفعلي للتنزيل)
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1500));
      const out = await win.webContents.executeJavaScript(`
        (async () => {
          await setQuranMode('read', { silent: true });
          openTafsir(1, 1);
          await new Promise(r => setTimeout(r, 300));
          let clicked = null;
          const orig = HTMLAnchorElement.prototype.click;
          HTMLAnchorElement.prototype.click = function () { clicked = this.download; };
          try { await shareAyahImage(); } finally { HTMLAnchorElement.prototype.click = orig; }
          return { clicked, isPng: !!clicked && clicked.endsWith('.png') };
        })()
      `).catch(e => ({ err: String(e) }));
      console.log('IMAGETEST:' + JSON.stringify(out));
      app.quit();
    });
  }

  if (process.argv.includes('--circletest')) {
    // اختبار الأذكار الصوتية وحلقات الذكر
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1500));
      const out = await win.webContents.executeJavaScript(`
        (async () => {
          location.hash = '#/adhkar';
          await new Promise(r => setTimeout(r, 600));

          // حلقة الذكر
          openCircle();
          const overlayOpen = !document.getElementById('circleOverlay').hidden;
          const cat = circleCat();
          const first = cat.items[0];
          const before = counters()[cat.id + ':0'] || 0;
          for (let i = 0; i < first.count; i++) circleTap();
          const during = counters()[cat.id + ':0'] || 0;
          await new Promise(r => setTimeout(r, 800)); // تقدّم تلقائي بعد اكتمال الذكر
          const titleAfter = document.getElementById('circleTitle').textContent;
          const advanced = /من [٠-٩]/.test(titleAfter) && !titleAfter.endsWith('١ من ' + toArabicDigits(cat.items.length));
          const ring = document.getElementById('circleFg').style.strokeDashoffset;
          closeCircle();

          // النطق الصوتي
          const canSpeak = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
          toggleSpeakAll();
          const speaking = SPEECH.playing;
          stopSpeakAll();
          const stopped = !SPEECH.playing;

          // أزرار البطاقة
          const tools = document.querySelectorAll('.dhikr-tool').length;

          return { overlayOpen, before, during, advanced, ringSet: ring !== '', canSpeak, speaking, stopped, tools };
        })()
      `).catch(e => ({ err: String(e) }));
      console.log('CIRCLETEST:' + JSON.stringify(out));
      app.quit();
    });
  }

  if (process.argv.includes('--wirdtest')) {
    // اختبار الورد اليومي: عدّ الصفحات · دقة تحديد الصفحة · اكتمال الورد · تصفير يوم جديد
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1500));
      const out = await win.webContents.executeJavaScript(`
        (async () => {
          const w = wirdData(); w.enabled = true; w.type = 'pages'; w.amount = 2;
          state.settings.wirdState = { day: dayKeyLocal(), pages: [], ayahs: [] };
          markRead(1, 1);
          const p1 = wirdProgress().done;
          markRead(1, 7);            // نفس الصفحة — لا يغيّر
          const p2 = wirdProgress().done;
          markRead(2, 142);          // بداية الصفحة الثانية
          const p3 = wirdProgress();
          const pg1 = pageOf(1, 1), pg604 = pageOf(112, 1), pgMid = pageOf(2, 142);
          // وضع آيات
          w.type = 'ayahs'; state.settings.wirdState = { day: dayKeyLocal(), pages: [], ayahs: [] };
          markRead(1, 1); markRead(1, 2);
          const ayahDone = wirdProgress().done;
          // تصفير يوم جديد
          state.settings.wirdState.day = '2000-1-1';
          updateWirdUI();
          const reset = state.settings.wirdState.day === dayKeyLocal() && state.settings.wirdState.ayahs.length === 0;
          return { p1, p2, p3: p3.done, completed: p3.done >= 2, pg1, pg604, pgMid, ayahDone, reset };
        })()
      `).catch(e => ({ err: String(e) }));
      console.log('WIRDTEST:' + JSON.stringify(out));
      app.quit();
    });
  }

  if (process.argv.includes('--navtest')) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 2000));
      const out = await win.webContents.executeJavaScript(`JSON.stringify({
        nav: [...document.querySelectorAll('.nav-btn')].map(b => b.dataset.view),
        hash: location.hash,
        chips: document.getElementById('hifzChips').innerHTML.slice(0, 150),
        total: document.getElementById('hzTotal').textContent,
        next: document.getElementById('hzNext').textContent,
        plan: currentPlan() && currentPlan().name,
        plans: hifzData().plans.length
      })`).catch(e => String(e));
      console.log('NAVTEST:' + out);
      app.quit();
    });
  }

  if (process.argv.includes('--hifztest')) {
    // اختبار الحفظ: إنشاء خطة → تسميع → إخفاء تدريجي → مراجعة مستحقة
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1500));
      const out = await win.webContents.executeJavaScript(`
        (async () => {
          location.hash = '#/hifz';
          await new Promise(r => setTimeout(r, 600));
          await loadQuranText();
          hifzData().plans = [{ id: 'ptest', name: 'اختبار', from: { s: 112, a: 1 }, to: { s: 112, a: 1 }, mode: 'words' }];
          // صفّر تقدّم الآية بقيم صريحة (الدمج لا يحذف المفاتيح — يكفي إعادة تعيين st)
          hifzData().prog = { '112:1': { st: 0, due: 0, pass: 0 } };
          HZ.planId = 'ptest';
          await saveHifz();

          hzStart('new');
          const box0 = document.querySelector('.hz-text');
          const full0 = document.querySelectorAll('.hz-word.hid').length === 0 && !!box0 && box0.textContent.length > 10;
          const diag = { ses: HZ.session && HZ.session.keys.length, entered: HZ.entered, hasQ: !!window.NOOR_QURAN,
                         box: document.getElementById('hzAyahBox').innerHTML.slice(0, 90) };
          hzRate(true);                       // المرحلة 1 → تنتهي الجولة (آية واحدة)
          hzStart('new');
          const hid1 = document.querySelectorAll('.hz-word.hid').length;
          hzRate(true);                       // المرحلة 2
          hzStart('new');
          const hid2 = document.querySelectorAll('.hz-word.hid').length;

          // مراجعة مستحقة: اجعل الموعد قديمًا
          hifzData().prog['112:1'].due = Date.now() - 1000;
          HZ.session = null;
          hzStart('review');
          const reviewing = !!HZ.session && HZ.session.kind === 'review';

          // وضع إخفاء الآيات (آية متقنة تظهر مخفية في المراجعة)
          hifzData().plans[0].mode = 'ayahs';
          hifzData().prog['112:1'].st = 4;
          hifzData().prog['112:1'].due = Date.now() - 1000;
          HZ.session = null;
          hzStart('review');
          const cover = !!document.querySelector('.hz-cover');

          const stats = hzStats(currentPlan());
          return { full0, hid1, hid2, growing: hid2 > hid1, reviewing, cover, stats, diag };
        })()
      `).catch(e => ({ err: String(e) }));
      console.log('HIFZTEST:' + JSON.stringify(out));
      app.quit();
    });
  }

  if (process.argv.includes('--dltest')) {
    // اختبار تنزيل تلاوة: تنزيل سورة صغيرة → التحقق من القائمة والمسار المحلي
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1200));
      const server = 'https://cdn.mp3quran.net/audio/nasser-qatami/r1/';
      const t0 = Date.now();
      const r1 = await downloadSurah(server, 113);
      const ms = Date.now() - t0;
      const list = dlList();
      const slug = serverSlug(server);
      const uri = pathToFileURL(surahFile(server, 113)).href;
      const rend = await win.webContents.executeJavaScript(
        `(async () => { await refreshDlList(); return { has: isDownloaded(113), files: dlUsedBytes().files, bytes: dlUsedBytes().n }; })()`
      ).catch(e => ({ err: String(e) }));
      console.log('DLTEST:' + JSON.stringify({ r1, ms, listed: !!(list[slug] && list[slug]['113']), uriOk: uri.startsWith('file://'), rend }));
      // تنزيل ثانٍ للتأكد من مسار الكاش (ملف موجود مسبقًا)
      const r2 = await downloadSurah(server, 113);
      console.log('DLTEST2:' + JSON.stringify(r2));
      app.quit();
    });
  }

  if (process.argv.includes('--playtest')) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 2500));
      const res = await win.webContents.executeJavaScript(`
        (async () => {
          const a = document.getElementById('audio');
          a.src = 'https://cdn.mp3quran.net/audio/saad-ghamdi/r1/001.mp3';
          try { await a.play(); } catch (e) { return { err: String(e) }; }
          await new Promise(r => setTimeout(r, 4000));
          return { paused: a.paused, time: +a.currentTime.toFixed(2), duration: +a.duration.toFixed(2), error: a.error && a.error.code };
        })()
      `).catch(e => ({ err: String(e) }));
      console.log('PLAYTEST:' + JSON.stringify(res));
      app.quit();
    });
  }

  win.on('close', e => {
    if (!quitting) {
      e.preventDefault();
      hideToTray();
    }
  });

  // زر التصغير (−): يُخفي التطبيق إلى شريط الإشعارات بدل التصغير في المهام
  win.on('minimize', e => {
    e.preventDefault();
    hideToTray();
  });
}

function createTray() {
  try {
    const fs = require('fs');
    const iconPath = path.join(__dirname, 'assets', 'icon.png');
    let img = nativeImage.createFromPath(iconPath);
    if (img.isEmpty()) {
      // بديل: قراءة البايتات عبر fs (تدعم مسارات asar داخل الحزمة المثبّتة)
      try { img = nativeImage.createFromBuffer(fs.readFileSync(iconPath)); } catch (e) { console.error('tray icon read failed', e); }
    }
    if (img.isEmpty()) console.error('tray icon is empty:', iconPath);
    tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'فتح نور', click: () => { win.show(); win.focus(); } },
      { label: 'إخفاء', click: () => win.hide() },
      { type: 'separator' },
      { label: 'خروج', click: () => { quitting = true; app.quit(); } },
    ]));
    tray.setToolTip('نور — أذكار وأوقات الصلاة');
    tray.on('click', () => { win.show(); win.focus(); });
    tray.on('double-click', () => { win.show(); win.focus(); });
  } catch (e) {
    console.error('tray failed', e);
  }
}

/* ------------------------- كشف الموقع ------------------------- */
async function detectLocation() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch('https://ipwho.is/', { signal: ctrl.signal });
    clearTimeout(t);
    const j = await res.json();
    if (!j.success) throw new Error('geo failed');
    return {
      lat: j.latitude,
      lng: j.longitude,
      city: j.city || '',
      country: j.country || '',
      tz: (j.timezone && j.timezone.id) || '',
    };
  } catch (e) {
    return { error: 'تعذّر تحديد الموقع تلقائيًا — اختر مدينتك يدويًا' };
  }
}

/* ------------------------- القرّاء ------------------------- */
async function getReciters() {
  const cacheFile = path.join(app.getPath('userData'), 'reciters-cache.json');
  try {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (Date.now() - cached.at < 30 * 24 * 3600 * 1000) return cached.data;
  } catch {}
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12000);
    const res = await fetch('https://mp3quran.net/api/v3/reciters?language=ar', { signal: ctrl.signal });
    clearTimeout(t);
    const j = await res.json();
    const data = (j.reciters || [])
      .map(r => ({
        id: r.id,
        name: (r.name || '').trim(),
        moshaf: (r.moshaf || [])
          .filter(m => m.server && m.surah_total >= 114)
          .map(m => ({ name: m.name, server: m.server })),
      }))
      .filter(r => r.moshaf.length);
    if (data.length) {
      // القرّاء المشهورون أولًا
      const baked = JSON.parse(fs.readFileSync(path.join(__dirname, 'src', 'data', 'reciters.json'), 'utf8'));
      const rank = new Map(baked.map((b, i) => [b.id, i]));
      data.sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 999) - (rank.has(b.id) ? rank.get(b.id) : 999));
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify({ at: Date.now(), data }), 'utf8');
      return data;
    }
  } catch (e) {
    console.error('reciters fetch failed', e);
  }
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'src', 'data', 'reciters.json'), 'utf8'));
}

/* ------------------------- تنزيل التلاوات (استماع بدون إنترنت) -------------------------
   الملفات تُحفظ في: userData/quran-audio/<slug>/<رقم السورة>.mp3
   slug = عنوان السيرفر مُنقّى (يتطابق مع الدالة نفسها في الواجهة)                        */
const AUDIO_ROOT = () => path.join(app.getPath('userData'), 'quran-audio');

function serverSlug(server) {
  return String(server || '').replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+$/, '');
}
function surahFile(server, surah) {
  return path.join(AUDIO_ROOT(), serverSlug(server), String(surah).padStart(3, '0') + '.mp3');
}

const dlCtl = { cancel: false, running: false };

function httpsGet(url, redirects = 0) {
  return new Promise((res, rej) => {
    if (redirects > 4) return rej(new Error('too many redirects'));
    const lib = url.startsWith('http://') ? require('http') : require('https');
    const req = lib.get(url, { headers: { 'User-Agent': 'NoorApp/1.0' } }, r => {
      const code = r.statusCode || 0;
      if (code >= 300 && code < 400 && r.headers.location) {
        r.resume();
        return res(httpsGet(new URL(r.headers.location, url).href, redirects + 1));
      }
      if (code !== 200) { r.resume(); return rej(new Error('HTTP ' + code)); }
      res(r);
    });
    req.on('error', rej);
    req.setTimeout(30000, () => req.destroy(new Error('timeout')));
  });
}

async function downloadSurah(server, surah) {
  const dest = surahFile(server, surah);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) return { size: fs.statSync(dest).size, cached: true };
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const slug = serverSlug(server);
  const url = server + String(surah).padStart(3, '0') + '.mp3';
  const res = await httpsGet(url);
  const total = Number(res.headers['content-length']) || 0;
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  let received = 0, lastSent = 0;
  try {
    await new Promise((resolve, reject) => {
      res.on('data', chunk => {
        received += chunk.length;
        if (dlCtl.cancel) { res.destroy(); out.destroy(); return reject(new Error('canceled')); }
        const now = Date.now();
        if (now - lastSent > 250) {
          lastSent = now;
          try { win && !win.isDestroyed() && win.webContents.send('dl:progress', { type: 'progress', slug, surah, received, total }); } catch (e) {}
        }
      });
      res.pipe(out);
      out.on('finish', () => resolve());
      out.on('error', reject);
      res.on('error', reject);
    });
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (e2) {}
    throw e;
  }
  if (fs.existsSync(dest)) { try { fs.unlinkSync(dest); } catch (e) {} }
  fs.renameSync(tmp, dest);
  const size = fs.statSync(dest).size;
  try { win && !win.isDestroyed() && win.webContents.send('dl:done', { type: 'done', slug, surah, size }); } catch (e) {}
  return { size };
}

function dlList() {
  const out = {};
  try {
    for (const slug of fs.readdirSync(AUDIO_ROOT())) {
      const dir = path.join(AUDIO_ROOT(), slug);
      if (!fs.statSync(dir).isDirectory()) continue;
      const map = {};
      for (const f of fs.readdirSync(dir)) {
        const m = /^(\d{3})\.mp3$/.exec(f);
        if (m) map[String(Number(m[1]))] = fs.statSync(path.join(dir, f)).size;
      }
      if (Object.keys(map).length) out[slug] = map;
    }
  } catch (e) {}
  return out;
}

/* ------------------------- IPC ------------------------- */
ipcMain.handle('settings:get', () => settings);

ipcMain.handle('settings:set', (_e, patch) => {
  if (patch && patch.counters) settings.counters = patch.counters; // الاستبدال لا الدمج (لإلغاء العدّاد)
  settings = deepMerge(settings, patch || {});
  saveSettings();
  if (patch && patch.remind) armReminders(); // إعادة ضبط المؤقت عند تغيير المدة
  return settings;
});

ipcMain.handle('prayer:today', () => {
  const now = new Date();
  const times = prayerTimesFor(now);
  const out = {};
  for (const p of PRAYERS) out[p.key] = times[p.key].toISOString();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return {
    times: out,
    tomorrowFajr: prayerTimesFor(tomorrow).fajr.toISOString(),
    qibla: adhan.Qibla(new adhan.Coordinates(settings.location.lat, settings.location.lng)),
    location: settings.location,
    method: settings.method,
  };
});

ipcMain.handle('location:detect', detectLocation);
ipcMain.handle('reciters:get', getReciters);

/* تنزيل التلاوات */
ipcMain.handle('dl:one', async (_e, { server, surah }) => {
  try {
    const r = await downloadSurah(server, surah);
    return { ok: true, ...r };
  } catch (e) {
    const msg = String((e && e.message) || e);
    try { win && !win.isDestroyed() && win.webContents.send('dl:error', { type: 'error', slug: serverSlug(server), surah, error: msg }); } catch (e2) {}
    return { ok: false, error: msg };
  }
});
ipcMain.handle('dl:list', () => dlList());
ipcMain.handle('dl:uri', (_e, { server, surah }) => {
  const f = surahFile(server, surah);
  return fs.existsSync(f) ? pathToFileURL(f).href : null;
});
ipcMain.handle('dl:delete', (_e, { server, surah }) => {
  try {
    if (server && surah) {
      fs.unlinkSync(surahFile(server, surah));
    } else if (server) {
      fs.rmSync(path.join(AUDIO_ROOT(), serverSlug(server)), { recursive: true, force: true });
    } else {
      fs.rmSync(AUDIO_ROOT(), { recursive: true, force: true });
    }
  } catch (e) {}
  return dlList();
});

ipcMain.handle('notify:test', () => {
  notify('إشعار تجريبي من نور ✨', 'الإشعارات تعمل بنجاح — ستصلك أوقات الصلاة والأذكار');
  return true;
});

ipcMain.handle('remind:status', () => ({
  enabled: !!(settings.remind && settings.remind.enabled),
  interval: Number(settings.remind && settings.remind.interval) || 30,
  kind: (settings.remind && settings.remind.kind) || 'mix',
  nextAt: settings.remind && settings.remind.enabled && nextRemindAt ? new Date(nextRemindAt).toISOString() : null,
}));

ipcMain.handle('remind:sample', () => fireReminder());

ipcMain.handle('notify:adhkar', (_e, { title, body }) => { notify(title, body); return true; });

/* ------------------------- بدء التشغيل مع ويندوز ------------------------- */
const SUPPORTS_AUTOSTART = process.platform === 'win32';

function getAutostart() {
  if (!SUPPORTS_AUTOSTART) return false;
  try {
    // يجب تمرير نفس خيارات التسجيل، وإلا أعاد false رغم نجاح الكتابة (سلوك Electron على ويندوز)
    return app.getLoginItemSettings({ path: process.execPath, args: ['--hidden'] }).openAtLogin === true;
  } catch (e) {
    return false;
  }
}

function setAutostart(on) {
  if (!SUPPORTS_AUTOSTART) return false;
  try {
    app.setLoginItemSettings({
      openAtLogin: !!on,
      path: process.execPath,
      args: ['--hidden'],
    });
    return getAutostart();
  } catch (e) {
    console.error('autostart:set failed', e);
    return false;
  }
}

ipcMain.handle('autostart:get', () => getAutostart());
ipcMain.handle('autostart:set', (_e, on) => setAutostart(on));

/* ------------------------- التحديث التلقائي (GitHub Releases) ------------------------- */
let autoUpdater = null;
let updState = { status: 'idle', version: null, progress: 0 };
let updInstallTimer = null;

function pushUpdate(extra) {
  const next = Object.assign({}, updState, extra);
  // تجاهل التكرار (الحدث + ردّ الفحص يصلان بالحالة نفسها)
  if (next.status === updState.status && next.version === updState.version && next.progress === updState.progress) return;
  updState = next;
  console.log('UPDATE:' + JSON.stringify(updState));
  try { if (win && !win.isDestroyed()) win.webContents.send('update:status', updState); } catch (e) {}
}

function setupAutoUpdater() {
  if (autoUpdater) return autoUpdater;
  if (!app.isPackaged) return null; // في التطوير لا فحص (زر الفحص يعرض «وضع التطوير»)
  try {
    autoUpdater = require('electron-updater').autoUpdater;
    autoUpdater.autoDownload = true;          // التنزيل في الخلفية دون مقاطعة
    autoUpdater.autoInstallOnAppQuit = true;  // إن أُغلق التطبيق قبل الاكتمال: يُثبَّت عند الإغلاق
    // للتجربة المحلية فقط: يتجاوز مصدر GitHub إن ضُبط متغيّر البيئة
    if (process.env.NOOR_UPDATE_URL) {
      autoUpdater.setFeedURL({ provider: 'generic', url: process.env.NOOR_UPDATE_URL });
    }

    autoUpdater.on('checking-for-update', () => pushUpdate({ status: 'checking' }));
    autoUpdater.on('update-available', info => pushUpdate({ status: 'available', version: info.version, progress: 0 }));
    autoUpdater.on('update-not-available', () => pushUpdate({ status: 'latest', version: null }));
    autoUpdater.on('download-progress', p => pushUpdate({ status: 'downloading', progress: Math.round(p.percent || 0) }));
    autoUpdater.on('update-downloaded', info => {
      pushUpdate({ status: 'downloaded', version: info.version, progress: 100 });
      notify('تحديث جديد جاهز ✨',
        `تم تنزيل تحديث ${info.version} — سيُثبَّت ويُعاد تشغيل نور خلال دقيقة`);
      if (!updInstallTimer) {
        updInstallTimer = setTimeout(() => {
          try { autoUpdater.quitAndInstall(true, true); } // تثبيت صامت + إعادة تشغيل
          catch (e) { console.error('quitAndInstall failed', e); }
        }, 60000);
      }
    });
    autoUpdater.on('error', err => {
      console.log('autoUpdater error:', (err && err.message) || String(err));
      if (updState.status !== 'downloaded') pushUpdate({ status: 'error' });
    });
  } catch (e) {
    console.error('autoUpdater init failed', e);
    autoUpdater = null;
  }
  return autoUpdater;
}

async function checkUpdates() {
  if (!app.isPackaged) return { status: 'dev', version: app.getVersion() };
  const u = setupAutoUpdater();
  if (!u) return { status: 'error' };
  pushUpdate({ status: 'checking' });
  try {
    const res = await u.checkForUpdates();
    if (res && res.isUpdateAvailable && res.updateInfo) {
      pushUpdate({ status: 'available', version: res.updateInfo.version });
    } else if (updState.status === 'checking') {
      pushUpdate({ status: 'latest', version: null });
    }
  } catch (e) {
    if (updState.status !== 'downloaded') pushUpdate({ status: 'error' });
  }
  return updState;
}

ipcMain.handle('update:check', () => checkUpdates());
ipcMain.handle('app:version', () => app.getVersion());

/* ------------------------- الإقلاع ------------------------- */
const TEST_FLAGS = ['--screenshot', '--playtest', '--traytest', '--notifytest', '--remindtest', '--adhantest', '--compasstest', '--autostarttest', '--autostarton', '--autostartoff', '--tafsirtest', '--dltest', '--hifztest', '--navtest', '--wirdtest', '--circletest', '--imagetest'];
const IS_TEST = TEST_FLAGS.some(f => process.argv.includes(f));

if (!IS_SHOT && !IS_TEST) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null); // إزالة شريط القوائم (File / Edit / View / Window)
  createWindow();
  createTray();

  // تجربة التشغيل التلقائي (شغّل مع --hidden كي لا تظهر النافذة):
  //   --autostarttest    دورة كاملة: تفعيل → قراءة → إيقاف
  //   --autostarton      يُبقيه مفعّلًا (للتحقق من محتوى السجل)
  //   --autostartoff     يُوقفه
  const asMode = process.argv.includes('--autostarton') ? 'on'
    : process.argv.includes('--autostartoff') ? 'off'
    : process.argv.includes('--autostarttest') ? 'cycle' : null;
  if (asMode) {
    const out = { mode: asMode };
    if (asMode === 'cycle') {
      out.setOn = setAutostart(true);
      out.registered = app.getLoginItemSettings({ path: process.execPath, args: ['--hidden'] }).launchItems
        .map(i => ({ name: i.name, path: i.path, args: i.args, enabled: i.enabled }));
      out.setOff = setAutostart(false);
      out.readOff = getAutostart();
    } else if (asMode === 'on') {
      out.setOn = setAutostart(true);
      out.readOn = getAutostart();
      out.registered = app.getLoginItemSettings({ path: process.execPath, args: ['--hidden'] }).launchItems
        .map(i => ({ name: i.name, path: i.path, args: i.args, enabled: i.enabled }));
    } else {
      out.setOff = setAutostart(false);
      out.readOff = getAutostart();
    }
    console.log('AUTOSTART_TEST:' + JSON.stringify(out));
    app.exit(0);
    return;
  }

  checkNotifications();
  setInterval(checkNotifications, 20000);
  setInterval(() => { if (win && !win.isDestroyed()) win.webContents.send('prayer:tick'); }, 30000);

  // التحديث التلقائي: فحص صامت بعد 15 ثانية + كل 24 ساعة (النسخ المثبَّتة فقط)
  if (app.isPackaged && !IS_TEST && !IS_SHOT && !process.argv.includes('--no-update-check')) {
    setupAutoUpdater();
    setTimeout(() => { checkUpdates().catch(() => {}); }, 15000);
    setInterval(() => { checkUpdates().catch(() => {}); }, 24 * 60 * 60 * 1000);
  }

  // أول تشغيل: حاول تحديد الموقع تلقائيًا
  if (!settings.locationDetected) {
    detectLocation().then(loc => {
      if (!loc.error) {
        settings = deepMerge(settings, {
          location: { lat: loc.lat, lng: loc.lng, city: loc.city || 'موقعي', country: loc.country || '', tz: loc.tz || '', auto: true },
          locationDetected: true,
        });
        saveSettings();
        if (win && !win.isDestroyed()) win.webContents.send('prayer:tick');
      } else {
        settings.locationDetected = true;
        saveSettings();
      }
    });
  }
});

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
