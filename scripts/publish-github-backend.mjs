#!/usr/bin/env node
'use strict';
/* =====================================================================
   انتشار بک‌اند استاتیک روی شاخه‌ی gh-pages (همان دامنه‌ی دائمی github.io).

   • فقط پوشه‌ی backend/ را عوض می‌کند؛ سایت پنل و 404 و .nojekyll
     دست‌نخورده می‌مانند.
   • اگر شاخه نبود، از صفر ساخته می‌شود (همان ساختار deploy-pages-branch).
   • اگر تغییری نبود، هیچ commitی نمی‌سازد (شاخه شلوغ نمی‌شود).

   استفاده:  node scripts/publish-github-backend.mjs <dir> [--branch gh-pages]
   متغیرها: GITHUB_TOKEN (اجباری)، GITHUB_REPOSITORY (اجباری)
===================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SRC = path.resolve(process.argv[2] || '.ghbackend');
const argBranch = (() => {
  const i = process.argv.indexOf('--branch');
  return i > -1 ? process.argv[i + 1] : '';
})();
const BRANCH = argBranch || process.env.PAGES_BRANCH || 'gh-pages';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const REPO = process.env.GITHUB_REPOSITORY || '';

if (!fs.existsSync(SRC)) {
  console.error('پوشه بک‌اند وجود ندارد: ' + SRC);
  process.exit(1);
}
if (!TOKEN || !REPO) {
  console.error('GITHUB_TOKEN / GITHUB_REPOSITORY تنظیم نشده؛ انتشار رد شد');
  process.exit(0);
}

const WORK = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'ghbe-'));
const url = `https://x-access-token:${TOKEN}@github.com/${REPO}.git`;
const git = (...a) => execFileSync('git', a, { cwd: WORK, stdio: 'pipe' }).toString().trim();

let cloned = false;
try {
  execFileSync('git', ['clone', '-q', '--depth', '1', '--branch', BRANCH, url, WORK], { stdio: 'pipe' });
  cloned = true;
} catch (e) {
  execFileSync('git', ['init', '-q'], { cwd: WORK });
  git('checkout', '-q', '-b', BRANCH);
  try { git('remote', 'add', 'origin', url); } catch (e) { git('remote', 'set-url', 'origin', url); }
}

/* ۱) اگر شاخه خالی/بدون سایت است، فرانت پنل را از main بساز */
if (!fs.existsSync(path.join(WORK, 'panel', 'index.html'))) {
  const repoRoot = process.cwd();
  const copyIf = (from, to) => {
    try {
      fs.mkdirSync(path.dirname(path.join(WORK, to)), { recursive: true });
      fs.copyFileSync(path.join(repoRoot, from), path.join(WORK, to));
    } catch (e) { /* اختیاری */ }
  };
  copyIf('pages/index.html', 'index.html');
  copyIf('panel/index.html', 'panel/index.html');
  copyIf('panel/qr.js', 'panel/qr.js');
  copyIf('panel/gw.html', 'panel/gw.html');
  copyIf('panel/diag.html', 'panel/diag.html');
  fs.writeFileSync(path.join(WORK, '.nojekyll'), '');
}

/* ۲) پوشه backend را کامل جایگزین کن */
const dest = path.join(WORK, 'backend');
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(SRC, dest, { recursive: true });

/* ۳) با هر انتشار، دو فایل وضعیت صفحه اصلی هم تازه می‌شوند */
try {
  const st = JSON.parse(fs.readFileSync(path.join(SRC, 'api', 'panel-status.json'), 'utf8'));
  const slim = {
    panelUrl: st.panelUrl || '',
    altUrls: st.altUrls || [],
    backendUrl: st.backendUrl || '',
    panelName: st.panelName || '',
    updatedAt: st.updatedAt,
    source: 'github-backend'
  };
  fs.writeFileSync(path.join(WORK, 'panel-status.json'), JSON.stringify(slim, null, 2) + '\n');
  fs.mkdirSync(path.join(WORK, 'panel'), { recursive: true });
  fs.writeFileSync(path.join(WORK, 'panel', 'panel-status.json'), JSON.stringify(slim, null, 2) + '\n');
} catch (e) { /* اختیاری */ }

git('config', 'user.name', 'panel-bot');
git('config', 'user.email', 'panel-bot@users.noreply.github.com');
git('add', '-A');
let changed = true;
try { git('diff', '--cached', '--quiet'); changed = false; } catch (e) { changed = true; }
if (!changed) {
  console.log('بک‌اند بدون تغییر است؛ commitی ساخته نشد');
  fs.rmSync(WORK, { recursive: true, force: true });
  process.exit(0);
}
git('commit', '-qm', 'backend: github static snapshot ' + new Date().toISOString());
execFileSync('git', ['push', '-q', 'origin', `HEAD:${BRANCH}`], { cwd: WORK, stdio: 'pipe' });
fs.rmSync(WORK, { recursive: true, force: true });
console.log(`✅ بک‌اند روی شاخه ${BRANCH} منتشر شد`);
