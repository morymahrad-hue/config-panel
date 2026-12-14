'use strict';
/* =====================================================================
   هسته‌ی ساخت کانفیگ — مشترک بین سرور زنده (server.js) و سازنده‌ی
   نسخه‌ی استاتیک GitHub (scripts/build-github-backend.mjs).
   هیچ وابستگی خارجی ندارد؛ فقط Node خالص.
   همه‌ی توابع یک شیء state می‌گیرند: { db, subHostOverride } تا خروجی
   همیشه دقیقاً یکسان باشد، چه از سرور زنده و چه از فایل‌های منتشرشده.
===================================================================== */

/* پروتکل‌های اینباند پشتیبانی‌شده + گزینه‌های ظاهری آن‌ها */
const PROTOCOLS = ['vless', 'vmess', 'trojan', 'ss'];
const SS_METHODS = ['chacha20-ietf-poly1305', 'aes-256-gcm', 'aes-128-gcm', '2022-blake3-aes-128-gcm'];
const SECURITY_MODES = ['tls', 'reality', 'none'];
const NETWORKS = ['ws', 'grpc', 'tcp', 'httpupgrade'];
const FINGERPRINTS = ['chrome', 'firefox', 'safari', 'ios', 'android', 'edge', 'random'];

function ssMethod(ib) {
  const m = String((ib && ib.ssMethod) || '').trim();
  return SS_METHODS.includes(m) ? m : SS_METHODS[0];
}
function mirrorHost(ib) {
  const raw = (ib && (ib.mirrorHost || ib.host)) || '';
  const h = String(raw).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!h || /\.github\.io$/i.test(h)) return '';   // github.io ترافیک WS را عبور نمی‌دهد
  return h;
}
/* اگر اینباند «هاست آینه» (دامنه ثابت خودمان) داشته باشد، آدرس عمومی همان است
   و ترافیک از مسیر CDN/تونل به هسته می‌رسد. */
