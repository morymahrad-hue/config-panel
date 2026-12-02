# 🔗 لینک‌های پنل کانفیگ ساز

## وضعیت انتشار

- صفحه وضعیت دائمی GitHub Pages:
  **https://morymahrad-hue.github.io/config-panel/**
- ریپو:
  **https://github.com/morymahrad-hue/config-panel**
- ایمیج دائمی GHCR:
  **ghcr.io/morymahrad-hue/config-panel:latest**
- Actions:
  **https://github.com/morymahrad-hue/config-panel/actions**

## 🖥 پنل زنده

آدرس پنل به‌صورت خودکار از وضعیت آخرین اجرای **Panel Runner** خوانده می‌شود.
آدرس فعلی/پشتیبان:

**https://mahradpanel.loca.lt**

ورود: `admin` و رمز تعریف‌شده در `ADMIN_PASS` (در حالت بدون Secret: `admin1234` — فوراً تغییر دهید).

> **نکته:** Runnerهای GitHub Actions موقتی هستند. برای لینک کاملاً ثابت و پایدار، از هاست رزروشده در Serveo یا VPS با دامنه اختصاصی استفاده کنید. صفحه GitHub Pages فقط وضعیت و لینک را نشان می‌دهد و خود پنل Node.js/Xray را اجرا نمی‌کند.

## 🛠 معماری انتشار

| جزء | نقش |
|---|---|
| GitHub Actions «Panel Runner» | اجرای پنل و Xray هر ۶ ساعت روی runner تازه |
| Serveo | تونل SSH با هاست رزروشده (نیازمند `SERVEO_SSH_KEY`) |
| localtunnel | تونل پشتیبان در صورت نبود کلید Serveo |
| نگه‌بان `scripts/run-tunnel.sh` | بررسی سلامت پنل و تونل و اتصال مجدد |
| GHCR | ایمیج دائمی `linux/amd64` و `linux/arm64` |
| GitHub Pages | صفحه وضعیت دائمی و لینک پنل |
| `BACKUP_REPO` / `BACKUP_TOKEN` | بکاپ خودکار دیتابیس هر ۵ دقیقه و بازیابی هنگام شروع |

## 📦 دیپلوی دائمی پیشنهادی

برای پایداری واقعی، یک VPS با داکر و HTTPS بهترین گزینه است:

```bash
bash install.sh ghcr.io/morymahrad-hue/config-panel:latest
```

یا با GitHub Actions و Secrets با نام‌های `VPS_HOST`، `VPS_USER`، `VPS_SSH_KEY` و متغیر `VPS_ENABLED=true`.

## 🔐 امنیت

توکن GitHub و رمزها را داخل ریپو قرار ندهید. توکنی که در گفت‌وگو یا جای عمومی افشا شده را باطل و دوباره بسازید.
