<div align="center" dir="rtl">

<img src="../../app/src/assets/app-icon.png" width="112" alt="أيقونة SkitchCraft">

# SkitchCraft

### Capture. Annotate. Share.

**الطريقة السريعة والمجانية والمفتوحة المصدر لشرح أي شيء بصورة.**<br>
التقط شاشتك، وضع سهمًا، وأخفِ ما هو خاص، وعلّق على ملف PDF، ثم انتقل إلى ما بعده، على macOS وWindows وLinux.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · **العربية** · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/ar/hero.png" alt="SkitchCraft أثناء التعليق على لقطة شاشة للوحة معلومات: سهم، ومربع توضيحي، وتمييز، وختم، وعناوين بريد إلكتروني مموّهة بالبكسل" width="100%">

</div>

<div dir="rtl">

---

## لماذا SkitchCraft؟

في معظم الأحيان لا تحتاج إلى محرر صور. تحتاج إلى أن **تُري شخصًا ما شيئًا**: خللًا في صفحة، أو الزر الصحيح للنقر عليه، أو البند الذي ينبغي تعديله في عقد، أو الصورة التي اخترتها. صُمّم SkitchCraft لهذه اللحظة بالذات.

- ⚡ **فوري.** يفتح في لمح البصر ويبقى سريعًا حتى مع صور بدقة 200 ميغابكسل، بفضل محرك Rust ومُصيِّر بلاطات يعتمد على المعالج الرسومي.
- 🎯 **بديهي.** شريط واحد من الأدوات، وأسهم كبيرة ودودة، ولا لوحة طبقات تحتاج إلى تعلّمها. إذا كنت قد استخدمت Skitch فأنت تعرفه بالفعل.
- 🔒 **خاص.** كل شيء يتم على حاسوبك. بلا حساب، وبلا رفع، وبلا اشتراك. عمليات الإخفاء تُدمج في البكسلات نفسها ويجري التحقق منها عند التصدير.
- 📄 **أكثر من لقطات الشاشة.** علّق على ملفات PDF، وصحّح خطأً مطبعيًا في نص PDF نفسه، وتصفّح مجلدًا كاملًا، وقارن بين صورتين، وأجرِ تعديلًا سريعًا.
- 🌍 **في كل مكان.** تطبيقات بتجربة أصلية على macOS وWindows وLinux، بـ 22 لغة.
- 💸 **مجاني ومفتوح المصدر.** إلى الأبد.

## جولة سريعة

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="التعليق على منظر طبيعي بالمظهر الداكن مع فتح لوحة الملصقات والأختام"><br>
<b>علّق على أي شيء.</b> أسهم (مستقيمة أو منحنية)، ونصوص، ومستطيلات، وأشكال بيضوية، وقلم وقلم تمييز، وأرقام الخطوات، وأختام وملصقات رموز تعبيرية، لكلٍّ منها حدّ متباين ليظهر بوضوح على أي خلفية. مظهران فاتح وداكن.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="ملف PDF من صفحتين مفتوح مع تمييز نتائج البحث وشريط الصفحات"><br>
<b>ملفات PDF بحق.</b> افتح ملفات PDF وعلّق عليها واحفظها بكل الأدوات. حدّد النص الحقيقي وانسخه، وابحث فيه، وتتبّع روابطه، بل وعدّل سطرًا من النص في مكانه: يُحفظ كنص حقيقي، بخط الصفحة نفسه.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="مجلد يضم صورًا وملف PDF في عرض الشبكة"><br>
<b>عارض صور حقيقي.</b> افتح مجلدًا، لا «مكتبة». تصفّح الصور بشريط الصور، وانتقل إلى الشبكة (⌘J)، ورتّب حسب الاسم أو التاريخ أو الحجم أو الأبعاد، واقرأ بيانات EXIF وGPS، وقارن بين صورتين جنبًا إلى جنب.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="لوحة الأوامر فوق صورة معلّق عليها"><br>
<b>لوحة المفاتيح أولًا.</b> كل إجراء على بُعد ⌘K واحد في لوحة الأوامر، ولكل أداة اختصار بحرف واحد، ويمكن للأزرار أن تعرض اختصاراتها أثناء تعلّمها.
</td>
</tr>
</table>

## الميزات

