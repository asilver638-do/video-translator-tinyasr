# جسر — مترجم الفيديو

واجهة عربية لتفريغ الفيديو وترجمته إلى العربية. يعتمد التفريغ على TinyASR عبر WebAssembly داخل المتصفح؛ لا يُرسل ملف الفيديو أو الصوت إلى الخادم. يرسل التطبيق نص المقاطع الناتج فقط إلى Cloudflare Worker، ويتصل الـWorker بـDeepSeek باستخدام `DEEPSEEK_API_KEY` محفوظًا كسرّ في إعدادات Cloudflare.

## ما تغيّر

- استبدال Whisper TinyASR مع تحميل حزمة اللغة المختارة عند أول استخدام فقط.
- إضافة قائمة لاختيار لغة الكلام، بما فيها لهجات عربية يدعمها النموذج.
- الإبقاء على الترجمة العربية عبر Worker، ومشاهدة الترجمة على الفيديو، وتنزيل ملف VTT.
- إضافة `assets/tinyasr.wasm` من مشروع TinyASR الرسمي. تُنزّل حزم اللغات وSilero VAD عند الحاجة من مستودع النموذج على Hugging Face.

## النشر

1. انشر ملفات المستودع على GitHub Pages من الفرع `main` ومجلد الجذر.
2. اضبط `DEEPSEEK_API_KEY` و`SITE_PASSWORD` كأسرار في بيئة Cloudflare Worker الموجودة، ولا تضفهما إلى ملفات الواجهة.
3. تأكد من أن أصل صفحة GitHub Pages موجود ضمن `SITE_ORIGINS` في `cloudflare/worker.js`.
4. جرّب مقطعًا قصيرًا على كل جهاز مستهدف. يلزم متصفح حديث يدعم WebAssembly و`DecompressionStream`; أول تنزيل لحزمة لغة يحتاج اتصالًا بالإنترنت، وقد تكون الحزمة نحو 30–38 ميغابايت.

## TinyASR والترخيص

TinyASR ومكوّن WebAssembly المرفق مرخّصان بموجب GNU GPL v3 أو أحدث. النص الكامل في [`assets/LICENSE-TinyASR.txt`](assets/LICENSE-TinyASR.txt)، والمصدر upstream هو [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr). راجع شروط الترخيص قبل توزيع أو نشر التطبيق، ووفّر المصدر المقابل للمكوّنات التي توزّعها.
