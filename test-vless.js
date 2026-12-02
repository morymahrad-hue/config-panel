// تست اتصال واقعی VLESS+WS به هسته Xray (بدون کتابخانه خارجی)
'use strict';
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const XPORT = Number(process.env.XRAY_PORT || 8443);
const MODE = process.env.TARGET || 'local'; // local | public

let db;
try { db = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'db.json'), 'utf8')); }
catch (e) { console.log('SKIP: db.json نیست'); process.exit(0); }

const ib = db.inbounds.find(i => i.enabled && i.protocol === 'vless');
if (!ib) { console.log('SKIP: اینباند vless فعال نیست'); process.exit(0); }
const u = db.users.find(x => x.enabled && (!x.expiresAt || x.expiresAt > Date.now()));
if (!u) { console.log('SKIP: کاربر فعالی نیست'); process.exit(0); }
const cfg = u.configs.find(c => c.inboundId === ib.id);
if (!cfg) { console.log('SKIP: کانفیگ کاربر یافت نشد'); process.exit(0); }

// UUID را می‌توان از متغیر محیطی override کرد (مثلاً برای تست یک سرور دیگر)
const uuidHex = (process.env.UUID || cfg.secret).replace(/-/g, '');
const uuidBuf = Buffer.from(uuidHex, 'hex');

// هدر VLESS: ver | uuid(16 بایت، بدون طول) | addonLen | cmd | port | addrType | addr
const header = Buffer.concat([
  Buffer.from([0x00]), uuidBuf, Buffer.from([0x00]),
  Buffer.from([0x01]),
  Buffer.from([0x00, 0x50]),
  Buffer.from([0x02, 0x0b]), Buffer.from('example.com')
]);

function wsFrame(payload) {
  const mask = crypto.randomBytes(4);
  let hdr;
  const len = payload.length;
  if (len < 126) { hdr = Buffer.from([0x82, 0x80 | len]); }
  else if (len < 65536) { hdr = Buffer.alloc(4); hdr[0] = 0x82; hdr[1] = 0x80 | 126; hdr.writeUInt16BE(len, 2); }
  else { hdr = Buffer.alloc(10); hdr[0] = 0x82; hdr[1] = 0x80 | 127; hdr.writeBigUInt64BE(BigInt(len), 2); }
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([hdr, mask, masked]);
}

function parseFrame(buf) {
  if (buf.length < 2) return null;
  const op = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f, off = 2;
  if (len === 126) { if (buf.length < 4) return null; len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127) { if (buf.length < 10) return null; len = Number(buf.readBigUInt64BE(2)); off = 10; }
  if (masked) off += 4;
  if (buf.length < off + len) return null;
  return { op, payload: buf.slice(off, off + len), consumed: off + len };
}

let buf = Buffer.alloc(0);
let data = Buffer.alloc(0);
let headerDone = false;
let finished = false;

function fail(msg) {
  if (finished) return;
  finished = true;
  console.error('❌ تست ناموفق: ' + msg);
  process.exit(1);
}

setTimeout(() => fail('تایم‌اوت ۲۰ ثانیه — پاسخی از تونل نرسید'), 20000);

function connect() {
  const key = crypto.randomBytes(16).toString('base64');
  let req;
  if (MODE === 'public') {
    const host = process.env.PUB_HOST;
    if (!host) { console.log('SKIP: PUB_HOST ست نشده'); process.exit(0); }
    // مسیر عمومی = HTTPS روی 443 (TLS واقعی، مثل کلاینت واقعی)
    req = https.request({ host, port: 443, path: ib.path, headers: {
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key,
      'Sec-WebSocket-Version': 13, Host: host
    }});
  } else {
    req = http.request({ host: '127.0.0.1', port: XPORT, path: ib.path, headers: {
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key,
      'Sec-WebSocket-Version': 13, Host: 'local'
    }});
  }
  req.on('upgrade', (res, socket) => {
    console.log('✓ هندشیک WebSocket برقرار شد (101)');
    // هدر VLESS و درخواست HTTP بلافاصله پشت‌سرهم ارسال می‌شوند
    // (هدر پاسخ VLESS با اولین داده تونل برمی‌گردد)
    socket.write(wsFrame(header));
    socket.write(wsFrame(Buffer.from(
      'GET / HTTP/1.1\r\nHost: example.com\r\nUser-Agent: panel-test\r\nConnection: close\r\n\r\n'
    )));
    socket.on('data', d => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const f = parseFrame(buf);
        if (!f) break;
        buf = buf.slice(f.consumed);
        if (f.op === 8) fail('سرور WS بست');
        if (f.op !== 2) continue;
        data = Buffer.concat([data, f.payload]);
        if (!headerDone && data.length >= 2) {
          headerDone = true;
          console.log('✓ پاسخ VLESS دریافت شد (ver=0)');
          data = data.slice(2);
        }
        if (headerDone && data.toString('latin1').includes('HTTP/1.1')) {
          if (finished) return;
          finished = true;
          console.log('✅ کانفیگ واقعاً کار می‌کند — پاسخ HTTP از example.com از داخل تونل VLESS+WS دریافت شد');
          console.log('   ' + data.toString('latin1').split('\r\n')[0]);
          process.exit(0);
        }
      }
    });
    socket.on('error', e => fail('خطای سوکت: ' + e.message));
  });
  req.on('response', r => fail('اپگرید نشد — کد ' + r.statusCode));
  req.on('error', e => fail('خطای اتصال: ' + e.message));
  req.end();
}

console.log('تست اتصال واقعی VLESS+WS (' + MODE + ') — مسیر: ' + ib.path);
connect();
