-- ---------------------------------------------------------------------------
-- 36. What a browser may write
--
-- Every page of the portal talks to this database straight from the reader's
-- own browser, so the pages are only a suggestion: anybody signed in can send
-- a request the page never would. The rules below are what actually decides.
--
-- One principle runs through the whole file. A browser may make the few small
-- changes the pages need (send a payment, file an application, take a place),
-- and nothing else about the row moves with it. Every decision (confirming a
-- payment, accepting an applicant) goes through a function, which checks who
-- is asking, refuses people deciding about themselves, and leaves a record.
--
-- The website looks and works the same after this file. No page depends on it,
-- so it can be run on its own, before anything else is merged.
--
-- 37 builds on the two questions defined here, has_power() and leads(). It
-- changes how they are answered, never how they are asked.
--
-- Safe to run more than once. After 37 is in, run 37 and 38 again behind it.
-- ---------------------------------------------------------------------------

begin;

-- ---------------------------------------------------------------------------
-- The two questions every rule asks
-- ---------------------------------------------------------------------------

-- The server's clock is UTC. A term that ends on the 30th ends at midnight in
-- Beirut, not two or three hours later.
create or replace function public.beirut_today()
returns date
language sql stable
as $$ select (now() at time zone 'Asia/Beirut')::date $$;

-- May this person do this one thing? The things are: people, money,
-- money_decide, activities, committees, photos, journal, positions.
create or replace function public.has_power(p_power text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = auth.uid()
       and not p.archived
       and case p.role::text
             when 'super_admin'    then true
             when 'admin'          then p_power not in ('positions', 'journal')
             when 'committee_head' then p_power = 'photos'
                                     or (p_power = 'journal' and p.committee_id = 'scientific')
             else false
           end)
  or (p_power = 'journal' and exists (
        select 1 from public.journal_leads l
          join public.profiles p on p.id = l.profile_id
         where l.profile_id = auth.uid() and not p.archived))
$$;

-- Is this person head of that committee? No committee, no head: an activity
-- with nothing in committee_id belongs to nobody, rather than to everybody.
create or replace function public.leads(p_committee text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_committee is not null and exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and not p.archived
       and p.role::text = 'committee_head'
       and p.committee_id = p_committee)
$$;

-- Named one by one, because since 30 October 2026 Supabase opens nothing new
-- to the website by itself.
grant execute on function public.beirut_today()         to authenticated;
grant execute on function public.dues_year_of(date)     to authenticated;
grant execute on function public.academic_year_of(date) to authenticated;
grant execute on function public.dues_amount(text)      to authenticated;
revoke all on function public.has_power(text) from public, anon;
revoke all on function public.leads(text)     from public, anon;
grant execute on function public.has_power(text) to authenticated;
grant execute on function public.leads(text)     to authenticated;

-- The older helpers stay, because pages and policies still call them by name.
-- They now ignore an account that has been archived.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select public.has_power('money_decide') $$;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select public.has_power('positions') $$;

create or replace function public.is_committee_head()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce((select p.role::text = 'committee_head' and not p.archived
                         from public.profiles p where p.id = auth.uid()), false) $$;

create or replace function public.can_manage_media()
returns boolean language sql stable security definer set search_path = public
as $$ select public.has_power('photos') $$;

-- Two answers to one question before this file: any committee head could read
-- what Journal Club members wrote on the form, though only the Scientific
-- Committee and the club's organisers were ever meant to.
create or replace function public.can_manage_journal()
returns boolean language sql stable security definer set search_path = public
as $$ select public.has_power('journal') $$;

create or replace function public.can_see_journal_members()
returns boolean language sql stable security definer set search_path = public
as $$ select public.has_power('journal') $$;

-- ---------------------------------------------------------------------------
-- How the guards below tell a browser from the rest
--
-- A request from a page runs as `authenticated` or `anon`. The SQL Editor, the
-- mail function and our own functions run as somebody else. The guards are
-- deliberately not `security definer`: that would hide the difference.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------

-- Copies the old row and lets named columns through, rather than listing what
-- is forbidden. A column added next year is protected without anybody having
-- to remember this function.
create or replace function public.guard_profile()
returns trigger
language plpgsql set search_path = public
as $$
declare keep public.profiles%rowtype;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  keep := old;

  if old.id = auth.uid() then
    if new.role is distinct from old.role
    or new.committee_id is distinct from old.committee_id then
      raise exception 'You cannot change your own role. Please ask another Executive Committee member.';
    end if;
    keep.full_name        := new.full_name;
    keep.phone            := new.phone;
    keep.university       := new.university;
    keep.university_other := new.university_other;
    keep.academic_year    := new.academic_year;
    keep.student_id       := new.student_id;
    keep.interests        := new.interests;
    keep.interest_details := new.interest_details;
    return keep;
  end if;

  if not public.has_power('positions') then
    raise exception 'Only the Executive Committee may change roles';
  end if;
  keep.role         := new.role;
  keep.committee_id := new.committee_id;
  return keep;
