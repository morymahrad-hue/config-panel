# 🔗 لینک دائمی — پنل کانفیگ ساز

## 🖥 پنل (لینک ثابت — عوض نمی‌شود)

**https://mahradpanel.loca.lt**

ورود: `admin` / `admin1234` ← از ⚙️ تنظیمات عوضش کن

## 📱 سابسکریپشن کاربر mahrad

```
https://mahradpanel.loca.lt/s/51141e5d79ef15fe774b14c2
```

## ⚡ کانفیگ مستقیم VLESS (تست‌شده ✓)

```
vless://e026f782-c9ca-4c88-bd3f-7313a9fbd43d@mahradpanel.loca.lt:443?encryption=none&security=tls&sni=mahradpanel.loca.lt&fp=chrome&type=ws&host=mahradpanel.loca.lt&path=%2Fmainws#mahrad | Main VLESS
```

---

## 🛠 معماری دائمی

| جزء | نقش |
|---|---|
| GitHub Actions «Panel Runner» | هر ۶ ساعت رانر جدید → پنل ۲۴/۷ روشن (رایگان روی ریپوی عمومی) |
| localtunnel `mahradpanel` | ساب‌دامنه‌ی ثابت — هر رانر همان URL را می‌گیرد |
| ریپوی خصوصی `panel-db` | بکاپ خودکار هر ۵ دقیقه + بازیابی با هر راه‌اندازی |
| نگه‌بان داخل ورک‌فلو | هر ۱ دقیقه: پنل مرده = استارت، تونل مرده = وصل مجدد |

## 📦 ریپوها

- پنل: https://github.com/morymahrad-hue/config-panel
- بکاپ دیتابیس (خصوصی): https://github.com/morymahrad-hue/panel-db

## 🔐 نکته‌ی توکن

توکن `ghp_...` فعلی **را Revoke نکن** — موتور بکاپ خودکار است. اگر روزی خواستی عوضش کنی: توکن جدید بساز → Settings → Secrets → Actions → `BACKUP_TOKEN` را آپدیت کن → بعد توکن قبلی را حذف کن.
