#!/usr/bin/env node
/* =====================================================================
   «همه‌نوع»سازی اینباندها — روی خودِ رانر و از طریق localhost اجرا می‌شود.

   برای هر اپراتور و هر نوع دستگاه، یک مسیر اتصال می‌سازد و در صورت نبود
   اضافه می‌کند (idempotent). هیچ کلید/توکنی در لاگ نمی‌نویسد.

   env: PANEL_URL (پیش‌فرض http://127.0.0.1:3000) ADMIN_USER ADMIN_PASS
===================================================================== */
const BASE = (process.env.PANEL_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const USER = process.env.ADMIN_USER || 'admin';
const PASS = process.env.ADMIN_PASS || '';

const WANTED = [
  { name: 'Main VLESS', protocol: 'vless', network: 'ws', path: '/mainws', security: 'tls', note: 'WebSocket — اکثر کلاینت‌ها' },
  { name: 'Backup VMess', protocol: 'vmess', network: 'ws', path: '/vmessws', security: 'tls', note: 'VMess برای v2rayNG قدیمی' },
  { name: 'Trojan WS', protocol: 'trojan', network: 'ws', path: '/trojanws', security: 'tls', note: 'Trojan برای شبکه‌های محدود' },
  { name: 'SS 2022', protocol: 'ss', network: 'ws', security: 'none', ssMethod: 'chacha20-ietf-poly1305', note: 'Shadowsocks — کلاینت‌های قدیمی' },
  { name: 'gRPC VLESS', protocol: 'vless', network: 'grpc', grpcService: 'grpcsvc', security: 'tls', note: 'gRPC — شبکه‌های سخت‌گیر' },
  { name: 'HTTPUpgrade VLESS', protocol: 'vless', network: 'httpupgrade', path: '/hu', security: 'tls', note: 'HTTPUpgrade — سازگار با CDN' }
];

async function j(path, opt = {}) {
  const r = await fetch(BASE + path, {
    ...opt,
    headers: { 'Content-Type': 'application/json', ...(opt.headers || {}) }
  });
  const t = await r.text();
  try { return { ok: r.ok, status: r.status, body: JSON.parse(t) }; }
  catch (e) { return { ok: r.ok, status: r.status, body: t }; }
}

(async () => {
  if (!PASS) { console.log('ADMIN_PASS تنظیم نشده؛ seed رد شد'); process.exit(0); }
  const login = await j('/api/login', { method: 'POST', body: JSON.stringify({ username: USER, password: PASS }) });
  const token = login.body && login.body.token;
  if (!token) {
    // دلیل را صریح چاپ کن تا در خلاصه اجرا دیده شود (هیچ‌وقت خودِ رمز چاپ نمی‌شود)
    console.log('⚠️ ورود ناموفق بود؛ seed اینباندها رد شد. HTTP=' + login.status +
      ' body=' + JSON.stringify(login.body).slice(0, 120) +
      ' | ADMIN_PASS=' + (PASS ? 'set(len=' + PASS.length + ')' : 'EMPTY'));
    process.exit(0);
  }
  const H = { Authorization: 'Bearer ' + token };

  const cur = await j('/api/inbounds', { headers: H });
  const list = Array.isArray(cur.body) ? cur.body : [];
  const have = new Set(list.map(i => i.name));
  let added = 0;
  for (const w of WANTED) {
    if (have.has(w.name)) continue;
    const r = await j('/api/inbounds', { method: 'POST', headers: H, body: JSON.stringify(w) });
    if (r.ok && r.body && r.body.id) { added++; console.log('➕ اینباند اضافه شد: ' + w.name + ' (' + w.protocol + '/' + w.network + ')'); }
    else console.log('⚠️ افزودن ' + w.name + ' ناموفق: ' + JSON.stringify(r.body).slice(0, 120));
  }
  const after = await j('/api/inbounds', { headers: H });
  const afterList = Array.isArray(after.body) ? after.body : [];
  console.log('بازبینی: ' + afterList.length + ' اینباند روی دیسک/دیتابیس ثبت شده');
  const core = await j('/api/core');
  const c = core.body || {};
  console.log('هسته: active=' + c.ok + ' status=' + c.status + ' | اینباندها=' + ((c.inbounds || []).length) + ' | جدید=' + added);
  for (const i of (c.inbounds || [])) console.log('   ' + i.protocol.padEnd(7) + i.network.padEnd(12) + i.name + ' users=' + i.users);
  process.exit(0);
})();
