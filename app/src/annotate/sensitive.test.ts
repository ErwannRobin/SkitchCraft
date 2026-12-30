import { describe, expect, it } from 'vitest';
import type { Annotation, TextLine } from '../lib/types';
import { faceFinds, findSensitive, ibanValid, luhn, matchSensitive, notHidden, redactionsFor, SENSITIVE_STYLE, type SensitiveKind, type SensitiveStyle } from './sensitive';

/** What is found in a text: `kind: value`. */
const found = (s: string) => matchSensitive(s).map((r) => `${r.kind}: ${s.slice(r.from, r.to)}`);
const kinds = (s: string): SensitiveKind[] => matchSensitive(s).map((r) => r.kind);

// Made-up keys, put together here so that no scanner takes this file for a leak.
const A = 'aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9d';
const KEYS = {
  aws: 'AKIA' + 'Z7QW3ERT5YUI9OPL', github: 'ghp' + '_' + A.slice(0, 36), githubFine: 'github' + '_pat_' + A, gitlab: 'glpat' + '-' + A.slice(0, 20),
  slack: 'xoxb' + '-123456789012-' + A.slice(0, 24), stripe: 'sk' + '_live_' + A.slice(0, 24), openai: 'sk' + '-proj-' + A, google: 'AIza' + A.slice(0, 35),
  npm: 'npm' + '_' + A.slice(0, 36), sendgrid: 'SG' + '.' + A.slice(0, 22) + '.' + A, jwt: 'eyJ' + 'hbGciOiJIUzI1NiJ9.eyJ' + 'zdWIiOiIxMjM0NTY3ODkwIn0.' + A,
};

describe('e-mail addresses', () => {
  it.each(['ana.silva@example.com', 'j.o+news@mail.example.co.uk', 'user_1@sub-domain.example.org', 'josé@exemple.fr', "o'neil@example.ie"])('finds %s', (v) => {
    expect(found(`Contact: ${v}, thanks`)).toEqual([`email: ${v}`]);
  });
  it('finds one read with a space in it', () => {
    expect(found('write to bob @example.com today')).toEqual(['email: bob @example.com']);
    expect(found('bob@example. com')).toEqual(['email: bob@example. com']);
  });
  it.each(['icon@2x.png', 'logo@1.5x.png', 'react@19.3.1', 'pkg@1.2.3-beta.rc', 'git@github.com:owner/repo.git', 'thanks @ana', '@media screen', 'root@localhost', 'meet @ noon'])('leaves %s', (v) => {
    expect(found(v)).toEqual([]);
  });
});

describe('payment cards', () => {
  it.each(['4111 1111 1111 1111', '4111111111111111', '5555-5555-5555-4444', '2223 0031 2200 3222', '3782 822463 10005', '378282246310005', '6011 1111 1111 1117', '3056 930902 5904', '3530 1113 3330 0000'])('finds %s', (v) => {
    expect(found(`Card ${v} 12/27 123`)).toEqual([`card: ${v}`]);
  });
  it('checks with Luhn', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(luhn('4111111111111112')).toBe(false);
  });
  it.each([
    '4111 1111 1111 1112', // one digit off
    'Order 1234567812345678', '1234 5678 1234 5670', // no network starts with 1
    '0000 0000 0000 0000', '1700000000000', // a time in milliseconds
    'ORD-4111111111111111', '41 11 11 11 11 11 11 11', '4111111111111111.25'.replace('.', ',') + ' €',
    '550e8400-e29b-41d4-a716-446655440000',
  ])('leaves %s', (v) => { expect(kinds(v)).not.toContain('card'); });
});

describe('IBANs', () => {
  it.each(['FR14 2004 1010 0505 0001 3M02 606', 'DE89370400440532013000', 'GB29 NWBK 6016 1331 9268 19', 'NL91 ABNA 0417 1643 00', 'NO93 8601 1117 947'])('finds %s', (v) => {
    expect(ibanValid(v.replace(/ /g, ''))).toBe(true);
    expect(found(`IBAN: ${v} BIC ABCDEFGH`)).toEqual([`iban: ${v}`]);
  });
  it('finds one written in fours with a character misread', () => {
    expect(kinds('DE89 3704 0044 0532 0130 01')).toEqual(['iban']);
  });
  it.each(['DE89370400440532013001', 'FR14 2004', 'ZZ14 2004 1010 0505 0001', 'SE12 is a postcode', 'ID12 3456 7890'])('leaves %s', (v) => { expect(kinds(v)).not.toContain('iban'); });
});

