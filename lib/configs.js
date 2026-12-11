'use strict';
/* =====================================================================
   هسته‌ی ساخت کانفیگ — مشترک بین سرور زنده (server.js) و سازنده‌ی
   نسخه‌ی استاتیک GitHub (scripts/build-github-backend.mjs).
   هیچ وابستگی خارجی ندارد؛ فقط Node خالص.
   همه‌ی توابع یک شیء state می‌گیرند: { db, subHostOverride } تا خروجی
   همیشه دقیقاً یکسان باشد، چه از سرور زنده و چه از فایل‌های منتشرشده.
===================================================================== */

function transformHost(host) {
  const m = String(host || '').match(/^(\d+)-(.+)$/);
  if (m) return '8443-' + m[2];
  return String(host || '');
}

/* رزولوشن آدرس نهایی یک اینباند.
   opts.xrayPort برای سرور زنده مقدار واقعی پورت هسته را می‌دهد. */
function resolveEndpoint(db, ib, opts = {}) {
  const s = (db && db.settings) || {};
  const xrayPort = opts.xrayPort || 8443;
  const override = String(opts.subHostOverride || '').trim();
  const srv = ib.serverId ? (db.servers || []).find(x => x.id === ib.serverId) : null;
  if (srv) {
    return {
      host: srv.host,
      port: srv.publicPort || ib.publicPort || 443,
      sni: srv.sni || srv.host,
      security: srv.security || 'tls',
      path: ib.path || '/'
    };
  }
  /* نکته مهم: دامنه‌های github.io فقط فایل استاتیک می‌دهند و ترافیک
     WebSocket را عبور نمی‌دهند؛ پس هرگز به‌عنوان هاست کانفیگ استفاده نمی‌شوند.
     اگر هاست نهایی هم همان github.io باشد، به تونل زنده برمی‌گردیم. */
  const stableRaw = String(s.stableHost || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const stable = /\.github\.io$/i.test(stableRaw) ? '' : stableRaw;
  const publicHost = String(s.publicHost || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  let host = override || ib.host || stable || publicHost ||
    transformHost(s.detectedHost || '127.0.0.1');
  if (/\.github\.io$/i.test(host)) {
    // هاست استاتیک برای تونل WebSocket بی‌فایده است؛ تونل زنده را ترجیح بده.
    host = transformHost(s.detectedHost || '') || ipFallback(db) || host;
  }
  const behindTunnel = /^\d+-/.test(host); // پشت پروکسی TLS (مثل پیش‌نمایش)
  const port = behindTunnel ? 443 : (ib.publicPort || 443);
  return { host, port, sni: ib.sni || host, security: ib.security || 'tls', path: ib.path || '/' };
}

function ipFallback(db) {
  const s = (db && db.settings) || {};
  return String(s.tunnelHost || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

/* ---------------- ساخت لینک کانفیگ ---------------- */
function buildLink(u, ib, ep, secret, opts = {}) {
  const remark = encodeURIComponent(u.username + ' | ' + ib.name);
  const isTLS = ep.security === 'tls';
  const p = ep.path || '/';
  const port = ep.port || opts.xrayPort || 8443;
  if (ib.protocol === 'vless') {
    return 'vless://' + secret + '@' + ep.host + ':' + port +
      '?encryption=none&security=' + (isTLS ? 'tls' : 'none') +
      '&sni=' + encodeURIComponent(ep.sni) + '&fp=chrome&type=ws&host=' +
      encodeURIComponent(ep.host) + '&path=' + encodeURIComponent(p) + '#' + remark;
  }
  if (ib.protocol === 'vmess') {
    const j = {
      v: '2', ps: u.username + ' | ' + ib.name, add: ep.host, port: String(port),
      id: secret, aid: '0', scy: 'auto', net: 'ws', type: 'none',
      host: ep.host, path: p, tls: isTLS ? 'tls' : '', sni: ep.sni
    };
    return 'vmess://' + Buffer.from(JSON.stringify(j), 'utf8').toString('base64');
  }
  if (ib.protocol === 'trojan') {
    return 'trojan://' + secret + '@' + ep.host + ':' + port +
      '?security=' + (isTLS ? 'tls' : 'none') + '&sni=' + encodeURIComponent(ep.sni) +
      '&type=ws&host=' + encodeURIComponent(ep.host) + '&path=' + encodeURIComponent(p) + '#' + remark;
  }
  if (ib.protocol === 'ss') {
    const cred = Buffer.from('chacha20-ietf-poly1305:' + secret, 'utf8').toString('base64');
    return 'ss://' + cred + '@' + ep.host + ':' + port + '#' + remark;
  }
  return '';
}

function activeConfigsFor(db, u, opts = {}) {
  const out = [];
  if (!u || !Array.isArray(u.configs)) return out;
  for (const ib of (db.inbounds || [])) {
    if (!ib.enabled) continue;
    const c = u.configs.find(c => c.inboundId === ib.id);
    if (!c || !c.enabled) continue;
    const ep = resolveEndpoint(db, ib, opts);
    out.push({ ib, ep, secret: c.secret, link: buildLink(u, ib, ep, c.secret, opts) });
  }
  return out;
}

/* ---------------- خروجی Clash ---------------- */
const yq = v => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
function yamlObj(o) {
  return '{ ' + Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => {
      if (typeof v === 'boolean' || typeof v === 'number') return k + ': ' + v;
      if (typeof v === 'object') return k + ': ' + yamlObj(v);
      return k + ': ' + yq(v);
    }).join(', ') + ' }';
}

function genClash(db, u, opts = {}) {
  const items = activeConfigsFor(db, u, opts);
  const proxies = [];
  const names = [];
  for (const { ib, ep, secret } of items) {
    const name = u.username + ' | ' + ib.name;
    names.push(name);
    const tls = ep.security === 'tls';
    const base = { name, server: ep.host, port: ep.port, udp: true };
    if (ib.protocol === 'ss') {
      proxies.push(Object.assign(base, { type: 'ss', cipher: 'chacha20-ietf-poly1305', password: secret }));
      continue;
    }
    const ws = { path: ep.path, headers: { Host: ep.host } };
    if (ib.protocol === 'vless') proxies.push(Object.assign(base, {
      type: 'vless', uuid: secret, tls, servername: tls ? ep.sni : undefined,
      network: 'ws', 'ws-opts': ws, 'client-fingerprint': 'chrome'
    }));
    if (ib.protocol === 'vmess') proxies.push(Object.assign(base, {
      type: 'vmess', uuid: secret, alterId: 0, cipher: 'auto', tls,
      servername: tls ? ep.sni : undefined, network: 'ws', 'ws-opts': ws
    }));
    if (ib.protocol === 'trojan') proxies.push(Object.assign(base, {
      type: 'trojan', password: secret, sni: tls ? ep.sni : undefined,
      tls, network: 'ws', 'ws-opts': ws
    }));
  }
  const lines = [
    'port: 7890', 'socks-port: 7891', 'allow-lan: false', 'mode: rule', 'log-level: info',
    'proxies:'
  ];
  for (const p of proxies) lines.push('  - ' + yamlObj(p));
  lines.push('proxy-groups:', '  - name: PROXY', '    type: select', '    proxies:');
  for (const n of names) lines.push('      - ' + yq(n));
  lines.push('rules:', '  - MATCH,PROXY');
  return lines.join('\n') + '\n';
}

/* ---------------- خروجی sing-box ---------------- */
function genSingbox(db, u, opts = {}) {
  const items = activeConfigsFor(db, u, opts);
  const outbounds = [];
  const names = [];
  for (const { ib, ep, secret } of items) {
    const name = u.username + ' | ' + ib.name;
    names.push(name);
    const tls = ep.security === 'tls';
    const ob = {
      tag: name,
      type: ib.protocol === 'ss' ? 'shadowsocks' : ib.protocol,
      server: ep.host,
      server_port: ep.port
    };
    if (ib.protocol === 'ss') { ob.method = 'chacha20-ietf-poly1305'; ob.password = secret; }
    if (ib.protocol === 'vless') ob.uuid = secret;
    if (ib.protocol === 'vmess') { ob.uuid = secret; ob.alter_id = 0; ob.security = 'auto'; }
    if (ib.protocol === 'trojan') ob.password = secret;
    if (ib.protocol !== 'ss') {
      if (tls) ob.tls = { enabled: true, server_name: ep.sni, insecure: false };
      ob.transport = { type: 'ws', path: ep.path, headers: { Host: ep.host } };
    }
    outbounds.push(ob);
  }
  return JSON.stringify({
    log: { level: 'info' },
    dns: { servers: ['1.1.1.1', '8.8.8.8'] },
    outbounds: [
      { type: 'selector', tag: 'PROXY', outbounds: names.length ? names : ['direct'] },
      ...outbounds,
      { type: 'direct', tag: 'direct' }
    ],
    route: { final: 'PROXY', auto_detect_interface: true }
  }, null, 2);
}

module.exports = {
  transformHost, resolveEndpoint, buildLink, activeConfigsFor,
  genClash, genSingbox, yamlObj, yq
};
