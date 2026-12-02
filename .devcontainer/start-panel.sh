#!/usr/bin/env bash
# راه‌اندازی خودکار پنل در Codespace + عمومی‌کردن پورت + چاپ لینک نهایی
PUBH="$CODESPACE_NAME-3000.app.github.dev"

# ۱) پورت ۳۰۰۰ را عمومی کن (تا همه بدون لاگین ببینند)
gh codespace ports visibility 3000:public -c "$CODESPACE_NAME" >/dev/null 2>&1 || true

# ۲) پنل را در پس‌زمینه اجرا کن
pkill -f "node server.js" 2>/dev/null || true
nohup node server.js >/tmp/panel.log 2>&1 &
sleep 2

# ۳) هاست عمومی پنل را روی دامنه گیت‌هاب تنظیم کن
curl -s -X POST http://localhost:3000/api/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"admin1234"}' -c /tmp/panelck >/dev/null 2>&1 || true
curl -s -X POST http://localhost:3000/api/settings -b /tmp/panelck -H 'Content-Type: application/json' \
  -d "{\"publicHost\":\"$PUBH\",\"panelUrl\":\"https://$PUBH\"}" >/dev/null 2>&1 || true

# ۴) لینک ساب کاربر نمونه را چاپ کن
DEMO_TOKEN=$(node -e "try{const d=require('./data/db.json');const u=d.users.find(x=>x.username==='demo');console.log(u?u.token:'')}catch(e){console.log('')}" 2>/dev/null)

echo ""
echo "=============================================="
echo " ✅ پنل روی دامنه گیت‌هاب بالا آمد"
echo ""
echo " 🖥 پنل : https://$PUBH"
echo " 👤 ورود: admin / admin1234"
if [ -n "$DEMO_TOKEN" ]; then
  echo " 📱 ساب : https://$PUBH/s/$DEMO_TOKEN"
fi
echo "=============================================="
echo ""
curl -s http://localhost:3000/api/health && echo ""