describe('phone numbers', () => {
  it.each([
    '+33 6 12 34 56 78', '+33 (0)6 12 34 56 78', '+1 (415) 555-0132', '+14155550132', '+44 20 7946 0958', '+91 98765 43210', '0033 6 12 34 56 78',
    '(415) 555-0132', '415-555-0132', '415.555.0132', '1-800-555-0199', '06 12 34 56 78', '06.12.34.56.78', '01.02.03.04.05', '0612345678', '020 7946 0958',
    '030/12345678', '03-1234-5678', '98765 43210', '138 0013 8000', '(11) 91234-5678',
  ])('finds %s', (v) => { expect(found(`Reach me on ${v} please`)).toEqual([`phone: ${v}`]); });
  it('finds a short number after a label', () => {
    expect(found('Tel: 555-0132')).toEqual(['phone: 555-0132']);
    expect(found('Téléphone : 4155550132')).toEqual(['phone: 4155550132']);
    expect(found('电话：13800138000')).toEqual(['phone: 13800138000']);
  });
  it('stops at the end of the number', () => { expect(found('+33 6 12 34 56 78 12 items')).toEqual(['phone: +33 6 12 34 56 78']); });
  it('reads the label at the end of the line before', () => {
    expect(found('the order\n0612345678')).toEqual([]);
    expect(found('Phone:\n4155550132')).toEqual(['phone: 4155550132']);
  });
  it('reads the digits of other scripts', () => { expect(kinds('+٩٦٦ ٥٠ ١٢٣ ٤٥٦٧')).toEqual(['phone']); });
  it.each([
    '31.12.2025', '01/02/2024 10:30', '2025-12-31 10:45:12', '01.02.2024 14.30', '12-05-24', // dates
    'v1.2.3', '10.0.19045.3803', '26.1.0', '192.168.100.200', '255.255.255.0', // versions, addresses
    'Order 0612345678', 'Invoice #415-555-0132', 'ref: 0612345678', 'ORD-0612345678', '4155550132', '1700000000', // orders, times
    '02139-4307', '1 234 567,89', '$415.555', '1920 x 1080', '12 345 678', '0.123456789', 'ISBN 978-3-16-148410-0', '09:00-17:00', '3.14159265358',
  ])('leaves %s', (v) => { expect(found(v)).toEqual([]); });
});

describe('keys and passwords', () => {
  it.each(Object.entries(KEYS))('finds a key: %s', (_name, v) => { expect(found(`KEY ${v} ok`)).toEqual([`secret: ${v}`]); });
  it('finds named values, logins in addresses and bearer tokens', () => {
    expect(found('DB_PASSWORD=hunter2!x')).toEqual(['secret: hunter2!x']);
    expect(found('Password: correct-horse')).toEqual(['secret: correct-horse']);
    expect(found('api_key: "9f8e7d6c5b4a"')).toEqual(['secret: 9f8e7d6c5b4a']);
    expect(found('postgres://admin:s3cret@db.example.com/app')).toEqual(['secret: postgres://admin:s3cret@db.example.com']);
    expect(found(`Authorization: Bearer ${A}`)).toEqual([`secret: ${A}`]);
  });
  it('covers all of a private key', () => {
    const body = `${A}${A.slice(0, 24)}`, key = `-----BEGIN RSA PRIVATE ${'KEY'}-----\n${body}\n${body}\nq8Zx==`;
    expect(found(`${key}\n-----END RSA PRIVATE KEY-----\nbye`)).toEqual([`secret: ${key}\n-----END RSA PRIVATE KEY-----`]);
    expect(found(`${key}\nThe end of it`)).toEqual([`secret: ${key}`]);
  });
  it.each([
    'sk-learn-contrib-something-else', 'task-based-scheduling-of-things', 'Password: Required', 'password: ••••••••', 'Forgot your password? Click here', 'token: 2025-12-31',
    'API_KEY=${API_KEY}', 'apiKey: process.env.API_KEY1', 'max_tokens=4096', '9fceb02d0ae598e95dc970b74767f19372d61af8', 'npm_config_registry', 'https://example.com:8080/a@b', 'secret: v1.2.3-beta4',
  ])('leaves %s', (v) => { expect(found(v)).toEqual([]); });
});

const DOC = { width: 2000, height: 2000 };
/** A line of text: 10 px a character, 20 px tall. */
const line = (text: string, x: number, y: number, more: Partial<TextLine> = {}): TextLine => {
  let at = x;
  const words = text.split(' ').map((w) => { const o = { text: w, x: at, y, w: w.length * 10, h: 20 }; at += o.w + 10; return o; });
  return { text, x, y, w: text.length * 10, h: 20, words, ...more };
};
/** Whether the boxes of the finds cover all of `r`. */
const covered = (lines: TextLine[], r: { x: number; y: number; w: number; h: number }) =>
  findSensitive(lines, DOC).some((f) => f.boxes.some((b) => b.x <= r.x && b.y <= r.y && b.x + b.width >= r.x + r.w && b.y + b.height >= r.y + r.h));

