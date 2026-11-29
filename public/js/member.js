import { rpc, changePassword } from './api.js';
import { html, put, $, num, pct, signed, date, when, label, onSubmit, toast, todayPK } from './ui.js';
import { performancePanel } from './perf.js';


const tone = s => /TP|PROFIT/.test(s) ? 'up' : /STOP|LOSS/.test(s) ? 'down' : '';
export const tags = s => html`<span class="tag ${s.direction === 'BUY' ? 'up' : 'down'}">${s.direction}</span><span class="tag ${tone(s.status)}">${label(s.status)}</span>
  ${s.closed_at && !/CANCEL|EXPIRE/.test(s.status) ? html`<span class="tag">CLOSED</span>` : ''}${s.is_demo ? html`<span class="tag demo">DEMO – NOT REAL</span>` : ''}`;
const levels = s => html`<dl><dt>Entry</dt><dd>${Number(s.entry_min) === Number(s.entry_max) ? num(s.entry_min) : num(s.entry_min) + '–' + num(s.entry_max)}</dd>
  <dt>TP1</dt><dd class="up">${num(s.tp1)}${s.tp1_hit_at ? ' ✓' : ''}</dd><dt>TP2</dt><dd class="up">${num(s.tp2)}${s.tp2_hit_at ? ' ✓' : ''}</dd>
  <dt>TP3</dt><dd class="up">${num(s.tp3)}${s.tp3_hit_at ? ' ✓' : ''}</dd><dt>SL</dt><dd class="down">${num(s.stop_loss)}${s.sl_hit_at ? ' ✗' : ''}</dd></dl>`;
export const card = (s, base = '#/signal/') => html`<a class="card" href="${base}${s.id}"><span class="sym">${s.symbol}</span>${tags(s)}
  <div class="mute">${s.company} · ${s.code} · ${when(s.published_at)}</div>${levels(s)}
  ${s.realized_pct !== null ? html`<div>Realised: ${signed(s.realized_pct)}</div>` : ''}</a>`;
const eventList = (events, link) => events.length ? html`<div class="scroll"><table><tbody>${events.map(e => html`<tr><td class="mute">${when(e.created_at)}</td>
  ${link ? html`<td><a href="#/signal/${e.signal_id}">${e.symbol}</a>${e.is_demo ? ' (demo)' : ''}</td>` : ''}<td class="wrapcell ${tone(e.type)}">${e.message}</td></tr>`)}</tbody></table></div>` : html`<p class="mute">Nothing yet.</p>`;

export function membershipNotice(me) {
  if (me.role === 'admin') return '';
  if (me.suspended) return html`<p class="notice">Your account is suspended. Please contact us on WhatsApp.</p>`;
  if (!me.premium) return html`<p class="notice">${me.expires_on && me.expires_on < me.today ? 'Your membership expired on ' + date(me.expires_on) + '.' : 'You do not have an active membership yet.'}
    <a href="#/account">Submit your payment</a> or see <a href="#/subscribe">plans</a>.</p>`;
  const days = Math.round((new Date(me.expires_on) - new Date(me.today)) / 864e5);
  return html`<p class="notice">Premium active until <b>${date(me.expires_on)}</b>${days <= 7 ? ' — ' + (days ? days + ' days left. Renew soon.' : 'ends today.') : ''}</p>`;
}

export async function dashboard(el, me) {
  const [active, feed] = await Promise.all([rpc('member_signals', { p_scope: 'active', p_limit: 100 }), rpc('member_dashboard')]);
  const hits = feed.events.filter(e => /^TP|STOP/.test(e.type));
  put(el, html`<div class="wrap">${membershipNotice(me)}
    <h2>Active signals (${active.length})</h2>${active.length ? html`<div class="grid">${active.map(s => card(s))}</div>` : html`<p class="mute">No active calls right now.</p>`}
    ${feed.market_updates.length ? html`<h2>Market updates</h2>${feed.market_updates.map(u => html`<div class="notice"><b>${u.title}</b> <span class="mute">${when(u.created_at)}</span><div class="pre">${u.body}</div></div>`)}` : ''}
    <h2>Targets and stop-loss alerts</h2>${eventList(hits.slice(0, 8), true)}
    <h2>Recent updates</h2>${eventList(feed.events.slice(0, 12), true)}
    <p><a class="btn alt" href="#/history">Historical trading calls</a></p></div>`);
}

