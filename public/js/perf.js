// Performance display, shared by the public page, members and admin so figures can never differ.
import { rpc } from './api.js';
import { html, put, $, $$, num, pct, signed, date, label, todayPK, toast } from './ui.js';

const iso = d => d.toISOString().slice(0, 10);
export function range(preset) {
  const t = new Date(todayPK() + 'T00:00:00Z'), y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate();
  const day = (yy, mm, dd) => iso(new Date(Date.UTC(yy, mm, dd)));
  // Month arithmetic that does not spill over (31 May minus 3 months = 28/29 Feb).
  const back = n => day(y, m - n, Math.min(d, new Date(Date.UTC(y, m - n + 1, 0)).getUTCDate()) + 1);
  return {
    today: [iso(t), iso(t)], week: [day(y, m, d - (t.getUTCDay() + 6) % 7), iso(t)], month: [day(y, m, 1), iso(t)],
    prev: [day(y, m - 1, 1), day(y, m, 0)], m3: [back(3), iso(t)], m6: [back(6), iso(t)], ytd: [day(y, 0, 1), iso(t)], all: [null, null]
  }[preset];
}
const stat = (value, name, cls = '') => html`<div class="stat"><b class="${cls}">${value}</b><span>${name}</span></div>`;
const share = (n, of) => of ? ' (' + Math.round(100 * n / of) + '%)' : '';

function view(data, premium) {
  const t = data.totals, max = Math.max(1, ...data.periods.flatMap(p => [p.wins, p.losses]));
  const op = data.open_positions;
  return html`
  <div class="stats">
    ${stat(t.total, 'Published signals')}${stat(t.active, 'Currently active')}${stat(t.closed, 'Closed trades')}
    ${stat(t.wins, 'Closed profitable calls', 'up')}${stat(t.losses, 'Closed losing calls', 'down')}${stat(t.breakeven, 'Breakeven')}
    ${stat(t.win_rate === null ? '—' : t.win_rate + '%', 'Win rate (closed trades)')}${stat(t.cancelled + ' / ' + t.expired, 'Cancelled / expired')}${stat(t.corrected, 'Results reopened for correction')}
  </div>
  <h3>Targets reached</h3>
  <div class="stats">
    ${stat(t.tp1, 'TP1 achieved' + share(t.tp1, t.entered))}${stat(t.tp2, 'TP2 achieved' + share(t.tp2, t.entered))}
    ${stat(t.tp3, 'TP3 achieved' + share(t.tp3, t.entered))}${stat(t.sl, 'Stop-loss hit' + share(t.sl, t.entered))}
  </div>
  ${'avg_gain' in t ? html`<h3>Realised results per closed call</h3><div class="stats">
    ${stat(pct(t.avg_gain), 'Average gain (winners)', 'up')}${stat(pct(t.avg_loss), 'Average loss (losers)', 'down')}
    ${stat(pct(t.avg_return), 'Average of all closed')}${stat(t.avg_planned_rr === null ? '—' : '1 : ' + num(t.avg_planned_rr), 'Average planned risk:reward to TP3')}
    ${stat(t.avg_r_multiple === null ? '—' : num(t.avg_r_multiple) + ' R', 'Average achieved, in units of risk')}</div>` : ''}
  ${premium && op ? html`<h3>Open positions (unrealised)</h3><div class="stats">${stat(op.count, 'Open positions')}
    ${stat(pct(op.avg_unrealized), 'Average unrealised, ' + op.priced + ' priced')}</div>
    <p class="mute">Uses prices the analyst last typed in, not a live market feed.</p>` : ''}
  <h3>By period</h3>
  ${data.periods.length ? html`
  <div class="chart" role="img" aria-label="Winning and losing closed calls per period">${data.periods.map(p => html`
    <div class="col" title="${p.period}: ${p.wins} wins, ${p.losses} losses"><div class="pair">
      <i style="height:${Math.round(110 * p.wins / max)}px"></i><i class="l" style="height:${Math.round(110 * p.losses / max)}px"></i></div>${p.period}</div>`)}</div>
  <p class="mute">Green: profitable calls. Red: losing calls. Grouped by the date each call was published.</p>
  <div class="scroll"><table><thead><tr><th>Period</th><th>Signals</th><th>Active</th><th>TP1</th><th>TP2</th><th>TP3</th><th>SL</th><th>Wins</th><th>Losses</th><th>B/E</th><th>Win rate</th>${'avg_gain' in t ? html`<th>Avg result</th>` : ''}</tr></thead>
  <tbody>${[...data.periods].reverse().map(p => html`<tr><td>${p.period}</td><td>${p.total}</td><td>${p.active}</td><td>${p.tp1}</td><td>${p.tp2}</td><td>${p.tp3}</td><td>${p.sl}</td>
    <td>${p.wins}</td><td>${p.losses}</td><td>${p.breakeven}</td><td>${p.win_rate === null ? '—' : p.win_rate + '%'}</td>${'avg_gain' in t ? html`<td>${signed(p.avg_return)}</td>` : ''}</tr>`)}</tbody></table></div>`
  : html`<p class="notice">No published signals in this date range yet.</p>`}
  <p class="mute">One signal counts as one call. TP percentages are out of ${t.entered} calls whose entry was executed. Active calls are neither wins nor losses.
  A win or loss is decided by the realised result of the whole position. Figures exclude brokerage, taxes and slippage. Past results do not guarantee future returns.</p>`;
}

