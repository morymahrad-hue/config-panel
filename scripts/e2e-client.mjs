#!/usr/bin/env node
/**
 * تست سرتاسری کانفیگ‌ها: لینک سابسکریپشن را می‌گیرد، هر کانفیگ را به یک
 * کانفیگ کلاینت Xray تبدیل می‌کند، هسته را بالا می‌آورد و از داخل تونل
 * یک درخواست واقعی به اینترنت می‌فرستد. اگر ترافیک از تونل رد شود،
 * یعنی کانفیگ واقعاً «کار می‌کند» — نه فقط اینکه پنل سالم است.
 *
 * اجرا: SUB=<url> node scripts/e2e-client.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const SUB = process.env.SUB;
const ALT = (process.env.ALT || '').trim();
const WORK = path.resolve('.e2e');
const TARGETS = [
  'https://www.gstatic.com/generate_204',
  'http://cp.cloudflare.com/generate_204',
  'https://cloudflare.com/cdn-cgi/trace',
];

function log(...a) { console.log(...a); }

async function fetchText(url, { timeout = 25000, headers = {} } = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeout);
  try {
    const r = await fetch(url, { signal: c.signal, headers, redirect: 'follow' });
    return { status: r.status, body: await r.text() };
  } finally { clearTimeout(t); }
}

function b64(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64').toString('utf8');
}

/** لینک‌های اشتراک را از پاسخ سابسکریپشن بیرون می‌کشد (خام یا base64) */
function extractLinks(body) {
  const raw = body.trim();
  let text = raw;
  const schemes = ['vless://', 'vmess://', 'trojan://', 'ss://', 'hysteria2://', 'tuic://'];
  if (!schemes.some((s) => raw.includes(s))) text = b64(raw);
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim();
    if (schemes.some((s) => l.startsWith(s))) out.push(l);
  }
  return out;
}

