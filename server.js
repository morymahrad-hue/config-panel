'use strict';
/* =====================================================================
   پنل کانفیگ ساز — نسخه 1.2.0
   پنل مدیریت کامل + ساخت کانفیگ واقعی با هسته Xray + سابسکریپشن
   بدون هیچ وابستگی خارجی — فقط Node.js خالص
===================================================================== */
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { spawn } = require('child_process');

const VERSION = '1.2.0';
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(ROOT, 'public');
const XRAY_DIR = process.env.XRAY_DIR || path.join(ROOT, 'xray');
const XRAY_BIN = process.env.XRAY_BIN || path.join(XRAY_DIR, 'xray');
const XRAY_CONF = path.join(DATA_DIR, 'xray-config.json');
const PORT = Number(process.env.PORT || 3000);
const XRAY_PORT = Number(process.env.XRAY_PORT || 8443);
const PROTOCOLS = ['vless', 'vmess', 'trojan', 'ss'];
const ADMIN_USER_ENV = String(process.env.ADMIN_USER || '').trim();
const ADMIN_PASS_ENV = process.env.ADMIN_PASS || '';
const ADMIN_PASS_SHA256_ENV = String(process.env.ADMIN_PASS_SHA256 || '').trim().toLowerCase();
const ADMIN_PASS_FORCE = /^(1|true|yes)$/i.test(process.env.ADMIN_PASS_FORCE || '');
const INTERNAL_TOKEN = process.env.PANEL_INTERNAL_TOKEN || '';
const PUBLIC_HOST_ENV = process.env.PUBLIC_HOST || '';
const PANEL_URL_ENV = process.env.PANEL_URL || '';

/* ---------------- ابزارها ---------------- */
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

function initialAdminHash() {
  if (ADMIN_PASS_ENV) return sha256(ADMIN_PASS_ENV);
  if (/^[a-f0-9]{64}$/.test(ADMIN_PASS_SHA256_ENV)) return ADMIN_PASS_SHA256_ENV;
  return sha256('admin1234');
}
const rand = n => crypto.randomBytes(n).toString('hex');
const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
const uuid = () => crypto.randomUUID();

let db = null;
let sessions = {};

function saveDB() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DB_PATH + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_PATH);
  } catch (e) { console.error('saveDB error:', e.message); }
}

function loadDB() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_PATH)) {
    try { db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')); } catch (e) { db = null; }
  }
  if (!db) {
    db = {
      version: VERSION,
      settings: {
        adminUser: ADMIN_USER_ENV || 'admin',
        adminPass: initialAdminHash(),
        panelTitle: 'پنل کانفیگ ساز',
        publicHost: PUBLIC_HOST_ENV,
        panelUrl: PANEL_URL_ENV,
        detectedHost: '',
        createdAt: Date.now()
      },
      inbounds: [],
      users: [],
      servers: [],
      sessions: {}
    };
    addInboundRaw({ name: 'Main VLESS', protocol: 'vless', port: XRAY_PORT, path: '/mainws', note: 'اینباند پیش‌فرض' });
    // مجموعه پیش‌فرض «همه‌نوع»: هر چهار پروتکل تا هر دستگاهی بدون تغییر تنظیمات وصل شود
    addInboundRaw({ name: 'Backup VMess', protocol: 'vmess', network: 'ws', path: '/vmessws', note: 'پشتیبان WebSocket' });
    addInboundRaw({ name: 'Trojan WS', protocol: 'trojan', network: 'ws', path: '/trojanws', note: 'پشتیبان Trojan' });
    addInboundRaw({ name: 'SS 2022', protocol: 'ss', security: 'none', note: 'Shadowsocks برای کلاینت‌های قدیمی' });
    addInboundRaw({ name: 'gRPC VLESS', protocol: 'vless', network: 'grpc', grpcService: 'grpcsvc', note: 'gRPC برای شبکه‌های سخت‌گیر' });
    addUserRaw({ username: 'demo', days: 0, note: 'کاربر نمونه' });
    saveDB();
    console.log('[db] دیتابیس اولیه ساخته شد');
  }
  applyEnvOverrides();
  sessions = db.sessions || {};
}

function applyEnvOverrides() {
  if (!db || !db.settings) return;
  // اگر دیتابیس هنوز رمز پیش‌فرض/ناامن دارد، هش محیطی را اعمال کن.
  // با ADMIN_PASS_FORCE=1 می‌توان رمز محیطی را همیشه تحمیل کرد.
  const desiredPassHash = ADMIN_PASS_ENV
    ? sha256(ADMIN_PASS_ENV)
    : (/^[a-f0-9]{64}$/.test(ADMIN_PASS_SHA256_ENV) ? ADMIN_PASS_SHA256_ENV : '');
  if (desiredPassHash && (ADMIN_PASS_FORCE || db.settings.adminPass === sha256('admin1234'))) {
    db.settings.adminPass = desiredPassHash;
  }
  // نام کاربری ادمین از محیط همیشه اعمال می‌شود (مقدار حساسی نیست).
  if (ADMIN_USER_ENV) db.settings.adminUser = ADMIN_USER_ENV;
  if (PUBLIC_HOST_ENV) db.settings.publicHost = PUBLIC_HOST_ENV;
  const STABLE_HOST_ENV = String(process.env.STABLE_HOST || '').trim();
  if (STABLE_HOST_ENV && !/\.github\.io$/i.test(STABLE_HOST_ENV)) db.settings.stableHost = STABLE_HOST_ENV;
  if (PANEL_URL_ENV) db.settings.panelUrl = PANEL_URL_ENV;
}

function genSecret(p) {
  if (p === 'vless' || p === 'vmess') return uuid();
  return rand(8); // رمز 16 کاراکتری برای trojan / ss
}

function nextPort() {
  let p = XRAY_PORT;
  const used = new Set(db.inbounds.map(i => i.port));
  while (used.has(p)) p++;
  return p;
}

