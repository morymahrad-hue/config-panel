# رله دائمی روی Cloudflare Workers

## چرا
GitHub Pages فقط فایل استاتیک می‌دهد و **نمی‌تواند بک‌اند یا WebSocket را اجرا کند**.
پس بک‌اند Xray هرگز روی `github.io` کار نمی‌کند (پورت ۸۴۴۳ و ارتقای WebSocket لازم است).

این Worker یک **آدرس دائمی و رایگان** می‌دهد که همیشه در دسترس است و ترافیک را —
از جمله WebSocket — به تونل سالم فعلی می‌فرستد. آدرسش هیچ‌وقت عوض نمی‌شود.

## استقرار با یک کلیک (بدون نصب چیزی)

اگر نمی‌خواهید wrangler نصب کنید:

1. برو به <https://dash.cloudflare.com/profile/api-tokens> → **Create Token** →
   قالب **Edit Cloudflare Workers** → بساز و توکن را کپی کن.
2. در حساب GitHub → **Settings → Secrets and variables → Actions** دو secret بساز:
   - `CLOUDFLARE_API_TOKEN` = همان توکن
   - `CLOUDFLARE_ACCOUNT_ID` = از صفحه Workers در داشبورد کلادفلر (Account ID)
3. تب **Actions** → workflow **Deploy relay Worker** → **Run workflow**.

بعد از حدود یک دقیقه، آدرس دائمی در تب Actions و در commit status با نام
`relay-deploy` نمایش داده می‌شود و به‌طور خودکار در فایل `relay.json` شاخه
`panel-status` ذخیره می‌شود. **پنل خودش هر ۵ دقیقه آن را می‌خواند و به‌عنوان
«دامنه ثابت کانفیگ‌ها» اعمال می‌کند** — هیچ کار دستی لازم نیست.

برای بررسی: `<worker-url>/__relay/health` و همچنین
`/api/persist-status` پنل باید `relayIsWorkers: true` بدهد.

## استقرار دستی (اختیاری)

```bash
# ۱) نصب ابزار
npm i -g wrangler

# ۲) ورود به حساب Cloudflare (رایگان)
wrangler login

# ۳) انتشار رله
cd cloudflare
wrangler deploy
# خروجی: https://config-panel-relay.<subdomain>.workers.dev
```

یا بدون نصب، از داشبورد: **Workers & Pages → Create → Worker** و محتوای
`relay-worker.js` را جای‌گذاری کنید.

## اتصال پنل به رله

1. آدرس Worker را باز کنید: `https://config-panel-relay.<sub>.workers.dev/__relay/health`
   باید `{"ok":true,"backend":"https://...trycloudflare.com"}` بدهد.
2. در پنل → تنظیمات → **دامنه ثابت کانفیگ‌ها** همین آدرس را بدون `https://` بگذارید.
3. از این پس همه کانفیگ‌ها روی این دامنه ساخته می‌شوند و **هرگز عوض نمی‌شوند**.

## چرا این دائمی است

| ویژگی | مقدار |
|---|---|
| هزینه | صفر (سهمیه رایگان ۱۰۰٬۰۰۰ درخواست/روز) |
| انقضا | ندارد |
| آدرس | ثابت، `*.workers.dev` |
| WebSocket | پشتیبانی می‌شود |
| قطعی تونل | Worker خودش آدرس سالم بعدی را پیدا می‌کند |

## محدودیت صادقانه
سهمیه رایگان Workers برای ترافیک خیلی سنگین (چند صد گیگ در ماه) کافی نیست؛
برای مصرف بالا Workers Paid ($5/ماه) بدون سقف است.
