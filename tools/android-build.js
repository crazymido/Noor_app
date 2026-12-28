// بناء APK لأندرويد: يضبط متغيرات البيئة ثم يشغّل Gradle
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const androidDir = path.join(__dirname, '..', 'android');

// JDK من Android Studio (أو JAVA_HOME المُعرَّف مسبقًا)
let javaHome = process.env.JAVA_HOME;
if (!javaHome) {
  const candidates = [
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    'C:\\Program Files\\Java',
    path.join(os.homedir(), 'scoop', 'apps', 'java', 'current'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'bin', 'java.exe'))) { javaHome = c; break; }
    // مجلد إصدارات مثل C:\Program Files\Java\jdk-21
    if (fs.existsSync(c)) {
      const sub = fs.readdirSync(c).find(d => fs.existsSync(path.join(c, d, 'bin', 'java.exe')));
      if (sub) { javaHome = path.join(c, sub); break; }
    }
  }
}
if (!javaHome) { console.error('لم يتم العثور على JDK — ثبّت Android Studio أو عرّف JAVA_HOME'); process.exit(1); }

const androidHome = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT ||
  (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'));

const env = { ...process.env, JAVA_HOME: javaHome };
if (androidHome) { env.ANDROID_HOME = androidHome; env.ANDROID_SDK_ROOT = androidHome; }

console.log('JAVA_HOME =', javaHome);
console.log('ANDROID_HOME =', androidHome);

// تشغيل .bat على ويندوز يحتاج cmd /c
const isWin = process.platform === 'win32';
const cmd = isWin ? 'cmd.exe' : path.join(androidDir, 'gradlew');
const args = isWin ? ['/c', 'gradlew.bat', 'assembleDebug', '--no-daemon'] : ['assembleDebug', '--no-daemon'];
execFileSync(cmd, args, { cwd: androidDir, env, stdio: 'inherit' });

const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (fs.existsSync(apk)) {
  // نسخ باسم الإصدار الحالي ليتميّز كل تحديث عن سابقه
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const releaseDir = path.join(__dirname, '..', 'release');
  fs.mkdirSync(releaseDir, { recursive: true });
  const named = path.join(releaseDir, `Noor-Android-${pkg.version}.apk`);
  fs.copyFileSync(apk, named);
  console.log('\nAPK جاهز:', named);
  console.log('الحجم:', (fs.statSync(named).size / 1024 / 1024).toFixed(1), 'MB');
}