describe('findSensitive: boxes', () => {
  it('covers every word of a value, and only them', () => {
    const l = line('Card 4111 1111 1111 1111 valid', 100, 100), [f, ...rest] = findSensitive([l], DOC);
    expect(rest).toEqual([]);
    expect(f.text).toBe('4111 1111 1111 1111');
    expect(f.boxes).toHaveLength(1);
    expect(f.boxes[0].x).toBeLessThan(l.words[1].x);
    expect(f.boxes[0].x).toBeGreaterThan(l.words[0].x + l.words[0].w);
    expect(f.boxes[0].x + f.boxes[0].width).toBeGreaterThan(l.words[4].x + l.words[4].w);
    expect(f.boxes[0].x + f.boxes[0].width).toBeLessThan(l.words[5].x);
  });
  it('joins a value the recognizer cut into several boxes of a row', () => {
    const parts = [line('4111 1111', 100, 100), line('1111 1111', 220, 102)];
    for (const p of parts) expect(covered(parts, p)).toBe(true);
    const mail = [line('ana.silva', 100, 200), line('@example.com', 191, 201)]; // touching: no space between them
    for (const p of mail) expect(covered(mail, p)).toBe(true);
    expect(findSensitive(mail, DOC)[0].text).toBe('ana.silva@example.com');
  });
  it('covers a value that goes on over the next lines, with a box on each', () => {
    const cases = [
      [line(`key ${KEYS.openai.slice(0, 30)}`, 100, 100), line(KEYS.openai.slice(30), 100, 124)],
      [line('sk-', 100, 100), line(KEYS.openai.slice(3), 100, 124)],
      [line('write to ana.silva@exam', 100, 100), line('ple.com today', 100, 124)],
      [line('IBAN FR14 2004 1010', 100, 100), line('0505 0001 3M02 606', 100, 124)],
      [line('card 4111 1111', 100, 100), line('1111 1111 ok', 100, 124)],
      [line('call +33 6 12', 100, 100), line('34 56 78 now', 100, 124)],
    ];
    for (const lines of cases) {
      const f = findSensitive(lines, DOC);
      expect(f, lines[0].text).toHaveLength(1);
      expect(f[0].boxes, lines[0].text).toHaveLength(2);
    }
    const [f] = findSensitive(cases[0], DOC);
    expect(f.boxes[1].x).toBeLessThan(100);
    expect(f.boxes[1].x + f.boxes[1].width).toBeGreaterThan(cases[0][1].x + cases[0][1].w);
  });
  it('does not join columns, or the line after a whole value', () => {
    expect(findSensitive([line('4111 1111', 100, 100), line('1111 1111', 600, 100)], DOC)).toEqual([]);
    const f = findSensitive([line('ana@example.com', 100, 100), line('Thanks', 100, 124)], DOC);
    expect(f.map((x) => [x.text, x.boxes.length])).toEqual([['ana@example.com', 1]]);
  });
  it('covers the whole line when its words are only placed by a guess', () => {
    const l = line('mail ana@example.com', 100, 100, { approx: true });
    expect(covered([l], l)).toBe(true);
  });
  it('stays inside the picture, reads lines with no words, and lists top to bottom', () => {
    const f = findSensitive([line('+33 6 12 34 56 78', 100, 300), { ...line('ana@example.com', 0, 0), words: [] }], DOC);
    expect(f.map((x) => x.kind)).toEqual(['email', 'phone']);
    expect(f[0].boxes[0]).toMatchObject({ x: 0, y: 0 });
  });
});