function mirrorEndpoint(ib) {
  const h = mirrorHost(ib);
  if (!h) return null;
  return { host: h, port: Number(ib.mirrorPort) || 443, sni: ib.mirrorSni || h, security: 'tls', path: ib.path || '/' };
}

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
  const mirror = mirrorEndpoint(ib);
  if (mirror) return mirror;
  const srv = ib.serverId ? (db.servers || []).find(x => x.id === ib.serverId) : null;
  if (srv) {
    return {
      host: srv.host,
      port: srv.publicPort || ib.publicPort || 443,
      sni: srv.sni || srv.host,
      security: srv.security || ib.security || 'tls',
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

/* ---------------- ساخت لینک کانفیگ ----------------
   پشتیبانی کامل: vless / vmess / trojan / ss  ×  ws / grpc / httpupgrade / tcp
   ×  tls / reality / none  (+ fingerprint برای REALITY) */
function buildLink(u, ib, ep, secret, opts = {}) {
  const remark = encodeURIComponent(u.username + ' | ' + ib.name);
  const sec = SECURITY_MODES.includes(ib.security) ? ib.security : (ep.security === 'none' ? 'none' : 'tls');
  const sniHost = ib.sni || ep.sni || ep.host;
  const fp = FINGERPRINTS.includes(ib.fingerprint) ? ib.fingerprint : 'chrome';
  const net = NETWORKS.includes(ib.network) ? ib.network : 'ws';
  const port = ep.port || opts.xrayPort || 8443;
  const p = ep.path || '/';

  const common = [];   // پارامترهای امنیتی مشترک (به ترتیب ثابت)
  if (sec === 'reality') {
    common.push('security=reality');
    common.push('sni=' + encodeURIComponent(sniHost));
    common.push('fp=' + encodeURIComponent(fp));
    common.push('pbk=' + encodeURIComponent(ib.publicKey || ''));
    if (ib.shortId) common.push('sid=' + encodeURIComponent(ib.shortId));
    common.push('spx=' + encodeURIComponent(ib.spiderX || '/'));
  } else {
    common.push('security=' + (sec === 'tls' ? 'tls' : 'none'));
    if (sec === 'tls') common.push('sni=' + encodeURIComponent(sniHost));
  }

  const hostForTransport = net === 'ws' || net === 'httpupgrade' ? (ib.wsHost || ep.host) : '';
  const tq = [];
  tq.push('type=' + net);
  if (net === 'ws' || net === 'httpupgrade') {
    tq.push('host=' + encodeURIComponent(hostForTransport));
    tq.push('path=' + encodeURIComponent(p));
  }
  if (net === 'grpc') tq.push('serviceName=' + encodeURIComponent(ib.grpcService || String(p).replace(/^\/+/, '')));
  if (net === 'tcp' && ib.tcpHeader && ib.tcpHeader.type === 'http') tq.push('headerType=http');

  if (ib.protocol === 'vless') {
    const flow = String(ib.flow || '').trim();
    if (flow && sec !== 'none') common.push('flow=' + encodeURIComponent(flow));
    return 'vless://' + secret + '@' + ep.host + ':' + port +
      '?' + ['encryption=none', ...common, ...tq].join('&') + '#' + remark;
  }
  if (ib.protocol === 'vmess') {
    const j = {
      v: '2', ps: u.username + ' | ' + ib.name, add: ep.host, port: String(port),
      id: secret, aid: '0', scy: 'auto', net,
      type: net === 'tcp' && ib.tcpHeader && ib.tcpHeader.type === 'http' ? 'http' : 'none',
      host: hostForTransport, path: p,
      tls: sec === 'tls' ? 'tls' : (sec === 'reality' ? 'reality' : ''),
      sni: sniHost, fp: sec === 'none' ? '' : fp
    };
    if (net === 'grpc') { j.path = ib.grpcService || String(p).replace(/^\/+/, ''); j.host = ''; }
    if (sec === 'reality') { j.pbk = ib.publicKey || ''; j.sid = ib.shortId || ''; j.spx = ib.spiderX || '/'; }
    return 'vmess://' + Buffer.from(JSON.stringify(j), 'utf8').toString('base64');
  }
  if (ib.protocol === 'trojan') {
    return 'trojan://' + encodeURIComponent(secret) + '@' + ep.host + ':' + port +
      '?' + [...common, ...tq].join('&') + '#' + remark;
  }
  if (ib.protocol === 'ss') {
    const method = ssMethod(ib);
    /* هسته برای Shadowsocks فقط رمز سطح اینباند را می‌پذیرد؛ اگر رمز کاربر در
       لینک بیاید رمز اشتباه است و اتصال بی‌صدا شکست می‌خورد. */
    const ssSecret = ib.ssPassword || secret;
    /* فرم استاندارد SIP002: base64url بدون padding تا لینک یک URL معتبر بماند.
       base64 معمولی کاراکترهای + و / و = دارد و کلاینت‌ها آن را نمی‌توانند تجزیه کنند. */
    const cred = Buffer.from(method + ':' + ssSecret, 'utf8').toString('base64')
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'ss://' + cred + '@' + ep.host + ':' + port + '#' + remark;
  }
  return '';
}

/* پشت تونل HTTP (لینک عمومی trycloudflare) فقط ترانسپورت‌هایی کار می‌کنند که
   از داخل WebSocket/HTTP/1.1 عبور کنند: ws و httpupgrade.
   - gRPC به HTTP/2 سرتاسری نیاز دارد و تونل آن را نمی‌دهد.
   - Shadowsocks ترانسپورت ندارد و TCP خام می‌خواهد؛ تونل TCP خام عبور نمی‌دهد.
   چنین کانفیگ‌هایی منتشر نمی‌شوند تا لینک «مرده» به کاربر نرسد.
   (روی VPS مستقیم با پورت باز، opts.allowAllTransports=true همه را معنادار می‌کند.) */
function transportTunnelable(ib, opts = {}) {
  if (opts.allowAllTransports) return true;
  if (!opts.tunnelHost) return true;              // بدون تونل، محدودیتی نیست
  if (ib.protocol === 'ss') return false;
  const net = NETWORKS.includes(ib.network) ? ib.network : 'ws';
  return net === 'ws' || net === 'httpupgrade';
}

function activeConfigsFor(db, u, opts = {}) {
  const out = [];
  if (!u || !Array.isArray(u.configs)) return out;
  for (const ib of (db.inbounds || [])) {
    if (!ib.enabled) continue;
    const c = u.configs.find(c => c.inboundId === ib.id);
    if (!c || !c.enabled) continue;
    if (!transportTunnelable(ib, opts)) continue;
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

function clashTransport(ib, ep) {
  const net = NETWORKS.includes(ib.network) ? ib.network : 'ws';
  const p = ep.path || '/';
  if (net === 'grpc') return { network: 'grpc', 'grpc-opts': { 'grpc-service-name': ib.grpcService || String(p).replace(/^\/+/, '') } };
  if (net === 'httpupgrade') return { network: 'ws', 'ws-opts': { path: p, headers: { Host: ib.wsHost || ep.host }, 'v2ray-http-upgrade': true } };
  if (net === 'tcp') return { network: 'tcp' };
  return { network: 'ws', 'ws-opts': { path: p, headers: { Host: ib.wsHost || ep.host } } };
}

function clashSecurity(ib, ep) {
  const sec = SECURITY_MODES.includes(ib.security) ? ib.security : (ep.security === 'none' ? 'none' : 'tls');
  const fp = FINGERPRINTS.includes(ib.fingerprint) ? ib.fingerprint : 'chrome';
  if (sec === 'reality') {
    return {
      tls: true, servername: ib.sni || ep.sni, 'client-fingerprint': fp,
      'reality-opts': { 'public-key': ib.publicKey || '', 'short-id': ib.shortId || '' }
    };
  }
  if (sec === 'tls') {
    return { tls: true, servername: ib.sni || ep.sni, 'client-fingerprint': fp };
  }
  return { tls: false };
}

function genClash(db, u, opts = {}) {
  const items = activeConfigsFor(db, u, opts);
  const proxies = [];
  const names = [];
  for (const { ib, ep, secret } of items) {
    const name = u.username + ' | ' + ib.name;
    names.push(name);
    const base = { name, server: ep.host, port: ep.port, udp: true };
    if (ib.protocol === 'ss') {
      proxies.push(Object.assign(base, { type: 'ss', cipher: ssMethod(ib), password: ib.ssPassword || secret }));
      continue;
    }
    const tr = clashTransport(ib, ep);
    const sc = clashSecurity(ib, ep);
    if (ib.protocol === 'vless') proxies.push(Object.assign(base, {
      type: 'vless', uuid: secret, flow: ib.flow || undefined, ...sc, ...tr
    }));
    if (ib.protocol === 'vmess') proxies.push(Object.assign(base, {
      type: 'vmess', uuid: secret, alterId: 0, cipher: 'auto', ...sc, ...tr
    }));
    if (ib.protocol === 'trojan') {
      // trojan در Clash همیشه TLS است و کلید sni می‌خواهد نه servername
      const t = Object.assign({}, sc, { tls: true, sni: sc.servername || ib.sni || ep.sni });
      delete t.servername;
      proxies.push(Object.assign(base, { type: 'trojan', password: secret, ...t, ...tr }));
    }
  }
  const lines = [
    'port: 7890', 'socks-port: 7891', 'allow-lan: false', 'mode: rule', 'log-level: info',
    'proxies:'
  ];
  for (const p of proxies) lines.push('  - ' + yamlObj(p));
  lines.push('proxy-groups:', '  - name: PROXY', '    type: select', '    proxies:');
  for (const n of names) lines.push('      - ' + yq(n));
  lines.push('      - DIRECT');
  /* گزینه‌ی «سایت‌های ایرانی مستقیم»: ترافیک داخلی بدون عبور از سرور خارج.
     بدون هیچ سرور ایرانی هم کار می‌کند و سرعت/دسترسی سایت‌های داخلی را
     برای کاربر داخل ایران بهتر می‌کند. */
  const irDirect = !!(opts && opts.iranDirect);
  lines.push('rules:');
  if (irDirect) {
    lines.push('  - DOMAIN-SUFFIX,ir,DIRECT');
    lines.push('  - DOMAIN-SUFFIX,irancell.ir,DIRECT');
    lines.push('  - DOMAIN-SUFFIX,aparat.com,DIRECT');
    lines.push('  - DOMAIN-SUFFIX,digikala.com,DIRECT');
    lines.push('  - DOMAIN-SUFFIX,divar.ir,DIRECT');
    lines.push('  - DOMAIN-SUFFIX,snapp.ir,DIRECT');
    lines.push('  - DOMAIN-SUFFIX,bankmellat.ir,DIRECT');
    lines.push('  - DOMAIN-SUFFIX,shaparak.ir,DIRECT');
    lines.push('  - GEOIP,IR,DIRECT');
  }
  lines.push('  - MATCH,PROXY');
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
    const sec = SECURITY_MODES.includes(ib.security) ? ib.security : (ep.security === 'none' ? 'none' : 'tls');
    const ob = {
      tag: name,
      type: ib.protocol === 'ss' ? 'shadowsocks' : ib.protocol,
      server: ep.host,
      server_port: ep.port
    };
    if (ib.protocol === 'ss') { ob.method = ssMethod(ib); ob.password = secret; }
    if (ib.protocol === 'vless') { ob.uuid = secret; if (ib.flow) ob.flow = ib.flow; }
    if (ib.protocol === 'vmess') { ob.uuid = secret; ob.alter_id = 0; ob.security = 'auto'; }
    if (ib.protocol === 'trojan') ob.password = secret;
    if (ib.protocol !== 'ss') {
      if (sec === 'tls') {
        ob.tls = { enabled: true, server_name: ib.sni || ep.sni, insecure: false };
      } else if (sec === 'reality') {
        ob.tls = {
          enabled: true, server_name: ib.sni || ep.sni, insecure: false,
          reality: { enabled: true, public_key: ib.publicKey || '', short_id: ib.shortId || '' },
          utls: { enabled: true, fingerprint: FINGERPRINTS.includes(ib.fingerprint) ? ib.fingerprint : 'chrome' }
        };
      }
      const net = NETWORKS.includes(ib.network) ? ib.network : 'ws';
      if (net === 'ws') ob.transport = { type: 'ws', path: ep.path, headers: { Host: ib.wsHost || ep.host } };
      else if (net === 'httpupgrade') ob.transport = { type: 'httpupgrade', host: ib.wsHost || ep.host, path: ep.path };
      else if (net === 'grpc') ob.transport = { type: 'grpc', service_name: ib.grpcService || String(ep.path || '/').replace(/^\/+/, '') };
      else ob.transport = { type: 'tcp' };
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
    route: (opts && opts.iranDirect)
      ? {
          rules: [
            { domain_suffix: ['.ir'], outbound: 'direct' },
            { domain_suffix: ['aparat.com', 'digikala.com', 'divar.ir', 'snapp.ir', 'shaparak.ir'], outbound: 'direct' },
            { geoip: ['ir'], outbound: 'direct' }
          ],
          final: 'PROXY', auto_detect_interface: true
        }
      : { final: 'PROXY', auto_detect_interface: true }
  }, null, 2);
}

module.exports = {
  transportTunnelable,
  transformHost, resolveEndpoint, buildLink, activeConfigsFor,
  genClash, genSingbox, yamlObj, yq,
  PROTOCOLS, SS_METHODS, SECURITY_MODES, NETWORKS, FINGERPRINTS,
  ssMethod, mirrorHost, mirrorEndpoint
};
