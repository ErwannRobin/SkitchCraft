import { describe, expect, it } from 'vitest';
import { fontLook } from './pdfLook';

describe('fontLook', () => {
  it('reads the weight axis of a variable font instance', () => {
    expect(fontLook('AAAAAF+.SFNS-Regular_wdth_opsz180000_GRAD_wght2BC0000').weight).toBe(700);
    expect(fontLook('AAAAAE+.SFNS-Regular_wdth_opsz133333_GRAD_wght').weight).toBe(400);
    expect(fontLook('AAAAAD+.SFNS-Regular_wdth_opsz258BC5_GRAD_wght2580000').weight).toBe(600);
  });
  it('reads weight and slant words', () => {
    expect(fontLook('ABCDEF+Arial-BoldMT')).toMatchObject({ weight: 700, italic: false });
    expect(fontLook('HelveticaNeue-MediumItalic')).toMatchObject({ weight: 500, italic: true });
    expect(fontLook('Inter-ExtraBold').weight).toBe(800);
    expect(fontLook('Inter-SemiBold').weight).toBe(600);
    expect(fontLook('OpenSans-ExtraLight').weight).toBe(200);
    expect(fontLook('Lato-Light').weight).toBe(300);
    expect(fontLook('Roboto-Black').weight).toBe(900);
    expect(fontLook('AAAAAA+Georgia')).toMatchObject({ weight: 400, italic: false });
    expect(fontLook('Georgia,BoldItalic')).toMatchObject({ weight: 700, italic: true });
    expect(fontLook('TimesNewRomanPS-ItalicMT').italic).toBe(true);
  });
  it('names the installed families the missing letters come from', () => {
    expect(fontLook('AAAAAA+Georgia', 'serif').families).toEqual(['"Georgia"', 'serif']);
    expect(fontLook('AAAAAA+ArialMT').families).toEqual(['"Arial"', 'sans-serif']);
    expect(fontLook('HelveticaNeue-Bold').families).toEqual(['"Helvetica Neue"', '"HelveticaNeue"', 'sans-serif']);
    expect(fontLook('TimesNewRomanPSMT', 'serif').families).toEqual(['"Times New Roman"', '"TimesNewRoman"', 'serif']);
    expect(fontLook('CourierNewPS-BoldMT').families).toEqual(['"Courier New"', '"CourierNew"', 'monospace']);
  });
  it('takes the system typeface for the system font', () => {
    expect(fontLook('AAAAAB+.SFNS-Regular_wdth_opsz110000_GRAD_wght').families).toEqual(['system-ui', '-apple-system', 'sans-serif']);
    expect(fontLook('.SFNSMono-Regular').families).toEqual(['ui-monospace', 'monospace']);
  });
  it('keeps to the generic family for a name that says nothing', () => {
    expect(fontLook('g_d0_f3').families.at(-1)).toBe('sans-serif');
    expect(fontLook('', 'serif')).toEqual({ weight: 400, italic: false, families: ['serif'] });
  });
});
