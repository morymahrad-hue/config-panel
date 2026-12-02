# 🔗 لینک‌های فعال — پنل کانفیگ ساز

> ✅ **تست اتصال واقعی VLESS+WS+TLS از روی دامنه‌ی گیت‌هاب پاس شد** (HTTP 200 از داخل تونل تا example.com)

---

## 🖥 لینک پنل — دامنه‌ی گیت‌هاب (Codespaces)

**https://improved-potato-p7p79rxxrwvxcrqw-3000.app.github.dev**

ورود: `admin` / `admin1234` (فوراً از ⚙️ تنظیمات عوضش کن)

## 📱 سابسکریپشن (v2rayNG / Streisand / v2rayN)

```
https://improved-potato-p7p79rxxrwvxcrqw-3000.app.github.dev/s/b7698486d86929e93b8afe79
```

## ⚡ کانفیگ مستقیم VLESS

```
vless://3e9ca2d5-632c-40d9-b16d-84d648cd2cfb@improved-potato-p7p79rxxrwvxcrqw-3000.app.github.dev:443?encryption=none&security=tls&sni=improved-potato-p7p79rxxrwvxcrqw-3000.app.github.dev&fp=chrome&type=ws&host=improved-potato-p7p79rxxrwvxcrqw-3000.app.github.dev&path=%2Fmainws#testuser | Main VLESS
```

---

## ⏰ نکته‌ی مهم Codespaces

- کداسپیس بعد از **۳۰ دقیقه بی‌کاری** خودش خاموش می‌شود (پیش‌فرض گیت‌هاب).
- برای افزایش: **github.com/settings/codespaces** ← Default idle timeout ← تا ۲۴۰ دقیقه
- بعد از هر خاموش/روشن، **همین URL برمی‌گردد** و پنل خودکار دوباره بالا می‌آید (postStart).
- پنل روی دامنه `app.github.dev` است — این دامنه معمولاً از ایران باز می‌شود.

## 🧪 تست‌شده

| تست | نتیجه |
|---|---|
| سلامت پنل از دامنه گیت‌هاب | ✅ HTTP 200 |
| هندشیک WebSocket | ✅ 101 |
| احراز هویت VLESS | ✅ |
| خروجی HTTP از داخل تونل (example.com) | ✅ 200 |
| سابسکریپشن Base64 | ✅ |

## 📦 ریپو

https://github.com/morymahrad-hue/config-panel — شامل ۴ ورک‌فلوی Actions (CI ✓ / Docker→GHCR / Deploy VPS / Deploy HF) برای دیپلوی دائمی.