export async function history(el) {
  put(el, html`<div class="wrap"><h2>All trading calls</h2><form class="row" data-f><label>Search symbol or ID<input name="q"></label>
    <label>Show<select name="scope"><option value="all">All calls</option><option value="active">Active</option><option value="closed">Closed</option></select></label>
    <button class="btn sm">Search</button></form><div data-list></div></div>`);
  let rows = [], q = { scope: 'all', q: '' };
  async function load(more) {
    if (!more) rows = [];
    const next = await rpc('member_signals', { p_scope: q.scope, p_search: q.q, p_limit: 60, p_offset: rows.length });
    rows = rows.concat(next);
    put($('[data-list]', el), html`<div class="grid" style="margin-top:12px">${rows.map(s => card(s))}</div>${rows.length ? '' : html`<p class="mute">No calls found.</p>`}
      ${next.length === 60 ? html`<button class="btn alt" data-more>Show more</button>` : ''}`);
    $('[data-more]', el)?.addEventListener('click', () => load(true));
  }
  onSubmit($('[data-f]', el), async d => { q = d; await load(); });
  await load();
}

export function signalDetail(d) {
  const s = d.signal;
  return html`<h1><span class="sym" style="font-size:2rem">${s.symbol}</span></h1><p>${tags(s)}</p>
  <p>${s.company} · ${s.market} · ${s.timeframe}<br><span class="mute">${s.code} · published ${when(s.published_at)}</span></p>
  <div class="grid"><div class="card"><h3>Trading levels</h3><dl><dt>Entry price</dt><dd>${num(s.entry_price)}</dd></dl>${levels(s)}
    <dl><dt>Original stop-loss</dt><dd>${num(s.initial_stop_loss)}</dd><dt>Risk : reward (TP1 / TP2 / TP3)</dt><dd>1 : ${num(s.rr1)} / ${num(s.rr2)} / ${num(s.rr3)}</dd></dl></div>
  <div class="card"><h3>Position</h3><dl><dt>Actual entry</dt><dd>${num(s.executed_entry)}</dd><dt>Still held</dt><dd>${s.open_pct === null ? '—' : num(s.open_pct) + '%'}</dd>
    <dt>Realised</dt><dd>${signed(s.realized_pct)}</dd>${s.unrealized_pct !== null ? html`<dt>Unrealised</dt><dd>${signed(s.unrealized_pct)}</dd><dt>at price</dt><dd>${num(s.current_price)} (${date(s.current_price_at)})</dd>` : ''}
    ${s.outcome ? html`<dt>Result</dt><dd class="${tone(s.outcome === 'WIN' ? 'PROFIT' : s.outcome)}">${s.outcome}</dd>` : ''}</dl>
    <p class="mute">Plan: book ${num(s.alloc_tp1)}% at TP1, ${num(s.alloc_tp2)}% of the ${s.alloc_tp2_basis} position at TP2, rest at TP3. Stop-loss exits all that remains.</p></div></div>
  <h2>Technical analysis</h2><p class="pre">${s.analysis || '—'}</p><h2>Analyst comments</h2><p class="pre">${s.comments || '—'}</p>
  ${d.executions.length ? html`<h2>Bookings</h2><div class="scroll"><table><thead><tr><th>When</th><th>Type</th><th>Price</th><th>% of position</th><th></th></tr></thead><tbody>
    ${d.executions.map(x => html`<tr><td>${when(x.recorded_at)}</td><td>${label(x.reason)}</td><td>${num(x.price)}</td><td>${num(x.pct)}%</td><td class="mute">${x.voided_at ? 'Reversed: ' + x.void_reason : ''}</td></tr>`)}</tbody></table></div>` : ''}
  <h2>Full history</h2>${eventList([...d.events].reverse())}`;
}
export async function signal(el, me, id) {
  const d = await rpc('member_signal', { p_id: id });
  put(el, html`<div class="wrap"><p><a href="#/members">← Back</a></p>${d.signal ? signalDetail(d) : html`<p>Signal not found.</p>`}</div>`);
}