end $$;

drop trigger if exists guard_role_changes_trg on public.profiles;
drop trigger if exists guard_profile_trg      on public.profiles;
create trigger guard_profile_trg before update on public.profiles
  for each row execute function public.guard_profile();

-- A committee head needs the names behind the applications, ideas and event
-- places of their own committee. That is not the same as needing everybody's
-- phone number and student ID, which is what the old rule gave them.
create or replace function public.in_my_committee_care(p_person uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
      from public.profiles me
     where me.id = auth.uid() and not me.archived
       and me.role::text = 'committee_head' and me.committee_id is not null
       and (exists (select 1 from public.applications a
                     where a.profile_id = p_person and a.committee_id = me.committee_id)
         or exists (select 1 from public.proposals i
                     where i.profile_id = p_person and i.committee_id = me.committee_id)
         or exists (select 1 from public.event_registrations r
                      join public.events e on e.id = r.event_id
                     where r.profile_id = p_person and e.committee_id = me.committee_id)
         or exists (select 1 from public.profiles p
                     where p.id = p_person and p.committee_id = me.committee_id)))
$$;
revoke all on function public.in_my_committee_care(uuid) from public, anon;
grant execute on function public.in_my_committee_care(uuid) to authenticated;

drop policy if exists profiles_read         on public.profiles;
drop policy if exists profiles_self_update  on public.profiles;
drop policy if exists profiles_admin_update on public.profiles;

create policy profiles_read on public.profiles
  for select to authenticated
  using (id = (select auth.uid())
         or (select public.has_power('people'))
         or public.in_my_committee_care(id));

create policy profiles_self_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy profiles_admin_update on public.profiles
  for update to authenticated
  using ((select public.has_power('positions')))
  with check ((select public.has_power('positions')));

-- The address on the profile is where every email goes, so it follows the one
-- the person signs in with and cannot be typed in by hand.
create or replace function public.profile_email_follows()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  update public.profiles set email = new.email
   where id = new.id and email is distinct from new.email;
  return new;
end $$;
revoke all on function public.profile_email_follows() from public, anon, authenticated;

do $$
begin
  create or replace trigger on_auth_user_email_changed
    after update of email on auth.users
    for each row execute function public.profile_email_follows();
exception when others then
  -- Not worth losing the rest of the file over. The page has no way to change
  -- an address today, and the check at the end reports it.
  raise notice 'The address could not be tied to the sign-in address: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- memberships
-- ---------------------------------------------------------------------------

-- What a member may do is send a payment: how they paid, and the screenshot.
-- The amount, the year, the dates and every decision come from here.
create or replace function public.guard_membership()
returns trigger
language plpgsql set search_path = public
as $$
declare
  keep public.memberships%rowtype;
  yr   text := public.dues_year_of(public.beirut_today());
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if new.profile_id is distinct from auth.uid() then
    raise exception 'You can only submit your own payment';
  end if;
  if new.status <> 'pending'::payment_status then
    raise exception 'Only the Treasurer can set this status';
  end if;
  if new.method is null then
    raise exception 'Please choose a payment method';
  end if;
  if new.proof_path is null and new.method <> 'Cash' then
    raise exception 'Please attach your payment screenshot';
  end if;
  if new.proof_path is not null
     and new.proof_path not like auth.uid()::text || '/%' then
    raise exception 'This screenshot belongs to another account';
  end if;

  if tg_op = 'INSERT' then
    -- This dues year, or the one before it for somebody catching up.
    if new.academic_year not in (
         yr, public.dues_year_of((public.beirut_today() - interval '1 year')::date)) then
      raise exception 'Dues can only be paid for % at the moment', yr;
    end if;
    new.id               := gen_random_uuid();
    new.amount_usd       := public.dues_amount(new.academic_year);
    new.paid_on          := null;
    new.due_on           := null;
    new.verified_by      := null;
    new.verified_at      := null;
    new.notes            := null;
    new.reminder_sent_at := null;
    new.reminder_count   := 0;
    new.created_at       := now();
    return new;
  end if;

  if old.status::text in ('paid', 'waived') then
    raise exception 'Your dues for this year are already confirmed';
  end if;
  if new.academic_year is distinct from old.academic_year then
    raise exception 'A payment cannot be moved to another year';
  end if;

  keep            := old;
  keep.status     := new.status;
  keep.method     := new.method;
  keep.proof_path := new.proof_path;
  keep.amount_usd := public.dues_amount(old.academic_year);
  return keep;
