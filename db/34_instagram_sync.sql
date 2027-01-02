-- =============================================================================
-- LADS PORTAL, STAGE 34: THE WEBSITE UPDATES ITSELF FROM INSTAGRAM
--
-- Once a day supabase/functions/instagram-sync reads new posts from @lads.ngo,
-- works out what each one is, and files it:
--
--   an activity that took place   -> public.events, under its committee
--   an announcement               -> public.news
--   anything else                 -> the Instagram wall only
--   anything it is not sure about -> held, for a person to decide on
--                                    admin-instagram.html
--
-- This file adds the tables and rules. Running it turns nothing on: no post is
-- read until the function is deployed and 35_instagram_schedule.sql is run.
-- Setup is in docs/INSTAGRAM_SETUP.md.
--
-- Run after 33, in the SQL Editor. Safe to run more than once.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. News
--
-- News was hand-written HTML, so nothing but a person editing a file could add
-- to it. The three items already on the page stay there; this is for new ones.
-- -----------------------------------------------------------------------------
create table if not exists public.news (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  body         text,
  published_on date not null default (now() at time zone 'Asia/Beirut')::date,
  image_url    text,
  permalink    text,
  published    boolean not null default false,
  created_at   timestamptz not null default now()
);

comment on column public.news.image_url is 'Path inside the public media bucket.';
comment on column public.news.permalink is 'The Instagram post this came from, if any.';

create index if not exists news_public_idx
  on public.news (published_on desc) where published;

alter table public.news enable row level security;

drop policy if exists news_public_read on public.news;
create policy news_public_read on public.news
  for select to anon, authenticated using (published);

drop policy if exists news_board_read on public.news;
create policy news_board_read on public.news
  for select to authenticated using (public.can_manage_media());

-- Since 30 October 2026 Supabase gives a new table to nobody, not even the
-- service key, so each one here is granted by name. The policies still decide
-- which rows a person gets.
grant select on public.news to anon, authenticated;


-- -----------------------------------------------------------------------------
-- 2. One row per Instagram post
--
-- status   new        copied, not sorted yet
--          published  on the website as an activity or a news item
--          held       waiting for a person. Goes back to new if the post leaves
--                     Instagram first
--          wall       on the Instagram wall and nowhere else
--          hidden     not shown on the website at all
-- -----------------------------------------------------------------------------
create table if not exists public.instagram_posts (
  id             text primary key,
  permalink      text not null,
  caption        text not null default '',
  media_type     text not null,
  posted_at      timestamptz not null,
  images         text[] not null default '{}',
  status         text not null default 'new',
  kind           text,
  title          text,
  summary        text,
  event_date     date,
  committee_id   text references public.committees(id),
  location       text,
  partners       text,
  category       text,
  match_event_id uuid references public.events(id) on delete set null,
  children       int[],
  doubt          text,
  attempts       int not null default 0,
  event_id       uuid references public.events(id) on delete set null,
  news_id        uuid references public.news(id) on delete set null,
  removed_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint instagram_posts_status_check
    check (status in ('new','published','held','wall','hidden')),
  constraint instagram_posts_kind_check
    check (kind is null or kind in ('activity','news','other'))
);

comment on column public.instagram_posts.images is
  'Paths inside the media bucket. Instagram''s own image links expire, so the '
  'photographs are copied when the post is first seen.';
comment on column public.instagram_posts.doubt is
  'What a person has to decide, in a sentence. Anything with a doubt is listed '
  'under "Waiting for you" on admin-instagram.html.';
comment on column public.instagram_posts.match_event_id is
  'An activity already in the archive that this post looks to be about. '
  'Publishing adds the photographs to it instead of creating a second one.';
comment on column public.instagram_posts.category is
  'What public.events.category becomes if the post is filed as a new activity.';
comment on column public.instagram_posts.children is
  'The photographs that show children, by number, until a person has confirmed '
  'that the parents agreed or left them out. Null means nobody has looked yet.';
comment on column public.instagram_posts.removed_at is
  'When the post was found to be gone from Instagram. It leaves the wall.';

create index if not exists instagram_posts_recent_idx
  on public.instagram_posts (posted_at desc);

alter table public.instagram_posts enable row level security;

-- The board may read. Nobody writes to it directly: the sync uses the service
-- key, and people go through review_instagram_post() below.
drop policy if exists instagram_posts_board_read on public.instagram_posts;
create policy instagram_posts_board_read on public.instagram_posts
  for select to authenticated using (public.can_manage_media());

grant select on public.instagram_posts to authenticated;
grant select, insert, update on public.instagram_posts to service_role;


