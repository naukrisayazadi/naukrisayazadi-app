-- NaukriSayAzadi database. Paste this whole file into Supabase > SQL Editor and press Run (once).
begin;
create schema if not exists private;
create extension if not exists pgcrypto with schema extensions;

-- ===================== TABLES =====================
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null, full_name text not null default '', phone text not null default '',
  role text not null default 'member' check (role in ('admin','member')),
  suspended boolean not null default false,
  notifications_read_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table public.plans (
  code text primary key, name text not null, months int not null check (months > 0),
  price numeric check (price >= 0), sort int not null
);
insert into public.plans values ('monthly','Monthly',1,null,1),('quarterly','Quarterly',3,null,2),
  ('half_yearly','Half-Yearly',6,null,3),('annual','Annual',12,null,4);

create table public.payments (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id),
  plan_code text not null references public.plans(code),
  amount numeric not null check (amount >= 0),
  method text not null check (method in ('Bank Transfer','JazzCash','Easypaisa','Other')),
  reference text not null default '', paid_on date not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text not null default '',
  decided_by uuid, decided_at timestamptz, created_at timestamptz not null default now()
);
create table public.memberships (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id),
  starts_on date not null, ends_on date not null check (ends_on >= starts_on),
  plan_code text references public.plans(code),
  payment_id bigint unique references public.payments(id),
  note text not null default '', revoked_at timestamptz, revoked_reason text,
  created_by uuid, created_at timestamptz not null default now()
);
create index on public.memberships (user_id, ends_on);

create sequence public.signal_code_seq;
create table public.signals (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default 'NSA-' || lpad(nextval('public.signal_code_seq')::text, 5, '0'),
  symbol text not null, company text not null, market text not null default 'PSX Regular',
  direction text not null check (direction in ('BUY','SELL')),
  timeframe text not null,
  entry_price numeric not null check (entry_price > 0),
  entry_min numeric not null check (entry_min > 0),
  entry_max numeric not null check (entry_max > 0),
  stop_loss numeric not null check (stop_loss > 0),
  initial_stop_loss numeric not null,
  tp1 numeric not null check (tp1 > 0), tp2 numeric not null check (tp2 > 0), tp3 numeric not null check (tp3 > 0),
  analysis text not null default '', comments text not null default '',
  alloc_tp1 numeric not null, alloc_tp2 numeric not null,
  alloc_tp2_basis text not null check (alloc_tp2_basis in ('original','remaining')),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','TP1_HIT','TP2_HIT','TP3_HIT',
    'STOP_LOSS_HIT','CLOSED_PROFIT','CLOSED_LOSS','BREAKEVEN','CANCELLED','EXPIRED')),
  executed_entry numeric check (executed_entry > 0), entry_recorded_at timestamptz,
  tp1_hit_at timestamptz, tp2_hit_at timestamptz, tp3_hit_at timestamptz, sl_hit_at timestamptz,
  current_price numeric, current_price_at timestamptz,
  closed_at timestamptz, amended boolean not null default false,
  reopened_at timestamptz,  -- set if a finished call was ever reopened by a correction; never cleared
  is_demo boolean not null default false,
  published_at timestamptz not null default now(), created_by uuid
);
create index on public.signals (published_at desc);
create index on public.signals (closed_at);

create table public.executions (
  id bigint generated always as identity primary key,
  signal_id uuid not null references public.signals(id),
  reason text not null check (reason in ('TP1','TP2','TP3','STOP_LOSS','MANUAL')),
  price numeric not null check (price > 0),
  pct numeric not null check (pct > 0 and pct <= 100),  -- percent of the ORIGINAL position
  recorded_at timestamptz not null default now(), recorded_by uuid,
  voided_at timestamptz, void_reason text
);
create index on public.executions (signal_id);

create table public.signal_events (
  id bigint generated always as identity primary key,
  signal_id uuid not null references public.signals(id),
  type text not null, message text not null,
  old_values jsonb, new_values jsonb,
  created_at timestamptz not null default now(), created_by uuid
);
create index on public.signal_events (signal_id, id);

create table public.market_updates (
  id bigint generated always as identity primary key,
  title text not null, body text not null, created_at timestamptz not null default now()
);
-- One row per announcement (not per member), so it stays small with thousands of members.
create table public.notifications (
  id bigint generated always as identity primary key,
  type text not null, title text not null, body text not null default '',
  signal_id uuid references public.signals(id), created_at timestamptz not null default now()
);
create index on public.notifications (created_at desc);
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor uuid, action text not null, target text, details jsonb,
  created_at timestamptz not null default now()
);
create table public.settings (id int primary key default 1 check (id = 1), data jsonb not null);
insert into public.settings values (1, jsonb_build_object(
  'about', 'Tell visitors about the analyst here (Admin > Settings).',
  'payment_instructions', 'Contact us on WhatsApp 0331 702 8454 for payment details.',
  'disclaimer', 'NaukriSayAzadi provides market opinions for information and education only. Nothing here is a guarantee of profit. Investing in securities carries risk, including loss of capital. Past performance does not guarantee future results. Results shown are before brokerage, taxes and slippage and may differ from what any individual achieved. Make your own decisions and consult a licensed professional.',
  'regulatory_note', '',
  'alloc_tp1', 20, 'alloc_tp2', 50, 'alloc_tp2_basis', 'original',
  'show_public_history', true, 'show_public_averages', true
));

