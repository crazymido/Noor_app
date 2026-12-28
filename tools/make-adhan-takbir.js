// إنتاج «أذان تكبيرتين» بقصّ الثواني الأولى من ملف الأذان الحالي
// يحلّل إطارات MP3 ويكسر عند حدود إطار (بدون فك ترميز) — يعمل مع CBR وVBR
// الاستخدام: node tools/make-adhan-takbir.js [--sec=9]
// المخرجات: assets/adhan_takbir.mp3 + android/app/src/main/res/raw/adhan_takbir.mp3
const fs = require('fs');
const path = require('path');

const arg = process.argv.find(a => a.startsWith('--sec='));
const SEC = arg ? parseFloat(arg.split('=')[1]) : 9.0;
if (!(SEC > 0 && SEC < 60)) { console.error('SEC_BAD'); process.exit(1); }

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'assets', 'adhan.mp3');
const OUTS = [
  path.join(ROOT, 'assets', 'adhan_takbir.mp3'),
  path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'raw', 'adhan_takbir.mp3'),
];

// جداول معدلات البت (kbps) حسب الإصدار والطبقة
const BR = {
  // MPEG1
  3: {
    3: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0], // Layer I
    2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0],     // Layer II
    1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],      // Layer III
  },
  // MPEG2 / MPEG2.5
  2: {
    3: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, 0],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
    1: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
  },
};
BR[0] = BR[2]; // MPEG2.5

function findCut(buf, sec) {
  let off = 0;
  // تجاوز وسوم ID3v2
  if (buf.length > 10 && buf.toString('latin1', 0, 3) === 'ID3') {
    const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    off = 10 + size + (buf[5] & 0x10 ? 10 : 0);
  }
  let t = 0, frames = 0;
  while (off + 4 <= buf.length) {
    if (buf[off] !== 0xff || (buf[off + 1] & 0xe0) !== 0xe0) { off++; continue; }
    const ver = (buf[off + 1] >> 3) & 3;   // 3=MPEG1 · 2=MPEG2 · 0=MPEG2.5 · 1=محجوز
    const layer = (buf[off + 1] >> 1) & 3; // 3=I · 2=II · 1=III · 0=محجوز
    const brIdx = (buf[off + 2] >> 4) & 0xf;
    const srIdx = (buf[off + 2] >> 2) & 3;
    const pad = (buf[off + 2] >> 1) & 1;
    if (ver === 1 || layer === 0 || brIdx === 0 || brIdx === 15 || srIdx === 3) { off++; continue; }

    const srBase = [44100, 48000, 32000][srIdx];
    const sr = ver === 3 ? srBase : ver === 2 ? srBase / 2 : srBase / 4;
    const kbps = (BR[ver] || BR[2])[layer][brIdx];
    if (!kbps) { off++; continue; }

    const samples = layer === 3 ? 384 : layer === 2 ? 1152 : (ver === 3 ? 1152 : 576);
    let frameLen;
    if (layer === 3) frameLen = Math.floor((12 * kbps * 1000) / sr + pad) * 4;
    else if (layer === 2) frameLen = Math.floor((144 * kbps * 1000) / sr) + pad;
    else frameLen = Math.floor(((ver === 3 ? 144 : 72) * kbps * 1000) / sr) + pad;
    if (frameLen < 4 || off + frameLen > buf.length) { off++; continue; }

    t += samples / sr;
    frames++;
    if (t >= sec) return { cut: off + frameLen, t, frames };
    off += frameLen;
  }
  return null;
}

function main() {
  const buf = fs.readFileSync(SRC);
  const r = findCut(buf, SEC);
  if (!r) { console.error('CUT_ERR: تعذّر تحليل الملف'); process.exit(1); }
  const out = buf.slice(0, r.cut);
  for (const p of OUTS) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, out);
    console.log(`OK: ${path.relative(ROOT, p)} (${Math.round(out.length / 1024)} KB)`);
  }
  console.log(`TAKBIR_OK: قُصّت ${r.t.toFixed(2)}s من ${r.frames} إطاراً — المدة الهدف ${SEC}s`);
  console.log('  إذا انتهت التكبيرتان قبل هذا الوقت عدّل: node tools/make-adhan-takbir.js --sec=…');
}

main();
