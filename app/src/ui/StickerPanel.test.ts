import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnnotatorApi } from '../annotate/toolState';
import { emojiImage, hasColorEmoji } from '../lib/nativeEmoji';
import { StickerPanel } from './StickerPanel';

vi.mock('../lib/nativeEmoji', () => ({ emojiAvailable: () => true, emojiImage: vi.fn((id: string) => `picture-of-${id}`), hasColorEmoji: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); });

const panel = () => renderToStaticMarkup(createElement(StickerPanel, { annotator: { tool: 'select', stampItem: null } as unknown as AnnotatorApi, canvas: { current: null }, hasDoc: true }));

describe('the sticker panel', () => {
  it('shows the emoji as text, without making the picture of any: that is slow, and the panel is part of every window', () => {
    vi.mocked(hasColorEmoji).mockReturnValue(true);
    expect(panel()).toContain('<span class="emoji-char" aria-hidden="true">😀</span>');
    expect(emojiImage).not.toHaveBeenCalled();
  });

  it('shows the bundled artwork when the system has no color emoji', () => {
    vi.mocked(hasColorEmoji).mockReturnValue(false);
    expect(panel()).toContain('<img src="picture-of-1f600"');
  });
});
