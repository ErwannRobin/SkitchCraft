// Tab strip of the right panel: Stickers | Info.
import { CloseIcon } from '../ui/icons';
import './inspector.css';

export type PanelTab = 'stickers' | 'info';
export const isPanelTab = (v: unknown): v is PanelTab => v === 'stickers' || v === 'info';

const TABS: { id: PanelTab; label: string }[] = [{ id: 'stickers', label: 'Stickers' }, { id: 'info', label: 'Info' }];

export function PanelTabs({ tab, onTab, onClose }: { tab: PanelTab; onTab(t: PanelTab): void; onClose(): void }) {
  const move = (dir: 1 | -1) => { const i = TABS.findIndex((t) => t.id === tab); onTab(TABS[(i + dir + TABS.length) % TABS.length].id); };
  return (
    <div className="panel-tabs">
      <div role="tablist" aria-label="Side panel" onKeyDown={(e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); move(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
      }}>
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`panel-tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`panel-body-${t.id}`} tabIndex={tab === t.id ? 0 : -1}
            className="panel-tab" onClick={() => onTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <button type="button" className="icon-btn small" onClick={onClose} aria-label="Hide side panel" title="Hide panel"><CloseIcon /></button>
    </div>
  );
}
