/* ============================================================
   نور — منطق الواجهة
   ============================================================ */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const DATA = window.NOOR;

const PRAYER_META = {
  fajr:    { label: 'الفجر',  icon: '🌄' },
  sunrise: { label: 'الشروق', icon: '🌅' },
  dhuhr:   { label: 'الظهر',  icon: '☀️' },
  asr:     { label: 'العصر',  icon: '🌤️' },
  maghrib: { label: 'المغرب', icon: '🌇' },
  isha:    { label: 'العشاء', icon: '🌙' },
};
const PRAYER_ORDER = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
const REAL_PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

const METHOD_LABELS = {
  MuslimWorldLeague: 'رابطة العالم الإسلامي',
  Egyptian: 'الهيئة المصرية',
  UmmAlQura: 'أم القرى — مكة',
  Karachi: 'جامعة كراتشي',
  Dubai: 'دبي', Qatar: 'قطر', Kuwait: 'الكويت',
  Singapore: 'سنغافورة', MoonsightingCommittee: 'لجنة الهلال',
  NorthAmerica: 'أمريكا الشمالية', Turkey: 'تركيا', Tehran: 'طهران', Other: 'طريقة أخرى',
};

const state = {
  settings: null,
  prayer: null,
  reciters: [],
  view: 'home',
  cat: DATA.adhkar.categories[0].id,
  surahId: null,
  reciterIdx: 0,
  moshafIdx: 0,
  quranMode: 'listen', // 'listen' استماع | 'read' قراءة
  adhanAudio: null, // مشغّل الأذان (ويندوز)
};

/* ------------------------- أدوات ------------------------- */
function locTZ() {
  try { return (state.settings && state.settings.location.tz) || undefined; } catch { return undefined; }
}
function fmtTime(d) {
  try {
    return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: locTZ() }).format(d);
  } catch {
    return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
  }
}
const fmtClock = d => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const pad = n => String(n).padStart(2, '0');

function toast(msg) {
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#e2c275;color:#14231e;padding:11px 24px;border-radius:12px;font-weight:700;font-size:14.5px;z-index:99;box-shadow:0 12px 30px -12px rgba(0,0,0,.8);animation:fade .3s ease';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2400);
}

let actx = null;
function beep(freq = 900, dur = 0.12) {
  try {
    actx = actx || new AudioContext();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.value = 0.05;
    o.connect(g); g.connect(actx.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.stop(actx.currentTime + dur);
  } catch (e) {}
}

async function saveCounters() {
  clearTimeout(saveCounters._t);
  saveCounters._t = setTimeout(async () => {
    state.settings = await noor.setSettings({ counters: state.settings.counters });
  }, 350);
}

/* ------------------------- التنقل ------------------------- */
function setView(v) {
  state.view = v;
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
  location.hash = '#/' + v;
  if (v === 'quran') setTimeout(() => $('#surahList').scrollTop = 0, 0);
}

function route() {
  const raw = (location.hash || '').replace('#/', '') || 'home';
  const qIdx = raw.indexOf('?');
  const v = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
  const params = qIdx >= 0 ? new URLSearchParams(raw.slice(qIdx + 1)) : null;
  if (['home', 'adhkar', 'quran', 'hifz', 'settings'].includes(v)) {
    state.view = v;
    $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    $$('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
    if (v === 'home') startCompass(); else stopCompass();
    if (v !== 'adhkar') stopSpeakAll();
    if (v === 'hifz') enterHifz();
    if (v === 'quran') {
      const q = params && params.get('q');
      if (!READ.entered && (state.quranMode === 'read' || q)) {
        setQuranMode('read', { silent: true, query: q || undefined }).catch(() => {});
      } else if (q && READ.entered) {
        $('#ayahSearch').value = q;
        renderSearchPop(q);
      }
    }
  }
}

window.addEventListener('hashchange', route);

// توفير البطارية: إيقاف المستشعر عند إخفاء التطبيق ثم إعادته عند الرجوع للرئيسية
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCompass();
  else if (state.view === 'home') startCompass();
});

/* ------------------------- التاريخ ------------------------- */
function hijriDate(date) {
  const off = (state.settings.hijriOffset || 0) * 86400000;
  return new Date(date.getTime() + off);
}

function renderDates() {
  const now = new Date();
  const h = hijriDate(now);

  const full = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(h);
  const day = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric' }).format(h);
  const monthYear = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { month: 'long', year: 'numeric' }).format(h);
  const weekday = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { weekday: 'long' }).format(h);
  const greg = new Intl.DateTimeFormat('ar-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);

  $('#hijriDate').textContent = full;
  $('#gregDate').textContent = greg;
  $('#hijriBig').textContent = weekday;
  $('#hijriSmall').textContent = day;
  $('#hijriGreg').textContent = `${monthYear} هـ · ${greg}`;
  $('#miniHijri').textContent = `${day} ${monthYear}`;
  updateWirdUI(); // قد يمرّ يوم جديد ويُصفَّر الورد
}

function tickClock() {
  $('#miniClock').textContent = fmtClock(new Date());
}

/* ------------------------- الصلاة ------------------------- */
function nextPrayerInfo() {
  const now = Date.now();
  const entries = PRAYER_ORDER
    .filter(k => k !== 'sunrise')
    .map(k => ({ key: k, date: new Date(state.prayer.times[k]) }));

  let next = entries.find(e => e.date.getTime() > now);
  let tomorrow = false;
  if (!next) {
    next = { key: 'fajr', date: new Date(state.prayer.tomorrowFajr) };
    tomorrow = true;
  }
  const idx = entries.indexOf(next);
  const prev = idx > 0 ? entries[idx - 1] : { key: 'isha', date: new Date(state.prayer.times.isha) };
  return { next, prev, tomorrow };
}

function renderTimes() {
  const { next } = nextPrayerInfo();
  const grid = $('#timesGrid');
  grid.innerHTML = PRAYER_ORDER.map(k => {
    const d = new Date(state.prayer.times[k]);
    const cls = k === next.key ? 'next' : (d.getTime() < Date.now() ? 'past' : '');
    return `<div class="time-cell ${cls}">
      <div class="t-icon">${PRAYER_META[k].icon}</div>
      <div class="t-name">${PRAYER_META[k].label}</div>
      <div class="t-time">${fmtTime(d)}</div>
    </div>`;
  }).join('');

  $('#npName').textContent = PRAYER_META[next.key].label + (next.tomorrow ? ' · غدًا' : '');
  $('#npTime').textContent = fmtTime(next.date);
  $('#npLocation').textContent = `${state.prayer.location.city}${state.prayer.location.country ? '، ' + state.prayer.location.country : ''}`;
  $('#npMethod').textContent = METHOD_LABELS[state.prayer.method] || '';
  $('#homeSub').textContent = `مواقيت ${state.prayer.location.city} — ${METHOD_LABELS[state.prayer.method] || ''}`;

  // أوقات النافلة: الثلث الأخير من الليلة الحالية + وقت الضحى اليوم
  const nfLine = $('#nawafilLine');
  if (nfLine && state.prayer) {
    try {
      const mag = new Date(state.prayer.times.maghrib).getTime();
      const fajrNext = new Date(state.prayer.tomorrowFajr).getTime();
      const third = fajrNext - (fajrNext - mag) / 3;
      const nf = (state.settings && state.settings.nawafil) || {};
      const duha = new Date(state.prayer.times.sunrise).getTime() + ((nf.duha && nf.duha.offset) || 20) * 60000;
      nfLine.innerHTML = `<span>🌙 الثلث الأخير ${fmtTime(new Date(third))}</span><span>☀️ الضحى ${fmtTime(new Date(duha))}</span>`;
    } catch (e) { nfLine.textContent = '—'; }
  }
}

function tickNext() {
  const { next, prev } = nextPrayerInfo();
  const now = Date.now();
  const diff = Math.max(0, next.date.getTime() - now);
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  $('#npCountdown').textContent = `${pad(h)}:${pad(m)}:${pad(s)}`;

  const span = next.date.getTime() - prev.date.getTime();
  const done = Math.min(100, Math.max(0, ((now - prev.date.getTime()) / span) * 100));
  $('#npBar').style.width = done.toFixed(2) + '%';
}

function renderQibla() {
  const { lat, lng } = state.prayer.location;
  // المسافة إلى الكعبة (تقريب)
  const R = 6371, toR = x => x * Math.PI / 180;
  const dLat = toR(21.4225 - lat), dLng = toR(39.8262 - lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat)) * Math.cos(toR(21.4225)) * Math.sin(dLng / 2) ** 2;
  const km = 2 * R * Math.asin(Math.sqrt(a));

  const box = $('#qiblaDegBox');
  state.inMakkah = km < 10;
  if (km < 10) {
    $('#qiblaNeedle').style.transform = 'rotate(0deg)';
    box.innerHTML = 'أنت في مكة المكرمة — القبلة أمامك';
    return;
  }
  const deg = Math.round(state.prayer.qibla);
  $('#qiblaNeedle').style.transform = `rotate(${deg}deg)`;
  box.innerHTML = `<span id="qiblaDeg">${deg}</span>° من الشمال`;
}

/* ------------------------- البوصلة الحيّة (مستشعر اتجاه الهاتف) -------------------------
   تستمع لمستشعر الاتجاه المطلق في أندرويد/iOS:
   - قرص البوصلة (ش/ق/ج/غ) يدور بـ −heading فيتبع الشمال الحقيقي
   - المؤشر يبقى داخل القرص بزاوية القبلة → على الشاشة = (القبلة − heading)
   - عند المحاذاة (≤4°): اهتزاز خفيف + وهج حول رمز الكعبة
   - بلا مستشعر (سطح المكتب/أجهزة قديمة): تبقى ثابتة كالسابق مع رسالة حالة
   ---------------------------------------------------------- */
const compass = {
  active: false,      // البوصلة مطلوبة (الصفحة الرئيسية مرئية + التطبيق ظاهر)
  attached: false,    // المستشعر موصول
  gotEvent: false,    // وصلت أحداث اتجاه فعلية
  target: 0,          // آخر قراءة من المستشعر (من الشمال، بالاتجاه المعكوس)
  display: 0,         // الاتجاه المعروض (يُتقرب منه بأقصر مسار لتفادي قفز359°→1°)
  raf: 0,
  timer: 0,
  wasAligned: false,
  iosHandler: null,
};

function compassHint(t) {
  const el = $('#qiblaHint');
  if (el) el.textContent = t || '';
}

// زاوية المؤشر على الشاشة: 0 = الهاتف يشير للقبلة
function qiblaScreenAngle() {
  if (!state.prayer) return null;
  if (state.inMakkah) return 0;
  const q = state.prayer.qibla || 0;
  return (((q - compass.display) % 360) + 360) % 360;
}

function applyCompass() {
  const ring = $('.compass-ring');
  if (ring) ring.style.transform = `rotate(${(-compass.display).toFixed(2)}deg)`;
  const a = qiblaScreenAngle();
  if (a == null || !compass.gotEvent) return;
  const aligned = a <= 4 || a >= 356;
  const kaba = $('.compass-kaba');
  if (kaba) kaba.classList.toggle('aligned', aligned);
  if (aligned !== compass.wasAligned) {
    if (aligned) {
      if (!state.inMakkah) { try { navigator.vibrate && navigator.vibrate(60); } catch (e) {} }
      compassHint('✓ أنت تواجه القبلة الآن');
    } else {
      compassHint('حرّك الهاتف بشكل 8 لمعايرة البوصلة');
    }
    compass.wasAligned = aligned;
  }
}

function compassLoop() {
  if (!compass.active) { compass.raf = 0; return; }
  const d = ((compass.target - compass.display + 540) % 360) - 180; // أقصر مسار
  if (Math.abs(d) >= 0.01) {
    compass.display += Math.abs(d) < 0.25 ? d : d * 0.16; // تنعيم تدريجي
    applyCompass();
  }
  compass.raf = requestAnimationFrame(compassLoop);
}

