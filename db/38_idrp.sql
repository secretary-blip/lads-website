-- ---------------------------------------------------------------------------
-- 38. The International Dental Research Program
--
-- LADS hosts an IDRP edition under IADS: a small group of students, local and
-- from abroad, in teams of one topic and one mentor, who go from a proposal to
-- a published paper. The dates, seats, fees, ethics approvals and attendance
-- have lived in forms, sheets and chats. They live here now, on one desk.
--
-- Who does what:
--   National Research Officer, Scientific head   run it
--   President, Vice-President, General Secretary the same, as a backup
--   Treasurer                                    confirms the fees
--   Delegate to IADS                             follows it, without contacts
--
-- Participants are not LADS members and get no account. Most of them live
-- abroad and owe LADS a program fee, not yearly dues, so they are kept apart
-- from `profiles` and `memberships` on purpose.
--
-- Two rules sit in the database and not on the page:
--   Fieldwork cannot be ticked before the ethics approval is.
--   No column here can hold anything about a patient. Study data stays with
--   the faculty that approved the study.
--
-- Needs 37. Safe to run more than once.
-- ---------------------------------------------------------------------------

begin;

create table if not exists public.idrp_editions (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  host               text,
  starts_on          date not null,
  ends_on            date not null,
  seats_local        int,
  seats_international int,
  fee_local          numeric(10,2),
  fee_international  numeric(10,2),
  currency           text not null default 'EUR' check (currency in ('EUR', 'USD')),
  closed_at          timestamptz,
  created_at         timestamptz not null default now(),
  constraint idrp_editions_dates check (ends_on >= starts_on)
);

