// The showcase manifest the browser mock reads (`?showcase=`): the sample folder and two annotated documents.
const pink = { r: 240, g: 50, b: 110, a: 255 };
const white = { r: 255, g: 255, b: 255, a: 255 };
const black = { r: 0, g: 0, b: 0, a: 255 };
const green = { r: 52, g: 199, b: 89, a: 255 };
const yellow = { r: 255, g: 204, b: 0, a: 115 };
let n = 0;
const id = () => `show-${++n}`;

/** The two annotation texts on the dashboard, per interface language. */
export const DASHBOARD_TEXT = {
  en: ['Why did conversion drop?', 'Ship it'], zh: ['转化率为什么下降？', '发布'], es: ['¿Por qué bajó la conversión?', 'Publicar'],
  hi: ['कन्वर्ज़न क्यों गिरा?', 'शिप करें'], ar: ['لماذا انخفض التحويل؟', 'انشره'], pt: ['Por que a conversão caiu?', 'Publicar'],
  bn: ['কনভার্সন কেন কমল?', 'চালু করুন'], ru: ['Почему упала конверсия?', 'В релиз'], ja: ['なぜコンバージョンが下がった？', 'リリースOK'],
  de: ['Warum sinkt die Conversion?', 'Freigeben'], fr: ['Pourquoi la conversion baisse ?', 'On publie'], ko: ['전환율이 왜 떨어졌나요?', '배포'],
  it: ['Perché la conversione è calata?', 'Pubblica'], tr: ['Dönüşüm neden düştü?', 'Yayınla'], vi: ['Vì sao tỷ lệ chuyển đổi giảm?', 'Phát hành'],
  id: ['Kenapa konversi turun?', 'Rilis'], pl: ['Czemu spadła konwersja?', 'Wydajemy'], nl: ['Waarom daalt de conversie?', 'Publiceren'],
  th: ['ทำไมคอนเวอร์ชันลดลง?', 'ปล่อยเลย'], uk: ['Чому впала конверсія?', 'У реліз'],
};

/** Dashboard.png is 2400 x 1520. */
const dashboardFor = (lang) => [
  { kind: 'highlight', id: id(), bounds: { x: 512, y: 330, width: 118, height: 40 }, color: yellow },
  { kind: 'rect', id: id(), bounds: { x: 1418, y: 176, width: 456, height: 234 }, stroke: { color: pink, width: 10 }, fill: null, cornerRadius: 22, outline: white },
  { kind: 'text', id: id(), position: { x: 1010, y: 560 }, content: DASHBOARD_TEXT[lang][0], color: pink, size: 58, background: null, outline: white },
  { kind: 'arrow', id: id(), start: { x: 1560, y: 548 }, via: { x: 1690, y: 500 }, end: { x: 1660, y: 425 }, stroke: { color: pink, width: 16 }, outline: white },
  ...[590, 698, 806, 914, 1022].map((y) => ({ kind: 'redaction', id: id(), bounds: { x: 1874, y, width: 316, height: 34 }, method: 'pixelate' })),
  { kind: 'marker', id: id(), position: { x: 2112, y: 64 }, number: 1, color: pink, radius: 30, outline: white },
  { kind: 'stamp', id: id(), position: { x: 860, y: 214 }, symbol: 'check', color: green, radius: 34, label: DASHBOARD_TEXT[lang][1], rotation: -6, outline: white },
  { kind: 'emoji', id: id(), center: { x: 1230, y: 860 }, size: 96, glyph: '1f389', rotation: 10, outline: white },
];

/** The landscapes are 2400 x 1599. */
const alpine = [
  { kind: 'ellipse', id: id(), bounds: { x: 1260, y: 520, width: 520, height: 300 }, stroke: { color: white, width: 12 }, fill: null, outline: black },
  { kind: 'arrow', id: id(), start: { x: 1010, y: 290 }, via: { x: 1230, y: 300 }, end: { x: 1380, y: 500 }, stroke: { color: white, width: 20 }, outline: black },
  { kind: 'text', id: id(), position: { x: 240, y: 250 }, content: 'Summit at sunrise', color: white, size: 84, background: null, outline: black },
  { kind: 'stamp', id: id(), position: { x: 2020, y: 300 }, symbol: 'star', color: { r: 255, g: 184, b: 0, a: 255 }, radius: 52, label: 'Favourite', outline: white },
  { kind: 'pen', id: id(), highlighter: false, stroke: { color: { r: 255, g: 214, b: 10, a: 255 }, width: 12 }, outline: black,
    points: Array.from({ length: 40 }, (_, i) => ({ x: 300 + i * 40, y: 1340 + Math.sin(i / 3) * 40 })) },
  { kind: 'marker', id: id(), position: { x: 1520, y: 940 }, number: 1, color: pink, radius: 40, outline: white },
  { kind: 'marker', id: id(), position: { x: 620, y: 960 }, number: 2, color: pink, radius: 40, outline: white },
];

const files = ['Dashboard.png', 'Alpine dawn.png', 'Proposal.pdf', 'Blue hour.png', 'Desert road.png', 'Lake at noon.png', 'Northern lights.png', 'Pink coast.png']
  .map((name) => ({ name, url: `samples/${encodeURIComponent(name)}` }));

/** More on the dashboard for the site's link preview: steps 2 and 3, and a second sticker. */
const previewExtras = () => [
  { kind: 'marker', id: id(), position: { x: 1418, y: 176 }, number: 2, color: pink, radius: 30, outline: white },
  { kind: 'marker', id: id(), position: { x: 1480, y: 740 }, number: 3, color: pink, radius: 30, outline: white },
  { kind: 'emoji', id: id(), center: { x: 2262, y: 490 }, size: 72, glyph: '1f440', rotation: -8, outline: white },
];

export const manifestFor = (lang = 'en', { preview = false } = {}) => ({
  folder: '/Users/you/Pictures/Showcase',
  files,
  documents: {
    'Dashboard.skitchcraft': { source: 'Dashboard.png', annotations: [...dashboardFor(lang), ...(preview ? previewExtras() : [])] },
    'Alpine dawn.skitchcraft': { source: 'Alpine dawn.png', annotations: alpine },
  },
});
