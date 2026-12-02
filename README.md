---
title: Config Panel
emoji: 🛰️
colorFrom: indigo
colorTo: cyan
sdk: docker
app_port: 7860
pinned: false
---

# 🛰️ پنل کانفیگ ساز

پنل مدیریت کامل و فارسی برای ساخت و توزیع **کانفیگ‌های واقعی** با هسته **Xray** — شامل VLESS، VMess، Trojan و Shadowsocks، سابسکریپشن استاندارد، خروجی Clash و sing-box، QR و پنل ادمین RTL.

## ✨ امکانات

- **پنل ادمین فارسی** (RTL، دارک مود) با احراز هویت سشن و محدودیت تلاش ورود
- **مدیریت اینباندها**: ۴ پروتکل، پورت داخلی/عمومی، مسیر WS، SNI، TLS، اتصال به سرور خارجی
- **مدیریت کاربران**: توکن سابسکریپشن اختصاصی، تاریخ انقضا (با قطع خودکار)، فعال/غیرفعال، تمدید، ریست توکن، حذف
- **کانفیگ واقعی**: هسته Xray داخل پنل اجرا می‌شود و با هر تغییر خودکار ری‌استارت می‌شود
- **سابسکریپشن استاندارد**:
  - `/s/<token>` — خروجی Base64 (v2rayNG، v2rayN، Streisand و…)
  - `/s/<token>/clash` — YAML آماده برای Clash Meta / Mihomo
  - `/s/<token>/singbox` — JSON آماده برای sing-box / SFI / SFA
  - `/s/<token>/links` — لینک‌های خام
  - هدرهای استاندارد `subscription-userinfo` و `profile-title`
- **QR** برای همه کانفیگ‌ها و سابسکریپشن
- **سرورهای خارجی**: هاست/پورت/SNI سرور واقعی خودت را ثبت کن و اینباندها را وصل کن
- وضعیت و لاگ هسته Xray، ری‌استارت از پنل، دانلود `xray-config.json`
- بدون هیچ وابستگی خارجی — فقط Node.js خالص (حتی npm لازم نیست)

## 🚀 اجرای سریع (محلی)

```bash
node server.js
# پنل:  http://localhost:3000
# ورود: admin / admin1234  ← بلافاصله عوضش کن
```

برای کانفیگ واقعی محلی، باینری Xray را در پوشه `xray/` بگذار (در داکر خودکار انجام می‌شود):

```bash
curl -fsSL -o /tmp/xray.zip https://github.com/XTLS/Xray-core/releases/latest/download/Xray-linux-64.zip
unzip -o /tmp/xray.zip xray -d xray && chmod +x xray/xray
```

## 🐳 داکر

```bash
docker compose up -d
```

## ☁️ دیپلوی با GitHub Actions

### ۱) ساخت ریپو و پوش

```bash
cd config-panel
git init -b main
git add -A
git commit -m "پنل کانفیگ ساز"
git remote add origin https://github.com/<USERNAME>/<REPO>.git
git push -u origin main
```

### ۲) ورک‌فلوها

| Workflow | فایل | کاری که می‌کند |
|---|---|---|
| CI | `ci.yml` | تست سینتکس + اجرا + چک سلامت و لاگین |
| Build & Publish Docker | `docker-publish.yml` | بیلد ایمیج (شامل هسته Xray) و پوش به GHCR |
| Deploy to VPS | `deploy-vps.yml` | SSH به سرور، pull ایمیج و آپدیت خودکار |
| Deploy to Hugging Face | `deploy-hf.yml` | پوش ریپو به اسپیس رایگان HF (Docker) |

### ۳) Secrets موردنیاز

**دیپلوی روی VPS (شخصی):**

| Secret | مقدار |
|---|---|
| `VPS_HOST` | آی‌پی یا دامنه سرور |
| `VPS_USER` | کاربر SSH (معمولاً root) |
| `VPS_SSH_KEY` | کلید خصوصی SSH (`cat ~/.ssh/id_ed25519`) |
| `VPS_PORT` | پورت SSH (اختیاری — پیش‌فرض 22) |
| `VPS_GHCR_TOKEN` | توکن GHCR اگر پکیج خصوصی است (اختیاری) |

> اگر پکیج خصوصی است، در GitHub → Packages → پکیج ایمیج → Package settings → Change visibility → Public کن تا سرور بدون لاگین pull کند.

**دیپلوی رایگان روی Hugging Face:**

| Secret | مقدار |
|---|---|
| `HF_TOKEN` | توکن با دسترسی write از huggingface.co/settings/tokens |
| `HF_SPACE` | `username/space-name` (اسپیس با SDK=Docker بساز) |

بعد از اولین push، از تب Actions می‌توانی همه ورک‌فلوها را دستی (workflow_dispatch) هم اجرا کنی.

### ۴) نصب دستی روی VPS (بدون اکشن)

```bash
bash install.sh ghcr.io/<USERNAME>/<REPO>:latest
```

## 🖥 اتصال به سرور واقعی

1. تب **سرورها** → افزودن سرور (هاست، پورت، SNI، امنیت)
2. تب **اینباندها** → ساخت/ویرایش اینباند → انتخاب سرور
3. لینک کانفیگ‌های همه کاربران خودکار به هاست سرور اشاره می‌کنند

## 🧪 تست واقعی بودن کانفیگ

```bash
node test-vless.js              # تست محلی هندشیک WS + تونل VLESS تا example.com
TARGET=public PUB_HOST=8443-xxxx.e2b.app node test-vless.js   # تست از مسیر عمومی
```

## 🔐 امنیت

- رمز پیش‌فرض `admin1234` را فوراً از **تنظیمات** عوض کنید
- پنل را پشت HTTPS (nginx/caddy/Cloudflare) نگه دارید
- توکن ساب کلید همه کانفیگ‌های کاربر است؛ با **ریست توکن** بچرخانید
- پورت SSH سرور را با فایروال محدود کنید و فقط 3000/8443 و 22 را باز بگذارید

## 📁 ساختار

```
server.js              ← کل بک‌اند (Node خالص)
public/index.html      ← پنل ادمین (SPA فارسی RTL)
public/qr.js           ← مولد QR (MIT)
test-vless.js          ← تست end-to-end تونل VLESS
xray/                  ← باینری هسته Xray (runtime)
data/                  ← دیتابیس JSON و کانفیگ Xray (runtime)
.github/workflows/     ← CI + بیلد داکر + دیپلوی VPS + دیپلوی HF
Dockerfile / docker-compose.yml / install.sh
```

## ⚠️ سلب مسئولیت

این پروژه برای دسترسی آزاد و حفظ حریم خصوصی کاربران ساخته شده است. مسئولیت نحوه استفاده، رعایت قوانین محلی و مدیریت سرور بر عهده خود کاربر است.
