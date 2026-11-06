// Header of the right panel (Stickers or Info).
import { CloseIcon } from '../ui/icons';
import './inspector.css';
import { t } from '../i18n';

export type PanelTab = 'stickers' | 'info';
export const isPanelTab = (v: unknown): v is PanelTab => v === 'stickers' || v === 'info';

/** Header of the right panel: its title and a close button. The top bar's Stickers and Info buttons pick the panel. */
export function PanelTabs({ tab, onClose }: { tab: PanelTab; onClose(): void }) {
  return (
    <div className="panel-tabs">
      <h2 className="panel-title">{t(tab === 'stickers' ? 'Stickers' : 'Info')}</h2>
      <button type="button" className="icon-btn small" onClick={onClose} aria-label={t('Hide side panel')} title={t('Hide panel')}><CloseIcon /></button>
    </div>
  );
}
