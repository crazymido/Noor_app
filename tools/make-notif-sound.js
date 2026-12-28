// يولّد صوت إشعار لطيفًا (نغمة جرسية ثلاثية) لملف res/raw/noor_notify.wav
const fs = require('fs');
const path = require('path');

const SR = 44100;
const DUR = 1.15;
const N = Math.round(SR * DUR);

// نوتات: صول5 → سي5 → ري6 مع تلاشٍ تدريجي (أجواء إشعار لطيفة)
const notes = [
  { f: 783.99, start: 0.0, amp: 0.42, decay: 4.5 },
  { f: 987.77, start: 0.13, amp: 0.36, decay: 4.2 },
  { f: 1174.66, start: 0.26, amp: 0.34, decay: 3.8 },
  { f: 1567.98, start: 0.45, amp: 0.20, decay: 4.5 },
];

const data = Buffer.alloc(N * 2);
for (let i = 0; i < N; i++) {
  const t = i / SR;
  let v = 0;
  for (const n of notes) {
    if (t < n.start) continue;
    const dt = t - n.start;
    const env = Math.exp(-n.decay * dt) * (1 - Math.exp(-60 * dt)); // تلاشٍ + بداية ناعمة
    v += n.amp * env * Math.sin(2 * Math.PI * n.f * dt);
    v += n.amp * 0.25 * env * Math.sin(2 * Math.PI * n.f * 2 * dt); // توافقية
  }
  v = Math.max(-1, Math.min(1, v * 0.85));
  data.writeInt16LE(Math.round(v * 32767), i * 2);
}

// رأس WAV (RIFF/PCM16/mono)
const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + data.length, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);   // PCM
header.writeUInt16LE(1, 22);   // mono
header.writeUInt32LE(SR, 24);
header.writeUInt32LE(SR * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(data.length, 40);

const out = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res', 'raw', 'noor_notify.wav');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([header, data]));
console.log('SOUND_SAVED:' + out + ' (' + ((44 + data.length) / 1024).toFixed(0) + ' KB)');