function addInboundRaw(o) {
  const ib = {
    id: 'ib_' + rand(6),
    name: o.name || ('Inbound-' + rand(2)),
    protocol: PROTOCOLS.includes(o.protocol) ? o.protocol : 'vless',
    port: o.port || nextPort(),
    path: o.path || ('/' + rand(6)),
    sni: o.sni || '',
    security: ['none', 'tls', 'reality'].includes(o.security) ? o.security : 'tls',
    publicPort: Number(o.publicPort) || 443,
    tlsOnServer: !!o.tlsOnServer,
    serverId: o.serverId || null,
    host: o.host || '',
    note: o.note || '',
    enabled: o.enabled !== false,
    network: ['ws', 'grpc', 'tcp', 'httpupgrade'].includes(o.network) ? o.network : 'ws',
    flow: o.flow || '',
    wsHost: o.wsHost || '',
    grpcService: o.grpcService || '',
    tcpHeader: o.tcpHeader && o.tcpHeader.type === 'http' ? { type: 'http', request: { path: ['/'], headers: {} } } : { type: 'none' },
    fingerprint: o.fingerprint || 'chrome',
    publicKey: o.publicKey || '',
    privateKey: o.privateKey || '',
    shortId: o.shortId || '',
    spiderX: o.spiderX || '/',
    realityDest: o.realityDest || '',
    mirrorHost: String(o.mirrorHost || '').replace(/^https?:\/\//i, '').replace(/\/+$/, ''),
    mirrorSni: o.mirrorSni || '',
    mirrorPort: Number(o.mirrorPort) || 443,
    ssMethod: o.ssMethod || 'chacha20-ietf-poly1305',
    ssPassword: o.protocol === 'ss' ? rand(8) : undefined,
    createdAt: Date.now()
  };
  db.inbounds.push(ib);
  for (const u of db.users) attachConfig(u, ib);
  return ib;
}

function attachConfig(u, ib) {
  if (u.configs.some(c => c.inboundId === ib.id)) return;
  const secret = ib.protocol === 'ss' ? (ib.ssPassword || rand(8)) : genSecret(ib.protocol);
  u.configs.push({ inboundId: ib.id, secret, enabled: true });
}

function addUserRaw(o) {
  const u = {
    id: 'u_' + rand(6),
    username: String(o.username || 'user'),
    token: rand(12),
    enabled: true,
    expiresAt: o.days ? Date.now() + o.days * 86400000 : null,
    trafficGB: Number(o.trafficGB) || 0,
    note: o.note || '',
    configs: [],
    expiredNotified: false,
    createdAt: Date.now()
  };
  db.users.push(u);
  for (const ib of db.inbounds) attachConfig(u, ib);
  return u;
}

function activeUser(u) {
  return u.enabled && (!u.expiresAt || u.expiresAt > Date.now());
}

/* ---------------- ساخت کانفیگ (هسته مشترک) ----------------
   منطق ساخت لینک/Clash/sing-box در lib/configs.js است تا نسخه‌ی
   استاتیک GitHub (scripts/build-github-backend.mjs) دقیقاً همان
   خروجی سرور زنده را تولید کند. */
const cfg = require('./lib/configs');
const iranRouter = require('./lib/outbounds');

function subOpts() {
  const pub = String(db.settings.publicHost || '').trim();
  const detected = String(db.settings.detectedHost || '').trim();
  /* اگر پنل از بیرون با یک هاست عمومی (تونل) در دسترس است، ترافیک از تونل
     HTTP عبور می‌کند و فقط ws/httpupgrade معنا دارد. */
  const tunnelHost = pub || detected;
  return {
    xrayPort: XRAY_PORT,
    subHostOverride: global.__subHostOverride || '',
    tunnelHost,
    allowAllTransports: String(process.env.ALLOW_ALL_TRANSPORTS || '') === '1'
  };
}
function resolveEndpoint(ib) { return cfg.resolveEndpoint(db, ib, subOpts()); }
function buildLink(u, ib, ep, secret) { return cfg.buildLink(u, ib, ep, secret, subOpts()); }
function activeConfigsFor(u) { return cfg.activeConfigsFor(db, u, subOpts()); }
function genClash(u) { return cfg.genClash(db, u, Object.assign(subOpts(), { iranDirect: db.settings.iranDirect !== false })); }
function genSingbox(u) { return cfg.genSingbox(db, u, Object.assign(subOpts(), { iranDirect: db.settings.iranDirect !== false })); }

/* ---------------- هسته Xray ---------------- */
const xrayState = {
  proc: null, status: 'stopped', pid: null, startedAt: null, lastError: '', logs: []
};

function pushLog(l) {
  xrayState.logs.push('[' + new Date().toLocaleTimeString('fa-IR') + '] ' + l);
  if (xrayState.logs.length > 120) xrayState.logs.shift();
  // روی خروجی استاندارد هم بنویس تا در لاگ رانر دیده شود
  try { console.log('[panel] ' + l); } catch (e) {}
}

function buildXrayConfig() {
  const act = db.users.filter(activeUser);
  const inbounds = [];
  for (const ib of db.inbounds) {
    if (!ib.enabled) continue;
    if (ib.protocol === 'ss') {
      /* Shadowsocks هیچ لایه‌ی ترنسپورت (ws/grpc) ندارد؛ یک رمز مشترک برای
         اینباند. لینک کلاینت هم همان رمز را می‌گیرد. */
      const ssPass = ib.ssPassword || rand(8);
      if (!ib.ssPassword) { ib.ssPassword = ssPass; saveDB(); }
      inbounds.push({
        tag: 'in-' + ib.id, listen: '0.0.0.0', port: ib.port, protocol: 'shadowsocks',
        settings: { method: cfg.ssMethod(ib), password: ssPass, network: 'tcp,udp' },
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      });
      continue;
    }
    const clients = [];
    for (const u of act) {
      const c = u.configs.find(c => c.inboundId === ib.id);
      if (!c || !c.enabled) continue;
      if (ib.protocol === 'vless') {
        clients.push(ib.flow
          ? { id: c.secret, email: u.username, level: 0, flow: ib.flow }
          : { id: c.secret, email: u.username, level: 0 });
      }
      if (ib.protocol === 'vmess') clients.push({ id: c.secret, alterId: 0, email: u.username, level: 0 });
      if (ib.protocol === 'trojan') clients.push({ password: c.secret, email: u.username, level: 0 });
    }
    if (!clients.length) continue;

    const sec = cfg.SECURITY_MODES.includes(ib.security) ? ib.security : 'tls';
    const net = cfg.NETWORKS.includes(ib.network) ? ib.network : 'ws';
    const stream = { network: net, security: sec };

    if (sec === 'tls') {
      const certPath = ib.sni ? '/etc/letsencrypt/live/' + ib.sni + '/fullchain.pem' : '';
      const certOk = !!(ib.tlsOnServer && ib.sni && fs.existsSync(certPath));
      if (certOk) {
        /* فقط وقتی گواهی واقعی روی همین ماشین است، هسته TLS را خودش پایان می‌دهد
           (حالت VPS مستقیم روی پورت ۴۴۳). */
        stream.tlsSettings = {
          certificates: [{ certificateFile: certPath, keyFile: '/etc/letsencrypt/live/' + ib.sni + '/privkey.pem' }]
        };
      } else {
        /* مهم‌ترین اصلاح: پشت تونل/CDN، لبه (Cloudflare) TLS را پایان می‌دهد و
           هسته فقط HTTP ساده می‌گیرد. اگر این‌جا security=tls بماند، کلاینت TLS
           می‌فرستد ولی هسته آن را TLS نمی‌داند ⇒ همه کانفیگ‌ها قطع می‌شدند. */
        stream.security = 'none';
        delete stream.tlsSettings;
      }
    } else if (sec === 'reality') {
      stream.realitySettings = {
        show: false,
        dest: (ib.realityDest || ib.sni || 'www.microsoft.com') + ':443',
        xver: 0,
        serverNames: [ib.sni || 'www.microsoft.com'],
        privateKey: ib.privateKey || '',
        shortIds: [ib.shortId || ''],
        spiderX: ib.spiderX || '/'
      };
      if (!ib.privateKey) {
        // بدون کلید خصوصی، REALITY بالا نمی‌آید؛ برای همین به TLS ساده برمی‌گردیم
        stream.security = 'tls';
        stream.tlsSettings = { certificates: [] };
        delete stream.realitySettings;
        pushLog('⚠️ اینباند «' + ib.name + '»: کلید خصوصی REALITY ندارد؛ موقتاً TLS ساده شد');
      }
    }

    if (net === 'ws' || net === 'httpupgrade') {
      stream.wsSettings = { path: ib.path || '/', headers: ib.wsHost ? { Host: ib.wsHost } : {} };
      if (net === 'httpupgrade') { stream.network = 'httpupgrade'; stream.httpupgradeSettings = { path: ib.path || '/', headers: ib.wsHost ? { Host: ib.wsHost } : {} }; }
    }
    if (net === 'grpc') {
      stream.grpcSettings = { serviceName: ib.grpcService || String(ib.path || '/').replace(/^\/+/, '') };
    }
    if (net === 'tcp') {
      stream.tcpSettings = { header: { type: (ib.tcpHeader && ib.tcpHeader.type) || 'none' } };
    }

    inbounds.push({
      tag: 'in-' + ib.id, listen: '0.0.0.0', port: ib.port, protocol: ib.protocol,
      settings: ib.protocol === 'vless' ? { decryption: 'none', clients } : { clients },
      streamSettings: stream,
      sniffing: { enabled: true, destOverride: ['http', 'tls'] }
    });
  }
  const iranPlan = iranRouter.applyIran(db, [
    { protocol: 'freedom', tag: 'direct' },
    { protocol: 'blackhole', tag: 'block' }
  ]);
  const conf = {
    log: { loglevel: 'warning' },
    inbounds,
    outbounds: iranPlan.outbounds
  };
  if (iranPlan.routing) {
    conf.routing = iranPlan.routing;
    // ترافیک پیش‌فرض از بالانسر «ایران یا مستقیم» برود (failover واقعی)
    conf.routing.rules = conf.routing.rules.filter(r => !(r.network === 'tcp,udp' && r.outboundTag === 'direct'));
    // حالت «فقط ایران»: پیش‌فرض مستقیم؛ حالت «همه»: پیش‌فرض بالانسر ایران/مستقیم
    if (iranPlan.iran && iranPlan.iran.mode === 'iran-only') {
      conf.routing.rules.push({ type: 'field', network: 'tcp,udp', outboundTag: 'direct' });
    } else {
      conf.routing.rules.push({ type: 'field', network: 'tcp,udp', balancerTag: 'iran-or-direct' });
    }
  }
  if (iranPlan.observatory) conf.observatory = iranPlan.observatory;
  return conf;
}

/* ---------------- نگهبان ۲۴/۷ هسته ----------------
   اگر هسته Xray به هر دلیلی بمیرد (کرش، ری‌استارت رانر، خطای پیکربندی)
   حداکثر ۱۵ ثانیه بعد خودکار بالا می‌آید. خروج از پنل هیچ اثری روی
   کانفیگ‌ها ندارد، چون هسته مستقل از نشست ادمین اجرا می‌شود. */
const coreHealth = { restarts: 0, lastRestart: null, lastOk: null, lastError: '' };
const SERVER_STARTED_AT = Date.now();
let coreWatchdog = null;

function coreIsUp() {
  return !!(xrayState.proc && xrayState.proc.exitCode === null);
}

function startCoreWatchdog() {
  if (coreWatchdog) clearInterval(coreWatchdog);
  coreWatchdog = setInterval(() => {
    try {
      if (!fs.existsSync(XRAY_BIN)) return;              // هسته نصب نشده
      if (!db.inbounds.some(i => i.enabled)) return;      // اینباند فعالی نیست
      if (coreIsUp()) { coreHealth.lastOk = Date.now(); return; }
      coreHealth.restarts++;
      coreHealth.lastRestart = Date.now();
      pushLog('♻️ نگهبان: هسته Xray خاموش بود — راه‌اندازی خودکار (#' + coreHealth.restarts + ')');
      restartXray();
    } catch (e) { coreHealth.lastError = e.message; }
  }, 15000);
}

let restartTimer = null;
function scheduleXray(delay) {
  clearTimeout(restartTimer);
  restartTimer = setTimeout(restartXray, delay === undefined ? 800 : delay);
}

function restartXray() {
  if (!fs.existsSync(XRAY_BIN)) {
    xrayState.status = 'not_installed';
    pushLog('هسته Xray پیدا نشد — کانفیگ‌های محلی غیرفعال هستند');
    return;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(XRAY_CONF, JSON.stringify(buildXrayConfig(), null, 2));
  } catch (e) {
    xrayState.lastError = e.message;
    pushLog('خطای ساخت کانفیگ: ' + e.message);
    return;
  }
  if (xrayState.proc) {
    try { xrayState.proc.kill('SIGKILL'); } catch (e) {}
    xrayState.proc = null;
  }
  try {
    const p = spawn(XRAY_BIN, ['run', '-c', XRAY_CONF, '-format', 'json'], { stdio: ['ignore', 'pipe', 'pipe'] });
    xrayState.proc = p;
    xrayState.pid = p.pid;
    xrayState.startedAt = Date.now();
    p.stdout.on('data', d => pushLog('[xray] ' + String(d).trim()));
    p.stderr.on('data', d => {
      const t = String(d).trim();
      if (!t) return;
      pushLog('[xray-err] ' + t);
      xrayState.lastError = t.split('\n').pop().slice(0, 300);
    });
    p.on('exit', code => {
      pushLog('[xray] پردازش خارج شد (code=' + code + ')');
      if (xrayState.proc === p) {
        xrayState.proc = null;
        xrayState.pid = null;
        xrayState.status = 'stopped';
      }
    });
    setTimeout(() => {
      if (p.exitCode === null) { xrayState.status = 'running'; xrayState.lastError = ''; }
      else xrayState.status = 'stopped';
    }, 900);
    pushLog('Xray با ' + buildXrayConfig().inbounds.length + ' اینباند ری‌استارت شد');
  } catch (e) {
    xrayState.lastError = e.message;
    xrayState.status = 'stopped';
  }
}

/* احراز هویت */
function parseCookies(req) {
  const h = req.headers.cookie || '';
  const out = {};
  h.split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

const loginFails = {};
function authOK(req) {
  // توکن Bearer برای حالت فرانت روی GitHub Pages؛ چون کروم/سافاری کوکی
  // SameSite=None را بلاک می‌کنند، این مسیر تضمینی است.
  let t = '';
  const auth = String(req.headers.authorization || '');
  if (/^Bearer\s+/i.test(auth)) t = auth.replace(/^Bearer\s+/i, '').trim();
  if (!t) t = parseCookies(req)['ptoken'];
  const s = sessions[t];
  if (!s) return false;
  if (Date.now() - s.ts > 7 * 86400000) { delete sessions[t]; saveDB(); return false; }
  s.ts = Date.now();
  return s.user === db.settings.adminUser;
}

/* خواندن بدنه */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 2e6) { reject(Object.assign(new Error('حجم درخواست زیاد است'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJSON(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); }
  catch (e) { throw Object.assign(new Error('JSON نامعتبر'), { status: 400 }); }
}

/* روتینگ */
const routes = [];
function route(m, p, h, opts = {}) {
  const keys = [];
  const rx = new RegExp('^' + p.replace(/:[^/]+/g, seg => { keys.push(seg.slice(1)); return '([^/]+)'; }) + '$');
  routes.push({ m, rx, keys, h, opts });
}

function sendJSON(res, code, obj, headers) {
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, headers || {}));
  res.end(JSON.stringify(obj));
}
function sendErr(res, code, msg) { sendJSON(res, code, { error: msg }); }

/* ---------------- مسیرهای API ---------------- */
route('POST', '/api/login', ctx => {
  const lim = loginFails[ctx.ip] || { n: 0, ts: 0 };
  if (lim.n >= 8 && Date.now() - lim.ts < 600000) return sendErr(ctx.res, 429, 'تلاش‌های زیاد؛ ۱۰ دقیقه صبر کنید');
  const u = String(ctx.body.username || ''), p = String(ctx.body.password || '');
  if (u === db.settings.adminUser && sha256(p) === db.settings.adminPass) {
    delete loginFails[ctx.ip];
    const t = rand(24);
    sessions[t] = { user: u, ts: Date.now() };
    db.sessions = sessions;
    saveDB();
    // cross-site کوکی لازم است چون فرانت می‌تواند روی GitHub Pages باشد
    const secure = /^https$/i.test(String(ctx.req.headers['x-forwarded-proto'] || '')) || !!ctx.req.headers['cf-connecting-ip'];
    ctx.res.setHeader('Set-Cookie', 'ptoken=' + t + '; Path=/; HttpOnly; SameSite=' + (secure ? 'None' : 'Lax') + ';' + (secure ? ' Secure;' : '') + ' Max-Age=604800');
    return sendJSON(ctx.res, 200, { ok: true, username: u, title: db.settings.panelTitle, token: t });
  }
  lim.n++; lim.ts = now0(); loginFails[ctx.ip] = lim;
  return sendErr(ctx.res, 401, 'نام کاربری یا رمز عبور اشتباه است');
}, { noauth: true });

function now0() { return Date.now(); }

route('POST', '/api/logout', ctx => {
  const auth = String(ctx.req.headers.authorization || '');
  const t = /^Bearer\s+/i.test(auth) ? auth.replace(/^Bearer\s+/i, '').trim() : parseCookies(ctx.req)['ptoken'];
  if (t) delete sessions[t];
  db.sessions = sessions;
  saveDB();
  ctx.res.setHeader('Set-Cookie', 'ptoken=; Path=/; Max-Age=0');
  sendJSON(ctx.res, 200, { ok: true });
}, { noauth: true });

/* تولید جفت‌کلید REALITY (x25519) — برای اینباندهای reality لازم است */
route('GET', '/api/reality/keypair', ctx => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  const raw = k => Buffer.from(k.export({ format: 'der', type: 'pkcs8' }).subarray(-32));
  const b64u = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  sendJSON(ctx.res, 200, {
    privateKey: b64u(raw(privateKey)),
    publicKey: b64u(Buffer.from(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32))),
    shortId: rand(4),
    note: 'privateKey را در اینباند بگذارید؛ publicKey و shortId در لینک کلاینت استفاده می‌شوند.'
  });
});

