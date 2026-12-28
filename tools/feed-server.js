// خادم تغذية محلي لتجربة آلية التحديث (لا يدخل الحزمة)
// الاستخدام: node tools/feed-server.js <مجلد-الملفات> [المنفذ]
// ثم شغّل التطبيق مع NOOR_UPDATE_URL=http://127.0.0.1:<المنفذ>
const http = require('http');
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
const port = Number(process.argv[3]) || 8099;
if (!dir || !fs.existsSync(dir)) {
  console.error('FEED_ERR: dir not found: ' + dir);
  process.exit(1);
}

http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.replace(/^\//, '').split('?')[0]);
  const file = path.join(dir, name);
  if (!file.startsWith(path.resolve(dir)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); res.end('not found'); return;
  }
  const st = fs.statSync(file);
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': st.size });
  fs.createReadStream(file).pipe(res);
  console.log('FEED_REQ: ' + name + ' -> ' + st.size);
}).listen(port, '127.0.0.1', () => console.log('FEED_UP: http://127.0.0.1:' + port + ' dir=' + dir));
