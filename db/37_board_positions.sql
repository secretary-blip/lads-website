-- ---------------------------------------------------------------------------
-- 37. Board positions, and one desk for each of them
--
-- Until now a board member was one word on their profile: committee_head,
-- admin or super_admin. The Treasurer had to be given the power to hand out
-- roles in order to confirm a payment, every head could read every member,
-- and nothing ever ended, so last year's board kept its keys.
--
-- From here a person holds a position (President, Treasurer, head of the
-- Voluntary Committee), it has an end date, and what it opens is written in
-- one table, `offices`. The website asks my_board() what to put in the menu
-- and one desk_ function for each screen. Each of those checks the position
-- again before it answers, so hiding a button is never what protects a row.
--
-- With that in place the tables themselves close: a signed-in browser reads
-- its own rows and nobody else's, whoever is signed in.
--
-- Needs 36. Run it just before the pull request that brings board.html is
-- merged: the four older board pages (dues, review, events, members) stop
-- working here and the new page takes over from them.
--
-- Safe to run more than once. Positions already recorded are left alone.
-- ---------------------------------------------------------------------------

begin;

-- ---------------------------------------------------------------------------
-- 1. Offices, and what each one opens
-- ---------------------------------------------------------------------------

create table if not exists public.offices (
  id            text primary key,
  name          text not null,
  of_committee  boolean not null default false,
  powers        text[] not null default '{}',
  outlasts_term boolean not null default false,
  sort_order    int not null default 0
);

comment on table public.offices is
  'What each board position opens. Changed here in the SQL Editor and nowhere else.';
comment on column public.offices.outlasts_term is
  'Somebody has to be able to hand over. These keep their access past the end '
  'date until a successor has started.';

--   people        every member's contact details
--   money         who has paid, and the totals
--   money_decide  confirm, refuse, reverse, remind
--   activities    publish an activity or send it back
--   committees    every committee's desk, not only their own
--   photos        the photograph archive and the Instagram queue
--   journal       Journal Club papers and members
--   idrp          run the International Dental Research Program
--   idrp_see      follow it without changing it
--   numbers       totals with no names in them
--   positions     give and end board positions
--   log           what the board did, and when
insert into public.offices (id, name, of_committee, powers, outlasts_term, sort_order) values
  ('president',         'President',                 false,
     '{people,money,money_decide,activities,committees,photos,journal,idrp,numbers,positions,log}', true, 1),
  ('vice_president',    'Vice-President',            false,
     '{people,money,activities,committees,photos,journal,idrp,numbers,positions,log}', true, 2),
  ('general_secretary', 'General Secretary',         false,
     '{people,money,activities,committees,photos,journal,idrp,numbers,positions,log}', true, 3),
  ('treasurer',         'Treasurer',                 false, '{people,money,money_decide,numbers}', false, 4),
  ('iads_delegate',     'Delegate to IADS',          false, '{idrp_see,numbers}', false, 5),
  ('head',              'Head',                      true,  '{}', false, 6),
  ('deputy_head',       'Deputy head',               true,  '{}', false, 7),
  ('research_officer',  'National Research Officer', false, '{journal,idrp}', false, 8),
  ('journal_organiser', 'Journal Club organizer',    false, '{journal}', false, 9),
  -- For anybody whose exact office could not be read from their address when
  -- this file first ran. It opens what they already had. Give them their real
  -- position on the Board page and end this one.
  ('executive',         'Executive Committee',       false,
     '{people,money,money_decide,activities,committees,photos,journal,idrp,numbers,positions,log}', true, 10)
on conflict (id) do update
  set name = excluded.name, of_committee = excluded.of_committee, powers = excluded.powers,
      outlasts_term = excluded.outlasts_term, sort_order = excluded.sort_order;

-- Three committees come with something extra, and each committee has its own
-- answers in the interests survey.
alter table public.committees add column if not exists head_powers   text[] not null default '{}';
alter table public.committees add column if not exists interest_keys text[] not null default '{}';

update public.committees c
   set head_powers = v.powers, interest_keys = v.keys
  from (values
    ('scientific',    '{journal,idrp}'::text[], '{research}'::text[]),
    ('fundraising',   '{}',                     '{fundraising}'),
    ('exchange',      '{}',                     '{exchange}'),
    ('training',      '{}',                     '{training}'),
    ('public_health', '{}',                     '{public_health}'),
    ('voluntary',     '{}',                     '{volunteering}'),
    ('activities',    '{}',                     '{events,conferences}'),
    ('editorial',     '{photos}',               '{content}'),
    ('social_media',  '{photos}',               '{content}')
  ) as v(id, powers, keys)
 where c.id = v.id;

-- ---------------------------------------------------------------------------
-- 2. Who holds what
-- ---------------------------------------------------------------------------

create table if not exists public.board_positions (
  id           uuid primary key default gen_random_uuid(),
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  office_id    text not null references public.offices(id),
  committee_id text references public.committees(id),
  starts_on    date not null,
  ends_on      date not null,
  given_by     uuid references public.profiles(id) on delete set null,
  given_at     timestamptz not null default now(),
  ended_by     uuid references public.profiles(id) on delete set null,
  ended_at     timestamptz,
  constraint board_positions_dates check (ends_on >= starts_on)
);
create index if not exists board_positions_person_idx on public.board_positions (profile_id);

-- One row. The date from which a position opens nothing without the second
-- step at sign-in. Empty means it is each person's own choice.
create table if not exists public.board_settings (
  only_row      boolean primary key default true check (only_row),
  two_step_from date
);
insert into public.board_settings (only_row) values (true) on conflict do nothing;

-- What the board did. No function changes or removes a line. It holds ids and
-- not names, so a deleted account leaves nothing personal behind in it.
create table if not exists public.board_log (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  actor_id     uuid,
  area         text not null,
  what         text not null,
  person_id    uuid,
  committee_id text,
  thing_id     text,
  detail       jsonb not null default '{}'
);
create index if not exists board_log_recent_idx on public.board_log (area, id desc);

-- Where an activity stands before it is on the website. Its own table because
-- `events` is readable by everybody, and a note to a head is not.
create table if not exists public.activity_reviews (
  event_id   uuid primary key references public.events(id) on delete cascade,
  state      text not null default 'draft' check (state in ('draft','waiting','returned','published')),
  note       text,
  sent_by    uuid references public.profiles(id) on delete set null,
  sent_at    timestamptz,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz
);

-- None of these five answers a browser directly. Everything goes through the
-- functions below.
alter table public.offices          enable row level security;
alter table public.board_positions  enable row level security;
alter table public.board_settings   enable row level security;
alter table public.board_log        enable row level security;
alter table public.activity_reviews enable row level security;
revoke all on public.offices, public.board_positions, public.board_settings,
              public.board_log, public.activity_reviews from anon, authenticated;

create or replace function public.note_in_log(
  p_area text, p_what text, p_person uuid default null, p_committee text default null,
  p_thing text default null, p_detail jsonb default '{}')
returns void
language sql security definer set search_path = public
as $$
  insert into public.board_log (actor_id, area, what, person_id, committee_id, thing_id, detail)
  values (auth.uid(), p_area, p_what, p_person, p_committee, p_thing, coalesce(p_detail, '{}'))
$$;
revoke all on function public.note_in_log(text, text, uuid, text, text, jsonb)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The same two questions as 36, answered from positions
-- ---------------------------------------------------------------------------

-- A stolen password opens an account. It does not open the board desk of
-- somebody who has set up the second step, because that also takes the code
-- on their phone.
create or replace function public.second_step_ok()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
      or (    not exists (select 1 from auth.mfa_factors f
                           where f.user_id = auth.uid() and f.status::text = 'verified')
          and not exists (select 1 from public.board_settings s
                           where s.two_step_from <= public.beirut_today()))
$$;

-- Positions that count today, for one person or for everybody (null).
create or replace function public.positions_today(p_person uuid default null)
returns setof public.board_positions
language sql stable security definer set search_path = public
as $$
  select b.*
    from public.board_positions b
    join public.offices  o on o.id = b.office_id
    join public.profiles p on p.id = b.profile_id and not p.archived
   where (p_person is null or b.profile_id = p_person)
     and b.ended_at is null
     and b.starts_on <= public.beirut_today()
     and (b.ends_on >= public.beirut_today()
          or (o.outlasts_term and not exists (
                select 1 from public.board_positions n
                  join public.profiles np on np.id = n.profile_id and not np.archived
                 where n.office_id = b.office_id and n.id <> b.id and n.ended_at is null
                   and n.starts_on <= public.beirut_today()
                   and n.ends_on   >= public.beirut_today())))
$$;

