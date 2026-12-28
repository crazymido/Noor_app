// بناء بيانات التفسير Offline (تفسير الميسّر + تفسير الجلالين) من api.alquran.cloud
// الاستخدام: node tools/build-tafsir.js
// المخرجات: src/data/tafsir.js — window.NOOR_TAFSIR = { muyassar: [...], jalalayn: [...] }
const fs = require('fs');
const path = require('path');

const OUT_DIR = path.join(__dirname, '..', 'src', 'data');
const EDITIONS = [
  { key: 'muyassar', id: 'ar.muyassar', name: 'تفسير الميسّر', file: 'tafsir-muyassar.js' },
  { key: 'jalalayn', id: 'ar.jalalayn', name: 'تفسير الجلالين', file: 'tafsir-jalalayn.js' },
];

async function fetchJSON(url, tries = 4) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 30000);
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'NoorApp-build/1.0' } });
      clearTimeout(t);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      lastErr = e;
      await new Promise(r => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw lastErr;
}

async function main() {
  // تسلسل السور المتوقعة من ملف السور المحلي (للتحقق من الترتيب وعدد الآيات)
  const surahs = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'surahs.json'), 'utf8'));
  if (surahs.length !== 114) throw new Error('surahs.json != 114');
  const expectedTotal = surahs.reduce((a, s) => a + s.ayahs, 0); // 6236

  for (const ed of EDITIONS) {
    console.log(` fetching ${ed.id} …`);
    const j = await fetchJSON(`https://api.alquran.cloud/v1/quran/${ed.id}`);
    const list = (j.data && j.data.surahs) || [];
    if (list.length !== 114) throw new Error(`${ed.id}: surahs=${list.length}`);
    const rows = [null];
    let total = 0;
    for (let n = 1; n <= 114; n++) {
      const s = list[n - 1];
      if (!s || s.number !== n) throw new Error(`${ed.id}: bad order at ${n}`);
      const ayahs = (s.ayahs || []).map((a, i) => {
        if (a.numberInSurah !== i + 1) throw new Error(`${ed.id}: ayah order s${n} a${i + 1}`);
        const t = String(a.text || '').trim();
        if (!t) throw new Error(`${ed.id}: empty s${n} a${i + 1}`);
        return t;
      });
      if (ayahs.length !== surahs[n - 1].ayahs) {
        throw new Error(`${ed.id}: count s${n} got=${ayahs.length} want=${surahs[n - 1].ayahs}`);
      }
      total += ayahs.length;
      rows.push(ayahs);
    }
    if (total !== expectedTotal) throw new Error(`${ed.id}: total=${total}`);
    console.log(`  OK ${ed.id}: ${total} ayahs`);

    // ملف مستقل لكل تفسير — يُحمَّل عند الطلب فقط (تقليل وقت الإقلاع)
    const out = path.join(OUT_DIR, ed.file);
    const banner =
      `// بيانات ${ed.name} — تُبنى بواسطة tools/build-tafsir.js\n` +
      `// المصدر: api.alquran.cloud (${ed.id})\n` +
      `// window.NOOR_TAFSIR['${ed.key}'][s][a-1] — الفهرس 0 = null (لا سورة صفر)\n`;
    fs.writeFileSync(out, banner + `(window.NOOR_TAFSIR=window.NOOR_TAFSIR||{})['${ed.key}']=` + JSON.stringify(rows) + ';\n', 'utf8');
    const kb = Math.round(fs.statSync(out).size / 1024);
    console.log(`  -> ${ed.file} (${kb} KB)`);
  }
  console.log('TAFSIR_OK');
}

main().catch(e => { console.error('TAFSIR_ERR:', e.message || e); process.exit(1); });
