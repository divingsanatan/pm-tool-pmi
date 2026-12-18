-- AI insights connector: sign-ins made for an AI client can only read, and only for Admins, Project Managers and Team members.
--
-- When someone connects an AI client (Claude, ChatGPT, Cursor...) it signs in through Supabase's OAuth server and gets a token
-- for that person. Such a token carries a `client_id` claim; the app's own sign-ins never do. Without this migration that token
-- could do anything the person can do in the app, including saving projects. With it:
-- * Every database request made with a connector token must be a GET or HEAD. PostgREST runs those in a read-only transaction,
--   so no table can be changed and no function can write (save_project, grant_access, directory_create, set_directory_email,
--   claim_invites, the GraphQL endpoint... all refused).
-- * A connector token is refused outright unless the person is an Admin or a Project Manager or Team member of at least one
--   project. Viewers and uninvited accounts get nothing.
-- * Attachments: connector tokens cannot upload, change or delete files.
-- The app's own sign-ins are not affected: the check returns at once when there is no `client_id`.
--
-- Run once in Supabase > SQL Editor > New query > paste > Run. Safe to run again.
-- To undo: alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
--          and drop the three "connector read-only" policies below.

-- 1) The check PostgREST runs before every request ----------------------------------------------------------------------
create or replace function public.connector_request_guard() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb;
  m text := upper(coalesce(current_setting('request.method', true), ''));
  uid uuid;
begin
  begin
    claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    claims := null;
  end;
  if claims is null or coalesce(claims->>'client_id', '') = '' then
    return; -- the app itself (or no sign-in): nothing changes
  end if;
  if m not in ('GET', 'HEAD') then
    raise sqlstate 'PT403' using message = 'The AI connector is read-only',
      hint = 'Sign-ins made for an AI client can read project data but never change it.';
  end if;
  uid := case when coalesce(claims->>'sub', '') ~ '^[0-9a-fA-F-]{36}$' then (claims->>'sub')::uuid end;
  if uid is null or not (
       exists (select 1 from public.app_admins where user_id = uid)
    or exists (select 1 from public.project_members where user_id = uid and role in ('pm', 'member'))
  ) then
    raise sqlstate 'PT403' using message = 'The AI connector is for Admins, Project Managers and Team members',
      hint = 'Viewers and accounts without an invitation cannot use it.';
  end if;
end $$;

revoke execute on function public.connector_request_guard() from public;
grant execute on function public.connector_request_guard() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.connector_request_guard';
notify pgrst, 'reload config';

-- 2) Attachments: connector tokens cannot add, change or remove files -----------------------------------------------------
-- Restrictive policies are added on top of the existing ones (both must pass), so the app's own rules stay exactly as they are.
drop policy if exists "connector read-only add" on storage.objects;
drop policy if exists "connector read-only change" on storage.objects;
drop policy if exists "connector read-only remove" on storage.objects;
create policy "connector read-only add" on storage.objects as restrictive for insert to authenticated
  with check (coalesce((select auth.jwt()) ->> 'client_id', '') = '');
create policy "connector read-only change" on storage.objects as restrictive for update to authenticated
  using (coalesce((select auth.jwt()) ->> 'client_id', '') = '');
create policy "connector read-only remove" on storage.objects as restrictive for delete to authenticated
  using (coalesce((select auth.jwt()) ->> 'client_id', '') = '');