create or replace function public.has_power(p_power text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and public.second_step_ok() and exists (
    select 1 from public.positions_today(auth.uid()) b
      join public.offices o on o.id = b.office_id
      left join public.committees c on c.id = b.committee_id
     where p_power = any (o.powers || coalesce(c.head_powers, '{}')))
$$;

create or replace function public.leads(p_committee text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and p_committee is not null and public.second_step_ok() and exists (
    select 1 from public.positions_today(auth.uid()) b where b.committee_id = p_committee)
$$;

create or replace function public.is_committee_head()
returns boolean language sql stable security definer set search_path = public
as $$ select auth.uid() is not null and public.second_step_ok() and exists (
        select 1 from public.positions_today(auth.uid()) b where b.committee_id is not null) $$;

-- Either their own committee, or a position that looks after all nine.
create or replace function public.runs_committee(p_committee text)
returns boolean
language sql stable security definer set search_path = public
as $$ select public.leads(p_committee) or public.has_power('committees') $$;

-- The head and not the deputy. The LADS rules let each head choose a deputy,
-- and a deputy choosing the next one is not what they say.
create or replace function public.heads(p_committee text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and public.second_step_ok() and exists (
    select 1 from public.positions_today(auth.uid()) b
     where b.office_id = 'head' and b.committee_id = p_committee)
$$;

revoke all on function public.second_step_ok()        from public, anon;
revoke all on function public.positions_today(uuid)   from public, anon, authenticated;
revoke all on function public.heads(text)             from public, anon, authenticated;
revoke all on function public.runs_committee(text)    from public, anon;
grant execute on function public.second_step_ok()     to authenticated;
grant execute on function public.runs_committee(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Bringing today's board across
-- ---------------------------------------------------------------------------

-- A term is 1 September to 31 August. Access runs one month longer, so the
-- outgoing board can hand over. Somebody named from July on is next year's.
create or replace function public.term_end(p_from date)
returns date
language sql immutable
as $$ select make_date(extract(year from p_from)::int
                       + case when extract(month from p_from) >= 7 then 1 else 0 end, 9, 30) $$;

do $$
begin
  -- First run only. After that the Board page is where positions change, and
  -- a second run must not bring back one that has been ended.
  if exists (select 1 from public.board_positions) then return; end if;

  insert into public.board_positions (profile_id, office_id, committee_id, starts_on, ends_on)
  select p.id,
         case
           when p.role::text = 'committee_head'        then 'head'
           when seat.office is not null                then seat.office
           when p.role::text in ('admin', 'treasurer') then 'treasurer'
           else 'executive'
         end,
         case when p.role::text = 'committee_head' then p.committee_id end,
         public.beirut_today(), public.term_end(public.beirut_today())
    from public.profiles p
    -- Each officer signs in with the address of the office itself.
    left join (values ('president', 'president'), ('vicepresident', 'vice_president'),
                      ('secretary', 'general_secretary'), ('treasurer', 'treasurer'),
                      ('delegate', 'iads_delegate')) as seat(address, office)
      on lower(p.email) = seat.address || '@ladslb.org'
   where not p.archived
     and (p.role::text in ('admin', 'super_admin', 'treasurer', 'executive')
          or (p.role::text = 'committee_head' and p.committee_id is not null));

  insert into public.board_positions (profile_id, office_id, starts_on, ends_on)
  select l.profile_id,
         case when lower(p.email) = 'nro@ladslb.org' then 'research_officer' else 'journal_organiser' end,
         public.beirut_today(), public.term_end(public.beirut_today())
    from public.journal_leads l
    join public.profiles p on p.id = l.profile_id and not p.archived;
end $$;

comment on table public.journal_leads is
  'Not read by anything since 37. Journal Club organizers are board positions now.';

-- profiles.role stays filled in, because the payment email and older pages
-- still look at it. Nothing decides by it any more, and nobody types it in.
create or replace function public.sync_role(p_person uuid)
returns void
language sql security definer set search_path = public
as $$
  update public.profiles p
     set role = r.role
    from (select (case
            when bool_or('positions'    = any (o.powers)) then 'super_admin'
            when bool_or('money_decide' = any (o.powers)) then 'admin'
            when bool_or(b.committee_id is not null)      then 'committee_head'
            when bool_or(b.office_id = 'iads_delegate')   then 'executive'
            else 'member' end)::user_role as role
          from public.positions_today(p_person) b
          join public.offices o on o.id = b.office_id) r
   where p.id = p_person and p.role is distinct from r.role
$$;
revoke all on function public.sync_role(uuid) from public, anon, authenticated;

create or replace function public.position_changed()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.sync_role(coalesce(new.profile_id, old.profile_id));
  return null;
end $$;
revoke all on function public.position_changed() from public, anon, authenticated;

drop trigger if exists position_changed_trg on public.board_positions;
create trigger position_changed_trg after insert or update or delete on public.board_positions
  for each row execute function public.position_changed();

-- A date passing changes no row, so nothing would notice. This closes the
-- positions whose day has come. my_board() calls it whenever a board member
-- opens the page.
create or replace function public.close_ended_positions()
returns void
language plpgsql security definer set search_path = public
as $$
declare r record;
begin
  for r in
    select b.id, b.profile_id, b.ends_on from public.board_positions b
     where b.ended_at is null and b.ends_on < public.beirut_today()
       and b.id not in (select t.id from public.positions_today() t)
       for update
  loop
    update public.board_positions
       set ended_at = ((r.ends_on + 1)::timestamp at time zone 'Asia/Beirut') where id = r.id;
  end loop;
end $$;
revoke all on function public.close_ended_positions() from public, anon, authenticated;

select public.sync_role(b.profile_id) from public.board_positions b;
update public.profiles p set role = 'member'::user_role
 where p.role::text <> 'member'
   and not exists (select 1 from public.positions_today(p.id));

-- Answers to questions nobody asks any more.
drop function if exists public.is_exec();
drop function if exists public.is_staff();
drop function if exists public.handles_money();
drop function if exists public.my_role();
drop function if exists public.my_committee();
drop function if exists public.guard_role_changes();

-- ---------------------------------------------------------------------------
-- 5. The tables close: a browser reads its own rows
-- ---------------------------------------------------------------------------

drop policy if exists profiles_read         on public.profiles;
drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_read on public.profiles
  for select to authenticated using (id = (select auth.uid()));
drop function if exists public.in_my_committee_care(uuid);

create or replace function public.guard_profile()
returns trigger
language plpgsql set search_path = public
as $$
declare keep public.profiles%rowtype;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if old.id is distinct from auth.uid() then
    raise exception 'You can only change your own details';
  end if;
  -- Copies the old row and lets named columns through, so a column added next
  -- year is protected without anybody having to remember this function.
  keep := old;
  keep.full_name        := new.full_name;
  keep.phone            := new.phone;
  keep.university       := new.university;
  keep.university_other := new.university_other;
  keep.academic_year    := new.academic_year;
  keep.student_id       := new.student_id;
  keep.interests        := new.interests;
  keep.interest_details := new.interest_details;
  return keep;
end $$;

revoke update on public.profiles from authenticated;
grant update (full_name, phone, university, university_other, academic_year, student_id,
              interests, interest_details) on public.profiles to authenticated;

drop policy if exists memberships_read       on public.memberships;
drop policy if exists membership_events_read on public.membership_events;
create policy memberships_read on public.memberships
  for select to authenticated using (profile_id = (select auth.uid()));
create policy membership_events_read on public.membership_events
  for select to authenticated
  using (exists (select 1 from public.memberships m
                  where m.id = membership_events.membership_id and m.profile_id = (select auth.uid())));

drop policy if exists applications_read   on public.applications;
drop policy if exists applications_update on public.applications;
create policy applications_read on public.applications
  for select to authenticated using (profile_id = (select auth.uid()));
create policy applications_update on public.applications
  for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));
revoke update on public.applications from authenticated;
grant update (status, updated_at) on public.applications to authenticated;

drop policy if exists proposals_read   on public.proposals;
drop policy if exists proposals_update on public.proposals;
create policy proposals_read on public.proposals
  for select to authenticated using (profile_id = (select auth.uid()));
revoke update on public.proposals from authenticated;

drop policy if exists eventregs_read   on public.event_registrations;
drop policy if exists eventregs_update on public.event_registrations;
create policy eventregs_read on public.event_registrations
  for select to authenticated using (profile_id = (select auth.uid()));
create policy eventregs_update on public.event_registrations
  for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));
revoke update on public.event_registrations from authenticated;
grant update (cancelled) on public.event_registrations to authenticated;

-- Activities are written by the functions in section 8. The one thing a page
-- still sets by itself is the cover, from the photographs page.
drop policy if exists events_read   on public.events;
drop policy if exists events_write  on public.events;
drop policy if exists events_update on public.events;
create policy events_read on public.events
  for select to authenticated using (published);
create policy events_update on public.events
  for update to authenticated
  using ((select public.has_power('photos'))) with check ((select public.has_power('photos')));
revoke insert, update on public.events from authenticated;
grant update (image_url) on public.events to authenticated;

drop policy if exists journal_members_board_read on public.journal_members;
drop policy if exists journal_rsvps_board_read   on public.journal_rsvps;
drop policy if exists archive_admin_read         on public.registrations_archive;
revoke select on public.registrations_archive from authenticated;

-- ---------------------------------------------------------------------------
-- 6. Money
-- ---------------------------------------------------------------------------

create or replace function public.log_payment()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    -- The account is gone and its name with it. What it paid still has to add
    -- up in the Treasurer's books.
    if old.status::text = 'paid' then
      perform public.note_in_log('money', 'paid_account_deleted', null, null, null,
        jsonb_build_object('year', old.academic_year, 'usd', old.amount_usd,
                           'method', old.method, 'paid_on', old.paid_on));
    end if;
    return null;
  end if;
  if new.status is distinct from old.status and new.status::text in ('paid', 'rejected') then
    perform public.note_in_log('money',
      case when new.status::text = 'paid' then 'payment_confirmed'
           when old.status::text = 'paid' then 'payment_reversed'
           else 'payment_refused' end,
      new.profile_id, null, new.id::text,
      jsonb_build_object('year', new.academic_year, 'usd', new.amount_usd, 'method', new.method)
      || case when new.status::text = 'rejected' then jsonb_build_object('note', new.notes) else '{}' end);
  end if;
  return null;
