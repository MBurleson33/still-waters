-- Still Waters — iOS app migration
-- Run once in Supabase → SQL Editor. Safe to re-run.

-- ─────────────────────────────────────────────────────────────
-- 1. Native push: store APNs device tokens next to web push subscriptions
-- ─────────────────────────────────────────────────────────────
alter table stillwaters.push_subscriptions
  add column if not exists platform text not null default 'web',
  add column if not exists device_token text;

-- APNs rows have no web-push keys
alter table stillwaters.push_subscriptions alter column p256dh drop not null;
alter table stillwaters.push_subscriptions alter column auth   drop not null;

-- ─────────────────────────────────────────────────────────────
-- 2. Blocking — Apple requires users to be able to block abusive users
-- ─────────────────────────────────────────────────────────────
create table if not exists stillwaters.blocks (
  id          uuid primary key default gen_random_uuid(),
  blocker_id  uuid not null references auth.users(id) on delete cascade,
  blocked_id  uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table stillwaters.blocks enable row level security;

drop policy if exists "blocks: see own"    on stillwaters.blocks;
drop policy if exists "blocks: add own"    on stillwaters.blocks;
drop policy if exists "blocks: remove own" on stillwaters.blocks;
create policy "blocks: see own"    on stillwaters.blocks for select to authenticated using (blocker_id = auth.uid());
create policy "blocks: add own"    on stillwaters.blocks for insert to authenticated with check (blocker_id = auth.uid());
create policy "blocks: remove own" on stillwaters.blocks for delete to authenticated using (blocker_id = auth.uid());
grant select, insert, delete on stillwaters.blocks to authenticated;

-- Helper used by the policies below
create or replace function stillwaters.is_blocked_by_me(author uuid)
returns boolean
language sql stable security definer
set search_path = stillwaters, public
as $$
  select exists (
    select 1 from stillwaters.blocks
    where blocker_id = auth.uid() and blocked_id = author
  );
$$;
grant execute on function stillwaters.is_blocked_by_me(uuid) to authenticated;

-- Hide blocked people's content everywhere (feeds, search, quotes, comments, written prayers).
-- RESTRICTIVE policies are ANDed with your existing policies, so nothing else changes.
drop policy if exists "hide blocked authors" on stillwaters.posts;
create policy "hide blocked authors" on stillwaters.posts
  as restrictive for select to authenticated
  using (not stillwaters.is_blocked_by_me(user_id));

drop policy if exists "hide blocked authors" on stillwaters.comments;
create policy "hide blocked authors" on stillwaters.comments
  as restrictive for select to authenticated
  using (not stillwaters.is_blocked_by_me(user_id));

drop policy if exists "hide blocked authors" on stillwaters.prayers;
create policy "hide blocked authors" on stillwaters.prayers
  as restrictive for select to authenticated
  using (not stillwaters.is_blocked_by_me(user_id));

-- ─────────────────────────────────────────────────────────────
-- 3. Reports — written by /api/report with the service role key
-- ─────────────────────────────────────────────────────────────
create table if not exists stillwaters.reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid not null references auth.users(id) on delete cascade,
  reported_user_id uuid references auth.users(id) on delete set null,
  post_id          text,          -- id of the reported post (kept even if the post is deleted)
  comment_id       text,
  content_snapshot text,          -- copy of what was reported, for review
  reason           text not null,
  details          text,
  status           text not null default 'open',   -- open | removed | dismissed
  created_at       timestamptz not null default now()
);
alter table stillwaters.reports enable row level security;
-- No policies for regular users: only the service role (API + admin dashboard) can read or write reports.
