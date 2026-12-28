// يزيد رقم الإصدار تلقائيًا في كل تحديث للتطبيق:
//   - package.json  (يُستخدم باسم مثبّت ويندوز + السجل)
//   - android/app/build.gradle (versionCode يجب أن يزداد دائمًا لتحديث فوق القديم)
// الاستخدام: node tools/bump-version.js [patch|minor|major|x.y.z]   (الافتراضي: patch)
const fs = require('fs');
const path = require('path');

const arg = process.argv[2] || 'patch';
const root = path.join(__dirname, '..');

/* ---------- package.json ---------- */
const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const cur = String(pkg.version).split('.').map(n => Number(n) || 0);
let next;
if (/^\d+\.\d+\.\d+$/.test(arg)) next = arg.split('.').map(Number);
else if (arg === 'major') next = [cur[0] + 1, 0, 0];
else if (arg === 'minor') next = [cur[0], cur[1] + 1, 0];
else next = [cur[0], cur[1], cur[2] + 1];
const nv = next.join('.');
pkg.version = nv;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

/* ---------- android/app/build.gradle ---------- */
const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
const vcMatch = gradle.match(/versionCode\s+(\d+)/);
const vc = (vcMatch ? Number(vcMatch[1]) : 0) + 1;
gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${vc}`);
gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${nv}"`);
fs.writeFileSync(gradlePath, gradle);

console.log(`VERSION_BUMP:${nv} versionCode:${vc}`);