end $$;
revoke all on function public.log_payment() from public, anon, authenticated;

drop trigger if exists log_payment_trg on public.memberships;
create trigger log_payment_trg after update or delete on public.memberships
  for each row execute function public.log_payment();

-- Confirming somebody who paid by hand and never sent anything. The Treasurer
-- says how it was paid, so the monthly totals by method are right.
create or replace function public.confirm_payment(p_id uuid, p_method text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare m public.memberships%rowtype;
begin
  m := public.payment_to_decide(p_id);
  if p_method is not null and p_method not in ('whish', 'Bank transfer', 'OMT', 'Cash') then
    raise exception 'This payment method is not valid';
  end if;
  if coalesce(m.method, p_method) is null then
    raise exception 'Please choose a payment method';
  end if;
  if m.method is null then
    update public.memberships set method = p_method where memberships.id = m.id;
  end if;
  perform public.approve_membership(m.id);
end $$;

-- Everybody still owing, the longest without a reminder first. Forty at a
-- time: the free email plan sends a hundred a day, and the other emails need
-- their share.
create or replace function public.remind_unpaid(p_year text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  sent int;
  waiting int;
begin
  if not public.has_power('money_decide') then
    raise exception 'Only the Treasurer can send reminders';
  end if;
  with owing as (
    select m.id from public.memberships m
      join auth.users u on u.id = m.profile_id and u.email_confirmed_at is not null
      join public.profiles p on p.id = m.profile_id and not p.archived
     where m.academic_year = p_year and m.status::text in ('unpaid', 'rejected')
       and (m.reminder_sent_at is null or m.reminder_sent_at < now() - interval '7 days')
     order by m.reminder_sent_at nulls first, m.created_at
     limit 40
       for update of m),
  done as (
    update public.memberships m
       set reminder_sent_at = now(), reminder_count = m.reminder_count + 1
      from owing where m.id = owing.id
    returning m.id)
  select count(*) into sent from done;

  select count(*) into waiting from public.memberships m
    join auth.users u on u.id = m.profile_id and u.email_confirmed_at is not null
    join public.profiles p on p.id = m.profile_id and not p.archived
   where m.academic_year = p_year and m.status::text in ('unpaid', 'rejected')
     and (m.reminder_sent_at is null or m.reminder_sent_at < now() - interval '7 days');

  if sent > 0 then
    perform public.note_in_log('money', 'reminders_sent', null, null, null,
      jsonb_build_object('year', p_year, 'count', sent));
  end if;
  return jsonb_build_object('sent', sent, 'left', waiting);
end $$;

create or replace function public.desk_money(p_year text default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  yr      text := coalesce(p_year, public.dues_year_of(public.beirut_today()));
  decides boolean := public.has_power('money_decide');
begin
  if not public.has_power('money') then
    raise exception 'Payments are visible to the Treasurer and the Executive Committee only';
  end if;
  return jsonb_build_object(
    'year', yr,
    'price', public.dues_amount(yr),
    'may_decide', decides,
    'years', (select coalesce(jsonb_agg(y order by y desc), '[]') from (
                select distinct m.academic_year as y from public.memberships m
                union select public.dues_year_of(public.beirut_today())) s),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', p.full_name, 'email', p.email, 'phone', p.phone,
        'university', coalesce(nullif(p.university, 'Other'), p.university_other, p.university),
        'class', p.academic_year,
        'status', case m.status::text when 'pending_verification' then 'pending'
                                      when 'waived' then 'paid' else m.status::text end,
        'method', m.method, 'usd', m.amount_usd, 'paid_on', m.paid_on, 'note', m.notes,
        'sent_at', (select max(h.created_at) from public.membership_events h
                     where h.membership_id = m.id and h.to_status::text like 'pending%'),
        'reminded_at', m.reminder_sent_at, 'reminders', m.reminder_count,
        -- Only the people who check it need the screenshot itself.
        'proof', case when decides then m.proof_path end,
        'has_proof', m.proof_path is not null,
        'mine', m.profile_id = auth.uid(),
        'by', (select v.full_name from public.profiles v where v.id = m.verified_by)
      ) order by p.full_name, m.id), '[]')
      from public.memberships m
      join public.profiles p on p.id = m.profile_id
      join auth.users u on u.id = p.id
     where m.academic_year = yr
       and (not p.archived or m.status::text in ('paid', 'waived'))
       -- An address nobody confirmed is not a member who owes us money.
       and (u.email_confirmed_at is not null or m.status::text <> 'unpaid')),
    'months', (select coalesce(jsonb_agg(to_jsonb(s) order by s.month, s.method), '[]') from (
        select to_char(m.paid_on, 'YYYY-MM') as month, coalesce(m.method, 'Not given') as method,
               count(*) as people, sum(m.amount_usd) as usd
          from public.memberships m
         where m.academic_year = yr and m.status::text = 'paid' and m.paid_on is not null
         group by 1, 2) s),
    'deleted', (select coalesce(jsonb_agg(l.detail || jsonb_build_object('at', l.at) order by l.id), '[]')
                  from public.board_log l
                 where l.what = 'paid_account_deleted' and l.detail->>'year' = yr));
end $$;

-- ---------------------------------------------------------------------------
-- 7. Applications and ideas
-- ---------------------------------------------------------------------------

