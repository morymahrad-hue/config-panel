# 🚀 راهنمای Push ریپو به GitHub — قدم‌به‌قدم

بسته‌ی آماده در فایل **`config-panel.zip`** کنار همین راهنماست (۴۶ کیلوبایت، همه ۱۶ فایل شامل پوشه‌ی مخفی `.github/workflows`).

---

## گام ۱ — ساخت توکن (PAT)

1. برو به: **https://github.com/settings/tokens**
2. **Generate new token → Generate new token (classic)** را بزن
3. Note: هر چیزی (مثلاً `config-panel`) — Expiration: مثلاً ۷ روز
4. ✅ تیک **repo** و ✅ تیک **workflow** را حتماً بزن (بدون «workflow»، push فایل‌های اکشن با خطا ۴۰۳ رد می‌شود)
5. **Generate token** → توکن `ghp_...` را کپی کن (فقط یک‌بار نمایش داده می‌شود)

> توکن Fine-grained هم جواب می‌دهد: Repository access → Only select repositories؛ Permissions → Contents: Read & Write + Workflows: Read & Write

---

## گام ۲ — دانلود و آماده‌سازی

فایل `config-panel.zip` را از همین صفحه (Workspace) دانلود کن و اکسترکت کن:

```bash
unzip config-panel.zip
cd config-panel
```

---

## گام ۳ — ساختن ریپو در GitHub

1. برو به **https://github.com/new**
2. Repository name: `config-panel`
3. وضعیت: **Public** ✅ (انتخاب تو)
4. هیچ تیک اضافه‌ای (README / .gitignore / license) نزن — ریپو باید خالی باشد
5. **Create repository**

---

## گام ۴ — Push (سه راه، هر کدام راحت‌تری)

### راه A — با git (پیشنهادی)

```bash
cd config-panel
git init -b main
git add -A
git commit -m "پنل کانفیگ ساز v1.0.0"
git remote add origin https://github.com/USERNAME/config-panel.git
git push -u origin main
```

> موقع پرسیدن Username: نام کاربری گیت‌هاب — Password: **همان توکن PAT** (نه رمز اکانت!)

### راه B — با GitHub CLI (اگر gh داری)

```bash
cd config-panel
gh auth login          # توکن PAT را پیست کن
gh repo create config-panel --public --source=. --push
```

### راه C — بدون نصب git (آپلود وب)

در صفحه‌ی ریپوی تازه‌ساخته، لینک **«uploading an existing file»** را بزن و همه‌ی فایل‌ها و پوشه‌ها را بکش داخل (شامل پوشه‌ی `.github` — در ویندوز اگر ندیدی‌اش، از تب View گزینه‌ی Hidden items را فعال کن) → **Commit changes**.

> اگر مرورگر اجازه‌ی درگ پوشه‌ی مخفی نداد: بعداً Add file → Upload files و محتویات `.github/workflows` را جداگانه آپلود کن.

---

## گام ۵ — بعد از Push چه اتفاقی می‌افتد؟

| خودکار | کجا ببینی |
|---|---|
| ورک‌فلو **CI** اجرا می‌شود (تست سینتکس + اجرا + لاگین) | تب **Actions** → CI |
| ورک‌فلو **Build & Publish Docker** ایمیج می‌سازد | تب **Actions** → green tick → پکیج در پروفایل |
| ایمیج آماده: `ghcr.io/USERNAME/config-panel:latest` | تب **Packages** |

### پکیج GHCR را عمومی کن (برای دیپلوی رایگان سرور)
GitHub → پروفایل → **Packages** → `config-panel` → Package settings → **Change visibility → Public**

### دیپلوی دائمی (اختیاری)

**روی VPS خودت:** Settings → Secrets and variables → Actions → New repository secret:
`VPS_HOST` / `VPS_USER` / `VPS_SSH_KEY` (محتوای `cat ~/.ssh/id_ed25519`) / اختیاری: `VPS_PORT`, `VPS_GHCR_TOKEN`
→ تب Actions → **Deploy to VPS** → Run workflow

**رایگان روی Hugging Face:** اسپیس جدید با SDK=Docker بساز، سپس Secrets:
`HF_TOKEN` (از huggingface.co/settings/tokens) و `HF_SPACE` (مثل `USERNAME/config-panel`)
→ تب Actions → **Deploy to Hugging Face** → Run workflow

---

## عیب‌یابی خطاهای رایج

| خطا | علت و حل |
|---|---|
| `remote: Permission to ... denied` | Username/توکن اشتباه؛ توکن باید تیک repo داشته باشد |
| `refusing to allow ... workflow scope` | توکن تیک **workflow** ندارد — توکن جدید بساز |
| `Authentication failed` | در قسمت Password باید توکن باشد نه رمز اکانت |
| `Repository not found` | نام ریپو/یوزرنیم در URL اشتباه است |
| اکشن‌ها اجرا نشدند | ریپو نباید خالی push شود؛ مطمئن شو `.github/workflows` آپلود شده |

---

## گام آخر — خبرم کن! 🎯

بعد از push، **آدرس ریپو** (مثل `https://github.com/USERNAME/config-panel`) را همین‌جا بفرست تا من آنلاین چک کنم:
- ✅ درستی فایل‌ها و ورک‌فلوها
- ✅ نتیجه‌ی اجرای CI
- ✅ ساخته‌شدن ایمیج GHCR
- و مرز بعدی دیپلوی را باهم جلو می‌بریم
