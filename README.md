# WESAM FASHION — Jordan Girls’ Closet

سوق عربي للأزياء الجديدة والمستعملة في الأردن. تنشر المستخدمات الإعلانات، ويحفظن القطع في المفضلة، ويتواصلن عبر محادثات خاصة. الأسعار بالدينار الأردني. يعمل السوق المنشور على Cloudflare Workers وD1 بواجهة HTML وCSS وJavaScript عربية متجاوبة.

[فتح السوق](https://khaznat-banat-al-urdun.khazna-banat-jo.workers.dev) · [دليل التشغيل والنشر](cloudflare/README.md)

## التشغيل المحلي باستخدام Cursor أو Codex

افتح جذر المستودع باستخدام Node.js 24. لا يحتاج التطبيق إلى تثبيت حزم للتشغيل المحلي.

```sh
npm run dev:wesam
npm run test:wesam
npm test
```

يفتح خادم التطوير على [localhost:3004](http://localhost:3004). ينشئ SQLite محلية مستقلة في `data/wesam-dev.sqlite`. استخدم حسابات وأرقامًا مخصصة للاختبار. يحاكي اختبار v3 ترقية قاعدة قديمة، ويتحقق من الصلاحيات والبحث والصور والمحادثات. يشغّل `npm test` اختبارات نسخة Node/SQLite السابقة.

## بنية المستودع

| المسار | الوظيفة |
| --- | --- |
| `cloudflare/web/` | الواجهة والأصول وصفحة السياسات |
| `cloudflare/worker.mjs` | توجيه API وتطبيق صلاحيات السوق والإدارة |
| `cloudflare/validation.mjs` و`cloudflare/integrations.mjs` | التحقق من المدخلات وتكاملات الدخول والتنبيهات |
| `cloudflare/schema.sql` و`cloudflare/migrations/` | مخطط D1 وترقياته |
| `cloudflare/dev.mjs` و`cloudflare/smoke-test.mjs` | المحاكاة المحلية واختبارات المسارات الأساسية |
| `server.js` و`src/` و`public/` | التطبيق المحلي السابق المعتمد على Node وSQLite |

## المساهمات والنشر

أنشئ فرعًا للتغيير وشغّل الاختبارات، ثم استخدم GitHub لمراجعة الفرق. تتطلب ترقيات قاعدة الإنتاج تسجيل نقطة Time Travel خاصة أولًا والتحقق من سلامة البيانات. ارفع إصدار Worker مستقلًا واحتفظ بمعرّف الإصدار السابق قبل نقله إلى الإنتاج. تبقى أسرار الخدمات وملفات إعداد الحساب وملفات قواعد البيانات خارج Git. راجع [خطوات Cloudflare والإعدادات](cloudflare/README.md).