end $$;

drop policy if exists memberships_read   on public.memberships;
drop policy if exists memberships_insert on public.memberships;
drop policy if exists memberships_update on public.memberships;

create policy memberships_read on public.memberships
  for select to authenticated
  using (profile_id = (select auth.uid()) or (select public.has_power('money')));

create policy memberships_insert on public.memberships
  for insert to authenticated with check (profile_id = (select auth.uid()));

create policy memberships_update on public.memberships
  for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

drop policy if exists membership_events_read on public.membership_events;
create policy membership_events_read on public.membership_events
  for select to authenticated
  using ((select public.has_power('money')) or exists (
    select 1 from public.memberships m
     where m.id = membership_events.membership_id and m.profile_id = (select auth.uid())));

-- The four decisions about a payment. Names and parameter names are the ones
-- the dues page already calls.
--
-- Two rules are new. Nobody decides about their own dues, so the Treasurer's
-- are confirmed by the President. And a decision only applies to a payment in
-- the state the page showed, so two people pressing at once cannot undo each
-- other without noticing.
create or replace function public.payment_to_decide(p_id uuid)
returns public.memberships
language plpgsql security definer set search_path = public
as $$
declare m public.memberships%rowtype;
begin
  if not public.has_power('money_decide') then
    raise exception 'Only the Treasurer can do this';
  end if;
  select * into m from public.memberships where memberships.id = p_id for update;
  if not found then
    raise exception 'Payment not found';
  end if;
  if m.profile_id = auth.uid() then
    raise exception 'You cannot confirm your own payment. Another officer has to do it.';
  end if;
  return m;
end $$;
revoke all on function public.payment_to_decide(uuid) from public, anon, authenticated;