create or replace function public.decide_application(p_id uuid, p_answer text, p_note text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare a public.applications%rowtype;
begin
  if p_answer not in ('under_review', 'accepted', 'rejected') then
    raise exception 'This answer is not valid';
  end if;
  a := public.application_to_decide(p_id);
  if p_answer = 'under_review' and a.status <> 'submitted'::application_status then
    raise exception 'This application is already under review';
  end if;
  update public.applications
     set status        = p_answer::application_status,
         reviewer_id   = auth.uid(),
         reviewer_note = coalesce(nullif(btrim(left(p_note, 1000)), ''), a.reviewer_note),
         decided_at    = case when p_answer = 'under_review' then null else now() end,
         updated_at    = now()
   where applications.id = a.id;

  if p_answer = 'accepted' and a.committee_id is not null then
    -- Belonging to a committee. Leading one is a position, and is not
    -- something an application can give.
    update public.profiles set committee_id = a.committee_id where profiles.id = a.profile_id;
  elsif p_answer = 'rejected' and a.status = 'accepted'::application_status then
    update public.profiles set committee_id = null
     where profiles.id = a.profile_id and committee_id = a.committee_id;
  end if;
  if p_answer <> 'under_review' then
    perform public.note_in_log('committees',
      case p_answer when 'accepted' then 'application_accepted' else 'application_refused' end,
      a.profile_id, a.committee_id, a.id::text, jsonb_build_object('kind', a.kind, 'cycle', a.cycle));
  end if;
end $$;

create or replace function public.accept_application(app_id uuid)
returns void language sql security definer set search_path = public
as $$ select public.decide_application(app_id, 'accepted') $$;

create or replace function public.reject_application(app_id uuid, note text default null)
returns void language sql security definer set search_path = public
as $$ select public.decide_application(app_id, 'rejected', note) $$;

-- Somebody who has stopped coming. They keep their account and their
-- membership, and may apply again.
create or replace function public.leave_team(p_person uuid, p_committee text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.runs_committee(p_committee) then
    raise exception 'This team belongs to another committee';
  end if;
  if exists (select 1 from public.positions_today(p_person) b where b.committee_id = p_committee) then
    raise exception 'This person holds a position in the committee. Please end it first.';
  end if;
  update public.profiles set committee_id = null where profiles.id = p_person and committee_id = p_committee;
  if not found then raise exception 'This person is not in the team'; end if;
  perform public.note_in_log('committees', 'team_left', p_person, p_committee);
end $$;

create or replace function public.decide_idea(p_id uuid, p_answer text, p_note text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare i public.proposals%rowtype;
begin
  if p_answer not in ('under_review', 'approved', 'declined', 'implemented') then
    raise exception 'This answer is not valid';
  end if;
  select * into i from public.proposals where proposals.id = p_id for update;
  if not found then raise exception 'Idea not found'; end if;
  if not public.runs_committee(i.committee_id) then
    raise exception 'You do not have access to this idea';
  end if;
  if i.profile_id = auth.uid() then
    raise exception 'You cannot answer your own idea';
  end if;
  update public.proposals
     set status        = p_answer::proposal_status,
         reviewer_id   = auth.uid(),
         reviewer_note = coalesce(nullif(btrim(left(p_note, 1000)), ''), i.reviewer_note),
         decided_at    = case when p_answer = 'under_review' then null else now() end
   where proposals.id = i.id;
  if p_answer <> 'under_review' then
    perform public.note_in_log('committees', 'idea_' || p_answer, i.profile_id, i.committee_id,
      i.id::text, jsonb_build_object('title', i.title));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Activities: a head writes, the President publishes
-- ---------------------------------------------------------------------------

create or replace function public.activity_to_change(p_id uuid)
returns public.events
language plpgsql security definer set search_path = public
as $$
declare e public.events%rowtype;
begin
  select * into e from public.events where events.id = p_id for update;
  if not found then raise exception 'Activity not found'; end if;
  if not public.runs_committee(e.committee_id) then
    raise exception 'You can only change the activities of your own committee';
  end if;
  return e;
end $$;
revoke all on function public.activity_to_change(uuid) from public, anon, authenticated;

create or replace function public.save_activity(p jsonb)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v    public.events%rowtype;
  e    public.events%rowtype;
  diff jsonb;
begin
  v.id                  := nullif(p->>'id', '')::uuid;
  v.title               := btrim(p->>'title');
  v.summary             := nullif(btrim(p->>'summary'), '');
  v.committee_id        := nullif(p->>'committee_id', '');
  v.category            := nullif(p->>'category', '');
  v.starts_at           := nullif(p->>'starts_at', '')::timestamptz;
  v.ends_at             := nullif(p->>'ends_at', '')::timestamptz;
  v.location            := nullif(btrim(p->>'location'), '');
  v.capacity            := nullif(p->>'capacity', '')::int;
  v.registration_opens  := nullif(p->>'registration_opens', '')::timestamptz;
  v.registration_closes := nullif(p->>'registration_closes', '')::timestamptz;
  v.members_only        := coalesce((p->>'members_only')::boolean, true);

  if coalesce(length(v.title), 0) not between 3 and 160 then
    raise exception 'Please give the activity a name';
  end if;
  if v.starts_at is null then raise exception 'Please set a start date and time'; end if;
  if v.ends_at < v.starts_at then raise exception 'The end must be after the start'; end if;
  if v.capacity < 1 then raise exception 'The capacity must be at least 1, or left empty'; end if;
  if v.registration_closes > v.starts_at then
    raise exception 'Registration has to close before the activity starts';
  end if;
  if length(v.summary) > 4000 or length(v.location) > 300 then
    raise exception 'This text is too long';
  end if;

  if v.id is null then
    if not public.runs_committee(v.committee_id) then
      raise exception 'You can only add activities for your own committee';
    end if;
    insert into public.events (title, summary, committee_id, category, starts_at, ends_at, location,
                               capacity, registration_opens, registration_closes, members_only,
                               published, created_by)
    values (v.title, v.summary, v.committee_id, v.category, v.starts_at, v.ends_at, v.location,
            v.capacity, v.registration_opens, v.registration_closes, v.members_only, false, auth.uid())
    returning events.id into v.id;
    insert into public.activity_reviews (event_id, state) values (v.id, 'draft');
    return v.id;
  end if;

  e := public.activity_to_change(v.id);
  if v.committee_id is distinct from e.committee_id and not public.has_power('committees') then
    raise exception 'Only the Executive Committee can move an activity to another committee';
  end if;

  update public.events x
     set title = v.title, summary = v.summary, committee_id = v.committee_id, category = v.category,
         starts_at = v.starts_at, ends_at = v.ends_at, location = v.location, capacity = v.capacity,
         registration_opens = v.registration_opens, registration_closes = v.registration_closes,
         members_only = v.members_only
   where x.id = e.id;

  -- A room or an hour changes the day before, and waiting for an approval then
  -- would leave the website wrong. So a head may change what is already
  -- published, and the people who approved it can see exactly what moved.
  if e.published then
    select jsonb_object_agg(a.key, jsonb_build_array(b.value, a.value)) into diff
      from jsonb_each(to_jsonb(v)) a join jsonb_each(to_jsonb(e)) b using (key)
     where a.key in ('title', 'committee_id', 'starts_at', 'ends_at', 'location', 'capacity', 'members_only')
       and a.value is distinct from b.value;
    if diff is not null then
      perform public.note_in_log('activities', 'activity_changed', null, v.committee_id, e.id::text,
        jsonb_build_object('title', v.title, 'changes', diff));
    end if;
  end if;
  return e.id;
end $$;

create or replace function public.send_activity(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.events%rowtype;
begin
  e := public.activity_to_change(p_id);
  if e.published then raise exception 'This activity is already published'; end if;
  insert into public.activity_reviews (event_id, state, sent_by, sent_at)
  values (e.id, 'waiting', auth.uid(), now())
  on conflict (event_id) do update
    set state = 'waiting', sent_by = auth.uid(), sent_at = now(), note = null;
  perform public.note_in_log('activities', 'activity_sent', null, e.committee_id, e.id::text,
    jsonb_build_object('title', e.title));
end $$;

create or replace function public.decide_activity(p_id uuid, p_publish boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.events%rowtype;
begin
  if not public.has_power('activities') then
    raise exception 'Only the President, the Vice-President or the General Secretary can publish activities';
  end if;
  select * into e from public.events where events.id = p_id for update;
  if not found then raise exception 'Activity not found'; end if;
  if e.published then raise exception 'This activity is already published'; end if;
  if not p_publish and nullif(btrim(p_note), '') is null then
    raise exception 'Please write what should change. The head of committee will see it.';
  end if;
  if p_publish then
    update public.events set published = true where events.id = e.id;
  end if;
  insert into public.activity_reviews (event_id, state, note, decided_by, decided_at)
  values (e.id, case when p_publish then 'published' else 'returned' end,
          nullif(btrim(left(p_note, 1000)), ''), auth.uid(), now())
  on conflict (event_id) do update
    set state = excluded.state, note = excluded.note, decided_by = excluded.decided_by,
        decided_at = excluded.decided_at;
  perform public.note_in_log('activities',
    case when p_publish then 'activity_published' else 'activity_returned' end,
    null, e.committee_id, e.id::text, jsonb_build_object('title', e.title));
end $$;

create or replace function public.take_down_activity(p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.events%rowtype;
begin
  e := public.activity_to_change(p_id);
  if not e.published then raise exception 'This activity is not published'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Please give a reason'; end if;
  update public.events set published = false where events.id = e.id;
  insert into public.activity_reviews (event_id, state, note, decided_by, decided_at)
  values (e.id, 'draft', btrim(left(p_reason, 1000)), auth.uid(), now())
  on conflict (event_id) do update
    set state = 'draft', note = excluded.note, decided_by = excluded.decided_by, decided_at = now();
  perform public.note_in_log('activities', 'activity_taken_down', null, e.committee_id, e.id::text,
    jsonb_build_object('title', e.title, 'note', btrim(left(p_reason, 1000))));
end $$;

create or replace function public.drop_draft(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare e public.events%rowtype;
begin
  e := public.activity_to_change(p_id);
  if e.published
     or exists (select 1 from public.event_registrations r where r.event_id = e.id)
     or exists (select 1 from public.event_media g where g.event_id = e.id) then
    raise exception 'Only a draft without registrations can be deleted';
  end if;
  delete from public.events where events.id = e.id;
end $$;

create or replace function public.mark_attendance(p_registration uuid, p_there boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r public.event_registrations%rowtype;
  e public.events%rowtype;
begin
  select * into r from public.event_registrations where event_registrations.id = p_registration for update;
  if not found then raise exception 'Registration not found'; end if;
  select * into e from public.events where events.id = r.event_id;
  if not public.runs_committee(e.committee_id) then
    raise exception 'Only the committee that organized this activity can record attendance';
  end if;
  if r.cancelled then raise exception 'This registration was cancelled'; end if;
  if (e.starts_at at time zone 'Asia/Beirut')::date > public.beirut_today() then
    raise exception 'Attendance can be recorded from the day of the activity';
  end if;
  update public.event_registrations set attended = p_there where event_registrations.id = r.id;
end $$;

-- One activity as a line in a list. Used by every desk that shows one.
create or replace function public.activity_line(e public.events)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', e.id, 'title', e.title, 'committee', e.committee_id, 'starts_at', e.starts_at,
    'ends_at', e.ends_at, 'location', e.location, 'capacity', e.capacity,
    'members_only', e.members_only, 'slug', e.slug,
    'state', case when e.published then 'published' else coalesce(r.state, 'draft') end,
    'note', r.note, 'sent_at', r.sent_at,
    'sent_by', (select p.full_name from public.profiles p where p.id = r.sent_by),
    'going',  (select count(*) from public.event_registrations g where g.event_id = e.id and not g.cancelled),
    'marked', (select count(*) from public.event_registrations g where g.event_id = e.id and not g.cancelled and g.attended is not null),
    'came',   (select count(*) from public.event_registrations g where g.event_id = e.id and g.attended))
  from (select 1) one left join public.activity_reviews r on r.event_id = e.id
$$;
revoke all on function public.activity_line(public.events) from public, anon, authenticated;

create or replace function public.desk_activity(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare e public.events%rowtype;
begin
  select * into e from public.events where events.id = p_id;
  if not found then raise exception 'Activity not found'; end if;
  if not public.runs_committee(e.committee_id) then
    raise exception 'This activity belongs to another committee';
  end if;
  return public.activity_line(e) || jsonb_build_object(
    'summary', e.summary, 'category', e.category,
    'registration_opens', e.registration_opens, 'registration_closes', e.registration_closes,
    'may_publish', public.has_power('activities'),
    'attendance_open', (e.starts_at at time zone 'Asia/Beirut')::date <= public.beirut_today(),
    'people', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', p.full_name, 'email', p.email, 'phone', p.phone,
        'university', coalesce(nullif(p.university, 'Other'), p.university_other, p.university),
        'class', p.academic_year, 'attended', r.attended, 'at', r.registered_at) order by p.full_name), '[]')
      from public.event_registrations r join public.profiles p on p.id = r.profile_id
     where r.event_id = e.id and not r.cancelled));
end $$;

-- ---------------------------------------------------------------------------
-- 9. The desks
-- ---------------------------------------------------------------------------

-- What waits for a head on their own committee.
create or replace function public.committee_waiting(p_committee text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'applications', (select count(*) from public.applications a
                      where a.committee_id = p_committee and a.profile_id <> auth.uid()
                        and a.status::text in ('submitted', 'under_review')),
    'ideas',        (select count(*) from public.proposals i
                      where i.committee_id = p_committee and i.profile_id <> auth.uid()
                        and i.status::text in ('submitted', 'under_review')),
    'returned',     (select count(*) from public.events e
                       join public.activity_reviews r on r.event_id = e.id
                      where e.committee_id = p_committee and not e.published and r.state = 'returned'),
    'attendance',   (select count(*) from public.events e
                      where e.committee_id = p_committee and e.published
                        and e.starts_at between now() - interval '45 days' and now()
                        and exists (select 1 from public.event_registrations g
                                     where g.event_id = e.id and not g.cancelled)
                        and not exists (select 1 from public.event_registrations g
                                         where g.event_id = e.id and g.attended is not null)))
$$;
revoke all on function public.committee_waiting(text) from public, anon, authenticated;

create or replace function public.desk_committee(p_committee text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare c public.committees%rowtype;
begin
  if not public.runs_committee(p_committee) then
    raise exception 'You do not have access to this committee';
  end if;
  select * into c from public.committees where committees.id = p_committee;
  if not found then raise exception 'Committee not found'; end if;

  return jsonb_build_object(
    'id', c.id, 'name', c.name, 'waiting', public.committee_waiting(c.id),
    'mine', public.leads(c.id),
    'may_publish', public.has_power('activities'),
    'heads', (select coalesce(jsonb_agg(jsonb_build_object('name', p.full_name, 'office', o.name)
                               order by o.sort_order, p.full_name), '[]')
                from public.positions_today() b join public.offices o on o.id = b.office_id
                join public.profiles p on p.id = b.profile_id where b.committee_id = c.id),
    'applications', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id, 'kind', a.kind, 'cycle', a.cycle, 'status', a.status, 'at', a.created_at,
        'decided_at', a.decided_at, 'why', a.motivation, 'experience', a.answers->>'experience',
        'note', a.reviewer_note, 'mine', a.profile_id = auth.uid(), 'person', p.id,
        'name', p.full_name, 'email', p.email, 'phone', p.phone,
        'university', coalesce(nullif(p.university, 'Other'), p.university_other, p.university),
        'class', p.academic_year,
        -- Whether they are a paid-up member, and nothing about the payment.
        'member', public.dues_paid(p.id)) order by a.created_at desc), '[]')
      from public.applications a join public.profiles p on p.id = a.profile_id
     where a.committee_id = c.id and a.status::text <> 'withdrawn'
       and (a.status::text in ('submitted', 'under_review') or a.created_at > now() - interval '1 year')),
    'ideas', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'title', i.title, 'summary', i.summary, 'needs', i.needs, 'status', i.status,
        'at', i.created_at, 'note', i.reviewer_note, 'mine', i.profile_id = auth.uid(),
        'name', p.full_name, 'email', p.email,
        'university', coalesce(nullif(p.university, 'Other'), p.university_other, p.university)
        ) order by i.created_at desc), '[]')
      from public.proposals i join public.profiles p on p.id = i.profile_id
     where i.committee_id = c.id
       and (i.status::text in ('submitted', 'under_review') or i.created_at > now() - interval '1 year')),
    'activities', (select coalesce(jsonb_agg(public.activity_line(e) order by e.starts_at desc), '[]')
      from public.events e
     where e.committee_id = c.id and (not e.published or e.starts_at > now() - interval '1 year')),
    'may_deputy', public.heads(c.id) or public.has_power('positions'),
    'team', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'email', p.email, 'phone', p.phone,
        'university', coalesce(nullif(p.university, 'Other'), p.university_other, p.university),
        'class', p.academic_year, 'member', public.dues_paid(p.id), 'mine', p.id = auth.uid(),
        'head', exists (select 1 from public.positions_today(p.id) b
                         where b.office_id = 'head' and b.committee_id = c.id),
        'deputy', (select b.id from public.positions_today(p.id) b
                    where b.office_id = 'deputy_head' and b.committee_id = c.id limit 1)
        ) order by p.full_name), '[]')
      from public.profiles p where p.committee_id = c.id and not p.archived),
    -- Members who ticked this committee's subject in the interests survey,
    -- with their answers about it and none about any other.
    'interested', (select coalesce(jsonb_agg(jsonb_build_object(
        'name', p.full_name, 'email', p.email, 'phone', p.phone,
        'university', coalesce(nullif(p.university, 'Other'), p.university_other, p.university),
        'class', p.academic_year, 'member', public.dues_paid(p.id),
        'in_team', p.committee_id is not distinct from c.id,
        'answers', (select coalesce(jsonb_object_agg(d.key, d.value), '{}')
                      from jsonb_each(coalesce(p.interest_details, '{}')) d
                     where d.key = any (c.interest_keys))) order by p.full_name), '[]')
      from public.profiles p join auth.users u on u.id = p.id and u.email_confirmed_at is not null
     where p.interests && c.interest_keys and not p.archived));
