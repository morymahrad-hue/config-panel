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

const content = {
  panelUrl: `https://${host}`,
  panelName: 'پنل کانفیگ ساز',
  updatedAt: new Date().toISOString(),
  source: 'panel-runner'
};

try {
  const current = await fetch(`${api}?ref=${branch}`, { headers });
  let sha = null;
  if (current.ok) {
    const j = await current.json();
    sha = j.sha;
    try {
      const prev = JSON.parse(Buffer.from(j.content || '', 'base64').toString('utf8'));
      if (prev && prev.panelUrl === content.panelUrl) {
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
} catch (e) {
  console.log('ذخیره وضعیت ناموفق بود: ' + e.message);
}
