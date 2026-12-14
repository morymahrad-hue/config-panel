---
title: Config Panel
emoji: 🛰️
colorFrom: indigo
colorTo: cyan
sdk: docker
app_port: 3000
pinned: false
---
# 🛰️ پنل کانفیگ ساز

پنل مدیریت کامل و فارسی برای ساخت و توزیع **کانفیگ‌های واقعی** با هسته **Xray** — شامل VLESS، VMess، Trojan و Shadowsocks، سابسکریپشن استاندارد، خروجی Clash و sing-box، QR و پنل ادمین RTL.

> این پروژه فقط یک سایت استاتیک نیست؛ بک‌اند Node.js و هسته Xray دارد. بنابراین **GitHub Pages فقط صفحه وضعیت را میزبانی می‌کند** و پنل از طریق GitHub Actions، Docker/GHCR، VPS یا Hugging Face اجرا می‌شود.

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
  - `/s/<token>/info` — اطلاعات کاربر
  - هدرهای استاندارد `subscription-userinfo` و `profile-title`
- **QR** برای همه کانفیگ‌ها و سابسکریپشن
- **سرورهای خارجی**: هاست/پورت/SNI سرور واقعی خودت را ثبت کن و اینباندها را وصل کن
- وضعیت و لاگ هسته Xray، ری‌استارت از پنل، دانلود `xray-config.json`
- بکاپ و بازیابی خودکار دیتابیس روی GitHub
- بدون وابستگی runtime خارجی — فقط Node.js خالص

## 🚀 اجرای سریع (محلی)

```bash
node server.js
# یا
npm start

# پنل:  http://localhost:3000
# ورود: admin / admin1234  ← بلافاصله عوضش کن
```

برای تغییر نام کاربری/رمز ادمین از طریق محیط:

```bash
ADMIN_USER=admin ADMIN_PASS='یک-رمز-قوی' node server.js
# اعمال اجباری روی دیتابیس موجود:
ADMIN_USER=admin ADMIN_PASS='یک-رمز-قوی' ADMIN_PASS_FORCE=1 node server.js
```

برای کانفیگ واقعی محلی، باینری Xray را در پوشه `xray/` بگذار (در داکر خودکار انجام می‌شود):

```bash
mkdir -p xray
curl -fsSL -o /tmp/xray.zip https://github.com/XTLS/Xray-core/releases/latest/download/Xray-linux-64.zip
unzip -o /tmp/xray.zip xray geoip.dat geosite.dat -d xray
chmod +x xray/xray
```

## 🐳 داکر

```bash
# اجرای مستقیم از GHCR
docker compose up -d

# یا بیلد محلی
docker compose up -d --build
```

ایمیج عمومی:

```text
ghcr.io/morymahrad-hue/config-panel:latest
ghcr.io/morymahrad-hue/config-panel:v1.1.0
```

## ☁️ انتشار دائمی با GitHub Actions

ورک‌فلوها:

| Workflow | فایل | کاری که می‌کند |
|---|---|---|
| CI | `ci.yml` | تست سینتکس، اجرا، لاگین امن و Docker build |
| Build & Publish Docker | `docker-publish.yml` | بیلد چندمعماری و پوش به GHCR |
| Panel Runner | `panel-runner.yml` | اجرای پنل و Xray روی runner و انتشار با Cloudflare/Serveo/localhost.run/localtunnel |
| GitHub Pages | `index.html` + `pages/` | انتشار صفحه وضعیت روی GitHub Pages (legacy Pages از ریشه main) |
| Deploy to VPS | `deploy-vps.yml` | دیپلوی خودکار ایمیج روی سرور با SSH |
| Deploy to Hugging Face | `deploy-hf.yml` | انتشار روی HF Space با SDK داکر |

### آدرس ثابت با localtunnel

