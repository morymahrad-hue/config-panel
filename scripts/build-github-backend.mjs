#!/usr/bin/env node
'use strict';
/* =====================================================================
   سازنده‌ی «بک‌اند GitHub» — بک‌اند پنل را به‌صورت فایل استاتیک روی
   دامنه‌ی دائمی github.io منتشر می‌کند.

   چرا استاتیک؟  github.io فقط فایل سرو می‌کند: نه پروسس Node، نه پورت
   ۸۴۴۳، نه ارتقای WebSocket. پس همان بخشی از بک‌اند که *داده* است
   (کانفیگ‌ها، سابسکریپشن، وضعیت، جوین) این‌جا دائمی می‌شود و پنل همیشه
   به آن وصل می‌ماند؛ فقط اجرای زنده‌ی هسته Xray روی runner می‌ماند.

   خروجی (پیش‌فرض: شاخه gh-pages، پوشه backend/):
     backend/api/health.json
     backend/api/panel-status.json      ← پنل اول از این‌جا بک‌اند را پیدا می‌کند
     backend/api/users/<id>.json
     backend/s/<token>/index.html       ← لینک سابسکریپشن: base64 (JSON، کلاینت‌های متنی)
     backend/s/<token>/links/index.html ← لینک‌های خام
     backend/s/<token>/info/index.html
     backend/s/<token>/clash/index.html ← فایل YAML
     backend/s/<token>/singbox/index.html
     backend/api/gw.json                ← فهرست توکن‌ها برای دروازه سابسکریپشن
     backend/README.txt                 ← توضیح محدودیت‌ها به فارسی

   استفاده:
     node scripts/build-github-backend.mjs --out /tmp/ghbackend \
       [--db path/to/panel-db.json] [--pages https://user.github.io/repo]
   سپس publish-github-backend.mjs همان پوشه را روی شاخه gh-pages می‌گذارد.
===================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const cfg = require('../lib/configs.js');

function arg(name, dflt = '') {
  const i = process.argv.indexOf('--' + name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}

const OUT = path.resolve(arg('out', path.join(process.cwd(), '.ghbackend')));
const PUBLIC_ONLY = /^(1|true|yes)$/i.test(process.env.GH_BACKEND_PUBLIC_ONLY || '');
const PAGES = arg('pages', process.env.PAGES_BASE || '').replace(/\/+$/, '');
const DB_FILE = arg('db', process.env.PANEL_DB_FILE || '');

function readDB() {
  const tries = [DB_FILE, process.env.PANEL_DB, 'data/panel-db.json', 'data/db.json',
    '.runtime/panel-db.json'].filter(Boolean);
  for (const f of tries) {
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (j && j.settings && Array.isArray(j.users)) return { db: j, file: f };
    } catch (e) { /* بعدی */ }
  }
  return { db: null, file: '' };
}

function statusFromTunnel() {
  /* آخرین تونل سالم را از فایل‌های runtime خود runner بخوان */
  const read = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { return ''; } };
  const primary = read('.runtime/public-host').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const alts = read('.runtime/public-hosts').split('\n')
    .map(x => x.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')).filter(Boolean);
  return { primary, alts };
}

function write(rel, body) {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
}

function htmlDoc(body, title) {
  /* صفحه‌های سابسکریپشن باید «متن خالص» باشند تا کلاینت‌ها بخوانند؛
     برای همین داخل <pre> بدون هیچ اسکریپتی قرار می‌گیرند. */
  const esc = String(body).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<!doctype html>\n<html lang="fa" dir="ltr"><head><meta charset="utf-8">' +
    '<title>' + (title || 'subscription') + '</title>' +
    '<meta name="robots" content="noindex">' +
    '<style>body{margin:0;background:#0b1220;color:#dbe6ff;font:13px/1.6 ui-monospace,Consolas,monospace}' +
    'pre{padding:18px;white-space:pre-wrap;word-break:break-all}</style></head><body><pre>' + esc + '</pre></body></html>\n';
}

