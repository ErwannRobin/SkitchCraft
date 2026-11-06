import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { displayShortcut } from '../lib/shortcuts';
import { rankCommands, type Command } from './commands';
import { SearchIcon } from './icons';
import { useModal } from './useModal';

export function CommandPalette({ commands, mac, onClose }: { commands: Command[]; mac: boolean; onClose(): void }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const results = useMemo(() => rankCommands(commands, query), [commands, query]);
  const state = useRef({ results, index }); state.current = { results, index };

  const run = (c: Command | undefined) => { if (!c || c.disabled) return; onClose(); c.run(); };
  useModal(root, onClose, (e) => {
    const { results: r, index: i } = state.current;
    if (e.key === 'ArrowDown') setIndex(r.length ? (i + 1) % r.length : 0);
    else if (e.key === 'ArrowUp') setIndex(r.length ? (i - 1 + r.length) % r.length : 0);
    else if (e.key === 'Enter') run(r[i]);
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') onClose();
    else return false;
    return true;
  });
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { setIndex(0); }, [query]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [index, results]);

  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} className="palette-box" role="dialog" aria-modal="true" aria-label={t('Command palette')}>
        <label className="palette-search">
          <SearchIcon />
          <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Type a command or file name…')} aria-label={t('Search commands')}
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={results[index] ? `cmd-${index}` : undefined} spellCheck={false} autoComplete="off" />
        </label>
        <ul id="palette-list" ref={list} className="palette-list" role="listbox" aria-label={t('Commands')}>
          {results.length === 0 && <li className="palette-empty">{t('No matching commands')}</li>}
          {results.map((c, i) => (
            <li key={c.id} id={`cmd-${i}`} role="option" aria-selected={i === index} aria-disabled={!!c.disabled} className={`palette-item${c.disabled ? ' disabled' : ''}`}
              title={c.disabled ?? undefined} onPointerMove={() => setIndex(i)} onClick={() => run(c)}>
              <span className="palette-group">{t(c.group)}</span>
              <span className="palette-title">{t(c.title)}</span>
              {c.disabled ? <span className="palette-why">{t(c.disabled)}</span> : c.shortcut ? <kbd>{displayShortcut(c.shortcut, mac)}</kbd> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