-- History can never be edited or deleted, even by mistake.
create function private.append_only() returns trigger language plpgsql as
$$ begin raise exception 'Historical records cannot be changed or deleted'; end $$;
create trigger t_events before update or delete on public.signal_events for each row execute function private.append_only();
create trigger t_audit before update or delete on public.audit_log for each row execute function private.append_only();
create trigger t_sig before delete on public.signals for each row execute function private.append_only();
create trigger t_exec before delete on public.executions for each row execute function private.append_only();

create function private.new_user() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles(id, email, full_name, phone) values (new.id, new.email,
    left(coalesce(new.raw_user_meta_data->>'full_name',''),100),
    left(coalesce(new.raw_user_meta_data->>'phone',''),30));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.new_user();

-- ===================== HELPERS (not callable from the website) =====================
create function private.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Karachi')::date $$;
create function private.is_admin() returns boolean language sql stable security definer set search_path = public, pg_temp as
$$ select exists(select 1 from profiles where id = auth.uid() and role = 'admin' and not suspended) $$;
create function private.is_premium() returns boolean language sql stable security definer set search_path = public, private, pg_temp as
$$ select private.is_admin() or exists(
     select 1 from profiles p join memberships m on m.user_id = p.id
     where p.id = auth.uid() and not p.suspended and m.revoked_at is null
       and private.today() between m.starts_on and m.ends_on) $$;
create function private.need_login() returns void language plpgsql as
$$ begin if auth.uid() is null then raise exception 'Please log in'; end if; end $$;
create function private.need_premium() returns void language plpgsql security definer set search_path = public, private, pg_temp as
$$ begin if not private.is_premium() then raise exception 'An active premium membership is required' using errcode = '42501'; end if; end $$;
create function private.need_admin() returns void language plpgsql security definer set search_path = public, private, pg_temp as
$$ begin if not private.is_admin() then raise exception 'Administrator access only' using errcode = '42501'; end if; end $$;
create function private.audit(p_action text, p_target text, p_details jsonb default null) returns void
language sql security definer set search_path = public, pg_temp as
$$ insert into audit_log(actor, action, target, details) values (auth.uid(), p_action, p_target, p_details) $$;

-- One row per signal with its calculated results. Public and member figures both come from here.
create view private.results as
select s.*,
  coalesce(x.sold, 0) as sold_pct,
  case when s.executed_entry is null then null else 100 - coalesce(x.sold,0) end as open_pct,
  round(x.pnl, 4) as realized_pct,   -- % on the original position
  case when s.closed_at is not null and s.executed_entry is not null then
    case when round(coalesce(x.pnl,0),2) > 0 then 'WIN' when round(coalesce(x.pnl,0),2) < 0 then 'LOSS' else 'BREAKEVEN' end
  end as outcome,
  case when s.closed_at is null and s.executed_entry is not null and s.current_price is not null then
    round((100 - coalesce(x.sold,0))/100 * (s.current_price - s.executed_entry)/s.executed_entry*100
      * case s.direction when 'BUY' then 1 else -1 end, 4) end as unrealized_pct,
  round(abs(s.tp1 - s.entry_price)/nullif(abs(s.entry_price - s.initial_stop_loss),0), 2) as rr1,
  round(abs(s.tp2 - s.entry_price)/nullif(abs(s.entry_price - s.initial_stop_loss),0), 2) as rr2,
  round(abs(s.tp3 - s.entry_price)/nullif(abs(s.entry_price - s.initial_stop_loss),0), 2) as rr3,
  (s.published_at at time zone 'Asia/Karachi')::date as pub_date
from public.signals s
left join lateral (
  select sum(e.pct) as sold,
    sum(e.pct/100 * (e.price - s.executed_entry)/s.executed_entry*100 * case s.direction when 'BUY' then 1 else -1 end) as pnl
  from public.executions e where e.signal_id = s.id and e.voided_at is null
) x on true;

create function private.stats(p_from date, p_to date, p_group text) returns jsonb
language sql stable security definer set search_path = public, private, pg_temp as $$
  with r as (
    select *, case p_group
        when 'quarter' then to_char(pub_date,'YYYY "Q"Q')
        when 'half' then to_char(pub_date,'YYYY') || ' H' || case when extract(month from pub_date) <= 6 then 1 else 2 end
        when 'year' then to_char(pub_date,'YYYY')
        else to_char(pub_date,'YYYY-MM') end as period
    from private.results
    where not is_demo and (p_from is null or pub_date >= p_from) and (p_to is null or pub_date <= p_to)
  ), agg as (
    select period, grouping(period) as is_total,
      count(*) as total,
      count(*) filter (where closed_at is null) as active,
      count(*) filter (where status = 'CANCELLED') as cancelled,
      count(*) filter (where status = 'EXPIRED') as expired,
      count(*) filter (where executed_entry is not null) as entered,
      count(tp1_hit_at) as tp1, count(tp2_hit_at) as tp2, count(tp3_hit_at) as tp3, count(sl_hit_at) as sl,
      count(*) filter (where outcome is not null) as closed,
      count(*) filter (where outcome = 'WIN') as wins,
      count(*) filter (where outcome = 'LOSS') as losses,
      count(*) filter (where outcome = 'BREAKEVEN') as breakeven,
      round(100.0 * count(*) filter (where outcome = 'WIN') / nullif(count(*) filter (where outcome is not null),0), 1) as win_rate,
      round(avg(realized_pct) filter (where outcome = 'WIN'), 2) as avg_gain,
      round(avg(realized_pct) filter (where outcome = 'LOSS'), 2) as avg_loss,
      round(avg(coalesce(realized_pct,0)) filter (where outcome is not null), 2) as avg_return,
      round(avg(rr3) filter (where outcome is not null), 2) as avg_planned_rr,
      count(reopened_at) as corrected,
      round(avg(coalesce(realized_pct,0) / nullif(abs(executed_entry - initial_stop_loss)/executed_entry*100, 0))
        filter (where outcome is not null), 2) as avg_r_multiple
    from r group by grouping sets ((period), ())
  )
  select jsonb_build_object(
    'totals', (select to_jsonb(a) - 'period' - 'is_total' from agg a where is_total = 1),
    'periods', coalesce((select jsonb_agg(to_jsonb(a) - 'is_total' order by period) from agg a where is_total = 0), '[]'::jsonb))
