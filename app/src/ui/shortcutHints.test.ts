import { describe, expect, it } from 'vitest';
import { setAdvanced } from './advancedMode';
import { keyTip, keysShown, setShowKeysPref } from './shortcutHints';
import { toolKeyRows } from './ToolKeys';

describe('shortcut hints', () => {
  it('are never shown in simple mode', () => {
    setAdvanced(false); setShowKeysPref(true);
    expect(keysShown()).toBe(false);
    expect(keyTip('Open', '⌘O')).toBe('Open');
  });
  it('follow the switch in advanced mode', () => {
    setAdvanced(true); setShowKeysPref(true);
    expect(keyTip('Open', '⌘O')).toBe('Open (⌘O)');
    setShowKeysPref(false);
    expect(keyTip('Open', '⌘O')).toBe('Open');
    setAdvanced(false); setShowKeysPref(true);
  });
  it('list ⇧ snapping for the masking tool and the shapes', () => {
    expect(toolKeyRows('redact', 'rect', false)[0][0]).toBe('⇧ + drag');
    expect(toolKeyRows('shape', 'line', false)[0][1]).toMatch(/angle/);
    expect(toolKeyRows('pen', 'rect', false, 'smart')[0]).toEqual(['⇧ + drag', expect.stringMatching(/^Straight arrow/)]);
    expect(toolKeyRows('pen', 'rect', false, 'highlighter')[0]).toEqual(['⇧ + drag', expect.stringMatching(/angle/)]);
    expect(toolKeyRows('pen', 'rect', false, 'pen')[0][0]).toBe('Esc');
    expect(toolKeyRows('select', 'rect', true).some(([k]) => k === '⌫')).toBe(true);
    expect(toolKeyRows('select', 'rect', true).some(([k]) => k === '⇧ + wheel')).toBe(true);
    expect(toolKeyRows('select', 'rect', false).some(([k]) => k === '⇧ + wheel')).toBe(false);
  });
});
