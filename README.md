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
