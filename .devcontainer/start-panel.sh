#!/usr/bin/env bash
# راه‌اندازی پنل به‌صورت کانتینر داکر مستقل (در برابر lifecycle مقاوم است)
PUBH="$CODESPACE_NAME-3000.app.github.dev"
cd "$(dirname "$0")" || exit 1

# ۱) منتظر آماده‌شدن داکر
for i in $(seq 1 30); do
  docker info >/dev/null 2>&1 && break
  sleep 3
done

# ۲) بیلد و اجرای پنل
docker compose -f compose.panel.yml up -d --build 2>&1 | tail -2

# ۳) عمومی‌کردن پورت ۳۰۰۰
gh codespace ports visibility 3000:public -c "$CODESPACE_NAME" >/dev/null 2>&1 || true

# ۴) ست‌کردن هاست عمومی روی دامنه گیت‌هاب
sleep 3
curl -s -X POST http://localhost:3000/api/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"admin1234"}' -c /tmp/panelck >/dev/null 2>&1
curl -s -X POST http://localhost:3000/api/settings -b /tmp/panelck -H 'Content-Type: application/json' \
  -d "{\"publicHost\":\"$PUBH\",\"panelUrl\":\"https://$PUBH\"}" >/dev/null 2>&1

# ۵) لینک نهایی
DEMO_TOKEN=$(curl -s http://localhost:3000/api/health >/dev/null 2>&1 && node -e "try{const d=require('/app/data/db.json')}catch(e){}" 2>/dev/null; echo "")
echo ""
echo "=============================================="
echo " ✅ پنل روی دامنه گیت‌هاب اجرا شد"
echo " 🖥 پنل : https://$PUBH"
echo " 👤 ورود: admin / admin1234"
echo "=============================================="
curl -s http://localhost:3000/api/health && echo ""