### 📸 الالتقاط
- **منطقة أو نافذة أو الشاشة كاملة**، مع اختصارات عامة (⇧⌘2 للمنطقة، ⇧⌘1 للشاشة) تعمل حتى عندما يكون SkitchCraft في الخلفية.
- **الصق** أي صورة من الحافظة (⌘V) أو **أفلِت** ملفًا على النافذة.
- Linux: يستخدم أداة لقطات الشاشة الخاصة بسطح المكتب لديك (Spectacle وGNOME Screenshot وgrim + slurp وmaim وscrot…).

### ✏️ التعليق
- **أسهم** مستقيمة أو منحنية، برؤوس مستدقة على طراز Skitch.
- **نص** بهالة تلقائية، فيبقى مقروءًا على الصور المزدحمة.
- **أشكال**: مستطيلات (بزوايا مستديرة أو بدونها) وأشكال بيضوية، بحدود أو معبّأة.
- **قلم وقلم تمييز**، و**أرقام الخطوات** (1، 2، 3…) للدروس التعليمية.
- **بقعة ضوء**: تعتيم كل شيء ما عدا منطقة واحدة أو أكثر (مستطيل أو شكل بيضاوي)، مع شدة قابلة للتعديل.
- **المكبّر** (الوضع المتقدم): مستطيل أو شكل بيضاوي يعرض ما خلفه مكبّرًا (من 1.5× إلى 6×).
- **قياس** (الوضع المتقدم): يقيس مسافة بالبكسل عند السحب، أو عرض عنصر وارتفاعه عند النقر عليه (تُكتشف حوافه تلقائيًا)؛ وبالبكسل المنطقي أيضًا للقطات Retina. يمكن ختم القياس على الصورة كسهم أبعاد.
- **أختام**: موافق عليه، مرفوض، تحذير، معلومة، ملاحظة، حب، سري، معلّق، بتسميات قابلة للتحرير.
- **ملصقات رموز تعبيرية** من لوحة قابلة للبحث.
- حرّك أي عنصر وغيّر حجمه وأدره وأعد تلوينه وكرّره ورتّبه؛ والنمط يتبع تحديدك.
- **تراجع غير محدود**، إضافة إلى خط زمني لـ**سجل الإجراءات**: عُد إلى أي خطوة، أو تفرّع من نسخة سابقة إلى نافذة جديدة.

### 🕶️ إخفاء آمن
- **تمويه بالبكسل** أو **كتلة صلبة** أو **مسح**، في مستطيلات أو أشكال بيضوية، مع معاينة مباشرة.
- عمليات الإخفاء **تُدمج في بكسلات الصورة المصدَّرة ويجري التحقق منها**، ولا تُترك أبدًا كطبقة يمكن إزالتها. وعند حفظ مستند قابل للتحرير ما زال يحتوي على البكسلات المخفية يظهر تحذير للخصوصية.

### 📄 ملفات PDF
- افتح ملفات PDF متعددة الصفحات، وعلّق على أي صفحة بكل الأدوات، واحفظ مجددًا بصيغة PDF.
- **حدّد وانسخ وابحث** في النص الحقيقي للصفحة (⌘F، ⌘G / ⇧⌘G).
- **عدّل النص في مكانه**: انقر مرتين على سطر واكتب، فيُحفظ كنص حقيقي، بخط الصفحة نفسه إذا كان يحتوي على الحروف.
- روابط قابلة للنقر، والتنقل بين الصفحات (⌥↑ / ⌥↓)، ومستندات محمية بكلمة مرور.

### 🖼️ العرض والتصفح
- يفتح **الصور الضخمة فورًا**: هرم بلاطات يُعرض عبر المعالج الرسومي مع إدارة الألوان (ملفات ICC المضمّنة تُحوَّل إلى sRGB).
- **شريط صور المجلد** و**عرض الشبكة** مع ذاكرة مؤقتة للصور المصغّرة؛ وتظهر ملفات PDF في الشريط مع صفحاتها.
- **ملفات GIF وAPNG وWebP المتحركة** تُشغَّل ويمكن التعليق عليها بكل الأدوات؛ و**الفيديوهات** (MP4 وMOV وWebM) تُشغَّل ويمكن تدويرها أو قلبها.
- **المراقب** مع بيانات الكاميرا والعدسة والتعريض والتاريخ وGPS.
- **قارن** بين صورتين جنبًا إلى جنب مع تكبير وتحريك متزامنين.
- **انسخ النص من أي صورة** (على macOS، عبر التعرّف على النص على الجهاز).