create table if not exists public.idrp_teams (
  id         uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.idrp_editions(id) on delete cascade,
  topic      text not null,
  mentor     text,
  field_from date,
  irb_ref    text,
  -- The day each step was finished, by name. See idrp_steps() for the names.
  steps      jsonb not null default '{}',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idrp_teams_edition_idx on public.idrp_teams (edition_id);

comment on column public.idrp_teams.irb_ref is
  'The reference on the ethics approval. Never anything about a patient.';

create table if not exists public.idrp_people (
  id         uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.idrp_editions(id) on delete cascade,
  team_id    uuid references public.idrp_teams(id) on delete set null,
  full_name  text not null,
  email      text,
  phone      text,
  country    text,
  faculty    text,
  class      text,
  seat       text not null check (seat in ('local', 'international')),
  -- owed      nothing yet
  -- sent      they say they paid, and the Treasurer has to look
  -- paid      the Treasurer saw it
  -- waived    the Treasurer decided they do not pay
  fee        text not null default 'owed' check (fee in ('owed', 'sent', 'paid', 'waived')),
  fee_amount numeric(10,2),
  fee_method text,
  fee_ref    text,
  fee_on     date,
  left_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idrp_people_edition_idx on public.idrp_people (edition_id);
create unique index if not exists idrp_people_once
  on public.idrp_people (edition_id, lower(email)) where email is not null;

create table if not exists public.idrp_sessions (
  id         uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.idrp_editions(id) on delete cascade,
  title      text not null,
  held_at    timestamptz not null,
  mode       text not null default 'online' check (mode in ('online', 'on_site'))
);
create index if not exists idrp_sessions_edition_idx on public.idrp_sessions (edition_id, held_at);

create table if not exists public.idrp_attendance (
  session_id uuid not null references public.idrp_sessions(id) on delete cascade,
  person_id  uuid not null references public.idrp_people(id) on delete cascade,
  there      boolean not null,
  primary key (session_id, person_id)
);

alter table public.idrp_editions   enable row level security;
alter table public.idrp_teams      enable row level security;
alter table public.idrp_people     enable row level security;
alter table public.idrp_sessions   enable row level security;
alter table public.idrp_attendance enable row level security;
revoke all on public.idrp_editions, public.idrp_teams, public.idrp_people,
              public.idrp_sessions, public.idrp_attendance from anon, authenticated;

-- ---------------------------------------------------------------------------

-- The road every team takes, in order.
create or replace function public.idrp_steps()
returns text[]
language sql immutable
as $$ select array['proposal', 'ethics', 'fieldwork', 'analysis', 'manuscript', 'submitted', 'published'] $$;

create or replace function public.idrp_open(p_edition uuid)
returns public.idrp_editions
language plpgsql stable security definer set search_path = public
as $$
declare e public.idrp_editions%rowtype;
begin
  select * into e from public.idrp_editions where idrp_editions.id = p_edition;
  if not found then raise exception 'Edition not found'; end if;
  if e.closed_at is not null then raise exception 'This edition is closed'; end if;
  return e;
end $$;
revoke all on function public.idrp_open(uuid) from public, anon, authenticated;

create or replace function public.idrp_only()
returns void
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_power('idrp') then
    raise exception 'Only the research officer and the Scientific Committee can change this';
  end if;
end $$;
revoke all on function public.idrp_only() from public, anon, authenticated;

create or replace function public.save_idrp_edition(p jsonb)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v   public.idrp_editions%rowtype;
  old public.idrp_editions%rowtype;
begin
  perform public.idrp_only();
  v.id                  := nullif(p->>'id', '')::uuid;
  v.name                := btrim(p->>'name');
  v.host                := nullif(btrim(p->>'host'), '');
  v.starts_on           := nullif(p->>'starts_on', '')::date;
  v.ends_on             := nullif(p->>'ends_on', '')::date;
  v.seats_local         := nullif(p->>'seats_local', '')::int;
  v.seats_international := nullif(p->>'seats_international', '')::int;
  v.fee_local           := nullif(p->>'fee_local', '')::numeric;
  v.fee_international   := nullif(p->>'fee_international', '')::numeric;
  v.currency            := coalesce(nullif(p->>'currency', ''), 'EUR');
  if coalesce(length(v.name), 0) not between 3 and 80 then raise exception 'Please give the edition a name, for example January 2027'; end if;
  if v.starts_on is null or v.ends_on is null then raise exception 'Please set the first and last day'; end if;
  if v.ends_on < v.starts_on then raise exception 'The last day cannot be before the first day'; end if;
  if least(v.seats_local, v.seats_international, v.fee_local, v.fee_international) < 0 then
    raise exception 'Seats and fees cannot be below zero';
  end if;

  if v.id is null then
    insert into public.idrp_editions (name, host, starts_on, ends_on, seats_local, seats_international,
                                      fee_local, fee_international, currency)
    values (v.name, v.host, v.starts_on, v.ends_on, v.seats_local, v.seats_international,
            v.fee_local, v.fee_international, v.currency)
    returning idrp_editions.id into v.id;
    perform public.note_in_log('idrp', 'edition_opened', null, null, v.id::text, jsonb_build_object('name', v.name));
    return v.id;
  end if;

  old := public.idrp_open(v.id);
  -- Once somebody has paid, the price is a matter for the books.
  if (v.fee_local, v.fee_international, v.currency)
     is distinct from (old.fee_local, old.fee_international, old.currency)
     and exists (select 1 from public.idrp_people q where q.edition_id = v.id and q.fee = 'paid')
     and not public.has_power('money_decide') then
    raise exception 'A participant has already paid, so only the Treasurer can change the fees';
  end if;
  update public.idrp_editions x
     set name = v.name, host = v.host, starts_on = v.starts_on, ends_on = v.ends_on,
         seats_local = v.seats_local, seats_international = v.seats_international,
         fee_local = v.fee_local, fee_international = v.fee_international, currency = v.currency
   where x.id = v.id;
  if (v.fee_local, v.fee_international, v.currency)
     is distinct from (old.fee_local, old.fee_international, old.currency) then
    perform public.note_in_log('money', 'idrp_fees_changed', null, null, v.id::text,
      jsonb_build_object('name', v.name, 'local', v.fee_local, 'international', v.fee_international, 'currency', v.currency));
  end if;
  return v.id;
end $$;

-- The papers are out and nobody needs to be written to any more. Names, teams
-- and results stay as the record of the edition. Addresses and phone numbers go.
create or replace function public.close_idrp_edition(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.idrp_editions%rowtype;
begin
  perform public.idrp_only();
  e := public.idrp_open(p_id);
  if e.ends_on > public.beirut_today() then
    raise exception 'This edition has not finished yet';
  end if;
  if exists (select 1 from public.idrp_people q where q.edition_id = e.id and q.fee = 'sent' and q.left_at is null) then
    raise exception 'A fee is still waiting for verification by the Treasurer';
  end if;
  update public.idrp_people q set email = null, phone = null, fee_ref = null where q.edition_id = e.id;
  update public.idrp_editions x set closed_at = now() where x.id = e.id;
  perform public.note_in_log('idrp', 'edition_closed', null, null, e.id::text, jsonb_build_object('name', e.name));
end $$;

create or replace function public.save_idrp_team(p jsonb)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id    uuid := nullif(p->>'id', '')::uuid;
  v_ed    uuid := nullif(p->>'edition_id', '')::uuid;
  v_topic text := btrim(p->>'topic');
begin
  perform public.idrp_only();
  if v_id is not null then
    select t.edition_id into v_ed from public.idrp_teams t where t.id = v_id;
  end if;
  perform public.idrp_open(v_ed);
  if coalesce(length(v_topic), 0) not between 3 and 300 then raise exception 'Please enter a topic'; end if;
  if v_id is null then
    insert into public.idrp_teams (edition_id, topic, mentor, field_from, irb_ref, sort_order)
    values (v_ed, v_topic, nullif(btrim(p->>'mentor'), ''), nullif(p->>'field_from', '')::date,
            nullif(btrim(p->>'irb_ref'), ''),
            (select coalesce(max(t.sort_order), 0) + 1 from public.idrp_teams t where t.edition_id = v_ed))
    returning idrp_teams.id into v_id;
  else
    update public.idrp_teams t
       set topic = v_topic, mentor = nullif(btrim(p->>'mentor'), ''),
           field_from = nullif(p->>'field_from', '')::date, irb_ref = nullif(btrim(p->>'irb_ref'), '')
     where t.id = v_id;
  end if;
  return v_id;
end $$;

create or replace function public.drop_idrp_team(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare t public.idrp_teams%rowtype;
begin
  perform public.idrp_only();
  select * into t from public.idrp_teams where idrp_teams.id = p_id for update;
  if not found then raise exception 'Team not found'; end if;
  perform public.idrp_open(t.edition_id);
  if t.steps <> '{}' or exists (select 1 from public.idrp_people q where q.team_id = t.id and q.left_at is null) then
    raise exception 'Only a team without participants and without completed steps can be removed';
  end if;
  delete from public.idrp_teams where idrp_teams.id = t.id;
end $$;

-- Tick a step with the day it was finished, or untick it with nothing.
create or replace function public.tick_idrp_step(p_team uuid, p_step text, p_on date)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  t   public.idrp_teams%rowtype;
  nth int := array_position(public.idrp_steps(), p_step);
begin
  perform public.idrp_only();
  if nth is null then raise exception 'Step not found'; end if;
  select * into t from public.idrp_teams where idrp_teams.id = p_team for update;
  if not found then raise exception 'Team not found'; end if;
  perform public.idrp_open(t.edition_id);

  if p_on is null then
    if exists (select 1 from unnest(public.idrp_steps()) with ordinality s(name, n)
                where s.n > nth and t.steps ? s.name) then
      raise exception 'A later step is already marked as done. Please undo that one first.';
    end if;
    update public.idrp_teams set steps = steps - p_step where idrp_teams.id = t.id;
    return;
  end if;

  if p_on > public.beirut_today() then raise exception 'The date cannot be in the future'; end if;
  if p_step = 'fieldwork' and not t.steps ? 'ethics' then
    raise exception 'Ethics approval has to be recorded before the fieldwork';
  end if;
  if nth > 1 and not t.steps ? (public.idrp_steps())[nth - 1] then
    raise exception 'The previous step is not marked as done yet';
  end if;
  if p_step = 'ethics' and t.irb_ref is null then
    raise exception 'Please enter the reference number of the ethics approval first';
  end if;
  update public.idrp_teams set steps = steps || jsonb_build_object(p_step, p_on) where idrp_teams.id = t.id;
  if p_step in ('ethics', 'published') then
    perform public.note_in_log('idrp', 'step_' || p_step, null, null, t.id::text,
      jsonb_build_object('topic', t.topic, 'on', p_on));
  end if;
end $$;

-- One person, from the form on the page.
create or replace function public.save_idrp_person(p jsonb)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v   public.idrp_people%rowtype;
  old public.idrp_people%rowtype;
begin
  perform public.idrp_only();
  v.id         := nullif(p->>'id', '')::uuid;
  v.edition_id := nullif(p->>'edition_id', '')::uuid;
  v.team_id    := nullif(p->>'team_id', '')::uuid;
  v.full_name  := btrim(left(p->>'full_name', 160));
  v.email      := lower(nullif(btrim(left(p->>'email', 200)), ''));
  v.phone      := nullif(btrim(left(p->>'phone', 60)), '');
  v.country    := nullif(btrim(left(p->>'country', 80)), '');
  v.faculty    := nullif(btrim(left(p->>'faculty', 200)), '');
  v.class      := nullif(btrim(left(p->>'class', 60)), '');
  v.seat       := p->>'seat';
  if v.id is not null then
    select * into old from public.idrp_people where idrp_people.id = v.id for update;
    if not found then raise exception 'Participant not found'; end if;
    v.edition_id := old.edition_id;
  end if;
  perform public.idrp_open(v.edition_id);
  if coalesce(v.full_name, '') = '' then raise exception 'Please enter a name'; end if;
  if v.email is null or v.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please enter a valid email address'; end if;
  if v.seat is null or v.seat not in ('local', 'international') then raise exception 'Please choose local or international'; end if;
  if v.team_id is not null and not exists (
       select 1 from public.idrp_teams t where t.id = v.team_id and t.edition_id = v.edition_id) then
    raise exception 'This team belongs to another edition';
  end if;
  if exists (select 1 from public.idrp_people q where q.edition_id = v.edition_id
                and lower(q.email) = v.email and q.id is distinct from v.id) then
    raise exception 'This email address is already in the list';
  end if;
  if v.id is null then
    insert into public.idrp_people (edition_id, team_id, full_name, email, phone, country, faculty, class, seat)
    values (v.edition_id, v.team_id, v.full_name, v.email, v.phone, v.country, v.faculty, v.class, v.seat)
    returning idrp_people.id into v.id;
  else
    if v.seat <> old.seat and old.fee in ('paid', 'waived') then
      raise exception 'This participant''s fee is already settled. Please ask the Treasurer before you change the type of seat.';
    end if;
    update public.idrp_people q
       set team_id = v.team_id, full_name = v.full_name, email = v.email, phone = v.phone,
           country = v.country, faculty = v.faculty, class = v.class, seat = v.seat
     where q.id = v.id;
  end if;
  return v.id;
end $$;

-- Many people at once, from the sign-up form's spreadsheet. Somebody already
-- on the list (same email) is left exactly as they are, so the same file can
-- be loaded again when three more have signed up.
create or replace function public.import_idrp_people(p_edition uuid, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  r       jsonb;
  added   int := 0;
  known   int := 0;
  wrong   jsonb := '[]';
  mail    text;
begin
  perform public.idrp_only();
  perform public.idrp_open(p_edition);
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'The file has too many lines, or no lines that can be read';
  end if;
  for r in select x.value from jsonb_array_elements(p_rows) x loop
    mail := lower(nullif(btrim(r->>'email'), ''));
    if exists (select 1 from public.idrp_people q where q.edition_id = p_edition and lower(q.email) = mail) then
      known := known + 1;
      continue;
    end if;
    begin
      perform public.save_idrp_person((r - 'id') || jsonb_build_object('edition_id', p_edition, 'team_id', null));
      added := added + 1;
    exception when raise_exception then
      wrong := wrong || jsonb_build_object('name', left(r->>'full_name', 80), 'why', sqlerrm);
    end;
  end loop;
  perform public.note_in_log('idrp', 'people_imported', null, null, p_edition::text, jsonb_build_object('added', added));
  return jsonb_build_object('added', added, 'known', known, 'wrong', wrong);
end $$;

create or replace function public.idrp_person_left(p_id uuid, p_left boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare q public.idrp_people%rowtype;
begin
  perform public.idrp_only();
  select * into q from public.idrp_people where idrp_people.id = p_id for update;
  if not found then raise exception 'Participant not found'; end if;
  perform public.idrp_open(q.edition_id);
  update public.idrp_people
     set left_at = case when p_left then now() end, team_id = case when p_left then null else team_id end
   where idrp_people.id = q.id;
end $$;

-- Two pairs of eyes. The research officer says somebody has paid and gives the
-- reference. The Treasurer looks, and is the only one who can write `paid`.
create or replace function public.set_idrp_fee(p_id uuid, p_fee text, p_method text default null, p_ref text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  q public.idrp_people%rowtype;
  e public.idrp_editions%rowtype;
begin
  if p_fee is null or p_fee not in ('owed', 'sent', 'paid', 'waived') then raise exception 'This fee status is not valid'; end if;
  select * into q from public.idrp_people where idrp_people.id = p_id for update;
  if not found then raise exception 'Participant not found'; end if;
  e := public.idrp_open(q.edition_id);

  if p_fee in ('paid', 'waived') or q.fee in ('paid', 'waived') then
    if not public.has_power('money_decide') then raise exception 'Only the Treasurer can do this'; end if;
    if lower(q.email) = (select lower(p.email) from public.profiles p where p.id = auth.uid()) then
      raise exception 'You cannot confirm your own fee. Another officer has to do it.';
    end if;
  elsif not (public.has_power('idrp') or public.has_power('money_decide')) then
    raise exception 'Only the research officer or the Treasurer can do this';
  end if;
  if p_fee = 'paid' and coalesce(case q.seat when 'local' then e.fee_local else e.fee_international end, 0) <= 0 then
    raise exception 'Please set the fees for this edition first';
  end if;

  update public.idrp_people
     set fee        = p_fee,
         fee_method = case when p_fee = 'owed' then null else coalesce(nullif(btrim(left(p_method, 40)), ''), fee_method) end,
         fee_ref    = case when p_fee = 'owed' then null else coalesce(nullif(btrim(left(p_ref, 120)), ''), fee_ref) end,
         fee_amount = case when p_fee = 'paid' then case q.seat when 'local' then e.fee_local else e.fee_international end end,
         fee_on     = case when p_fee = 'paid' then public.beirut_today() end
   where idrp_people.id = q.id;
  if p_fee in ('paid', 'waived') or q.fee in ('paid', 'waived') then
    perform public.note_in_log('money', 'idrp_fee_' || p_fee, null, null, q.id::text,
      jsonb_build_object('edition', e.name, 'seat', q.seat, 'currency', e.currency,
        'amount', case q.seat when 'local' then e.fee_local else e.fee_international end));
  end if;
end $$;

create or replace function public.save_idrp_session(p jsonb)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_ed uuid := nullif(p->>'edition_id', '')::uuid;
  v_at timestamptz := nullif(p->>'held_at', '')::timestamptz;
  v_mode text := coalesce(nullif(p->>'mode', ''), 'online');
begin
  perform public.idrp_only();
  if v_id is not null then select s.edition_id into v_ed from public.idrp_sessions s where s.id = v_id; end if;
  perform public.idrp_open(v_ed);
  if coalesce(length(btrim(p->>'title')), 0) not between 2 and 200 then raise exception 'Please give the session a name'; end if;
  if v_at is null then raise exception 'Please set a date and time'; end if;
  if v_mode not in ('online', 'on_site') then raise exception 'Please choose online or on site'; end if;
  if v_id is null then
    insert into public.idrp_sessions (edition_id, title, held_at, mode)
    values (v_ed, btrim(p->>'title'), v_at, v_mode) returning idrp_sessions.id into v_id;
  else
    update public.idrp_sessions s set title = btrim(p->>'title'), held_at = v_at, mode = v_mode where s.id = v_id;
  end if;
  return v_id;
end $$;

create or replace function public.drop_idrp_session(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_ed uuid;
begin
  perform public.idrp_only();
  select s.edition_id into v_ed from public.idrp_sessions s where s.id = p_id;
  perform public.idrp_open(v_ed);
  if exists (select 1 from public.idrp_attendance a where a.session_id = p_id) then
    raise exception 'A session with recorded attendance cannot be deleted';
  end if;
  delete from public.idrp_sessions s where s.id = p_id;
end $$;

create or replace function public.mark_idrp_attendance(p_session uuid, p_person uuid, p_there boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.idrp_sessions%rowtype;
begin
  perform public.idrp_only();
  select * into s from public.idrp_sessions where idrp_sessions.id = p_session;
  if not found then raise exception 'Session not found'; end if;
  perform public.idrp_open(s.edition_id);
  if (s.held_at at time zone 'Asia/Beirut')::date > public.beirut_today() then
    raise exception 'Attendance can be recorded from the day of the session';
  end if;
  if not exists (select 1 from public.idrp_people q where q.id = p_person and q.edition_id = s.edition_id) then
    raise exception 'This participant is not in this edition';
  end if;
  if p_there is null then
    delete from public.idrp_attendance a where a.session_id = p_session and a.person_id = p_person;
  else
    insert into public.idrp_attendance (session_id, person_id, there) values (p_session, p_person, p_there)
    on conflict (session_id, person_id) do update set there = excluded.there;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- The desk
-- ---------------------------------------------------------------------------

create or replace function public.desk_idrp(p_edition uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  runs  boolean := public.has_power('idrp');
  money boolean := public.has_power('money_decide');
  sees  boolean := public.has_power('idrp_see');
  e     public.idrp_editions%rowtype;
begin
  if not (runs or money or sees) then
    raise exception 'The IDRP pages are for the research officer and the Executive Committee only';
  end if;
  select * into e from public.idrp_editions x
   where (p_edition is null or x.id = p_edition)
   order by (x.closed_at is not null), x.starts_on desc limit 1;

  return jsonb_build_object(
    'may_run', runs, 'may_money', money, 'steps', to_jsonb(public.idrp_steps()),
    'editions', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name,
                                 'closed', x.closed_at is not null) order by x.starts_on desc), '[]')
                   from public.idrp_editions x),
    'edition', case when e.id is not null then to_jsonb(e) end,
    'teams', (select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order, t.created_at), '[]')
                from public.idrp_teams t where t.edition_id = e.id),
    'people', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', q.id, 'team_id', q.team_id, 'name', q.full_name, 'country', q.country, 'faculty', q.faculty,
        'class', q.class, 'seat', q.seat, 'fee', q.fee, 'left', q.left_at is not null,
        -- Following the program does not take anybody's phone number.
        'email',      case when runs or money then q.email end,
        'phone',      case when runs then q.phone end,
        'fee_amount', case when runs or money then q.fee_amount end,
        'fee_method', case when runs or money then q.fee_method end,
        'fee_ref',    case when runs or money then q.fee_ref end,
        'fee_on',     case when runs or money then q.fee_on end,
        'came', (select count(*) from public.idrp_attendance a where a.person_id = q.id and a.there),
        'marked', (select count(*) from public.idrp_attendance a where a.person_id = q.id)
      ) order by q.full_name), '[]') from public.idrp_people q where q.edition_id = e.id),
    'sessions', (select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object(
        'there', (select coalesce(jsonb_object_agg(a.person_id, a.there), '{}')
                    from public.idrp_attendance a where a.session_id = s.id)) order by s.held_at), '[]')
      from public.idrp_sessions s where s.edition_id = e.id));