export function performancePanel(el, { fn = 'public_performance', premium = false, history = false, preset } = {}) {
  put(el, html`<form class="row" data-f>
    <label>Period<select name="preset">${Object.entries({ all: 'All time', today: 'Today', week: 'This week', month: 'This month', prev: 'Previous month', m3: 'Last 3 months', m6: 'Last 6 months', ytd: 'Year to date', custom: 'Custom range' }).map(([v, n]) => html`<option value="${v}">${n}</option>`)}</select></label>
    <label>Group by<select name="group"><option value="month">Month</option><option value="quarter">Quarter</option><option value="half">Half-year</option><option value="year">Year</option></select></label>
    <label data-c hidden>From<input type="date" name="from"></label><label data-c hidden>To<input type="date" name="to"></label>
  </form><div data-out></div>${history ? html`<h2>Finished calls</h2><div data-hist></div>` : ''}`);
  const form = $('[data-f]', el);
  if (['today', 'week', 'month', 'prev', 'm3', 'm6', 'ytd'].includes(preset)) form.elements.preset.value = preset;
  let seq = 0, offset = 0, rows = [];
  async function hist(from, to, more, mine) {
    if (!more) { offset = 0; rows = []; }
    const next = await rpc('public_history', { p_from: from, p_to: to, p_limit: 50, p_offset: offset });
    if (mine !== seq) return;
    rows = rows.concat(next); offset += next.length;
    const box = $('[data-hist]', el);
    put(box, rows.length ? html`<div class="scroll"><table><thead><tr><th>Stock</th><th>Signal date</th><th>Direction</th><th>Result</th></tr></thead><tbody>
      ${rows.map(r => html`<tr><td>${r.symbol}</td><td>${date(r.signal_date)}</td><td>${r.direction}</td>
      <td class="${r.result === 'WIN' ? 'up' : r.result === 'LOSS' ? 'down' : ''}">${label(r.result)}${r.amended ? ' *' : ''}</td></tr>`)}</tbody></table></div>
      <p class="mute">* the record was corrected after publication; the original is preserved.</p>
      ${next.length === 50 ? html`<button class="btn alt sm" data-more>Show more</button>` : ''}` : html`<p class="notice">No finished calls to show for this range.</p>`);
    $('[data-more]', box)?.addEventListener('click', () => hist(from, to, true, mine));
  }
  async function load() {
    const f = Object.fromEntries(new FormData(form)), custom = f.preset === 'custom';
    $$('[data-c]', el).forEach(x => { x.hidden = !custom; });
    const [from, to] = custom ? [f.from || null, f.to || null] : range(f.preset);
    const mine = ++seq;
    try {
      const data = await rpc(fn, { p_from: from, p_to: to, p_group: f.group });
      if (mine !== seq) return;
      put($('[data-out]', el), view(data, premium));
      if (history) await hist(from, to, false, mine);
    } catch (e) { toast(e.message, true); }
  }
  form.addEventListener('change', load);
  form.addEventListener('submit', e => e.preventDefault());
  return load();
}
