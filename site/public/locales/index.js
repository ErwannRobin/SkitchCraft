// The page's languages, by native name: the same 20 as the app (app/src/i18n/index.ts). English is the key itself;
// every other language has a file here, `<code>.js`, mapping the English text to its translation. `og` is the
// language's Open Graph locale (og:locale).
export const LANGUAGES = [
  { code: 'en', name: 'English', og: 'en_US' }, { code: 'zh', name: '中文（简体）', og: 'zh_CN' }, { code: 'es', name: 'Español', og: 'es_ES' }, { code: 'hi', name: 'हिन्दी', og: 'hi_IN' },
  { code: 'ar', name: 'العربية', og: 'ar_AR' }, { code: 'pt', name: 'Português', og: 'pt_PT' }, { code: 'bn', name: 'বাংলা', og: 'bn_BD' }, { code: 'ru', name: 'Русский', og: 'ru_RU' },
  { code: 'ja', name: '日本語', og: 'ja_JP' }, { code: 'de', name: 'Deutsch', og: 'de_DE' }, { code: 'fr', name: 'Français', og: 'fr_FR' }, { code: 'ko', name: '한국어', og: 'ko_KR' },
  { code: 'it', name: 'Italiano', og: 'it_IT' }, { code: 'tr', name: 'Türkçe', og: 'tr_TR' }, { code: 'vi', name: 'Tiếng Việt', og: 'vi_VN' }, { code: 'id', name: 'Bahasa Indonesia', og: 'id_ID' },
  { code: 'pl', name: 'Polski', og: 'pl_PL' }, { code: 'nl', name: 'Nederlands', og: 'nl_NL' }, { code: 'th', name: 'ไทย', og: 'th_TH' }, { code: 'uk', name: 'Українська', og: 'uk_UA' },
];

/** Languages written right to left. */
export const RTL = new Set(['ar']);
