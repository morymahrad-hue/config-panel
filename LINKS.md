# 🔗 لینک‌های فعال — پنل کانفیگ ساز (دیپلوی‌شده)

> وضعیت: ✅ اجرا و **تست اتصال واقعی پاس شده** — تونل VLESS+WS+TLS از اینترنت عمومی تا example.com (HTTP 200)

---

## ۱) پنل مدیریت (همین الان باز کن)

**https://boys-services-mike-burst.trycloudflare.com**

| | |
|---|---|
| 👤 نام کاربری | `admin` |
| 🔑 رمز عبور | `admin1234` ← از بخش ⚙️ تنظیمات فوراً عوضش کن |

---

## ۲) سابسکریپشن — این لینک را در کلاینت VPN اضافه کن

کاربر آماده: `testuser` (اعتبار ۳۰ روز، سهمیه ۵۰GB)

| خروجی | لینک |
|---|---|
| Base64 (v2rayNG / v2rayN / Streisand) | `https://boys-services-mike-burst.trycloudflare.com/s/6db5152c4ebcde5082f9a638` |
| Clash Meta / Mihomo | `https://boys-services-mike-burst.trycloudflare.com/s/6db5152c4ebcde5082f9a638/clash` |
| sing-box | `https://boys-services-mike-burst.trycloudflare.com/s/6db5152c4ebcde5082f9a638/singbox` |
| لینک‌های خام | `https://boys-services-mike-burst.trycloudflare.com/s/6db5152c4ebcde5082f9a638/links` |

## ۳) کانفیگ مستقیم VLESS (کپی → Import از کلیپ‌بورد)

```
vless://c597546e-bf6b-4ed8-9240-92be5debcf5e@manga-chess-hopefully-exclusive.trycloudflare.com:443?encryption=none&security=tls&sni=manga-chess-hopefully-exclusive.trycloudflare.com&fp=chrome&type=ws&host=manga-chess-hopefully-exclusive.trycloudflare.com&path=%2Fmainws#testuser%20%7C%20Main%20VLESS
```

- سرور: `manga-chess-hopefully-exclusive.trycloudflare.com` — پورت `443` — TLS با گواهی معتبر Cloudflare
- شبکه: `ws` — مسیر: `/mainws`

---

## ۴) راهنمای سریع کلاینت‌ها

| پلتفرم | کلاینت | روش |
|---|---|---|
| اندروید | v2rayNG | Subscription ➕ → لینک Base64 را بچسبان → Update |
| iOS | Streisand / V2Box / Shadowrocket | Config ➕ → لینک ساب یا اسکن QR از پنل |
| ویندوز | v2rayN / Nekoray | Subscribe → Add → لینک ساب |
| مک | V2Box / FoXray | لینک ساب |
| Clash Meta | هر پنل Clash | لینک `/clash` |

QR هم در پنل آماده است: کاربران → کانفیگ‌ها → دکمه 📱

---

## ۵) عمر این دیپلوی

- ⏳ تونل‌های فعلی **trycloudflare.com موقتی‌اند** (بدون اکانت) و تا وقتی این نشست باز است زنده‌اند؛ بستن/ری‌استارت سندباکس = لینک‌های جدید.
- ♾ برای پنل **دائمی ۲۴/۷**:
  - ریپو `config-panel` کاملاً آماده push است (۴ ورک‌فلوی GitHub Actions: CI، Docker→GHCR، Deploy to VPS، Deploy to HF).
  - `git push` به GitHub کن — یا اگر `HF_TOKEN` (huggingface.co/settings/tokens) به من بدهی، خودم به Hugging Face Space (رایگان) دیپلوی می‌کنم.

## ۶) سرویس‌های در حال اجرا

| سرویس | پورت محلی | مسیر عمومی |
|---|---|---|
| پنل (Node خالص) | 3000 | تونل پنل ↑ |
| هسته Xray 26.11.9 | 8443 | تونل کانفیگ ↑ |
| cloudflared ×2 | — | https (فقط TCP) |
