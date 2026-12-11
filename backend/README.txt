بک‌اند استاتیک پنل کانفیگ‌ساز روی GitHub
=====================================

این پوشه توسط scripts/build-github-backend.mjs ساخته و روی شاخه gh-pages منتشر می‌شود.
آدرس دائمی: https://morymahrad-hue.github.io/config-panel/backend/

چه چیزی این‌جاست (دائمی، هیچ‌وقت عوض نمی‌شود):
  api/health.json، api/panel-status.json، api/users/<id>.json
  s/<token>/  ← لینک سابسکریپشن هر کاربر (base64)، /links، /clash، /singbox، /info

چه چیزی این‌جا نیست و نمی‌تواند باشد:
  پروسس Node، ورود ادمین با رمز، پورت 8443، ارتقای WebSocket تونل.
  GitHub Pages فقط فایل استاتیک سرو می‌کند؛ این محدودیت خود GitHub است.
  به همین دلیل «پنل زنده» و «هسته Xray» روی runner اجرا می‌شوند و دامنه‌شان
  خودکار در همین فایل‌ها منتشر می‌شود تا پنل همیشه به سالم‌ترین تونل وصل شود.