function onOrientation(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading; // iOS
  else if (typeof e.alpha === 'number' && (e.absolute || e.type === 'deviceorientationabsolute')) h = (360 - e.alpha) % 360; // أندرويد مطلق
  if (h == null || isNaN(h)) return;
  const first = !compass.gotEvent;
  compass.gotEvent = true;
  compass.target = h;
  if (first) {
    compassHint('حرّك الهاتف بشكل 8 لمعايرة البوصلة');
    applyCompass();
  }
}

function attachCompass() {
  if (compass.attached || !compass.active) return;
  compass.attached = true;
  window.addEventListener('deviceorientationabsolute', onOrientation, true);
  window.addEventListener('deviceorientation', onOrientation, true);
  if (!compass.raf) compass.raf = requestAnimationFrame(compassLoop);
  clearTimeout(compass.timer);
  compass.timer = setTimeout(() => {
    if (!compass.gotEvent) compassHint('البوصلة غير متاحة — الاتجاه ثابت من الشمال');
  }, 5000);
}

function startCompass() {
  if (compass.active) return;
  compass.active = true;
  // iOS فقط: يطلب إذن المستشعر داخل استجابة لمس — نربطه بلمس بطاقة القبلة
  // (نقيس بـUA لأن Chromium/أندرويد قد يعرّف requestPermission بدون أن يحتاجه)
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const needsIOSPerm = isIOS && typeof DeviceOrientationEvent !== 'undefined' &&
    typeof DeviceOrientationEvent.requestPermission === 'function';
  if (needsIOSPerm && !compass.gotEvent) {
    compassHint('اضغط على البوصلة للسماح باستخدام مستشعر الاتجاه');
    const card = $('.qibla-card');
    compass.iosHandler = () => {
      DeviceOrientationEvent.requestPermission().then(p => {
        if (p === 'granted') attachCompass();
        else compassHint('لم يُسمح باستخدام البوصلة');
      }).catch(() => {});
    };
    if (card) card.addEventListener('click', compass.iosHandler);
    return;
  }
  attachCompass();
}

function stopCompass() {
  if (!compass.active && !compass.attached) return;
  compass.active = false;
  if (compass.raf) { cancelAnimationFrame(compass.raf); compass.raf = 0; }
  clearTimeout(compass.timer);
  window.removeEventListener('deviceorientationabsolute', onOrientation, true);
  window.removeEventListener('deviceorientation', onOrientation, true);
  if (compass.iosHandler) {
    const card = $('.qibla-card');
    if (card) card.removeEventListener('click', compass.iosHandler);
    compass.iosHandler = null;
  }
  compass.attached = false;
  compassHint('');
}

async function refreshPrayer() {
  state.prayer = await noor.getPrayerTimes();
  renderTimes();
  renderQibla();
  tickNext();
}

/* ------------------------- الأذكار ------------------------- */
function counters() {
  state.settings.counters = state.settings.counters || {};
  return state.settings.counters;
}

function renderChips() {
  $('#adhkarChips').innerHTML = DATA.adhkar.categories.map(c =>
    `<button class="chip ${c.id === state.cat ? 'active' : ''}" data-cat="${c.id}">${c.icon} ${c.name}</button>`
  ).join('');
}

function renderAdhkar() {
  const cat = DATA.adhkar.categories.find(c => c.id === state.cat);
  const cs = counters();

  $('#adhkarList').innerHTML = cat.items.map((it, i) => {
    const c = cs[`${cat.id}:${i}`] || 0;
    const done = c >= it.count;
    return `<div class="dhikr ${done ? 'done' : ''}" data-i="${i}">
      <div class="dhikr-flash"></div>
      <div class="dhikr-body">
        <div class="dhikr-text">${it.text}</div>
        ${it.note ? `<div class="dhikr-note">${it.note}</div>` : ''}
        <div class="dhikr-tools">
          <button class="dhikr-tool dhikr-speak" data-i="${i}" title="استمع للذكر">🔊</button>
          <button class="dhikr-tool dhikr-copy" data-i="${i}" title="نسخ الذكر">📋</button>
        </div>
      </div>
      <div class="dhikr-counter"><b>${Math.min(c, it.count)}</b><small>/${it.count}</small></div>
    </div>`;
  }).join('');

  updateAdhkarProgress();
}

function updateAdhkarProgress() {
  const cat = DATA.adhkar.categories.find(c => c.id === state.cat);
  const cs = counters();
  let total = 0, done = 0;
  cat.items.forEach((it, i) => {
    total += it.count;
    done += Math.min(cs[`${cat.id}:${i}`] || 0, it.count);
  });
  $('#adhkarDone').textContent = done;
  $('#adhkarTotal').textContent = total;
  $('#adhkarBar').style.width = total ? ((done / total) * 100).toFixed(1) + '%' : '0%';
}

function bumpDhikr(i) {
  const cat = DATA.adhkar.categories.find(c => c.id === state.cat);
  const it = cat.items[i];
  const key = `${cat.id}:${i}`;
  const cs = counters();
  const cur = cs[key] || 0;
  if (cur >= it.count) return;
  cs[key] = cur + 1;

  const card = $(`.dhikr[data-i="${i}"]`);
  if (card) {
    card.querySelector('b').textContent = cs[key];
    const flash = card.querySelector('.dhikr-flash');
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    if (cs[key] >= it.count) {
      card.classList.add('done');
      beep(1100, 0.16);
      setTimeout(() => beep(1400, 0.14), 130);
    } else {
      beep(760, 0.07);
    }
  }
  updateAdhkarProgress();
  saveCounters();
}

/* ------------------------- الأذكار الصوتية (نطق) ------------------------- */
const SPEECH = { playing: false, idx: -1, cat: null };

function speakText(text, onend) {
  try {
    if (!('speechSynthesis' in window)) { if (onend) onend(); return false; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ar-SA';
    u.rate = 0.9;
    try {
      const v = speechSynthesis.getVoices().find(x => /^ar/i.test(x.lang));
      if (v) u.voice = v;
    } catch (e) {}
    u.onend = () => onend && onend();
    u.onerror = () => onend && onend();
    speechSynthesis.speak(u);
    return true;
  } catch (e) { if (onend) onend(); return false; }
}

function speakDhikr(i) {
  const cat = DATA.adhkar.categories.find(c => c.id === state.cat);
  if (!cat || !cat.items[i]) return;
  if (!speakText(cat.items[i].text)) toast('النطق الصوتي غير متاح على هذا الجهاز');
}

function updateSpeakBtn() {
  const b = $('#btnSpeakAll');
  if (!b) return;
  b.textContent = SPEECH.playing ? '⏹ إيقاف الصوت' : '🔊 تشغيل صوتي';
  b.classList.toggle('active', SPEECH.playing);
}

function stopSpeakAll() {
  if (!SPEECH.playing) return;
  SPEECH.playing = false;
  try { speechSynthesis.cancel(); } catch (e) {}
  $$('.dhikr.speaking').forEach(el => el.classList.remove('speaking'));
  updateSpeakBtn();
}

function speakNext() {
  if (!SPEECH.playing) return;
  const cat = DATA.adhkar.categories.find(c => c.id === state.cat);
  if (!cat || SPEECH.cat !== state.cat) { stopSpeakAll(); return; }
  SPEECH.idx++;
  if (SPEECH.idx >= cat.items.length) { stopSpeakAll(); toast('انتهى تشغيل الأذكار صوتياً ✓'); return; }
  const i = SPEECH.idx;
  $$('.dhikr.speaking').forEach(el => el.classList.remove('speaking'));
  const card = document.querySelector(`.dhikr[data-i="${i}"]`);
  if (card) { card.classList.add('speaking'); card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  speakText(cat.items[i].text, () => setTimeout(speakNext, 450));
}

function toggleSpeakAll() {
  if (SPEECH.playing) { stopSpeakAll(); return; }
  SPEECH.playing = true;
  SPEECH.idx = -1;
  SPEECH.cat = state.cat;
  updateSpeakBtn();
  speakNext();
}

/* ------------------------- حلقات الذكر ------------------------- */
const CIRCLE = { idx: 0, startedAt: 0 };
const CIRC_LEN = 2 * Math.PI * 54;

function circleCat() { return DATA.adhkar.categories.find(c => c.id === state.cat); }

function fillCircleCat() {
  const sel = $('#circleCat');
  if (sel.options.length === DATA.adhkar.categories.length) return;
  sel.innerHTML = DATA.adhkar.categories.map(c => `<option value="${c.id}">${c.icon} ${c.name}</option>`).join('');
}

function openCircle() {
  fillCircleCat();
  $('#circleCat').value = state.cat;
  CIRCLE.idx = 0;
  CIRCLE.startedAt = Date.now();
  const ov = $('#circleOverlay');
  ov.hidden = false;
  requestAnimationFrame(() => ov.classList.add('open'));
  renderCircle();
}

function closeCircle() {
  const ov = $('#circleOverlay');
  if (ov.hidden) return;
  ov.classList.remove('open');
  setTimeout(() => { ov.hidden = true; }, 200);
}

function circleTotals(cat) {
  const cs = counters();
  let done = 0, total = 0;
  cat.items.forEach((it, i) => { total += it.count; done += Math.min(cs[`${cat.id}:${i}`] || 0, it.count); });
  return { done, total };
}

function renderCircle() {
  const cat = circleCat();
  if (!cat) return;
  const { done, total } = circleTotals(cat);
  const overall = total ? done / total : 0;
  const fg = $('#circleFg');
  fg.style.strokeDasharray = String(CIRC_LEN);
  fg.style.strokeDashoffset = String(CIRC_LEN * (1 - overall));
  if (CIRCLE.idx >= cat.items.length) CIRCLE.idx = cat.items.length - 1;
  const it = cat.items[CIRCLE.idx];
  const cs = counters();
  const c = Math.min(cs[`${cat.id}:${CIRCLE.idx}`] || 0, it.count);

  $('#circleTitle').textContent = `${cat.icon} ${cat.name} · الذكر ${toArabicDigits(CIRCLE.idx + 1)} من ${toArabicDigits(cat.items.length)}`;
  $('#circleDhikr').textContent = it.text;
  $('#circleN').textContent = toArabicDigits(c);
  $('#circleGoal').textContent = `/${toArabicDigits(it.count)}`;

  const allDone = total > 0 && done >= total;
  const secs = Math.round((Date.now() - CIRCLE.startedAt) / 1000);
  $('#circleSub').textContent = allDone
    ? `🎉 أتممت هذا الورد — ${toArabicDigits(done)} تكراراً خلال ${toArabicDigits(Math.floor(secs / 60))}:${pad(secs % 60)}`
    : `الإجمالي: ${toArabicDigits(done)} من ${toArabicDigits(total)} — اضغط الدائرة في كل تكرار`;
  $('#circleTap').classList.toggle('done', allDone);
}

function circleAdvance() {
  const cat = circleCat();
  if (CIRCLE.idx < cat.items.length - 1) {
    CIRCLE.idx++;
    renderCircle();
  } else {
    renderCircle();
    const { done, total } = circleTotals(cat);
    if (done >= total) toast('🎉 أتممت حلقة الذكر — تقبّل الله ✓');
    else toast('انتهت أذكار هذه الفئة');
  }
}

function circleTap() {
  const cat = circleCat();
  if (!cat) return;
  const it = cat.items[CIRCLE.idx];
  const cur = counters()[`${cat.id}:${CIRCLE.idx}`] || 0;
  if (cur >= it.count) { circleAdvance(); return; }
  bumpDhikr(CIRCLE.idx); // العدّ + الصوت + الحفظ (وتُحدَّث القائمة خلف الشاشة)
  try { navigator.vibrate && navigator.vibrate(18); } catch (e) {}
  renderCircle();
  if (cur + 1 >= it.count) setTimeout(circleAdvance, 550);
}

/* ------------------------- القرآن ------------------------- */
function renderReciterSelect() {
  const sel = $('#reciterSelect');
  sel.innerHTML = state.reciters.map((r, ri) =>
    r.moshaf.map((m, mi) =>
      `<option value="${ri}:${mi}" ${ri === state.reciterIdx && mi === state.moshafIdx ? 'selected' : ''}>${r.name} — ${m.name}</option>`
    ).join('')
  ).join('');
}

function renderSurahList(filter = '') {
  const f = filter.trim();
  const list = DATA.surahs.filter(s =>
    !f || s.name.includes(f) || s.nameSimple.toLowerCase().includes(f.toLowerCase()) || String(s.id) === f
  );
  $('#surahShown').textContent = list.length;
  $('#surahList').innerHTML = list.map(s => `
    <div class="surah ${state.surahId === s.id ? 'playing' : ''}" data-id="${s.id}">
      <div class="surah-num"><span>${s.id}</span></div>
      <div class="surah-meta">
        <div class="surah-name">سورة ${s.name}</div>
        <div class="surah-sub">${s.place} · ${s.ayahs} آية</div>
      </div>
      <div class="surah-dl ${isDownloaded(s.id) ? 'done' : ''}" data-dlid="${s.id}"
           title="${isDownloaded(s.id) ? 'محفوظة للاستماع بدون إنترنت' : 'تنزيل السورة'}">${isDownloaded(s.id) ? '✓' : '⬇'}</div>
      <div class="surah-arrow">◀</div>
    </div>`).join('');
}

/* ------------------------- تنزيل التلاوات (بدون إنترنت) ------------------------- */
const DL = { list: {}, queue: [], cur: null, active: false, cancel: false, failed: 0, done: 0, prog: null, summary: '', finishT: null, label: '' };

const serverSlug = s => String(s || '').replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+$/, '');

function isDownloaded(id) {
  const m = currentMoshaf();
  if (!m) return false;
  const map = DL.list[serverSlug(m.server)];
  return !!(map && map[String(id)]);
}

function dlUsedBytes() {
  let n = 0, files = 0;
  for (const slug of Object.keys(DL.list)) {
    for (const k of Object.keys(DL.list[slug])) { n += DL.list[slug][k] || 0; files++; }
  }
  return { n, files };
}

function fmtMB(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 ** 3)).toFixed(2) + ' ج.ب';
  return Math.max(1, Math.round(bytes / (1024 * 1024))) + ' م.ب';
}

