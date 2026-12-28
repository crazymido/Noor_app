// يحوّل نص القرآن (alquran.cloud — Uthmani) إلى src/data/quran-text.js
// الاستخدام: node tools/build-quran-text.js [مسار-json]
const fs = require('fs');
const path = require('path');

const src = process.argv[2] || path.join(require('os').tmpdir(), 'quran-uthmani.json');
const out = path.join(__dirname, '..', 'src', 'data', 'quran-text.js');

const j = JSON.parse(fs.readFileSync(src, 'utf8'));
const surahs = (j.data && j.data.surahs) || [];
if (surahs.length !== 114) { console.error('QTEXT_ERR: surahs=' + surahs.length); process.exit(1); }

const rows = [null]; // الفهرس = رقم السورة
let total = 0;
for (let n = 1; n <= 114; n++) {
  const s = surahs[n - 1];
  if (!s || s.number !== n) { console.error('QTEXT_ERR: surah order ' + n); process.exit(1); }
  const ayahs = (s.ayahs || []).map((a, i) => {
    if (a.numberInSurah !== i + 1) { console.error(`QTEXT_ERR: ayah order s${n} a${i + 1}`); process.exit(1); }
    const t = String(a.text || '').replace(/^﻿/, '').replace(/[​-‏‪-‮]/g, '').trim();
    if (!t) { console.error(`QTEXT_ERR: empty s${n} a${i + 1}`); process.exit(1); }
    return t;
  });
  total += ayahs.length;
  rows.push(ayahs);
}
if (total !== 6236) { console.error('QTEXT_ERR: total=' + total); process.exit(1); }

const banner =
  '// نص القرآن الكريم — الخط العثماني\n' +
  '// المصدر: Tanzil.net عبر api.alquran.cloud (quran-uthmani) — يُنسب إلى تِنزيل مع الالتزام بنصه\n' +
  '// يُولَّد عبر: node tools/build-quran-text.js — لا يُعدَّل يدويًا\n';

fs.writeFileSync(out, banner + 'window.NOOR_QURAN = ' + JSON.stringify(rows) + ';\n', 'utf8');
const kb = Math.round(fs.statSync(out).size / 1024);
console.log(`QTEXT_OK: ${out}`);
console.log(`  surahs=114 ayahs=${total} size=${kb} KB`);
console.log(`  s1a1=${rows[1][0].slice(0, 40)}`);
console.log(`  s2a1=${rows[2][0].slice(0, 40)}`);
console.log(`  s114a6=${rows[114][5].slice(0, 40)}`);
