// Helpers. html`` escapes every inserted value, so text typed by anyone can never run as code.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : v === null || v === undefined || v === false ? '' : esc(v);
export const html = (s, ...v) => new Safe(s.reduce((out, str, i) => out + str + (i < v.length ? part(v[i]) : ''), ''));
export const $ = (q, el = document) => el.querySelector(q);
export const $$ = (q, el = document) => [...el.querySelectorAll(q)];
export const put = (el, content) => { el.innerHTML = part(content); };

export const num = v => v === null || v === undefined ? '—' : Number(v).toLocaleString('en-PK', { maximumFractionDigits: 2 });
export const pct = v => v === null || v === undefined ? '—' : (v > 0 ? '+' : '') + Number(v).toFixed(2) + '%';
export const signed = v => html`<span class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${pct(v)}</span>`;
export const date = v => v ? new Date(v.length === 10 ? v + 'T12:00:00+05:00' : v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' }) : '—';
export const when = v => v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi' }) + ' PKT' : '—';
export const label = s => String(s || '').replaceAll('_', ' ');
export const todayPK = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);

let timer;
export function toast(msg, isError) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (isError ? ' err' : '');
  clearTimeout(timer); timer = setTimeout(() => { t.className = ''; }, isError ? 7000 : 3500);
}
// Wire a form: disables the button while working (prevents double publishing) and shows errors.
export function onSubmit(form, fn) {
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.submitter || $('button', form); btn.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    try { await fn(data, form); } catch (err) { toast(err.message, true); }
    btn.disabled = false;
  });
}
export function onClick(el, fn) {
  el?.addEventListener('click', async () => {
    el.disabled = true;
    try { await fn(el); } catch (err) { toast(err.message, true); }
    el.disabled = false;
  });
}
export function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const csv = rows => {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  // Leading = + - @ is neutralised so spreadsheet programs do not treat text as a formula.
  const cell = v => { let s = v === null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replaceAll('"', '""') + '"'; };
  return [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
};