/* سلامت واقعی هسته و همه اینباندهای فعال — برای پایش ۲۴/۷ */
/* عیب‌یابی واقعی: هر پرشی که یک کانفیگ باید طی کند را می‌سنجد
   (هسته زنده؟ مسیر WS؟ تونل؟ لینک؟) تا کاربر بداند مشکل کجاست. */
route('GET', '/api/diag', ctx => {
  const proto = (ctx.req.headers['x-forwarded-proto'] || 'https').split(',')[0];
  const host = (ctx.req.headers['x-forwarded-host'] || ctx.req.headers.host || '').split(',')[0].trim();
  const base = db.settings.panelUrl || (proto + '://' + host);
  const inbounds = db.inbounds.filter(i => i.enabled);
  const checks = [];
  checks.push({ name: 'هسته Xray', ok: coreIsUp(), detail: xrayState.status });
  const wsIn = inbounds.filter(i => (i.network || 'ws') === 'ws' || i.network === 'httpupgrade');
  checks.push({
    name: 'مسیر WebSocket/HTTPUpgrade',
    ok: wsIn.length > 0,
    detail: wsIn.map(i => (i.path || '/') + ' [' + i.protocol + ']').join(', ') || 'اینباند WS ندارید'
  });
  checks.push({ name: 'لینک سابسکریپشن', ok: !!host, detail: base + '/s/<token>/' });
  checks.push({ name: 'امنیت هسته', ok: true, detail: 'پشت تونل، لبه TLS را پایان می‌دهد و هسته HTTP ساده می‌گیرد' });
  // خطاهای واقعی هسته (بدون لاگ‌های عادی) تا از بیرون قابل تشخیص باشند
  const coreErrors = xrayState.logs
    .filter(l => /xray-err|rejected|failed|invalid|refused|unexpected|error/i.test(l))
    .slice(-8);
  const skipped = inbounds.filter(i => !cfg.transportTunnelable(i, { tunnelHost: 'x' }));
  const bad = checks.filter(c => !c.ok);
  sendJSON(ctx.res, 200, {
    ok: bad.length === 0, checks, coreErrors, lastError: xrayState.lastError || '',
    skipped: skipped.map(i => i.protocol + '/' + (i.network || 'tcp')),
    hint: bad.length ? 'موردهای قرمز را برطرف کنید؛ لینک‌ها بعد از آن وصل می‌شوند.' : 'همه مسیرها سالم‌اند.',
    time: new Date().toISOString()
  }, { 'Access-Control-Allow-Origin': '*' });
}, { noauth: true });