end $$;

-- The nine at a glance, for the people who look after all of them, and the
-- activities that belong to none of the nine, such as the general assembly.
create or replace function public.desk_committees()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_power('committees') then
    raise exception 'This page is for the Executive Committee only';
  end if;
  return jsonb_build_object(
    'general', (select coalesce(jsonb_agg(public.activity_line(e) order by e.starts_at desc), '[]')
      from public.events e
     where e.committee_id is null and (not e.published or e.starts_at > now() - interval '1 year')),
    'committees', (select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'waiting', public.committee_waiting(c.id),
      -- Two weeks without an answer is when a student stops expecting one.
      'late', (select count(*) from public.applications a
                where a.committee_id = c.id and a.status::text in ('submitted', 'under_review')
                  and a.created_at < now() - interval '14 days')
            + (select count(*) from public.proposals i
                where i.committee_id = c.id and i.status::text in ('submitted', 'under_review')
                  and i.created_at < now() - interval '14 days'),
      'heads', (select coalesce(jsonb_agg(p.full_name order by p.full_name), '[]')
                  from public.positions_today() b join public.profiles p on p.id = b.profile_id
                 where b.committee_id = c.id and b.office_id = 'head'),
      'team', (select count(*) from public.profiles p where p.committee_id = c.id and not p.archived),
      'this_term', (select count(*) from public.events e
                     where e.committee_id = c.id and e.published and e.starts_at <= now()
                       and e.starts_at >= make_date(split_part(public.academic_year_of(public.beirut_today()), '/', 1)::int, 9, 1)),
      'next', (select jsonb_build_object('title', e.title, 'starts_at', e.starts_at)
                 from public.events e where e.committee_id = c.id and e.published and e.starts_at > now()
                order by e.starts_at limit 1)) order by c.sort_order)
    from public.committees c));
end $$;

create or replace function public.desk_approvals()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_power('activities') then
    raise exception 'This page is for the President, the Vice-President and the General Secretary only';
  end if;
  return jsonb_build_object(
    'activities', (select coalesce(jsonb_agg(public.activity_line(e) || jsonb_build_object('summary', e.summary)
                                   order by r.sent_at), '[]')
      from public.events e join public.activity_reviews r on r.event_id = e.id
     where not e.published and r.state = 'waiting'),
    'ideas', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'title', i.title, 'summary', i.summary, 'needs', i.needs, 'status', i.status,
        'at', i.created_at, 'note', i.reviewer_note, 'mine', i.profile_id = auth.uid(),
        'name', p.full_name, 'email', p.email) order by i.created_at), '[]')
      from public.proposals i join public.profiles p on p.id = i.profile_id
     where i.committee_id is null
       and (i.status::text in ('submitted', 'under_review')
            or (i.status::text = 'approved' and i.created_at > now() - interval '1 year'))),
    'changed', (select coalesce(jsonb_agg(jsonb_build_object(
        'at', l.at, 'committee', l.committee_id, 'title', l.detail->>'title', 'changes', l.detail->'changes',
        'by', (select p.full_name from public.profiles p where p.id = l.actor_id)) order by l.id desc), '[]')
      from public.board_log l
     where l.area = 'activities' and l.what = 'activity_changed'
       and l.at > now() - interval '14 days' and l.actor_id is distinct from auth.uid()));
end $$;

create or replace function public.desk_people()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare yr text := public.dues_year_of(public.beirut_today());
begin
  if not public.has_power('people') then
    raise exception 'The member list is for the Executive Committee only';
  end if;
  return jsonb_build_object('year', yr, 'people', (
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'email', p.email, 'phone', p.phone,
        'university', coalesce(nullif(p.university, 'Other'), p.university_other, p.university),
        'class', p.academic_year, 'committee', p.committee_id, 'joined', p.created_at,
        'confirmed', u.email_confirmed_at is not null,
        'dues', coalesce((select case m.status::text when 'pending_verification' then 'pending'
                                                     when 'waived' then 'paid' else m.status::text end
                            from public.memberships m
                           where m.profile_id = p.id and m.academic_year = yr), 'unpaid'),
        'positions', (select coalesce(jsonb_agg(o.name || coalesce(', ' || c.name, '')), '[]')
                        from public.positions_today(p.id) b join public.offices o on o.id = b.office_id
                        left join public.committees c on c.id = b.committee_id),
        'student_id', case when public.has_power('positions') then p.student_id end
      ) order by p.full_name, p.id), '[]')
    from public.profiles p join auth.users u on u.id = p.id
   where not p.archived));
end $$;