/** لینک را به outbound هسته تبدیل می‌کند */
function linkToOutbound(link, tag) {
  if (link.startsWith('vmess://')) {
    const j = JSON.parse(b64(link.slice(8)));
    const host = j.add;
    const net = (j.net || 'tcp').toLowerCase();
    const tls = String(j.tls || '').toLowerCase() === 'tls';
    const sni = j.sni || j.host || host;
    const ob = {
      tag,
      protocol: 'vmess',
      settings: { vnext: [{ address: host, port: Number(j.port), users: [{ id: j.id, alterId: Number(j.aid || 0), security: j.scy || 'auto' }] }] },
      streamSettings: { network: net === 'h2' ? 'h2' : net, security: tls ? 'tls' : 'none' },
    };
    if (net === 'ws') ob.streamSettings.wsSettings = { path: j.path || '/', headers: j.host ? { Host: j.host } : {} };
    if (net === 'grpc') ob.streamSettings.grpcSettings = { serviceName: j.path || '' };
    if (tls) ob.streamSettings.tlsSettings = { serverName: sni };
    return ob;
  }

  const u = new URL(link);
  const scheme = u.protocol.replace(':', '');
  const host = u.hostname;
  const port = Number(u.port || 443);
  const q = u.searchParams;
  const net = (q.get('type') || 'tcp').toLowerCase();
  const sec = (q.get('security') || (scheme === 'trojan' ? 'tls' : 'none')).toLowerCase();
  const sni = q.get('sni') || q.get('host') || host;
  const ob = { tag, protocol: scheme === 'ss' ? 'shadowsocks' : scheme, settings: {}, streamSettings: { network: net, security: sec } };

  if (scheme === 'vless') {
    ob.settings.vnext = [{ address: host, port, users: [{ id: decodeURIComponent(u.username), encryption: 'none', flow: q.get('flow') || '' }] }];
  } else if (scheme === 'trojan') {
    ob.settings.servers = [{ address: host, port, password: decodeURIComponent(u.username) }];
  } else if (scheme === 'ss') {
    let method, password;
    if (u.username && !u.password) {
      // base64url (SIP002) — b64() هر دو حالت را می‌پذیرد
      const dec = b64(decodeURIComponent(u.username));
      method = dec.slice(0, dec.indexOf(':'));
      password = dec.slice(dec.indexOf(':') + 1);
    } else {
      method = decodeURIComponent(u.username);
      password = decodeURIComponent(u.password);
    }
    ob.settings.servers = [{ address: host, port, method, password }];
  } else {
    throw new Error('unsupported: ' + scheme);
  }

  const hostHdr = q.get('host') || '';
  const pth = q.get('path') || '/';
  if (net === 'ws') ob.streamSettings.wsSettings = { path: pth, headers: hostHdr ? { Host: hostHdr } : {} };
  if (net === 'grpc') ob.streamSettings.grpcSettings = { serviceName: q.get('serviceName') || pth.replace(/^\//, '') };
  if (net === 'httpupgrade') ob.streamSettings.httpupgradeSettings = { path: pth, host: hostHdr || sni };
  if (sec === 'tls') ob.streamSettings.tlsSettings = { serverName: sni, fingerprint: q.get('fp') || 'chrome' };
  return ob;
}

function writeClientConfig(link, file) {
  const ob = linkToOutbound(link, 'proxy');
  const cfg = {
    log: { loglevel: 'warning' },
    inbounds: [{ tag: 'socks', listen: '127.0.0.1', port: 10800, protocol: 'socks', settings: { auth: 'noauth', udp: false } }],
    outbounds: [ob, { tag: 'direct', protocol: 'freedom' }, { tag: 'block', protocol: 'blackhole' }],
    routing: { rules: [{ type: 'field', ip: ['geoip:private'], outboundTag: 'direct' }] },
  };
  fs.writeFileSync(file, JSON.stringify(cfg, null, 1));
  return ob;
}

function errLines(out) {
  return String(out || '').split('\n')
    .map((l) => l.replace(/^\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d\.\d+\s*/, '').trim())
    .filter((l) => l && !/^\[Info\]/.test(l) && !/unified platform/i.test(l) && !/^Xray \d/.test(l))
    .join(' ~~ ').slice(0, 900);
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    const to = setTimeout(() => p.kill('SIGKILL'), opts.killAfter || 120000);
    p.on('close', (code, sig) => { clearTimeout(to); resolve({ code, sig, out }); });
  });
}

async function probeThroughSocks() {
  for (const t of TARGETS) {
    try {
      const r = await run('curl', [
        '-s', '-o', '/dev/null', '-w', '%{http_code}',
        '--socks5-hostname', '127.0.0.1:10800',
        '--max-time', '18', t,
      ], { killAfter: 25000 });
      const code = (r.out || '').trim().slice(-3);
      if (['200', '204', '301', '302'].includes(code)) return { ok: true, target: t, code };
    } catch { /* بعدی */ }
  }
  return { ok: false };
}

async function testOne(link, i) {
  const tag = `${i + 1}.${link.slice(0, link.indexOf('://'))}/${(() => { try { return new URL(link).searchParams.get('type') || 'tcp'; } catch { return 'raw'; } })()}`;
  const file = path.join(WORK, `client-${i}.json`);
  let ob;
  try { ob = writeClientConfig(link, file); } catch (e) { return { tag, ok: false, err: e.message }; }

  const addr = ob.settings.vnext?.[0]?.address || ob.settings.servers?.[0]?.address;
  const core = await run('./xray', ['run', '-c', file], { killAfter: 90000 });
  // هسته تا وقتی تست تمام شود در حال اجراست؛ ولی به صورت پس‌زمینه نمی‌شود
  return { tag, ok: Boolean(addr), err: 'ran' };
}