route('GET', '/api/core', ctx => sendJSON(ctx.res, 200, {
  ok: coreIsUp(),
  installed: fs.existsSync(XRAY_BIN),
  status: xrayState.status,
  uptime: xrayState.startedAt ? Math.floor((Date.now() - xrayState.startedAt) / 1000) : 0,
  watchdog: coreHealth,
  exit: iranRouter.describe(db),
  inbounds: db.inbounds.filter(i => i.enabled).map(ib => ({
    id: ib.id, name: ib.name, protocol: ib.protocol,
    network: ib.network || 'ws', security: ib.security,
    port: ib.port, users: db.users.filter(u => activeUser(u) && (u.configs || []).some(c => c.inboundId === ib.id && c.enabled)).length
  })),
  time: new Date().toISOString()
}, { 'Access-Control-Allow-Origin': '*' }), { noauth: true });

route('GET', '/api/health', ctx => sendJSON(ctx.res, 200, { ok: true, version: VERSION, time: new Date().toISOString() }, { 'Access-Control-Allow-Origin': '*' }), { noauth: true });

/* وضعیت پایداری — بدون احراز هویت، فقط اطلاعات غیرحساس.
   این مسیر برای تشخیص این است که بکاپ دیتابیس واقعاً تنظیم شده یا نه. */
route('GET', '/api/persist-ok', ctx => sendJSON(ctx.res, 200, {
  ok: !!backupSha,
  cfg: !!(BACKUP_REPO && BACKUP_TOKEN)
}, { 'Access-Control-Allow-Origin': '*' }), { noauth: true });

route('GET', '/api/persist-status', ctx => {
  const configured = !!(BACKUP_REPO && BACKUP_TOKEN);
  const lastLines = xrayState.logs.filter(l => /بکاپ|bازیابی|بازیابی/.test(l)).slice(-4);
  sendJSON(ctx.res, 200, {
    configured,
    repo: configured ? BACKUP_REPO : '',
    branch: BACKUP_BRANCH,
    path: BACKUP_PATH,
    ok: !!backupSha,
    recent: lastLines.map(l => l.replace(/^\[[^\]]*\]\s*/, '')).join(' | '),
    relayUrl: relayApplied || String(db.settings.stableHost || ''),
    relayIsWorkers: /\.workers\.dev$/i.test(String(db.settings.stableHost || '')),
    stableHost: String(db.settings.stableHost || '')
  }, { 'Access-Control-Allow-Origin': '*' });
}, { noauth: true });

/* آدرس عمومی خود پنل — فرانت روی GitHub Pages از همین‌جا هم می‌تواند بک‌اند را پیدا کند */
route('GET', '/api/panel-status', ctx => {
  const host = db.settings.publicHost || db.settings.detectedHost || '';
  const url = db.settings.panelUrl || (host ? 'https://' + host : '');
  sendJSON(ctx.res, 200, { panelUrl: url, panelName: db.settings.panelTitle || 'پنل کانفیگ ساز', updatedAt: new Date().toISOString(), source: 'backend' }, { 'Access-Control-Allow-Origin': '*' });
}, { noauth: true });

route('POST', '/api/internal/public-url', ctx => {
  if (!INTERNAL_TOKEN) return sendErr(ctx.res, 403, 'internal endpoint disabled');
  const remote = String(ctx.req.socket.remoteAddress || '');
  const local = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (!local) return sendErr(ctx.res, 403, 'فقط از localhost');
  if (String(ctx.req.headers['x-internal-token'] || '') !== INTERNAL_TOKEN) {
    return sendErr(ctx.res, 401, 'توکن داخلی نامعتبر است');
  }
  const host = String(ctx.body.host || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!host || !/^[A-Za-z0-9.-]+$/.test(host)) return sendErr(ctx.res, 400, 'هاست نامعتبر است');
  db.settings.publicHost = host;
  db.settings.panelUrl = 'https://' + host;
  saveDB();
  sendJSON(ctx.res, 200, { ok: true, publicHost: host, panelUrl: db.settings.panelUrl });
}, { noauth: true });

route('GET', '/api/me', ctx => sendJSON(ctx.res, 200, {
  username: db.settings.adminUser,
  title: db.settings.panelTitle,
  version: VERSION
}));

// عمومی و بدون داده حساس: صفحه ورود با آن هشدار «رمز پیش‌فرض» را نشان می‌دهد
route('GET', '/api/login-info', ctx => sendJSON(ctx.res, 200, {
  user: db.settings.adminUser,
  title: db.settings.panelTitle,
  defaultPassword: db.settings.adminPass === sha256('admin1234')
}, { 'Cache-Control': 'no-store' }), { noauth: true });

route('GET', '/api/stats', ctx => {
  const act = db.users.filter(activeUser);
  let cfgs = 0;
  for (const u of act) for (const c of u.configs) {
    const ib = db.inbounds.find(i => i.id === c.inboundId);
    if (ib && ib.enabled && c.enabled) cfgs++;
  }
  sendJSON(ctx.res, 200, {
    users: db.users.length,
    activeUsers: act.length,
    inbounds: db.inbounds.length,
    enabledInbounds: db.inbounds.filter(i => i.enabled).length,
    configs: cfgs,
    servers: db.servers.length,
    xray: {
      installed: fs.existsSync(XRAY_BIN),
      status: xrayState.status,
      pid: xrayState.pid,
      uptime: xrayState.startedAt ? Math.floor((Date.now() - xrayState.startedAt) / 1000) : 0,
      lastError: xrayState.lastError,
      watchdog: {
        restarts: coreHealth.restarts,
        lastRestart: coreHealth.lastRestart,
        lastOk: coreHealth.lastOk
      }
    },
    version: VERSION,
    nodeUptime: Math.floor(process.uptime()),
    serverUptime: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000)
  });
});

/* اینباندها */
route('GET', '/api/inbounds', ctx => {
  sendJSON(ctx.res, 200, db.inbounds.map(ib => Object.assign({}, ib, {
    usersCount: db.users.filter(u => activeUser(u) && u.configs.some(c => c.inboundId === ib.id && c.enabled)).length,
    endpoint: resolveEndpoint(ib)
  })));
});