$$;

-- ===================== PUBLIC (anyone) =====================
create function public.site_info() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'settings', (select data - 'alloc_tp1' - 'alloc_tp2' - 'alloc_tp2_basis' from settings),
    'plans', (select jsonb_agg(to_jsonb(p) order by sort) from plans p))
$$;
create function public.public_performance(p_from date default null, p_to date default null, p_group text default 'month')
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
declare j jsonb := private.stats(p_from, p_to, p_group);
begin
  if not coalesce((select (data->>'show_public_averages')::boolean from settings), true) then
    j := jsonb_set(j, '{totals}', (j->'totals') - 'avg_gain' - 'avg_loss' - 'avg_return' - 'avg_planned_rr' - 'avg_r_multiple');
    j := jsonb_set(j, '{periods}', coalesce((select jsonb_agg(e - 'avg_gain' - 'avg_loss' - 'avg_return' - 'avg_planned_rr' - 'avg_r_multiple')
      from jsonb_array_elements(j->'periods') e), '[]'::jsonb));
  end if;
  return j;
end $$;
-- Finished calls only, and only four facts. Open calls are never listed.
create function public.public_history(p_from date default null, p_to date default null, p_limit int default 50, p_offset int default 0)
returns jsonb language sql stable security definer set search_path = public, private, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
    select symbol, pub_date as signal_date, direction,
      case when closed_at is null then 'UNDER_CORRECTION' else coalesce(outcome, status) end as result,
      amended or reopened_at is not null as amended
    from private.results
    where (closed_at is not null or reopened_at is not null) and not is_demo
      and coalesce((select (data->>'show_public_history')::boolean from settings), true)
      and (p_from is null or pub_date >= p_from) and (p_to is null or pub_date <= p_to)
    order by published_at desc
    limit least(greatest(p_limit,1),100) offset greatest(p_offset,0)) t
$$;

-- ===================== LOGGED-IN USERS =====================
create function public.me() returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
declare p profiles;
begin
  perform private.need_login();
  select * into p from profiles where id = auth.uid();
  return jsonb_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name, 'phone', p.phone,
    'role', p.role, 'suspended', p.suspended, 'premium', private.is_premium(), 'today', private.today(),
    'expires_on', (select max(ends_on) from memberships where user_id = p.id and revoked_at is null),
    'unread', case when private.is_premium() then
       (select count(*) from notifications where created_at > p.notifications_read_at) else 0 end);
end $$;
create function public.submit_payment(p_plan text, p_amount numeric, p_method text, p_reference text, p_paid_on date)
returns void language plpgsql security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_login();
  if (select suspended from profiles where id = auth.uid()) then raise exception 'This account is suspended'; end if;
  if (select count(*) from payments where user_id = auth.uid() and status = 'pending') >= 3 then
    raise exception 'You already have payments waiting for approval'; end if;
  if p_paid_on > private.today() then raise exception 'Payment date cannot be in the future'; end if;
  if length(trim(coalesce(p_reference,''))) < 3 then raise exception 'Enter the transaction reference'; end if;
  insert into payments(user_id, plan_code, amount, method, reference, paid_on)
  values (auth.uid(), p_plan, p_amount, p_method, left(trim(p_reference),100), p_paid_on);