export async function notifications(el) {
  const list = await rpc('notifications_open');
  put(el, html`<div class="wrap"><h2>Notifications</h2>${list.length ? list.map(n => html`<div class="notice"><b>${n.unread ? '● ' : ''}${n.title}</b> <span class="mute">${when(n.created_at)}</span>
    <div>${n.body}</div>${n.signal_id ? html`<a href="#/signal/${n.signal_id}">Open signal</a>` : ''}</div>`) : html`<p class="mute">No notifications yet.</p>`}</div>`);
}
export async function reports(el) {
  put(el, html`<div class="wrap"><h2>Performance reports</h2><div data-perf></div></div>`);
  await performancePanel($('[data-perf]', el), { fn: 'member_performance', premium: true });
}

export async function account(el, me, reload) {
  const [h, info] = await Promise.all([rpc('my_history'), rpc('site_info')]);
  put(el, html`<div class="wrap"><h2>My account</h2>${membershipNotice(me)}<p>${me.full_name} · ${me.email} · ${me.phone}</p>
  ${me.role !== 'admin' && !me.suspended ? html`<h2>Submit a payment for verification</h2><div class="notice pre">${info.settings.payment_instructions}</div>
  <form class="narrow" data-pay><label>Plan<select name="plan">${info.plans.map(p => html`<option value="${p.code}">${p.name}${p.price === null ? '' : ' — Rs ' + num(p.price)}</option>`)}</select></label>
    <label>Amount paid (Rs)<input type="number" name="amount" min="0" step="any" required></label>
    <label>Method<select name="method"><option>Bank Transfer</option><option>JazzCash</option><option>Easypaisa</option><option>Other</option></select></label>
    <label>Transaction ID / reference<input name="ref" required maxlength="100"></label>
    <label>Date paid<input type="date" name="on" value="${todayPK()}" max="${todayPK()}" required></label><button class="btn">Submit payment</button>
    <span class="mute">Never send us your PIN, password or card number.</span></form>` : ''}
  <h2>Payments</h2><div class="scroll"><table><thead><tr><th>Paid on</th><th>Plan</th><th>Amount</th><th>Status</th><th>Note</th></tr></thead><tbody>${h.payments.map(p => html`<tr><td>${date(p.paid_on)}</td><td>${label(p.plan_code)}</td><td>Rs ${num(p.amount)}</td><td>${p.status}</td><td>${p.admin_note}</td></tr>`)}</tbody></table></div>
  <h2>Membership history</h2><div class="scroll"><table><thead><tr><th>From</th><th>Until</th><th>Status</th></tr></thead><tbody>${h.memberships.map(m => html`<tr><td>${date(m.starts_on)}</td><td>${date(m.ends_on)}</td><td>${m.revoked_at ? 'Cancelled' : m.ends_on < me.today ? 'Expired' : m.starts_on > me.today ? 'Upcoming' : 'Active'}</td></tr>`)}</tbody></table></div>
  <h2>Change password</h2><form class="narrow" data-pw><label>New password<input type="password" name="pw" minlength="10" required autocomplete="new-password"></label><button class="btn alt">Change password</button></form></div>`);
  onSubmit($('[data-pay]', el), async d => {
    await rpc('submit_payment', { p_plan: d.plan, p_amount: Number(d.amount), p_method: d.method, p_reference: d.ref, p_paid_on: d.on });
    toast('Payment submitted. We will verify it.'); await reload();
  });
  onSubmit($('[data-pw]', el), async (d, f) => { await changePassword(d.pw); f.reset(); toast('Password changed.'); });
}