create or replace function public.approve_membership(membership_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare m public.memberships%rowtype;
begin
  m := public.payment_to_decide(approve_membership.membership_id);
  if m.status::text in ('paid', 'waived') then
    raise exception 'This payment is already confirmed';
  end if;
  update public.memberships
     set status      = 'paid'::payment_status,
         amount_usd  = case when coalesce(m.amount_usd, 0) > 0 then m.amount_usd
                            else public.dues_amount(m.academic_year) end,
         verified_by = auth.uid(),
         verified_at = now(),
         paid_on     = coalesce(m.paid_on, public.beirut_today())
   where memberships.id = m.id;
end $$;

create or replace function public.reject_membership(membership_id uuid, member_message text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare m public.memberships%rowtype;
begin
  m := public.payment_to_decide(reject_membership.membership_id);
  if m.status::text not in ('pending', 'pending_verification') then
    raise exception 'This payment is not waiting for verification';
  end if;
  update public.memberships
     set status      = 'rejected'::payment_status,
         verified_by = auth.uid(),
         verified_at = now(),
         notes       = coalesce(nullif(btrim(left(member_message, 600)), ''),
                        'We could not verify this payment. Please send a clear '
                        'screenshot of the transfer, showing the date and '
                        'reference, to info@ladslb.org.')
   where memberships.id = m.id;
end $$;

create or replace function public.reverse_membership(membership_id uuid, reason text)
returns void
language plpgsql security definer set search_path = public
as $$
declare m public.memberships%rowtype;
begin
  if reason is null or btrim(reason) = '' then
    raise exception 'Please give a reason. It is sent to the member.';
  end if;
  m := public.payment_to_decide(reverse_membership.membership_id);
  if m.status <> 'paid'::payment_status then
    raise exception 'Only a confirmed payment can be reversed';
  end if;
  update public.memberships
     set status      = 'rejected'::payment_status,
         notes       = btrim(left(reason, 600)),
         verified_by = auth.uid(),
         verified_at = now(),
         paid_on     = null
   where memberships.id = m.id;
end $$;

create or replace function public.remind_membership(membership_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare m public.memberships%rowtype;
begin
  if not public.has_power('money_decide') then
    raise exception 'Only the Treasurer can send reminders';
  end if;
  select * into m from public.memberships
   where memberships.id = remind_membership.membership_id for update;
  if not found then
    raise exception 'Payment not found';
  end if;
  -- Chasing someone who has paid, or who is waiting on us to check their
  -- screenshot, is the fastest way to make the portal look broken.
  if m.status::text not in ('unpaid', 'rejected') then
    raise exception 'This member has no unpaid dues';
  end if;
  -- One a day. A second press, or a second board member with the same idea,
  -- should not land in the same inbox twice.
  if m.reminder_sent_at > now() - interval '20 hours' then
    raise exception 'A reminder was already sent to this member today';
  end if;
  -- Anyone can type anyone's address into the sign-up form. Until the address
  -- is confirmed we do not know that its owner has heard of us.
  if not exists (select 1 from auth.users u
                  where u.id = m.profile_id and u.email_confirmed_at is not null) then
    raise exception 'This member has not confirmed their email address yet';
  end if;
  update public.memberships
     set reminder_sent_at = now(),
         reminder_count   = reminder_count + 1
   where memberships.id = m.id;
end $$;

-- ---------------------------------------------------------------------------
-- applications and ideas
-- ---------------------------------------------------------------------------

create or replace function public.guard_applications()
returns trigger
language plpgsql set search_path = public
as $$
declare keep public.applications%rowtype;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.profile_id is distinct from auth.uid() then
      raise exception 'You can only apply for yourself';
    end if;
    if exists (select 1 from public.applications a
                where a.profile_id = new.profile_id and a.kind = new.kind
                  and a.committee_id is not distinct from new.committee_id
                  and a.status::text in ('submitted', 'under_review')) then
      raise exception 'You already have an application waiting for this committee';
    end if;
    if (select count(*) from public.applications a
         where a.profile_id = new.profile_id
           and a.status::text in ('submitted', 'under_review')) >= 4 then
      raise exception 'You have several applications waiting. Please wait for an answer first.';
    end if;
    new.status        := 'submitted'::application_status;
    new.reviewer_id   := null;
    new.reviewer_note := null;
    new.decided_at    := null;
    new.created_at    := now();
    new.updated_at    := now();
    return new;
  end if;

  keep := old;
  keep.updated_at := now();

  -- The applicant can take it back, at any point before an answer.
  if old.profile_id = auth.uid() then
    if new.status = 'withdrawn'::application_status
       and old.status::text in ('submitted', 'under_review') then
      keep.status := new.status;
      return keep;
    end if;
    raise exception 'You cannot decide your own application';
  end if;

  -- A reviewer can mark it as being read, and leave a note. Accepting and
  -- refusing are functions, because accepting also moves the person into the
  -- committee and the two have to happen together.
  if not (public.has_power('committees') or public.leads(old.committee_id)) then
    raise exception 'Only a reviewer may change that';
  end if;
  if new.status is distinct from old.status then
    if new.status <> 'under_review'::application_status
       or old.status <> 'submitted'::application_status then
      raise exception 'Use Accept or Do not accept to answer an application';
    end if;
    keep.status := new.status;
  end if;
  keep.reviewer_note := left(new.reviewer_note, 1000);
  keep.reviewer_id   := auth.uid();
  return keep;
end $$;

drop policy if exists applications_read   on public.applications;
drop policy if exists applications_insert on public.applications;
drop policy if exists applications_update on public.applications;

create policy applications_read on public.applications
  for select to authenticated
  using (profile_id = (select auth.uid())
         or (select public.has_power('committees'))
         or public.leads(committee_id));
create policy applications_insert on public.applications
  for insert to authenticated with check (profile_id = (select auth.uid()));
create policy applications_update on public.applications
  for update to authenticated
  using (profile_id = (select auth.uid())
         or (select public.has_power('committees')) or public.leads(committee_id))
  with check (profile_id = (select auth.uid())
         or (select public.has_power('committees')) or public.leads(committee_id));

create or replace function public.application_to_decide(p_id uuid)
returns public.applications
language plpgsql security definer set search_path = public
as $$
declare a public.applications%rowtype;
begin
  select * into a from public.applications where applications.id = p_id for update;
  if not found then
    raise exception 'Application not found';
  end if;
  if not (public.has_power('committees') or public.leads(a.committee_id)) then
    raise exception 'You may not decide this application';
  end if;
  if a.profile_id = auth.uid() then
    raise exception 'You cannot decide your own application';
  end if;
  if a.status = 'withdrawn'::application_status then
    raise exception 'The applicant has withdrawn this application';
  end if;
  return a;
end $$;
revoke all on function public.application_to_decide(uuid) from public, anon, authenticated;

create or replace function public.accept_application(app_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare a public.applications%rowtype;
begin
  a := public.application_to_decide(app_id);
  update public.applications
     set status      = 'accepted'::application_status,
         reviewer_id = auth.uid(),
         decided_at  = now(),
         updated_at  = now()
   where applications.id = a.id;
  -- Acceptance is what assigns the committee. Submitting never does.
  -- A head who joins a second committee keeps the one they lead.
  if a.committee_id is not null then
    update public.profiles p
       set committee_id = a.committee_id
     where p.id = a.profile_id and p.role::text <> 'committee_head';
  end if;
end $$;

create or replace function public.reject_application(app_id uuid, note text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare a public.applications%rowtype;
begin
  a := public.application_to_decide(app_id);
  -- profiles.committee_id is deliberately untouched.
  update public.applications
     set status        = 'rejected'::application_status,
         reviewer_id   = auth.uid(),
         reviewer_note = coalesce(left(reject_application.note, 1000), a.reviewer_note),
         decided_at    = now(),
         updated_at    = now()
   where applications.id = a.id;
end $$;

create or replace function public.guard_proposals()
returns trigger
language plpgsql set search_path = public
as $$
declare keep public.proposals%rowtype;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.profile_id is distinct from auth.uid() then
      raise exception 'You can only submit your own ideas';
    end if;
    if (select count(*) from public.proposals i
         where i.profile_id = new.profile_id
           and i.status::text in ('submitted', 'under_review')) >= 5 then
      raise exception 'You have several ideas waiting. Please wait for an answer first.';
    end if;
    new.status        := 'submitted';
    new.reviewer_id   := null;
    new.reviewer_note := null;
    new.decided_at    := null;
    new.created_at    := now();
    return new;
  end if;

  if not (public.has_power('committees') or public.leads(old.committee_id)) then
    raise exception 'Only a reviewer may change that';
  end if;
  if old.profile_id = auth.uid() then
    raise exception 'You cannot decide your own idea';
  end if;
  keep := old;
  if new.status is distinct from old.status then
    keep.status     := new.status;
    keep.decided_at := case when new.status::text in ('approved', 'declined', 'implemented')
                            then now() end;
  end if;
  keep.reviewer_note := left(new.reviewer_note, 1000);
  keep.reviewer_id   := auth.uid();
  return keep;
end $$;

drop policy if exists proposals_read   on public.proposals;
drop policy if exists proposals_insert on public.proposals;
drop policy if exists proposals_update on public.proposals;

create policy proposals_read on public.proposals
  for select to authenticated
  using (profile_id = (select auth.uid())
         or (select public.has_power('committees')) or public.leads(committee_id));
create policy proposals_insert on public.proposals
  for insert to authenticated with check (profile_id = (select auth.uid()));
create policy proposals_update on public.proposals
  for update to authenticated
  using ((select public.has_power('committees')) or public.leads(committee_id))
  with check ((select public.has_power('committees')) or public.leads(committee_id));

-- ---------------------------------------------------------------------------
-- activities and places
-- ---------------------------------------------------------------------------

create or replace function public.guard_event()
returns trigger
language plpgsql set search_path = public
as $$
declare keep public.events%rowtype;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if not (public.has_power('activities') or public.leads(new.committee_id)) then
      raise exception 'You can only add activities for your own committee';
    end if;
    new.created_by := auth.uid();
    new.created_at := now();
    return new;
  end if;

  if public.has_power('activities')
     or (public.leads(old.committee_id) and public.leads(new.committee_id)) then
    new.id         := old.id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    return new;
  end if;

  -- The photographs page sets the cover, and nothing else about an activity.
  if public.has_power('photos') then
    keep := old;
    keep.image_url := new.image_url;
    return keep;
  end if;

  raise exception 'You can only change the activities of your own committee';
end $$;

drop trigger if exists guard_event_trg on public.events;
create trigger guard_event_trg before insert or update on public.events
  for each row execute function public.guard_event();

drop policy if exists events_read         on public.events;
drop policy if exists events_write        on public.events;
drop policy if exists events_update       on public.events;
drop policy if exists events_media_update on public.events;

create policy events_read on public.events
  for select to authenticated
  using (published
         or (select public.has_power('activities')) or public.leads(committee_id));
create policy events_write on public.events
  for insert to authenticated
  with check ((select public.has_power('activities')) or public.leads(committee_id));
create policy events_update on public.events
  for update to authenticated
  using ((select public.has_power('activities')) or public.leads(committee_id)
         or (select public.has_power('photos')))
  with check ((select public.has_power('activities')) or public.leads(committee_id)
         or (select public.has_power('photos')));

-- Signed-out visitors could see the archive's photographs and members could
-- not: the rule was written for one and never for the other.
drop policy if exists event_media_member_read on public.event_media;
create policy event_media_member_read on public.event_media
  for select to authenticated
  using (exists (select 1 from public.events e
                  where e.id = event_media.event_id and e.published));

create or replace function public.event_committee(p_event uuid)
returns text
language sql stable security definer set search_path = public
as $$ select e.committee_id from public.events e where e.id = p_event $$;
revoke all on function public.event_committee(uuid) from public, anon;
grant execute on function public.event_committee(uuid) to authenticated;

-- Dues run from July and a membership runs to the end of August, so for two
-- months somebody paid up for either year is a paid-up member.
create or replace function public.dues_paid(p_person uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
     where m.profile_id = p_person
       and m.status::text in ('paid', 'waived')
       and m.academic_year in (public.dues_year_of(public.beirut_today()),
                               public.academic_year_of(public.beirut_today())))
$$;
revoke all on function public.dues_paid(uuid) from public, anon, authenticated;

-- What each side may touch on a place at an event.
create or replace function public.guard_event_registrations()
returns trigger
language plpgsql set search_path = public
as $$
declare keep public.event_registrations%rowtype;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.profile_id is distinct from auth.uid() then
      raise exception 'You can only register yourself';
    end if;
    new.attended      := null;
    new.cancelled     := false;
    new.note          := null;
    new.registered_at := now();
    return new;
  end if;

  keep := old;
  if new.attended is distinct from old.attended then
    if not (public.has_power('committees')
            or public.leads(public.event_committee(old.event_id))) then
      raise exception 'Only the board may record attendance';
    end if;
    keep.attended := new.attended;
  end if;
  if new.cancelled is distinct from old.cancelled then
    if old.profile_id is distinct from auth.uid() then
      raise exception 'Only the person who registered can cancel the registration';
    end if;
    keep.cancelled := new.cancelled;
  end if;
  return keep;
end $$;

-- Taking a place: is it open, is it for me, is there room. Giving one up or
-- being ticked as present asks none of those questions, which is why ticking
-- somebody present the day after used to fail with "registration has closed".
create or replace function public.guard_event_capacity()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  e     public.events%rowtype;
  taken int;
begin
  if auth.uid() is null or coalesce(new.cancelled, false) then
    return new;
  end if;
  if tg_op = 'UPDATE' and not old.cancelled then
    return new;
  end if;

  -- The lock makes two people pressing at the same moment queue for the last
  -- place instead of both getting it.
  select * into e from public.events where events.id = new.event_id for update;
  if not found or not e.published then
    raise exception 'That event is not open for registration yet';
  end if;
  if now() > e.starts_at then
    raise exception 'That event has already started';
  end if;
  if e.registration_opens is not null and now() < e.registration_opens then
    raise exception 'Registration for that event has not opened yet';
  end if;
  if e.registration_closes is not null and now() > e.registration_closes then
    raise exception 'Registration for that event has closed';
  end if;
  if e.members_only and not public.dues_paid(new.profile_id) then
    raise exception 'That event is for paid members. Your dues for this year have not been confirmed yet.';
  end if;
  if e.capacity is not null then
    select count(*) into taken from public.event_registrations r
     where r.event_id = new.event_id and not r.cancelled and r.id is distinct from new.id;
    if taken >= e.capacity then
      raise exception 'That event is full';
    end if;
  end if;
  return new;
end $$;

drop policy if exists eventregs_read   on public.event_registrations;
drop policy if exists eventregs_insert on public.event_registrations;
drop policy if exists eventregs_update on public.event_registrations;

create policy eventregs_read on public.event_registrations
  for select to authenticated
  using (profile_id = (select auth.uid())
         or (select public.has_power('committees'))
         or public.leads(public.event_committee(event_id)));
create policy eventregs_insert on public.event_registrations
  for insert to authenticated with check (profile_id = (select auth.uid()));
create policy eventregs_update on public.event_registrations
  for update to authenticated
  using (profile_id = (select auth.uid())
         or (select public.has_power('committees'))
         or public.leads(public.event_committee(event_id)))
  with check (profile_id = (select auth.uid())
         or (select public.has_power('committees'))
         or public.leads(public.event_committee(event_id)));

-- The list of committees changes once a year, if that, and half the database
-- points at it. It is edited here, in the SQL Editor.
drop policy if exists committees_admin_write  on public.committees;
drop policy if exists committees_admin_update on public.committees;
drop policy if exists committees_admin_delete on public.committees;

-- ---------------------------------------------------------------------------
-- Journal Club
-- ---------------------------------------------------------------------------

-- Joining, and answering for a session, each send an email. Leaving and coming
-- back would send it again, so a row stays once it is made, and the notice for
-- a changed answer stops after the fourth change of mind.
alter table public.journal_rsvps add column if not exists changes int not null default 0;

create or replace function public.guard_journal_member()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.profile_id is distinct from auth.uid() then
    raise exception 'You can only answer for yourself';
  end if;
  new.joined_at := case when tg_op = 'INSERT' then now() else old.joined_at end;
  return new;
end $$;

drop trigger if exists guard_journal_member_trg on public.journal_members;
create trigger guard_journal_member_trg before insert or update on public.journal_members
  for each row execute function public.guard_journal_member();

create or replace function public.guard_journal_rsvp()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.profile_id is distinct from auth.uid() then
      raise exception 'You can only answer for yourself';
    end if;
    if tg_op = 'UPDATE' and new.paper_id is distinct from old.paper_id then
      raise exception 'An answer cannot be moved to another session';
    end if;
  end if;
  if tg_op = 'INSERT' then
    new.changes := 0;
  else
    new.changes := old.changes
                 + case when new.attending is distinct from old.attending then 1 else 0 end;
  end if;
  return new;
end $$;

drop trigger if exists guard_journal_rsvp_trg on public.journal_rsvps;
create trigger guard_journal_rsvp_trg before insert or update on public.journal_rsvps
  for each row execute function public.guard_journal_rsvp();

-- Only the condition changes. The function it calls holds the live webhook
-- secret and must not be created again from this repository.
drop trigger if exists notify_journal_rsvp_changed on public.journal_rsvps;
create trigger notify_journal_rsvp_changed after update on public.journal_rsvps
  for each row
  when (old.attending is distinct from new.attending and new.changes <= 4)
  execute function public.notify_membership_change();

drop policy if exists journal_members_own    on public.journal_members;
drop policy if exists journal_members_insert on public.journal_members;
drop policy if exists journal_members_update on public.journal_members;
drop policy if exists journal_rsvps_own      on public.journal_rsvps;
drop policy if exists journal_rsvps_insert   on public.journal_rsvps;
drop policy if exists journal_rsvps_update   on public.journal_rsvps;

create policy journal_members_own on public.journal_members
  for select to authenticated using (profile_id = (select auth.uid()));
create policy journal_members_insert on public.journal_members
  for insert to authenticated with check (profile_id = (select auth.uid()));
create policy journal_members_update on public.journal_members
  for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

create policy journal_rsvps_own on public.journal_rsvps
  for select to authenticated using (profile_id = (select auth.uid()));
create policy journal_rsvps_insert on public.journal_rsvps
  for insert to authenticated with check (profile_id = (select auth.uid()));
create policy journal_rsvps_update on public.journal_rsvps
  for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Payment screenshots
-- ---------------------------------------------------------------------------

-- Twelve files is a dozen attempts at one payment. Without a limit one account
-- could fill the free storage the whole association shares.
create or replace function public.proof_space_left()
returns boolean
language sql stable security definer set search_path = public, storage
as $$
  select count(*) < 12 from storage.objects o
   where o.bucket_id = 'payment-proofs'
     and (storage.foldername(o.name))[1] = auth.uid()::text
$$;
revoke all on function public.proof_space_left() from public, anon;
grant execute on function public.proof_space_left() to authenticated;

-- Wrapped, as in 13 and 18: storage.objects belongs to Supabase, and a project
-- may refuse this. Everything else in the file still counts, and line 7 of the
-- list at the end says CHECK.
do $$
begin
  drop policy if exists proofs_own_write  on storage.objects;
  drop policy if exists proofs_admin_read on storage.objects;

  create policy proofs_own_write on storage.objects
    for insert to authenticated
    with check (bucket_id = 'payment-proofs'
                and (storage.foldername(name))[1] = (select auth.uid())::text
                and array_length(storage.foldername(name), 1) = 1
                and (select public.proof_space_left()));

  create policy proofs_admin_read on storage.objects
    for select to authenticated
    using (bucket_id = 'payment-proofs' and (select public.has_power('money_decide')));
exception
  when insufficient_privilege then
    raise notice 'The two rules for payment screenshots were refused. Set them from the Storage dashboard.';
end $$;

-- ---------------------------------------------------------------------------
-- The old registration form's table
-- ---------------------------------------------------------------------------

-- The public form is gone and its rows were moved into accounts in 12. The
-- rules that let the form write came along when the table was renamed.
drop policy if exists registrations_insert       on public.registrations_archive;
drop policy if exists registrations_staff_read   on public.registrations_archive;
drop policy if exists registrations_staff_update on public.registrations_archive;
drop policy if exists archive_admin_read         on public.registrations_archive;
create policy archive_admin_read on public.registrations_archive
  for select to authenticated using ((select public.has_power('people')));

-- ---------------------------------------------------------------------------
-- Deleting an account
-- ---------------------------------------------------------------------------

-- Somebody who leaves can ask for their account to be deleted, and it has to
-- be possible. Rows that only mention them as the reviewer or the author stay
-- and lose the name.
do $$
declare r record;
begin
  for r in
    select c.conname, c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass
       and array_length(c.conkey, 1) = 1
       and c.confdeltype = 'a'
       and a.attname in ('verified_by', 'actor_id', 'reviewer_id', 'created_by')
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format('alter table %s add constraint %I foreign key (%I) '
                   'references public.profiles(id) on delete set null',
                   r.tbl, r.conname, r.col);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Length limits
-- ---------------------------------------------------------------------------

-- Generous for a person, small for a script. `not valid` leaves rows already
-- in the table alone.
do $$
declare r record;
begin
  for r in select * from (values
    ('profiles',        'profiles_sizes',
     'length(full_name) <= 200 and length(coalesce(phone, '''')) <= 60 '
     'and length(coalesce(student_id, '''')) <= 60 and length(coalesce(university_other, '''')) <= 200 '
     'and coalesce(cardinality(interests), 0) <= 30 and length(interest_details::text) <= 8000'),
    ('applications',    'applications_sizes',
     'length(cycle) <= 120 and length(coalesce(motivation, '''')) <= 6000 and length(answers::text) <= 8000'),
    ('proposals',       'proposals_sizes',
     'length(title) <= 250 and length(summary) <= 6000 and length(coalesce(needs, '''')) <= 3000'),
    ('journal_members', 'journal_members_sizes',
     'length(coalesce(certificate_name, '''')) <= 200 and cardinality(interests) <= 30 '
     'and length(coalesce(access_needs, '''')) <= 1500'),
    ('journal_rsvps',   'journal_rsvps_sizes', 'length(coalesce(mode, '''')) <= 60')
  ) as t(tbl, con, chk)
  loop
    execute format('alter table public.%I drop constraint if exists %I', r.tbl, r.con);
    execute format('alter table public.%I add constraint %I check (%s) not valid', r.tbl, r.con, r.chk);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Doors that never needed to be open
-- ---------------------------------------------------------------------------

-- The rules above decide which rows. This decides which verbs exist at all, so
-- a table whose rules are ever dropped by mistake is still not writable.
do $$
declare t text;
begin
  foreach t in array array['applications','committees','event_media','event_registrations',
    'events','journal_leads','journal_members','journal_papers','journal_rsvps',
    'membership_events','memberships','profiles','proposals','registrations_archive']
  loop
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from anon', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
    if t not in ('event_media', 'journal_papers') then
      execute format('revoke delete on public.%I from authenticated', t);
    end if;
  end loop;
end $$;
revoke insert, update on public.committees, public.journal_leads,
                         public.membership_events, public.registrations_archive from authenticated;
revoke insert on public.profiles from authenticated;
revoke select on public.memberships, public.membership_events, public.profiles, public.applications,
                 public.proposals, public.event_registrations, public.journal_members,
                 public.journal_rsvps, public.journal_leads, public.registrations_archive from anon;

-- Checks for whoever runs the migrations. They reported how many accounts and
-- officers there are to anybody who asked. No page uses them. The last two are
-- from the first version of the portal and are only in the live database.
do $$
declare f text;
begin
  foreach f in array array['verify_architecture()', 'health_check()', 'dues_summary(text)']
  loop
    continue when to_regprocedure('public.' || f) is null;
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

revoke all on function public.event_slug(text, timestamptz, uuid) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array['approve_membership(uuid)', 'reject_membership(uuid, text)',
    'reverse_membership(uuid, text)', 'remind_membership(uuid)', 'accept_application(uuid)',
    'reject_application(uuid, text)', 'journal_member_list()', 'journal_session_list(uuid)',
    'is_admin()', 'is_super_admin()', 'is_committee_head()', 'is_exec()', 'is_staff()',
    'handles_money()', 'my_role()', 'my_committee()', 'can_manage_media()', 'can_manage_journal()',
    'can_see_journal_members()']
  loop
    -- 37 retires a few of these.
    continue when to_regprocedure('public.' || f) is null;
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- Every line should say PASS.
with rules(id, says, ok) as (values
  (1, 'A member can change only their own contact details',
      exists (select 1 from pg_trigger where tgname = 'guard_profile_trg')),
  (2, 'The profile address follows the sign-in address',
      exists (select 1 from pg_trigger where tgname = 'on_auth_user_email_changed')),
  (3, 'Officers cannot confirm their own dues',
      exists (select 1 from pg_proc where proname = 'payment_to_decide')),
  (4, 'Members-only events check the dues',
      (select prosrc like '%dues_paid%' from pg_proc where proname = 'guard_event_capacity')),
  (5, 'Members can see the archive photographs',
      exists (select 1 from pg_policies where policyname = 'event_media_member_read')),
  (6, 'Visitors cannot write to any table',
      not exists (select 1 from information_schema.role_table_grants
                   where table_schema = 'public' and grantee = 'anon'
                     and table_name in ('memberships','profiles','applications','events','registrations_archive')
                     and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE'))),
  (7, 'Payment screenshots are limited to twelve each',
      exists (select 1 from pg_policies where policyname = 'proofs_own_write' and with_check like '%proof_space_left%'))
)
select id, says as rule, case when ok then 'PASS' else 'CHECK' end as result from rules order by id;