end $$;
create function public.my_history() returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_login();
  return jsonb_build_object(
    'payments', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' - 'decided_by' order by x.id desc) from payments x where user_id = auth.uid()), '[]'::jsonb),
    'memberships', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' - 'created_by' - 'note' order by x.id desc) from memberships x where user_id = auth.uid()), '[]'::jsonb));
end $$;

-- ===================== PREMIUM MEMBERS =====================
create function public.member_signals(p_scope text default 'all', p_search text default '', p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_premium();
  return coalesce((select jsonb_agg(to_jsonb(t) - 'created_by' order by t.published_at desc) from (
    select * from private.results
    where (p_scope = 'all' or (p_scope = 'active' and closed_at is null) or (p_scope = 'closed' and closed_at is not null))
      and (coalesce(p_search,'') = '' or symbol ilike '%' || p_search || '%' or code ilike '%' || p_search || '%')
    order by published_at desc limit least(greatest(p_limit,1),200) offset greatest(p_offset,0)) t), '[]'::jsonb);
end $$;
create function public.member_signal(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_premium();
  return jsonb_build_object(
    'signal', (select to_jsonb(r) - 'created_by' from private.results r where id = p_id),
    'events', coalesce((select jsonb_agg(to_jsonb(e) - 'created_by' order by e.id) from signal_events e where signal_id = p_id), '[]'::jsonb),
    'executions', coalesce((select jsonb_agg(to_jsonb(x) - 'recorded_by' order by x.id) from executions x where signal_id = p_id), '[]'::jsonb));
end $$;
create function public.member_dashboard() returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_premium();
  return jsonb_build_object(
    'market_updates', coalesce((select jsonb_agg(to_jsonb(t) order by t.id desc) from (select * from market_updates order by id desc limit 5) t), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(t) order by t.id desc) from (
      select e.id, e.signal_id, e.type, e.message, e.created_at, s.symbol, s.code, s.is_demo
      from signal_events e join signals s on s.id = e.signal_id order by e.id desc limit 25) t), '[]'::jsonb));
end $$;
create function public.member_performance(p_from date default null, p_to date default null, p_group text default 'month')
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_premium();
  return private.stats(p_from, p_to, p_group) || jsonb_build_object('open_positions', (
    select jsonb_build_object('count', count(*), 'priced', count(unrealized_pct),
      'avg_unrealized', round(avg(unrealized_pct),2), 'oldest_price_at', min(current_price_at) filter (where unrealized_pct is not null))
    from private.results where closed_at is null and executed_entry is not null and not is_demo));
end $$;
create function public.notifications_open() returns jsonb language plpgsql security definer set search_path = public, private, pg_temp as $$
declare seen timestamptz; j jsonb;
begin
  perform private.need_premium();
  select notifications_read_at into seen from profiles where id = auth.uid();
  select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('unread', t.created_at > seen) order by t.id desc), '[]'::jsonb) into j
    from (select * from notifications order by id desc limit 50) t;
  update profiles set notifications_read_at = now() where id = auth.uid();
  return j;
end $$;

-- ===================== ADMIN =====================
create function public.admin_overview() returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_admin();
  return jsonb_build_object(
    'members', (select count(*) from profiles where role = 'member'),
    'active_members', (select count(distinct m.user_id) from memberships m join profiles p on p.id = m.user_id
        where not p.suspended and m.revoked_at is null and private.today() between starts_on and ends_on),
    'expiring_7_days', (select count(*) from (select user_id, max(ends_on) e from memberships where revoked_at is null group by user_id) t
        where e between private.today() and private.today() + 7),
    'pending_payments', (select count(*) from payments where status = 'pending'),
    'open_signals', (select count(*) from signals where closed_at is null),
    'approved_this_month', (select coalesce(sum(amount),0) from payments where status = 'approved'
        and decided_at >= date_trunc('month', private.today())));
end $$;

create function public.admin_publish_signal(p jsonb) returns uuid language plpgsql security definer set search_path = public, private, pg_temp as $$
declare s signals; cfg jsonb; d int;
begin
  perform private.need_admin();
  select data into cfg from settings;
  s.symbol := upper(trim(p->>'symbol')); s.company := trim(p->>'company'); s.direction := p->>'direction';
  s.entry_price := (p->>'entry_price')::numeric;
  s.entry_min := coalesce(nullif(p->>'entry_min','')::numeric, s.entry_price);
  s.entry_max := coalesce(nullif(p->>'entry_max','')::numeric, s.entry_price);
  s.stop_loss := (p->>'stop_loss')::numeric;
  s.tp1 := (p->>'tp1')::numeric; s.tp2 := (p->>'tp2')::numeric; s.tp3 := (p->>'tp3')::numeric;
  if coalesce(s.symbol,'') = '' or coalesce(s.company,'') = '' or coalesce(trim(p->>'timeframe'),'') = '' then
    raise exception 'Symbol, company and timeframe are required'; end if;
  if s.entry_price is null or s.stop_loss is null or s.tp1 is null or s.tp2 is null or s.tp3 is null
     or coalesce(s.direction,'') not in ('BUY','SELL') then raise exception 'Fill in direction, entry, stop-loss and all three targets'; end if;
  d := case s.direction when 'BUY' then 1 else -1 end;
  if not (s.entry_min <= s.entry_price and s.entry_price <= s.entry_max) then
    raise exception 'Entry price must lie inside the entry range'; end if;
  if not (s.stop_loss*d < s.entry_min*d and s.stop_loss*d < s.entry_max*d) then
    raise exception 'Stop-loss is on the wrong side of the entry range for a % call', s.direction; end if;
  if not (s.tp1*d > s.entry_price*d and s.tp2*d >= s.tp1*d and s.tp3*d >= s.tp2*d) then
    raise exception 'Targets are in the wrong order for a % call', s.direction; end if;
  insert into signals(symbol, company, market, direction, timeframe, entry_price, entry_min, entry_max, stop_loss,
    initial_stop_loss, tp1, tp2, tp3, analysis, comments, alloc_tp1, alloc_tp2, alloc_tp2_basis, is_demo, created_by)
  values (s.symbol, s.company, coalesce(nullif(p->>'market',''),'PSX Regular'), s.direction, trim(p->>'timeframe'),
    s.entry_price, s.entry_min, s.entry_max, s.stop_loss, s.stop_loss, s.tp1, s.tp2, s.tp3,
    coalesce(p->>'analysis',''), coalesce(p->>'comments',''),
    (cfg->>'alloc_tp1')::numeric, (cfg->>'alloc_tp2')::numeric, cfg->>'alloc_tp2_basis',
    coalesce((p->>'is_demo')::boolean, false), auth.uid())
  returning * into s;
  insert into signal_events(signal_id, type, message, new_values, created_by)
    values (s.id, 'PUBLISHED', 'Signal published', to_jsonb(s), auth.uid());
  insert into notifications(type, title, body, signal_id) values ('NEW_SIGNAL',
    case when s.is_demo then '[DEMO] ' else '' end || 'New ' || s.direction || ' call: ' || s.symbol, s.code, s.id);
  perform private.audit('publish_signal', s.code);
  return s.id;
