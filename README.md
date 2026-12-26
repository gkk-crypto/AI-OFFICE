# AI OFFICE

مكتب خدمات رقمية للأفراد يعمل بنموذج شبه تلقائي (Hybrid): ينفذ الذكاء الاصطناعي مسودات الخدمات، ثم يراجعها المدير ويعتمد التسليم.

## نموذج التشغيل الحالي

- واجهة متجر عربية لعرض الخدمات واستقبال طلبات الأفراد.
- قائمة خدمات وأسعار مصدرها الخادم، وليس المتصفح.
- أسعار أولية قابلة للتعديل في مصفوفة `PUBLIC_SERVICES` داخل `server.js`.
- الطلبات الجديدة تبقى غير مدفوعة ولا يبدأ تنفيذ AI قبل تأكيد الدفع يدويًا.
- الإيرادات في لوحة الإدارة تحتسب الطلبات المدفوعة فقط.
- لوحة الإدارة محمية بتسجيل دخول وجلسة خادم.
- التسليم يتطلب الدفع واجتياز مراجعة الجودة واعتماد المدير.

## الخدمات الأولية

- سيرة ذاتية احترافية: 59 ريالًا.
- خطاب تقديم وظيفي: 29 ريالًا.
- خطاب رسمي: 29 ريالًا.
- إعداد تقرير: 69 ريالًا.
- عرض PowerPoint: 89 ريالًا.
- محتوى وإعلان تسويقي: 49 ريالًا.

هذه أسعار تجريبية وليست أسعارًا نهائية معتمدة.

## الميزات

- 🤖 نظام موظفي ذكاء اصطناعي متخصصين
- 📋 إدارة شاملة للطلبات
- 💰 تتبع الإيرادات والمدفوعات
- 📊 لوحة معلومات تحليلية
- 🔄 سير عمل منظم من الاستقبال إلى التسليم
- 🌐 واجهة ويب عربية احترافية

## المتطلبات

- Node.js 16+
- npm أو yarn
- مفتاح API من OpenAI

## التثبيت والتشغيل

### 1. استنساخ المستودع
```bash
git clone https://github.com/gkk-crypto/AI-OFFICE.git
cd AI-OFFICE
```

### 2. تثبيت المكتبات
```bash
npm install
```

### 3. إعداد متغيرات البيئة
أنشئ ملف `.env` في جذر المشروع:
```bash
cp .env.example .env
```

ثم قم بتحرير ملف `.env` وأضف مفتاح API الخاص بك:
```
OPENAI_API_KEY=sk-...
OPENAI_MODEL=your_available_api_model_id
ADMIN_PASSWORD=your_long_unique_password
ADMIN_SESSION_SECRET=at_least_32_random_characters
PORT=10000
```

### 4. تشغيل الخادم
```bash
npm start
```

سيبدأ الخادم على `http://localhost:10000`

## API Endpoints

### Health Check
```
GET /api/health
```

### AI Status
```
GET /api/ai/status
```

### Dashboard
```
GET /api/dashboard
```

### Orders Management
```
GET /api/orders
GET /api/orders/:id
POST /api/orders
PUT /api/orders/:id
DELETE /api/orders/:id
POST /api/orders/:id/execute
```

### Order Status & Payment
```
PATCH /api/orders/:id/status
PATCH /api/orders/:id/payment
PATCH /api/orders/:id/quality
```

## التكوين على Render.com

```yaml
services:
  - type: web
    name: ai-office
    runtime: node
    plan: free
    buildCommand: npm install
    startCommand: npm start
```

### متغيرات البيئة المطلوبة على Render:
- `OPENAI_API_KEY`: مفتاح API من OpenAI.
- `OPENAI_MODEL`: معرف نموذج API متاح لحسابك.
- `ADMIN_PASSWORD`: كلمة مرور إدارة قوية وفريدة.
- `ADMIN_SESSION_SECRET`: سر عشوائي لا يقل عن 32 حرفًا.

## ملاحظات مهمة

- **لا تشارك مفتاح API الخاص بك علنًا**
- تأكد من أن لديك رصيد كافي في حسابك على OpenAI
- الحد الأقصى للطلب الواحد: 60 ثانية
- حد أقصى لحجم الملف: 20 ميجابايت

## الترخيص

هذا المشروع مفتوح المصدر


## روابط التشغيل

- واجهة العملاء: `/`
- دخول الإدارة: `/admin-login.html`
- لوحة الإدارة: `/admin.html` (تتطلب جلسة دخول صالحة)

## تنبيه الإطلاق

لا تنشر النسخة للعملاء قبل إعداد بوابة دفع فعلية، وتخزين دائم للطلبات والملفات، والتحقق من مفاتيح OpenAI، ومراجعة إعدادات Render. الطلبات الحالية تستقبل كطلبات غير مدفوعة فقط ولا تنفذ تلقائيًا.
