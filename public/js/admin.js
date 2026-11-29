import { rpc } from './api.js';
import { html, put, $, $$, num, signed, date, when, label, onSubmit, onClick, toast, todayPK, download, csv } from './ui.js';
import { performancePanel } from './perf.js';
import { tags, signalDetail } from './member.js';
import { shareButtons, wireShare, link } from './pwa.js';

const stat = (v, n, href) => html`<a class="card stat" href="${href}"><b>${v}</b><span>${n}</span></a>`;
const input = (name, title, extra = {}) => html`<label>${title}<input name="${name}" type="${extra.type || 'text'}" value="${extra.value ?? ''}" ${extra.type === 'number' ? html`step="any" min="0" inputmode="decimal"` : ''} ${extra.required ? 'required' : ''}></label>`;
const price = (name, title, value, required = true) => input(name, title, { type: 'number', value, required });
const area = (name, title, value = '') => html`<label>${title}<textarea name="${name}">${value}</textarea></label>`;
const table = (heads, rows) => rows.length ? html`<div class="scroll"><table><thead><tr>${heads.map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>` : html`<p class="mute">Nothing to show.</p>`;

async function overview() {
  const o = await rpc('admin_overview');
  return [html`<h2>Overview</h2><p><a class="btn" href="#/admin/new">+ New trading signal</a></p><div class="stats">
    ${stat(o.open_signals, 'Open signals', '#/admin/signals')}${stat(o.pending_payments, 'Payments to verify', '#/admin/payments')}
    ${stat(o.active_members, 'Active members', '#/admin/members')}${stat(o.members, 'Registered accounts', '#/admin/members')}
    ${stat(o.expiring_7_days, 'Expiring within 7 days', '#/admin/members')}${stat('Rs ' + num(o.approved_this_month), 'Approved this month', '#/admin/payments')}</div>`];
}

function newSignal() {
  return [html`<h2>Create trading signal</h2><form data-f style="max-width:760px">
    <div class="row">${input('symbol', 'Stock symbol', { required: true })}${input('company', 'Company name', { required: true })}</div>
    <div class="row"><label>Direction<select name="direction"><option>BUY</option><option>SELL</option></select></label>
      <label>Timeframe<select name="timeframe"><option>Intraday</option><option selected>Swing (days to weeks)</option><option>Positional (weeks to months)</option><option>Long term</option></select></label>
      ${input('market', 'PSX market', { value: 'PSX Regular', required: true })}</div>
    <div class="row">${price('entry_price', 'Entry price')}${price('entry_min', 'Minimum entry', '', false)}${price('entry_max', 'Maximum entry', '', false)}${price('stop_loss', 'Stop-loss')}</div>
    <div class="row">${price('tp1', 'Target 1')}${price('tp2', 'Target 2')}${price('tp3', 'Target 3')}</div>
    <p class="mute" data-rr>Risk : reward appears here as you type.</p>
    ${area('analysis', 'Technical analysis')}${area('comments', 'Analyst comments / instructions')}
    <label class="check"><input type="checkbox" name="is_demo">This is a DEMO / practice signal (never counted in results)</label>
    <p class="mute">Check carefully. A published signal can be amended (the original stays on record) but never deleted.</p>
    <button class="btn">Publish signal</button></form>`, el => {
    const f = $('[data-f]', el);
    f.addEventListener('input', () => {
      const v = n => Number(f.elements[n].value), risk = Math.abs(v('entry_price') - v('stop_loss'));
      $('[data-rr]', el).textContent = v('entry_price') && v('stop_loss') && risk ? 'Risk : reward — ' + ['tp1', 'tp2', 'tp3'].map((n, i) => 'TP' + (i + 1) + ' 1:' + (v(n) ? (Math.abs(v(n) - v('entry_price')) / risk).toFixed(2) : '—')).join(', ') : 'Risk : reward appears here as you type.';
    });
    onSubmit(f, async d => {
      d.is_demo = !!d.is_demo;
      if (!confirm('Publish ' + d.direction + ' ' + d.symbol.toUpperCase() + (d.is_demo ? ' (DEMO)' : '') + ' to members now?')) return;
      const id = await rpc('admin_publish_signal', { p: d });
      toast('Signal published.'); location.hash = '#/admin/signal/' + id;
    });
  }];
}

