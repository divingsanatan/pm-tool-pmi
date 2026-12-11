-- Budget data is for Admins and Project Managers only, enforced by the database (not just hidden on screen).
--
-- Protected parts of a project: budget lines, cost ledger, budget team, reserves, weekly tracker, change requests, baselines,
-- each stakeholder's hourly rate, and the activity entries about them (budget and change entries, and rate changes).
--
-- How:
-- * Team members and Viewers no longer read public.projects directly. They load projects through load_projects() /
--   load_project(), which remove the protected parts before anything leaves the database.
-- * Nobody updates public.projects directly any more. Every save goes through save_project(). When a Team member saves,
--   the protected parts are put back from the stored copy, so a member can neither see, change nor wipe them. Activity
--   entries that already exist are also taken from the stored copy, so past entries cannot be rewritten.
-- * public.project_revs holds only each project's revision and position. Everyone with a role on a project can read it,
--   and it is in the realtime publication, so live updates keep working for every role.
--
-- Run once in Supabase > SQL Editor > New query > paste > Run. Safe to run again.

-- 1) What a Team member or Viewer receives -----------------------------------------------------------------------------

-- true for an activity entry that only Admins and Project Managers may see
create or replace function public.finance_entry(e jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(e->>'cat', '') in ('budget', 'change')
      or (coalesce(e->>'cat', '') = 'people' and (
            coalesce(e->>'text', '') like '%: Rate %'
         or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(e->'d') = 'array' then e->'d' else '[]'::jsonb end) x where x->>'f' = 'Rate')))
$$;

create or replace function public.strip_finance(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select (d - 'reserve')
    || jsonb_build_object(
         'lines', '[]'::jsonb, 'ledger', '[]'::jsonb, 'team', '[]'::jsonb,
         'report', '[]'::jsonb, 'cr', '[]'::jsonb, 'baselines', '[]'::jsonb,
         'people', coalesce((select jsonb_agg(p - 'rate' order by n)
                             from jsonb_array_elements(case when jsonb_typeof(d->'people') = 'array' then d->'people' else '[]'::jsonb end)
                                  with ordinality as t(p, n)), '[]'::jsonb),
         'activity', coalesce((select jsonb_agg(e order by n)
                               from jsonb_array_elements(case when jsonb_typeof(d->'activity') = 'array' then d->'activity' else '[]'::jsonb end)
                                    with ordinality as t(e, n)
                               where not public.finance_entry(e)), '[]'::jsonb))
$$;

-- A Team member's save, with the protected parts taken from the stored copy (`old`)
create or replace function public.restore_finance(new_d jsonb, old_d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  with
  oldp as (select p from jsonb_array_elements(case when jsonb_typeof(old_d->'people') = 'array' then old_d->'people' else '[]'::jsonb end) p),
  newp as (select p, n from jsonb_array_elements(case when jsonb_typeof(new_d->'people') = 'array' then new_d->'people' else '[]'::jsonb end) with ordinality t(p, n)),
  olda as (select e, n from jsonb_array_elements(case when jsonb_typeof(old_d->'activity') = 'array' then old_d->'activity' else '[]'::jsonb end) with ordinality t(e, n)),
  newa as (select e, n from jsonb_array_elements(case when jsonb_typeof(new_d->'activity') = 'array' then new_d->'activity' else '[]'::jsonb end) with ordinality t(e, n)),
  -- every activity entry: the stored version of entries that already existed, the member's new entries, and the stored
  -- protected entries the member never received
  acts as (
    select coalesce(o.e, a.e) as e from newa a left join olda o on o.e->>'id' = a.e->>'id'
    union all
    select o.e from olda o where public.finance_entry(o.e) and not exists (select 1 from newa a where a.e->>'id' = o.e->>'id')
  ),
  kept as (select e from acts order by e->>'at' desc nulls last, e->>'id' desc limit 1000)
  select (new_d - 'reserve' - 'lines' - 'ledger' - 'team' - 'report' - 'cr' - 'baselines')
    || jsonb_strip_nulls(jsonb_build_object(
         'reserve', old_d->'reserve', 'lines', old_d->'lines', 'ledger', old_d->'ledger', 'team', old_d->'team',
         'report', old_d->'report', 'cr', old_d->'cr', 'baselines', old_d->'baselines'))
    || jsonb_build_object(
         'people', coalesce((select jsonb_agg(
                               case when o.p is null then n.p - 'rate'
                                    when o.p ? 'rate' then (n.p - 'rate') || jsonb_build_object('rate', o.p->'rate')
                                    else n.p - 'rate' end order by n.n)
                             from newp n left join oldp o on o.p->>'id' = n.p->>'id'), '[]'::jsonb),
         'activity', coalesce((select jsonb_agg(e order by e->>'at', e->>'id') from kept), '[]'::jsonb))
$$;

-- 2) Loading -----------------------------------------------------------------------------------------------------------

create or replace function public.load_projects()
returns table (id text, rev int, "position" int, data jsonb)
language sql stable security definer set search_path = '' as $$
  select p.id, p.rev, p.position,
         case when public.project_role(p.id) in ('admin', 'pm') then p.data else public.strip_finance(p.data) end
  from public.projects p
  where public.project_role(p.id) is not null
  order by p.position, p.id
$$;

create or replace function public.load_project(pid text)
returns table (id text, rev int, data jsonb)
language sql stable security definer set search_path = '' as $$
  select p.id, p.rev,
         case when public.project_role(p.id) in ('admin', 'pm') then p.data else public.strip_finance(p.data) end
  from public.projects p
  where p.id = pid and public.project_role(p.id) is not null
$$;

-- 3) Saving ------------------------------------------------------------------------------------------------------------

