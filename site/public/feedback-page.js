// The feedback page: the app's "Send feedback" sheet on the site. Opened from the app ("Continue in your browser"),
// it starts from the draft and the diagnostics the app put in the address (feedback-link.js); opened directly, it
// attaches what the browser can tell (its name and system). It posts to /api/feedback, as the app does.
//
// The draft is kept in session storage until it is sent, so a language picked in the header, or a reload, keeps it;
// the fragment is then taken out of the address, so it does not stay in the history.
import { LANG, key, t } from './i18n.js';
import { decodeFeedbackLink, platformOf } from './feedback-link.js';

const $ = (sel) => document.querySelector(sel);
const DRAFT_KEY = 'sc-feedback';
const ENDPOINT = '/api/feedback';
/** The Worker refuses screenshots of more than 2.5 MB; stay under it. */
const MAX_SHOT_BYTES = 2_400_000;
const MAX_SHOT_SIDE = 2560;

const ERRORS = {
  invalid_email: key('This e-mail address does not look right.'),
  rate_limited: key('Too many messages for now. Please try again later.'),
  failed: key('The message could not be sent. Check your connection and try again.'),
};

const form = $('[data-feedback-form]');
const message = $('[data-message]');
const email = $('[data-email]');
const attach = $('[data-attach]');
const diagText = $('[data-diag-text]');
const send = $('[data-send]');
const error = $('[data-error]');
const shotImg = $('[data-shot-img]');
const shotFile = $('[data-shot-file]');
const crash = $('[data-kind="crash"]');

/** Diagnostics when the page was not opened from the app. */
function browserDiagnostics() {
  const lines = [
    'Sent from the SkitchCraft website (feedback page)',
    `Browser: ${navigator.userAgent}`,
    `Languages: ${(navigator.languages ?? [navigator.language]).join(', ')}`,
    `Screen: ${screen.width} x ${screen.height} @${devicePixelRatio}x, window ${innerWidth} x ${innerHeight}`,
  ];
  try { lines.push(`Time zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`); } catch { /* not given */ }
  return lines.join('\n');
}

/** { kind, message, email, attach, crash, app: null | { diagnostics, shot, version, platform, locale } }; `crash`:
 * the app handed over a crash report, so the Crash kind is offered, as in the app. */
let draft = { kind: 'bug', message: '', email: '', attach: true, crash: false, app: null };
/** Base64 JPEG; not kept in session storage (too big). */
let screenshot = null;
let sending = false;

function save() {
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); return true; } catch { return false; }
}
function restore() {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null');
    if (d && typeof d === 'object' && typeof d.message === 'string') draft = { ...draft, ...d };
  } catch { /* a fresh draft */ }
}

function paint() {
  if (draft.crash) crash.hidden = false; else crash.remove();
  for (const b of document.querySelectorAll('[data-kind]')) b.setAttribute('aria-checked', String(b.dataset.kind === draft.kind));
  message.value = draft.message;
  email.value = draft.email;
  attach.checked = draft.attach;
  const app = draft.app;
  $('[data-from-app]').hidden = !app;
  $('[data-attach-app]').hidden = !app;
  $('[data-attach-web]').hidden = !!app;
  $('[data-diag]').hidden = !draft.attach;
  diagText.textContent = app ? app.diagnostics || `SkitchCraft ${app.version}` : browserDiagnostics();
  $('[data-shot-note]').hidden = !(app?.shot && !screenshot);
  paintShot();
  paintSend();
}
function paintShot() {
  shotImg.hidden = !screenshot;
  if (screenshot) shotImg.src = `data:image/jpeg;base64,${screenshot}`; else shotImg.removeAttribute('src');
  $('[data-shot-remove]').hidden = !screenshot;
  $('[data-shot-label]').hidden = !!screenshot;
  $('[data-shot-add]').hidden = !!screenshot;
  $('[data-shot-note]').hidden = !(draft.app?.shot && !screenshot);
}
function paintSend() {
  send.disabled = sending || draft.message.trim() === '';
  send.textContent = sending ? t('Sending…') : t('Send');
}
function showError(text) {
  error.hidden = !text;
  error.textContent = text ? t(text) : '';
}

