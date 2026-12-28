/* ============================================================
   نور — طبقة المنصّة للهاتف (Capacitor / Android)
   تُعرّف window.noor بنفس واجهة نسخة ويندوز (preload) فقط داخل التطبيق الأصلي.
   ============================================================ */
(function () {
  const C = window.Capacitor;
  if (!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform()) return; // نسخة ويندوز: تجاهل

  const Defaults = window.NOOR.defaults;
  const REMIND = window.NOOR.reminders;
  const LocalNotifications = C.Plugins.LocalNotifications;
  const Geolocation = C.Plugins.Geolocation;
  const App = C.Plugins.App;
  const Filesystem = C.Plugins.Filesystem;
  const NoorUpdater = C.Plugins.NoorUpdater;

  const LS_KEY = 'noor-settings';
  const LS_REMIND_PHASE = 'noor-remind-phase'; // طور التذكير الدوري: موعد أول إشعار في الدفعة (يُعاد حساب القادم منه)

  const PRAYERS = [
    { key: 'fajr', label: 'الفجر' },
    { key: 'sunrise', label: 'الشروق', silent: true },
    { key: 'dhuhr', label: 'الظهر' },
    { key: 'asr', label: 'العصر' },
    { key: 'maghrib', label: 'المغرب' },
    { key: 'isha', label: 'العشاء' },
  ];

  const REMIND_TITLES = {
    morning: ['أذكار الصباح 🌅', 'حان وقت أذكار الصباح — لا تنسها إن شاء الله'],
    evening: ['أذكار المساء 🌙', 'حان وقت أذكار المساء — حافظ على وردك اليومي'],
    sleep: ['أذكار النوم 😴', 'حان وقت أذكار النوم — نم على ذكر وتسبيح'],
  };
  const TYPE_TITLES = { verse: 'آية من كتاب الله 📖', dua: 'دعاء اليوم 🤲', adhkar: 'ذكر ومسبحة 📿' };

  /* ------------------------- الإعدادات ------------------------- */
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

  function loadSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_KEY));
      return deepMerge(structuredClone(Defaults), raw);
    } catch {
      return structuredClone(Defaults);
    }
  }

  let settings = loadSettings();

  function saveSettings() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch (e) {}
  }

  /* ------------------------- مواقيت الصلاة ------------------------- */
  function calcParams() {
    const Method = adhan.CalculationMethod[settings.method] || adhan.CalculationMethod.MuslimWorldLeague;
    const params = Method();
    params.madhab = settings.madhab === 'Hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
    return params;
  }

  function prayerTimesFor(date) {
    const { lat, lng } = settings.location;
    return new adhan.PrayerTimes(new adhan.Coordinates(lat, lng), date, calcParams());
  }

  async function getPrayerTimes() {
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
  }

  /* ------------------------- الموقع ------------------------- */
  async function detectLocation() {
    try {
      await Geolocation.requestPermissions();
      const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 12000 });
      const lat = pos.coords.latitude, lng = pos.coords.longitude;
      let city = '', country = '';
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&accept-language=ar&lat=${lat}&lon=${lng}`);
        const j = await r.json();
        const a = j.address || {};
        city = a.city || a.town || a.village || a.county || '';
        country = a.country || '';
      } catch (e) {}
      return { lat, lng, city, country, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '' };
    } catch (e) {
      // بديل: تحديد عبر IP
      try {
        const r = await fetch('https://ipwho.is/');
        const j = await r.json();
        if (j.success) return { lat: j.latitude, lng: j.longitude, city: j.city || '', country: j.country || '', tz: (j.timezone && j.timezone.id) || '' };
      } catch (e2) {}
      return { error: 'تعذّر تحديد الموقع تلقائيًا — اختر مدينتك يدويًا' };
    }
  }

  /* ------------------------- القرّاء ------------------------- */
  async function getReciters() {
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
          moshaf: (r.moshaf || []).filter(m => m.server && m.surah_total >= 114).map(m => ({ name: m.name, server: m.server })),
        }))
        .filter(r => r.moshaf.length);
      if (data.length) {
        const rank = new Map(window.NOOR.reciters.map((b, i) => [b.id, i]));
        data.sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 999) - (rank.has(b.id) ? rank.get(b.id) : 999));
        try { localStorage.setItem('noor-reciters', JSON.stringify({ at: Date.now(), data })); } catch (e) {}
        return data;
      }
    } catch (e) {}
    try {
      const c = JSON.parse(localStorage.getItem('noor-reciters'));
      if (c && Date.now() - c.at < 90 * 24 * 3600 * 1000 && c.data && c.data.length) return c.data;
    } catch (e) {}
    return window.NOOR.reciters;
  }

  /* ------------------------- تنزيل التلاوات (استماع بدون إنترنت) ------------------------- */
  const DL_KEY = 'noor-dl-manifest'; // { slug: { surahId: size } }
  let dlCb = null;

  function dlEvent(p) { if (dlCb) { try { dlCb(p); } catch (e) {} } }
  function dlManifest() {
    try { return JSON.parse(localStorage.getItem(DL_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveDlManifest(m) { try { localStorage.setItem(DL_KEY, JSON.stringify(m)); } catch (e) {} }

  function serverSlug(server) {
    return String(server || '').replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+$/, '');
  }
  function dlPath(server, surah) {
    return `quran-audio/${serverSlug(server)}/${String(surah).padStart(3, '0')}.mp3`;
  }

  async function dlDownload(server, surah) {
    const slug = serverSlug(server);
    const rel = dlPath(server, surah);
    const m = dlManifest();
    if (m[slug] && m[slug][surah]) {
      try {
        await Filesystem.stat({ path: rel, directory: 'DATA' });
        dlEvent({ type: 'done', slug, surah, size: m[slug][surah], cached: true });
        return { ok: true, cached: true, size: m[slug][surah] };
      } catch (e) { delete m[slug][surah]; saveDlManifest(m); }
    }
    try { await Filesystem.mkdir({ path: `quran-audio/${slug}`, directory: 'DATA', recursive: true }); } catch (e) {}

    let handle = null;
    try {
      handle = await Filesystem.addListener('progress', p => {
        if (p && p.contentLength > 0) dlEvent({ type: 'progress', slug, surah, received: p.bytes, total: p.contentLength });
      });
    } catch (e) {}

    try {
      await Filesystem.downloadFile({
        url: server + String(surah).padStart(3, '0') + '.mp3',
        path: rel,
        directory: 'DATA',
        progress: true,
      });
      if (handle) { try { await handle.remove(); } catch (e) {} }
      let size = 0;
      try { const st = await Filesystem.stat({ path: rel, directory: 'DATA' }); size = st.size || 0; } catch (e) {}
      m[slug] = m[slug] || {};
      m[slug][surah] = size;
      saveDlManifest(m);
      dlEvent({ type: 'done', slug, surah, size });
      return { ok: true, size };
    } catch (e) {
      if (handle) { try { await handle.remove(); } catch (e2) {} }
      const msg = String((e && e.message) || e);
      dlEvent({ type: 'error', slug, surah, error: msg });
      return { ok: false, error: msg };
    }
  }

  async function dlDelete({ server, surah } = {}) {
    const m = dlManifest();
    try {
      if (server && surah) {
        try { await Filesystem.deleteFile({ path: dlPath(server, surah), directory: 'DATA' }); } catch (e) {}
        if (m[serverSlug(server)]) delete m[serverSlug(server)][surah];
      } else if (server) {
        try { await Filesystem.rmdir({ path: `quran-audio/${serverSlug(server)}`, directory: 'DATA', recursive: true }); } catch (e) {}
        delete m[serverSlug(server)];
      } else {
        try { await Filesystem.rmdir({ path: 'quran-audio', directory: 'DATA', recursive: true }); } catch (e) {}
        for (const k of Object.keys(m)) delete m[k];
      }
    } catch (e) {}
    saveDlManifest(m);
    return m;
  }

  /* ------------------------- التذكير الدوري ------------------------- */
  let lastRemindIdx = -1;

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

  function reminderBody(it) {
    const tail = it.ref || it.source || '';
    return tail ? `${it.text}\n${tail}` : it.text;
  }

  function fmtTimeShort(d) {
    try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true }).format(d); }
    catch { return d.toLocaleTimeString(); }
  }

  /* ------------------------- الإشعارات ------------------------- */
  let notifId = 900000;
  let channelReady = false;

  // قناة إشعارات بصوت واهتزاز مخصصين
  async function ensureChannel() {
    if (channelReady) return;
    try {
      await LocalNotifications.createChannel({
        id: 'noor',
        name: 'إشعارات نور',
        description: 'أوقات الصلاة والأذكار والتذكيرات',
        importance: 4, // HIGH — صوت + ظهور علوي
        sound: 'noor_notify.wav',
        visibility: 1,
        vibration: true,
      });
      // قنوات الأذان: تُستخدم لدخول وقت الصلاة فقط (الفجر بصوت مختلف)
      // تُنشأ دائمًا — التحكم بالاستخدام عند الجدولة (لأن القنوات لا يمكن تعديلها بعد إنشائها)
      await LocalNotifications.createChannel({
        id: 'noor_adhan',
        name: 'أذان نور',
        description: 'أذان دخول وقت الصلاة',
        importance: 4,
        sound: 'adhan.mp3',
        visibility: 1,
        vibration: true,
      });
      await LocalNotifications.createChannel({
        id: 'noor_adhan_fajr',
        name: 'أذان نور — الفجر',
        description: 'أذان دخول وقت صلاة الفجر',
        importance: 4,
        sound: 'adhan_fajr.mp3',
        visibility: 1,
        vibration: true,
      });
      // قناة التكبيرتين (وضع الأذان المختصر) — تُنشأ دائمًا والاختيار عند الجدولة
      await LocalNotifications.createChannel({
        id: 'noor_adhan_takbir',
        name: 'أذان نور — تكبيرتان',
        description: 'تكبيرتا الأذان فقط عند دخول الوقت',
        importance: 4,
        sound: 'adhan_takbir.mp3',
        visibility: 1,
        vibration: true,
      });
      channelReady = true;
    } catch (e) {
      console.error('createChannel failed', e);
    }
  }

  async function hasPermission() {
    try {
      const s = await LocalNotifications.checkPermissions();
      return s.display === 'granted';
    } catch (e) { return false; }
  }

  async function ensurePermission() {
    try {
      if (await hasPermission()) return true;
      const s = await LocalNotifications.requestPermissions();
      return s.display === 'granted';
    } catch (e) { return false; }
  }

  async function showNow(title, body) {
    if (!(await ensurePermission())) return false;
    await ensureChannel();
    try {
      await LocalNotifications.schedule({ notifications: [ntf(title, body, new Date(Date.now() + 300))] });
      return true;
    } catch (e) { return false; }
  }

  // بناء كائن الإشعار (مع قناة الصوت المخصصة إن كانت جاهزة)
  // channelId اختياري: يُمرَّر لقنوات الأذان، وإلا تُستخدم قناة «noor» الافتراضية
  function ntf(title, body, at, channelId) {
    return {
      id: ++notifId,
      title,
      body,
      ...(channelReady ? { channelId: channelId || 'noor' } : {}),
      schedule: { at, allowWhileIdle: true },
    };
  }

  // الموعد القادم للتذكير الدوري: يُحسب من الطور المحفوظ (phase) بدل تخزين "نهاية الدفعة"
  // — يمنع الخطأ الذي يجعل المؤقت يعرض مئات الدقائق، ويمنع فجوة عند إعادة الجدولة
  function nextRemindTime(now) {
    const r = settings.remind;
    const ms = Math.max(1, Number(r && r.interval) || 30) * 60000;
    const phase = Number(localStorage.getItem(LS_REMIND_PHASE)) || 0;
    if (!phase || phase > now + ms) return { phase: now + ms, at: now + ms }; // أول تشغيل أو قيمة قديمة
    if (phase > now) return { phase, at: phase };
    // مرّ الموعد الحالي — نبحث عن أول مضاعف للطور لم يمرّ بعد
    return { phase, at: phase + (Math.floor((now - phase) / ms) + 1) * ms };
  }

  // جدولة الإشعارات للأيام القادمة (تُستدعى عند الفتح وبعد أي تغيير إعدادات)
  async function scheduleAll() {
    if (!(await ensurePermission())) return;
    await ensureChannel();
    const now = Date.now();
    const list = [];
    const loc = settings.location.city || 'موقعي';

    // أوقات الصلاة:7 أيام قادمة
    if (settings.notify.prayer) {
      const before = Number(settings.notify.minutesBefore) || 0;
      for (let d = 0; d < 7; d++) {
        const day = new Date();
        day.setHours(0, 0, 0, 0);
        day.setDate(day.getDate() + d);
        const times = prayerTimesFor(day);
        for (const p of PRAYERS) {
          if (p.silent) continue;
          const t = times[p.key].getTime();
          if (t > now) {
            // دخول الوقت: وضع الأذان (كامل/تكبيرتان) — والفجر بصوته الخاص في الوضع الكامل
            const adhanMode = settings.notify && settings.notify.adhanMode === 'takbir' ? 'takbir' : 'full';
            const ch = settings.notify.adhan === false ? undefined
              : adhanMode === 'takbir' ? 'noor_adhan_takbir'
              : (p.key === 'fajr' ? 'noor_adhan_fajr' : 'noor_adhan');
            list.push(ntf(`حان الآن وقت صلاة ${p.label} 🕌`, `${fmtTimeShort(new Date(t))} — ${loc}`, new Date(t), ch));
          }
          if (before > 0 && t - before * 60000 > now) {
            list.push(ntf(`بعد ${before} دقائق صلاة ${p.label}`, `موعد ${p.label} على ${fmtTimeShort(new Date(t))} — ${loc}`, new Date(t - before * 60000)));
          }
        }
      }
    }

    // تذكير الأذكار اليومي:7 أيام
    if (settings.notify.adhkar) {
      for (let d = 0; d < 7; d++) {
        for (const [k, cfg] of Object.entries(settings.reminders || {})) {
          if (!cfg || !cfg.enabled || !REMIND_TITLES[k]) continue;
          const [hh, mm] = String(cfg.time || '').split(':').map(Number);
          if (isNaN(hh)) continue;
          const at = new Date();
          at.setHours(0, 0, 0, 0);
          at.setDate(at.getDate() + d);
          at.setHours(hh, mm, 0, 0);
          if (at.getTime() > now) {
            list.push(ntf(REMIND_TITLES[k][0], REMIND_TITLES[k][1], at));
          }
        }
      }
    }

    // نوافل: قيام الليل (الثلث الأخير من ليلة اليوم — بين المغرب وفجر الغد) + الضحى: 7 أيام
    const nf = settings.nawafil || {};
    if ((nf.qiyam && nf.qiyam.enabled) || (nf.duha && nf.duha.enabled)) {
      for (let d = 0; d < 7; d++) {
        const day = new Date();
        day.setHours(0, 0, 0, 0);
        day.setDate(day.getDate() + d);
        const nextDay = new Date(day); nextDay.setDate(nextDay.getDate() + 1);
        const times = prayerTimesFor(day);
        if (nf.qiyam && nf.qiyam.enabled) {
          const mag = times.maghrib.getTime();
          const fajr = prayerTimesFor(nextDay).fajr.getTime();
          const third = fajr - (fajr - mag) / 3; // بداية الثلث الأخير
          const at = third - (Number(nf.qiyam.offset) || 0) * 60000;
          if (at > now) list.push(ntf('قيام الليل 🌙', `حان وقت الثلث الأخير من الليل — أحب الأوقات للدعاء (${fmtTimeShort(new Date(third))})`, new Date(at)));
        }
        if (nf.duha && nf.duha.enabled) {
          const at = times.sunrise.getTime() + (Number(nf.duha.offset) || 20) * 60000;
          if (at > now) list.push(ntf('صلاة الضحى ☀️', `حان وقت الضحى (${fmtTimeShort(new Date(at))}) — ركعتان أو أكثر`, new Date(at)));
        }
      }
    }

    // التذكير الدوري (آيات · أدعية · أذكار): حتى48 ساعة قادمة بحد أقصى300 إشعار
    const r = settings.remind;
    if (r && r.enabled && r.interval > 0) {
      const nr = nextRemindTime(now);
      localStorage.setItem(LS_REMIND_PHASE, String(nr.phase));
      let next = nr.at;
      let count = 0;
      const horizon = now + 48 * 3600 * 1000;
      while (next < horizon && count < 300) {
        const it = pickReminder();
        list.push(ntf(TYPE_TITLES[it.type] || 'تذكير', reminderBody(it), new Date(next)));
        next += Math.max(1, r.interval) * 60000;
        count++;
      }
    }

    try {
      await LocalNotifications.cancelAll();
      if (list.length) await LocalNotifications.schedule({ notifications: list });
    } catch (e) { console.error('schedule failed', e); }
  }

  /* ------------------------- التحديث التلقائي من GitHub ------------------------- */
  const UPD = {
    url: 'https://api.github.com/repos/crazymido/Noor_app/releases/latest',
    cb: null,               // مستقبِل حالة التحديث (البطاقة)
    last: null,             // آخر حالة مُرسلة
    running: false,
    readyPath: localStorage.getItem('noor-upd-path') || null,    // APK جاهز للتثبيت
    readyVersion: localStorage.getItem('noor-upd-ready') || null,
  };

  function pushUpd(s) {
    UPD.last = s;
    if (UPD.cb) { try { UPD.cb(s); } catch (e) {} }
  }

  // مقارنة إصدارات: هل a أحدث من b؟
  function verGt(a, b) {
    const pa = String(a || '0').replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0').replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return false;
  }

  async function curVer() {
    try { const info = await App.getInfo(); return (info && info.version) || '0.0.0'; }
    catch (e) { return '0.0.0'; }
  }

  // تنزيل صامت للـAPK مع عرض نسبة التقدم
  async function downloadApk(url, version) {
    const fname = 'Noor-Update-' + version + '.apk';
    try { await Filesystem.deleteFile({ path: fname, directory: 'CACHE' }); } catch (e) {}
    pushUpd({ status: 'downloading', version, progress: 0 });

    let handle = null;
    try {
      handle = await Filesystem.addListener('progress', p => {
        if (p && p.contentLength > 0) {
          const pct = Math.max(1, Math.min(99, Math.round((p.bytes / p.contentLength) * 100)));
          pushUpd({ status: 'downloading', version, progress: pct });
        }
      });
    } catch (e) {}

    const ret = await Filesystem.downloadFile({
      url,
      path: fname,
      directory: 'CACHE',
      progress: true,
    });
    if (handle) { try { await handle.remove(); } catch (e) {} }

    let path = String((ret && (ret.path || ret.uri)) || '').replace(/^file:\/\//, '');
    if (!path.startsWith('/')) {
      const gu = await Filesystem.getUri({ path: fname, directory: 'CACHE' });
      path = String((gu && gu.uri) || '').replace(/^file:\/\//, '');
    }
    if (!path.startsWith('/')) throw new Error('download produced no path');

    UPD.readyPath = path;
    UPD.readyVersion = version;
    localStorage.setItem('noor-upd-path', path);
    localStorage.setItem('noor-upd-ready', version);
    pushUpd({ status: 'ready', version, progress: 100 });
    showNow('تحديث نور جاهز للتثبيت 🔄',
      `تم تنزيل النسخة ${version} — افتح الإعدادات ← التحديثات ثم اضغط «تثبيت الآن»`);
    return path;
  }

  // الفحص: releases/latest من المستودع → مقارنة → تنزيل صامت عند التوفر
  async function checkUpdateImpl() {
    if (UPD.running) return UPD.last || { status: 'checking' };
    UPD.running = true;
    try {
      pushUpd({ status: 'checking', version: null, progress: 0 });
      const cur = await curVer();

      // تنزيل جاهز من فحص سابق (بعد إعادة تشغيل التطبيق)؟
      if (UPD.readyPath && UPD.readyVersion && verGt(UPD.readyVersion, cur)) {
        let exists = true;
        try { await Filesystem.stat({ path: UPD.readyPath }); } catch (e) { exists = false; }
        if (exists) {
          const r = { status: 'ready', version: UPD.readyVersion, progress: 100 };
          pushUpd(r);
          UPD.running = false;
          return r;
        }
        UPD.readyPath = null;
        UPD.readyVersion = null;
        localStorage.removeItem('noor-upd-path');
        localStorage.removeItem('noor-upd-ready');
      }

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      const res = await fetch(UPD.url, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const rel = await res.json();
      const latest = String(rel.tag_name || '').replace(/^v/, '');
      localStorage.setItem('noor-upd-checked', String(Date.now()));

      if (!latest || !verGt(latest, cur)) {
        const r = { status: 'latest', version: null, progress: 0 };
        pushUpd(r);
        UPD.running = false;
        return r;
      }

      const asset = (rel.assets || []).find(a => /^Noor-Android-[\d.]+\.apk$/i.test(a.name || ''));
      if (!asset || !asset.browser_download_url) throw new Error('APK asset missing');

      pushUpd({ status: 'available', version: latest, progress: 0 });
      await downloadApk(asset.browser_download_url, latest);
      UPD.running = false;
      return { status: 'ready', version: latest, progress: 100 };
    } catch (e) {
      UPD.running = false;
      const r = { status: 'error', version: null, progress: 0 };
      pushUpd(r);
      return r;
    }
  }

  // فحص تلقائي عند بدء التشغيل — مرة كل 24 ساعة (تنزيل صامت عند التوفر)
  setTimeout(() => {
    const last = Number(localStorage.getItem('noor-upd-checked') || 0);
    if (!UPD.running && Date.now() - last > 24 * 3600 * 1000) {
      checkUpdateImpl().catch(() => {});
    }
  }, 25000);

  /* ------------------------- الواجهة العامة (نفس عقد نسخة ويندوز) ------------------------- */
  window.noor = {
    getSettings: async () => settings,

    setSettings: async patch => {
      if (patch && patch.counters) settings.counters = patch.counters;
      settings = deepMerge(settings, patch || {});
      saveSettings();
      if (patch && patch.remind) {
        // إعادة تعيين طور التذكير: أول إشعار بعد المدة الجديدة من لحظة الحفظ
        localStorage.setItem(LS_REMIND_PHASE, String(Date.now() + Math.max(1, (settings.remind && settings.remind.interval) || 30) * 60000));
      }
      // مفاتيح صامتة (المصحف/العدّاد/الحفظ/الورد…) لا تمسّ جدولة الإشعارات — تُستدعى كثيرًا أثناء القراءة
      const QUIET = ['counters', 'mushaf', 'quran', 'quranMode', 'hijriOffset', 'hifz', 'wird', 'wirdState'];
      const keys = Object.keys(patch || {});
      if (!keys.length || !keys.every(k => QUIET.includes(k))) scheduleAll();
      return settings;
    },

    getPrayerTimes,

    detectLocation,

    getReciters,

    /* تنزيل التلاوات (استماع بدون إنترنت) */
    dlDownload,
    dlList: async () => dlManifest(),
    dlUri: async (server, surah) => {
      try {
        const r = await Filesystem.getUri({ path: dlPath(server, surah), directory: 'DATA' });
        return (r && r.uri) || null;
      } catch (e) { return null; }
    },
    dlDelete,
    onDl: cb => { dlCb = cb; return () => { dlCb = null; }; },

    testNotification: () => showNow('إشعار تجريبي من نور ✨', 'الإشعارات تعمل بنجاح — ستصلك أوقات الصلاة والأذكار'),

    notifyAdhkar: (title, body) => showNow(title, body),

    sampleReminder: async () => {
      const it = pickReminder();
      await showNow(TYPE_TITLES[it.type] || 'تذكير', reminderBody(it));
      return it;
    },

    remindStatus: async () => {
      const enabled = !!(settings.remind && settings.remind.enabled);
      const interval = Number((settings.remind && settings.remind.interval) || 30);
      let nextAt = null;
      if (enabled && interval > 0) {
        nextAt = new Date(nextRemindTime(Date.now()).at).toISOString();
      }
      return {
        enabled,
        interval,
        kind: (settings.remind && settings.remind.kind) || 'mix',
        nextAt,
      };
    },

    /* تحديث التطبيق من GitHub (نفس عقد نسخة ويندوز) */
    getVersion: () => curVer(),

    checkUpdate: () => checkUpdateImpl(),

    onUpdateStatus: cb => {
      UPD.cb = cb;
      if (UPD.last) { try { cb(UPD.last); } catch (e) {} }
      return () => { UPD.cb = null; };
    },

    // فتح مثبّت التحديث الرسمي (الملف منزَّل مسبقًا)
    installUpdate: async () => {
      if (!UPD.readyPath) return { status: 'error', message: 'لا يوجد تحديث جاهز' };
      try {
        await NoorUpdater.install({ path: UPD.readyPath });
        return { status: 'installing' };
      } catch (e) {
        return { status: 'error', message: String((e && e.message) || e) };
      }
    },

    onTick: cb => {
      setInterval(cb, 30000);
      return () => {};
    },
  };

  /* ------------------------- الإقلاع والجدولة ------------------------- */
  scheduleAll();
  setInterval(scheduleAll, 6 * 3600 * 1000); // إعادة جدولة كل6 ساعات أثناء التشغيل
  try {
    App.addListener('resume', () => scheduleAll());
  } catch (e) {}

  // زر الرجوع في أندرويد: عودة للرئيسية ثم تصغير
  try {
    App.addListener('backAction', () => {
      const view = (location.hash || '').replace('#/', '') || 'home';
      if (view !== 'home') {
        location.hash = '#/home';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } else if (App.minimizeApp) {
        App.minimizeApp();
      }
    });
  } catch (e) {}
})();