### 🪄 تعديلات سريعة
- **قص** بنسب أبعاد محددة، مع **تسوية** و**تصحيح المنظور**.
- **أدر** بزاوية 90° أو بأي زاوية، و**اقلب**، و**غيّر الحجم**.
- **ضبط الألوان**: السطوع والتباين والتشبّع والتعريض ودرجة حرارة اللون.
- أوامر ذكية على الجهاز: **إزالة الخلفية** (macOS)، و**تكبير 2× / 4×**، و**توسيع اللوحة**، و**تسوية مستند**، و**إصلاح العيون الحمراء**. بلا أي سحابة.

### 💾 الملفات والمشاركة
- صدّر إلى **PNG وJPEG وWebP وTIFF وBMP وOpenRaster** و**PDF**، وإلى **GIF / APNG / WebP** متحركة.
- **مستندات `.skitchcraft` القابلة للتحرير**: أعد فتحها لاحقًا وسيظل كل سهم سهمًا. وهي ملفات OpenRaster في أساسها، فتستطيع تطبيقات أخرى عرضها.
- **انسخ** الصورة المسطّحة (⌘C)، أو **اسحبها** مباشرة من النافذة إلى محادثة أو رسالة بريد، أو استخدم قائمة **المشاركة** في النظام.
- **استرداد بعد الأعطال** يعيد إليك العمل غير المحفوظ عند التشغيل التالي؛ ويُكتشف أي تغيير خارجي في ملف مفتوح.

### 🧭 الراحة
- 22 لغة للواجهة، تتبع لغة نظامك أو تختارها من الإعدادات.
- مظهران فاتح وداكن، ونوافذ متعددة، وملء شاشة حقيقي، ومركز إشعارات مع إعدادات لكل نوع.
- مبني مع مراعاة إمكانية الوصول: تنقّل بلوحة المفاتيح في كل مكان، وعناصر تحكم مسمّاة.

