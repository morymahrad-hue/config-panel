'use strict';
/* =====================================================================
   مسیریابی خروجی — پشتیبانی از «بک‌اند با آی‌پی ایران»

   دو حالت کار:
     direct  → تمام ترافیک از آی‌پی خودِ سرور خارج می‌شود (حالت قبلی)
     iran    → ترافیک کاربران اول از اینباند ایران (خروجی ۱) می‌رود؛
               اگر آن قطع شد، خودکار به خروجی مستقیم برمی‌گردد تا
               کانفیگ‌ها هیچ‌وقت قطع نشوند (failover).

   شیء iran در دیتابیس:
     { enabled, serverId, tag, port, probeUrl, probeTimeout, mode,
       domains: ['ir', ...] }
   ===================================================================== */

const DEFAULT_PROBE = 'http://cp.cloudflare.com/generate_204';
const DEFAULT_MODE = 'all';         // all | iran-only

function normalizeIran(cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const mode = c.mode === 'iran-only' ? 'iran-only' : DEFAULT_MODE;
  return {
    enabled: c.enabled === true,
    serverId: String(c.serverId || ''),
    tag: 'iran-exit',
    mode,
    probeUrl: String(c.probeUrl || DEFAULT_PROBE),
    probeTimeout: Math.min(10, Math.max(2, Number(c.probeTimeout) || 4)),
    domains: Array.isArray(c.domains) && c.domains.length ? c.domains.map(String) : ['ir']
  };
}

/* خروجی «ایران» از روی رکورد سرور ساخته می‌شود (سرورها همان‌هایی هستند که در تب
   سرورها ثبت می‌شوند: host/port/uuid/network/tls...). */
function iranOutbound(iran, server) {
  if (!iran || !iran.enabled || !server) return null;
  const host = String(server.host || '').trim();
  if (!host) return null;
  const port = Number(server.publicPort) || 443;
  const uuid = String(server.uuid || server.id || '').trim();
  if (!uuid) return null;
  const tls = server.security !== 'none';
  const net = ['ws', 'grpc', 'tcp', 'httpupgrade'].includes(server.network) ? server.network : 'ws';
  const ob = {
    tag: iran.tag,
    protocol: 'vless',
    settings: { vnext: [{ address: host, port, users: [{ id: uuid, encryption: 'none', level: 0 }] }] },
    streamSettings: { network: net, security: tls ? 'tls' : 'none' }
  };
  if (tls) {
    ob.streamSettings.tlsSettings = { serverName: server.sni || host, allowInsecure: false };
  }
  if (net === 'ws' || net === 'httpupgrade') {
    const path = server.path || '/';
    if (net === 'ws') ob.streamSettings.wsSettings = { path, headers: server.wsHost ? { Host: server.wsHost } : {} };
    else ob.streamSettings.httpupgradeSettings = { path, headers: server.wsHost ? { Host: server.wsHost } : {} };
  }
  if (net === 'grpc') ob.streamSettings.grpcSettings = { serviceName: server.grpcService || 'grpcsvc' };
  return ob;
}

/* ساخت outbounds + routing + observatory برای پیکربندی Xray.
   base: آرایه outbounds پایه (freedom/block) که همیشه آخر می‌آیند. */
function applyIran(db, baseOutbounds) {
  const iran = normalizeIran(db.settings && db.settings.iran);
  const servers = (db && db.servers) || [];
  const server = servers.find(s => s.id === iran.serverId) || servers.find(s => s.host);
  const ob = iranOutbound(iran, server);
  if (!ob) {
    return {
      outbounds: baseOutbounds,
      routing: null,
      iran: Object.assign({}, iran, { active: false, reason: iran.enabled ? 'no-server' : 'disabled' })
    };
  }

  const direct = baseOutbounds[0] || { protocol: 'freedom', tag: 'direct' };
  const block = baseOutbounds[1] || { protocol: 'blackhole', tag: 'block' };
  const iranExit = Object.assign({}, ob, { tag: 'iran-exit' });

  /* خروجی ترکیبی: اول ایران، اگر مرد مستقیم — خودِ هسته این کار را با
     balancer انجام می‌دهد (استراتژی leastPing + observatory)، پس حتی اگر
     اینباند ایران کرش کند، ترافیک کاربر قطع نمی‌شود. */
  const mixed = {
    tag: 'iran-or-direct',
    selector: ['iran-exit', 'direct'],
    strategy: { type: 'leastPing' }
  };
  const rules = [];
  if (iran.mode === 'iran-only') {
    rules.push({
      type: 'field', outboundTag: 'iran-or-direct',
      domain: iran.domains.map(d => 'domain:' + d).concat(['geosite:category-ir'])
    });
  }
  rules.push({ type: 'field', protocol: ['bittorrent'], outboundTag: 'block' });

  return {
    outbounds: [iranExit, direct, block],
    routing: { balancers: [mixed], rules },
    observatory: {
      subjectSelector: ['iran-exit', 'direct'],
      probeUrl: iran.probeUrl,
      probeInterval: '20s',
      enableConcurrency: true
    },
    defaultOutbound: iran.mode === 'iran-only' ? 'iran-or-direct' : 'iran-or-direct',
    iran: Object.assign({}, iran, { active: true, serverHost: server.host, mode: iran.mode })
  };
}

/* مسیر خروجی برای نمایش در پنل/تشخیص */
function describe(db) {
  const iran = normalizeIran(db.settings && db.settings.iran);
  const servers = (db && db.servers) || [];
  const server = servers.find(s => s.id === iran.serverId) || servers.find(s => s.host);
  const ob = iranOutbound(iran, server);
  return {
    mode: ob ? iran.mode : 'direct',
    enabled: iran.enabled,
    active: !!ob,
    exit: ob ? server.host + ':' + (server.publicPort || 443) : 'direct',
    failover: true
  };
}

module.exports = { normalizeIran, iranOutbound, applyIran, describe, DEFAULT_PROBE };
