// Test harness for the account panel and the sign-in sheet (e2e/a11y.mjs and screenshots), without the desktop backend:
// the real sheet over a fake service. Served by the Vite dev server only; not part of the app's build.
//   /e2e/account.html?state=free|pro|almost|full|grace|pastdue|store|old|loading|error|revoked|offline
//                         |signin|merge|wrong|expired|limited|signin-offline&theme=light|dark&lang=en|ar|de…
// Signing in: the code 042917 is right; with `merge` this device had 3 pictures and the account 12.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import { applyLang, loadLang, setLangPref } from '../src/i18n';
import { accountFromWire, codeResultFromWire, DEFAULT_CONFIG, devicesFromWire, signInStartFromWire, signInStatusFromWire } from '../src/lib/cloud';
import { AccountSheet } from '../src/cloud/account/AccountSheet';
import { keepAccountCopy } from '../src/cloud/account/accountModel';

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'free';
document.documentElement.dataset.theme = q.get('theme') === 'dark' ? 'dark' : 'light';

const MB = 1024 * 1024, GB = 1024 * MB;
const free = { signed_in: true, email: 'ana@example.com', plan: 'free', plan_label: 'Free', plan_rank: 0, purchases: true, watermark: true, prices: { month: '€3.99', year: '€39' }, devices: 2,
  storage: { used: 12 * MB, count: 21, limit: 25 * MB } as Record<string, unknown> };
const sub = { status: 'active', interval: 'year', plan: 'pro', period_end: '2027-03-12T00:00:00Z', cancel_at_period_end: false };
const pro = { ...free, plan: 'pro', plan_label: 'Pro', plan_rank: 1, watermark: false, subscription: sub, storage: { used: 3.2 * GB, count: 412, limit: 50 * GB } };
const wires: Record<string, object> = {
  pro, store: { ...free, purchases: false, storage: { used: 22 * MB, count: 21, limit: 25 * MB } },
  almost: { ...free, storage: { used: 22 * MB, count: 21, limit: 25 * MB } },
  full: { ...free, storage: { used: 25 * MB, count: 30, limit: 25 * MB }, notices: [{ id: 'n1', level: 'warning', text: 'Maintenance on Sunday from 02:00 to 03:00 UTC.', action: { url: 'https://skitchcraft.com/status', label: 'Status' } }] },
  grace: { ...free, storage: { used: 60 * MB, count: 80, limit: 25 * MB, over: true, grace_until: '2099-01-10T00:00:00Z' } },
  pastdue: { ...pro, subscription: { ...sub, status: 'past_due' } },
};
const SIGN_IN = ['signin', 'merge', 'wrong', 'expired', 'limited', 'signin-offline'];
let wire: object | null = SIGN_IN.includes(state) ? { signed_in: false, storage: { used: MB, count: state === 'signin' ? 0 : 3, limit: 25 * MB } } : wires[state] ?? free;
let devices = [{ id: '1111111111111111', label: 'macOS', current: true, last_used_at: '2026-12-21T09:00:00Z' }, { id: '2222222222222222', label: 'Windows', current: false, last_used_at: '2026-12-02T09:00:00Z' }];
if (state === 'offline') keepAccountCopy({ account: accountFromWire(free, DEFAULT_CONFIG), devices: devicesFromWire({ devices }) });
else localStorage.removeItem('sc-account-copy');
if (state.endsWith('offline')) Object.defineProperty(navigator, 'onLine', { get: () => false });
if (state === 'error') keepAccountCopy({ account: accountFromWire(free, DEFAULT_CONFIG), devices: null });

const refuse = (code: string, message: string) => Promise.reject(Object.assign(new Error(message), { code }));
const log = (what: string) => { document.body.dataset.log = `${document.body.dataset.log ?? ''} ${what}`.trim(); };
let tries = 5;

function Harness() {
  const [open, setOpen] = useState(true);
  const [reload, setReload] = useState(0);
  return (
    <main style={{ minHeight: '100vh' }}>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      {open && <AccountSheet reload={reload} config={() => Promise.resolve(DEFAULT_CONFIG)}
        account={() => (state === 'loading' ? new Promise(() => {}) : state === 'error' ? refuse('unavailable', 'unavailable') : state === 'offline' ? refuse('offline', 'no_connection')
          : state === 'revoked' && wire ? refuse('rejected', 'key_revoked') : Promise.resolve(accountFromWire(wire as Record<string, unknown> | null, DEFAULT_CONFIG)))}
        devices={() => Promise.resolve(state === 'old' ? null : devicesFromWire({ devices }))}
        disconnect={async (id) => { devices = devices.filter((d) => d.id !== id); log(`disconnect:${id}`); }}
        signIn={(email) => { log(`mail:${email}`); return state === 'limited' ? refuse('rate_limited', 'rate_limited')
          : Promise.resolve(signInStartFromWire({ request: 'ABC', expires_at: new Date(Date.now() + (state === 'expired' ? 0 : 600_000)).toISOString(), poll_after: 60, resend_after: 30 })); }}
        signInStatus={() => Promise.resolve(signInStatusFromWire({ status: 'pending' }))}
        signInCode={async (_, code) => {
          log(`code:${code}`);
          if (code !== '042917') return codeResultFromWire({ status: 'wrong_code', attempts_left: --tries });
          wire = { ...free, storage: { ...free.storage, count: state === 'merge' ? 15 : 3 } };
          return codeResultFromWire({ status: 'done' });
        }}
        cancelSignIn={async () => log('cancel')}
        signOut={async () => { wire = null; log('signout'); }} deleteAccount={async () => { wire = null; log('delete'); }}
        manage={async () => log('manage')} openWeb={async () => log('web')} open={log}
        onPlans={() => log('plans')} onLibrary={() => { log('library'); setOpen(false); }} onFreeUp={() => log('freeup')}
        onChanged={() => { log('changed'); setReload((n) => n + 1); }} fix={async (f) => { if (f.kind === 'reconnect') wire = null; log(`fix:${f.kind}`); }} onClose={() => setOpen(false)} />}
    </main>
  );
}

const lang = q.get('lang');
if (lang) setLangPref(lang);
void loadLang().catch(() => {}).then(() => {
  applyLang();
  createRoot(document.getElementById('root')!).render(<Harness />);
});
