// Small Supabase client: login + calls to the database functions. Access rules live in the database.
const cfg = window.NSA_CONFIG || {};
export const configured = !!cfg.SUPABASE_URL && !cfg.SUPABASE_URL.startsWith('PASTE') && !cfg.SUPABASE_KEY.startsWith('PASTE');
const KEY = 'nsa.session';
// "Keep me signed in" uses localStorage; otherwise the session ends when the browser or app is closed.
// Only login tokens are stored, never the password.
let session = null, remember = true;
function read() {
  try {
    const kept = localStorage.getItem(KEY), temp = sessionStorage.getItem(KEY);
    if (kept || temp) remember = !!kept;
    return JSON.parse(temp || kept);
  } catch { return session; }
}
session = read();
function save(s) {
  session = s;
  try {
    localStorage.removeItem(KEY); sessionStorage.removeItem(KEY);
    if (s) (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(s));
  } catch {}
}
export const loggedIn = () => !!session;

async function http(path, body, { method = 'POST', token } = {}) {
  const headers = { apikey: cfg.SUPABASE_KEY, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  let res;
  try { res = await fetch(cfg.SUPABASE_URL.replace(/\/$/, '') + path, { method, headers, body: body && JSON.stringify(body) }); }
  catch { throw new Error('Cannot reach the server. Check your internet connection.'); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) {
    const e = new Error(data?.msg || data?.message || data?.error_description || 'Request failed (' + res.status + ')');
    e.status = res.status; throw e;
  }
  return data;
}
const keep = d => save({ access: d.access_token, refresh: d.refresh_token, until: Date.now() + (d.expires_in - 60) * 1000 });

let refreshing = null;
async function token() {
  if (!session) return null;
  if (Date.now() < session.until) return session.access;
  session = read(); // another open window may already have renewed it
  if (!session) return null;
  if (Date.now() < session.until) return session.access;
  // Sign out only when the server says the login is no longer valid, not for busy or network errors.
  refreshing ||= http('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh })
    .then(keep, e => { if ([400, 401, 403].includes(e.status)) save(null); else throw e; })
    .finally(() => { refreshing = null; });
  await refreshing;
  return session?.access || null;
}
export const rpc = async (name, args = {}) => http('/rest/v1/rpc/' + name, args, { token: await token() });
export async function signIn(email, password, stay = true) { remember = stay; keep(await http('/auth/v1/token?grant_type=password', { email, password })); }
export async function signUp(email, password, full_name, phone) {
  const d = await http('/auth/v1/signup', { email, password, data: { full_name, phone } });
  if (d?.access_token) { remember = true; keep(d); return true; }
  return false; // email confirmation is switched on in Supabase
}
export async function signOut() {
  try { await http('/auth/v1/logout', null, { token: await token() }); } catch {}
  save(null);
}
export const changePassword = async password => http('/auth/v1/user', { password }, { method: 'PUT', token: await token() });