let query = '';
async function signals(reload) {
  // Open calls are always listed; searching looks through every call on the server.
  const [open, latest] = await Promise.all([rpc('member_signals', { p_scope: 'active', p_search: query, p_limit: 200 }),
    rpc('member_signals', { p_scope: 'closed', p_search: query, p_limit: 100 })]);
  const rows = [...open, ...latest];
  return [html`<h2>Manage signals</h2><p><a class="btn" href="#/admin/new">+ New signal</a><button class="btn alt" data-csv>Download list (CSV)</button></p>
    <form class="row" data-find>${input('q', 'Find a symbol or signal ID', { value: query })}<button class="btn sm">Search</button></form>
    ${table(['Symbol', 'Published', 'Status', 'Realised', ''], rows.map(s => html`<tr><td><b>${s.symbol}</b><div class="mute">${s.code}</div></td><td>${when(s.published_at)}</td>
      <td>${tags(s)}</td><td>${signed(s.realized_pct)}</td><td><a class="btn sm" href="#/admin/signal/${s.id}">Manage</a></td></tr>`))}`, el => {
    onSubmit($('[data-find]', el), async d => { query = d.q.trim(); await reload(); });
    onClick($('[data-csv]', el), async () => {
      const all = [];
      for (let off = 0; ; off += 200) { const page = await rpc('member_signals', { p_scope: 'all', p_limit: 200, p_offset: off }); all.push(...page); if (page.length < 200) break; }
      download('nsa-signals-' + todayPK() + '.csv', csv(all), 'text/csv');
    });
  }];
}

