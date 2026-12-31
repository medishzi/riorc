# riORC — Retrofit & Intelligent ORC Copilot

غربالگری اولیه بازیابی حرارت با سیکل رانکین آلی (۱۰ تا ۱۵۰ کیلووات).

## اجرای سریع (بدون سرور)
فایل `web/index.html` را در مرورگر باز کنید. همه محاسبات داخل مرورگر انجام می‌شود و پوشه `web` را می‌توان مستقیم روی GitHub Pages یا هر هاست استاتیک گذاشت.

## اجرای سرور و API
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload      # http://127.0.0.1:8000
```
یا با Docker: `docker build -t riorc . && docker run -p 8000:8000 riorc`

| مسیر | کار |
|---|---|
| `GET /api/meta` | سیالات، ورودی‌ها و محدوده‌ها |
| `POST /api/calculate` | `{"fluid":"R1233zdE","inputs":{"t_source":160}}` |
| `POST /api/compare` | رتبه‌بندی سیالات |
| `POST /api/quick` | تخمین سریع با مدل جانشین |
| `POST /api/ask` | `{"question":"..."}` |
| `POST /api/batch` | متن CSV ورودی، CSV خروجی |

متغیرهای محیطی: `RIORC_API_KEYS` (کلیدهای مجاز با ویرگول، هدر `X-API-Key`)، `ANTHROPIC_API_KEY` و `RIORC_LLM_MODEL` (اختیاری، برای بازنویسی متن گزارش).

## امکانات نسخه ۲
- چهار چیدمان: ساده، با بازیاب (recuperator)، با گرمکن تغذیه بسته و باز
- دو هدف طراحی: بیشترین توان خالص یا بیشترین راندمان حرارتی
- کنترل pinch در کل پیش‌گرمکن، تحلیل اگزرژی، دیاگرام T-s و T-Q، شماتیک زنده فرایند
- ۱۴ سیال

## امکانات نسخه ۵
- میز کار جدید ماشین‌حساب با زبانه‌ها و نوار شاخص‌ها
- نقشه امکان‌پذیری (دما × دبی)، دیاگرام جریان اگزرژی، لینک اشتراک طرح
- هزینه وابسته به اندازه: `cost_exp` و `fixed_cost` (فرض غربالگری، قابل تغییر)

## امکانات نسخه ۴
- انتخاب اولیه اکسپندر (اسکرال، اسکرو، توربین شعاعی)
- صفحه اول ایتالیایی `web/it.html`؛ با تغییر متن `index.html` آن را هم به‌روز کنید

## امکانات نسخه ۳
- شبیه‌سازی یک سال با بار متغیر (CSV: `hours,t_source,m_source,t_cool_in`)
- بازه عدم‌قطعیت P10/P50/P90 و نمودار حساسیت
- `python3 tools/validate_coolprop.py` برای مقایسه با CoolProp (روی سیستم خودتان؛ `pip install CoolProp`)

## انتشار روی GitHub Pages
فایل `.github/workflows/static.yml` پوشه `web` را منتشر می‌کند. در Settings ← Pages منبع باید `GitHub Actions` باشد.
پوشه `.github` مخفی است؛ موقع آپلود دستی مطمئن شوید نسخه موجود در مخزن حذف نشود.

## ساختار
```
backend/   موتور Python، API و تست‌ها
web/       سایت و موتور JavaScript
ml/        آموزش مدل جانشین و تولید داده وب
data/      سیالات و وزن‌های مدل
docs/      توضیح مدل و برنامه اعتبارسنجی
```

## تست
```bash
python3 -m unittest discover -s backend/tests
```
(تست‌ها به numpy/scikit-learn نیاز ندارند؛ برای تست تطابق دو موتور Node.js لازم است.)

پس از تغییر سیالات یا پیش‌فرض‌ها: `python3 ml/export_web_data.py` و `python3 ml/train_surrogate.py` (این دومی scikit-learn و numpy می‌خواهد).

## پیش از انتشار
- ایمیل دریافت درخواست پایلوت را در `web/assets/js/config.js` بگذارید.
- مسیر FastAPI، آداپتور CoolProp، Docker و بازنویسی با LLM **اجرا و آزمایش نشده‌اند**.
- مدل را با پایان‌نامه و CoolProp اعتبارسنجی کنید (`docs/model.md`).
- حساب کاربری، محدودیت نسخه رایگان و پرداخت پیاده‌سازی نشده‌اند.
- محاسبات در مرورگر انجام می‌شود، پس کد موتور برای بازدیدکننده قابل دیدن است. اگر هسته باید محرمانه بماند، سایت را به API سرور وصل کنید.
