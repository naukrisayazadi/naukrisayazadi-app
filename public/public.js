import { rpc, signIn, signUp } from './api.js';
import { html, put, $, num, onSubmit, toast } from './ui.js';
import { shareButtons, wireShare, link } from './pwa.js';
import { performancePanel } from './perf.js';

export const WA = 'https://wa.me/923317028454';
const wa = text => WA + '?text=' + encodeURIComponent(text);
export const FB = 'https://www.facebook.com/NaukriSayAzadi', YT = 'https://www.youtube.com/@NaukriSayAzadi';
const cta = () => html`<a class="btn" href="#/subscribe">JOIN NAUKRISAYAZADI PREMIUM</a>
  <a class="btn alt" target="_blank" rel="noopener" href="${wa('Assalam o Alaikum, I want to join NaukriSayAzadi Premium.')}">CONTACT US ON WHATSAPP</a>`;

export async function home(el) {
  put(el, html`<section class="hero"><div class="wrap"><h1>Every Trade Deserves a Clear Plan.</h1>
    <h2 class="sub-head">Defined Entry. Three Profit Targets. Clear Stop Loss.</h2>
    <ul class="levels" aria-label="Every signal includes these five levels">
      <li><span>ENTRY</span></li><li class="tp"><span>TP1</span></li><li class="tp"><span>TP2</span></li><li class="tp"><span>TP3</span></li><li class="sl"><span>STOP LOSS</span></li></ul>
    <p>NaukriSayAzadi brings you structured Pakistan Stock Exchange trading ideas with clear Entry, TP1, TP2, TP3 and Stop Loss levels — backed by a transparent, dated performance record of wins and losses.</p>
    ${cta()}<a class="btn alt" href="#/performance">View performance</a>
    <p class="tagline">Wealth Begins Where Salary Ends.</p></div></section>
  <div class="wrap"><h2>How it works</h2><div class="grid">
    <div class="card"><h3>Every call is recorded</h3><p>Each signal is time-stamped when published. Signals cannot be deleted, and corrections are kept alongside the original.</p></div>
    <div class="card"><h3>Members see the full plan</h3><p>Entry range, TP1, TP2, TP3, stop-loss, analysis and every later update.</p></div>
    <div class="card"><h3>You can check the history</h3><p>Anyone can review results by date before deciding to subscribe.</p></div></div>
    <h2>Performance at a glance</h2><div data-perf></div></div>`);
  await performancePanel($('[data-perf]', el));
}
export async function performance(el, period) {
  put(el, html`<div class="wrap"><h1>Trading performance</h1><p>GET ACCESS TO TRADING SIGNALS</p>${cta()}${shareButtons()}<div data-perf></div></div>`);
  const box = $('[data-perf]', el);
  // The shared link carries the chosen period (custom date ranges share as "all time").
  wireShare(el, () => {
    const v = $('[name=preset]', box)?.value;
    return ['NaukriSayAzadi: recorded PSX trading performance', link('#/performance' + (v && v !== 'all' && v !== 'custom' ? '/' + v : ''))];
  });
  const loading = performancePanel(box, { history: true, preset: period }); // draws the filters immediately
  el.dispatchEvent(new Event('change'));
  await loading;
}
export async function about(el) {
  const info = await rpc('site_info');
  put(el, html`<div class="wrap"><h1>About</h1><h2>NaukriSayAzadi</h2><p>Pakistan Stock Exchange trading signals and market advisory.</p>
    <h2>The analyst</h2><p class="pre">${info.settings.about}</p>
    <h2>Contact</h2><p>WhatsApp: <a target="_blank" rel="noopener" href="${WA}">0331 702 8454</a><br>
    Facebook: <a target="_blank" rel="noopener" href="${FB}">Facebook.com/NaukriSayAzadi</a><br>YouTube: <a target="_blank" rel="noopener" href="${YT}">youtube.com/@NaukriSayAzadi</a></p>
    <h2>Disclaimer</h2><p class="pre">${info.settings.disclaimer}</p>${info.settings.regulatory_note ? html`<p class="pre">${info.settings.regulatory_note}</p>` : ''}</div>`);
}
export async function subscribe(el) {
  const info = await rpc('site_info');
  put(el, html`<div class="wrap"><h1>Become a Premium Member</h1><div class="grid">${info.plans.map(p => html`<div class="card"><h3>${p.name}</h3>
    <p class="sym">${p.price === null ? 'Ask us' : 'Rs ' + num(p.price)}</p><p class="mute">${p.months} month${p.months > 1 ? 's' : ''} of access</p></div>`)}</div>
    <h2>Steps</h2><ol><li><a href="#/register">Create your free account</a>.</li><li>Pay by Bank Transfer, JazzCash or Easypaisa.</li>
    <li>Log in and submit your transaction reference.</li><li>Access opens once your payment is verified.</li></ol>
    <div class="notice pre">${info.settings.payment_instructions}</div>
    <a class="btn" href="#/register">Create account</a><a class="btn alt" target="_blank" rel="noopener" href="${wa('I have a question about NaukriSayAzadi Premium.')}">Ask on WhatsApp</a>
    <p class="mute pre">${info.settings.disclaimer}</p></div>`);
}
export function login(el, done) {
  put(el, html`<div class="wrap narrow"><h1>Member login</h1><form data-f>
    <label>Email<input type="email" name="email" autocomplete="username" required></label>
    <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
    <label class="check"><input type="checkbox" name="stay" checked>Keep me signed in on this device</label>
    <span class="mute">Untick on a shared or borrowed phone.</span>
    <button class="btn">Log in</button></form>
    <p>New here? <a href="#/register">Create an account</a>.</p>
    <p class="mute">Forgot your password? <a target="_blank" rel="noopener" href="${wa('Please reset my NaukriSayAzadi password.')}">Message us on WhatsApp</a>.</p></div>`);
  onSubmit($('[data-f]', el), async d => { await signIn(d.email.trim(), d.password, !!d.stay); await done(); });
}
export function register(el, done) {
  put(el, html`<div class="wrap narrow"><h1>Create account</h1><form data-f>
    <label>Full name<input name="name" required maxlength="100" autocomplete="name"></label>
    <label>WhatsApp number<input name="phone" required maxlength="30" inputmode="tel" autocomplete="tel"></label>
    <label>Email<input type="email" name="email" required autocomplete="username"></label>
    <label>Password (10 characters or more)<input type="password" name="password" minlength="10" required autocomplete="new-password"></label>
    <label class="check"><input type="checkbox" required>I understand that trading carries risk and no profit is guaranteed.</label>
    <button class="btn">Create account</button></form></div>`);
  onSubmit($('[data-f]', el), async d => {
    if (await signUp(d.email.trim(), d.password, d.name.trim(), d.phone.trim())) await done();
    else toast('Account created. Check your email to confirm it, then log in.');
  });
}