// One signal: every action is a small form. Each sends one request to the database.
async function manage(id, reload) {
  const d = await rpc('member_signal', { p_id: id }), s = d.signal;
  if (!s) return [html`<p>Signal not found.</p>`];
  const open = !s.closed_at, entered = s.executed_entry !== null, left = Number(s.open_pct ?? 100);
  const suggest = n => n === 1 ? Math.min(Number(s.alloc_tp1), left) : n === 2 ? Math.min(left, s.alloc_tp2_basis === 'original' ? Number(s.alloc_tp2) : Math.round(left * s.alloc_tp2) / 100) : left;
  const next = !s.tp1_hit_at ? 1 : !s.tp2_hit_at ? 2 : !s.tp3_hit_at ? 3 : 0;
  const act = (action, title, body, button, openIt) => html`<details ${openIt ? 'open' : ''}><summary>${title}</summary><form data-act="${action}">${body}<button class="btn">${button}</button></form></details>`;
  const live = d.executions.filter(x => !x.voided_at);
  const fields = ['stop_loss', 'tp1', 'tp2', 'tp3', 'entry_price', 'entry_min', 'entry_max', ...(entered ? ['executed_entry'] : []), 'company', 'market', 'timeframe', 'analysis', 'comments'];
  return [html`<p><a href="#/admin/signals">← All signals</a></p>
    <h2>${s.symbol} ${tags(s)}</h2>
    <p class="mute">Tell your WhatsApp group. The message carries only the signal ID and a link; members must log in to see levels.</p>${shareButtons()}<p class="mute">${entered ? 'Entry ' + num(s.executed_entry) + ' · still held ' + num(left) + '%' : 'Entry not yet recorded'}</p>
    ${open && !entered ? act('entry', '1. Record actual entry (when the price was reached)', price('price', 'Actual entry price', s.entry_price), 'Record entry', true) : ''}
    ${open && entered && next ? act('target', 'Target achieved', html`<div class="row"><label>Which target<select name="level" data-level>${[1, 2, 3].filter(n => n >= next).map(n => html`<option value="${n}">TP${n} (${num(s['tp' + n])})</option>`)}</select></label>
      <label class="check"><input type="checkbox" name="book" checked data-book>I booked profit</label>${price('price', 'Actual selling / exit price', s['tp' + next], false)}${price('pct', '% of ORIGINAL position', suggest(next), false)}</div>
      <p class="mute">Untick "I booked profit" to mark the target without selling anything.</p>`, 'Save target', true) : ''}
    ${open && entered ? act('stop', 'Stop-loss hit', price('price', 'Actual exit price', s.stop_loss), 'Record stop-loss and close') : ''}
    ${open && entered ? act('exit', 'Book part or close the trade (manual)', html`<div class="row">${price('price', 'Exit price', '')}${price('pct', '% of original (blank = all remaining)', '', false)}</div>`, 'Record exit') : ''}
    ${open && entered ? act('price', 'Note current market price (for unrealised figures)', price('price', 'Current price', s.current_price ?? ''), 'Save price') : ''}
    ${act('note', 'Send an update to members', area('message', 'Message'), 'Send update')}
    ${open ? act('amend', 'Change stop-loss, targets or other details', html`<p class="mute">Change only what you need. The old value is kept on record.</p><div class="row">${fields.slice(0, -2).map(k => html`<label>${label(k)}<input name="${k}" value="${s[k]}" data-orig="${s[k]}"></label>`)}</div>
      ${['analysis', 'comments'].map(k => html`<label>${k}<textarea name="${k}">${s[k]}</textarea></label>`)}${input('reason', 'Reason for the change', { required: true })}`, 'Save amendment') : ''}
    ${open && !entered ? html`${act('cancel', 'Cancel this signal', input('reason', 'Reason', { required: true }), 'Cancel signal')}${act('expire', 'Mark expired (entry never reached)', input('reason', 'Reason', { required: true }), 'Mark expired')}` : ''}
    ${live.length ? act('void_execution', 'Correct a mistake: reverse a booking', html`<label>Booking<select name="execution_id">${live.map(x => html`<option value="${x.id}">${label(x.reason)}: ${num(x.pct)}% at ${num(x.price)}</option>`)}</select></label>${input('reason', 'Reason', { required: true })}`, 'Reverse booking') : ''}
    ${open && s.tp1_hit_at ? act('retract_target', 'Correct a mistake: remove a target mark', html`<label>Target<select name="level">${[1, 2, 3].filter(n => s['tp' + n + '_hit_at']).map(n => html`<option value="${n}">TP${n} and higher</option>`)}</select></label>${input('reason', 'Reason', { required: true })}`, 'Remove mark') : ''}
    <hr>${signalDetail(d)}`, el => {
    wireShare(el, () => ['NaukriSayAzadi ' + (s.is_demo ? 'DEMO ' : '') + 'signal update ' + s.code + '. Members, log in to view:', link('#/signal/' + s.id)]);
    const lv = $('[data-level]', el);
    lv?.addEventListener('change', () => { const f = lv.form, n = Number(lv.value); f.elements.price.value = s['tp' + n]; f.elements.pct.value = suggest(n); });
    $$('[data-act]', el).forEach(f => onSubmit(f, async data => {
      const action = f.dataset.act;
      let p = data;
      if (action === 'amend') {
        const changes = {};
        for (const [k, v] of Object.entries(data)) {
          if (k === 'reason') continue;
          const before = f.elements[k].dataset.orig ?? f.elements[k].defaultValue;
          if (v.replaceAll('\r\n', '\n') !== before.replaceAll('\r\n', '\n')) changes[k] = v;
        }
        p = { changes, reason: data.reason };
      }
      if (action === 'target') { if (!data.book) { delete p.price; delete p.pct; } else if (!p.price || !p.pct) throw new Error('Enter the price and percentage, or untick "I booked profit".'); }
      if (!confirm('Save this to the permanent record?')) return;
      await rpc('admin_signal_action', { p_id: id, p_action: action, p });
      toast('Saved.'); await reload();
    }));
  }];
}