-- Totals with no names in them, for reports to IADS and the general assembly.
create or replace function public.desk_numbers()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  yr    text := public.dues_year_of(public.beirut_today());
  since date := make_date(split_part(public.academic_year_of(public.beirut_today()), '/', 1)::int, 9, 1);
begin
  if not public.has_power('numbers') then
    raise exception 'This page is for the Executive Committee only';
  end if;
  return jsonb_build_object(
    'year', yr, 'since', since,
    'faculties', (select coalesce(jsonb_agg(to_jsonb(s) order by s.accounts desc), '[]') from (
        select coalesce(p.university, 'Not given') as name, count(*) as accounts,
               count(*) filter (where public.dues_paid(p.id)) as paid
          from public.profiles p join auth.users u on u.id = p.id and u.email_confirmed_at is not null
         where not p.archived group by 1) s),
    'classes', (select coalesce(jsonb_agg(to_jsonb(s) order by s.name), '[]') from (
        select coalesce(p.academic_year, 'Not given') as name, count(*) as accounts,
               count(*) filter (where public.dues_paid(p.id)) as paid
          from public.profiles p join auth.users u on u.id = p.id and u.email_confirmed_at is not null
         where not p.archived group by 1) s),
    'activities', (select coalesce(jsonb_agg(to_jsonb(s) order by s.held desc), '[]') from (
        select c.name, count(*) as held,
               coalesce(sum((select count(*) from public.event_registrations g
                              where g.event_id = e.id and g.attended)), 0) as came
          from public.events e join public.committees c on c.id = e.committee_id
         where e.published and e.starts_at >= since and e.starts_at <= now() group by c.name) s),
    'coming', (select count(*) from public.events e where e.published and e.starts_at > now()));
end $$;

-- ---------------------------------------------------------------------------
-- 10. Giving and ending positions
-- ---------------------------------------------------------------------------

create or replace function public.give_position(
  p_person uuid, p_office text, p_committee text default null,
  p_starts date default null, p_ends date default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  o     public.offices%rowtype;
  first date := coalesce(p_starts, public.beirut_today());
  last  date;
  made  uuid;
  own_deputy boolean := false;
begin
  if not public.has_power('positions') then
    -- A head names their own deputy: from their own team, from today, and for
    -- no longer than they are head themselves.
    own_deputy := p_office = 'deputy_head' and public.heads(p_committee);
    if not own_deputy then
      raise exception 'Only the President, the Vice-President or the General Secretary can assign positions';
    end if;
    if not exists (select 1 from public.profiles p where p.id = p_person and p.committee_id = p_committee) then
      raise exception 'A deputy head has to be a member of your team. Please accept their application first.';
    end if;
    first := public.beirut_today();
  end if;
  if p_person = auth.uid() then
    raise exception 'You cannot assign a position to yourself. Please ask another Executive Committee member.';
  end if;
  select * into o from public.offices where offices.id = p_office;
  if not found or o.id = 'executive' then
    raise exception 'Please choose a position';
  end if;
  if o.of_committee and not exists (select 1 from public.committees c where c.id = p_committee) then
    raise exception 'Please choose a committee';
  end if;
  if not exists (select 1 from public.profiles p join auth.users u on u.id = p.id
                  where p.id = p_person and not p.archived and u.email_confirmed_at is not null) then
    raise exception 'This person needs a LADS account with a confirmed email address first';
  end if;
  last := coalesce(p_ends, public.term_end(first));
  if own_deputy then
    select max(b.ends_on) into last from public.positions_today(auth.uid()) b
     where b.office_id = 'head' and b.committee_id = p_committee;
  end if;
  if first < public.beirut_today() - 31 or last < first or last > first + 460 then
    raise exception 'The dates must be within one term';
  end if;
  if exists (select 1 from public.board_positions b
              where b.profile_id = p_person and b.office_id = o.id and b.ended_at is null
                and b.committee_id is not distinct from case when o.of_committee then p_committee end
                and b.ends_on >= first) then
    raise exception 'This person already holds this position';
  end if;
  insert into public.board_positions (profile_id, office_id, committee_id, starts_on, ends_on, given_by)
  values (p_person, o.id, case when o.of_committee then p_committee end, first, last, auth.uid())
  returning board_positions.id into made;
  if o.of_committee then
    update public.profiles set committee_id = p_committee
     where profiles.id = p_person and committee_id is null;
  end if;
  perform public.note_in_log('positions', 'position_given', p_person,
    case when o.of_committee then p_committee end, made::text,
    jsonb_build_object('office', o.id, 'from', first, 'until', last));
  return made;
end $$;

create or replace function public.end_position(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare b public.board_positions%rowtype;
begin
  select * into b from public.board_positions where board_positions.id = p_id for update;
  if not (public.has_power('positions') or (b.office_id = 'deputy_head' and public.heads(b.committee_id))) then
    raise exception 'Only the President, the Vice-President or the General Secretary can end positions';
  end if;
  if not found or b.ended_at is not null then
    raise exception 'This position has already ended';
  end if;
  -- This is also what keeps one person able to give positions: whoever ends
  -- everybody else is the one left.
  if b.profile_id = auth.uid() then
    raise exception 'You cannot end your own position. Please ask another Executive Committee member.';
  end if;
  update public.board_positions set ended_at = now(), ended_by = auth.uid() where board_positions.id = b.id;
  perform public.note_in_log('positions', 'position_ended', b.profile_id, b.committee_id, b.id::text,
    jsonb_build_object('office', b.office_id));
end $$;

create or replace function public.renew_position(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  b    public.board_positions%rowtype;
  last date;
begin
  if not public.has_power('positions') then
    raise exception 'Only the President, the Vice-President or the General Secretary can renew positions';
  end if;
  select * into b from public.board_positions where board_positions.id = p_id for update;
  if not found then raise exception 'Position not found'; end if;
  if b.profile_id = auth.uid() then
    raise exception 'You cannot renew your own position. Please ask another Executive Committee member.';
  end if;
  if b.ends_on > public.beirut_today() + 100 then
    raise exception 'This position cannot be renewed yet, because most of its term is left';
  end if;
  last := public.term_end(greatest(b.ends_on, public.beirut_today()) );
  update public.board_positions set ends_on = last, ended_at = null, ended_by = null
   where board_positions.id = b.id;
  perform public.note_in_log('positions', 'position_renewed', b.profile_id, b.committee_id, b.id::text,
    jsonb_build_object('office', b.office_id, 'until', last));
end $$;

create or replace function public.desk_positions()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_power('positions') then
    raise exception 'This page is for the President, the Vice-President and the General Secretary only';
  end if;
  return jsonb_build_object(
    'today', public.beirut_today(),
    'term_end', public.term_end(public.beirut_today()),
    'two_step_from', (select s.two_step_from from public.board_settings s),
    'offices', (select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'of_committee', o.of_committee)
                                 order by o.sort_order) from public.offices o where o.id <> 'executive'),
    'committees', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.sort_order)
                     from public.committees c),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'person', p.id, 'name', p.full_name, 'email', p.email,
        'office', b.office_id, 'title', o.name, 'committee', b.committee_id,
        'starts_on', b.starts_on, 'ends_on', b.ends_on, 'mine', b.profile_id = auth.uid(),
        'live', b.id in (select t.id from public.positions_today() t),
        'lapsed', b.ended_at is not null,
        'second_step', exists (select 1 from auth.mfa_factors f
                                where f.user_id = p.id and f.status::text = 'verified'),
        'last_seen', (select u.last_sign_in_at from auth.users u where u.id = p.id)
      ) order by o.sort_order, c.sort_order, p.full_name), '[]')
      from public.board_positions b
      join public.offices o on o.id = b.office_id
      join public.profiles p on p.id = b.profile_id
      left join public.committees c on c.id = b.committee_id
     -- Ended by its date in the last two months and by nobody's decision: shown,
     -- so that it can be renewed.
     where b.ended_at is null
        or (b.ended_by is null and b.ended_at > now() - interval '60 days')),
    'members', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'email', p.email,
        'university', coalesce(nullif(p.university, 'Other'), p.university_other, p.university),
        'member', public.dues_paid(p.id)) order by p.full_name), '[]')
      from public.profiles p join auth.users u on u.id = p.id and u.email_confirmed_at is not null
     where not p.archived and p.id <> auth.uid()));
end $$;

-- ---------------------------------------------------------------------------
-- 11. The second step at sign-in
-- ---------------------------------------------------------------------------

-- Whoever switches it on has to be using it already, so it can never lock out
-- the one person who could switch it off.
create or replace function public.require_second_step(p_from date)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.has_power('positions') then
    raise exception 'Only the President, the Vice-President or the General Secretary can change this';
  end if;
  if coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' then
    raise exception 'Please set up your own two-step sign-in first';
  end if;
  update public.board_settings set two_step_from = p_from where only_row;
  perform public.note_in_log('security', 'second_step_required', null, null, null,
    jsonb_build_object('from', p_from));
end $$;