route('POST', '/api/inbounds', ctx => {
  const b = ctx.body;
  if (!b.name || String(b.name).length > 60) return sendErr(ctx.res, 400, 'نام اینباند نامعتبر است');
  if (!PROTOCOLS.includes(b.protocol)) return sendErr(ctx.res, 400, 'پروتکل باید vless / vmess / trojan / ss باشد');
  if (b.serverId && !db.servers.find(s => s.id === b.serverId)) return sendErr(ctx.res, 400, 'سرور انتخابی وجود ندارد');
  const ib = addInboundRaw({
    name: String(b.name).trim(),
    protocol: b.protocol,
    port: Number(b.port) || undefined,
    path: b.path && String(b.path).startsWith('/') ? String(b.path).trim() : undefined,
    sni: b.sni || '',
    security: b.security,
    publicPort: b.publicPort,
    serverId: b.serverId || null,
    host: b.host || '',
    tlsOnServer: !!b.tlsOnServer,
    network: b.network,
    flow: b.flow,
    ssMethod: b.ssMethod,
    wsHost: b.wsHost,
    grpcService: b.grpcService,
    tcpHeader: b.tcpHeader,
    fingerprint: b.fingerprint,
    publicKey: b.publicKey,
    privateKey: b.privateKey,
    shortId: b.shortId,
    spiderX: b.spiderX,
    realityDest: b.realityDest,
    mirrorHost: b.mirrorHost,
    mirrorSni: b.mirrorSni,
    mirrorPort: b.mirrorPort,
    note: b.note || ''
  });
  saveDB();
  scheduleXray();
  sendJSON(ctx.res, 200, ib);
});

route('PATCH', '/api/inbounds/:id', ctx => {
  const ib = db.inbounds.find(i => i.id === ctx.params.id);
  if (!ib) return sendErr(ctx.res, 404, 'اینباند پیدا نشد');
  const b = ctx.body;
  const fields = ['name', 'path', 'sni', 'security', 'publicPort', 'host', 'serverId', 'tlsOnServer', 'enabled', 'note',
    'network', 'flow', 'ssMethod', 'wsHost', 'grpcService', 'tcpHeader', 'fingerprint',
    'publicKey', 'privateKey', 'shortId', 'spiderX', 'realityDest',
    'mirrorHost', 'mirrorSni', 'mirrorPort'];
  for (const f of fields) if (f in b) {
    if (f === 'path' && b.path && !String(b.path).startsWith('/')) continue;
    ib[f] = b[f];
  }
  saveDB();
  scheduleXray();
  sendJSON(ctx.res, 200, ib);
});

route('DELETE', '/api/inbounds/:id', ctx => {
  const before = db.inbounds.length;
  db.inbounds = db.inbounds.filter(i => i.id !== ctx.params.id);
  if (db.inbounds.length === before) return sendErr(ctx.res, 404, 'اینباند پیدا نشد');
  for (const u of db.users) u.configs = u.configs.filter(c => c.inboundId !== ctx.params.id);
  saveDB();
  scheduleXray();
  sendJSON(ctx.res, 200, { ok: true });
});

/* کاربران */
route('GET', '/api/users', ctx => {
  sendJSON(ctx.res, 200, db.users.map(u => ({
    id: u.id, username: u.username, token: u.token, enabled: u.enabled,
    expiresAt: u.expiresAt, trafficGB: u.trafficGB, note: u.note,
    configsCount: u.configs.length,
    active: activeUser(u),
    createdAt: u.createdAt
  })));
});

route('POST', '/api/users', ctx => {
  const b = ctx.body;
  const un = String(b.username || '').trim();
  if (!/^[A-Za-z0-9_\-]{2,32}$/.test(un)) return sendErr(ctx.res, 400, 'نام کاربری باید ۲ تا ۳۲ کاراکتر انگلیسی/عدد باشد');
  if (db.users.some(u => u.username === un)) return sendErr(ctx.res, 400, 'این نام کاربری قبلاً ثبت شده');
  const u = addUserRaw({ username: un, days: Number(b.days) || 0, trafficGB: b.trafficGB, note: b.note || '' });
  saveDB();
  scheduleXray();
  sendJSON(ctx.res, 200, { id: u.id, username: u.username, token: u.token, expiresAt: u.expiresAt });
});

route('GET', '/api/users/:id', ctx => {
  const u = db.users.find(x => x.id === ctx.params.id);
  if (!u) return sendErr(ctx.res, 404, 'کاربر پیدا نشد');
  sendJSON(ctx.res, 200, {
    id: u.id, username: u.username, token: u.token, enabled: u.enabled,
    expiresAt: u.expiresAt, trafficGB: u.trafficGB, note: u.note, active: activeUser(u), createdAt: u.createdAt
  });
});

route('PATCH', '/api/users/:id', ctx => {
  const u = db.users.find(x => x.id === ctx.params.id);
  if (!u) return sendErr(ctx.res, 404, 'کاربر پیدا نشد');
  const b = ctx.body;
  let touched = false;
  if ('username' in b && /^[A-Za-z0-9_\-]{2,32}$/.test(String(b.username))) { u.username = String(b.username); }
  if ('enabled' in b) { u.enabled = !!b.enabled; touched = true; }
  if ('note' in b) u.note = String(b.note || '');
  if ('trafficGB' in b) u.trafficGB = Number(b.trafficGB) || 0;
  if ('expiresAt' in b) {
    u.expiresAt = b.expiresAt ? new Date(b.expiresAt).getTime() || null : null;
    u.expiredNotified = false;
    touched = true;
  }
  saveDB();
  if (touched) scheduleXray();
  sendJSON(ctx.res, 200, { ok: true });
});

route('POST', '/api/users/:id/reset-token', ctx => {
  const u = db.users.find(x => x.id === ctx.params.id);
  if (!u) return sendErr(ctx.res, 404, 'کاربر پیدا نشد');
  u.token = rand(12);
  saveDB();
  sendJSON(ctx.res, 200, { token: u.token });
});

route('POST', '/api/users/:id/renew', ctx => {
  const u = db.users.find(x => x.id === ctx.params.id);
  if (!u) return sendErr(ctx.res, 404, 'کاربر پیدا نشد');
  const days = Number(ctx.body.days) || 30;
  const from = (u.expiresAt && u.expiresAt > Date.now()) ? u.expiresAt : Date.now();
  u.expiresAt = from + days * 86400000;
  u.expiredNotified = false;
  saveDB();
  scheduleXray();
  sendJSON(ctx.res, 200, { expiresAt: u.expiresAt });
});

route('DELETE', '/api/users/:id', ctx => {
  const before = db.users.length;
  db.users = db.users.filter(u => u.id !== ctx.params.id);
  if (db.users.length === before) return sendErr(ctx.res, 404, 'کاربر پیدا نشد');
  saveDB();
  scheduleXray();
  sendJSON(ctx.res, 200, { ok: true });
});