end $$;

create function public.admin_signal_action(p_id uuid, p_action text, p jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  s signals; old jsonb; new_s signals; ex executions;
  v_price numeric := nullif(p->>'price','')::numeric;
  v_pct numeric := nullif(p->>'pct','')::numeric;
  v_reason text := trim(coalesce(p->>'reason',''));
  v_level int; v_open numeric; v_pnl numeric; ev text; msg text; notify boolean := true; v_old jsonb; v_new jsonb; d int;
begin
  perform private.need_admin();
  select * into s from signals where id = p_id for update;
  if not found then raise exception 'Signal not found'; end if;
  old := to_jsonb(s);
  select 100 - coalesce(sum(pct),0) into v_open from executions where signal_id = p_id and voided_at is null;
  if s.closed_at is not null and p_action not in ('note','void_execution') then
    raise exception 'This call is closed'; end if;
  if p_action in ('target','stop','exit') and s.executed_entry is null then
    raise exception 'Record the actual entry price first'; end if;

  if p_action = 'entry' then
    if s.executed_entry is not null then raise exception 'Entry already recorded. Use Amend to correct it.'; end if;
    if v_price is null or v_price <= 0 then raise exception 'Enter the actual entry price'; end if;
    update signals set executed_entry = v_price, entry_recorded_at = now() where id = p_id;
    ev := 'ENTRY'; msg := 'Entry executed at ' || v_price;

  elsif p_action = 'target' then
    v_level := (p->>'level')::int;
    if v_level not in (1,2,3) or v_level is null then raise exception 'Choose target 1, 2 or 3'; end if;
    if (case v_level when 1 then s.tp1_hit_at when 2 then s.tp2_hit_at else s.tp3_hit_at end) is not null then
      raise exception 'Target % is already marked', v_level; end if;
    update signals set tp1_hit_at = coalesce(tp1_hit_at, now()),
      tp2_hit_at = case when v_level >= 2 then coalesce(tp2_hit_at, now()) else tp2_hit_at end,
      tp3_hit_at = case when v_level >= 3 then now() else tp3_hit_at end,
      status = case when tp3_hit_at is not null or v_level = 3 then 'TP3_HIT'
                    when tp2_hit_at is not null or v_level = 2 then 'TP2_HIT' else 'TP1_HIT' end
      where id = p_id;
    ev := 'TP' || v_level; msg := 'Target ' || v_level || ' achieved';
    if v_price is not null then
      v_pct := coalesce(v_pct, case when v_level = 3 then v_open else null end);
      if v_pct is null or v_pct <= 0 or v_pct > v_open then raise exception 'Quantity must be between 0 and % percent', v_open; end if;
      insert into executions(signal_id, reason, price, pct, recorded_by) values (p_id, ev, v_price, v_pct, auth.uid());
      msg := msg || '. Booked ' || v_pct || '% of position at ' || v_price;
    end if;

  elsif p_action = 'stop' then
    if v_price is null then raise exception 'Enter the price at which you exited'; end if;
    update signals set sl_hit_at = now(), status = 'STOP_LOSS_HIT' where id = p_id;
    insert into executions(signal_id, reason, price, pct, recorded_by) values (p_id, 'STOP_LOSS', v_price, v_open, auth.uid());
    ev := 'STOP_LOSS'; msg := 'Stop-loss hit. Remaining ' || v_open || '% exited at ' || v_price;

  elsif p_action = 'exit' then
    if v_price is null then raise exception 'Enter the exit price'; end if;
    v_pct := coalesce(v_pct, v_open);
    if v_pct <= 0 or v_pct > v_open then raise exception 'Quantity must be between 0 and % percent', v_open; end if;
    insert into executions(signal_id, reason, price, pct, recorded_by) values (p_id, 'MANUAL', v_price, v_pct, auth.uid());
    ev := 'EXIT'; msg := 'Booked ' || v_pct || '% of position at ' || v_price;

  elsif p_action in ('cancel','expire') then
    if s.executed_entry is not null then
      raise exception 'This call was entered, so it cannot be cancelled or expired. Record the exit price instead.'; end if;
    if v_reason = '' then raise exception 'Give a reason'; end if;
    update signals set status = case p_action when 'cancel' then 'CANCELLED' else 'EXPIRED' end, closed_at = now() where id = p_id;
    ev := upper(p_action); msg := case p_action when 'cancel' then 'Signal cancelled: ' else 'Signal expired: ' end || v_reason;

  elsif p_action = 'price' then
    if v_price is null or v_price <= 0 then raise exception 'Enter the current price'; end if;
    update signals set current_price = v_price, current_price_at = now() where id = p_id;
    ev := 'PRICE'; msg := 'Price noted: ' || v_price; notify := false;

  elsif p_action = 'note' then
    if trim(coalesce(p->>'message','')) = '' then raise exception 'Write the update'; end if;
    ev := 'NOTE'; msg := trim(p->>'message');

  elsif p_action = 'amend' then
    if v_reason = '' then raise exception 'Give a reason for the change'; end if;
    new_s := jsonb_populate_record(s, (
      select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(coalesce(p->'changes','{}'::jsonb))
      where key in ('company','market','timeframe','entry_price','entry_min','entry_max','stop_loss','tp1','tp2','tp3','analysis','comments','executed_entry')
        and value <> 'null'::jsonb and (value <> '""'::jsonb or key in ('analysis','comments'))));
    if new_s.executed_entry is distinct from s.executed_entry and s.executed_entry is null then
      raise exception 'Use Record entry for the first entry price'; end if;
    d := case s.direction when 'BUY' then 1 else -1 end;
    if not (new_s.entry_min <= new_s.entry_price and new_s.entry_price <= new_s.entry_max) then
      raise exception 'Entry price must lie inside the entry range'; end if;
    if not (new_s.tp1*d > new_s.entry_price*d and new_s.tp2*d >= new_s.tp1*d and new_s.tp3*d >= new_s.tp2*d) then
      raise exception 'Targets are in the wrong order for a % call', s.direction; end if;
    if new_s.executed_entry is distinct from s.executed_entry
       and exists(select 1 from executions where signal_id = p_id) then
      raise exception 'The entry price is locked once any booking has been recorded'; end if;
    -- A target that was already achieved cannot be moved afterwards.
    if (s.tp1_hit_at is not null and new_s.tp1 <> s.tp1) or (s.tp2_hit_at is not null and new_s.tp2 <> s.tp2)
       or (s.tp3_hit_at is not null and new_s.tp3 <> s.tp3) then
      raise exception 'An achieved target cannot be changed. Retract it first.'; end if;
    update signals set company = new_s.company, market = new_s.market, timeframe = new_s.timeframe,
      entry_price = new_s.entry_price, entry_min = new_s.entry_min, entry_max = new_s.entry_max,
      stop_loss = new_s.stop_loss, tp1 = new_s.tp1, tp2 = new_s.tp2, tp3 = new_s.tp3,
      analysis = new_s.analysis, comments = new_s.comments, executed_entry = new_s.executed_entry, amended = true
      where id = p_id;
    select jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, n.value) into v_old, v_new
      from jsonb_each(old) o join jsonb_each(to_jsonb(new_s)) n using (key) where o.value is distinct from n.value;
    if v_old is null then raise exception 'Nothing was changed'; end if;
    ev := 'AMENDMENT';
    msg := 'Amended ' || (select string_agg(replace(k,'_',' ') || ' ' || case when k in ('analysis','comments') then '(text)'
             else (v_old->>k) || ' to ' || (v_new->>k) end, ', ') from jsonb_object_keys(v_old) k) || '. Reason: ' || v_reason;

  elsif p_action = 'void_execution' then
    if v_reason = '' then raise exception 'Give a reason'; end if;
    select * into ex from executions where id = (p->>'execution_id')::bigint and signal_id = p_id and voided_at is null;
    if not found then raise exception 'Execution not found'; end if;
    update executions set voided_at = now(), void_reason = v_reason where id = ex.id;
    update signals set closed_at = null, amended = true,
      reopened_at = case when closed_at is not null then now() else reopened_at end,
      sl_hit_at = case when ex.reason = 'STOP_LOSS' then null else sl_hit_at end,
      status = case when tp3_hit_at is not null then 'TP3_HIT' when tp2_hit_at is not null then 'TP2_HIT'
                    when tp1_hit_at is not null then 'TP1_HIT' else 'ACTIVE' end
      where id = p_id;
    ev := 'CORRECTION'; msg := 'Reversed booking of ' || ex.pct || '% at ' || ex.price || '. Reason: ' || v_reason;

  elsif p_action = 'retract_target' then
    v_level := (p->>'level')::int;
    if v_reason = '' or v_level is null or v_level not in (1,2,3) then raise exception 'Choose the target and give a reason'; end if;
    if exists(select 1 from executions where signal_id = p_id and voided_at is null and reason in ('TP1','TP2','TP3')
              and right(reason,1)::int >= v_level) then raise exception 'Reverse the bookings for this target first'; end if;
    update signals set amended = true,
      tp1_hit_at = case when v_level <= 1 then null else tp1_hit_at end,
      tp2_hit_at = case when v_level <= 2 then null else tp2_hit_at end,
      tp3_hit_at = null where id = p_id;
    update signals set status = case when tp2_hit_at is not null then 'TP2_HIT' when tp1_hit_at is not null then 'TP1_HIT' else 'ACTIVE' end
      where id = p_id and closed_at is null;
    ev := 'CORRECTION'; msg := 'Target ' || v_level || ' mark retracted. Reason: ' || v_reason;
  else
    raise exception 'Unknown action';
  end if;

  -- Close the trade automatically once the whole position is sold. Win/loss comes from the numbers.
  select * into new_s from signals where id = p_id;
  if new_s.closed_at is null and new_s.executed_entry is not null
     and (select coalesce(sum(pct),0) from executions where signal_id = p_id and voided_at is null) >= 99.999 then
    select realized_pct into v_pnl from private.results where id = p_id;
    update signals set closed_at = now(), status = case
        when sl_hit_at is not null then 'STOP_LOSS_HIT'
        when tp3_hit_at is not null then 'TP3_HIT'
        when round(v_pnl,2) > 0 then 'CLOSED_PROFIT'
        when round(v_pnl,2) < 0 then 'CLOSED_LOSS' else 'BREAKEVEN' end
      where id = p_id;
    msg := msg || '. Trade closed, result ' || round(v_pnl,2) || '%';
  end if;

  if p_action = 'amend' then null; else
    select * into new_s from signals where id = p_id;
    v_old := jsonb_build_object('status', old->>'status');
    v_new := jsonb_build_object('status', new_s.status);
  end if;
  insert into signal_events(signal_id, type, message, old_values, new_values, created_by)
    values (p_id, ev, msg, v_old, v_new, auth.uid());
  if notify then
    insert into notifications(type, title, body, signal_id)
      values (ev, case when s.is_demo then '[DEMO] ' else '' end || s.symbol || ' update', msg, p_id);
  end if;
  perform private.audit('signal_' || p_action, s.code, p);
