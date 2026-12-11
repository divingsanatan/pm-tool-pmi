-- "Who am I in this project?" for the personal "My work" insights on the Dashboard.
-- A stakeholder is linked to a directory entry (people[].dirId) and the directory entry has the person's email. This returns,
-- for the signed-in person only, the stakeholder they are in each project they can open. Team members cannot read the
-- directory itself, so this is a function that returns only their own match.
-- Run once in Supabase > SQL Editor > New query > paste > Run. Safe to run again.

create or replace function public.my_people()
returns table (project_id text, person_id text)
language sql stable security definer set search_path = '' as $$
  select p.id, x->>'id'
  from public.projects p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p.data->'people') = 'array' then p.data->'people' else '[]'::jsonb end) x
  join public.directory_people dp on dp.id = x->>'dirId'
  join auth.users u on u.id = (select auth.uid())
  where public.project_role(p.id) is not null
    and u.email_confirmed_at is not null
    and dp.email <> ''
    and lower(dp.email) = lower(u.email)
$$;

revoke execute on function public.my_people() from public, anon;
grant execute on function public.my_people() to authenticated;
