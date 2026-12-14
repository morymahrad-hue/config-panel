#!/usr/bin/env bash
# انتشار سایت دائمی روی شاخه gh-pages (بدون نیاز به تنظیمات Pages در مخزن)
#   bash scripts/deploy-pages-branch.sh
# خروجی: https://<owner>.github.io/<repo>/
set -euo pipefail
cd "$(dirname "$0")/.."

BRANCH="${PAGES_BRANCH:-gh-pages}"
# محافظ: این اسکریپت با force push می‌نویسد، پس فقط شاخه‌های محتوا مجازند.
case "$BRANCH" in
  main|master|HEAD|arena/*) echo "❌ انتشار force روی شاخه کد ممنوع است: $BRANCH" >&2; exit 2 ;;
esac
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# ۱) صفحه اصلی سایت (وضعیت) و ریدایرکت ریشه
cp pages/index.html "$WORK/index.html"
# ۲) خود پنل (فرانت ادمین) در زیرمسیر panel/
mkdir -p "$WORK/panel"
cp panel/index.html "$WORK/panel/index.html"
cp panel/qr.js "$WORK/panel/qr.js"
cp panel/diag.html "$WORK/panel/diag.html" 2>/dev/null || true
cp panel/gw.html "$WORK/panel/gw.html" 2>/dev/null || true
# کپی هم‌ریشه برای /panel/panel-status.json
if [ -f "$WORK/panel-status.json" ]; then cp "$WORK/panel-status.json" "$WORK/panel/panel-status.json"; fi
# ۳) وضعیت هم‌ریشه — اولین منبعی که فرانت می‌خواند و روی خود دامنه سرو می‌شود
SRC="$PWD/panel-status.json"; [ -f "$SRC" ] || SRC="$PWD/docs/panel-status.json"
if [ -f "$SRC" ]; then cp "$SRC" "$WORK/panel-status.json"; fi
# ۴) پشتیبان ۴۰۴ برای مسیرهای ناشناخته (SPA-like): همان فرانت پنل
cp index.html "$WORK/404.html"
# ۴.۵) بک‌اند دائمی GitHub: اگر نسخه‌ی ساخته‌شده هست، همان را ببر؛
#      وگرنه از شاخه gh-pagesِ فعلی نگهش دار تا با انتشار فرانت پاک نشود.
if [ -d ".ghbackend" ]; then
  mkdir -p "$WORK/backend"
  cp -a .ghbackend/. "$WORK/backend/"
elif git ls-remote --exit-code --heads origin "${PAGES_BRANCH:-gh-pages}" >/dev/null 2>&1; then
  TMPBE="$(mktemp -d)"
  if git fetch -q --depth 1 origin "${PAGES_BRANCH:-gh-pages}" && \
     git archive FETCH_HEAD backend 2>/dev/null | tar -x -C "$TMPBE" 2>/dev/null; then
    mkdir -p "$WORK/backend"
    cp -a "$TMPBE/backend/." "$WORK/backend/" 2>/dev/null || true
  fi
  rm -rf "$TMPBE"
fi

# ۵) جلوگیری از پردازش Jekyll
: > "$WORK/.nojekyll"

cd "$WORK"
git init -q
git checkout -q -b "$BRANCH"
git add -A
git -c user.name="config-panel" -c user.email="actions@users.noreply.github.com" \
    commit -qm "pages: permanent panel site"
git push -f "https://x-access-token:${GITHUB_TOKEN:?GITHUB_TOKEN لازم است}@github.com/${GITHUB_REPOSITORY:?GITHUB_REPOSITORY لازم است}.git" "$BRANCH:$BRANCH"

echo "✅ سایت روی شاخه $BRANCH منتشر شد:"
echo "   https://${GITHUB_REPOSITORY%%/*}.github.io/${GITHUB_REPOSITORY##*/}/panel/"