end $$;

create function public.admin_publish_update(p_title text, p_body text) returns void language plpgsql security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_admin();
  if trim(coalesce(p_title,'')) = '' or trim(coalesce(p_body,'')) = '' then raise exception 'Title and message are required'; end if;
  insert into market_updates(title, body) values (trim(p_title), trim(p_body));
  insert into notifications(type, title, body) values ('MARKET', trim(p_title), left(trim(p_body),200));
  perform private.audit('market_update', p_title);
end $$;

create function public.admin_members(p_search text default '', p_limit int default 100, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_admin();
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from (
    select p.id, p.email, p.full_name, p.phone, p.role, p.suspended, p.created_at,
      (select max(ends_on) from memberships m where m.user_id = p.id and m.revoked_at is null) as expires_on,
      exists(select 1 from memberships m where m.user_id = p.id and m.revoked_at is null
             and private.today() between starts_on and ends_on) and not p.suspended as active
    from profiles p
    where coalesce(p_search,'') = '' or p.email ilike '%'||p_search||'%' or p.full_name ilike '%'||p_search||'%' or p.phone ilike '%'||p_search||'%' or p.id::text = p_search
    order by p.created_at desc limit least(greatest(p_limit,1),500) offset greatest(p_offset,0)) t), '[]'::jsonb);