Runner ابتدا تونل را با ساب‌دامنه ثابت `mahradpanel` می‌سازد (`LT_SUBDOMAIN`). اگر این نام آزاد باشد، لینک پنل همیشه `https://mahradpanel.loca.lt` است و با ری‌استارت رانر عوض نمی‌شود. اگر نام تصادفی برگردد، اسکریپت یک‌بار دیگر با نام ثابت تلاش می‌کند و سپس به گزینه‌های بعدی می‌رود. بازدید مرورگر در localtunnel یک‌بار صفحه هشدار ضدفیشینگ نشان می‌دهد؛ درخواست‌های غیرمرورگری (سابسکریپشن، کلاینت‌ها) مستقیم عبور می‌کنند.

### Cloudflare Tunnel بدون حساب (پیشنهادی برای شروع)

Runner به‌صورت خودکار آخرین باینری `cloudflared` را نصب می‌کند و با یک **quick tunnel** آدرس `https://<random>.trycloudflare.com` می‌سازد؛ نه حساب Cloudflare لازم است و نه Secret. اگر Serveo تنظیم نشده باشد، این گزینه اول است. آدرس در هر اجرا عوض می‌شود و صفحه وضعیت Pages خودکار آن را به‌روز می‌کند.

### انتشار سریع با Serveo