function updates() {
  return [html`<h2>Publish market update</h2><form data-f class="narrow">${input('title', 'Title', { required: true })}${area('body', 'Message')}<button class="btn">Publish to members</button></form>
    <p class="mute">Members see it on their dashboard and in notifications. Nothing is sent by WhatsApp or email.</p>`, el => onSubmit($('[data-f]', el), async (d, f) => {
    await rpc('admin_publish_update', { p_title: d.title, p_body: d.body }); f.reset(); toast('Published.');
  })];
}

async function members() {
  const render = rows => table(['Member', 'WhatsApp', 'Access', 'Expires', ''], rows.map(m => html`<tr><td><b>${m.full_name || '(no name)'}</b><div class="mute">${m.email}</div></td><td>${m.phone}</td>
    <td>${m.role === 'admin' ? 'Administrator' : m.suspended ? html`<span class="down">Suspended</span>` : m.active ? html`<span class="up">Active</span>` : 'No access'}</td><td>${date(m.expires_on)}</td>
    <td><a class="btn sm" href="#/admin/member/${m.id}">Open</a></td></tr>`));
  return [html`<h2>Members</h2><p class="notice">To add a subscriber: ask them to open your website and press <b>Create account</b>. They then appear here; open them to record their payment.</p>
    <form class="row" data-f>${input('q', 'Search name, email or phone')}<button class="btn sm">Search</button></form><div data-list>${render(await rpc('admin_members'))}</div>`,
    el => onSubmit($('[data-f]', el), async d => put($('[data-list]', el), render(await rpc('admin_members', { p_search: d.q }))))];
}

async function member(id, reload) {
  const [h, info, all] = await Promise.all([rpc('admin_member_history', { p_user: id }), rpc('site_info'), rpc('admin_members', { p_search: id })]);
  const m = all.find(x => x.id === id);
  if (!m) return [html`<p>Member not found. Search from the Members page.</p>`];
  return [html`<p><a href="#/admin/members">← Members</a></p><h2>${m.full_name || m.email}</h2><p>${m.email} · ${m.phone} · expires ${date(m.expires_on)} ${m.suspended ? html`<b class="down">· SUSPENDED</b>` : ''}</p>
    <details open><summary>Record a payment and activate</summary><form data-pay><div class="row">
      <label>Plan<select name="plan">${info.plans.map(p => html`<option value="${p.code}">${p.name}</option>`)}</select></label>${price('amount', 'Amount (Rs)', '')}
      <label>Method<select name="method"><option>Bank Transfer</option><option>JazzCash</option><option>Easypaisa</option><option>Other</option></select></label>
      ${input('ref', 'Reference')}${input('on', 'Date paid', { type: 'date', value: todayPK(), required: true })}</div><button class="btn">Activate membership</button></form></details>
    <details><summary>Extend to a date without a payment</summary><form data-ext><div class="row">${input('until', 'Access until', { type: 'date', required: true })}${input('note', 'Reason', { required: true })}</div><button class="btn">Extend</button></form></details>
    ${m.role === 'member' ? html`<details><summary>Set a temporary password</summary><form data-pw>${input('pw', 'Temporary password (10+ characters)', { required: true })}<button class="btn">Set password</button></form></details>
    <p><button class="btn ${m.suspended ? '' : 'red'}" data-susp>${m.suspended ? 'Lift suspension' : 'Suspend member'}</button></p>` : ''}
    <h3>Membership history</h3>${table(['From', 'Until', 'Note', ''], h.memberships.map(x => html`<tr><td>${date(x.starts_on)}</td><td>${date(x.ends_on)}</td><td>${x.revoked_at ? 'Cancelled: ' + x.revoked_reason : x.note || label(x.plan_code)}</td>
      <td>${x.revoked_at ? '' : html`<button class="btn sm alt" data-rev="${x.id}">Cancel</button>`}</td></tr>`))}
    <h3>Payments</h3>${table(['Paid on', 'Amount', 'Method', 'Reference', 'Status'], h.payments.map(p => html`<tr><td>${date(p.paid_on)}</td><td>Rs ${num(p.amount)}</td><td>${p.method}</td><td>${p.reference}</td><td>${p.status}</td></tr>`))}`, el => {
    const done = async msg => { toast(msg); await reload(); };
    onSubmit($('[data-pay]', el), async d => { if (!confirm('Record payment and activate?')) return;
      await rpc('admin_record_payment', { p_user: id, p_plan: d.plan, p_amount: Number(d.amount), p_method: d.method, p_reference: d.ref, p_paid_on: d.on }); await done('Membership activated.'); });
    onSubmit($('[data-ext]', el), async d => { await rpc('admin_extend', { p_user: id, p_until: d.until, p_note: d.note }); await done('Extended.'); });
    onSubmit($('[data-pw]', el), async d => { await rpc('admin_reset_password', { p_user: id, p_password: d.pw }); await done('Password set. Send it privately and ask them to change it.'); });
    onClick($('[data-susp]', el), async () => { if (!confirm('Are you sure?')) return; await rpc('admin_set_suspended', { p_user: id, p_suspended: !m.suspended }); await done('Updated.'); });
    $$('[data-rev]', el).forEach(b => onClick(b, async () => { const why = prompt('Reason for cancelling this period?'); if (!why) return;
      await rpc('admin_revoke_membership', { p_id: Number(b.dataset.rev), p_reason: why }); await done('Cancelled.'); }));
  }];
}