end $$;
create function public.admin_member_history(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_admin();
  return jsonb_build_object(
    'payments', coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from payments x where user_id = p_user), '[]'::jsonb),
    'memberships', coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from memberships x where user_id = p_user), '[]'::jsonb));
end $$;
create function public.admin_set_suspended(p_user uuid, p_suspended boolean) returns void language plpgsql security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_admin();
  if p_user = auth.uid() then raise exception 'You cannot suspend yourself'; end if;
  update profiles set suspended = p_suspended where id = p_user;
  perform private.audit(case when p_suspended then 'suspend_member' else 'unsuspend_member' end, p_user::text);
end $$;

create function private.add_membership(p_user uuid, p_plan text, p_payment bigint) returns void
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare m int; start_d date;
begin
  select months into m from plans where code = p_plan;
  if m is null then raise exception 'Unknown plan'; end if;
  perform 1 from profiles where id = p_user for update;
  select greatest(private.today(), coalesce(max(ends_on) + 1, private.today())) into start_d
    from memberships where user_id = p_user and revoked_at is null;
  insert into memberships(user_id, starts_on, ends_on, plan_code, payment_id, created_by)
    values (p_user, start_d, (start_d + make_interval(months => m))::date - 1, p_plan, p_payment, auth.uid());
end $$;
create function public.admin_payments(p_status text default 'pending') returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_admin();
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.id desc) from (
    select x.*, p.email, p.full_name, p.phone,
      exists(select 1 from payments o where o.reference = x.reference and o.method = x.method and o.id <> x.id) as duplicate_reference
    from payments x join profiles p on p.id = x.user_id
    where p_status = 'all' or x.status = p_status order by x.id desc limit 200) t), '[]'::jsonb);