-- -----------------------------------------------------------------------------
-- 3. When the sync started, when it last ran and what went wrong
--
-- One row, written by the first run. The Instagram token is not here: it stays
-- in the function's secrets.
-- -----------------------------------------------------------------------------
create table if not exists public.instagram_state (
  only_row     boolean primary key default true check (only_row),
  started_at   timestamptz not null default now(),
  last_run_at  timestamptz,
  last_error   text
);

comment on column public.instagram_state.started_at is
  'Posts older than this go on the wall but are never filed, because the '
  'activities before it were already entered in the archive by hand.';

alter table public.instagram_state enable row level security;

drop policy if exists instagram_state_board_read on public.instagram_state;
create policy instagram_state_board_read on public.instagram_state
  for select to authenticated using (public.can_manage_media());

grant select on public.instagram_state to authenticated;
grant select, insert, update on public.instagram_state to service_role;


-- -----------------------------------------------------------------------------
-- 4. What the public wall may see
--
-- A function, not a policy, so a visitor gets these five fields and never the
-- working notes in the rest of the row. The wall shows two lines of a caption,
-- so the end of it stays here. That is where the phone numbers usually are.
-- -----------------------------------------------------------------------------
create or replace function public.instagram_wall(p_limit int default 8)
returns table (permalink text, image text, caption text, media_type text, posted_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.permalink, p.images[1], left(p.caption, 300), p.media_type, p.posted_at
    from public.instagram_posts p
   where p.status <> 'hidden'
     and p.removed_at is null
     and cardinality(p.images) > 0
     -- Not a photograph that shows children, or that nobody has looked at yet:
     -- where children is null, so is this.
     and not 1 = any(p.children)
   order by p.posted_at desc
   limit least(greatest(coalesce(p_limit, 8), 1), 24)
$$;
grant execute on function public.instagram_wall(int) to anon, authenticated;


-- -----------------------------------------------------------------------------
-- 5. Filing a post, and taking it down again
--
-- The one place a post becomes an activity or a news item. The sync calls it
-- for the clear ones and the board's page reaches it through section 6, so both
-- follow the same rules. A post owns at most one activity and one news item:
-- filing it again after a take-down updates that entry and puts it back.
-- -----------------------------------------------------------------------------
create or replace function public.file_instagram_post(p_id text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  p   public.instagram_posts;
  top int;
begin
  select * into p from public.instagram_posts where id = p_id for update;
  if not found then raise exception 'Post not found'; end if;
  if p.status = 'published' then return; end if;

  if p.kind = 'activity' and p.match_event_id is not null then
    select coalesce(max(sort_order), 0) into top
      from public.event_media where event_id = p.match_event_id;
    insert into public.event_media (event_id, url, sort_order)
    select p.match_event_id, i.url, top + i.n
      from unnest(p.images) with ordinality as i(url, n)
     where not exists (select 1 from public.event_media m
                        where m.event_id = p.match_event_id and m.url = i.url);
    update public.events set image_url = p.images[1]
     where id = p.match_event_id and image_url is null;

  elsif p.kind = 'activity' then
    if p.title is null then raise exception 'Please add a title'; end if;
    if p.event_date is null then raise exception 'Please add the date of the activity'; end if;
    if p.event_id is null then
      -- impact stays empty on purpose. It is a documented figure, and only a
      -- person who has the record should write one.
      insert into public.events (title, summary, committee_id, category, starts_at,
                                 location, partners, image_url, members_only, published)
      values (p.title, p.summary, p.committee_id, p.category,
              (p.event_date + time '12:00') at time zone 'Asia/Beirut',
              p.location, p.partners, p.images[1], false, true)
      returning id into p.event_id;
      insert into public.event_media (event_id, url, sort_order)
      select p.event_id, i.url, i.n from unnest(p.images) with ordinality as i(url, n);
    else
      -- The board may have set the hour since. Only a different day replaces it.
      update public.events
         set title = p.title, summary = p.summary, committee_id = p.committee_id,
             starts_at = case
               when (starts_at at time zone 'Asia/Beirut')::date = p.event_date then starts_at
               else (p.event_date + time '12:00') at time zone 'Asia/Beirut' end,
             location = p.location, partners = p.partners, published = true
       where id = p.event_id;
    end if;

  elsif p.kind = 'news' then
    if p.title is null then raise exception 'Please add a title'; end if;
    if p.news_id is null then
      insert into public.news (title, body, published_on, image_url, permalink, published)
      values (p.title, p.summary, (p.posted_at at time zone 'Asia/Beirut')::date,
              p.images[1], p.permalink, true)
      returning id into p.news_id;
    else
      update public.news set title = p.title, body = p.summary, published = true
       where id = p.news_id;
    end if;

  else
    raise exception 'Please choose activity or news';
  end if;

  update public.instagram_posts
     set status = 'published', doubt = null, updated_at = now(),
         event_id = p.event_id, news_id = p.news_id
   where id = p_id;
end $$;


create or replace function public.unfile_instagram_post(p_id text)
returns void
language plpgsql security definer set search_path = public
as $$
declare p public.instagram_posts;
begin
  select * into p from public.instagram_posts where id = p_id for update;
  if p.status <> 'published' then return; end if;

  if p.kind = 'news' then
    update public.news set published = false where id = p.news_id;
  elsif p.match_event_id is not null then
    delete from public.event_media
     where event_id = p.match_event_id and url = any(p.images);
    -- The cover may have been one of the photographs just taken away.
    update public.events e
       set image_url = (select m.url from public.event_media m
                         where m.event_id = e.id and m.kind = 'image'
                         order by m.sort_order limit 1)
     where e.id = p.match_event_id and e.image_url = any(p.images);
  else
    update public.events set published = false where id = p.event_id;
  end if;

  update public.instagram_posts set status = 'wall', updated_at = now() where id = p_id;
end $$;

-- Functions are executable by everyone unless told otherwise.
revoke all on function public.file_instagram_post(text)   from public, anon, authenticated;
revoke all on function public.unfile_instagram_post(text) from public, anon, authenticated;
grant execute on function public.file_instagram_post(text) to service_role;


-- -----------------------------------------------------------------------------
-- 6. What the board can do with a post
--
--   publish   save what is in p_fields and file it. On a post that is already
--             published this is a correction, and may move it, say from News to
--             the archive
--   wall      keep it on the wall only; takes down anything it had published
--   hide      the same, and off the wall too
--   keep      leave a published post as it is and stop asking
--
-- Photographs that show children only go on the website with parents_agreed in
-- p_fields. Without it, publishing leaves them out.
-- -----------------------------------------------------------------------------
create or replace function public.review_instagram_post(
  p_id text, p_action text, p_fields jsonb default '{}'::jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  match uuid := nullif(p_fields->>'match_event_id', '')::uuid;
  p     public.instagram_posts;
begin
  if not public.can_manage_media() then
    raise exception 'Your account cannot change Instagram posts';
  end if;
  select * into p from public.instagram_posts where id = p_id for update;
  if not found then raise exception 'Post not found'; end if;

  -- The wall and the News page show the first photograph, an activity all of
  -- them. So the wall has nothing to decide while the first one is fine.
  if p_action = 'publish' or (p_action = 'wall' and coalesce(1 = any(p.children), true)) then
    if cardinality(p.children) > 0
       and not coalesce((p_fields->>'parents_agreed')::boolean, false) then
      p.images := array(select i.url from unnest(p.images) with ordinality as i(url, n)
                         where i.n <> all(p.children) order by i.n);
      if cardinality(p.images) = 0 and (p_action = 'wall' or match is not null) then
        raise exception 'There is no photograph without children in this post. Please confirm that the parents agreed, or hide the post.';
      end if;
    end if;
    update public.instagram_posts set images = p.images, children = '{}' where id = p_id;
  end if;

  if p_action = 'publish' then
    perform public.unfile_instagram_post(p_id);
    if match is not null then
      update public.instagram_posts
         set kind = 'activity', match_event_id = match where id = p_id;
    else
      update public.instagram_posts set
        kind           = p_fields->>'kind',
        title          = nullif(trim(p_fields->>'title'), ''),
        summary        = nullif(trim(p_fields->>'summary'), ''),
        event_date     = nullif(p_fields->>'event_date', '')::date,
        committee_id   = nullif(p_fields->>'committee_id', ''),
        location       = nullif(trim(p_fields->>'location'), ''),
        partners       = nullif(trim(p_fields->>'partners'), ''),
        match_event_id = null
       where id = p_id;
    end if;
    perform public.file_instagram_post(p_id);

  elsif p_action in ('wall', 'hide') then
    perform public.unfile_instagram_post(p_id);
    update public.instagram_posts
       set status = case p_action when 'hide' then 'hidden' else 'wall' end,
           doubt = null, updated_at = now()
     where id = p_id;

  elsif p_action = 'keep' then
    update public.instagram_posts set doubt = null, updated_at = now()
     where id = p_id and status = 'published';

  else
    raise exception 'Unknown action %', p_action;
  end if;
end $$;

revoke all on function public.review_instagram_post(text, text, jsonb) from public, anon;
grant execute on function public.review_instagram_post(text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';


-- =============================================================================
-- Confirm
-- =============================================================================
-- select * from public.instagram_wall();          -- no rows yet, and no error
-- select count(*) from public.instagram_posts;    -- 0
