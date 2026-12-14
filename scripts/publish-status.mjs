#!/usr/bin/env node
/* انتشار آدرس زنده تونل در شاخه panel-status
   این فایل منبع صفحه وضعیت GitHub Pages است و وقتی شاخه main تغییر کند،
   حتی بدون commit status هم آدرس درست را نشان می‌دهد.

   متغیرهای محیطی: GITHUB_TOKEN (یا GH_TOKEN)، GITHUB_REPOSITORY،
   و به‌صورت اختیاری STATUS_FILE (پیش‌فرض: .runtime/public-host). */
import fs from 'node:fs';
import path from 'node:path';

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const repo = process.env.GITHUB_REPOSITORY || '';
const file = process.env.STATUS_FILE || '.runtime/public-host';
const branch = process.env.STATUS_BRANCH || 'panel-status';
const target = path.join(repoRoot(), branch === 'panel-status' ? 'panel-status.json' : `${branch}.json`);

function repoRoot() {
  return process.cwd();
}

function readHost() {
  try {
    return fs.readFileSync(file, 'utf8').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  } catch (e) {
    return '';
  }
}

if (!token || !repo) {
  console.log('GITHUB_TOKEN یا GITHUB_REPOSITORY تنظیم نشده؛ انتشار وضعیت رد شد');
  process.exit(0);
}

const host = readHost();

/* همه آدرس‌های سالم (اصلی + جایگزین) — فرانت هر کدام را باز کند کار می‌کند */
function readAltHosts() {
  try {
    return fs.readFileSync('.runtime/public-hosts', 'utf8')
      .split('\n').map(x => x.trim()).filter(Boolean)
      .map(h => 'https://' + h.replace(/^https?:\/\//, ''))
      .filter(u => u !== 'https://' + host);
  } catch (e) { return []; }
}
if (!host) {
  console.log('آدرس عمومی پیدا نشد؛ فایل وضعیت به‌روز نمی‌شود');
  process.exit(0);
}

const api = `https://api.github.com/repos/${repo}/contents/panel-status.json`;
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'User-Agent': 'config-panel-publish'
};

/* آدرس دائمی فرانت روی GitHub Pages (فقط نمایش/لینک؛ بک‌اند همچنان روی تونل است) */
const pagesBase = (process.env.PAGES_BASE || '').replace(/\/+$/, '');

const content = {
  panelUrl: `https://${host}`,
  ...(readAltHosts().length ? { altUrls: readAltHosts() } : {}),
  panelName: 'پنل کانفیگ ساز',
  updatedAt: new Date().toISOString(),
  source: 'panel-runner',
  ...(pagesBase ? { pagesUrl: `${pagesBase}/panel/`, statusUrl: `${pagesBase}/` } : {})
};

try {
  const current = await fetch(`${api}?ref=${branch}`, { headers });
  let sha = null;
  if (current.ok) {
    const j = await current.json();
    sha = j.sha;
    try {
      const prev = JSON.parse(Buffer.from(j.content || '', 'base64').toString('utf8'));
      const sameAlts = JSON.stringify((prev && prev.altUrls) || []) === JSON.stringify(content.altUrls || []);
      // اگر آدرس جایگزین اضافه شده، حتماً بنویس (حتی اگر primary تغییر نکرده باشد)
      const gainedAlts = (content.altUrls || []).length > ((prev && prev.altUrls) || []).length;
      if (prev && prev.panelUrl === content.panelUrl && sameAlts && !gainedAlts) {
        console.log(`وضعیت بدون تغییر است: ${content.panelUrl}`);
        process.exit(0);
      }
    } catch (e) { /* فایل ناقص — بازنویسی می‌شود */ }
  }

  const body = {
    message: `status: ${host}`,
    content: Buffer.from(JSON.stringify(content, null, 2) + '\n').toString('base64'),
    branch
  };
  if (sha) body.sha = sha;

  const put = await fetch(api, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (put.ok) console.log(`وضعیت در شاخه ${branch} ذخیره شد: ${content.panelUrl}`);
  else console.log(`ذخیره وضعیت ناموفق بود: HTTP ${put.status}`);

  /* همان وضعیت روی شاخه main در panel-status.json ریشه هم نوشته می‌شود
     تا اگر کاربر شاخه وضعیت را نداشته باشد، صفحه Pages همیشه آدرس درست را نشان دهد. */
  const docsApi = `https://api.github.com/repos/${repo}/contents/panel-status.json`;
  try {
    const cur = await fetch(`${docsApi}?ref=main`, { headers });
    let dsha = null;
    let same = false;
    if (cur.ok) {
      const j = await cur.json();
      dsha = j.sha;
      try {
        const prev = JSON.parse(Buffer.from(j.content || '', 'base64').toString('utf8'));
        same = prev && prev.panelUrl === content.panelUrl;
      } catch (e) { /* بازنویسی */ }
    }
    if (!same) {
      const dbody = { message: `status: ${host}`, content: Buffer.from(JSON.stringify(content, null, 2) + '\n').toString('base64'), branch: 'main' };
      if (dsha) dbody.sha = dsha;
      await fetch(docsApi, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(dbody) });
    }
  } catch (e) { /* اختیاری */ }

  /* نسخه‌ی هم‌ریشه‌ی پوشه panel/ روی main هم باید تازه بماند:
     GitHub Pages از main سرو می‌کند و صفحه عیب‌یابی همین فایل را می‌خواند.
     قبلاً هیچ‌چیز این فایل را به‌روز نمی‌کرد و برای همیشه کهنه می‌ماند. */
  const panelApi = `https://api.github.com/repos/${repo}/contents/panel/panel-status.json`;
  try {
    const cur = await fetch(`${panelApi}?ref=main`, { headers });
    let psha = null;
    let same = false;
    if (cur.ok) {
      const j = await cur.json();
      psha = j.sha;
      try {
        const prev = JSON.parse(Buffer.from(j.content || '', 'base64').toString('utf8'));
        same = prev && prev.panelUrl === content.panelUrl;
      } catch (e) { /* بازنویسی */ }
    }
    if (!same) {
      const pbody = { message: `status: ${host}`, content: Buffer.from(JSON.stringify(content, null, 2) + '\n').toString('base64'), branch: 'main' };
      if (psha) pbody.sha = psha;
      const r = await fetch(panelApi, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(pbody) });
      console.log(r.ok ? 'وضعیت panel/panel-status.json روی main به‌روز شد' : 'به‌روزرسانی panel/panel-status.json ناموفق: HTTP ' + r.status);
    }
  } catch (e) { /* اختیاری */ }
} catch (e) {
  console.log('ذخیره وضعیت ناموفق بود: ' + e.message);
}
