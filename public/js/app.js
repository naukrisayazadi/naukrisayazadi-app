import { rpc, configured, loggedIn, signOut } from './api.js';
import { html, put, $, toast } from './ui.js';
import * as pub from './public.js';
import * as mem from './member.js';
import { admin, ADMIN_NAV } from './admin.js';
import { installPage, installed, watchConnection } from './pwa.js';

const app = $('#app');
let run = 0, loadedAt = 0;
const MEMBER_SCREENS = ['members', 'signal', 'history', 'reports', 'notifications'];
const LIVE = ['members', 'signal', 'notifications']; // screens safe to reload automatically (nothing being typed)
const route0 = () => location.hash.replace(/^#\/?/, '').split('/')[0];

// Bottom menu on phones.
function tabs(me, route, page) {
  const t = (href, icon, text, on) => html`<a href="${href}" class="${on ? 'on' : ''}"><i aria-hidden="true">${icon}</i>${text}</a>`;
  let items;
  if (me?.role === 'admin' && route === 'admin') items = [t('#/admin', '⌂', 'Overview', !page), t('#/admin/new', '＋', 'New', page === 'new'),
    t('#/admin/signals', '▤', 'Signals', /^signal/.test(page)), t('#/admin/payments', '₨', 'Payments', page === 'payments'), t('#/more', '≡', 'More', false)];
  else if (me?.premium) items = [t('#/members', '▲', 'Active', route === 'members'), t('#/history', '▤', 'All calls', route === 'history'),
    t('#/notifications', me.unread && route !== 'notifications' ? '●' : '○', me.unread && route !== 'notifications' ? 'Alerts (' + me.unread + ')' : 'Alerts', route === 'notifications'),
    t('#/performance', '◔', 'Results', route === 'performance'), t('#/more', '≡', 'More', route === 'more')];
  else items = [t('#/', '⌂', 'Home', route === ''), t('#/performance', '◔', 'Results', route === 'performance'), t('#/subscribe', '★', 'Join', route === 'subscribe'),
    me ? t('#/account', '◉', 'Account', route === 'account') : t('#/login', '◉', 'Log in', route === 'login'), t('#/more', '≡', 'More', route === 'more')];
  put($('#tabs'), items);
}
function more(el, me) {
  const a = (href, text) => html`<a href="${href}">${text}</a>`;
  put(el, html`<div class="wrap menu"><h2>Menu</h2><div class="card">
    ${me?.role === 'admin' ? ADMIN_NAV.map(([k, n]) => a('#/admin' + (k && '/' + k), 'Admin: ' + n)) : ''}
    ${me?.premium ? [a('#/members', 'Active signals'), a('#/reports', 'My performance reports')] : ''}
    ${me ? a('#/account', 'My membership') : [a('#/login', 'Member login'), a('#/subscribe', 'Become a Premium Member')]}
    ${a('#/', 'Home')}${a('#/performance', 'Public performance')}${a('#/about', 'About and disclaimer')}${installed() ? '' : a('#/install', 'Add to home screen')}
    </div>${me ? html`<p><button class="btn alt" data-out2>Log out</button></p>` : ''}</div>`);
  $('[data-out2]', el)?.addEventListener('click', async () => { await signOut(); go('#/'); });
}
// Phone tables show each column's name beside its value.
new MutationObserver(() => {
  for (const table of app.querySelectorAll('table:not([data-done])')) {
    const heads = [...table.querySelectorAll('thead th')].map(h => h.textContent);
    for (const tr of table.querySelectorAll('tbody tr')) [...tr.children].forEach((td, i) => { if (heads[i]) td.dataset.label = heads[i]; });
    table.dataset.done = '1';
  }
}).observe(app, { childList: true, subtree: true });
const go = h => { if (location.hash === h) return render(); location.hash = h; };

function chrome(me, route, page) {
  const a = (href, text, on) => html`<a href="${href}" class="${on ? 'on' : ''}">${text}</a>`;
  const premium = me?.premium;
  put($('#top'), html`<div class="bar"><div class="wrap"><a class="brand" href="#/"><img src="/icons/logo.png" alt="">NaukriSayAzadi</a>
    ${LIVE.includes(route) || (route === 'admin' && !page) ? html`<button class="link refresh" data-refresh>↻ Refresh</button>` : ''}<nav class="main" aria-label="Main">
    ${a('#/', 'Home', route === '')}${a('#/performance', 'Performance', route === 'performance')}${a('#/about', 'About', route === 'about')}
    ${me ? html`${premium ? a('#/members', 'Members area') : a('#/account', 'My account')}${me.role === 'admin' ? a('#/admin', 'Admin', route === 'admin') : ''}<button class="link" data-out>Log out</button>`
      : html`${a('#/subscribe', 'Become a Premium Member', route === 'subscribe')}${a('#/login', 'Member login', route === 'login')}`}</nav></div></div>
    ${me && route === 'admin' ? html`<div class="bar sub"><div class="wrap"><nav aria-label="Admin">${ADMIN_NAV.map(([k, n]) => a('#/admin' + (k && '/' + k), n, page === k))}</nav></div></div>` : ''}
    ${me && ['members', 'signal', 'history', 'reports', 'notifications', 'account'].includes(route) ? html`<div class="bar sub"><div class="wrap"><nav aria-label="Members">
      ${premium ? html`${a('#/members', 'Dashboard', route === 'members')}${a('#/history', 'All calls', route === 'history')}${a('#/reports', 'Reports', route === 'reports')}
      <a href="#/notifications" class="${route === 'notifications' ? 'on' : ''}">Notifications${me.unread && route !== 'notifications' ? html`<span class="badge-n">${me.unread}</span>` : ''}</a>` : ''}
      ${a('#/account', 'Membership', route === 'account')}</nav></div></div>` : ''}`);
  tabs(me, route, page);
  $('[data-refresh]')?.addEventListener('click', render);
  $('[data-out]')?.addEventListener('click', async () => { await signOut(); go('#/'); });
  document.body.classList.toggle('terminal', !!me && MEMBER_SCREENS.includes(route));
}

async function render() {
  const mine = ++run;
  const [route = '', p1 = '', p2 = ''] = location.hash.replace(/^#\/?/, '').split('/');
  // Each screen gets its own container, so a slow earlier screen can never overwrite a newer one.
  const el = document.createElement('div');
  try {
    let me = null;
    if (loggedIn()) {
      try { me = await rpc('me'); } catch (e) { if (loggedIn() && e.status !== 401) throw e; await signOut(); }
    }
    if (mine !== run) return;
    loadedAt = Date.now();
    // The home-screen icon opens here.
    if (route === 'start') { location.replace(me?.role === 'admin' ? '#/admin' : me?.premium ? '#/members' : me ? '#/account' : '#/'); return; }
    chrome(me, route, route === 'admin' ? p1 : '');
    app.replaceChildren(el);
    el.innerHTML = '<p class="wrap">Loading…</p>';
    // After login, stay on the link that was tapped (for example a signal shared on WhatsApp).
    const done = async () => {
      if (route !== 'login' && route !== 'register') return render();
      const u = await rpc('me'); go(u.role === 'admin' ? '#/admin' : u.premium ? '#/members' : '#/account');
    };
    const member = ['members', 'signal', 'history', 'reports', 'notifications', 'account', 'admin'].includes(route);
    if (member && !me) { pub.login(el, done); return; }
    if (route === 'admin') {
      if (me.role !== 'admin') { put(el, html`<p class="wrap">This page is for the administrator only.</p>`); return; }
      await admin(el, p1, p2, render);
    } else if (route === 'account') await mem.account(el, me, render);
    else if (member) {
      if (!me.premium) { put(el, html`<div class="wrap">${mem.membershipNotice(me)}</div>`); return; }
      if (route === 'members') await mem.dashboard(el, me);
      else if (route === 'signal') await mem.signal(el, me, p1);
      else await mem[route](el);
    } else if (route === 'login') pub.login(el, done);
    else if (route === 'install') installPage(el);
    else if (route === 'more') more(el, me);
    else if (route === 'performance') await pub.performance(el, p1);
    else if (route === 'register') pub.register(el, done);
    else await (({ about: pub.about, subscribe: pub.subscribe })[route] || pub.home)(el);
  } catch (e) {
    if (mine !== run) return;
    app.replaceChildren(el);
    put(el, html`<div class="wrap"><p class="notice">Something went wrong: ${e.message}</p><button class="btn" data-retry>Try again</button></div>`);
    $('[data-retry]', el).addEventListener('click', render);
    toast(e.message, true);
  }
}

put($('#foot'), html`<div class="wrap"><b>NaukriSayAzadi</b> — Wealth Begins Where Salary Ends.<br>
  <a href="${pub.WA}" target="_blank" rel="noopener">WhatsApp 0331 702 8454</a> · <a href="${pub.FB}" target="_blank" rel="noopener">Facebook</a> · <a href="${pub.YT}" target="_blank" rel="noopener">YouTube</a>
  <p>Trading and investing carry risk of loss. No return is guaranteed. Past performance does not guarantee future results. <a href="#/about">Full disclaimer</a> · <a href="#/install">Add to home screen</a></p></div>`);
watchConnection();
// Returning to the app after a while reloads signal screens, so old levels are not mistaken for current ones.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - loadedAt > 30000 && LIVE.includes(route0())) render();
});
addEventListener('online', () => { if (LIVE.includes(route0())) render(); });

if (configured) { addEventListener('hashchange', () => { scrollTo(0, 0); render(); }); render(); }
else put(app, html`<div class="wrap"><h1>Almost there</h1><p class="notice">The website is online but not yet connected to its database. Add your Supabase address and publishable key to <b>config.js</b> (step 4 of the setup guide).</p></div>`);
