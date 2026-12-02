# راهنمای انتشار دائمی پنل کانفیگ ساز

این ریپو یک **پنل مدیریت کانفیگ Xray** است؛ فقط سایت استاتیک نیست و برای کار واقعی به Node.js و هسته Xray نیاز دارد. به همین دلیل GitHub Pages فقط صفحه وضعیت را میزبانی می‌کند، نه خود پنل را.

## مسیرهای انتشار

| روش | کاربرد | وضعیت |
|---|---|---|
| GitHub Actions + Serveo/localtunnel | دسترسی سریع و رایگان | خودکار هر ۶ ساعت |
| GHCR (`ghcr.io/morymahrad-hue/config-panel`) | ایمیج دائمی چندمعماری | با هر push به main |
| VPS با Docker | پایدارترین حالت دائمی | با Secrets فعال می‌شود |
| Hugging Face Space | هاست رایگان دائمی‌تر | با Secrets فعال می‌شود |
| GitHub Pages | صفحه وضعیت و لینک پنل | خودکار |

## Secrets لازم در GitHub

مسیر: **Settings → Secrets and variables → Actions → New repository secret**

### حداقلی برای Runner

- `ADMIN_PASS`: رمز ادمین پنل. اگر خالی بماند، از `ADMIN_PASS_SHA256` تعریف‌شده در workflow استفاده می‌شود. برای تغییر رمز، Secret با نام `ADMIN_PASS` بسازید.
- `SERVEO_SSH_KEY`: کلید خصوصی Ed25519 برای Serveo؛ کلید عمومی آن باید در کنسول Serveo ثبت شده باشد.
- `SERVEO_HOST`: نام ساب‌دامنه/هاست رزروشده؛ پیش‌فرض `mahradpanel`.
- `LT_SUBDOMAIN`: ساب‌دامنه localtunnel؛ پیش‌فرض `mahradpanel`.

### پشتیبان‌گیری دیتابیس

- `BACKUP_REPO`: مثل `morymahrad-hue/panel-db` (ترجیحاً خصوصی)
- `BACKUP_TOKEN`: توکن GitHub با دسترسی خواندن/نوشتن محتوا

### دیپلوی VPS

- `VPS_HOST`، `VPS_USER`، `VPS_SSH_KEY`، `VPS_PORT` (اختیاری)

### Hugging Face

- `HF_TOKEN` و `HF_SPACE`

## انتشار بدون حساب با Cloudflare Tunnel

Runner اگر Secret با نام `SERVEO_SSH_KEY` تنظیم نشده باشد، ابتدا `cloudflared` را نصب می‌کند و با quick tunnel آدرسی مثل `https://xxxx.trycloudflare.com` می‌سازد؛ نیازی به حساب Cloudflare یا Secret نیست. این آدرس با هر اجرا تغییر می‌کند و به‌صورت خودکار در صفحه وضعیت Pages و commit status با context `panel-url` منتشر می‌شود.

## اتصال به Serveo با حساب GitHub

1. وارد [console.serveo.net](https://console.serveo.net) شوید و **Sign in with GitHub** را بزنید.
2. در بخش **SSH Keys** یک کلید عمومی Ed25519 اضافه کنید.
3. کلید خصوصی متناظر را در Secret با نام `SERVEO_SSH_KEY` قرار دهید.
4. در بخش **Domains** هاست `mahradpanel` یا هاست دلخواه را رزرو کنید.
5. اگر نام هاست متفاوت است، Secret با نام `SERVEO_HOST` را تنظیم کنید.

> اگر `SERVEO_SSH_KEY` تنظیم نشده باشد، Runner به‌ترتیب از **Cloudflare Tunnel (quick tunnel بدون حساب)**، **localhost.run** و در نهایت **localtunnel** استفاده می‌کند. لینک این سرویس‌ها ممکن است پس از هر اجرا تغییر کند.
>
> localtunnel پیش از نمایش پنل یک صفحه هشدار ضدفیشینگ با درخواست IP میزبان نشان می‌دهد؛ برای مرورگرها Cloudflare Tunnel یا Serveo انتخاب بهتری است.

## نکات امنیتی

- توکن GitHub و رمز پنل را هرگز داخل کد یا فایل‌های عمومی commit نکنید.
- توکن ارسالی در گفت‌وگو را پس از اتمام کار باطل و دوباره بسازید.
- پنل مدیریت را در دسترس عموم با رمز ضعیف رها نکنید.
- برای استفاده دائمی واقعی، VPS با HTTPS و دیسک persistent بهترین گزینه است.