async function payments(reload) {
  const rows = await rpc('admin_payments', { p_status: 'all' });
  const pending = rows.filter(p => p.status === 'pending');
  const row = (p, buttons) => html`<tr><td><a href="#/admin/member/${p.user_id}">${p.full_name || p.email}</a><div class="mute">${p.phone}</div></td><td>${date(p.paid_on)}</td><td>${label(p.plan_code)}</td><td>Rs ${num(p.amount)}</td>
    <td>${p.method}<div class="mute">${p.reference}</div>${p.duplicate_reference ? html`<b class="down">Reference used before!</b>` : ''}</td>
    <td>${buttons ? html`<button class="btn sm" data-ok="${p.id}">Approve</button><button class="btn sm red" data-no="${p.id}">Reject</button>` : p.status}</td></tr>`;
  const heads = ['Member', 'Paid on', 'Plan', 'Amount', 'Method / reference', 'Action'];
  return [html`<h2>Verify payments (${pending.length})</h2><p class="notice">Before approving, confirm the money actually arrived in your bank / JazzCash / Easypaisa account. A screenshot is not proof.</p>
    ${table(heads, pending.map(p => row(p, true)))}<h2>Payment records</h2>${table(heads, rows.filter(p => p.status !== 'pending').map(p => row(p, false)))}`, el => {
    const decide = async (id, ok) => {
      let note = '';
      if (ok) { if (!confirm('Money received? Approve and activate?')) return; }
      else { note = prompt('Reason (the member will see this):'); if (note === null) return; }
      await rpc('admin_decide_payment', { p_id: Number(id), p_approve: ok, p_note: note }); toast(ok ? 'Approved.' : 'Rejected.'); await reload();
    };
    $$('[data-ok]', el).forEach(b => onClick(b, () => decide(b.dataset.ok, true)));
    $$('[data-no]', el).forEach(b => onClick(b, () => decide(b.dataset.no, false)));
  }];
}

function perf() {
  return [html`<h2>Trading performance</h2><div data-perf></div>`, el => performancePanel($('[data-perf]', el), { fn: 'member_performance', premium: true })];
}

