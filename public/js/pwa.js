// Home-screen installation, offline notice and sharing.
import { html, put, $, $$, toast, onClick } from './ui.js';

let promptEvent = null;
const ua = navigator.userAgent;
export const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptEvent = e; dispatchEvent(new Event('nsa-installable')); });
addEventListener('appinstalled', () => { promptEvent = null; toast('Installed. Look for NSA Signals on your home screen.'); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

export function watchConnection() {
  const bar = $('#offline');
  const set = () => { bar.hidden = navigator.onLine; };
  addEventListener('online', set); addEventListener('offline', set); set();
}

export function installPage(el) {
  const steps = {
    ios: html`<div class="card"><h2>iPhone and iPad</h2><ol><li>Open this website in <b>Safari</b>. If you came from WhatsApp, use its menu to open the link in Safari.</li>
      <li>Tap the <b>Share</b> button (a square with an upward arrow). On newer iPhones it may be inside the <b>•••</b> menu.</li>
      <li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Keep <b>Open as Web App</b> on, if you see it, and tap <b>Add</b>.</li>
      <li>Open <b>NSA Signals</b> from your home screen and log in once.</li></ol></div>`,
    android: html`<div class="card"><h2>Android</h2><ol><li>Open this website in <b>Chrome</b>. If you came from WhatsApp, use its menu to open the link in Chrome.</li>
      <li>Tap the <b>⋮</b> menu at the top right.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>, then <b>Install</b>.</li>
      <li>Open <b>NSA Signals</b> from your home screen.</li></ol></div>`
  };
  const draw = () => put(el, html`<div class="wrap"><h1>Add to your phone</h1>
    ${installed() ? html`<p class="notice">You are already using the installed app.</p>`
      : html`<p>Optional. The website works fully in your browser; this just adds an icon to your home screen. No app store and no payment.</p>
      ${promptEvent ? html`<p><button class="btn" data-install>Install app</button></p>` : ''}
      <div class="grid">${isIOS ? [steps.ios, steps.android] : [steps.android, steps.ios]}</div>`}</div>`);
  const wire = () => { draw(); onClick($('[data-install]', el), async () => { await promptEvent.prompt(); promptEvent = null; wire(); }); };
  wire();
  addEventListener('nsa-installable', () => { if (el.isConnected) wire(); }, { once: true });
}

export const link = hash => location.origin + '/' + hash;
export const shareButtons = () => html`<div class="share"><a class="btn wa" data-wa target="_blank" rel="noopener" href="https://wa.me/">Share on WhatsApp</a>
  <button type="button" class="btn alt" data-copy>Copy link</button></div>`;
// getMessage returns [text, url] at the moment of tapping, so it follows the filters on screen.
export function wireShare(el, getMessage) {
  const wa = $('[data-wa]', el);
  const update = () => { const [text, url] = getMessage(); wa.href = 'https://wa.me/?text=' + encodeURIComponent(text + '\n' + url); };
  update();
  for (const ev of ['pointerdown', 'focus']) wa.addEventListener(ev, update);
  el.addEventListener('change', update);
  onClick($('[data-copy]', el), async () => {
    const url = getMessage()[1];
    try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { prompt('Copy this link:', url); }
  });
}