-- A lost phone. It takes somebody else from the Executive Committee, signed in
-- with their own second step.
create or replace function public.reset_second_step(p_person uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.has_power('positions') then
    raise exception 'Only the President, the Vice-President or the General Secretary can reset this';
  end if;
  if p_person = auth.uid() then
    raise exception 'Another Executive Committee member has to reset yours';
  end if;
  if coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' then
    raise exception 'Please set up your own two-step sign-in first';
  end if;
  begin
    delete from auth.mfa_factors f where f.user_id = p_person;
  exception when insufficient_privilege then
    raise exception 'This could not be reset from here. In Supabase, please open Authentication, then Users, and remove it there.';
  end;
  perform public.note_in_log('security', 'second_step_reset', p_person);
end $$;

-- ---------------------------------------------------------------------------
-- 12. The log
-- ---------------------------------------------------------------------------

create or replace function public.desk_log(p_area text default null, p_before bigint default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare everything boolean := public.has_power('log');
begin
  if not everything and not public.has_power('money') then
    raise exception 'The log is for the Executive Committee only';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id, 'at', l.at, 'area', l.area, 'what', l.what, 'committee', l.committee_id, 'detail', l.detail,
      'by',     (select p.full_name from public.profiles p where p.id = l.actor_id),
      'by_sql', l.actor_id is null,
      'person', (select p.full_name from public.profiles p where p.id = l.person_id)) order by l.id desc), '[]')
    from (select * from public.board_log x
           where (p_area is null or x.area = p_area)
             and (everything or x.area = 'money')
             and (p_before is null or x.id < p_before)
           order by x.id desc limit 60) l);
end $$;

-- A list that leaves the website as a file is the one copy we no longer look
-- after, so it is worth a line.
create or replace function public.note_download(p_list text, p_rows int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.positions_today(auth.uid())) or not public.second_step_ok() then
    raise exception 'Board members only';
  end if;
  perform public.note_in_log('people', 'list_downloaded', null, null, null,
    jsonb_build_object('list', left(p_list, 80), 'rows', greatest(0, p_rows)));
end $$;

-- ---------------------------------------------------------------------------
-- 13. The menu
-- ---------------------------------------------------------------------------

-- Everything the page needs to draw itself: who this is, which desks open for
-- them, and how many things wait on each. `waiting` only ever counts what this
-- person can deal with, so an empty menu really does mean nothing to do.
create or replace function public.my_board()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  me     uuid := auth.uid();
  yr     text := public.dues_year_of(public.beirut_today());
  menu   jsonb := '[]';
  mine   jsonb;
  mine_too jsonb;
  has2   boolean;
  c      record;
  n      int;
begin
  if me is null then raise exception 'Please sign in first'; end if;
  perform public.close_ended_positions();

  select coalesce(jsonb_agg(jsonb_build_object(
           'office', b.office_id, 'title', o.name, 'committee', b.committee_id, 'committee_name', k.name,
           'ends_on', b.ends_on) order by o.sort_order, k.sort_order), '[]') into mine
    from public.positions_today(me) b join public.offices o on o.id = b.office_id
    left join public.committees k on k.id = b.committee_id;

  has2 := exists (select 1 from auth.mfa_factors f where f.user_id = me and f.status::text = 'verified');

  if public.has_power('money') then
    if public.has_power('money_decide') then
      -- The Treasurer clears the queue. Whoever stands in for them is told
      -- only about what the Treasurer cannot do, or has not done in a week.
      select count(*) into n from public.memberships m
       where m.status::text like 'pending%' and m.profile_id <> me
         and (exists (select 1 from public.positions_today(me) b where b.office_id = 'treasurer')
              or exists (select 1 from public.positions_today(m.profile_id) b where b.office_id = 'treasurer')
              or (select max(h.created_at) from public.membership_events h
                   where h.membership_id = m.id and h.to_status::text like 'pending%') < now() - interval '7 days');
    else
      n := 0;
    end if;
    menu := menu || jsonb_build_object('id', 'money', 'waiting', n);
  end if;

  if public.has_power('activities') then
    select (select count(*) from public.events e join public.activity_reviews r on r.event_id = e.id
             where not e.published and r.state = 'waiting')
         + (select count(*) from public.proposals i
             where i.committee_id is null and i.profile_id <> me
               and i.status::text in ('submitted', 'under_review')) into n;
    menu := menu || jsonb_build_object('id', 'approvals', 'waiting', n);
  end if;

  for c in select k.id, k.name from public.committees k where public.leads(k.id) order by k.sort_order loop
    -- `parts` says where on that desk it waits, so the page can put the
    -- number beside the right line of the menu.
    mine_too := public.committee_waiting(c.id);
    select sum(v.value::int) into n from jsonb_each_text(mine_too) v;
    menu := menu || jsonb_build_object('id', 'committee', 'committee', c.id, 'name', c.name,
                                       'waiting', n, 'parts', mine_too);
  end loop;

  if public.has_power('committees') then
    menu := menu || jsonb_build_object('id', 'committees', 'waiting', 0);
  end if;
  if public.has_power('people') then
    menu := menu || jsonb_build_object('id', 'people', 'waiting', 0);
  end if;
  if public.has_power('photos') then
    menu := menu || jsonb_build_object('id', 'photos', 'waiting', 0);
    -- The Instagram queue comes with 34, which may or may not be here yet.
    if to_regclass('public.instagram_posts') is not null then
      execute 'select count(*) from public.instagram_posts where status = ''held''' into n;
      menu := menu || jsonb_build_object('id', 'instagram', 'waiting', n);
    end if;
  end if;
  -- The research program comes with 38 and says for itself what waits.
  if to_regprocedure('public.idrp_menu()') is not null then
    execute 'select public.idrp_menu()' into mine_too;
    menu := menu || coalesce(mine_too, '[]');
  end if;
  if public.has_power('journal') then
    menu := menu || jsonb_build_object('id', 'journal', 'waiting', 0);
  end if;
  if public.has_power('numbers') then
    menu := menu || jsonb_build_object('id', 'numbers', 'waiting', 0);
  end if;
  if public.has_power('positions') then
    -- Terms that need a decision: over, or over within a month.
    select count(*) into n from public.board_positions b
     where b.ended_at is null and b.profile_id <> me
       and (b.ends_on <= public.beirut_today() + 30 or b.office_id = 'executive')
       and not exists (select 1 from public.board_positions x
                        where x.office_id = b.office_id and x.committee_id is not distinct from b.committee_id
                          and x.ended_at is null and x.ends_on > b.ends_on);
    menu := menu || jsonb_build_object('id', 'positions', 'waiting', n);
  end if;
  if public.has_power('log') then
    menu := menu || jsonb_build_object('id', 'log', 'waiting', 0);
  end if;

  return jsonb_build_object(
    'me', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email)
             from public.profiles p where p.id = me),
    'positions', mine,
    'year', yr,
    'today', public.beirut_today(),
    'second_step', jsonb_build_object(
      'on', has2,
      'ok', public.second_step_ok(),
      'from', (select s.two_step_from from public.board_settings s)),
    'committees', (select jsonb_object_agg(k.id, k.name) from public.committees k),
    'menu', menu,
    'coming', (select coalesce(jsonb_agg(x order by x->>'starts_at'), '[]') from (
        select public.activity_line(e) as x from public.events e
         where e.published and e.starts_at > now() and public.runs_committee(e.committee_id)
         order by e.starts_at limit 5) s));
end $$;

-- ---------------------------------------------------------------------------
-- 14. Who receives the payment email
-- ---------------------------------------------------------------------------

-- For the mail function, which used to write to everybody on the Executive
-- Committee. Only somebody who can act on a payment needs to hear about it.
create or replace function public.emails_with_power(p_power text)
returns table (email text)
language sql stable security definer set search_path = public
as $$
  select distinct p.email
    from public.positions_today() b
    join public.offices o on o.id = b.office_id
    join public.profiles p on p.id = b.profile_id
    left join public.committees c on c.id = b.committee_id
   where p_power = any (o.powers || coalesce(c.head_powers, '{}'))
$$;
revoke all on function public.emails_with_power(text) from public, anon, authenticated;
grant execute on function public.emails_with_power(text) to service_role;

-- ---------------------------------------------------------------------------
-- 15. The health check, taught the new rules
-- ---------------------------------------------------------------------------