async function settings(page, reload) {
  const [s, info] = await Promise.all([rpc('admin_settings'), rpc('site_info')]);
  const check = (k, t) => html`<label class="check"><input type="checkbox" name="${k}" ${s[k] ? 'checked' : ''}>${t}</label>`;
  const forms = {
    public: html`<h2>Public dashboard settings</h2><form data-f data-bools="show_public_history,show_public_averages">
      ${check('show_public_history', 'Show the list of finished calls to the public')}${check('show_public_averages', 'Show average gain / loss and risk figures to the public')}
      ${area('about', 'About the analyst', s.about)}${area('disclaimer', 'Disclaimer', s.disclaimer)}${area('regulatory_note', 'Regulatory / licence statement (only what is true)', s.regulatory_note)}<button class="btn">Save</button></form>
      <p class="mute">The figures themselves cannot be edited; they are always calculated from your signal records.</p>`,
    app: html`<h2>Application settings</h2><form data-f><h3>Plan prices (Rs)</h3><div class="row">${info.plans.map(p => price('price_' + p.code, p.name, p.price ?? '', false))}</div>
      ${area('payment_instructions', 'Payment instructions (account title, numbers)', s.payment_instructions)}
      <h3>Profit booking plan for NEW signals</h3><div class="row">${price('alloc_tp1', '% booked at TP1', s.alloc_tp1)}${price('alloc_tp2', '% booked at TP2', s.alloc_tp2)}
      <label>TP2 percentage is of the<select name="alloc_tp2_basis"><option value="original" ${s.alloc_tp2_basis === 'original' ? 'selected' : ''}>original position</option><option value="remaining" ${s.alloc_tp2_basis === 'remaining' ? 'selected' : ''}>remaining position</option></select></label></div>
      <p class="mute">TP3 and stop-loss always exit whatever remains. Signals already published keep their own plan.</p><button class="btn">Save</button></form>
      <h2>Backup</h2><p>Download a copy of all records. Do this every week and keep it private: it contains member details.</p><button class="btn alt" data-backup>Download backup</button>`
  };
  return [forms[page], el => {
    const f = $('[data-f]', el);
    onSubmit(f, async d => {
      const data = {}, prices = {};
      for (const [k, v] of Object.entries(d)) {
        if (k.startsWith('price_')) prices[k.slice(6)] = v; else data[k] = k === 'alloc_tp1' || k === 'alloc_tp2' ? Number(v) : v;
      }
      (f.dataset.bools || '').split(',').filter(Boolean).forEach(k => { data[k] = !!d[k]; });
      await rpc('admin_save_settings', { p_data: data, p_prices: page === 'app' ? prices : null }); toast('Saved.'); await reload();
    });
    onClick($('[data-backup]', el), async () => download('nsa-backup-' + todayPK() + '.json', JSON.stringify(await rpc('admin_export'), null, 1), 'application/json'));
  }];
}

async function audit() {
  const rows = await rpc('admin_audit', { p_limit: 300 });
  return [html`<h2>Audit history (latest 300)</h2>${table(['When', 'Who', 'Action', 'Item', 'Details'], rows.map(a => html`<tr><td>${when(a.created_at)}</td><td>${a.actor}</td><td>${label(a.action)}</td><td>${a.target}</td>
    <td class="wrapcell mute">${a.details ? JSON.stringify(a.details).slice(0, 300) : ''}</td></tr>`))}`];
}

export const ADMIN_NAV = [['', 'Overview'], ['new', 'New signal'], ['signals', 'Signals'], ['updates', 'Market updates'], ['members', 'Members'], ['payments', 'Payments'],
  ['performance', 'Performance'], ['public', 'Public page'], ['audit', 'Audit'], ['settings', 'Settings']];

export async function admin(el, page, id, reload) {
  const pages = {
    '': overview, new: newSignal, signals: () => signals(reload), signal: () => manage(id, reload), updates, members, member: () => member(id, reload),
    payments: () => payments(reload), performance: perf, public: () => settings('public', reload), audit, settings: () => settings('app', reload)
  };
  const [content, wire] = await (pages[page] || overview)();
  put(el, html`<div class="wrap">${content}</div>`);
  await wire?.(el);
}
