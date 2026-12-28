// بناء بيانات القرآن المساعدة: حدود الأجزاء الثلاثين + الصفحات الستمئة (+ نطاقات السور لكل جزء)
// المصدر: api.alquran.cloud (quran-uthmani — لكل آية رقم الصفحة والجزء)
// الاستخدام: node tools/build-quran-meta.js
// المخرجات: src/data/meta.js — window.NOOR_META = { pages, juz, juzSurahs }
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'src', 'data', 'meta.js');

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
  console.log(' fetching quran-uthmani …');
  const j = await fetchJSON('https://api.alquran.cloud/v1/quran/quran-uthmani');
  const surahs = (j.data && j.data.surahs) || [];
  if (surahs.length !== 114) throw new Error('surahs=' + surahs.length);

  const pages = [];      // [0]=null ثم {s,a} لبداية كل صفحة (1..604)
  const juzStarts = [];  // [0]=null ثم {s,a} لبداية كل جزء (1..30)
  let lastPage = 0, lastJuz = 0;
  let total = 0;

  for (let n = 1; n <= 114; n++) {
    const s = surahs[n - 1];
    if (!s || s.number !== n) throw new Error('order ' + n);
    for (const a of s.ayahs) {
      total++;
      if (a.page !== lastPage) {
        if (a.page !== lastPage + 1) throw new Error(`page jump ${lastPage}->${a.page} at ${n}:${a.numberInSurah}`);
        pages[a.page] = { s: n, a: a.numberInSurah };
        lastPage = a.page;
      }
      if (a.juz !== lastJuz) {
        if (a.juz !== lastJuz + 1) throw new Error(`juz jump ${lastJuz}->${a.juz} at ${n}:${a.numberInSurah}`);
        juzStarts[a.juz] = { s: n, a: a.numberInSurah };
        lastJuz = a.juz;
      }
    }
  }
  if (total !== 6236) throw new Error('total=' + total);
  if (pages.length !== 605) throw new Error('pages=' + (pages.length - 1)); // 0 + 604
  if (juzStarts.length !== 31) throw new Error('juz=' + (juzStarts.length - 1)); // 0 + 30

  // نطاق السور لكل جزء: من سورة بداية الجزء إلى آخر سورة يقع فيها شيء من الجزء
  // (إذا بدا الجزء التالي عند آية 1 من سورة فإن تلك السورة لا تخص الجزء الحالي)
  const juzSurahs = [];
  for (let k = 1; k <= 30; k++) {
    const from = juzStarts[k].s;
    const nxt = k < 30 ? juzStarts[k + 1] : null;
    const to = !nxt ? 114 : (nxt.a === 1 ? nxt.s - 1 : nxt.s);
    juzSurahs[k] = { from, to: Math.max(from, to) };
  }

  const banner =
    '// بيانات القرآن المساعدة (حدود الأجزاء + الصفحات) — تُبنى بواسطة tools/build-quran-meta.js\n' +
    '// window.NOOR_META.pages[page] = {s,a} بداية الصفحة (1..604)\n' +
    '// window.NOOR_META.juz[juz] = {s,a} بداية الجزء (1..30)\n' +
    '// window.NOOR_META.juzSurahs[juz] = {from,to} نطاق السور المشمولة بالتنزيل\n';
  fs.writeFileSync(OUT, banner + 'window.NOOR_META = ' + JSON.stringify({ pages, juz: juzStarts, juzSurahs }) + ';\n', 'utf8');
  const kb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(`META_OK: ${OUT} (${kb} KB) pages=${pages.length - 1} juz=${juzStarts.length - 1}`);
  console.log('  juz1=', JSON.stringify(juzStarts[1]), ' juz30=', JSON.stringify(juzStarts[30]));
  console.log('  page604=', JSON.stringify(pages[604]));
}

main().catch(e => { console.error('META_ERR:', e.message || e); process.exit(1); });