## كيف يقارن بغيره

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| مجاني | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| مفتوح المصدر | ✅ | — | — | — | ✅ | ✅ |
| صيانة نشطة | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| التقاط الشاشة | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| أسهم ونصوص وأشكال وقلم تمييز | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| تمويه المعلومات الحساسة بالبكسل / بالطمس | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| التعليق على ملفات PDF | ✅ | ✅ | — | — | — | — |
| تعديل نص ملف PDF | ✅ | — | — | — | — | — |
| نسخ النص من صورة (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| عارض مجلدات مع شريط صور وشبكة | ✅ | — | — | — | — | — |
| فتح ملفات GIF المتحركة والتعليق عليها | ✅ | — | — | — | — | — |
| القص والتدوير وتغيير الحجم وضبط الألوان | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| الالتقاط بالتمرير | — | — | ✅ | ✅ | — | ✅ |
| تسجيل الشاشة | — | — | ✅ | — | — | ✅ |

✅ نعم · ◐ جزئيًا · — لا

¹ توقّف Skitch لنظام Windows. ² مجاني مع ترخيص مدفوع اختياري. ³ على macOS فقط حاليًا.

*استنادًا إلى التوثيق العام لكل منتج حتى نوفمبر 2026. هل لاحظت خطأً؟ يُرجى فتح بلاغ (issue).*

**ليست في القائمة بعد:** الالتقاط بالتمرير وتسجيل الشاشة وروابط السحابة مدرجة في خارطة الطريق. يركّز SkitchCraft أولًا على إتقان مهام الصور اليومية، دون اتصال بالإنترنت.

## احصل على SkitchCraft

SkitchCraft في مرحلة تجريبية. يحصل المختبرون على ملفات التثبيت من [skitchcraft.com](https://skitchcraft.com):

| النظام | ملف التثبيت |
|---|---|
| macOS (Apple silicon وIntel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (أي توزيعة), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) أو Flatpak |

يحدّث التطبيق نفسه بنفسه، ما عدا نسخة Flatpak: ثبّت ملف `.flatpak` الجديد فوق القديم (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

يمكنك أيضًا بناؤه من الشيفرة المصدرية في دقائق قليلة (انظر [التطوير](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## اختصارات لوحة المفاتيح

| الإجراء | macOS | Windows / Linux |
|---|---|---|
| لوحة الأوامر | ⌘K | Ctrl+K |
| التقاط منطقة / الشاشة | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| فتح صورة / مجلد | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| لصق صورة | ⌘V | Ctrl+V |
| نسخ الصورة المعلّق عليها | ⌘C | Ctrl+C |
| حفظ / حفظ باسم | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| حفظ مستند قابل للتحرير | ⌥⌘S | Ctrl+Alt+S |
| عرض الشبكة / المراقب | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| البحث في ملف PDF | ⌘F | Ctrl+F |
| الأدوات: تحديد، سهم، نص، شكل، قلم، إخفاء، قص، قياس، خطوة | V A T R P B C M N | V A T R P B C M N |
| كل الاختصارات | ⌘/ | Ctrl+/ |

<details>
<summary><b>نصائح وحدود تستحق المعرفة</b></summary>

- **ملء الشاشة** (⌃⌘F على macOS، ⌘↩ في غيره، الزر الأخضر، قائمة «نافذة»): تملأ النافذة الشاشة كاملة بلا زوايا مستديرة ولا شريط شفاف، وتعود إلى إطارها السابق عند الخروج. والأمر نفسه عبر كل المسارات.
- **الإشعارات** لها قائمة ثابتة من الأنواع (حفظ، التقاط، حافظة، تحرير، تغيير ملف، PDF، مشاركة، نص، التطبيق، خطأ). تعرضها **الإعدادات ▸ الإشعارات** كلها دائمًا؛ ويمكن عرض كل نوع كإشعار منبثق، أو كتمه (يبقى في مركز الإشعارات فقط)، أو إخفاؤه. يمكن كتم الأخطاء لكن لا يمكن إخفاؤها أبدًا. ويجمع المركز (⌥⌘N) الإدخالات حسب النوع، الأحدث أولًا، مع زر «مسح» لكل نوع.
- **نص PDF** هو النص الحقيقي للصفحة: اسحب للتحديد، وانقر مرتين على كلمة، وانقر ثلاثًا على سطر، و⌘A يحدّد نص الصفحة، و⌘C ينسخه مع فواصل أسطره (وتُنسخ الصورة عندما لا يكون هناك تحديد).
- **تعديل نص PDF**: بأداة «نص» انقر على سطر، أو اضغط Enter على تحديد، أو انقر بزر الفأرة الأيمن ▸ تحرير النص. يُغيَّر السطر في مكانه ويُحفظ كنص حقيقي بخط الصفحة نفسه إذا كان يحتوي على الحروف، وإلا بأقرب خط قياسي. الحدود: يمكن نسخ الأسطر المائلة والأسطر من اليمين إلى اليسار لكن لا يمكن تعديلها؛ والنص داخل كائنات XObject للنماذج أو خطوط Type 3 يُغطّى بدل أن يُزال عند الحفظ؛ وحفظ ملف PDF محمي بكلمة مرور مرفوض.
- **البحث في PDF والصفحات**: يفتح ⌘F شريط البحث على كل الصفحات (⌘G / ⇧⌘G للنتيجة التالية / السابقة، وEsc للإغلاق؛ ولا يُرسم التمييز على صفحة عُدّلت صورتها). يغيّر ⌥↑ / ⌥↓ أو PageUp / PageDown الصفحة؛ ويعرض شريط الحالة «Page n of m» ويقبل رقم صفحة. ويطلب ملف PDF المحمي بكلمة مرور كلمة المرور.
- **الشبكة** هي ⌘J (أما ⌘G فيبحث عن النتيجة التالية في ملف PDF).

</details>

---

<a id="development"></a>

## التطوير

SkitchCraft تطبيق [Tauri 2](https://v2.tauri.app/): نواة Rust (فك الترميز، وإدارة الألوان، وهرم البلاطات، ومُرسِّم التعليقات، وكاتب PDF) وواجهة React + TypeScript مع مُصيِّر بلاطات WebGL2.

المتطلبات: rustup (سلسلة الأدوات المثبّتة في `rust-toolchain.toml` تُثبَّت تلقائيًا)، وNode.js 22+، وGNU make، و[متطلبات منصة Tauri 2](https://v2.tauri.app/start/prerequisites/) (أدوات سطر أوامر Xcode على macOS؛ وMSVC Build Tools وWebView2 على Windows، واستخدم Git Bash لتشغيل `make`؛ وWebKitGTK 4.1 وGTK 3 على Linux، انظر أدناه).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

لقطات الشاشة في README تُولَّد من الواجهة على الخلفية التجريبية (mock backend) بصور نموذجية: انظر [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

على Debian أو Ubuntu، ثبّت مكتبات النظام أولًا:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

على Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

لبناء كل ملفات تثبيت Linux، بما فيها Flatpak، على Linux أو على Mac (داخل Docker):

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

يبني `make bundle` حزم `.deb` و`.rpm` و`.AppImage`. ملاحظات:

- **التقاط الشاشة** يستخدم أداة لقطات الشاشة الخاصة بسطح المكتب، الموجودة في `PATH`: `spectacle` (KDE)، أو `gnome-screenshot` (GNOME)، أو `grim` + `slurp` (Sway وHyprland)، أو على X11: `maim` أو `scrot` أو `import` من ImageMagick. تعرض الإعدادات الأداة المستخدمة. وإذا لم تكن أي منها مثبّتة يتعطّل الالتقاط.
- **اختصارات الالتقاط العامة** موثوقة على X11 فقط. أما على Wayland فقد لا تعمل إلا عندما تكون إحدى نوافذ SkitchCraft في التركيز؛ فاستخدم أزرار الالتقاط أو اختصارًا من سطح المكتب بدلًا من ذلك.
- **نافذة فارغة** مع بعض تعريفات بطاقات الرسوم (غالبًا NVIDIA على Wayland): شغّل التطبيق بالأمر `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- تستخدم أختام الرموز التعبيرية خط *Noto Color Emoji* إذا كان مثبّتًا، وإلا فالرسومات المرفقة.
- **Flatpak**: يستخدم الالتقاط أداة لقطات الشاشة المثبّتة على الحاسوب (عبر `flatpak-spawn --host`). يستخدم تسجيل الشاشة وتحرير الفيديو `ffmpeg` الخاص بمنصّة GNOME، وقد تنقصه بعض الترميزات؛ إن فشلا، فاستخدم AppImage أو `.deb` أو `.rpm`.

### بنية المستودع

```text
crates/sc-engine     decode, orientation, ICC→sRGB, tile pyramid, image store, thumbnails
crates/sc-annotate   annotation model + CPU rasterizer for flattened export
crates/sc-edit       image edits (crop, rotate, resize, color, on-device smart commands)
crates/sc-capture    screen capture and global shortcuts
crates/sc-folder     folder scanning, sorting, thumbnail disk cache
crates/sc-pdf        PDF saving: annotations, edited text, flattened pages
crates/sc-ora        OpenRaster and .skitchcraft documents
crates/sc-meta       EXIF / GPS metadata
crates/sc-db         SQLite recents and crash-recovery snapshots
crates/sc-bench      headless benchmark (synthetic and real images)
app/                 React + TypeScript UI (WebGL2 tile renderer, annotation overlay)
app/src-tauri        Tauri 2 shell (commands + sc:// tile protocol)
```

### المستندات

| المستند | الغرض |
|---|---|
| [docs/PRD.md](../PRD.md) | متطلبات المنتج والبنية المستهدفة |
| [docs/decisions.md](../decisions.md) | القرارات الهندسية ومتى تجب إعادة النظر فيها |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | ما الذي يصمد بعد رحلة ذهاب وإياب عبر ORA |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | عقود الوحدات (واجهات Rust البرمجية، وIPC، وبروتوكول `sc://`) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | أسئلة الأداء ومعايير الإنهاء وإجراء الاختبار المعياري |

## المساهمة

نرحّب بتقارير الأخطاء والأفكار والترجمات وطلبات السحب (pull requests). قبل فتح طلب سحب، شغّل `make check` (التنسيق، وفحوص الأسلوب، وفحوص الأنواع، وكل الاختبارات). نصوص الواجهة موجودة في `app/src/i18n/locales/`، ملف واحد لكل لغة، مع النص الإنجليزي كمفتاح.

## الشكر والتقدير

يقوم SkitchCraft على أكتاف [Tauri](https://tauri.app/) و[pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0) و[lopdf](https://github.com/J-F-Liu/lopdf) و[tiny-skia](https://github.com/RazrFalcon/tiny-skia) و[resvg](https://github.com/linebender/resvg) والرسومات الفنية لـ [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT). وقد استلهم من Skitch، تطبيق التعليق على الصور المحبوب. SkitchCraft مشروع مستقل، وليس تابعًا لشركة Evernote ولا مدعومًا منها؛ وSkitch علامة تجارية لمالكها.

## الترخيص

يُنشَر SkitchCraft بموجب [رخصة MIT](../../LICENSE). تحتفظ الرسوم المضمّنة برخصتها الخاصة: [Fluent Emoji](../../assets/emoji/LICENSE) (MIT) و[Fluent UI System Icons](../../assets/icons/LICENSE) (MIT) و[Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) و[خط Gabarito](../../site/public/fonts/OFL.txt) للموقع (SIL Open Font License 1.1).

</div>