-- Saves a project if it is still at `expected_rev`. Returns the new revision, or null if someone else saved first
-- (the app then loads theirs, merges and tries again). Only an Admin's `pos` (project order) is stored.
create or replace function public.save_project(pid text, d jsonb, expected_rev int, pos int default null)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  r text := public.project_role(pid);
  cur public.projects%rowtype;
  next_d jsonb;
begin
  if r is null or r not in ('admin', 'pm', 'member') then raise exception 'not allowed' using errcode = '42501'; end if;
  if d is null or jsonb_typeof(d) <> 'object' then raise exception 'bad project data'; end if;
  select * into cur from public.projects where id = pid for update;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  if cur.rev <> expected_rev then return null; end if;
  next_d := case when r = 'member' then public.restore_finance(d, cur.data) else d end;
  next_d := next_d || jsonb_build_object('id', pid);
  update public.projects
     set data = next_d,
         name = coalesce(next_d->'meta'->>'name', ''),
         rev = cur.rev + 1,
         position = case when r = 'admin' and pos is not null then pos else cur.position end
   where id = pid;
  return cur.rev + 1;
end $$;

-- 4) Revision numbers for the background check and live updates --------------------------------------------------------

create table if not exists public.project_revs (
  project_id text primary key references public.projects (id) on delete cascade,
  rev int not null,
  position int not null default 0
);
alter table public.project_revs enable row level security;
drop policy if exists "revs read" on public.project_revs;
create policy "revs read" on public.project_revs for select to authenticated
  using (public.project_role(project_id) is not null);
revoke all on public.project_revs from anon, authenticated;
grant select on public.project_revs to authenticated;

create or replace function public.sync_project_rev() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.project_revs (project_id, rev, position) values (new.id, new.rev, new.position)
  on conflict (project_id) do update set rev = excluded.rev, position = excluded.position;
  return null;
end $$;
revoke execute on function public.sync_project_rev() from public, anon, authenticated;

drop trigger if exists projects_sync_rev on public.projects;
create trigger projects_sync_rev after insert or update of rev, position on public.projects
  for each row execute function public.sync_project_rev();

insert into public.project_revs (project_id, rev, position)
select id, rev, position from public.projects
on conflict (project_id) do update set rev = excluded.rev, position = excluded.position;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'project_revs') then
    alter publication supabase_realtime add table public.project_revs;
  end if;
end $$;

-- 5) Direct access to public.projects ----------------------------------------------------------------------------------

-- Only Admins and Project Managers read the table itself (everyone else uses load_projects)
drop policy if exists "projects read" on public.projects;
create policy "projects read" on public.projects for select to authenticated
  using (public.project_role(id) in ('admin', 'pm'));

-- No direct updates at all: saving goes through save_project
revoke update on public.projects from anon, authenticated;
drop policy if exists "projects edit" on public.projects;

-- 6) Who may call what -------------------------------------------------------------------------------------------------

revoke execute on function public.finance_entry(jsonb) from public, anon;
revoke execute on function public.strip_finance(jsonb) from public, anon;
revoke execute on function public.restore_finance(jsonb, jsonb) from public, anon;
revoke execute on function public.load_projects() from public, anon;
revoke execute on function public.load_project(text) from public, anon;
revoke execute on function public.save_project(text, jsonb, int, int) from public, anon;
grant execute on function public.load_projects() to authenticated;
grant execute on function public.load_project(text) to authenticated;
grant execute on function public.save_project(text, jsonb, int, int) to authenticated;
-- the helpers are used inside the functions above; nobody needs to call them directly
revoke execute on function public.finance_entry(jsonb) from authenticated;
revoke execute on function public.strip_finance(jsonb) from authenticated;
revoke execute on function public.restore_finance(jsonb, jsonb) from authenticated;
