// يضيف المنطقة الزمنية IANA لكل مدينة في cities.json
const fs = require('fs');
const path = require('path');

const TZ = {
  'السعودية': 'Asia/Riyadh',
  'مصر': 'Africa/Cairo',
  'الإمارات': 'Asia/Dubai',
  'قطر': 'Asia/Qatar',
  'الكويت': 'Asia/Kuwait',
  'البحرين': 'Asia/Bahrain',
  'عُمان': 'Asia/Muscat',
  'اليمن': 'Asia/Aden',
  'الأردن': 'Asia/Amman',
  'لبنان': 'Asia/Beirut',
  'سوريا': 'Asia/Damascus',
  'العراق': 'Asia/Baghdad',
  'السودان': 'Africa/Khartoum',
  'ليبيا': 'Africa/Tripoli',
  'تونس': 'Africa/Tunis',
  'الجزائر': 'Africa/Algiers',
  'المغرب': 'Africa/Casablanca',
  'موريتانيا': 'Africa/Nouakchott',
  'تركيا': 'Europe/Istanbul',
  'بريطانيا': 'Europe/London',
  'فرنسا': 'Europe/Paris',
  'ألمانيا': 'Europe/Berlin',
  'إيطاليا': 'Europe/Rome',
  'إسبانيا': 'Europe/Madrid',
  'هولندا': 'Europe/Amsterdam',
  'بلجيكا': 'Europe/Brussels',
  'السويد': 'Europe/Stockholm',
  'روسيا': 'Europe/Moscow',
  'أمريكا': 'America/New_York',
  'كندا': 'America/Toronto',
  'أستراليا': 'Australia/Sydney',
  'ماليزيا': 'Asia/Kuala_Lumpur',
  'إندونيسيا': 'Asia/Jakarta',
  'باكستان': 'Asia/Karachi',
  'بنغلاديش': 'Asia/Dhaka',
  'اليابان': 'Asia/Tokyo',
  'فلسطين': 'Asia/Jerusalem',
};

const CITY_TZ = {
  'غزة|فلسطين': 'Asia/Gaza',
  'نابلس|فلسطين': 'Asia/Gaza',
  'شيكاغو|أمريكا': 'America/Chicago',
  'لوس أنجلوس|أمريكا': 'America/Los_Angeles',
  'ديترويت|أمريكا': 'America/Detroit',
};

const file = path.join(__dirname, '..', 'src', 'data', 'cities.json');
const cities = JSON.parse(fs.readFileSync(file, 'utf8'));

for (const c of cities) {
  c.tz = CITY_TZ[`${c.name}|${c.country}`] || TZ[c.country];
  if (!c.tz) console.warn('NO TZ for', c.name, c.country);
}

fs.writeFileSync(file, JSON.stringify(cities, null, 2), 'utf8');
console.log('tz added:', cities.length, 'missing:', cities.filter(c => !c.tz).length);