end $$;

-- What the menu says about it. Three different people read this number, and
-- each is only told about their own part.
create or replace function public.idrp_menu()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  runs    boolean := public.has_power('idrp');
  money   boolean := public.has_power('money_decide');
  running boolean := exists (select 1 from public.idrp_editions e where e.closed_at is null);
  hands_on boolean;
  ethics  int := 0;
  unread  int := 0;
  fees    int := 0;
begin
  if not (runs or public.has_power('idrp_see') or (money and running)) then return '[]'; end if;
  hands_on := exists (select 1 from public.positions_today(auth.uid()) b
                       where b.office_id = 'research_officer' or b.committee_id = 'scientific');
  if hands_on then
    -- Fieldwork two weeks away, or already under way, with no ethics approval.
    select count(*) into ethics from public.idrp_teams t join public.idrp_editions e on e.id = t.edition_id
     where e.closed_at is null and not t.steps ? 'ethics'
       and coalesce(t.field_from, e.starts_on) <= public.beirut_today() + 14;
    select count(*) into unread from public.idrp_sessions s join public.idrp_editions e on e.id = s.edition_id
     where e.closed_at is null and s.held_at < now()
       and not exists (select 1 from public.idrp_attendance a where a.session_id = s.id);
  end if;
  if exists (select 1 from public.positions_today(auth.uid()) b where b.office_id = 'treasurer') then
    select count(*) into fees from public.idrp_people q join public.idrp_editions e on e.id = q.edition_id
     where e.closed_at is null and q.fee = 'sent' and q.left_at is null;
  end if;
  return jsonb_build_array(jsonb_build_object('id', 'idrp', 'waiting', ethics + unread + fees,
    'parts', jsonb_build_object('teams', ethics, 'sessions', unread, 'fees', fees)));
end $$;

do $$
declare f text;
begin
  foreach f in array array['save_idrp_edition(jsonb)', 'close_idrp_edition(uuid)', 'save_idrp_team(jsonb)',
    'drop_idrp_team(uuid)', 'tick_idrp_step(uuid, text, date)', 'save_idrp_person(jsonb)',
    'import_idrp_people(uuid, jsonb)', 'idrp_person_left(uuid, boolean)',
    'set_idrp_fee(uuid, text, text, text)', 'save_idrp_session(jsonb)', 'drop_idrp_session(uuid)',
    'mark_idrp_attendance(uuid, uuid, boolean)', 'desk_idrp(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.idrp_menu() from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';

select 'IDRP is ready' as result,
       (select count(*) from public.idrp_editions) as editions;