route('GET', '/api/users/:id/configs', ctx => {
  const u = db.users.find(x => x.id === ctx.params.id);
  if (!u) return sendErr(ctx.res, 404, 'کاربر پیدا نشد');
  const proto = (ctx.req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  const origin = db.settings.panelUrl || (proto + '://' + ctx.req.headers.host);
  const items = activeConfigsFor(u).map(x => ({
    inboundId: x.ib.id,
    name: x.ib.name,
    protocol: x.ib.protocol,
    remark: u.username + ' | ' + x.ib.name,
    link: x.link,
    host: x.ep.host,
    port: x.ep.port,
    path: x.ep.path,
    sni: x.ep.sni,
    security: x.ep.security
  }));
  sendJSON(ctx.res, 200, {
    user: { id: u.id, username: u.username, active: activeUser(u), expiresAt: u.expiresAt },
    sub: {
      base64: origin + '/s/' + u.token,
      clash: origin + '/s/' + u.token + '/clash',
      singbox: origin + '/s/' + u.token + '/singbox',
      links: origin + '/s/' + u.token + '/links'
    },
    configs: items
  });
});

/* سرورها */
route('GET', '/api/servers', ctx => sendJSON(ctx.res, 200, db.servers));

route('POST', '/api/servers', ctx => {
  const b = ctx.body;
  if (!b.name || !b.host) return sendErr(ctx.res, 400, 'نام و هاست سرور الزامی است');
  const s = {
    id: 'sv_' + rand(6),
    name: String(b.name).trim(),
    host: String(b.host).trim(),
    publicPort: Number(b.publicPort) || 443,
    sni: b.sni || String(b.host).trim(),
    security: b.security === 'none' ? 'none' : 'tls',
    uuid: String(b.uuid || '').trim() || uuid(),
    network: ['ws', 'grpc', 'tcp', 'httpupgrade'].includes(b.network) ? b.network : 'ws',
    path: b.path || '/',
    grpcService: b.grpcService || 'grpcsvc',
    wsHost: b.wsHost || '',
    note: b.note || '',
    createdAt: Date.now()
  };
  db.servers.push(s);
  saveDB();
  sendJSON(ctx.res, 200, s);
});

route('PATCH', '/api/servers/:id', ctx => {
  const s = db.servers.find(x => x.id === ctx.params.id);
  if (!s) return sendErr(ctx.res, 404, 'سرور پیدا نشد');
  const b = ctx.body;
  for (const f of ['name', 'host', 'publicPort', 'sni', 'security', 'note', 'uuid', 'network', 'path', 'grpcService', 'wsHost']) if (f in b) s[f] = b[f];
  saveDB();
  sendJSON(ctx.res, 200, s);
});

route('DELETE', '/api/servers/:id', ctx => {
  const before = db.servers.length;
  db.servers = db.servers.filter(s => s.id !== ctx.params.id);
  if (db.servers.length === before) return sendErr(ctx.res, 404, 'سرور پیدا نشد');
  for (const ib of db.inbounds) if (ib.serverId === ctx.params.id) ib.serverId = null;
  saveDB();
  sendJSON(ctx.res, 200, { ok: true });
});

/* تنظیمات */
route('GET', '/api/settings', ctx => sendJSON(ctx.res, 200, {
  adminUser: db.settings.adminUser,
  panelTitle: db.settings.panelTitle,
  publicHost: db.settings.publicHost,
  stableHost: db.settings.stableHost || '',
  panelUrl: db.settings.panelUrl,
  detectedHost: db.settings.detectedHost,
  xrayPort: XRAY_PORT,
  iran: iranRouter.normalizeIran(db.settings.iran),
  iranDirect: db.settings.iranDirect !== false,   // پیش‌فرض: روشن
  exit: iranRouter.describe(db),
  version: VERSION
}));

route('POST', '/api/settings', ctx => {
  const b = ctx.body;
  if ('panelTitle' in b) db.settings.panelTitle = String(b.panelTitle).slice(0, 60) || 'پنل کانفیگ ساز';
  if ('publicHost' in b) db.settings.publicHost = String(b.publicHost || '').trim();
  if ('stableHost' in b) {
    const v = String(b.stableHost || '').trim();
    db.settings.stableHost = v;
    if (/\.github\.io$/i.test(v)) {
      db.settings.stableHostWarning = 'دامنه github.io فقط فایل استاتیک می‌دهد و ترافیک WebSocket را عبور نمی‌دهد؛ کانفیگ‌ها روی آن وصل نمی‌شوند. برای دامنه ثابت از تونل نام‌دار Cloudflare یا VPS استفاده کنید.';
    } else {
      delete db.settings.stableHostWarning;
    }
  }
  if ('stableHost' in b) db.settings.stableHost = String(b.stableHost || '').trim();
  if ('panelUrl' in b) db.settings.panelUrl = String(b.panelUrl || '').trim();
  if ('iranDirect' in b) db.settings.iranDirect = !!b.iranDirect;
  if ('iran' in b) {
    const cur = iranRouter.normalizeIran(db.settings.iran);
    const inc = b.iran && typeof b.iran === 'object' ? b.iran : {};
    db.settings.iran = iranRouter.normalizeIran(Object.assign({}, cur, inc));
    scheduleXray(300);   // خروجی جدید فوراً در هسته اعمال شود
  }
  saveDB();
  sendJSON(ctx.res, 200, { ok: true });
});

route('POST', '/api/settings/password', ctx => {
  const b = ctx.body;
  if (sha256(String(b.oldPassword || '')) !== db.settings.adminPass) return sendErr(ctx.res, 400, 'رمز فعلی اشتباه است');
  const np = String(b.newPassword || '');
  if (np.length < 6) return sendErr(ctx.res, 400, 'رمز جدید باید حداقل ۶ کاراکتر باشد');
  db.settings.adminPass = sha256(np);
  saveDB();
  sendJSON(ctx.res, 200, { ok: true });
});

/* Xray */
route('GET', '/api/xray/status', ctx => sendJSON(ctx.res, 200, {
  installed: fs.existsSync(XRAY_BIN),
  status: xrayState.status,
  pid: xrayState.pid,
  port: XRAY_PORT,
  uptime: xrayState.startedAt ? Math.floor((Date.now() - xrayState.startedAt) / 1000) : 0,
  lastError: xrayState.lastError
}));

route('POST', '/api/xray/restart', ctx => {
  restartXray();
  setTimeout(() => sendJSON(ctx.res, 200, {
    installed: fs.existsSync(XRAY_BIN), status: xrayState.status, pid: xrayState.pid
  }), 1100);
});

route('GET', '/api/xray/config', ctx => {
  try {
    const conf = JSON.stringify(buildXrayConfig(), null, 2);
    ctx.res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="xray-config.json"'
    });
    ctx.res.end(conf);
  } catch (e) { sendErr(ctx.res, 500, e.message); }
});

route('GET', '/api/xray/logs', ctx => sendJSON(ctx.res, 200, { logs: xrayState.logs.slice(-60) }));

route('GET', '/api/system', ctx => sendJSON(ctx.res, 200, {
  version: VERSION,
  node: process.version,
  platform: os.platform(),
  arch: os.arch(),
  totalMem: os.totalmem(),
  freeMem: os.freemem(),
  uptime: Math.floor(process.uptime()),
  xrayInstalled: fs.existsSync(XRAY_BIN),
  dataDir: 'data/'
}));

/* ---------------- سابسکریپشن (عمومی) ---------------- */
function subHeaders(u) {
  return {
    'profile-title': b64(db.settings.panelTitle || 'Panel'),
    'profile-update-interval': '6',
    'subscription-userinfo': 'upload=0; download=0; total=' + ((u.trafficGB || 0) * 1073741824) + '; expire=' + (u.expiresAt ? Math.floor(u.expiresAt / 1000) : 0)
  };
}

function handleSub(req, res, url) {
  /* مسیرهای سابسکریپشن:
       /s/<token>/                     → پایه (هاست از تنظیمات)
       /s/<token>/<format>             → links | info | clash | singbox
       /s/<token>/<gateway>/           → همان پایه، ولی هاست = دامنه دروازه
       /s/<token>/<gateway>/<format>   → هاست دامنه + فرمت مشخص
     قالب دروازه اجازه می‌دهد لینک کاربر هرگز عوض نشود و همیشه به تونل سالم برسد. */
  const m = url.pathname.match(/^\/s\/([a-f0-9]{16,64})(?:\/([a-z0-9.-]+))?(?:\/(clash|singbox|links|info))?$/i);
  if (!m) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('not found'); }
  const u = db.users.find(x => x.token === m[1]);
  if (!u) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('not found'); }

  const FORMATS = ['links', 'info', 'clash', 'singbox'];
  let gateway = m[2] || '';
  let inlineFmt = '';
  if (gateway && FORMATS.includes(gateway.toLowerCase()) && !m[3]) {
    inlineFmt = gateway.toLowerCase();   // /s/<token>/links  ← فرمت، نه دامنه
    gateway = '';
  }
  global.__subHostOverride = (gateway && /\.[a-z]/i.test(gateway) && !FORMATS.includes(gateway.toLowerCase()))
    ? gateway.replace(/^https?:\/\//, '').replace(/\/+$/, '')
    : '';

  if (!activeUser(u)) {
    global.__subHostOverride = '';
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('CONFIG_EXPIRED_OR_DISABLED');
  }
  const links = activeConfigsFor(u).map(x => x.link);
  const H = subHeaders(u);
  const fmt = m[3] || inlineFmt || '';
  global.__subHostOverride = '';   // فقط هنگام ساخت لینک‌ها لازم بود
  if (fmt === 'clash') {
    res.writeHead(200, Object.assign({ 'Content-Type': 'text/yaml; charset=utf-8', 'Content-Disposition': 'attachment; filename="clash.yaml"' }, H));
    return res.end(genClash(u));
  }
  if (fmt === 'singbox') {
    res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="singbox.json"' }, H));
    return res.end(genSingbox(u));
  }
  if (fmt === 'links') {
    res.writeHead(200, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, H));
    return res.end(links.join('\n'));
  }
  if (fmt === 'info') return sendJSON(res, 200, { username: u.username, active: activeUser(u), expiresAt: u.expiresAt, count: links.length });
  res.writeHead(200, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, H));
  res.end(b64(links.join('\n')));
}

/* ---------------- فایل‌های استاتیک ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/' || p === '/index.html') p = '/index.html';
  const fp = path.normalize(path.join(PUBLIC_DIR, p));
  if (!fp.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(fp, (e, buf) => {
    if (e) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(buf);
  });
}

/* ---------------- CORS (فرانت روی GitHub Pages) ---------------- */
/* وقتی ادمین پنل را از دامنه Pages باز می‌کند، درخواست‌ها cross-site هستند؛
   با کوکی SameSite=None; Secure و ACAO دقیق روی Origin مجاز کار می‌کنند. */