end $$;
create function public.admin_decide_payment(p_id bigint, p_approve boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare x payments;
begin
  perform private.need_admin();
  select * into x from payments where id = p_id for update;
  if not found or x.status <> 'pending' then raise exception 'This payment has already been decided'; end if;
  update payments set status = case when p_approve then 'approved' else 'rejected' end,
    admin_note = coalesce(p_note,''), decided_by = auth.uid(), decided_at = now() where id = p_id;
  if p_approve then perform private.add_membership(x.user_id, x.plan_code, x.id); end if;
  perform private.audit(case when p_approve then 'approve_payment' else 'reject_payment' end, p_id::text);
end $$;
-- For payments received on WhatsApp: records the payment and activates in one step.
create function public.admin_record_payment(p_user uuid, p_plan text, p_amount numeric, p_method text, p_reference text, p_paid_on date)
returns void language plpgsql security definer set search_path = public, private, pg_temp as $$
declare new_id bigint;
begin
  perform private.need_admin();
  insert into payments(user_id, plan_code, amount, method, reference, paid_on, status, decided_by, decided_at)
    values (p_user, p_plan, p_amount, p_method, coalesce(p_reference,''), p_paid_on, 'approved', auth.uid(), now())
    returning id into new_id;
  perform private.add_membership(p_user, p_plan, new_id);
  perform private.audit('record_payment', p_user::text, jsonb_build_object('plan', p_plan, 'amount', p_amount));
end $$;
-- Extend or grant access to an exact date without a payment (complimentary or correction).
create function public.admin_extend(p_user uuid, p_until date, p_note text) returns void language plpgsql security definer set search_path = public, private, pg_temp as $$
declare start_d date;
begin
  perform private.need_admin();
  if trim(coalesce(p_note,'')) = '' then raise exception 'Give a reason'; end if;
  select greatest(private.today(), coalesce(max(ends_on) + 1, private.today())) into start_d
    from memberships where user_id = p_user and revoked_at is null;
  if p_until is null or p_until < start_d then raise exception 'Choose a date on or after %', start_d; end if;
  insert into memberships(user_id, starts_on, ends_on, note, created_by) values (p_user, start_d, p_until, p_note, auth.uid());
  perform private.audit('extend_membership', p_user::text, jsonb_build_object('until', p_until, 'note', p_note));
end $$;
create function public.admin_revoke_membership(p_id bigint, p_reason text) returns void language plpgsql security definer set search_path = public, private, pg_temp as $$
declare gone memberships; m memberships; next_start date;
begin
  perform private.need_admin();
  if trim(coalesce(p_reason,'')) = '' then raise exception 'Give a reason'; end if;
  update memberships set revoked_at = now(), revoked_reason = p_reason where id = p_id and revoked_at is null returning * into gone;
  if gone.id is null then raise exception 'Period not found or already cancelled'; end if;
  -- Move later, not-yet-started periods forward so no paid time is stranded behind a gap.
  select greatest(private.today(), coalesce(max(ends_on) + 1, private.today())) into next_start
    from memberships where user_id = gone.user_id and revoked_at is null and starts_on < gone.starts_on;
  for m in select * from memberships where user_id = gone.user_id and revoked_at is null
      and starts_on > gone.starts_on and starts_on > private.today() order by starts_on loop
    update memberships set starts_on = next_start, ends_on = next_start + (m.ends_on - m.starts_on) where id = m.id;
    next_start := next_start + (m.ends_on - m.starts_on) + 1;
  end loop;
  perform private.audit('revoke_membership', p_id::text, jsonb_build_object('reason', p_reason));
end $$;
create function public.admin_reset_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_admin();
  if length(coalesce(p_password,'')) < 10 then raise exception 'Use at least 10 characters'; end if;
  if (select role from profiles where id = p_user) is distinct from 'member' then raise exception 'Only member passwords can be reset here'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_user;
  delete from auth.sessions where user_id = p_user;
  perform private.audit('reset_password', p_user::text);
end $$;
create function public.admin_settings() returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin perform private.need_admin(); return (select data from settings); end $$;
create function public.admin_save_settings(p_data jsonb, p_prices jsonb default null) returns void
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare d jsonb; a1 numeric; a2 numeric; b text; k text; v text;
begin
  perform private.need_admin();
  select data || coalesce(p_data,'{}'::jsonb) into d from settings;
  a1 := (d->>'alloc_tp1')::numeric; a2 := (d->>'alloc_tp2')::numeric; b := d->>'alloc_tp2_basis';
  if a1 is null or a2 is null or b is null or b not in ('original','remaining') or a1 < 0 or a2 < 0 or a1 > 100 or a2 > 100
     or (b = 'original' and a1 + a2 > 100) then raise exception 'Position percentages are not valid'; end if;
  update settings set data = d where id = 1;
  if p_prices is not null then
    for k, v in select * from jsonb_each_text(p_prices) loop
      update plans set price = nullif(v,'')::numeric where code = k;
    end loop;
  end if;
  perform private.audit('save_settings', null, p_data);
end $$;
create function public.admin_audit(p_limit int default 100, p_offset int default 0) returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
begin
  perform private.need_admin();
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.id desc) from (
    select a.id, a.action, a.target, a.details, a.created_at, p.email as actor from audit_log a left join profiles p on p.id = a.actor
    order by a.id desc limit least(greatest(p_limit,1),500) offset greatest(p_offset,0)) t), '[]'::jsonb);
end $$;
create function public.admin_export() returns jsonb language plpgsql security definer set search_path = public, private, pg_temp as $$
declare j jsonb := jsonb_build_object('exported_at', now()); t text; rows jsonb;
begin
  perform private.need_admin();
  foreach t in array array['profiles','plans','payments','memberships','signals','executions','signal_events','market_updates','notifications','audit_log','settings'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into rows;
    j := j || jsonb_build_object(t, rows);
  end loop;
  perform private.audit('export_backup', null);
  return j;
end $$;

-- ===================== LOCK EVERYTHING DOWN =====================
-- The website can never read or write a table directly. It can only call the functions listed below,
-- and each function checks who is asking.
do $$ declare t text; begin
  foreach t in array array['profiles','plans','payments','memberships','signals','executions','signal_events','market_updates','notifications','audit_log','settings'] loop
    execute format('alter table public.%I enable row level security', t);   -- no policies = deny all
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.signal_code_seq from public, anon, authenticated;
revoke all on schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname ~ '^(site_info|public_|me$|submit_payment|my_history|member_|notifications_open|admin_)'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('site_info','public_performance','public_history') then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
commit;