async function refreshDlList() {
  if (!noor.dlList) return;
  try { DL.list = (await noor.dlList()) || {}; } catch (e) { DL.list = {}; }
  renderSurahList($('#surahSearch').value || '');
  updateDlMeta();
}

function updateDlMeta() {
  const el = $('#dlpMeta');
  if (!el) return;
  const { n, files } = dlUsedBytes();
  el.textContent = files
    ? `المساحة المستخدمة: ${fmtMB(n)} — ${toArabicDigits(files)} مقطع محفوظ ✓`
    : 'لم يتم تنزيل أي تلاوة بعد';
}

function updateDlRow(id) {
  const row = document.querySelector(`.surah-dl[data-dlid="${id}"]`);
  if (!row) return;
  const done = isDownloaded(id);
  row.classList.toggle('done', done);
  row.textContent = done ? '✓' : '⬇';
  row.title = done ? 'محفوظة للاستماع بدون إنترنت' : 'تنزيل السورة';
}

function renderDlStatus() {
  const el = $('#dlStatus');
  if (!el) return;
  clearTimeout(DL.finishT);
  if (DL.active) {
    const total = DL.done + DL.queue.length + 1;
    const name = DL.cur ? (DATA.surahs[DL.cur - 1] || {}).name : '';
    const pct = DL.prog && DL.prog.total ? Math.round((DL.prog.received / DL.prog.total) * 100) : 0;
    el.hidden = false;
    el.className = 'dl-status on';
    el.innerHTML = `<span class="dls-ic">⬇</span>
      <span class="dls-txt">جارٍ التنزيل${DL.label ? ' — ' + escHtml(DL.label) : ''}: سورة ${escHtml(name || '…')} (${toArabicDigits(DL.done + 1)}/${toArabicDigits(total)})${pct ? ` — ${toArabicDigits(pct)}%` : ''}</span>
      <div class="dls-bar"><div style="width:${pct}%"></div></div>
      <button class="dls-x" id="dlCancel">إلغاء</button>`;
    $('#dlCancel').onclick = () => { DL.cancel = true; DL.queue = []; };
  } else if (DL.summary) {
    el.hidden = false;
    el.className = 'dl-status ok';
    el.innerHTML = `<span class="dls-ic">✓</span><span class="dls-txt">${escHtml(DL.summary)}</span>`;
    DL.finishT = setTimeout(() => { el.hidden = true; DL.summary = ''; }, 5000);
  } else {
    el.hidden = true;
  }
}

async function runQueue() {
  DL.active = true;
  DL.done = 0;
  DL.failed = 0;
  const m = currentMoshaf();
  while (DL.queue.length && !DL.cancel) {
    const id = DL.queue.shift();
    DL.cur = id;
    DL.prog = null;
    renderDlStatus();
    const r = await noor.dlDownload(m.server, id);
    if (DL.cancel) break;
    if (r && r.ok) {
      DL.done++;
      const slug = serverSlug(m.server);
      DL.list[slug] = DL.list[slug] || {};
      DL.list[slug][String(id)] = r.size || 0;
      updateDlRow(id);
      updateDlMeta();
    } else if (r && r.error && !/cancel/i.test(r.error)) {
      DL.failed++;
    }
  }
  const wasCancel = DL.cancel;
  DL.active = false;
  DL.cur = null;
  DL.cancel = false;
  DL.prog = null;
  DL.summary = wasCancel
    ? 'أُلغي التنزيل'
    : `تم التنزيل ✓ — ${toArabicDigits(DL.done)} سورة${DL.failed ? ` · تعذّر ${toArabicDigits(DL.failed)}` : ''}`;
  renderDlStatus();
}

function enqueueDl(ids, label) {
  if (!noor.dlDownload) { toast('التنزيل غير متاح على هذا الجهاز'); return; }
  const todo = ids.filter(id => !isDownloaded(id));
  if (!todo.length) { toast('كل السور محفوظة بالفعل ✓'); return; }
  DL.label = label || '';
  DL.queue.push(...todo);
  if (!DL.active) runQueue();
}

function handleDlClick(id) {
  if (isDownloaded(id)) { toast('السورة محفوظة للاستماع بدون إنترنت ✓'); return; }
  enqueueDl([id], '');
}

function fillJuzSelect() {
  const sel = $('#dlpJuz');
  if (sel.options.length) return;
  const M = window.NOOR_META;
  sel.innerHTML = Array.from({ length: 30 }, (_, i) => {
    const k = i + 1;
    const r = M && M.juzSurahs && M.juzSurahs[k];
    const range = r ? `${DATA.surahs[r.from - 1].name}${r.to !== r.from ? ' – ' + DATA.surahs[r.to - 1].name : ''}` : '';
    return `<option value="${k}">الجزء ${toArabicDigits(k)}${range ? ` — ${range}` : ''}</option>`;
  }).join('');
}

function bindDl() {
  if (!noor.dlDownload) { $('#btnDlMenu').hidden = true; return; }
  if (noor.onDl) {
    noor.onDl(p => {
      if (!p) return;
      if (p.type === 'progress') { DL.prog = { received: p.received, total: p.total }; renderDlStatus(); }
    });
  }

  $('#btnDlMenu').onclick = e => {
    e.stopPropagation();
    const pop = $('#dlPop');
    pop.hidden = !pop.hidden;
    if (!pop.hidden) { fillJuzSelect(); updateDlMeta(); }
  };
  document.addEventListener('click', e => {
    if (!e.target.closest('.dl-wrap')) $('#dlPop').hidden = true;
  });

  $('#dlpSurah').onclick = () => {
    $('#dlPop').hidden = true;
    if (!state.surahId) { toast('شغّل سورة أولًا لتنزيلها'); return; }
    enqueueDl([state.surahId], `سورة ${(DATA.surahs[state.surahId - 1] || {}).name || ''}`);
  };

  $('#dlpJuzGo').onclick = () => {
    $('#dlPop').hidden = true;
    const k = Number($('#dlpJuz').value) || 1;
    const M = window.NOOR_META;
    const r = M && M.juzSurahs && M.juzSurahs[k];
    if (!r) { toast('بيانات الأجزاء غير جاهزة'); return; }
    const ids = [];
    for (let s = r.from; s <= r.to; s++) ids.push(s);
    enqueueDl(ids, `الجزء ${toArabicDigits(k)}`);
  };

  $('#dlpAll').onclick = () => {
    $('#dlPop').hidden = true;
    if (!confirm('تنزيل المصحف كاملًا (114 سورة)؟ قد يتجاوز حجمه 700 م.ب — يستغرق وقتًا حسب سرعة الشبكة.')) return;
    enqueueDl(Array.from({ length: 114 }, (_, i) => i + 1), 'المصحف كاملًا');
  };

  $('#dlpClear').onclick = async () => {
    $('#dlPop').hidden = true;
    if (!confirm('حذف كل التلاوات المُنزَّلة؟')) return;
    DL.queue = [];
    DL.list = await noor.dlDelete({});
    renderSurahList($('#surahSearch').value || '');
    updateDlMeta();
    toast('حُذفت كل التنزيلات');
  };
}


function currentMoshaf() {
  const r = state.reciters[state.reciterIdx];
  if (!r) return null;
  return r.moshaf[state.moshafIdx] || r.moshaf[0];
}

function surahUrl(id) {
  const m = currentMoshaf();
  if (!m) return null;
  return m.server + String(id).padStart(3, '0') + '.mp3';
}

function playSurah(id) {
  const m = currentMoshaf();
  if (!m) return;
  state.surahId = id;
  const audio = $('#audio');
  const s = DATA.surahs.find(x => x.id === id);
  const r = state.reciters[state.reciterIdx];
  $('#pSurah').textContent = `سورة ${s.name}`;
  $('#pReciter').textContent = `${r.name} — ${m.name}`;
  $$('.surah').forEach(el => el.classList.toggle('playing', Number(el.dataset.id) === id));

  // الملف المُنزَّل مقدمًا (استماع بدون إنترنت) ثم الشبكة
  const useLocal = isDownloaded(id) && typeof noor.dlUri === 'function';
  const finish = url => {
    if (!url || state.surahId !== id) return;
    audio.src = url;
    audio.play().catch(() => {});
  };
  if (useLocal) {
    noor.dlUri(m.server, id).then(u => finish(u || surahUrl(id))).catch(() => finish(surahUrl(id)));
  } else {
    finish(surahUrl(id));
  }
}

function togglePlay() {
  const audio = $('#audio');
  if (!state.surahId) { playSurah(1); return; }
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}

function stepSurah(delta) {
  if (!state.surahId) { playSurah(1); return; }
  const id = Math.min(114, Math.max(1, state.surahId + delta));
  playSurah(id);
}