1. وارد [console.serveo.net](https://console.serveo.net) شوید و **Sign in with GitHub** را بزنید.
2. یک کلید SSH Ed25519 بسازید:
   ```bash
   ssh-keygen -t ed25519 -C "config-panel-serveo" -f serveo_ed25519
   ```
3. محتوای `serveo_ed25519.pub` را در بخش SSH Keys کنسول Serveo ثبت کنید.
4. در GitHub → Settings → Secrets and variables → Actions این Secretها را بسازید:

   | Secret | مقدار |
   |---|---|
   | `ADMIN_PASS` | رمز قوی ادمین پنل (اختیاری؛ در نبود آن از `ADMIN_PASS_SHA256` داخل workflow استفاده می‌شود) |
   | `ADMIN_PASS_SHA256` | جایگزین امن‌تر: هش SHA-256 رمز ادمین (اختیاری) |
   | `SERVEO_SSH_KEY` | محتوای کامل فایل خصوصی `serveo_ed25519` |
   | `SERVEO_HOST` | نام هاست رزروشده؛ پیش‌فرض `mahradpanel` |
   | `LT_SUBDOMAIN` | ساب‌دامنه localtunnel؛ پیش‌فرض `mahradpanel` |

5. از تب Actions، ورک‌فلوی **Panel Runner** را اجرا کنید.

ترتیب تونل‌ها: **localtunnel با نام ثابت `mahradpanel.loca.lt`** → Serveo → Cloudflare → localhost.run. اگر نام ثابت localtunnel آزاد باشد، آدرس پنل بین اجراها تغییر نمی‌کند؛ در غیر این صورت به ترتیب سراغ گزینه‌های بعدی می‌رود. برای دیدن آدرس زنده، صفحه GitHub Pages ریپو یا لاگ Actions را ببینید.

> **نکته درباره localtunnel:** این سرویس قبل از نمایش پنل، یک صفحه هشدار ضدفیشینگ نشان می‌دهد و از بازدیدکننده می‌خواهد IP میزبان تونل را وارد کند (برای هر IP هر ۷ روز یک‌بار). کلاینت‌های VPN و درخواست‌های غیرمرورگری این صفحه را نمی‌بینند، اما بازکردن پنل در مرورگر با Cloudflare Tunnel یا Serveo تجربه تمیزی دارد.

### پشتیبان‌گیری دیتابیس

| Secret | مقدار |
|---|---|
| `BACKUP_REPO` | مثل `username/panel-db`؛ ترجیحاً خصوصی |
| `BACKUP_TOKEN` | توکن GitHub با دسترسی خواندن/نوشتن محتوا |

پنل هر ۵ دقیقه دیتابیس را بکاپ می‌گیرد و هنگام راه‌اندازی بازیابی می‌کند.

### دیپلوی روی VPS

| Secret | مقدار |
|---|---|
| `VPS_HOST` | آی‌پی یا دامنه سرور |
| `VPS_USER` | کاربر SSH (معمولاً root) |
| `VPS_SSH_KEY` | کلید خصوصی SSH |
| `VPS_PORT` | پورت SSH (اختیاری — پیش‌فرض 22) |
| `VPS_GHCR_TOKEN` | توکن GHCR اگر پکیج خصوصی است (اختیاری) |

سپس Variable با نام `VPS_ENABLED=true` بسازید و ورک‌فلوی **Deploy to VPS** را اجرا کنید.

> برای pull بدون لاگین، پکیج GHCR را Public کنید یا `VPS_GHCR_TOKEN` را تنظیم کنید.

### دیپلوی رایگان روی Hugging Face

| Secret | مقدار |
|---|---|
| `HF_TOKEN` | توکن با دسترسی write از huggingface.co/settings/tokens |
| `HF_SPACE` | `username/space-name` |

Variable با نام `HF_ENABLED=true` بسازید و ورک‌فلوی **Deploy to Hugging Face** را اجرا کنید.

### خروجی با آی‌پی ایران (Iran exit)

پنل می‌تواند ترافیک کاربران را از یک **اینباند با آی‌پی ایران** عبور دهد تا
سایت‌های ایرانی (بانک، دولت، اسنپ، دیوار…) با آی‌پی داخلی دیده شوند، در حالی
که بقیه ترافیک از سرور خارج می‌رود.

1. در تب **سرورها** یک سرور با آی‌پی/دامنه ایران بسازید: `host`, `port`,
   `UUID`, `network` (ws/grpc/httpupgrade/tcp) و `path`. (همان UUID/مسیر روی
   سرور ایران هم باید در Xray تنظیم شده باشد.)
2. در **تنظیمات → خروجی با آی‌پی ایران** تیک بزنید و همان سرور را انتخاب کنید.
3. حالت را انتخاب کنید:
   - **همه ترافیک از ایران**: خروجی پیش‌فرض = ایران.
   - **فقط سایت‌های ایرانی**: دامنه‌های `ir` و `geosite:category-ir` از ایران،
     بقیه مستقیم.
4. ذخیره کنید؛ هسته ~۱ ثانیه بعد بازنویسی می‌شود.

**بدون قطعی (failover):** هسته با `observatory` هر ۲۰ ثانیه مسیر ایران را
probe می‌کند و با balancer `leastPing` بین `iran-exit` و `direct` انتخاب می‌کند؛
اگر اینباند ایران بمیرد، ترافیک خودکار مستقیم می‌شود و کانفیگ‌ها قطع نمی‌شوند.
وضعیت در داشبورد («مسیر خروج ترافیک») و در `/api/core` دیده می‌شود.

**نیاز واقعی:** یک سرور/VPS با آی‌پی ایران. بدون آن، گزینه خاموش می‌ماند و
همه‌چیز مثل قبل مستقیم کار می‌کند.

### بک‌اند دائمی روی خودِ دامنه github.io (backend/)

هر نسخه از داده‌های پنل به‌صورت **فایل استاتیک روی همان دامنه دائمی** منتشر می‌شود:

```
https://<owner>.github.io/config-panel/backend/api/health.json
https://<owner>.github.io/config-panel/backend/api/panel-status.json
https://<owner>.github.io/config-panel/backend/api/users/<id>.json
https://<owner>.github.io/config-panel/backend/s/<token>/        ← لینک سابسکریپشن
https://<owner>.github.io/config-panel/backend/s/<token>/links|clash|singbox|info
```

- سازنده: `scripts/build-github-backend.mjs` — با همان هسته‌ی `lib/configs.js` که
  سرور زنده استفاده می‌کند، پس خروجی دقیقاً یکسان است (VLESS/VMess/Trojan/SS،
  Clash، sing-box، base64).
- ناشر: `scripts/publish-github-backend.mjs` — فقط پوشه `backend/` را در شاخه
  `gh-pages` عوض می‌کند؛ فرانت و 404 دست‌نخورده می‌مانند.
- اجراکننده: استپ «انتشار بک‌اند دائمی روی GitHub» در `panel-runner.yml`
  (هر بار که runner بالا می‌آید، بعد از هر ری‌استارت و هر ۵ دقیقه وضعیت تازه
  می‌شود).
- پنل اول از `backend/api/panel-status.json` آدرس داده را می‌گیرد؛ اگر تونل زنده
  پاسخ ندهد، داشبورد/کاربران/کانفیگ‌ها از همین فایل‌های دائمی خوانده می‌شوند و
  هیچ خطای «Failed to fetch» نشان داده نمی‌شود.

**محدودیت صادقانه:** GitHub Pages فقط فایل سرو می‌کند؛ نمی‌تواند پروسس Node،
ورود با رمز، پورت 8443 یا ارتقای WebSocket تونل را اجرا کند. بنابراین «داده» و
«لینک سابسکریپشن» دائمی است، اما *اجرای زنده‌ی هسته Xray* و *تغییرات* (ساخت کاربر،
تغییر رمز) روی runner انجام می‌شود و پنل خودکار بین این دو سوئیچ می‌کند.

### بک‌اند دائمی روی Cloudflare Workers (رله)

**`github.io` نمی‌تواند بک‌اند باشد**: GitHub Pages فقط فایل استاتیک سرو می‌کند،
`node server.js` اجرا نمی‌کند، WebSocket را عبور نمی‌دهد و پورت ۸۴۴۳ ندارد.
هر کسی بگوید بک‌اند Xray روی github.io کار می‌کند اشتباه می‌گوید.

برای یک **آدرس دائمی که واقعاً کار می‌کند**، رلهٔ آماده در `cloudflare/` را منتشر کنید:

```bash
npm i -g wrangler && wrangler login
cd cloudflare && wrangler deploy
# → https://config-panel-relay.<sub>.workers.dev  (همیشه ثابت)
```

سپس در پنل → تنظیمات → **دامنه ثابت کانفیگ‌ها** همان آدرس را بگذارید.
از آن لحظه، کانفیگ‌های کاربران روی یک دامنه ثابت ساخته می‌شوند و با عوض شدن تونل
هیچ‌وقت نمی‌میرند؛ رله خودش آدرس سالم بعدی را پیدا می‌کند.

جزئیات: `cloudflare/README.md`

### لینک دائمی پنل روی GitHub Pages (همیشه باز)

فرانت پنل روی GitHub Pages منتشر می‌شود و آدرسش **هرگز عوض نمی‌شود**:

```
https://<owner>.github.io/config-panel/panel/
```

- صفحه وضعیت (آدرس زنده بک‌اند + وضعیت آنلاین): `https://<owner>.github.io/config-panel/`
- آدرس بک‌اند از `panel-status.json` خوانده می‌شود (هم شاخه `panel-status` و هم `docs/` روی `main`)؛ رانر بعد از هر انتشار هر دو را به‌روز می‌کند.
- اگر بک‌اند برای چند دقیقه بالا نباشد، همان لینک Pages باز می‌ماند، پیام می‌دهد و هر ۳۰ ثانیه خودکار دوباره وصل می‌شود — کاربر هرگز صفحه خطای مرورگر (1033/502) نمی‌بیند.
- ورود از همین دامنه Pages کار می‌کند: بک‌اند کوکی `SameSite=None; Secure` می‌دهد و CORS فقط برای `*.github.io` باز است (`PAGES_ORIGIN` قابل تنظیم است).

برای دامنه دلخواه (Custom domain) در Settings → Pages یک دامنه ثبت کنید؛ لینک Pages همچنان به همان دامنه سرو می‌شود.

### آدرس دائمی ۹۰+ روزه (تنها راه واقعی دائم)

تونل‌های رایگان (localtunnel / trycloudflare / localhost.run / Serveo) **آدرس ثابت همراه با تضمین دسترس‌پذیری نمی‌دهند**؛ هر کدام ممکن است 502، قطعی یا خطای 1033 بدهد. برای «۹۰ روز بدون قطع و بدون تغییر آدرس» پنل باید روی سروری با IP ثابت و یک دامنه اجرا شود.

**VPS با یک دستور (HTTPS خودکار + ری‌استارت خودکار):**

```bash
# روی سرور (Ubuntu/Debian با Docker)
curl -fsSLO https://raw.githubusercontent.com/morymahrad-hue/config-panel/main/deploy-vps.sh
sudo bash deploy-vps.sh panel.example.com
```

این اسکریپت کانتینر پنل را از GHCR بالا می‌آورد (restart always + healthcheck)، Caddy را برای HTTPS خودکار اجرا می‌کند، `PUBLIC_HOST`/`PANEL_URL` را روی دامنه ثابت می‌گذارد (تا لینک کانفیگ‌ها و سابسکریپشن‌ها همیشه روی همان دامنه باشد) و رمز ادمین تصادفی را در `/opt/config-panel/credentials.txt` نگه می‌دارد.

پورت‌های لازم: **80/443** (پنل) و **8443** (VLESS/VMess/Trojan/SS). دامنه باید رکورد A به IP سرور داشته باشد.

**Hugging Face Space (بدون سرور، آدرس ثابت):** README دارای `sdk: docker` و `app_port: 3000` است؛ با `HF_TOKEN` و `HF_SPACE` ساخته می‌شود و آدرس `https://<owner>-<space>.hf.space` ثابت می‌ماند. محدودیت: فقط پورت 3000 باز است، پس VLESS باید روی WebSocket باشد.

### نصب دستی روی VPS (بدون اکشن)

```bash
bash install.sh ghcr.io/morymahrad-hue/config-panel:latest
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

- رمز پیش‌فرض `admin1234` را فوراً از **تنظیمات** یا با `ADMIN_PASS` عوض کنید
- پنل را پشت HTTPS (nginx/caddy/Cloudflare) نگه دارید
- توکن ساب کلید همه کانفیگ‌های کاربر است؛ با **ریست توکن** بچرخانید
- پورت SSH سرور را با فایروال محدود کنید و فقط 3000/8443 و 22 را باز بگذارید
- توکن GitHub و رمزها را در کد commit نکنید؛ از GitHub Secrets استفاده کنید
- رمز پیش‌فرض با `ADMIN_PASS`/`ADMIN_PASS_SHA256` جایگزین می‌شود؛ صفحه ورود فقط یک هشدار عمومی نشان می‌دهد و رمز واقعی را افشا نمی‌کند

## 📁 ساختار

```text
server.js              ← کل بک‌اند (Node خالص)
public/index.html      ← پنل ادمین (SPA فارسی RTL)
public/qr.js           ← مولد QR (MIT)
test-vless.js          ← تست end-to-end تونل VLESS
scripts/run-tunnel.sh  ← اجرای پنل + Serveo/localtunnel + نگه‌بان
pages/                 ← صفحه وضعیت GitHub Pages
docs/                  ← مستندات و وضعیت انتشار
xray/                  ← باینری هسته Xray (runtime)
data/                  ← دیتابیس JSON و کانفیگ Xray (runtime)
.github/workflows/     ← CI + GHCR + Runner + Pages + VPS + HF
Dockerfile / docker-compose.yml / install.sh
```

## ⚠️ سلب مسئولیت

این پروژه برای دسترسی آزاد و حفظ حریم خصوصی کاربران ساخته شده است. مسئولیت نحوه استفاده، رعایت قوانین محلی و مدیریت سرور بر عهده خود کاربر است.
