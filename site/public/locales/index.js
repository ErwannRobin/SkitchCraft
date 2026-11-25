// The page's languages, by native name: the same 20 as the app (app/src/i18n/index.ts). English is the key itself;
// every other language has a file here, `<code>.js`, mapping the English text to its translation.
export const LANGUAGES = [
  { code: 'en', name: 'English' }, { code: 'zh', name: '中文（简体）' }, { code: 'es', name: 'Español' }, { code: 'hi', name: 'हिन्दी' },
  { code: 'ar', name: 'العربية' }, { code: 'pt', name: 'Português' }, { code: 'bn', name: 'বাংলা' }, { code: 'ru', name: 'Русский' },
  { code: 'ja', name: '日本語' }, { code: 'de', name: 'Deutsch' }, { code: 'fr', name: 'Français' }, { code: 'ko', name: '한국어' },
  { code: 'it', name: 'Italiano' }, { code: 'tr', name: 'Türkçe' }, { code: 'vi', name: 'Tiếng Việt' }, { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'pl', name: 'Polski' }, { code: 'nl', name: 'Nederlands' }, { code: 'th', name: 'ไทย' }, { code: 'uk', name: 'Українська' },
];

/** Languages written right to left. */
export const RTL = new Set(['ar']);
