# SkitchCraft Cloud: glossary

One word per concept, used the same way in the app, on the site and in the mails, in all 20 languages (22 in
the app: it has a Traditional Chinese and a European Portuguese of its own). It comes from issue #287, section 3.1
(vocabulary) and section 4 (translations).

## Rules

- **Use these words everywhere**: app (`app/src/i18n/locales/*.ts`), site and share page
  (`site/public/locales/*.js`), and the mails (built from the site's translations). When a new string names one of
  the concepts below, it uses the word of this page, in the form the language needs (case, plural, article).
- **Brand names stay as they are**: *SkitchCraft*, *SkitchCraft Cloud*, *Pro*. They are never translated or
  transliterated, in every script. Only the grammar around them changes (articles, suffixes, particles).
- **No figure inside a string.** Sizes, prices, counts, durations and dates come from placeholders (`{n}`, `{date}`,
  `{price}`…), filled from the service and formatted with `Intl`. Plural forms go through plural keys, or through the
  `Label: {n}` pattern that the files already use where the language has several plural forms.
- **Never "watermark".** The Free mark is *the SkitchCraft strip*, and the text sits next to a picture of it.
- **Wire names do not change** (`document`, `editable`, `watermarked`): they are never shown to the user.
- Prefer the word the files already use. Where an old word conflicts with this page, the "Replaces" notes list it:
  change it when the string is touched, and at the latest in the translation pass of the cloud work.

## The check

We write every translation ourselves, with no outside review (decision of #287). So the check is ours:

1. Each new string uses the words of this page.
2. Placeholders and plural forms pass the existing key tests (`cd app && npx vitest run`).
3. Each new screen, mail and page is looked at in **German** (long words: nothing cut or overflowing),
   **Arabic** (right to left: layout mirrored, brand names and placeholders isolated) and **Japanese** (compact:
   nothing reads too terse, no broken line in the middle of a word).

## The concepts

| # | Concept (English) | Meaning | Where |
| --- | --- | --- | --- |
| 1 | SkitchCraft Cloud | The service. Brand: never translated. | App, site, mails |
| 2 | Share link | The action and its button: turn the picture into a link. | App |
| 3 | link | The address a share gives. | Everywhere |
| 4 | Copy link | The button that copies the link. | App, share page, library |
| 5 | public page | The page anyone with the link sees (the "share page"). | Site, mails |
| 6 | Cloud library | The list of what was shared, in the app. Replaces "Shared links" and "full library". | App |
| 7 | Library | The same list on the web. Replaces "Your SkitchCraft library" as a name. | Site, mails |
| 8 | editable copy | The editable file uploaded with the picture, private to the owner. Replaces "full sync" (it is not continuous syncing). | Everywhere |
| 9 | Keep an editable copy | The label of the switch that uploads the editable copy. | App |
| 10 | the SkitchCraft strip | The thin "Made with SkitchCraft" band under Free pictures. Never "watermark". | Everywhere |
| 11 | Free | The plan's name, alone (plan table, chip). | Everywhere |
| 12 | Free plan | The plan named with the word "plan". | Everywhere |
| 13 | Pro | The paid plan. Brand-like: never translated. | Everywhere |
| 14 | folder | A private folder in the library. | App, library |
| 15 | tag | A private tag in the library. | App, library |
| 16 | Expires {date} / expiry | When a picture will be deleted. | App, library, mails |
| 17 | views | How many times the page or the file was seen. | App, library |
| 18 | storage | The space used, against the plan's quota. | App, library, mails |
| 19 | account | The SkitchCraft account (an e-mail address). | Everywhere |
| 20 | Sign in | Button and action. | Everywhere |
| 21 | Sign out | Button and action. | App, library |
| 22 | Delete account | Button and action. | App, library |
| 23 | Open in SkitchCraft | Opens the picture (or its editable copy) in the app. | Library, share page |
| 24 | device | A computer signed in to the account. | App, library, mails |
| 25 | picture | What is shared. The files already use one word for it; keep it. | Everywhere |

**Watch the key "Free".** The app already has a key `"Free"` for the free crop ratio ("Libre", "Frei", "自由"…). The
plan name needs its own key, for example `"Free plan"`, or a key in a sentence; never reuse `"Free"`.

## Conflicts found in the current files

Every locale has the same four old words, to replace when the strings are rewritten:

- app "Shared links" (and "Open Shared links", "Shared links…") → *Cloud library*
- app "Full sync", "full-sync links", "Sync the editable file too?" → *editable copy* / *Keep an editable copy*
- app "full library" ("Open the full library") → *Cloud library* in the app, *Library* on the web
- site "Your SkitchCraft library" → *Library* ("Your library" is fine)

Other conflicts (two surfaces using two words today) are listed in each language below: fr, bn, id, vi, zh (the strip),
nl (sign out), ru (account, copy), uk (copy), zh (copy). No file uses "watermark" today.

---

## Arabic (ar)

Right to left. Brand names stay in Latin script: wrap them and placeholders in bidi isolation (the code does it; do not
add marks by hand). Mirror arrows and chevrons, never the logo or the picture of the strip. Six plural forms: use plural
keys, or the `الأجهزة: {n}` pattern. Verbs and adjectives agree with the noun: رابط is masculine, صورة feminine, so a
string such as "Expires" is written for one noun.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated, Latin script. |
| Share link | مشاركة رابط | Existing. |
| link | رابط (pl. روابط) | Masculine. |
| Copy link | نسخ الرابط | Existing. |
| public page | الصفحة العامة | |
| Cloud library | المكتبة السحابية | Replaces الروابط المُشارَكة and المكتبة الكاملة. |
| Library | المكتبة | "Your library": مكتبتك (existing). |
| editable copy | نسخة قابلة للتعديل | Replaces مزامنة كاملة. Use للتعديل (as for the file), not للتحرير. |
| Keep an editable copy | الاحتفاظ بنسخة قابلة للتعديل | |
| the SkitchCraft strip | شريط SkitchCraft | Existing الشريط. Never علامة مائية. |
| Free | مجاني | Plan name. |
| Free plan | الخطة المجانية | Existing. |
| Pro | Pro | "Pro plan": خطة Pro (existing). |
| folder | مجلد | Existing. |
| tag | وسم (pl. وسوم) | |
| Expires {date} / expiry | تنتهي صلاحيته في {date} / انتهاء الصلاحية | صلاحيتها for a feminine noun (صورة). |
| views | المشاهدات | Existing. |
| storage | مساحة التخزين | "Storage used": المساحة المستخدمة (existing). |
| account | الحساب | Existing. |
| Sign in | تسجيل الدخول | Existing. |
| Sign out | تسجيل الخروج | Existing. |
| Delete account | حذف الحساب | |
| Open in SkitchCraft | فتح في SkitchCraft | |
| device | جهاز (pl. أجهزة) | Existing. |
| picture | صورة | Feminine. |

## Bengali (bn)

Polite আপনি form (করুন). Counts take the classifier টি: `{n}টি ডিভাইস`. A suffix after a brand name or a Latin word
takes a hyphen: `SkitchCraft-এ`. No plural for nouns with a count.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | লিংক শেয়ার করুন | Existing. |
| link | লিংক | |
| Copy link | লিংক কপি করুন | Existing. |
| public page | সর্বজনীন পৃষ্ঠা | |
| Cloud library | ক্লাউড লাইব্রেরি | Replaces শেয়ার করা লিংক and পুরো লাইব্রেরি. |
| Library | লাইব্রেরি | Existing. |
| editable copy | সম্পাদনযোগ্য কপি | Replaces পূর্ণ সিঙ্ক. Spell সম্পাদনযোগ্য (the files mix it with সম্পাদনাযোগ্য). |
| Keep an editable copy | একটি সম্পাদনযোগ্য কপি রাখুন | |
| the SkitchCraft strip | SkitchCraft স্ট্রিপ | App word. Replaces the site's ফিতা. |
| Free | ফ্রি | Plan name, as in ফ্রি প্ল্যান. |
| Free plan | ফ্রি প্ল্যান | Existing. |
| Pro | Pro | Pro প্ল্যান (existing). |
| folder | ফোল্ডার | Existing. |
| tag | ট্যাগ | |
| Expires {date} / expiry | মেয়াদ শেষ হবে {date} / মেয়াদ | |
| views | ভিউ | Count sentence: `{n} বার দেখা হয়েছে` (existing). |
| storage | স্টোরেজ | Existing. |
| account | অ্যাকাউন্ট | Existing. |
| Sign in | সাইন ইন | Existing. |
| Sign out | সাইন আউট | Existing. |
| Delete account | অ্যাকাউন্ট মুছুন | |
| Open in SkitchCraft | SkitchCraft-এ খুলুন | |
| device | ডিভাইস | Existing. |
| picture | ছবি | Existing. |

## German (de)

The du form. Nouns take a capital. Compounds with a brand name take a hyphen (`SkitchCraft-Streifen`). Buttons put the
verb last, in the infinitive (`Link teilen`). The longest language of the set: check every new screen in German.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. Feminine when an article is needed (die SkitchCraft Cloud); avoid it where possible. |
| Share link | Link teilen | Existing. |
| link | der Link (pl. Links) | |
| Copy link | Link kopieren | Existing. |
| public page | öffentliche Seite | |
| Cloud library | Cloud-Bibliothek | Replaces „Geteilte Links“ and „Vollständige Bibliothek“. |
| Library | Bibliothek | Existing. |
| editable copy | bearbeitbare Kopie | Replaces „Vollständige Synchronisierung“. |
| Keep an editable copy | Bearbeitbare Kopie behalten | |
| the SkitchCraft strip | der SkitchCraft-Streifen | Existing „Streifen“. Never „Wasserzeichen“. |
| Free | Kostenlos | Plan name (existing on the site). |
| Free plan | Kostenloser Tarif | Existing. |
| Pro | Pro | Pro-Tarif (existing). |
| folder | der Ordner | Existing. |
| tag | das Tag (pl. Tags) | The usual German UI word (Finder, Explorer). |
| Expires {date} / expiry | Läuft am {date} ab / Ablaufdatum | Column header: „Läuft ab“ (existing). |
| views | Aufrufe | Existing. |
| storage | Speicher | „Belegter Speicher“ (existing). |
| account | das Konto | Existing. |
| Sign in | Anmelden | Existing. |
| Sign out | Abmelden | Existing. |
| Delete account | Konto löschen | |
| Open in SkitchCraft | In SkitchCraft öffnen | |
| device | das Gerät | Existing. |
| picture | das Bild | Existing. |

## Spanish (es)

The tú form. Neutral Spanish, for Spain and Latin America. Questions and exclamations open with ¿ and ¡.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Compartir enlace | Existing. |
| link | el enlace | |
| Copy link | Copiar enlace | Existing. |
| public page | página pública | |
| Cloud library | Biblioteca en la nube | Replaces «Enlaces compartidos» and «biblioteca completa». |
| Library | Biblioteca | Existing. |
| editable copy | copia editable | Replaces «Sincronización completa». |
| Keep an editable copy | Conservar una copia editable | |
| the SkitchCraft strip | la franja de SkitchCraft | Existing «franja». Never «marca de agua». |
| Free | Gratis | Plan name (existing on the site). |
| Free plan | Plan gratuito | Existing. |
| Pro | Pro | Plan Pro (existing). |
| folder | la carpeta | Existing. |
| tag | la etiqueta | |
| Expires {date} / expiry | Caduca el {date} / caducidad | Column header: «Caduca» (existing). |
| views | visitas | Existing. |
| storage | almacenamiento | Existing. |
| account | la cuenta | Existing. |
| Sign in | Iniciar sesión | Existing. |
| Sign out | Cerrar sesión | Existing. |
| Delete account | Eliminar la cuenta | |
| Open in SkitchCraft | Abrir en SkitchCraft | |
| device | el dispositivo | Existing. |
| picture | la imagen | Existing. |

## French (fr)

The vous form. Space before `;` `:` `?` `!`, as in the existing file. Quoted UI names in « ». Sentence case.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated, no article. |
| Share link | Partager le lien | Existing. |
| link | le lien | |
| Copy link | Copier le lien | Existing. |
| public page | page publique | |
| Cloud library | Bibliothèque cloud | Replaces « Liens partagés » and « bibliothèque complète ». |
| Library | Bibliothèque | Existing. |
| editable copy | copie modifiable | Replaces « Synchro complète ». |
| Keep an editable copy | Garder une copie modifiable | |
| the SkitchCraft strip | la bande SkitchCraft | App word. Replaces the site's « Bandeau ». Never « filigrane ». |
| Free | Gratuit | Plan name (existing on the site). |
| Free plan | Formule gratuite | Existing. |
| Pro | Pro | Formule Pro (existing), « passer à Pro ». |
| folder | le dossier | Existing. |
| tag | l’étiquette (f.) | |
| Expires {date} / expiry | Expire le {date} / expiration | |
| views | vues | Existing. |
| storage | stockage | Existing. |
| account | le compte | Existing. |
| Sign in | Se connecter | Existing. |
| Sign out | Se déconnecter | Existing. |
| Delete account | Supprimer le compte | |
| Open in SkitchCraft | Ouvrir dans SkitchCraft | |
| device | l’appareil (m.) | Existing. |
| picture | l’image (f.) | Existing. |

## Hindi (hi)

The आप form (करें). Verbs and adjectives agree with the noun's gender: लिंक and खाता are masculine, तस्वीर and लाइब्रेरी
feminine, so write "Expires" strings for one noun. Keep the nukta (फ़, ज़) as the files do.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | लिंक शेयर करें | Existing. |
| link | लिंक (m.) | |
| Copy link | लिंक कॉपी करें | Existing. |
| public page | सार्वजनिक पेज | |
| Cloud library | क्लाउड लाइब्रेरी | Replaces शेयर किए गए लिंक and पूरी लाइब्रेरी. |
| Library | लाइब्रेरी | Existing. |
| editable copy | संपादन योग्य कॉपी (f.) | Replaces पूर्ण सिंक. |
| Keep an editable copy | संपादन योग्य कॉपी रखें | |
| the SkitchCraft strip | SkitchCraft पट्टी (f.) | Existing पट्टी. Never वॉटरमार्क. |
| Free | मुफ़्त | Plan name (existing). |
| Free plan | मुफ़्त प्लान | Existing. |
| Pro | Pro | Pro प्लान (existing). |
| folder | फ़ोल्डर | Existing. |
| tag | टैग | |
| Expires {date} / expiry | {date} को समाप्त होगा / समाप्ति | होगी for a feminine noun (तस्वीर). |
| views | व्यू | Count sentence: `{n} बार देखा गया` (existing). |
| storage | स्टोरेज | Existing. |
| account | खाता | Existing. |
| Sign in | साइन इन करें | Existing. |
| Sign out | साइन आउट | Existing. |
| Delete account | खाता हटाएँ | |
| Open in SkitchCraft | SkitchCraft में खोलें | |
| device | डिवाइस | Existing. |
| picture | तस्वीर (f.) | Existing. |

## Indonesian (id)

No plural with a count (`{n} gambar`, not `gambar-gambar`). "Berkas" for file, as the files do. "Cloud" stays as it is
in Indonesian UI ("awan" is not used for the service).

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Bagikan tautan | Existing. |
| link | tautan | |
| Copy link | Salin tautan | Existing. |
| public page | halaman publik | |
| Cloud library | Pustaka cloud | Replaces "Tautan yang dibagikan" and "pustaka lengkap". |
| Library | Pustaka | Existing. |
| editable copy | salinan yang dapat diedit | Replaces "Sinkronisasi penuh". |
| Keep an editable copy | Simpan salinan yang dapat diedit | |
| the SkitchCraft strip | pita SkitchCraft | Site word. Replaces the app's English "strip". |
| Free | Gratis | Plan name (existing). |
| Free plan | Paket gratis | Existing. |
| Pro | Pro | Paket Pro (existing). |
| folder | folder | Existing. |
| tag | label | |
| Expires {date} / expiry | Kedaluwarsa pada {date} / tanggal kedaluwarsa | Existing. |
| views | tayangan | Count sentence: `{n} kali dilihat` (existing). |
| storage | penyimpanan | Existing. |
| account | akun | Existing. |
| Sign in | Masuk | Existing. |
| Sign out | Keluar | Existing. |
| Delete account | Hapus akun | |
| Open in SkitchCraft | Buka di SkitchCraft | |
| device | perangkat | Existing. |
| picture | gambar | Existing. |

## Italian (it)

The tu form. "Link" and "account" are masculine and do not change in the plural.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Condividi link | Existing. |
| link | il link (pl. i link) | |
| Copy link | Copia link | Existing. |
| public page | pagina pubblica | |
| Cloud library | Libreria cloud | Replaces «Link condivisi» and «libreria completa». |
| Library | Libreria | Existing. |
| editable copy | copia modificabile | Replaces «Sincronizzazione completa». |
| Keep an editable copy | Conserva una copia modificabile | |
| the SkitchCraft strip | la striscia SkitchCraft | Existing «striscia». Never «filigrana». |
| Free | Gratuito | Plan name (existing on the site). |
| Free plan | Piano gratuito | Existing. |
| Pro | Pro | Piano Pro (existing). |
| folder | la cartella | Existing. |
| tag | l’etichetta (f.) | |
| Expires {date} / expiry | Scade il {date} / scadenza | |
| views | visualizzazioni | Existing. |
| storage | spazio di archiviazione | Short: «spazio» («Spazio usato», existing). |
| account | l’account (m.) | Existing. |
| Sign in | Accedi | Existing. |
| Sign out | Esci | Existing. |
| Delete account | Elimina account | |
| Open in SkitchCraft | Apri in SkitchCraft | |
| device | il dispositivo | Existing. |
| picture | l’immagine (f.) | Existing. |

## Japanese (ja)

No plural. Polite です／ます in sentences; buttons are a noun or a verb phrase (`リンクをコピー`). A half-width space
between Latin words and kana, as the files do (`Pro プラン`). Compact: check that new strings do not read too terse.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | リンクを共有 | Existing. |
| link | リンク | |
| Copy link | リンクをコピー | Existing. |
| public page | 公開ページ | |
| Cloud library | クラウドライブラリ | Replaces 共有リンク and 完全なライブラリ. |
| Library | ライブラリ | Existing. |
| editable copy | 編集可能なコピー | Replaces フル同期. |
| Keep an editable copy | 編集可能なコピーを残す | |
| the SkitchCraft strip | SkitchCraft の帯 | Existing 帯. Never 透かし. |
| Free | 無料 | Plan name (existing). |
| Free plan | 無料プラン | Existing. |
| Pro | Pro | Pro プラン (existing). |
| folder | フォルダ | Existing (no long-vowel mark). |
| tag | タグ | |
| Expires {date} / expiry | 有効期限: {date} / 有効期限 | Existing. |
| views | 閲覧数 | Count: `{n} 回表示` (existing). |
| storage | ストレージ | Meter: 容量 (「使用中の容量」, existing). |
| account | アカウント | Existing. |
| Sign in | サインイン | Existing. |
| Sign out | サインアウト | Existing. |
| Delete account | アカウントを削除 | |
| Open in SkitchCraft | SkitchCraft で開く | |
| device | デバイス | Existing. |
| picture | 画像 | Existing. |

## Korean (ko)

Polite 해요/하세요 form. A particle after a placeholder depends on its last sound (을/를, 이/가): write sentences so
that no particle follows `{name}`, or use a noun in between. Spacing follows standard rules.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | 링크 공유 | Existing. |
| link | 링크 | |
| Copy link | 링크 복사 | Existing. |
| public page | 공개 페이지 | |
| Cloud library | 클라우드 보관함 | Replaces 공유한 링크 and 전체 보관함. |
| Library | 보관함 | Existing. |
| editable copy | 편집 가능한 사본 | Replaces 전체 동기화. |
| Keep an editable copy | 편집 가능한 사본 보관 | |
| the SkitchCraft strip | SkitchCraft 띠 | Existing 띠. Never 워터마크. |
| Free | 무료 | Plan name (existing). |
| Free plan | 무료 요금제 | Existing. |
| Pro | Pro | Pro 요금제 (existing). |
| folder | 폴더 | Existing. |
| tag | 태그 | |
| Expires {date} / expiry | {date}에 만료 / 만료일 | |
| views | 조회수 | Count: `조회 {n}회` (existing). |
| storage | 저장 공간 | Existing. |
| account | 계정 | Existing. |
| Sign in | 로그인 | Existing. |
| Sign out | 로그아웃 | Existing. |
| Delete account | 계정 삭제 | |
| Open in SkitchCraft | SkitchCraft에서 열기 | |
| device | 기기 | Existing. |
| picture | 사진 | Existing. |

## Dutch (nl)

The je form. Compounds are one word (`cloudbibliotheek`), with a hyphen after a brand name (`SkitchCraft-strook`).
Buttons put the infinitive last (`Link delen`).

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Link delen | Existing. |
| link | de link | |
| Copy link | Link kopiëren | Existing. |
| public page | openbare pagina | |
| Cloud library | Cloudbibliotheek | Replaces "Gedeelde links" and "volledige bibliotheek". |
| Library | Bibliotheek | Existing. |
| editable copy | bewerkbare kopie | Replaces "Volledige synchronisatie". |
| Keep an editable copy | Bewerkbare kopie bewaren | |
| the SkitchCraft strip | de SkitchCraft-strook | Existing "strook". Never "watermerk". |
| Free | Gratis | Plan name (existing). |
| Free plan | Gratis abonnement | Existing. |
| Pro | Pro | Pro-abonnement (existing). |
| folder | de map | Existing. |
| tag | het label | |
| Expires {date} / expiry | Verloopt op {date} / vervaldatum | |
| views | weergaven | Existing. |
| storage | opslag | Existing. |
| account | het account | Existing. |
| Sign in | Aanmelden | Existing. |
| Sign out | Afmelden | App word. Replaces the site's "Uitloggen". |
| Delete account | Account verwijderen | |
| Open in SkitchCraft | Openen in SkitchCraft | |
| device | het apparaat | Existing. |
| picture | de afbeelding | Existing. |

## Polish (pl)

The ty form. Three plural forms (1, 2–4, 5 and more): use plural keys, or the `Wyświetlenia: {n}` pattern the files
already use. Brand names are not declined (`w SkitchCraft`).

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Udostępnij link | Existing. |
| link | link (m., pl. linki) | |
| Copy link | Kopiuj link | Existing. |
| public page | strona publiczna | |
| Cloud library | Biblioteka w chmurze | Replaces „Udostępnione linki” and „pełna biblioteka”. |
| Library | Biblioteka | Existing. |
| editable copy | kopia edytowalna (gen. kopii edytowalnej) | Replaces „Pełna synchronizacja”. |
| Keep an editable copy | Zachowaj kopię edytowalną | |
| the SkitchCraft strip | pasek SkitchCraft | Existing „pasek”. Never „znak wodny”. |
| Free | Darmowy | Plan name (agrees with „plan”, existing). |
| Free plan | Plan darmowy | Existing. |
| Pro | Pro | Plan Pro (existing). |
| folder | folder | Existing. |
| tag | tag (pl. tagi) | The usual Polish UI word. |
| Expires {date} / expiry | Wygasa {date} / data wygaśnięcia | Column header: „Wygasa” (existing). |
| views | wyświetlenia | Existing. |
| storage | miejsce | „Użyte miejsce” (existing). |
| account | konto | Existing. |
| Sign in | Zaloguj się | Existing. |
| Sign out | Wyloguj się | Existing. |
| Delete account | Usuń konto | |
| Open in SkitchCraft | Otwórz w SkitchCraft | |
| device | urządzenie | Existing. |
| picture | obraz | Existing. |

## Portuguese, Brazil (pt)

Brazilian Portuguese, the você form. The app's name takes a masculine article (`o SkitchCraft`, `no SkitchCraft`);
so does Pro (`com o Pro`).

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Compartilhar link | Existing. |
| link | o link | |
| Copy link | Copiar link | Existing. |
| public page | página pública | |
| Cloud library | Biblioteca na nuvem | Replaces "Links compartilhados" and "biblioteca completa". |
| Library | Biblioteca | Existing. |
| editable copy | cópia editável | Replaces "Sincronização completa". |
| Keep an editable copy | Manter uma cópia editável | |
| the SkitchCraft strip | a faixa do SkitchCraft | Existing "faixa". Never "marca d’água". |
| Free | Grátis | Plan name (existing on the site). |
| Free plan | Plano gratuito | Existing. |
| Pro | Pro | Plano Pro (existing). |
| folder | a pasta | Existing. |
| tag | a etiqueta | |
| Expires {date} / expiry | Expira em {date} / expiração | |
| views | visualizações | Existing. |
| storage | armazenamento | Existing. |
| account | a conta | Existing. |
| Sign in | Entrar | Existing. |
| Sign out | Sair | Existing. |
| Delete account | Excluir conta | |
| Open in SkitchCraft | Abrir no SkitchCraft | |
| device | o dispositivo | Existing. |
| picture | a imagem | Existing. |

## Portuguese, Portugal (pt-PT)

European Portuguese, app only: the site and the mails have one Portuguese (`pt`). Impersonal third person, never
*você*; "a + infinitive" where Brazil uses the gerund (`A guardar…`). *App* is feminine (`a app`). *Link* stays as in
`pt`, so that *ligação* can mean the connection.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Partilhar link | |
| link | o link | |
| Copy link | Copiar link | |
| public page | página pública | |
| Cloud library | Biblioteca na nuvem | |
| editable copy | cópia editável | |
| the SkitchCraft strip | a faixa do SkitchCraft | Never "marca de água". |
| Free plan | Plano gratuito | |
| Pro | Pro | |
| folder | a pasta | |
| tag | a etiqueta | |
| Expires {date} / expiry | Expira em {date} / expiração | |
| views | visualizações | |
| storage | armazenamento | |
| account | a conta | |
| Sign in | Iniciar sessão | |
| Sign out | Terminar sessão | |
| Delete account | Eliminar conta | |
| Save | Guardar | |
| device | o dispositivo | |
| picture | a imagem | |

## Russian (ru)

The вы form. Three plural forms: use plural keys, or the `Просмотров: {n}` pattern. Write ё where it belongs.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Поделиться ссылкой | Existing. |
| link | ссылка | Feminine. |
| Copy link | Копировать ссылку | App word. Replaces the site's «Скопировать ссылку». |
| public page | публичная страница | |
| Cloud library | Облачная библиотека | Replaces «Общие ссылки» and «полная библиотека». |
| Library | Библиотека | Existing. |
| editable copy | редактируемая копия | Replaces «Полная синхронизация». |
| Keep an editable copy | Сохранять редактируемую копию | |
| the SkitchCraft strip | полоса SkitchCraft | Existing «полоса». Never «водяной знак». |
| Free | Бесплатный | Plan name (agrees with «тариф»). |
| Free plan | Бесплатный тариф | Existing. |
| Pro | Pro | Тариф Pro (existing). |
| folder | папка | Existing. |
| tag | тег | |
| Expires {date} / expiry | Истекает {date} / срок действия | |
| views | просмотры | Existing. |
| storage | хранилище | Meter: «Занятое место» (existing). |
| account | аккаунт | App word. Replaces the site's «Учётная запись». |
| Sign in | Войти | Existing. |
| Sign out | Выйти | Existing. |
| Delete account | Удалить аккаунт | |
| Open in SkitchCraft | Открыть в SkitchCraft | |
| device | устройство | Existing. |
| picture | картинка | Existing. |

## Thai (th)

No spaces between words: line breaks need word segmentation (`Intl.Segmenter` or the browser's own), never a break in
the middle of a word. No plural. Sentences end without a full stop, as the files do.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | แชร์ลิงก์ | Existing. |
| link | ลิงก์ | |
| Copy link | คัดลอกลิงก์ | Existing. |
| public page | หน้าสาธารณะ | |
| Cloud library | คลังบนคลาวด์ | Replaces ลิงก์ที่แชร์ and คลังทั้งหมด. |
| Library | คลัง | Existing. |
| editable copy | สำเนาที่แก้ไขได้ | Replaces ซิงค์แบบเต็ม. |
| Keep an editable copy | เก็บสำเนาที่แก้ไขได้ | |
| the SkitchCraft strip | แถบ SkitchCraft | Existing แถบ. Never ลายน้ำ. |
| Free | ฟรี | Plan name (existing). |
| Free plan | แผนฟรี | Existing. |
| Pro | Pro | แผน Pro (existing). |
| folder | โฟลเดอร์ | Existing. |
| tag | แท็ก | |
| Expires {date} / expiry | หมดอายุ {date} / วันหมดอายุ | |
| views | การเปิดดู | Count: `ดู {n} ครั้ง` (existing). |
| storage | พื้นที่จัดเก็บ | "Storage used": พื้นที่ที่ใช้ (existing). |
| account | บัญชี | Existing. |
| Sign in | ลงชื่อเข้าใช้ | Existing. |
| Sign out | ออกจากระบบ | Existing. |
| Delete account | ลบบัญชี | |
| Open in SkitchCraft | เปิดใน SkitchCraft | |
| device | อุปกรณ์ | Existing. |
| picture | ภาพ | Existing. |

## Turkish (tr)

The siz form. Suffixes after a brand name take an apostrophe and follow its pronunciation (`SkitchCraft’ta`). Never
put a suffix on a placeholder (`{name}’e` cannot be right for every name): rephrase. Upper case through the locale
(`İ`/`ı`), never a plain `toUpperCase()`.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Bağlantı paylaş | Existing. |
| link | bağlantı | |
| Copy link | Bağlantıyı kopyala | Existing. |
| public page | herkese açık sayfa | |
| Cloud library | Bulut kitaplığı | Replaces "Paylaşılan bağlantılar" and "tam kitaplık". |
| Library | Kitaplık | Existing. |
| editable copy | düzenlenebilir kopya | Replaces "Tam eşitleme". |
| Keep an editable copy | Düzenlenebilir bir kopya sakla | |
| the SkitchCraft strip | SkitchCraft şeridi | Existing "şerit". Never "filigran". |
| Free | Ücretsiz | Plan name (existing). |
| Free plan | Ücretsiz plan | Existing. |
| Pro | Pro | Pro planı (existing). |
| folder | klasör | Existing. |
| tag | etiket | |
| Expires {date} / expiry | Son geçerlilik: {date} / son geçerlilik tarihi | Column header: "Süresi doluyor" (existing). |
| views | görüntülenme | Existing. |
| storage | depolama alanı | "Kullanılan alan" (existing). |
| account | hesap | Existing. |
| Sign in | Oturum aç | Existing. |
| Sign out | Oturumu kapat | Existing. |
| Delete account | Hesabı sil | |
| Open in SkitchCraft | SkitchCraft’ta aç | |
| device | cihaz | Existing. |
| picture | resim | Existing. |

## Ukrainian (uk)

The ви form. Three plural forms: use plural keys, or the `Переглядів: {n}` pattern. "Тека" for folder, as the files
do (not "папка"). Apostrophe ’ inside words (пам’ять).

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Поділитися посиланням | Existing. |
| link | посилання | Neuter, same form in the plural. |
| Copy link | Копіювати посилання | App word. Replaces the site's «Скопіювати посилання». |
| public page | публічна сторінка | |
| Cloud library | Хмарна бібліотека | Replaces «Спільні посилання» and «повна бібліотека». |
| Library | Бібліотека | Existing. |
| editable copy | копія для редагування | Replaces «Повна синхронізація». Matches «файл для редагування». |
| Keep an editable copy | Зберігати копію для редагування | |
| the SkitchCraft strip | смуга SkitchCraft | Existing «смуга». Never «водяний знак». |
| Free | Безкоштовний | Plan name (agrees with «тариф»). |
| Free plan | Безкоштовний тариф | Existing. |
| Pro | Pro | Тариф Pro (existing). |
| folder | тека | Existing. |
| tag | тег | |
| Expires {date} / expiry | Спливає {date} / термін дії | |
| views | перегляди | Existing. |
| storage | сховище | Meter: «Зайняте місце» (existing). |
| account | обліковий запис | Existing. |
| Sign in | Увійти | Existing. |
| Sign out | Вийти | Existing. |
| Delete account | Видалити обліковий запис | |
| Open in SkitchCraft | Відкрити в SkitchCraft | |
| device | пристрій | Existing. |
| picture | картинка | Existing. |

## Vietnamese (vi)

No plural with a count. Keep the accent placement the files use (`Xóa`).

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | Chia sẻ liên kết | Existing. |
| link | liên kết | |
| Copy link | Sao chép liên kết | Existing. |
| public page | trang công khai | |
| Cloud library | Thư viện đám mây | Replaces "Liên kết đã chia sẻ" and "thư viện đầy đủ". |
| Library | Thư viện | Existing. |
| editable copy | bản sao có thể chỉnh sửa | Replaces "Đồng bộ đầy đủ". |
| Keep an editable copy | Giữ một bản sao có thể chỉnh sửa | |
| the SkitchCraft strip | dải SkitchCraft | Site word. Replaces the app's "dải chữ". Never "hình mờ". |
| Free | Miễn phí | Plan name (existing). |
| Free plan | Gói miễn phí | Existing. |
| Pro | Pro | Gói Pro (existing). |
| folder | thư mục | Existing. |
| tag | thẻ | |
| Expires {date} / expiry | Hết hạn vào {date} / ngày hết hạn | |
| views | lượt xem | Existing. |
| storage | dung lượng | Existing. |
| account | tài khoản | Existing. |
| Sign in | Đăng nhập | Existing. |
| Sign out | Đăng xuất | Existing. |
| Delete account | Xóa tài khoản | |
| Open in SkitchCraft | Mở trong SkitchCraft | |
| device | thiết bị | Existing. |
| picture | hình ảnh | Existing. |

## Chinese (zh)

Simplified Chinese. No plural. A half-width space between Han characters and Latin words or placeholders, as the files
do (`Pro 方案`). Full-width punctuation.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | 分享链接 | Existing. |
| link | 链接 | |
| Copy link | 复制链接 | App word. Replaces the site's 拷贝链接. |
| public page | 公开页面 | |
| Cloud library | 云端资料库 | Replaces 已分享的链接 and 完整资料库. |
| Library | 资料库 | Existing. |
| editable copy | 可编辑副本 | Replaces 完整同步. |
| Keep an editable copy | 保留可编辑副本 | |
| the SkitchCraft strip | SkitchCraft 标识条 | Site word. Replaces the app's 底部条. Never 水印. |
| Free | 免费 | Plan name (existing). |
| Free plan | 免费方案 | Existing. |
| Pro | Pro | Pro 方案 (existing). |
| folder | 文件夹 | Existing. |
| tag | 标签 | |
| Expires {date} / expiry | {date} 过期 / 过期时间 | Existing. |
| views | 查看次数 | Existing. |
| storage | 存储空间 | Existing. |
| account | 账户 | Existing. |
| Sign in | 登录 | Existing. |
| Sign out | 退出登录 | Existing. |
| Delete account | 删除账户 | |
| Open in SkitchCraft | 在 SkitchCraft 中打开 | |
| device | 设备 | Existing. |
| picture | 图片 | Existing. |

## Chinese, Traditional (zh-Hant)

Traditional Chinese with the words of Taiwan, app only: the site and the mails have one Chinese (`zh`). It is not a
character conversion of `zh`: 檔案, 視窗, 影片, 螢幕, 儲存, 還原 (undo), 按一下 (click). *App* stays in Latin letters.
Quotes are 「」; a half-width space separates Han characters from Latin words and placeholders.

| Concept | Word | Notes |
| --- | --- | --- |
| SkitchCraft Cloud | SkitchCraft Cloud | Untranslated. |
| Share link | 分享連結 | |
| link | 連結 | |
| Copy link | 複製連結 | |
| public page | 公開頁面 | |
| Cloud library | 雲端圖庫 | |
| editable copy | 可編輯副本 | |
| the SkitchCraft strip | SkitchCraft 標示列 | Never 浮水印. |
| Free plan | 免費方案 | |
| Pro | Pro | |
| folder | 資料夾 | |
| tag | 標籤 | |
| Expires {date} / expiry | {date} 到期 / 到期時間 | |
| views | 瀏覽次數 | |
| storage | 儲存空間 | |
| account | 帳號 | |
| Sign in | 登入 | |
| Sign out | 登出 | |
| Delete account | 刪除帳號 | |
| Save | 儲存 | |
| device | 裝置 | |
| picture | 圖片 | |
