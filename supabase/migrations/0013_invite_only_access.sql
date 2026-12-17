-- Invite-only access, enforced by the database.
-- A Google account that signs in without an invitation must not be able to read or write anything. Checked on the live project
-- on 2026-12-17 with a simulated uninvited account: projects, members, invites, directory, attachments and every load/save
-- function already returned nothing or refused. Three gaps are closed here:
--   1. grant_access(): for a person with no role on the project the permission check was NULL, and plpgsql treats
--      "if NULL then raise" as false, so the call went through. Anyone signed in could give themselves (or anyone) a login on a
--      project whose id they knew. Now a missing role counts as "not allowed".
--   2. workspaces (each person's saved screen position): any signed-in account could store a row. Now only people with access
--      (an Admin, or a member of at least one project) can read or write their own row.
--   3. Table privileges: the anon role (signed-out visitors) is never used for data, so it loses all table privileges, and
--      signed-in users lose TRUNCATE / TRIGGER / REFERENCES, which the app never needs (row-level security does not cover TRUNCATE).
-- Run once in Supabase > SQL Editor > New query > paste > Run. Safe to run again.

-- 1. grant_access: a missing role is "not allowed"
create or replace function public.grant_access(pid text, mail text, r text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me text := coalesce(public.project_role(pid), '');
  m text := lower(trim(coalesce(mail, '')));
  uid uuid;
begin
  if coalesce(r, '') not in ('pm', 'member', 'viewer') then raise exception 'bad role'; end if;
  if m = '' then raise exception 'email needed'; end if;
  if not (me = 'admin' or (me = 'pm' and r in ('member', 'viewer'))) then raise exception 'not allowed' using errcode = '42501'; end if;
  if me = 'pm' and exists (select 1 from public.project_members where project_id = pid and lower(email) = m and role = 'pm') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select id into uid from auth.users where lower(email) = m and email_confirmed_at is not null limit 1;
  if uid is not null then
    insert into public.project_members (project_id, user_id, email, role) values (pid, uid, m, r)
    on conflict (project_id, user_id) do update set role = excluded.role, email = excluded.email;
    delete from public.project_invites where project_id = pid and email = m;
    return 'member';
  end if;
  insert into public.project_invites (project_id, email, role) values (pid, m, r)
  on conflict (project_id, email) do update set role = excluded.role;
  return 'invited';
end $$;

revoke execute on function public.grant_access(text, text, text) from public, anon;
grant execute on function public.grant_access(text, text, text) to authenticated;

-- 2. Does the signed-in person have access to the app at all? (Admin, or a member of any project)
create or replace function public.has_app_access() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.app_admins where user_id = (select auth.uid()))
    or exists (select 1 from public.project_members where user_id = (select auth.uid()))
  )
$$;

revoke execute on function public.has_app_access() from public, anon;
grant execute on function public.has_app_access() to authenticated;

drop policy if exists "own workspace" on public.workspaces;
create policy "own workspace" on public.workspaces
  for all to authenticated
  using ((select auth.uid()) = user_id and public.has_app_access())
  with check ((select auth.uid()) = user_id and public.has_app_access());

-- 3. Table privileges
revoke all on public.projects, public.workspaces, public.app_admins, public.project_members, public.project_invites,
  public.directory_people, public.project_revs from anon;
revoke truncate, trigger, references on public.projects, public.workspaces, public.app_admins, public.project_members,
  public.project_invites, public.directory_people, public.project_revs from authenticated;
