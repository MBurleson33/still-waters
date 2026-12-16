-- Still Waters — merge a duplicate account into the real one
-- Run this file once in Supabase → SQL Editor to install the function. Safe to re-run.
--
-- Then, whenever someone ends up with two accounts (usually a new, empty Sign in with Apple
-- account next to their original Google or email account), run:
--
--   select stillwaters.merge_accounts('KEEP-ACCOUNT-ID', 'DUPLICATE-ACCOUNT-ID');
--
-- Find the IDs with:
--   select u.id, u.email, i.provider, u.created_at
--   from auth.users u join auth.identities i on i.user_id = u.id
--   where u.email ilike '%their-name%' or i.provider = 'apple'
--   order by u.created_at desc;
--
-- What it does, all or nothing:
--   1. Moves the duplicate's sign-in methods (Apple, Google) onto the account you keep
--   2. Deletes the duplicate's leftover data (profile, follows, Selahs, prays, notifications, devices, blocks)
--   3. Deletes the duplicate account
-- It refuses (and changes nothing) if the duplicate has posts, comments or written prayers,
-- so nobody's words are ever deleted by accident.
--
-- Afterward, tell the person to sign out of the app and sign back in once, so the app
-- drops the old sign-in and shows their real profile (photo, name) everywhere.

create or replace function stillwaters.merge_accounts(keep_id uuid, duplicate_id uuid)
returns text
language plpgsql
security definer
set search_path = stillwaters, auth, public
as $$
declare
  n_posts int; n_comments int; n_prayers int; moved int;
begin
  if keep_id = duplicate_id then
    raise exception 'The two IDs are the same account.';
  end if;
  if not exists (select 1 from auth.users where id = keep_id) then
    raise exception 'No account with the KEEP id %', keep_id;
  end if;
  if not exists (select 1 from auth.users where id = duplicate_id) then
    raise exception 'No account with the DUPLICATE id %', duplicate_id;
  end if;

  select count(*) into n_posts    from stillwaters.posts    where user_id = duplicate_id;
  select count(*) into n_comments from stillwaters.comments where user_id = duplicate_id;
  select count(*) into n_prayers  from stillwaters.prayers  where user_id = duplicate_id;
  if n_posts + n_comments + n_prayers > 0 then
    raise exception 'Not merged: the duplicate has % posts, % comments and % written prayers. Check which account is the real one first.',
      n_posts, n_comments, n_prayers;
  end if;

  -- 1. Move sign-in methods (not the duplicate's own email identity, which is tied to its id)
  update auth.identities set user_id = keep_id
  where user_id = duplicate_id and provider <> 'email'
    and provider not in (select provider from auth.identities where user_id = keep_id);
  get diagnostics moved = row_count;

  -- 2. Clear the duplicate's leftover app data
  delete from stillwaters.follows            where follower_id = duplicate_id or following_id = duplicate_id;
  delete from stillwaters.selahs             where user_id = duplicate_id;
  delete from stillwaters.prays              where user_id = duplicate_id;
  delete from stillwaters.notifications      where user_id = duplicate_id or actor_id = duplicate_id;
  delete from stillwaters.push_subscriptions where user_id = duplicate_id;
  delete from stillwaters.blocks             where blocker_id = duplicate_id or blocked_id = duplicate_id;
  delete from stillwaters.profiles           where id = duplicate_id;

  -- 3. Delete the duplicate account
  delete from auth.users where id = duplicate_id;

  return format('Merged. Moved %s sign-in method(s) to %s and deleted %s.', moved, keep_id, duplicate_id);
end;
$$;

-- Only you (SQL Editor / service role) can run it; signed-in users and visitors cannot.
revoke all on function stillwaters.merge_accounts(uuid, uuid) from public, anon, authenticated;
