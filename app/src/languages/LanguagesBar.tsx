// The Languages panel (issue #258): the languages of the document, the one shown, the picture of each language and the
// export of all of them. Texts are translated on the picture itself: show a language, then edit the texts.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { LANGUAGES, currentLang, t } from '../i18n';
import type { Annotation } from '../lib/types';
import { allLanguages, languagesOf, shownLanguage, unfitPictures, untranslated } from './languages';
import '../edit/edit.css';
import './languages.css';

/** A language by its own name (the code when it is not one of the app's). */
export const languageName = (code: string): string => LANGUAGES.find((l) => l.code === code)?.name ?? code;

export function LanguagesBar({ annotations, main, disabled, onShow, onAdd, onMain, onRemove, onPicture, onExport, onClose }: {
  annotations: Annotation[];
  /** Size of the main picture: a language's own picture must have the same. */
  main: { width: number; height: number };
  disabled: boolean;
  onShow(lang: string): void;
  /** Adds `lang`; `main` is the language the texts are in now. */
  onAdd(lang: string, main: string): void;
  onMain(lang: string): void; onRemove(lang: string): void;
  /** `set`: pick a picture for `lang`; otherwise back to the main picture. */
  onPicture(lang: string, set: boolean): void;
  onExport(): void; onClose(): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const l = languagesOf(annotations);
  // before the first language is added, the texts are supposed to be in the language of the interface
  const [firstMain, setFirstMain] = useState(currentLang);
  const mainLang = l?.main ?? firstMain, all = l ? allLanguages(l) : [mainLang], shown = l ? shownLanguage(l) : mainLang;
  const missing = l ? untranslated(annotations, shown) : 0;
  const own = !!l?.pictures?.[shown], unfit = !!l && unfitPictures(l, main).includes(shown);
  // the keyboard starts in the panel, and goes back to what opened it
  useEffect(() => {
    const from = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    root.current?.querySelector<HTMLElement>('select')?.focus();
    return () => { if (from?.isConnected) from.focus(); };
  }, []);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onClose(); }
  };
  return (
    <div className="edit-bar languages-bar" role="toolbar" aria-label={t('Languages')} ref={root} onKeyDown={onKey}>
      <strong>{t('Languages')}</strong>
      <label className="edit-field">
        {t('Main language')}
        <select value={mainLang} disabled={disabled} onChange={(e) => (l ? onMain(e.target.value) : setFirstMain(e.target.value))}>
          {LANGUAGES.filter((x) => x.code === mainLang || !all.includes(x.code)).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
        </select>
      </label>
      {l && (
        <span className="edit-group languages-list" role="group" aria-label={t('Language shown')}>
          {all.map((lang) => {
            const n = untranslated(annotations, lang);
            return (
              <button key={lang} type="button" lang={lang} aria-pressed={lang === shown} disabled={disabled} onClick={() => onShow(lang)}
                title={n ? t('Texts not translated: {n}', { n }) : undefined}>
                {languageName(lang)}{n > 0 && <span className="languages-missing" aria-label={t('Texts not translated: {n}', { n })}>{n}</span>}
              </button>
            );
          })}
        </span>
      )}
      <select value="" disabled={disabled || all.length >= LANGUAGES.length} aria-label={t('Add a language')} onChange={(e) => { if (e.target.value) onAdd(e.target.value, mainLang); }}>
        <option value="">{t('Add a language')}</option>
        {LANGUAGES.filter((x) => !all.includes(x.code)).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
      </select>
      <span className="edit-group">
        {l && <button type="button" disabled={disabled} onClick={onExport}>{t('Export all languages…')}</button>}
        <button type="button" className="edit-apply" onClick={onClose}>{t('Done')}</button>
      </span>
      {l && shown !== l.main && (
        <span className="edit-group languages-row">
          <span className="edit-note" role={unfit ? 'alert' : undefined}>
            {unfit ? t('The picture of this language does not have the size of the main picture: the main one is used.')
              : missing > 0 ? t('Texts not translated: {n}', { n: missing }) + ' · ' + t('Double-click a text to translate it.') : t('Every text is translated.')}
          </span>
          <button type="button" disabled={disabled} onClick={() => onPicture(shown, true)}>{own ? t('Replace the picture…') : t('Use another picture…')}</button>
          {own && <button type="button" disabled={disabled} onClick={() => onPicture(shown, false)}>{t('Use the main picture')}</button>}
          <button type="button" disabled={disabled} onClick={() => onRemove(shown)}>{t('Remove this language')}</button>
        </span>
      )}
    </div>
  );
}