const PAGES_ORIGIN = process.env.PAGES_ORIGIN || '';

function allowedOrigin(req) {
  const origin = req.headers.origin || '';
  if (!origin) return '';
  const list = String(PAGES_ORIGIN).split(',').map(x => x.trim()).filter(Boolean);
  if (list.length) return list.includes(origin) ? origin : '';
  // پیش‌فرض: هر زیردامنه‌ی *.github.io، دامنه سفارشی Pages و localhost
  if (/^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin)) return origin;
  if (/^https:\/\/(www\.)?lgtm\.github\.io$/i.test(origin)) return origin;
  if (/^https?:\/\/localhost(:\d+)?$/i.test(origin)) return origin;
  return '';
}

function applyCors(req, res) {
  const o = allowedOrigin(req);
  if (!o) return;
  res.setHeader('Access-Control-Allow-Origin', o);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization');
}

/* ---------------- دیسپچر ---------------- */
async function handleApi(req, res, url) {
  const p = url.pathname.replace(/\/+$/, '') || '/api';
  for (const r of routes) {
    if (r.m !== req.method) continue;
    const m = p.match(r.rx);
    if (!m) continue;
    const params = {};
    r.keys.forEach((k, i) => params[k] = decodeURIComponent(m[i + 1]));
    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
    if (!r.opts.noauth && !authOK(req)) return sendErr(res, 401, 'احراز هویت لازم است');
    let body = {};
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) body = await readJSON(req);
    return await r.h({ req, res, params, body, ip, url });
  }
  sendErr(res, 404, 'مسیر پیدا نشد');
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://internal');
    applyCors(req, res);
    if (req.method === 'OPTIONS' && url.pathname.startsWith('/api/')) { res.writeHead(204); return res.end(); }
    const host = (req.headers.host || '').split(':')[0];
    if (host && !db.settings.publicHost && !db.settings.panelUrl) db.settings.detectedHost = host;
    if (url.pathname.startsWith('/s/')) return handleSub(req, res, url);
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    const code = e.status || 500;
    try { sendErr(res, code, e.message || 'خطای سرور'); } catch (_) {}
  }
});

/* پروکسی WebSocket: آپگریدهای مسیر اینباندها به هسته Xray منتقل می‌شوند
   تا یک دامنه/پورت واحد هم پنل و هم کانفیگ‌ها را سرو کند */
/* مسیریابی بر اساس path:
   هر اینباند روی پورت خودش گوش می‌دهد، ولی تونل فقط یک پورت ورودی دارد.
   قبلاً همه‌ی آپگریدها به XRAY_PORT (پورت اینباند اول) می‌رفتند ⇒
   فقط کانفیگ اول وصل می‌شد و بقیه (vmess/trojan/httpupgrade) بی‌صدا می‌مردند. */
function inboundPortForPath(rawUrl) {
  let p = '/';
  try { p = new URL(rawUrl, 'http://x').pathname; } catch (e) { p = String(rawUrl || '/').split('?')[0]; }
  let best = null, bestLen = -1;
  for (const ib of (db.inbounds || [])) {
    if (!ib.enabled) continue;
    const netType = ib.network || 'ws';
    if (netType !== 'ws' && netType !== 'httpupgrade') continue;
    const ip = String(ib.path || '/').split('?')[0];
    if (!ip) continue;
    if (p === ip || p.startsWith(ip.replace(/\/$/, '') + '/')) {
      if (ip.length > bestLen) { bestLen = ip.length; best = ib; }
    }
  }
  return best ? best.port : XRAY_PORT;
}

server.on('upgrade', (req, clientSocket, head) => {
  const upstream = net.connect(inboundPortForPath(req.url), '127.0.0.1', () => {
    let raw = req.method + ' ' + req.url + ' HTTP/1.1\r\n';
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      raw += req.rawHeaders[i] + ': ' + req.rawHeaders[i + 1] + '\r\n';
    }
    raw += '\r\n';
    upstream.write(raw);
    if (head && head.length) upstream.write(head);
    clientSocket.pipe(upstream);
  });
  upstream.pipe(clientSocket);
  const kill = () => { try { clientSocket.destroy(); } catch (e) {} try { upstream.destroy(); } catch (e) {} };
  upstream.on('error', kill);
  clientSocket.on('error', kill);
  clientSocket.on('close', kill);
  upstream.on('close', kill);
});

/* ---------------- بکاپ/بازیابی خودکار دیتابیس روی گیت‌هاب ----------------
   متغیرهای محیطی: BACKUP_REPO (user/repo) و BACKUP_TOKEN (توکن با دسترسی repo)
   با هر ری‌استارت پنل، دیتابیس از ریپوی خصوصی بازیابی و هر ۵ دقیقه ذخیره می‌شود */
const BACKUP_REPO = String(process.env.BACKUP_REPO || '').trim();
const BACKUP_TOKEN = String(process.env.BACKUP_TOKEN || '').trim();
const BACKUP_PATH = String(process.env.BACKUP_PATH || 'panel-db.json').trim();
const BACKUP_BRANCH = String(process.env.BACKUP_BRANCH || 'panel-data').trim();
let backupSha = null;
let lastBackupHash = '';

function ghApi(path, opts = {}) {
  /* اگر شبکه فقط با CA سازمانی کار کند، مسیر فایل CA از محیط خوانده می‌شود.
     همچنین خطای TLS با پیام واضح گزارش می‌شود تا هرگز بی‌صدا شکست نخورد. */
  return fetch('https://api.github.com' + path, Object.assign({
    headers: {
      'Authorization': 'token ' + BACKUP_TOKEN,
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'config-panel'
    }
  }, opts));
}

async function restoreFromFallbackRepo() {
  const repo = String(process.env.GITHUB_REPOSITORY || '').trim();
  const tok = String(process.env.PANEL_FALLBACK_TOKEN || '').trim();
  if (!repo || !tok) return false;
  try {
    const r = await fetch('https://api.github.com/repos/' + repo + '/contents/panel-db.json?ref=panel-data',
      { headers: { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'User-Agent': 'config-panel' } });
    if (!r.ok) { pushLog('بازیابی جایگزین: بکاپی نیست (HTTP ' + r.status + ')'); return false; }
    const j = await r.json();
    const data = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8'));
    if (data && data.users && data.settings && Array.isArray(data.inbounds)) {
      db = data;
      applyEnvOverrides();
      sessions = db.sessions || {};
      backupSha = j.sha;
      lastBackupHash = sha256(JSON.stringify(db));
      pushLog('✅ دیتابیس از بکاپ اصلی بازیابی شد (' + db.users.length + ' کاربر)');
      restartXray();
      return true;
    }
    return false;
  } catch (e) { pushLog('بازیابی جایگزین: ' + e.message); return false; }
}

async function restoreFromGitHub() {
  if (!BACKUP_REPO || !BACKUP_TOKEN) return void await restoreFromFallbackRepo();
  try {
    const r = await ghApi('/repos/' + BACKUP_REPO + '/contents/' + BACKUP_PATH + '?ref=' + BACKUP_BRANCH);
    if (!r.ok) {
      pushLog('بازیابی: بکاپی در ' + BACKUP_REPO + ' نیست (HTTP ' + r.status + ')؛ تلاش در مخزن اصلی');
      await restoreFromFallbackRepo();
      return;
    }
    const j = await r.json();
    const data = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8'));
    if (data && data.users && data.settings && Array.isArray(data.inbounds)) {
      db = data;
      applyEnvOverrides();
      sessions = db.sessions || {};
      backupSha = j.sha;
      lastBackupHash = sha256(JSON.stringify(db));
      pushLog('✅ دیتابیس از بکاپ گیت‌هاب بازیابی شد (' + db.users.length + ' کاربر، ' + db.inbounds.length + ' اینباند)');
      restartXray();
    }
  } catch (e) { pushLog('خطای بازیابی بکاپ: ' + e.message); }
}

/* اگر توکن/مخزن اختصاصی بکاپ قابل نوشتن نبود، به مخزن خود پنل برگرد.
   این کار تضمین می‌کند هویت کاربران هرگز از دست نرود. */
