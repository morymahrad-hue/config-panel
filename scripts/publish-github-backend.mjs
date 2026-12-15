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
/* محافظ حیاتی: انتشار روی شاخه‌های کد ممنوع (قبلاً main به تک‌کامیت تبدیل شد). */
if (['main', 'master', 'HEAD', 'arena/ef775fab-config-panel'].includes(BRANCH)) {
  console.error('❌ انتشار روی شاخه کد (' + BRANCH + ') ممنوع است.');
  process.exit(2);
}
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const REPO = process.env.GITHUB_REPOSITORY || '';

if (!fs.existsSync(SRC)) {
  console.error('پوشه بک‌اند وجود ندارد: ' + SRC);
  process.exit(1);
}
if (!TOKEN || !REPO) {
  console.error('GITHUB_TOKEN / GITHUB_REPOSITORY تنظیم نشده؛ انتشار رد شد');
  process.exit(1);
}

const WORK = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'ghbe-'));
const url = `https://x-access-token:${TOKEN}@github.com/${REPO}.git`;
const git = (...a) => execFileSync('git', a, { cwd: WORK, stdio: 'pipe' }).toString().trim();

/* محافظ: هرگز شاخه‌ی کد را لمس نکن و هرگز از صفر شاخه نساز؛
   قبلاً یک git init اشتباه، main را به تک‌کامیت تبدیل کرد و تاریخچه رفت. */
function remoteBranches() {
  try {
    return execFileSync('git', ['ls-remote', '--heads', url], { stdio: 'pipe' }).toString();
  } catch (e) { return ''; }
}
const branchList = remoteBranches();
const exists = branchList.split('\n').some(l => l.endsWith('refs/heads/' + BRANCH));
if (!exists) {
  console.error('❌ شاخه ' + BRANCH + ' روی مخزن نیست؛ برای امنیت تاریخچه چیزی push نشد.');
  fs.rmSync(WORK, { recursive: true, force: true });
  process.exit(3);
}
try {
  execFileSync('git', ['clone', '-q', '--depth', '1', '--branch', BRANCH, url, WORK], { stdio: 'pipe' });
} catch (e) {
  console.error('❌ clone شاخه ' + BRANCH + ' ناموفق بود: ' + e.message);
  fs.rmSync(WORK, { recursive: true, force: true });
  process.exit(4);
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
  console.log('بک‌اند روی ' + BRANCH + ' بدون تغییر است؛ commitی ساخته نشد');
  fs.rmSync(WORK, { recursive: true, force: true });
} else {
  git('commit', '-qm', 'backend: github static snapshot ' + new Date().toISOString());
  execFileSync('git', ['push', '-q', 'origin', `HEAD:${BRANCH}`], { cwd: WORK, stdio: 'pipe' });
  fs.rmSync(WORK, { recursive: true, force: true });
  console.log(`✅ بک‌اند روی شاخه ${BRANCH} منتشر شد`);
}

/* ------------------------------------------------------------------
   آینه‌ی backend/ روی شاخه‌ی main:
   GitHub Pages این مخزن از شاخه main سرو می‌شود (سوییچ خودکار به
   gh-pages ممکن نشد). پس همان بک‌اند تازه باید روی main هم باشد تا
   لینک دائمی /backend/s/<token>/ واقعاً کار کند. یک commit واحد
   می‌سازیم (blobs + tree + commit) تا تاریخچه شلوغ نشود.
------------------------------------------------------------------- */
async function mirrorBackendToMain() {
  const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  const REPO = process.env.GITHUB_REPOSITORY || '';
  if (!TOKEN || !REPO) return;
  const api = `https://api.github.com/repos/${REPO}/git`;
  const H = { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'config-panel-mirror' };
  const j = async (r) => { if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text()}`); return r.json(); };

  const ref = await j(await fetch(`${api}/ref/heads/main`, { headers: H }));
  const baseSha = ref.object.sha;
  const baseCommit = await j(await fetch(`${api}/commits/${baseSha}`, { headers: H }));

  const entries = [];
  const walk = (dir, rel) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      if (fs.statSync(full).isDirectory()) walk(full, r);
      else entries.push({ full, rel: `backend/${r}` });
    }
  };
  walk(SRC, '');

  const tree = [];
  for (const e of entries) {
    const blob = await j(await fetch(`${api}/blobs`, {
      method: 'POST', headers: H,
      body: JSON.stringify({ content: fs.readFileSync(e.full).toString('base64'), encoding: 'base64' })
    }));
    tree.push({ path: e.rel, mode: '100644', type: 'blob', sha: blob.sha });
  }

  /* اگر درختی دقیقاً مثل امروز main بود، commit نساز */
  const newTree = await j(await fetch(`${api}/trees`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ base_tree: baseCommit.tree.sha, tree })
  }));
  if (newTree.sha === baseCommit.tree.sha) {
    console.log('آینه‌ی backend روی main بدون تغییر است');
    return;
  }

  const commit = await j(await fetch(`${api}/commits`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ message: 'backend: sync static snapshot to main (pages source)', tree: newTree.sha, parents: [baseSha] })
  }));
  try {
    await j(await fetch(`${api}/refs/heads/main`, {
      method: 'PATCH', headers: H,
      body: JSON.stringify({ sha: commit.sha, force: false })
    }));
    console.log('✅ آینه‌ی backend روی main به‌روز شد');
  } catch (e) {
    /* gh-pages may be current, but main can still be the actual Pages source. */
    throw new Error('آینه‌سازی روی main ممکن نشد: ' + e.message);
  }
}

try {
  await mirrorBackendToMain();
} catch (e) {
  console.error('mirror خطا: ' + e.message);
  process.exitCode = 1;
}