describe('faces', () => {
  const PIXELS = SENSITIVE_STYLE, SOLID: SensitiveStyle = { ...PIXELS, face: 'solid' }, BOX: SensitiveStyle = { ...PIXELS, face: 'rect' };
  it('are hidden with the whole head, inside the picture', () => {
    const [a, b, ...rest] = faceFinds([{ x: 500, y: 500, w: 100, h: 100 }, { x: 0, y: 0, w: 100, h: 100 }, { x: 5000, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 0, h: 5 }], DOC);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ kind: 'face', boxes: [{ x: 0, y: 0, width: 125, height: 120 }] });
    expect(b.boxes).toEqual([{ x: 475, y: 455, width: 150, height: 165 }]);
  });
  it('are pixelated in an oval by default; a rectangle when asked, and always as a solid block', () => {
    const f = faceFinds([{ x: 500, y: 500, w: 100, h: 100 }], DOC), bounds = f[0].boxes[0];
    expect(redactionsFor(f, PIXELS, () => 'n')).toEqual([{ kind: 'redaction', id: 'n', bounds, method: 'pixelate', shape: 'ellipse' }]);
    expect(redactionsFor(f, BOX, () => 'n')).toEqual([{ kind: 'redaction', id: 'n', bounds, method: 'pixelate' }]);
    expect(redactionsFor(f, SOLID, () => 'n')).toEqual([{ kind: 'redaction', id: 'n', bounds, method: 'solid' }]);
  });
  it('cut by the edge of the picture get the whole box when an oval would leave a part of the face out', () => {
    const shape = (x: number, y: number) => { const [r] = redactionsFor(faceFinds([{ x, y, w: 100, h: 100 }], DOC), PIXELS, () => 'n'); return r.kind === 'redaction' ? r.shape : null; };
    expect(shape(-50, 300)).toBeUndefined();
    expect(shape(0, 0)).toBeUndefined();
    expect(shape(300, 40)).toBe('ellipse'); // only the room above the head is cut
  });
  it('already in the same oval are left out, not those a rectangle would still cover more of', () => {
    const f = faceFinds([{ x: 500, y: 500, w: 100, h: 100 }], DOC), done = redactionsFor(f, PIXELS, () => 'n');
    expect(notHidden(f, done, PIXELS)).toEqual([]);
    expect(notHidden(f, done, BOX)).toEqual(f);
    expect(notHidden(f, done, SOLID)).toEqual(f);
    expect(notHidden(f, redactionsFor(f, SOLID, () => 'n'), PIXELS)).toEqual([]);
  });
});

describe('redactions', () => {
  const finds = findSensitive([line('ana@example.com', 100, 100)], DOC), bounds = finds[0].boxes[0];
  const SOLID: SensitiveStyle = { ...SENSITIVE_STYLE, text: 'solid' };
  it('pixelate by default, one rectangle per box', () => {
    expect(redactionsFor(finds, SENSITIVE_STYLE, () => 'n')).toEqual([{ kind: 'redaction', id: 'n', bounds, method: 'pixelate' }]);
    expect(redactionsFor(finds, SOLID, () => 'n')).toEqual([{ kind: 'redaction', id: 'n', bounds, method: 'solid' }]);
  });
  it('are solid blocks by default for cards, keys and passwords, each group with its own choice', () => {
    const all = findSensitive([line('ana@example.com', 100, 100), line('4111 1111 1111 1111', 100, 200), line(KEYS.aws, 100, 300)], DOC);
    const methods = (style: SensitiveStyle) => redactionsFor(all, style, () => 'n').map((a) => a.kind === 'redaction' && a.method);
    expect(all.map((f) => f.kind)).toEqual(['email', 'card', 'secret']);
    expect(methods(SENSITIVE_STYLE)).toEqual(['pixelate', 'solid', 'solid']);
    expect(methods({ ...SENSITIVE_STYLE, text: 'erase', secret: 'pixelate' })).toEqual(['erase', 'pixelate', 'pixelate']);
    // a card that is only pixelated is still proposed
    const pixelated = redactionsFor(all, { ...SENSITIVE_STYLE, secret: 'pixelate' }, () => 'n');
    expect(notHidden(all, pixelated, SENSITIVE_STYLE).map((f) => f.kind)).toEqual(['card', 'secret']);
  });
  it('leave out what is hidden already; what is only pixelated is still proposed for a solid block', () => {
    const over = (method: 'solid' | 'pixelate' | 'blur', shape?: 'ellipse'): Annotation[] => [{ kind: 'redaction', id: 'r', bounds, method, shape }];
    expect(notHidden(finds, over('solid'), SENSITIVE_STYLE)).toEqual([]);
    expect(notHidden(finds, over('pixelate'), SENSITIVE_STYLE)).toEqual([]);
    expect(notHidden(finds, over('pixelate'), SOLID)).toEqual(finds);
    expect(notHidden(finds, over('blur'), SOLID)).toEqual(finds);
    expect(notHidden(finds, over('blur'), SENSITIVE_STYLE)).toEqual([]);
    expect(notHidden(finds, over('pixelate', 'ellipse'), SENSITIVE_STYLE)).toEqual(finds); // the ends of the text show
    expect(notHidden(finds, [], SENSITIVE_STYLE)).toEqual(finds);
  });
});