-- Replaces the one from 14. Run it any time, in the SQL Editor:
--   select * from public.verify_architecture();
create or replace function public.verify_architecture()
returns table (id text, check_name text, status text, detail text)
language plpgsql stable security definer set search_path = public
as $$
declare n int; m int; txt text;
begin
  -- ---- one membership per person per year -------------------------------
  if exists (
    select 1 from pg_constraint c
      join pg_class t on t.oid = c.conrelid
     where t.relname = 'memberships' and c.contype = 'u'
       and pg_get_constraintdef(c.oid) like '%profile_id%academic_year%')
  then
    return query select '6','memberships unique (profile_id, academic_year)','PASS',
      'A second membership for the same year is impossible';
  else
    return query select '6','memberships unique (profile_id, academic_year)','FAIL',
      'Missing. The same person could be recorded twice for one year.';
  end if;

  if exists (
    select 1 from pg_constraint c
      join pg_class t on t.oid = c.conrelid
     where t.relname = 'event_registrations' and c.contype = 'u'
       and pg_get_constraintdef(c.oid) like '%event_id%profile_id%')
  then
    return query select '25','event_registrations unique (event_id, profile_id)','PASS','Present';
  else
    return query select '25','event_registrations unique (event_id, profile_id)','FAIL','Missing';
  end if;

  -- ---- signup creates a profile and nothing else -------------------------
  select prosrc into txt from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public' and p.proname='handle_new_user' limit 1;

  if txt is null then
    return query select '1','signup creates a profile','FAIL','handle_new_user is missing';
  elsif txt ilike '%insert into public.memberships%' then
    return query select '2','signup creates NO membership','FAIL',
      'handle_new_user still inserts a membership';
  elsif txt ilike '%insert into public.applications%' then
    return query select '3','signup creates NO application','FAIL',
      'handle_new_user still inserts an application';
  else
    return query select '1-3','signup creates only a profile','PASS',
      'No membership or application is created at signup';
  end if;

  -- ---- members cannot pay themselves -------------------------------------
  if exists (select 1 from pg_trigger where tgname='guard_membership_trg' and not tgisinternal)
  then
    return query select '9,12','members cannot mark themselves paid','PASS',
      'guard_membership blocks status, verified_by, verified_at and paid_on';
  else
    return query select '9,12','members cannot mark themselves paid','FAIL',
      'guard_membership_trg missing. A member could mark their own membership paid.';
  end if;

  if exists (select 1 from pg_trigger where tgname='guard_profile_trg' and not tgisinternal) then
    return query select '21','members cannot assign themselves a role or committee','PASS','Guard active';
  else
    return query select '21','members cannot assign themselves a role or committee','FAIL','Guard missing';
  end if;

  -- ---- the functions the workflow needs ----------------------------------
  for txt in select unnest(array[
      'is_admin','is_super_admin','is_committee_head',
      'approve_membership','reject_membership',
      'accept_application','reject_application',
      'handle_new_user','guard_membership','guard_applications','guard_profile',
      'has_power','leads','second_step_ok','my_board','decide_application'])
  loop
    if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
                where ns.nspname='public' and p.proname=txt) then
      return query select '10,11,18','function ' || txt, 'PASS', 'Present';
    else
      return query select '10,11,18','function ' || txt, 'FAIL', 'Missing';
    end if;
  end loop;

  -- ---- no capacity anything ----------------------------------------------
  if exists (select 1 from information_schema.columns
              where table_schema='public' and table_name='committees'
                and column_name in ('capacity','max_members','member_limit'))
  then
    return query select '29','no committee capacity column','FAIL','A capacity column exists';
  else
    return query select '29','no committee capacity column','PASS','None, as instructed';
  end if;

  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public'
     and (p.proname ilike '%capacity%' and p.proname <> 'guard_event_capacity');
  if n > 0 then
    return query select '29','no committee capacity logic','FAIL',
      n || ' capacity related function(s) found';
  else
    return query select '29','no committee capacity logic','PASS',
      'Only event capacity exists, which is about rooms, not committees';
  end if;

  -- ---- the old table is archived, not destroyed --------------------------
  if exists (select 1 from pg_tables where schemaname='public' and tablename='registrations') then
    return query select 'MIG','registrations retired','FAIL',
      'The old table is still live. Run 12.';
  elsif exists (select 1 from pg_tables where schemaname='public' and tablename='registrations_archive') then
    execute 'select count(*) from public.registrations_archive' into n;
    return query select 'MIG','registrations archived','PASS',
      n || ' original rows preserved in registrations_archive. Nothing deleted.';
  else
    return query select 'MIG','registrations','WARN','No registrations table found at all';
  end if;

  -- ---- migrated data ------------------------------------------------------
  select count(*) into n from public.memberships mm;
  select count(*) into m from public.profiles pp;
  return query select 'MIG','data', 'PASS',
    m || ' profiles, ' || n || ' memberships';

  -- Aliased. `status` and `id` are also names of this function's output
  -- columns, which makes them plpgsql variables inside the body, and an
  -- unqualified reference resolves to the variable rather than the column.
  select count(*) into n from public.memberships m
   where m.status::text in ('pending_verification','waived');
  if n > 0 then
    return query select 'MIG','old statuses remaining','WARN',
      n || ' membership(s) still on a retired status';
  else
    return query select 'MIG','old statuses remaining','PASS','None';
  end if;

  -- ---- the board ----------------------------------------------------------
  select count(distinct t.profile_id) into n from public.positions_today() t
    join public.offices o on o.id = t.office_id where 'positions' = any (o.powers);
  return query select 'BOARD','somebody can give positions',
    case when n = 0 then 'FAIL' when n = 1 then 'WARN' else 'PASS' end,
    case when n = 1 then 'One person. If they lose their account, only this SQL Editor can help.'
         else n || ' people' end;

  select count(*) into n from public.positions_today() t where t.office_id = 'treasurer';
  return query select 'BOARD','there is a Treasurer', case when n > 0 then 'PASS' else 'WARN' end, n || ' person(s)';

  select count(*) into n from public.positions_today() t where t.office_id = 'executive';
  return query select 'BOARD','everybody has their exact position',
    case when n = 0 then 'PASS' else 'WARN' end,
    case when n = 0 then 'Yes' else n || ' still listed only as Executive Committee. Fix it on the Board page.' end;

  select count(distinct t.profile_id),
         count(distinct t.profile_id) filter (where exists (
           select 1 from auth.mfa_factors f where f.user_id = t.profile_id and f.status::text = 'verified'))
    into m, n from public.positions_today() t;
  return query select 'BOARD','second step at sign-in','INFO',
    n || ' of ' || m || ' board members use it. ' ||
    coalesce((select 'Required from ' || s.two_step_from from public.board_settings s where s.two_step_from is not null),
             'Not required yet.');

  -- ---- security -----------------------------------------------------------
  for txt in
    select c.relname from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
     where ns.nspname='public' and c.relkind='r' and not c.relrowsecurity
  loop
    return query select '22,23','unprotected table ' || txt, 'FAIL',
      'Row-level security is OFF. Readable by anyone with the public key.';
  end loop;

  select count(*) into n from pg_policies
   where schemaname='public' and cmd in ('SELECT','ALL')
     and tablename in ('profiles','memberships','membership_events','applications','proposals',
                       'event_registrations','journal_members','journal_rsvps')
     and qual not ilike '%auth.uid()%';
  if n = 0 then
    return query select '22,23','a browser reads only its own rows','PASS','On every table with personal details';
  else
    return query select '22,23','a browser reads only its own rows','FAIL', n || ' rule(s) open somebody else''s rows';
  end if;

  select string_agg(distinct g.table_name, ', ') into txt from information_schema.role_table_grants g
   where g.table_schema = 'public' and g.grantee in ('anon','authenticated')
     and (g.table_name in ('offices','board_positions','board_settings','board_log','activity_reviews',
                           'registrations_archive') or g.table_name like 'idrp%');
  if txt is null then
    return query select '22,23','board tables answer only through functions','PASS','No direct access';
  else
    return query select '22,23','board tables answer only through functions','FAIL','Open to a browser: ' || txt;
  end if;

  select string_agg(p.proname, ', ') into txt from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype
     and has_function_privilege('anon', p.oid, 'execute') and p.proname <> 'instagram_wall';
  if txt is null then
    return query select '22,23','nothing extra opens to a visitor','PASS','No function answers without signing in';
  else
    return query select '22,23','nothing extra opens to a visitor','WARN','A visitor can run: ' || txt;
  end if;

  select count(*) into n from pg_policies where schemaname='public';
  return query select '22,23','policies','PASS', n || ' policies across public tables';

  if exists (select 1 from storage.buckets b
              where b.id = 'payment-proofs' and b.public = false) then
    return query select '23','payment-proofs private','PASS','Not publicly readable';
  else
    return query select '23','payment-proofs private','FAIL','Bucket is public or missing';
  end if;

  select count(*) into n from pg_policies
   where schemaname='storage' and policyname in ('proofs_own_read','proofs_own_write','proofs_admin_read');
  if n = 3 then
    return query select '23','proof policies','PASS',
      'Members reach their own folder only; whoever confirms payments sees all';
  else
    return query select '23','proof policies','WARN',
      'Expected 3, found ' || n || '. Set them from the Storage dashboard.';
  end if;

  return;
end $$;

revoke all on function public.verify_architecture() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 16. Doors
-- ---------------------------------------------------------------------------

do $$
declare f text;
begin
  foreach f in array array['confirm_payment(uuid, text)', 'remind_unpaid(text)', 'desk_money(text)',
    'decide_application(uuid, text, text)', 'leave_team(uuid, text)', 'decide_idea(uuid, text, text)', 'save_activity(jsonb)',
    'send_activity(uuid)', 'decide_activity(uuid, boolean, text)', 'take_down_activity(uuid, text)',
    'drop_draft(uuid)', 'mark_attendance(uuid, boolean)', 'desk_activity(uuid)', 'desk_committee(text)',
    'desk_committees()', 'desk_approvals()', 'desk_people()', 'desk_numbers()',
    'give_position(uuid, text, text, date, date)', 'end_position(uuid)', 'renew_position(uuid)',
    'desk_positions()', 'require_second_step(date)', 'reset_second_step(uuid)',
    'desk_log(text, bigint)', 'note_download(text, int)', 'my_board()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- These run when a row changes. Nobody asks for them by name, and Supabase's
-- own security check lists them as long as anybody could.
do $$
declare f regprocedure;
begin
  for f in select p.oid from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- Called once here so that, if anything it reads is missing on this database,
-- the whole file is undone now instead of the board being locked out later.
do $$ begin perform public.second_step_ok(); end $$;

commit;

notify pgrst, 'reload schema';

-- Read this list. It is the board as the website now knows it.
select o.name || coalesce(', ' || c.name, '') as position, p.full_name as name, p.email,
       b.ends_on as access_until
  from public.board_positions b
  join public.offices o on o.id = b.office_id
  join public.profiles p on p.id = b.profile_id
  left join public.committees c on c.id = b.committee_id
 where b.ended_at is null
 order by o.sort_order, c.sort_order, p.full_name;
