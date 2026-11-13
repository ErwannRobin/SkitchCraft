import { describe, expect, it } from 'vitest';
import { isPdfPagePicture } from './pdfPagePath';

describe('isPdfPagePicture', () => {
  it('knows the pictures the app draws of PDF pages', () => {
    expect(isPdfPagePicture('/private/var/folders/pl/x/T/SkitchCraft-pdf/61022-852b70a5cc3932a3/Report p0001.png')).toBe(true);
    expect(isPdfPagePicture('C:\\Users\\me\\AppData\\Local\\Temp\\SkitchCraft-pdf\\812-00ff\\Report p0033.png')).toBe(true);
  });
  it('leaves the user\'s own files alone', () => {
    expect(isPdfPagePicture('/Users/me/Documents/Report.pdf')).toBe(false);
    expect(isPdfPagePicture('/Users/me/Pictures/Report p0001.png')).toBe(false);
    expect(isPdfPagePicture('/tmp/SkitchCraft-pdf/1-2/photo.png')).toBe(false);
  });
});