/** The picture as a base64 JPEG the Worker takes: scaled down and compressed until it fits. */
async function toJpeg(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    let scale = Math.min(1, MAX_SHOT_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    for (let quality = 0.9; ; quality -= 0.15) {
      if (quality < 0.45) { quality = 0.75; scale *= 0.7; }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff'; // transparent parts would turn black in a JPEG
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob) throw new Error('no blob');
      if (blob.size <= MAX_SHOT_BYTES || canvas.width < 64) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(s);
      }
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function addPicture(file) {
  if (!file || !file.type.startsWith('image/')) return;
  showError(null);
  try {
    screenshot = await toJpeg(file);
  } catch {
    showError(key('This picture could not be added.'));
  }
  paintShot();
}

async function submit() {
  if (sending || draft.message.trim() === '') return;
  sending = true;
  showError(null);
  paintSend();
  const app = draft.app;
  const payload = {
    kind: draft.kind,
    message: draft.message.trim(),
    email: draft.email.trim() || undefined,
    diagnostics: draft.attach ? diagText.textContent : undefined,
    screenshot: screenshot ?? undefined,
    version: app?.version ?? '',
    platform: app?.platform ?? platformOf(navigator.userAgent),
    locale: app?.locale || LANG,
    source: 'web',
  };
  let result = 'failed';
  try {
    const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (res.ok) result = 'sent';
    else if (res.status === 429) result = 'rate_limited';
    else if (res.status === 400 && (await res.json().catch(() => null))?.error === 'invalid_email') result = 'invalid_email';
  } catch { /* offline */ }
  sending = false;
  if (result === 'sent') {
    try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* nothing kept */ }
    form.hidden = true;
    $('[data-from-app]').hidden = true;
    $('[data-sent]').hidden = false;
    $('[data-again]').focus();
    return;
  }
  paintSend();
  showError(ERRORS[result]);
}

// events
for (const b of document.querySelectorAll('[data-kind]')) {
  b.addEventListener('click', () => { draft.kind = b.dataset.kind; save(); paint(); });
}
message.addEventListener('input', () => { draft.message = message.value; save(); paintSend(); });
message.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); } });
email.addEventListener('input', () => { draft.email = email.value; save(); });
attach.addEventListener('change', () => { draft.attach = attach.checked; save(); paint(); });
form.addEventListener('submit', (e) => { e.preventDefault(); void submit(); });
$('[data-shot-add]').addEventListener('click', () => shotFile.click());
shotFile.addEventListener('change', () => { void addPicture(shotFile.files?.[0]); shotFile.value = ''; });
$('[data-shot-remove]').addEventListener('click', () => { screenshot = null; paintShot(); $('[data-shot-add]').focus(); });
// a picture pasted or dropped anywhere on the page
addEventListener('paste', (e) => {
  const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (file) { e.preventDefault(); void addPicture(file); }
});
const shotBox = $('.support-shot');
addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); shotBox.classList.add('drop'); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) shotBox.classList.remove('drop'); });
addEventListener('drop', (e) => {
  shotBox.classList.remove('drop');
  const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (file) { e.preventDefault(); void addPicture(file); }
});
$('[data-again]').addEventListener('click', () => {
  draft = { kind: draft.kind === 'crash' ? 'bug' : draft.kind, message: '', email: draft.email, attach: true, crash: false, app: draft.app && { ...draft.app, shot: false } };
  screenshot = null;
  save();
  $('[data-sent]').hidden = true;
  form.hidden = false;
  paint();
  message.focus();
});

// start: the app's draft in the address wins over a draft kept from before
restore();
const handed = await decodeFeedbackLink(location.hash);
if (handed) {
  const { kind, message: text, email: mail, attach: on, ...app } = handed;
  draft = { kind, message: text, email: mail, attach: on, crash: kind === 'crash', app };
  // out of the address (and so of the history) once kept; without storage, it stays so a reload keeps it
  if (save()) history.replaceState(null, '', location.pathname + location.search);
}
paint();
message.focus();