function main() {
  const { db, file } = readDB();
  if (!db) {
    console.error('❌ دیتابیس پنل پیدا نشد؛ بک‌اند استاتیک ساخته نشد (این خطا اجرای انتشار را متوقف نمی‌کند).');
    return 1;
  }
  const tunnel = statusFromTunnel();
  /* اگر هاست پایدار تنظیم نشده، detectedHost (زنده‌ترین تونل) دامنه‌ی کانفیگ است */
  if (!db.settings.stableHost && tunnel.primary) db.settings.detectedHost = tunnel.primary;
  // Match the live subscription: HTTP tunnels cannot carry raw SS or gRPC.
  const opts = {
    xrayPort: Number(process.env.XRAY_PORT || 8443),
    tunnelHost: db.settings.publicHost || db.settings.detectedHost || '',
    allowAllTransports: String(process.env.ALLOW_ALL_TRANSPORTS || '') === '1'
  };

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const now = new Date().toISOString();
  const host = db.settings.stableHost || tunnel.primary || db.settings.detectedHost || '';

  write('api/health.json', JSON.stringify({
    ok: true, version: 'github-backend', mode: 'static-github',
    time: now, host,
    note: 'این بک‌اند استاتیک روی GitHub است: داده دائمی است، اجرای زنده Xray روی runner.'
  }, null, 2) + '\n');

  write('api/panel-status.json', JSON.stringify({
    panelUrl: tunnel.primary ? 'https://' + tunnel.primary : '',
    altUrls: tunnel.alts.filter(h => h && h !== tunnel.primary).map(h => 'https://' + h),
    backendUrl: PAGES ? PAGES + '/backend' : '',
    githubBackend: true,
    panelName: (db.settings && db.settings.panelTitle) || 'پنل کانفیگ ساز',
    updatedAt: now,
    source: 'github-backend'
  }, null, 2) + '\n');

  let subs = 0, links = 0;
  const index = [];
  for (const u of (db.users || [])) {
    if (!u || !u.token) continue;
    const active = u.enabled !== false && !(u.expiresAt && u.expiresAt < Date.now());
    const items = cfg.activeConfigsFor(db, u, opts);
    const raw = items.map(x => x.link);
    const base64 = Buffer.from(raw.join('\n'), 'utf8').toString('base64');

    if (!PUBLIC_ONLY) write('api/users/' + encodeURIComponent(u.id) + '.json', JSON.stringify({
      user: {
        id: u.id, username: u.username, active, expiresAt: u.expiresAt || null,
        trafficGB: u.trafficGB || 0, note: u.note || ''
      },
      sub: {
        base64: PAGES + '/backend/s/' + u.token + '/',
        clash: PAGES + '/backend/s/' + u.token + '/clash/',
        singbox: PAGES + '/backend/s/' + u.token + '/singbox/',
        links: PAGES + '/backend/s/' + u.token + '/links/'
      },
      configs: items.map(x => ({
        inboundId: x.ib.id, name: x.ib.name, protocol: x.ib.protocol,
        remark: u.username + ' | ' + x.ib.name, link: x.link,
        host: x.ep.host, port: x.ep.port, path: x.ep.path,
        sni: x.ep.sni, security: x.ep.security
      }))
    }, null, 2) + '\n');

    const title = (db.settings && db.settings.panelTitle) || 'Panel';
    const headers = {
      'profile-title': Buffer.from(title, 'utf8').toString('base64'),
      'profile-update-interval': '6'
    };
    const withHeaders = body => body; // هدرها در فایل استاتیک معنا ندارند
    if (PUBLIC_ONLY) { subs++; links += raw.length; index.push({ id: u.id, token: '', username: u.username, active, count: raw.length }); continue; }
    if (!active) {
      write('s/' + u.token + '/index.html', htmlDoc('CONFIG_EXPIRED_OR_DISABLED'));
      continue;
    }
    write('s/' + u.token + '/index.html', htmlDoc(base64, title));
    write('s/' + u.token + '/links/index.html', htmlDoc(raw.join('\n'), title));
    write('s/' + u.token + '/clash/index.html', htmlDoc(cfg.genClash(db, u, opts), title + ' clash'));
    write('s/' + u.token + '/singbox/index.html', htmlDoc(cfg.genSingbox(db, u, opts), title + ' singbox'));
    write('s/' + u.token + '/info/index.html', htmlDoc(JSON.stringify({
      username: u.username, active, expiresAt: u.expiresAt || null, count: raw.length
    }, null, 2), title + ' info'));
    subs++; links += raw.length;
    index.push({ id: u.id, token: u.token, username: u.username, active, count: raw.length });
  }

  write('api/gw.json', JSON.stringify({
    updatedAt: now,
    subPath: '/backend/s/',
    users: index
  }, null, 2) + '\n');

  write('README.txt',
    'بک‌اند استاتیک پنل کانفیگ‌ساز روی GitHub\n' +
    '=====================================\n\n' +
    'این پوشه توسط scripts/build-github-backend.mjs ساخته و روی شاخه gh-pages منتشر می‌شود.\n' +
    'آدرس دائمی: ' + (PAGES || '(تنظیم نشده)') + '/backend/\n\n' +
    'چه چیزی این‌جاست (دائمی، هیچ‌وقت عوض نمی‌شود):\n' +
    '  api/health.json، api/panel-status.json، api/users/<id>.json\n' +
    '  s/<token>/  ← لینک سابسکریپشن هر کاربر (base64)، /links، /clash، /singbox، /info\n\n' +
    'چه چیزی این‌جا نیست و نمی‌تواند باشد:\n' +
    '  پروسس Node، ورود ادمین با رمز، پورت 8443، ارتقای WebSocket تونل.\n' +
    '  GitHub Pages فقط فایل استاتیک سرو می‌کند؛ این محدودیت خود GitHub است.\n' +
    '  به همین دلیل «پنل زنده» و «هسته Xray» روی runner اجرا می‌شوند و دامنه‌شان\n' +
    '  خودکار در همین فایل‌ها منتشر می‌شود تا پنل همیشه به سالم‌ترین تونل وصل شود.\n');

  console.log(`✅ بک‌اند استاتیک ساخته شد: ${OUT}`);
  console.log(`   دیتابیس: ${file}`);
  console.log(`   کاربران سابسکریپشن: ${subs} | لینک کانفیگ: ${links}`);
  console.log(`   دامنه کانفیگ: ${host || '(تعیین نشده)'}`);
  return 0;
}

process.exit(main());