async function startCore(file) {
  const p = spawn('./xray', ['run', '-c', file], { stdio: ['ignore', 'pipe', 'pipe'] });
  p.logs = '';
  p.stdout.on('data', (d) => (p.logs += d));
  p.stderr.on('data', (d) => (p.logs += d));
  return p;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!SUB) throw new Error('SUB خالی است');
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(WORK, { recursive: true });

  log('== گرفتن سابسکریپشن ==');
  let body;
  try {
    const r = await fetchText(SUB);
    log(`HTTP ${r.status} — ${r.body.length} بایت`);
    body = r.body;
  } catch (e) {
    log('سابسکریپشن قابل خواندن نبود:', e.message);
    if (ALT) { const r = await fetchText(`https://${ALT}`); body = r.body; }
    else process.exit(1);
  }

  const links = extractLinks(body);
  log(`== ${links.length} کانفیگ پیدا شد ==`);
  if (!links.length) { log('نمونه پاسخ:', body.slice(0, 300)); process.exit(1); }

  log('--- لینک‌ها (بخش حساس پوشانده شده) ---');
  for (const l of links) {
    const masked = l.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
                     .replace(/(ss:\/\/)[^@]+@/, '$1<cred>@');
    log('LINK ' + masked.slice(0, 220));
  }
  let pass = 0;
  const results = [];
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const kind = link.slice(0, link.indexOf('://'));
    let netType = 'tcp';
    try {
      if (kind === 'vmess') { const j = JSON.parse(b64(link.slice(8))); netType = j.net || 'tcp'; }
      else netType = new URL(link).searchParams.get('type') || 'tcp';
    } catch {}
    const name = `${kind}/${netType}`;
    const file = path.join(WORK, `client-${i}.json`);

    let ob;
    try { ob = writeClientConfig(link, file); } catch (e) {
      results.push({ name, ok: false, why: 'تجزیه لینک: ' + e.message });
      log(`❌ ${name} — ${e.message}`);
      continue;
    }

    const t = await run('./xray', ['run', '-test', '-c', file], { killAfter: 20000 });
    if (t.code !== 0) {
      const why = errLines(t.out);
      log('❌ ' + name + ' — پروفایل نامعتبر: ' + why);
      results.push({ name, ok: false, why: 'profile: ' + why });
      continue;
    }
    const core = await startCore(file);
    await sleep(1200);
    let verdict;
    if (core.exitCode !== null) {
      verdict = { ok: false, why: 'core: ' + errLines(core.logs) };
    } else {
      verdict = await probeThroughSocks();
    }
    core.kill('SIGKILL');
    await sleep(400);

    if (!verdict.ok && netType === 'grpc') {
      verdict.why = (verdict.why || '') + ' [grpc needs end-to-end h2; the tunnel only forwards h1/websocket]';
    }
    if (verdict.ok) {
      pass++;
      log(`✅ ${name} — ${verdict.code} از ${verdict.target}`);
      results.push({ name, ok: true, why: verdict.code });
    } else {
      const tail = (core.logs || '').trim().split('\n').slice(0, 0);
      log(`❌ ${name} — هیچ پاسخی از تونل نیامد ${tail ? ' :: ' + tail : ''}`);
      results.push({ name, ok: false, why: tail || 'timeout' });
    }
  }

  log('========== نتیجه ==========');
  for (const r of results) log(`${r.ok ? 'PASS' : 'FAIL'}\t${r.name}\t${r.why}`);
  log(`========== ${pass}/${links.length} کانفیگ واقعاً وصل شد ==========`);
  if (!pass) process.exitCode = 1;
  // خروجی ماشین‌خوان برای commit status
  fs.writeFileSync('.e2e/summary.json', JSON.stringify({ total: links.length, pass, results }, null, 1));
  const desc = results.map((r) => `${r.ok ? 'V' : 'X'}${r.name}`).join(' ').slice(0, 120);
  fs.writeFileSync('.e2e/desc.txt', desc);
  log('DESC: ' + desc);
}

main().catch((e) => { console.error('خطای غیرمنتظره:', e); process.exitCode = 1; });
