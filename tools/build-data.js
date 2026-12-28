// Builds src/data/*.json from downloaded API responses (surahs + reciters)
const fs = require('fs');
const path = require('path');
const os = require('os');

const tmp = os.tmpdir();

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

// الفصول من واجهة quran API (أو من النسخة المحفوظة سابقًا)
const chaptersFile = path.join(tmp, 'chapters.json');
const recitersFile = path.join(tmp, 'reciters.json');
const outDir = path.join(__dirname, '..', 'src', 'data');

let chapters = null;
try { chapters = JSON.parse(fs.readFileSync(chaptersFile, 'utf8')); } catch {}
const recitersApi = readJson(recitersFile, null);

if (!chapters) {
  const saved = readJson(path.join(outDir, 'surahs.json'), null);
  if (!saved) { console.error('chapters.json and saved surahs.json both missing'); process.exit(1); }
  chapters = { chapters: saved.map(s => ({
    id: s.id, name_arabic: s.name, name_simple: s.nameSimple,
    revelation_place: s.place === 'مكية' ? 'makkah' : 'madinah', verses_count: s.ayahs,
  })) };
}

const surahs = chapters.chapters.map(c => ({
  id: c.id,
  name: c.name_arabic,
  nameSimple: c.name_simple,
  ayahs: c.verses_count,
  place: c.revelation_place === 'makkah' ? 'مكية' : 'مدنية',
}));

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'surahs.json'), JSON.stringify(surahs, null, 2), 'utf8');

// Curated popular reciters (matched against API names)
const wanted = [
  /عبدالباسط/,
  /العفاسي/,
  /الحصري/,
  /سعد الغامدي/,
  /السديس/,
  /المعيقلي/,
  /القطامي/,
  /الحذيفي/,
  /الشريم$/,
  /ياسر الدوسري/,
  /المنشاوي/,
  /الحميدي/,
  /الدوسري/,
];

function pickMoshaf(r) {
  const all = (r.moshaf || []).filter(m => m.server && m.surah_total);
  if (!all.length) return [];
  const full = all.filter(m => m.surah_total >= 114);
  const pool = full.length ? full : [all.reduce((a, b) => (b.surah_total > a.surah_total ? b : a))];
  return pool.map(m => ({ name: m.name, server: m.server, ayahs: m.surah_total }));
}

const reciterList = recitersApi ? recitersApi.reciters : readJson(path.join(outDir, 'reciters.json'), []);

const picked = [];
for (const pat of wanted) {
  const r = reciterList.find(x => pat.test(x.name || '') && !picked.some(p => p.id === x.id));
  if (!r) continue;
  const moshaf = pickMoshaf(r);
  if (moshaf.length) picked.push({ id: r.id, name: r.name.trim(), moshaf });
}

// Fill any missing with reciters by list order
if (picked.length < 8) {
  for (const r of reciterList) {
    if (picked.some(p => p.id === r.id)) continue;
    const moshaf = pickMoshaf(r);
    if (moshaf.length) picked.push({ id: r.id, name: r.name.trim(), moshaf });
    if (picked.length >= 12) break;
  }
}

fs.writeFileSync(path.join(outDir, 'reciters.json'), JSON.stringify(picked, null, 2), 'utf8');

// Bundle everything the renderer needs into one local script (avoids file:// fetch)
const bundle = {
  surahs,
  reciters: picked,
  cities: JSON.parse(fs.readFileSync(path.join(outDir, 'cities.json'), 'utf8')),
  adhkar: JSON.parse(fs.readFileSync(path.join(outDir, 'adhkar.json'), 'utf8')),
  defaults: readJson(path.join(outDir, 'defaults.json'), null),
  reminders: readJson(path.join(outDir, 'reminders.json'), null),
};
fs.writeFileSync(path.join(outDir, 'data.js'), 'window.NOOR = ' + JSON.stringify(bundle) + ';', 'utf8');

console.log('surahs:', surahs.length, 'reciters:', picked.length);
console.log(picked.map(p => p.name).join(' | '));
