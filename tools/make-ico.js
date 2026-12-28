// يحوّل assets/icon.png إلى assets/icon.ico (صورة PNG داخلية 256×256)
const { nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const SRC = path.join(__dirname, '..', 'assets', 'icon.png');
const OUT = path.join(__dirname, '..', 'assets', 'icon.ico');

const img = nativeImage.createFromPath(SRC);
if (img.isEmpty()) {
  console.error('ICON_READ_FAILED:' + SRC);
  process.exit(1);
}
const png = img.resize({ width: 256, height: 256 }).toPNG();

// بناء ملف ICO يحتوي صورة PNG واحدة 256×256
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);   // reserved
header.writeUInt16LE(1, 2);   // type: icon
header.writeUInt16LE(1, 4);   // count

const entry = Buffer.alloc(16);
entry.writeUInt8(0, 0);       // width (0 = 256)
entry.writeUInt8(0, 1);       // height (0 = 256)
entry.writeUInt8(0, 2);       // color count
entry.writeUInt8(0, 3);       // reserved
entry.writeUInt16LE(1, 4);    // planes
entry.writeUInt16LE(32, 6);   // bit count
entry.writeUInt32LE(png.length, 8);
entry.writeUInt32LE(22, 12);  // offset (6 + 16)

fs.writeFileSync(OUT, Buffer.concat([header, entry, png]));
console.log('ICO_SAVED:' + OUT + ' (' + png.length + ' png bytes)');
process.exit(0);