function fmtDur(sec) {
  if (!isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${pad(s)}`;
}

/* ------------------------- التفسير (الميسّر · الجلالين) ------------------------- */
const TAFSIR = {
  ed: 'muyassar',     // التفسير المعروض حاليًا
  cur: null,          // الآية المعروضة {s, a}
  loadP: {},          // وعود تحميل كل تفسير
  opened: false,
};

function loadTafsirEdition(key) {
  if (window.NOOR_TAFSIR && window.NOOR_TAFSIR[key]) return Promise.resolve(true);
  if (TAFSIR.loadP[key]) return TAFSIR.loadP[key];
  TAFSIR.loadP[key] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = `data/tafsir-${key}.js`; // ملف مستقل لكل تفسير — يُحمَّل عند الطلب فقط
    s.onload = () => res(!!(window.NOOR_TAFSIR && window.NOOR_TAFSIR[key]));
    s.onerror = () => rej(new Error('tafsir load failed: ' + key));
    document.head.appendChild(s);
  });
  return TAFSIR.loadP[key];
}

function closeTafsir() {
  const sh = $('#tafsirSheet');
  if (!TAFSIR.opened) { sh.hidden = true; return; }
  TAFSIR.opened = false;
  sh.classList.remove('open');
  setTimeout(() => { sh.hidden = true; }, 180);
  $$('#readInner .ayah.sel').forEach(el => el.classList.remove('sel'));
}

function renderTafsirBody() {
  const body = $('#tsBody');
  const key = TAFSIR.ed;
  const draw = ok => {
    const T = window.NOOR_TAFSIR;
    const arr = ok && T && T[key] && T[key][TAFSIR.cur.s];
    const txt = arr && arr[TAFSIR.cur.a - 1];
    body.innerHTML = txt
      ? `<div class="ts-text">${escHtml(txt)}</div><div class="ts-src">${key === 'muyassar' ? 'تفسير الميسّر — مجمع الملك فهد' : 'تفسير الجلالين'}</div>`
      : '<div class="ts-loading">تعذّر تحميل التفسير — تحقق من الملفات</div>';
  };
  body.innerHTML = '<div class="ts-loading">جارٍ تحميل التفسير…</div>';
  loadTafsirEdition(key).then(draw).catch(() => draw(false));
}

function openTafsir(s, a) {
  TAFSIR.cur = { s, a };
  const meta = DATA.surahs[s - 1];
  $('#tsRef').textContent = `سورة ${meta.name} — آية ${toArabicDigits(a)}`;
  $('#tsAyah').textContent = (window.NOOR_QURAN[s] && window.NOOR_QURAN[s][a - 1]) || '';
  $$('#tsTabs .ts-tab').forEach(b => b.classList.toggle('active', b.dataset.t === TAFSIR.ed));
  renderTafsirBody();
  const sh = $('#tafsirSheet');
  sh.hidden = false;
  TAFSIR.opened = true;
  requestAnimationFrame(() => sh.classList.add('open'));
  $$('#readInner .ayah.sel').forEach(el => el.classList.remove('sel'));
  const el = document.querySelector(`#readInner .ayah[data-a="${a}"]`);
  if (el) el.classList.add('sel');
}

function ayahShareText() {
  const { s, a } = TAFSIR.cur;
  const meta = DATA.surahs[s - 1];
  const text = (window.NOOR_QURAN[s] && window.NOOR_QURAN[s][a - 1]) || '';
  return `${text}\n\n﴿ ${toArabicDigits(a)} ﴾ — سورة ${meta.name}`;
}

async function shareAyah() {
  const txt = ayahShareText();
  try {
    if (navigator.share) { await navigator.share({ text: txt }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(txt); toast('نُسخت الآية — الصقها للمشاركة ✓'); }
  catch { toast('تعذّرت المشاركة على هذا الجهاز'); }
}

async function copyAyah() {
  try { await navigator.clipboard.writeText(ayahShareText()); toast('نُسخت الآية ✓'); }
  catch { toast('تعذّر النسخ'); }
}

/* صورة الآية: بطاقة مزخرفة تُحفظ أو تُشارَك */
async function shareAyahImage() {
  if (!TAFSIR.cur) return;
  const { s, a } = TAFSIR.cur;
  const meta = DATA.surahs[s - 1];
  const text = (window.NOOR_QURAN[s] || [])[a - 1] || '';
  if (!text) return;

  // تأكد من تحميل الخط قبل الرسم
  try {
    if (document.fonts && document.fonts.load) {
      await Promise.race([
        document.fonts.load('400 46px AmiriQuran'),
        new Promise(r => setTimeout(r, 1500)),
      ]);
    }
  } catch (e) {}

  const W = 1080, PAD = 72, FS = 46, LH = Math.round(FS * 1.95);
  const cv = document.createElement('canvas');
  let ctx = cv.getContext('2d');
  cv.width = W;
  cv.height = 2400; // مساحة قياس كبيرة ثم نقصّها
  ctx.font = `400 ${FS}px AmiriQuran, Amiri, serif`;
  const maxW = W - PAD * 2;
  const lines = [];
  let cur = '';
  for (const w of text.split(/\s+/)) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; }
    else cur = t;
  }
  if (cur) lines.push(cur);

  const refY = PAD + lines.length * LH + 26;
  const H = refY + 130;
  cv.width = W; // تغيير الأبعاد يمسح السياق — يُعاد ضبط كل شيء بعده
  cv.height = H;
  ctx = cv.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0e1b17');
  g.addColorStop(1, '#16332b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(226,194,117,0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(28, 28, W - 56, H - 56, 38);
  else ctx.rect(28, 28, W - 56, H - 56);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.font = `400 ${FS}px AmiriQuran, Amiri, serif`;
  ctx.fillStyle = '#f4f7f5';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  let y = PAD;
  for (const ln of lines) { ctx.fillText(ln, W - PAD, y); y += LH; }
  ctx.shadowBlur = 0;

  ctx.font = '700 31px Tajawal, sans-serif';
  ctx.fillStyle = '#e2c275';
  ctx.fillText(`﴿ ${toArabicDigits(a)} ﴾ — سورة ${meta.name}`, W - PAD, refY);

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = '700 27px Tajawal, sans-serif';
  ctx.fillStyle = 'rgba(226,194,117,0.75)';
  ctx.fillText('نور 🌙', PAD - 24, H - 78);

  const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  if (!blob) { toast('تعذّر إنشاء الصورة'); return; }
  try {
    const file = new File([blob], `ayah-${s}-${a}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text: ayahShareText() });
      return;
    }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `آية-${meta.name}-${a}.png`.replace(/[\\/:*?"<>|]+/g, '');
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('صُنعت صورة الآية ✓ — جُمعت في مجلد التنزيلات');
}

function bindTafsir() {
  $('#readInner').addEventListener('click', e => {
    const ayah = e.target.closest('.ayah');
    if (!ayah) return;
    openTafsir(READ.surah, Number(ayah.dataset.a));
  });
  $('#tsClose').onclick = closeTafsir;
  $('#tsBackdrop').onclick = closeTafsir;
  $('#tsTabs').onclick = e => {
    const b = e.target.closest('.ts-tab');
    if (!b) return;
    TAFSIR.ed = b.dataset.t;
    $$('#tsTabs .ts-tab').forEach(x => x.classList.toggle('active', x === b));
    renderTafsirBody();
  };
  $('#tsShare').onclick = shareAyah;
  $('#tsCopy').onclick = copyAyah;
  $('#tsImage').onclick = shareAyahImage;
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('#circleOverlay').hidden) closeCircle();
    else closeTafsir();
  });
}

/* ------------------------- المصحف المقروء ------------------------- */
const READ = {
  entered: false,      // جرى تحميل النص ودخول وضع القراءة
  surah: 1,            // السورة المعروضة حاليًا
  saved: null,         // آخر موضع مقروء {s, a}
  fs: 21,              // حجم خط القراءة
  norm: null,          // نصوص مطبَّعة للبحث (يُبنى مرة واحدة)
  suppressUntil: 0,    // فترة تجاهل حفظ التمرير بعد القفز البرمجي
  saveT: null,
  searchT: null,
  loadP: null,
};

const escHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const toArabicDigits = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);

// تحميل نص القرآن عند أول دخول وضع القراءة (1.3 م.ب — لا يُحمَّل وقت الإقلاع)
function loadQuranText() {
  if (window.NOOR_QURAN) return Promise.resolve();
  if (READ.loadP) return READ.loadP;
  READ.loadP = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'data/quran-text.js';
    s.onload = () => (window.NOOR_QURAN ? res() : rej(new Error('quran-text missing')));
    s.onerror = () => rej(new Error('quran-text load failed'));
    document.head.appendChild(s);
  });
  return READ.loadP;
}

// تطبيع عربي: إزالة التشكيل والعلامات القرآنية وتوحيد الألف والياء والهاء…
function normChar(ch) {
  const c = ch.charCodeAt(0);
  if (c >= 0x064B && c <= 0x065F) return '';                 // تشكيل
  if (c === 0x0670) return '';                               // ألف خنجرية
  if (c >= 0x06D6 && c <= 0x06ED) return '';                 // علامات قرآنية صغيرة
  if (c >= 0x0610 && c <= 0x061A) return '';                 // شرفات
  if (c === 0x0640) return '';                               // تطويل
  if (c === 0x0622 || c === 0x0623 || c === 0x0625 || c === 0x0671) return 'ا';
  if (c === 0x0649) return 'ي';
  if (c === 0x0624) return 'و';
  if (c === 0x0626) return 'ي';
  if (c === 0x0629) return 'ه';
  if (c === 0x200B || c === 0x200C || c === 0x200D || c === 0x200E || c === 0x200F || c === 0xFEFF) return '';
  return ch;
}
function normAr(t) {
  let o = '';
  for (const ch of String(t)) {
    const n = normChar(ch);
    if (!n) continue;
    o += /\s/.test(n) ? ' ' : n;
  }
  return o.replace(/\s+/g, ' ').trim().toLowerCase();
}

function buildReadIndex() {
  if (READ.norm) return;
  const Q = window.NOOR_QURAN;
  READ.norm = [];
  for (let s = 1; s <= 114; s++) READ.norm[s] = Q[s].map(a => normAr(a));
}

// مقتطف حول أول مطابقة (مع خريطة مواقع للإرجاع إلى النص الأصلي)
function snippetAround(raw, word) {
  let norm = '';
  const idx = [];
  for (let i = 0; i < raw.length; i++) {
    const n = normChar(raw[i]);
    if (!n) continue;
    norm += /\s/.test(n) ? ' ' : n.toLowerCase();
    idx.push(i);
  }
  const pos = norm.indexOf(word);
  if (pos < 0) return raw.length > 110 ? raw.slice(0, 110) + '…' : raw;
  const s0 = idx[Math.max(0, pos - 25)] ?? 0;
  const e0 = idx[Math.min(idx.length - 1, pos + word.length + 60)] ?? raw.length - 1;
  const cut = raw.slice(s0, e0 + 1);
  return (s0 > 0 ? '…' : '') + cut + (e0 + 1 < raw.length ? '…' : '');
}

function runAyahSearch(q) {
  const words = normAr(q).split(' ').filter(Boolean);
  if (!words.length || !READ.norm) return [];
  const out = [];
  for (let s = 1; s <= 114 && out.length < 400; s++) {
    const arr = READ.norm[s];
    for (let a = 0; a < arr.length && out.length < 400; a++) {
      const t = arr[a];
      if (words.every(w => t.includes(w))) out.push({ s, a: a + 1 });
    }
  }
  return out;
}

function renderSearchPop(q) {
  const pop = $('#searchPop');
  const res = runAyahSearch(q);
  if (!res.length) {
    pop.innerHTML = '<div class="sp-empty">لا نتائج مطابقة — جرّب كلمة أقصر أو بلا تشكيل</div>';
    pop.hidden = false;
    return;
  }
  const word = normAr(q).split(' ')[0] || '';
  const rows = res.slice(0, 50).map(r => {
    const meta = DATA.surahs[r.s - 1];
    const raw = window.NOOR_QURAN[r.s][r.a - 1];
    return `<div class="sp-item" data-s="${r.s}" data-a="${r.a}">
      <span class="sp-ref">سورة ${escHtml(meta.name)} · آية ${toArabicDigits(r.a)}</span>
      <span class="sp-txt">${escHtml(snippetAround(raw, word))}</span>
    </div>`;
  }).join('');
  const more = res.length > 50 ? `<div class="sp-empty">و${toArabicDigits(res.length)} نتيجة — اكتب كلمة أدق</div>` : '';
  pop.innerHTML = rows + more;
  pop.hidden = false;
}

function updateResumeBtn() {
  const btn = $('#btnResume');
  const sv = READ.saved;
  const show = !!(sv && sv.s && sv.s !== READ.surah);
  btn.hidden = !show;
  if (show) {
    const meta = DATA.surahs[sv.s - 1];
    btn.textContent = `↩ العودة إلى سورة ${meta.name} — آية ${toArabicDigits(sv.a)}`;
  }
}

function jumpToAyah(a, flash = true) {
  const el = document.querySelector(`#readInner .ayah[data-a="${a}"]`);
  if (!el) return;
  READ.suppressUntil = Date.now() + 1400;
  clearTimeout(READ.saveT);
  // scrollIntoView يعمل على ويندوز (تمرير اللوحة) وعلى الهاتف (تمرير الصفحة)
  el.scrollIntoView({ block: 'center' });
  if (flash) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
}

function renderReadSurah(n, opts = {}) {
  const Q = window.NOOR_QURAN;
  n = Math.min(114, Math.max(1, n));
  READ.surah = n;
  READ.suppressUntil = Date.now() + 1500;
  clearTimeout(READ.saveT);
  const meta = DATA.surahs[n - 1];
  const sel = $('#readSurahSel');
  if (sel.value !== String(n)) sel.value = String(n);
  $('#readInner').style.fontSize = READ.fs + 'px';
  $('#readInner').innerHTML =
    `<div class="read-head">
       <div class="rh-name">سورة ${escHtml(meta.name)}</div>
       <div class="rh-sub">${escHtml(meta.place)} · ${toArabicDigits(meta.ayahs)} آية</div>
     </div>` +
    Q[n].map((t, i) =>
      `<span class="ayah" data-a="${i + 1}">${escHtml(t)}<span class="ayah-num">﴿${toArabicDigits(i + 1)}﴾</span></span>`
    ).join('');
  updateResumeBtn();
  $('#readScroll').scrollTop = 0;
  const cnt = $('.content');
  if (cnt) cnt.scrollTop = 0; // على الهاتف تمرر الصفحة نفسها
  if (opts.ayah && opts.ayah > 1) {
    const jump = () => jumpToAyah(opts.ayah, opts.flash !== false);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(jump, jump);
    else jump();
  }
}

function saveReadPos() {
  if (Date.now() < READ.suppressUntil) return;
  // إحداثيات الشاشة: تعمل مع تمرير اللوحة (ويندوز) وتمرير الصفحة (الهاتف)
  const line = 80;
  let topEl = null;
  for (const el of document.querySelectorAll('#readInner .ayah')) {
    if (el.getBoundingClientRect().bottom > line) { topEl = el; break; }
  }
  if (!topEl) return;
  const a = Number(topEl.dataset.a);
  if (READ.saved && READ.saved.s === READ.surah && READ.saved.a === a) return;
  READ.saved = { s: READ.surah, a };
  noor.setSettings({ mushaf: { s: READ.surah, a } });
  markRead(READ.surah, a);
  updateResumeBtn();
}

function onReadScroll() {
  if (Date.now() < READ.suppressUntil) return;
  clearTimeout(READ.saveT);
  READ.saveT = setTimeout(saveReadPos, 700);
}

function setReadFont(delta) {
  READ.fs = Math.min(34, Math.max(16, READ.fs + delta));
  $('#readInner').style.fontSize = READ.fs + 'px';
  READ.suppressUntil = Date.now() + 1000; // تغيير الخط يحرّك التخطيط
  clearTimeout(READ.saveT);
  noor.setSettings({ mushaf: { fs: READ.fs } });
}

function fillReadSurahSel() {
  const sel = $('#readSurahSel');
  if (sel.options.length) return;
  sel.innerHTML = DATA.surahs.map(s =>
    `<option value="${s.id}">${s.id} — ${escHtml(s.name)} (${s.ayahs})</option>`).join('');
}

function navigateRead(delta) {
  const n = Math.min(114, Math.max(1, READ.surah + delta));
  if (n === READ.surah) return;
  saveReadPos(); // حفظ الموضع الحالي قبل الانتقال
  renderReadSurah(n, { top: true });
}

function gotoAyah(s, a, updateSaved = true) {
  $('#searchPop').hidden = true;
  if (s !== READ.surah) renderReadSurah(s, { ayah: a });
  else jumpToAyah(a);
  if (updateSaved) {
    READ.saved = { s, a };
    noor.setSettings({ mushaf: { s, a } });
  }
  markRead(s, a);
  updateResumeBtn();
}

async function setQuranMode(mode, opts = {}) {
  const read = mode === 'read';
  if (!read) closeTafsir();
  state.quranMode = mode;
  $$('#quranMode .mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  $('#readPane').hidden = !read;
  $('#reciterBox').hidden = read;
  $('#quranSub').textContent = read
    ? 'اقرأ المصحف كاملاً — يُحفظ موضعك تلقائيًا ويعمل بدون إنترنت'
    : 'اختر القارئ والسورة واستمع — تلاوات كاملة للسور';
  $('.quran-toolbar').hidden = read;
  $('#surahList').hidden = read;
  // المشغل يبقى ظاهرًا: يمكن الاستماع أثناء القراءة

  if (read && !READ.entered) {
    try {
      await loadQuranText();
      buildReadIndex();
      fillReadSurahSel();
      READ.entered = true;
      const sv = READ.saved;
      renderReadSurah(sv && sv.s ? sv.s : 1, { ayah: sv && sv.a, flash: true });
      if (sv && sv.s) markRead(sv.s, sv.a || 1); // موضع الاستئناف يُحتسب ضمن ورد اليوم
    } catch (e) {
      console.error('mushaf load failed', e);
      $('#readInner').innerHTML = '<div class="sp-empty">تعذّر تحميل نص القرآن — أعد فتح الصفحة</div>';
      return;
    }
  }
  if (read && opts.query) {
    $('#ayahSearch').value = opts.query;
    renderSearchPop(opts.query);
  }
  if (!opts.silent) noor.setSettings({ quranMode: mode });
}

/* ------------------------- الحفظ والتسميع ------------------------- */
const HZ = {
  planId: null,
  session: null,      // { kind:'new'|'review', keys:[{s,a}], idx, label }
  revealAll: false,
  revealed: {},       // كلمات/آيات مُظهَرة مؤقتاً
  entered: false,
};

function hifzData() {
  const s = state.settings;
  s.hifz = s.hifz || {};
  s.hifz.plans = s.hifz.plans || [];
  s.hifz.prog = s.hifz.prog || {};
  return s.hifz;
}
const hzKey = (s, a) => s + ':' + a;
const hzIntervalDays = st => (st >= 6 ? 60 : ([0, 0, 1, 3, 7, 15][st] || 1));
const hzStageLabel = st => st === 0 ? 'جديد' : st >= 5 ? 'متين ✓' : st >= 4 ? 'متقنة ✓' : `المرحلة ${toArabicDigits(st)}`;

function currentPlan() {
  const plans = hifzData().plans;
  return plans.find(p => p.id === HZ.planId) || plans[0] || null;
}

function planRange(plan) {
  const out = [];
  for (let s = plan.from.s; s <= plan.to.s; s++) {
    const total = DATA.surahs[s - 1].ayahs;
    const a1 = s === plan.from.s ? plan.from.a : 1;
    const a2 = s === plan.to.s ? plan.to.a : total;
    for (let a = Math.max(1, a1); a <= Math.min(total, a2); a++) out.push({ s, a });
  }
  return out;
}

function hzProg(s, a) { return hifzData().prog[hzKey(s, a)] || { st: 0 }; }

function hzDueKeys() {
  const now = Date.now();
  return Object.entries(hifzData().prog)
    .filter(([, v]) => v && v.st > 0 && v.due && v.due <= now)
    .map(([k]) => { const i = k.indexOf(':'); return { s: +k.slice(0, i), a: +k.slice(i + 1) }; });
}

function hzStats(plan) {
  const range = planRange(plan);
  let mastered = 0, started = 0, next = null;
  for (const k of range) {
    const st = hzProg(k.s, k.a).st;
    if (st >= 4) mastered++;
    else { if (st > 0) started++; if (!next) next = k; }
  }
  return { total: range.length, mastered, started, next, due: hzDueKeys().length };
}

async function saveHifz() {
  state.settings = await noor.setSettings({ hifz: hifzData() });
}

function renderHifzChips() {
  const plans = hifzData().plans;
  $('#hifzChips').innerHTML = plans.length
    ? plans.map(p => `<button class="chip ${p.id === HZ.planId ? 'active' : ''}" data-plan="${p.id}">${escHtml(p.name)}</button>`).join('')
    : '<span class="hint">لا توجد خطط بعد — اضغط «＋ خطة جديدة» لبدء الحفظ</span>';
}

function updateHifzStats() {
  const plan = currentPlan();
  const box = $('#hzAyahBox');
  if (!plan) {
    $('#hzTotal').textContent = '0';
    $('#hzMastered').textContent = '0';
    $('#hzDue').textContent = toArabicDigits(hzDueKeys().length);
    $('#hzBar').style.width = '0%';
    $('#btnReview').hidden = hzDueKeys().length === 0;
    $('#hzNext').textContent = '—';
    if (!HZ.session && box) box.innerHTML = '<div class="hz-empty">اختر خطة وابدأ التسميع — أو أنشئ خطة جديدة</div>';
    return;
  }
  const st = hzStats(plan);
  $('#hzTotal').textContent = toArabicDigits(st.total);
  $('#hzMastered').textContent = toArabicDigits(st.mastered);
  $('#hzDue').textContent = toArabicDigits(st.due);
  $('#hzBar').style.width = (st.total ? ((st.mastered / st.total) * 100).toFixed(1) : '0') + '%';
  $('#btnReview').hidden = st.due === 0;
  $('#hzNext').textContent = st.next
    ? `المتبقي: سورة ${DATA.surahs[st.next.s - 1].name} — آية ${toArabicDigits(st.next.a)} · ${toArabicDigits(st.total - st.mastered)} آية لم تُتقَن بعد`
    : 'أتممت هذه الخطة ✓';
}

/* إخفاء الكلمات: اختيار ثابت لكل (آية، مرحلة) حتى لا تتغيّر الصفحة عند إعادة العرض */
function hzHash(n) {
  n = Math.imul(n ^ (n >>> 16), 2246822507);
  n = Math.imul(n ^ (n >>> 13), 3266489909);
  return (n ^ (n >>> 16)) >>> 0;
}
function hzPick(total, s, a, st, count) {
  const idx = new Set();
  let salt = 0;
  while (idx.size < Math.min(count, total) && salt < total * 6) {
    idx.add(hzHash(s * 73856093 ^ a * 19349663 ^ (st + 1) * 83492791 ^ salt * 2654435761) % total);
    salt++;
  }
  return idx;
}

function renderPractice() {
  const box = $('#hzAyahBox');
  const ctl = $('#hzControls');
  const ses = HZ.session;
  $('#hzSessionLabel').textContent = ses ? `· ${ses.label} (${toArabicDigits(ses.idx + 1)}/${toArabicDigits(ses.keys.length)})` : '';
  if (!ses || !ses.keys.length) {
    box.innerHTML = '<div class="hz-empty">اختر خطة وابدأ التسميع — أو أنشئ خطة جديدة</div>';
    ctl.hidden = true;
    updateHifzStats();
    return;
  }
  const { s, a } = ses.keys[ses.idx];
  const text = (window.NOOR_QURAN[s] || [])[a - 1];
  const plan = currentPlan();
  const st = hzProg(s, a).st;
  const mode = (plan && plan.mode) || 'words';
  const meta = DATA.surahs[s - 1];
  const ck = hzKey(s, a);

  let inner;
  if (HZ.revealAll || st === 0) {
    inner = escHtml(text);
  } else if (mode === 'ayahs' || st >= 4) {
    inner = HZ.revealed[ck]
      ? `<span class="hz-word shown">${escHtml(text)}</span>`
      : '<span class="hz-cover" data-cover="1">🔒 الآية مخفية — انقر لإظهارها</span>';
  } else {
    const words = String(text).split(/\s+/);
    const frac = st === 1 ? 0.25 : st === 2 ? 0.5 : 0.75;
    const hide = hzPick(words.length, s, a, st, Math.max(1, Math.round(words.length * frac)));
    inner = words.map((w, i) => {
      if (!hide.has(i)) return escHtml(w);
      return HZ.revealed[ck + ':' + i]
        ? `<span class="hz-word shown">${escHtml(w)}</span>`
        : `<span class="hz-word hid" data-w="${i}">•••</span>`;
    }).join(' ');
  }

  box.innerHTML = `
    <div class="hz-ref">سورة ${escHtml(meta.name)} — آية ${toArabicDigits(a)}<span class="hz-stage st${st}">${hzStageLabel(st)}</span></div>
    <div class="hz-text">${inner}</div>`;
  ctl.hidden = false;
  $('#hzReveal').textContent = HZ.revealAll ? '🙈 إخفاء' : '👁 إظهار الكل';
  updateHifzStats();
}

function hzStart(kind) {
  const plan = currentPlan();
  if (!plan) { toast('أنشئ خطة حفظ أولًا'); return; }
  if (!window.NOOR_QURAN) { toast('جارٍ تحميل نص القرآن…'); enterHifz(); return; }
  let keys;
  if (kind === 'review') {
    keys = hzDueKeys();
    if (!keys.length) { toast('لا توجد مراجعات مستحقة اليوم ✓'); return; }
  } else {
    keys = planRange(plan).filter(k => hzProg(k.s, k.a).st < 4);
    if (!keys.length) { toast('أتممت خطة الحفظ — أنشئ خطة جديدة ✓'); return; }
  }
  HZ.session = { kind, keys, idx: 0, label: kind === 'review' ? 'المراجعة اليومية' : 'متابعة الحفظ' };
  HZ.revealAll = false;
  HZ.revealed = {};
  renderPractice();
}

function hzRate(ok) {
  const ses = HZ.session;
  if (!ses) return;
  const { s, a } = ses.keys[ses.idx];
  const H = hifzData();
  const key = hzKey(s, a);
  const cur = Object.assign({ st: 0, pass: 0 }, H.prog[key]);
  if (ok) {
    cur.st = Math.min(6, cur.st + 1);
    cur.pass = (cur.pass || 0) + 1;
    cur.due = Date.now() + hzIntervalDays(cur.st) * 86400000;
    beep(1100, 0.12);
    setTimeout(() => beep(1400, 0.1), 120);
  } else {
    cur.st = Math.max(0, cur.st - 2);
    cur.due = Date.now() + 4 * 3600000; // يعود للمراجعة بعد 4 ساعات
    beep(520, 0.16);
  }
  cur.last = Date.now();
  H.prog[key] = cur;
  saveHifz();

  HZ.revealAll = false;
  HZ.revealed = {};
  if (ses.idx < ses.keys.length - 1) {
    ses.idx++;
    renderPractice();
  } else {
    const n = ses.keys.length;
    const wasReview = ses.kind === 'review';
    HZ.session = null;
    renderPractice();
    toast(wasReview ? `أتممت المراجعة اليومية — ${toArabicDigits(n)} آية ✓` : `انتهت الجولة — ${toArabicDigits(n)} آية — تابع الغد بإذن الله ✓`);
  }
}

function hzMove(delta) {
  const ses = HZ.session;
  if (!ses) return;
  ses.idx = Math.max(0, Math.min(ses.keys.length - 1, ses.idx + delta));
  HZ.revealAll = false;
  HZ.revealed = {};
  renderPractice();
}

async function enterHifz() {
  renderHifzChips();
  updateHifzStats();
  if (HZ.entered) return;
  try { await loadQuranText(); }
  catch (e) {
    $('#hzAyahBox').innerHTML = '<div class="hz-empty">تعذّر تحميل نص القرآن — أعد فتح الصفحة</div>';
    return;
  }
  HZ.entered = true;
  renderPractice();
}

function fillPlanSelects() {
  if ($('#pfFromS').options.length) return;
  const opts = DATA.surahs.map(s => `<option value="${s.id}">${s.id} — ${escHtml(s.name)} (${s.ayahs})</option>`).join('');
  $('#pfFromS').innerHTML = opts;
  $('#pfToS').innerHTML = opts;
}

function bindHifz() {
  fillPlanSelects();

  $('#btnNewPlan').onclick = () => {
    const f = $('#planForm');
    f.hidden = !f.hidden;
    if (!f.hidden) {
      fillPlanSelects();
      const sv = READ.saved;
      if (sv) { $('#pfFromS').value = String(sv.s); $('#pfFromA').value = String(sv.a); $('#pfToS').value = String(sv.s); $('#pfToA').value = String(sv.a); }
      $('#pfHint').textContent = '';
      $('#pfFromA').focus();
    }
  };
  $('#pfCancel').onclick = () => { $('#planForm').hidden = true; };

  $('#pfFromS').onchange = () => {
    const s = Number($('#pfFromS').value);
    $('#pfFromA').max = DATA.surahs[s - 1].ayahs;
    if (Number($('#pfFromA').value) > DATA.surahs[s - 1].ayahs) $('#pfFromA').value = DATA.surahs[s - 1].ayahs;
  };
  $('#pfToS').onchange = () => {
    const s = Number($('#pfToS').value);
    $('#pfToA').max = DATA.surahs[s - 1].ayahs;
    if (Number($('#pfToA').value) > DATA.surahs[s - 1].ayahs) $('#pfToA').value = DATA.surahs[s - 1].ayahs;
  };

  $('#pfSave').onclick = async () => {
    const from = { s: Number($('#pfFromS').value), a: Math.max(1, Number($('#pfFromA').value) || 1) };
    const to = { s: Number($('#pfToS').value), a: Math.max(1, Number($('#pfToA').value) || 1) };
    const cmp = from.s * 10000 + from.a, cmpTo = to.s * 10000 + to.a;
    if (cmp > cmpTo) { $('#pfHint').textContent = 'نطاق غير صحيح: «من» يجب أن يسبق «إلى»'; return; }
    const mode = $('#pfMode').value;
    const name = from.s === to.s
      ? `سورة ${DATA.surahs[from.s - 1].name} (${toArabicDigits(from.a)}–${toArabicDigits(to.a)})`
      : `${DATA.surahs[from.s - 1].name} – ${DATA.surahs[to.s - 1].name}`;
    const plan = { id: 'p' + Date.now(), name, from, to, mode, created: Date.now() };
    hifzData().plans.push(plan);
    HZ.planId = plan.id;
    HZ.session = null;
    await saveHifz();
    $('#planForm').hidden = true;
    renderHifzChips();
    renderPractice();
    updateHifzStats();
    toast('أُنشئت الخطة ✓ — ابدأ التسميع');
  };

  $('#hifzChips').onclick = e => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    HZ.planId = chip.dataset.plan;
    HZ.session = null;
    HZ.revealed = {};
    renderHifzChips();
    renderPractice();
    updateHifzStats();
  };

  $('#btnContinue').onclick = () => hzStart('new');
  $('#btnReview').onclick = () => hzStart('review');
  $('#hzCorrect').onclick = () => hzRate(true);
  $('#hzWrong').onclick = () => hzRate(false);
  $('#hzPrev').onclick = () => hzMove(-1);
  $('#hzNextA').onclick = () => hzMove(1);
  $('#hzReveal').onclick = () => { HZ.revealAll = !HZ.revealAll; renderPractice(); };

  $('#hzAyahBox').onclick = e => {
    const word = e.target.closest('.hz-word.hid');
    const cover = e.target.closest('.hz-cover');
    const ses = HZ.session;
    if (!ses) return;
    const { s, a } = ses.keys[ses.idx];
    const ck = hzKey(s, a);
    if (word) {
      HZ.revealed[ck + ':' + word.dataset.w] = 1;
      renderPractice();
    } else if (cover) {
      HZ.revealed[ck] = 1;
      renderPractice();
    }
  };
}

/* ------------------------- الورد اليومي ------------------------- */
function wirdData() {
  const s = state.settings;
  s.wird = s.wird || { enabled: true, type: 'pages', amount: 2 };
  if (!s.wird.type) s.wird.type = 'pages';
  if (!s.wird.amount) s.wird.amount = 2;
  return s.wird;
}

function dayKeyLocal(d = new Date()) {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function wirdState() {
  const s = state.settings;
  const today = dayKeyLocal();
  if (!s.wirdState || s.wirdState.day !== today) s.wirdState = { day: today, pages: [], ayahs: [] };
  return s.wirdState;
}

let wirdSaveT = null;
function saveWird() {
  clearTimeout(wirdSaveT);
  wirdSaveT = setTimeout(() => {
    noor.setSettings({ wirdState: state.settings.wirdState }).catch(() => {});
  }, 400);
}

// رقم الصفحة التي يقع فيها موضع (س، آية) — بحث ثنائي في حدود الصفحات الستمئة
function pageOf(s, a) {
  const M = window.NOOR_META;
  if (!M || !M.pages) return null;
  const key = s * 10000 + a;
  let lo = 1, hi = 604, res = 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = M.pages[mid];
    if (!p) { hi = mid - 1; continue; }
    if (p.s * 10000 + p.a <= key) { res = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return res;
}

function wirdCount(st, w) {
  return w.type === 'pages' ? st.pages.length : st.ayahs.length;
}

function wirdProgress() {
  const w = wirdData();
  const st = wirdState();
  const goal = Math.max(1, Number(w.amount) || 1);
  const done = wirdCount(st, w);
  return { done, goal, pct: Math.min(100, (done / goal) * 100) };
}

// تُستدعى عند كل موضع يمرّ به القارئ أثناء القراءة
function markRead(s, a) {
  const w = wirdData();
  if (!w.enabled) return;
  const st = wirdState();
  const before = wirdCount(st, w);
  let changed = false;
  if (w.type === 'pages') {
    const p = pageOf(s, a);
    if (p && !st.pages.includes(p)) { st.pages.push(p); changed = true; }
  } else {
    const k = s + ':' + a;
    if (!st.ayahs.includes(k)) { st.ayahs.push(k); changed = true; }
  }
  if (!changed) return;
  const goal = Math.max(1, Number(w.amount) || 1);
  const after = wirdCount(st, w);
  saveWird();
  updateWirdUI();
  if (before < goal && after >= goal) {
    toast('🎉 أتممت وردك اليوم — تقبّل الله منك ✓');
    beep(1000, 0.15);
    setTimeout(() => beep(1250, 0.15), 160);
    setTimeout(() => beep(1500, 0.22), 330);
  }
}

function updateWirdUI() {
  const card = $('#wirdCard');
  if (!card || !state.settings) return;
  const w = wirdData();
  const today = dayKeyLocal();
  if (!state.settings.wirdState || state.settings.wirdState.day !== today) {
    wirdState();
    saveWird();
  }
  const p = wirdProgress();
  const unit = w.type === 'pages' ? (p.goal > 2 ? 'صفحات' : 'صفحة') : (p.goal > 2 ? 'آيات' : 'آية');
  $('#wirdCount').textContent = toArabicDigits(p.done);
  $('#wirdGoal').textContent = `/ ${toArabicDigits(p.goal)} ${unit}`;
  $('#wirdBar').style.width = p.pct.toFixed(1) + '%';
  const doneAll = p.done >= p.goal;
  card.classList.toggle('done', doneAll);
  const sv = READ.saved;
  $('#wirdPos').textContent = sv
    ? `آخر موضع: سورة ${DATA.surahs[sv.s - 1].name} — آية ${toArabicDigits(sv.a)}`
    : 'ابدأ القراءة ليُحفظ موضعك تلقائيًا';
  const btn = $('#btnWirdResume');
  if (btn) btn.textContent = doneAll ? '✓ أتممت وردك اليوم — تابع للتجويد' : '↩ متابعة القراءة';
  const chip = $('#wirdChip');
  if (chip) {
    chip.hidden = !w.enabled;
    chip.classList.toggle('done', doneAll);
    $('#wirdChipN').textContent = `${toArabicDigits(p.done)}/${toArabicDigits(p.goal)}`;
  }
}

// فتح المصحف مباشرة من آخر موضع وقفت عنده (من بطاقة الورد في الرئيسية)
async function resumeReading() {
  setView('quran');
  try { await setQuranMode('read', { silent: true }); }
  catch (e) { toast('تعذّر تحميل المصحف — حاول مجدداً'); return; }
  const sv = READ.saved;
  if (sv) gotoAyah(sv.s, sv.a);
  else renderReadSurah(1);
}

/* ------------------------- الإعدادات ------------------------- */
function fillSettings() {
  const s = state.settings;
  const sel = $('#citySelect');
  const known = DATA.cities.some(c => c.name === s.location.city && c.country === s.location.country);
  sel.innerHTML = DATA.cities.map(c => `<option value="${c.name}|${c.country}">${c.name} — ${c.country}</option>`).join('');
  if (!known) {
    sel.insertAdjacentHTML('afterbegin', `<option value="${s.location.city}|${s.location.country}">${s.location.city} (موقعي الحالي)</option>`);
  }
  sel.value = `${s.location.city}|${s.location.country}`;
  $('#coords').textContent = `${s.location.lat.toFixed(4)}, ${s.location.lng.toFixed(4)}`;
  $('#locStatus').textContent = s.location.auto ? '📍 محدّد تلقائيًا' : '📍 محدّد يدويًا';

  $('#methodSelect').value = s.method;
  $('#madhabSelect').value = s.madhab;
  $('#hijriOffset').value = s.hijriOffset || 0;

  $('#notifyPrayer').checked = !!s.notify.prayer;
  $('#notifyAdhan').checked = s.notify.adhan !== false;
  $('#adhanMode').value = s.notify.adhanMode === 'takbir' ? 'takbir' : 'full';
  $('#minutesBefore').value = String(s.notify.minutesBefore || 0);

  $('#remMorning').checked = !!s.reminders.morning.enabled;
  $('#remMorningTime').value = s.reminders.morning.time;
  $('#remEvening').checked = !!s.reminders.evening.enabled;
  $('#remEveningTime').value = s.reminders.evening.time;
  $('#remSleep').checked = !!s.reminders.sleep.enabled;
  $('#remSleepTime').value = s.reminders.sleep.time;

  $('#remindEnabled').checked = !!(s.remind && s.remind.enabled);
  $('#remindInterval').value = String((s.remind && s.remind.interval) || 30);
  $('#remindKind').value = (s.remind && s.remind.kind) || 'mix';
  updateRemindStatus();

  const w = wirdData();
  $('#wirdEnabled').checked = w.enabled !== false;
  $('#wirdType').value = w.type;
  $('#wirdAmount').value = w.amount;

  const nf = s.nawafil || {};
  $('#remQiyam').checked = !!(nf.qiyam && nf.qiyam.enabled);
  $('#qiyamOffset').value = String((nf.qiyam && nf.qiyam.offset) || 0);
  $('#remDuha').checked = !!(nf.duha && nf.duha.enabled);
  $('#duhaOffset').value = String((nf.duha && nf.duha.offset) || 20);

  fillAutostart();
  fillUpdates();
}

/* بدء التشغيل مع ويندوز — غير متاح على أندرويد (تُخفى البطاقة) */
function fillAutostart() {
  const card = $('#autostartCard');
  const box = $('#autostart');
  if (!card || !box || typeof noor.getAutostart !== 'function') return;
  card.hidden = false;
  noor.getAutostart().then(on => { box.checked = !!on; }).catch(() => {});
}

/* التحديثات — ويندوز وأندرويد (نفس البطقة عبر العقد الموحّد) */
const UPDATE_TEXT = {
  dev: 'وضع التطوير — الفحص متاح بعد تثبيت التطبيق.',
  checking: '⏳ جارٍ الفحص عن تحديثات…',
  latest: '✅ أنت على أحدث نسخة.',
  available: v => `⬇️ يتوفر تحديث ${v} — جارٍ تنزيله في الخلفية…`,
  downloading: (v, p) => `⬇️ جارٍ تنزيل التحديث ${v}… ${p || 0}%`,
  downloaded: v => '✅ تم تنزيل التحديث — سيُثبَّت ويُعاد تشغيل نور خلال دقيقة.',
  ready: v => `✅ تم تنزيل التحديث ${v} — اضغط «تثبيت الآن» لإتمام التحديث.`,
  error: 'تعذّر الفحص — تحقق من اتصال الإنترنت وحاول مجددًا.',
  idle: 'الفحص التلقائي يعمل عند بدء التشغيل وكل يوم.',
};

let updReady = false; // على أندرويد: التنزيل جاهز بانتظار ضغطة «تثبيت»

function renderUpdateStatus(s) {
  const el = $('#updateStatus');
  if (!el || !s) return;
  const t = UPDATE_TEXT[s.status];
  el.textContent = typeof t === 'function' ? t(s.version, s.progress) : (t || UPDATE_TEXT.idle);
  const btn = $('#btnCheckUpdate');
  if (btn) {
    const ready = s.status === 'ready';
    if (ready !== updReady) {
      updReady = ready;
      btn.textContent = ready ? '📦 تثبيت الآن' : '🔄 فحص التحديثات الآن';
    }
  }
}

let updSubscribed = false;
function fillUpdates() {
  const card = $('#updateCard');
  if (!card || typeof noor.getVersion !== 'function') return;
  card.hidden = false;
  noor.getVersion().then(v => { $('#curVersion').textContent = `v${v}`; }).catch(() => {});
  if (!updSubscribed && typeof noor.onUpdateStatus === 'function') {
    updSubscribed = true;
    noor.onUpdateStatus(renderUpdateStatus);
  }
}

async function updateRemindStatus() {
  const el = $('#remindStatus');
  if (!el) return;
  try {
    const s = await noor.remindStatus();
    if (!s.enabled || !s.nextAt) { el.textContent = 'التذكير متوقف'; return; }
    const mins = Math.round((new Date(s.nextAt).getTime() - Date.now()) / 60000);
    el.textContent = mins <= 0 ? 'الإشعار القادم الآن…' : `التذكير القادم بعد ~ ${mins} دقيقة`;
  } catch {
    el.textContent = '—';
  }
}

async function applyPatch(patch) {
  state.settings = await noor.setSettings(patch);
  await refreshPrayer();
}

function bindSettings() {
  $('#citySelect').onchange = e => {
    const [city, country] = e.target.value.split('|');
    const c = DATA.cities.find(x => x.name === city && x.country === country);
    if (c) {
      applyPatch({ location: { lat: c.lat, lng: c.lng, city: c.name, country: c.country, tz: c.tz || '', auto: false } })
        .then(() => { fillSettings(); toast('تم تحديث الموقع'); });
    }
  };

  $('#btnDetect').onclick = async () => {
    $('#locStatus').textContent = '⏳ جارٍ تحديد الموقع…';
    const loc = await noor.detectLocation();
    if (loc.error) { $('#locStatus').textContent = loc.error; return; }
    await applyPatch({ location: { lat: loc.lat, lng: loc.lng, city: loc.city || 'موقعي', country: loc.country || '', tz: loc.tz || '', auto: true } });
    fillSettings();
    toast(`تم التحديد: ${loc.city}, ${loc.country}`);
  };

  $('#methodSelect').onchange = e => applyPatch({ method: e.target.value }).then(() => toast('تم حفظ طريقة الحساب'));
  $('#madhabSelect').onchange = e => applyPatch({ madhab: e.target.value });
  $('#hijriOffset').onchange = e => applyPatch({ hijriOffset: Number(e.target.value) || 0 }).then(renderDates);

  $('#notifyPrayer').onchange = e => applyPatch({ notify: { prayer: e.target.checked } });
  $('#notifyAdhan').onchange = e => applyPatch({ notify: { adhan: e.target.checked } });
  $('#adhanMode').onchange = e => applyPatch({ notify: { adhanMode: e.target.value } }).then(() =>
    toast(e.target.value === 'takbir' ? 'سيُنادى بالتكبيرتين فقط عند دخول الوقت' : 'سيُسمع الأذان كاملًا عند دخول الوقت'));
  $('#minutesBefore').onchange = e => applyPatch({ notify: { minutesBefore: Number(e.target.value) } });

  // بدء التشغيل مع ويندوز
  const autoBox = $('#autostart');
  if (autoBox && typeof noor.setAutostart === 'function') {
    autoBox.onchange = async e => {
      const want = e.target.checked;
      autoBox.disabled = true;
      try {
        const ok = await noor.setAutostart(want);
        autoBox.checked = !!ok;
        toast(ok
          ? 'سيبدأ نور تلقائيًا مع تشغيل الويندوز 🚀'
          : 'تعذّر تفعيل التشغيل التلقائي');
      } catch {
        autoBox.checked = false;
        toast('تعذّر تفعيل التشغيل التلقائي');
      } finally {
        autoBox.disabled = false;
      }
    };
  }

  // فحص التحديثات يدويًا (أو تثبيت التنزيل الجاهز على أندرويد)
  const btnUpd = $('#btnCheckUpdate');
  if (btnUpd && typeof noor.checkUpdate === 'function') {
    btnUpd.onclick = async () => {
      if (updReady && typeof noor.installUpdate === 'function') {
        try { await noor.installUpdate(); } catch (e) {}
        return;
      }
      btnUpd.disabled = true;
      renderUpdateStatus({ status: 'checking' });
      try {
        renderUpdateStatus(await noor.checkUpdate());
      } catch {
        renderUpdateStatus({ status: 'error' });
      } finally {
        btnUpd.disabled = false;
      }
    };
  }

  const rem = (box, time, key) => {
    $(box).onchange = e => applyPatch({ reminders: { [key]: { enabled: e.target.checked } } });
    $(time).onchange = e => applyPatch({ reminders: { [key]: { time: e.target.value } } });
  };
  rem('#remMorning', '#remMorningTime', 'morning');
  rem('#remEvening', '#remEveningTime', 'evening');
  rem('#remSleep', '#remSleepTime', 'sleep');

  $('#remindEnabled').onchange = e => {
    const on = e.target.checked;
    applyPatch({ remind: { enabled: on } }).then(() => {
      updateRemindStatus();
      toast(on ? 'تم تفعيل التذكير الدوري 🔔' : 'تم إيقاف التذكير الدوري');
    });
  };
  $('#remindInterval').onchange = e =>
    applyPatch({ remind: { interval: Number(e.target.value) } }).then(() => {
      updateRemindStatus();
      toast('تم تحديث مدة التذكير');
    });
  $('#remindKind').onchange = e =>
    applyPatch({ remind: { kind: e.target.value } }).then(() => toast('تم تحديث نوع المحتوى'));
  $('#btnRemindSample').onclick = async () => {
    await noor.sampleReminder();
    toast('أُرسل تذكير تجريبي ✓');
  };

  $('#btnTestNotify').onclick = () => noor.testNotification();

  // الورد اليومي
  $('#wirdEnabled').onchange = e => applyPatch({ wird: { enabled: e.target.checked } }).then(() => {
    updateWirdUI();
    toast(e.target.checked ? 'تم تفعيل الورد اليومي 📖' : 'تم إيقاف الورد اليومي');
  });
  $('#wirdType').onchange = e => applyPatch({ wird: { type: e.target.value } }).then(() => {
    updateWirdUI();
    toast('تم تحديث نوع الورد');
  });
  $('#wirdAmount').onchange = e => {
    const w = wirdData();
    const max = w.type === 'pages' ? 604 : 6236;
    const v = Math.max(1, Math.min(max, Number(e.target.value) || 1));
    applyPatch({ wird: { amount: v } }).then(() => { fillSettings(); updateWirdUI(); });
  };

  // نوافل: قيام الليل والضحى
  $('#remQiyam').onchange = e => applyPatch({ nawafil: { qiyam: { enabled: e.target.checked } } })
    .then(() => toast(e.target.checked ? 'سيصلك تنبيه قيام الليل 🌙' : 'أُوقف تذكير قيام الليل'));
  $('#qiyamOffset').onchange = e => applyPatch({ nawafil: { qiyam: { offset: Number(e.target.value) } } })
    .then(() => toast('تم تحديث وقت تنبيه قيام الليل'));
  $('#remDuha').onchange = e => applyPatch({ nawafil: { duha: { enabled: e.target.checked } } })
    .then(() => toast(e.target.checked ? 'سيصلك تنبيه صلاة الضحى ☀️' : 'أُوقف تذكير الضحى'));
  $('#duhaOffset').onchange = e => applyPatch({ nawafil: { duha: { offset: Number(e.target.value) } } })
    .then(() => toast('تم تحديث وقت الضحى'));

  $('#btnSave').onclick = () => { fillSettings(); toast('تم حفظ الإعدادات ✓'); };
}

/* ------------------------- الربط العام ------------------------- */
function bindGlobal() {
  $$('.nav-btn').forEach(b => b.onclick = () => setView(b.dataset.view));

  $('#adhkarChips').onclick = e => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    stopSpeakAll();
    state.cat = chip.dataset.cat;
    renderChips();
    renderAdhkar();
    if (!$('#circleOverlay').hidden) { $('#circleCat').value = state.cat; CIRCLE.idx = 0; renderCircle(); }
  };

  $('#adhkarList').onclick = e => {
    const speak = e.target.closest('.dhikr-speak');
    if (speak) { e.stopPropagation(); speakDhikr(Number(speak.dataset.i)); return; }
    const copy = e.target.closest('.dhikr-copy');
    if (copy) {
      e.stopPropagation();
      const cat = DATA.adhkar.categories.find(c => c.id === state.cat);
      const it = cat.items[Number(copy.dataset.i)];
      navigator.clipboard && navigator.clipboard.writeText(it.text)
        .then(() => toast('نُسخ الذكر ✓'))
        .catch(() => toast('تعذّر النسخ'));
      return;
    }
    const card = e.target.closest('.dhikr');
    if (card) bumpDhikr(Number(card.dataset.i));
  };

  /* الأذكار الصوتية وحلقات الذكر */
  $('#btnSpeakAll').onclick = toggleSpeakAll;
  $('#btnCircle').onclick = openCircle;
  $('#circleClose').onclick = closeCircle;
  $('#circleTap').onclick = circleTap;
  $('#circlePrev').onclick = () => { CIRCLE.idx = Math.max(0, CIRCLE.idx - 1); renderCircle(); };
  $('#circleNext').onclick = () => {
    const cat = circleCat();
    CIRCLE.idx = Math.min(cat.items.length - 1, CIRCLE.idx + 1);
    renderCircle();
  };
  $('#circleSpeak').onclick = () => {
    const cat = circleCat();
    speakText(cat.items[CIRCLE.idx].text) || toast('النطق الصوتي غير متاح');
  };
  $('#circleReset').onclick = () => {
    const cat = circleCat();
    const cs = counters();
    cat.items.forEach((_, i) => delete cs[`${cat.id}:${i}`]);
    saveCounters();
    renderAdhkar();
    renderCircle();
    toast('صُفِّر عدّاد هذه الفئة');
  };
  $('#circleCat').onchange = e => {
    stopSpeakAll();
    state.cat = e.target.value;
    CIRCLE.idx = 0;
    renderChips();
    renderAdhkar();
    renderCircle();
  };

  $('#resetCategory').onclick = () => {
    const cat = DATA.adhkar.categories.find(c => c.id === state.cat);
    const cs = counters();
    cat.items.forEach((_, i) => delete cs[`${cat.id}:${i}`]);
    renderAdhkar();
    saveCounters();
    toast('تم تصفير العدّاد');
  };

  /* القرآن */
  $('#reciterSelect').onchange = e => {
    const [ri, mi] = e.target.value.split(':').map(Number);
    state.reciterIdx = ri; state.moshafIdx = mi;
    noor.setSettings({ quran: { reciterId: state.reciters[ri].id, moshafIndex: mi } });
    $('#pReciter').textContent = `${state.reciters[ri].name} — ${state.reciters[ri].moshaf[mi].name}`;
    if (state.surahId) playSurah(state.surahId);
  };

  $('#surahSearch').oninput = e => renderSurahList(e.target.value);
  $('#surahList').onclick = e => {
    const dlBtn = e.target.closest('.surah-dl');
    if (dlBtn) { e.stopPropagation(); handleDlClick(Number(dlBtn.dataset.dlid)); return; }
    const row = e.target.closest('.surah');
    if (row) playSurah(Number(row.dataset.id));
  };

  $('#btnPlay').onclick = togglePlay;
  $('#btnPrev').onclick = () => stepSurah(-1);
  $('#btnNext').onclick = () => stepSurah(1);

  const audio = $('#audio');
  audio.onplay = () => { $('#iconPlay').style.display = 'none'; $('#iconPause').style.display = 'block'; };
  audio.onpause = () => { $('#iconPlay').style.display = 'block'; $('#iconPause').style.display = 'none'; };
  audio.ontimeupdate = () => {
    $('#pCur').textContent = fmtDur(audio.currentTime);
    if (audio.duration) {
      $('#pDur').textContent = fmtDur(audio.duration);
      $('#seek').value = (audio.currentTime / audio.duration) * 100;
    }
  };
  audio.onended = () => stepSurah(1);
  $('#seek').oninput = e => {
    if (audio.duration) audio.currentTime = (e.target.value / 100) * audio.duration;
  };
  $('#volume').oninput = e => { audio.volume = Number(e.target.value); };

  /* المصحف المقروء */
  $$('#quranMode .mode-btn').forEach(b => {
    b.onclick = () => setQuranMode(b.dataset.mode).catch(() => {});
  });
  $('#readSurahSel').onchange = e => {
    const n = Number(e.target.value);
    if (n && n !== READ.surah) { saveReadPos(); renderReadSurah(n, { top: true }); }
  };
  $('#btnReadPrev').onclick = () => navigateRead(-1);
  $('#btnReadNext').onclick = () => navigateRead(1);
  $('#btnFontDown').onclick = () => setReadFont(-2);
  $('#btnFontUp').onclick = () => setReadFont(2);
  $('#btnResume').onclick = () => {
    const sv = READ.saved;
    if (sv) gotoAyah(sv.s, sv.a, false);
  };

  $('#ayahSearch').oninput = e => {
    clearTimeout(READ.searchT);
    const q = e.target.value;
    READ.searchT = setTimeout(() => {
      if (normAr(q).length < 2) { $('#searchPop').hidden = true; return; }
      renderSearchPop(q);
    }, 250);
  };
  $('#ayahSearch').onkeydown = e => {
    if (e.key === 'Enter') {
      const first = $('#searchPop .sp-item');
      if (first) first.click();
    } else if (e.key === 'Escape') {
      $('#searchPop').hidden = true;
    }
  };
  $('#searchPop').onclick = e => {
    const item = e.target.closest('.sp-item');
    if (item) gotoAyah(Number(item.dataset.s), Number(item.dataset.a));
  };
  document.addEventListener('click', e => {
    if (!e.target.closest('.read-search')) $('#searchPop').hidden = true;
  });
  $('#readScroll').addEventListener('scroll', onReadScroll, { passive: true });
  // على الهاتف التمرير يمرّ عبر منطقة المحتوى وليس اللوحة
  const contentEl = document.querySelector('.content');
  if (contentEl) contentEl.addEventListener('scroll', onReadScroll, { passive: true });

  /* الورد اليومي */
  $('#btnWirdResume').onclick = resumeReading;
}

/* ------------------------- الإقلاع ------------------------- */
async function init() {
  state.settings = await noor.getSettings();

  // حالة المصحف المقروء (آخر موضع + حجم الخط + وضع العرض)
  const mk = state.settings.mushaf || {};
  READ.saved = mk.s ? { s: mk.s, a: mk.a || 1 } : null;
  READ.fs = mk.fs || 21;
  state.quranMode = state.settings.quranMode === 'read' ? 'read' : 'listen';

  state.reciters = await noor.getReciters();
  const saved = state.settings.quran || {};
  const ri = state.reciters.findIndex(r => r.id === saved.reciterId);
  state.reciterIdx = ri >= 0 ? ri : 0;
  state.moshafIdx = saved.moshafIndex || 0;

  renderReciterSelect();
  renderSurahList();
  renderChips();
  renderAdhkar();
  fillSettings();
  bindGlobal();
  bindSettings();
  bindTafsir();
  bindDl();
  bindHifz();
  refreshDlList();
  updateWirdUI();

  await refreshPrayer();
  renderDates();
  tickClock();
  setInterval(tickClock, 1000);
  setInterval(tickNext, 1000);
  setInterval(renderDates, 60000);

  noor.onTick(async () => {
    state.settings = await noor.getSettings(); // قد يتحدّث الموقع تلقائيًا في الخلفية
    await refreshPrayer();
    renderDates();
    if (state.view === 'settings') {
      updateRemindStatus();
      if (!['INPUT', 'SELECT'].includes(document.activeElement.tagName)) fillSettings();
    }
  });

  // تشغيل الأذان عند دخول وقت الصلاة (ويندوز — إشعار صامت + صوت من المشغّل)
  if (typeof noor.onAdhan === 'function') {
    noor.onAdhan(url => {
      try {
        if (state.adhanAudio) { state.adhanAudio.pause(); state.adhanAudio = null; }
        const a = new Audio(url);
        state.adhanAudio = a;
        state.adhanDiag = { url, events: [] };
        const note = ev => { if (state.adhanDiag && state.adhanDiag.events.length < 12) state.adhanDiag.events.push(ev + '@' + Math.round(performance.now())); };
        a.addEventListener('loadstart', () => note('loadstart'));
        a.addEventListener('loadedmetadata', () => note('meta'));
        a.addEventListener('canplay', () => note('canplay'));
        a.addEventListener('playing', () => note('playing'));
        a.addEventListener('error', () => note('error' + (a.error ? ':' + a.error.code : '')));
        a.addEventListener('stalled', () => note('stalled'));
        a.onended = () => { if (state.adhanAudio === a) state.adhanAudio = null; };
        a.play().then(() => note('play-ok')).catch(e => note('play-rej:' + e));
      } catch (e) { state.adhanDiag = { err: String(e) }; }
    });
  }

  route();
}

init().catch(e => { window.__initErr = String(e && e.stack || e); console.error('init failed', e); });