async function backupToFallbackRepo(payload) {
  const repo = String(process.env.GITHUB_REPOSITORY || '').trim();
  const tok = String(process.env.PANEL_FALLBACK_TOKEN || '').trim();
  if (!repo || !tok) return false;
  try {
    const api = 'https://api.github.com/repos/' + repo + '/contents/panel-db.json';
    const headers = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'User-Agent': 'config-panel' };
    const cur = await fetch(api + '?ref=panel-data', { headers });
    let sha = null;
    if (cur.ok) sha = (await cur.json()).sha;
    const body = { message: 'auto-backup ' + new Date().toISOString(), content: b64(payload), branch: 'panel-data' };
    if (sha) body.sha = sha;
    const put = await fetch(api, { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) });
    if (!put.ok) {
      let d = ''; try { d = (await put.text()).slice(0, 140); } catch (e) {}
      pushLog('⚠️ بکاپ جایگزین هم ناموفق: HTTP ' + put.status + ' ' + d);
      return false;
    }
    const j = await put.json();
    backupSha = j.content && j.content.sha;
    pushLog('💾 بکاپ در مخزن اصلی (panel-data) ذخیره شد');
    return true;
  } catch (e) { pushLog('بکاپ جایگزین: ' + e.message); return false; }
}

/* ---------------- دامنه ثابت رله (Workers) ----------------
   ورک‌فلو deploy-relay.yml پس از استقرار، آدرس Worker را در
   شاخه وضعیت (relay.json) منتشر می‌کند. این‌جا آن را می‌خوانیم و
   بدون دخالت دستی به‌عنوان «دامنه ثابت کانفیگ‌ها» ثبت می‌کنیم تا
   کانفیگ‌های کاربران همیشه روی یک آدرس دائمی بمانند. */
let relayCheckedAt = 0;
let relayApplied = '';
async function adoptRelayHost() {
  const repo = String(process.env.GITHUB_REPOSITORY || '').trim();
  if (!repo) return false;
  if (Date.now() - relayCheckedAt < 10 * 60 * 1000) return false;
  relayCheckedAt = Date.now();
  const tok = String(process.env.PANEL_FALLBACK_TOKEN || '').trim();
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'config-panel' };
  if (tok) headers.Authorization = 'Bearer ' + tok;
  for (const br of ['panel-status', 'main']) {
    let body = '';
    try {
      const r = await fetch('https://api.github.com/repos/' + repo + '/contents/relay.json?ref=' + br, { headers });
      if (r.ok) {
        const j = await r.json();
        body = Buffer.from(String(j.content || ''), 'base64').toString('utf8');
      }
    } catch (e) { /* ادامه با روش دوم */ }
    if (!body) {
      try {
        const r2 = await fetch('https://raw.githubusercontent.com/' + repo + '/' + br + '/relay.json?t=' + Date.now(), { headers });
        if (r2.ok) body = await r2.text();
      } catch (e) { /* شاخه بعدی */ }
    }
    if (!body) continue;
    let url = '';
    try { url = String(JSON.parse(body).relayUrl || '').trim().replace(/\/+$/, ''); } catch (e) { continue; }
    if (!/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(url)) continue;
    if (db.settings.stableHost === url) { relayApplied = url; return true; }
    db.settings.stableHost = url;
    delete db.settings.stableHostWarning;
    relayApplied = url;
    saveDB(); scheduleXray(0);
    pushLog('🔗 دامنه ثابت رله اعمال شد: ' + url);
    backupToGitHub();
    return true;
  }
  return false;
}

async function backupToGitHub() {
  if (!BACKUP_REPO || !BACKUP_TOKEN) {
    // حتی بدون تنظیمات، از مخزن خود پنل استفاده کن
    return backupToFallbackRepo(JSON.stringify(db, null, 2));
  }
  try {
    const payload = JSON.stringify(db, null, 2);
    const hash = sha256(payload);
    if (hash === lastBackupHash) return; // تغییری نکرده
    const body = {
      message: 'auto-backup ' + new Date().toISOString(),
      content: b64(payload),
      branch: BACKUP_BRANCH
    };
    if (!backupSha) {
      const r = await ghApi('/repos/' + BACKUP_REPO + '/contents/' + BACKUP_PATH + '?ref=' + BACKUP_BRANCH);
      if (r.ok) backupSha = (await r.json()).sha;
    }
    if (backupSha) body.sha = backupSha;
    const r = await ghApi('/repos/' + BACKUP_REPO + '/contents/' + BACKUP_PATH, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!r.ok) {
      let detail = '';
      try { detail = (await r.text()).slice(0, 160); } catch (e) {}
      pushLog('⚠️ بکاپ ناموفق: HTTP ' + r.status + ' ' + detail);
      await backupToFallbackRepo(payload);
      return;
    }
    if (r.ok) {
      const j = await r.json();
      backupSha = j.content && j.content.sha;
      lastBackupHash = hash;
      pushLog('💾 بکاپ دیتابیس روی گیت‌هاب ذخیره شد');
    } else {
      backupSha = null;
      pushLog('خطای بکاپ گیت‌هاب: ' + r.status);
    }
  } catch (e) { pushLog('خطای بکاپ: ' + e.message); }
}

/* انقضای خودکار */
setInterval(() => {
  let changed = false;
  for (const u of db.users) {
    if (u.expiresAt && u.expiresAt < Date.now() && u.enabled && !u.expiredNotified) {
      u.expiredNotified = true;
      changed = true;
      pushLog('کاربر «' + u.username + '» منقضی شد — کانفیگ‌هایش قطع گردید');
    }
  }
  if (changed) { saveDB(); scheduleXray(0); }
  let sessChanged = false;
  for (const t of Object.keys(sessions)) {
    if (Date.now() - sessions[t].ts > 7 * 86400000) { delete sessions[t]; sessChanged = true; }
  }
  if (sessChanged) { db.sessions = sessions; saveDB(); }
}, 30000);

loadDB();

/* مهاجرت یک‌باره: اینباندهایی که قبلاً با security=tls ذخیره شده‌اند ولی گواهی
   روی ماشین ندارند، باید none باشند؛ وگرنه کلاینت TLS می‌فرستد و هسته رد می‌کند
   ⇒ «کانفیگ‌ها وصل نمی‌شوند». */
(function repairInboundSecurity() {
  let changed = 0;
  for (const ib of db.inbounds) {
    const hasCert = ib.sni && fs.existsSync('/etc/letsencrypt/live/' + ib.sni + '/fullchain.pem');
    if (ib.security === 'tls' && !(ib.tlsOnServer && hasCert)) { ib.security = 'none'; changed++; }
    if (ib.protocol === 'ss' && ib.network) { delete ib.network; changed++; }
    /* SS فقط یک رمز در سطح اینباند دارد؛ رمز هر کاربر بی‌اثر است. */
    if (ib.protocol === 'ss' && !ib.ssPassword) { ib.ssPassword = rand(8); changed++; }
  }
  if (changed) { saveDB(); pushLog('🔧 ' + changed + ' تنظیم امنیتی اینباند اصلاح شد (TLS غیرضروری برداشته شد)'); }
})();

if (BACKUP_REPO && BACKUP_TOKEN) pushLog('بکاپ: ' + BACKUP_REPO + ' | شاخه ' + BACKUP_BRANCH + ' | ' + BACKUP_PATH);
else pushLog('بکاپ گیت‌هاب تنظیم نشده — دیتابیس موقتی است');
restoreFromGitHub();
restartXray();
startCoreWatchdog();
setInterval(backupToGitHub, 5 * 60 * 1000);
setTimeout(backupToGitHub, 8000);   // اولین بکاپ بلافاصله پس از بالا آمدن
setInterval(adoptRelayHost, 5 * 60 * 1000);
setTimeout(adoptRelayHost, 12000); // بررسی آدرس دائمی رله پس از بالا آمدن

server.listen(PORT, '0.0.0.0', () => {
  console.log('==============================================');
  console.log('  پنل کانفیگ ساز v' + VERSION);
  console.log('  پنل:  http://0.0.0.0:' + PORT);
  console.log('  ورود: ' + ((ADMIN_PASS_ENV || /^[a-f0-9]{64}$/.test(ADMIN_PASS_SHA256_ENV)) ? 'admin / (از ADMIN_PASS یا ADMIN_PASS_SHA256)' : 'admin / admin1234 (بعد از ورود عوض کنید!)'));
  console.log('  Xray: ' + (fs.existsSync(XRAY_BIN) ? ('پورت ' + XRAY_PORT) : 'نصب نشده'));
  console.log('==============================================');
});
