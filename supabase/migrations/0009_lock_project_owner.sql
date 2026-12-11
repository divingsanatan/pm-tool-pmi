-- Closes a loophole: a Team member could set projects.user_id to their own id (the edit policy allowed any column),
-- and the read policy also let the "owner" read the project. Removed from the project, that person kept reading it.
-- Access now comes only from the Admin role or a row in project_members. user_id stays as a record of who created the project.
-- Checked before writing: every project's user_id is an Admin, so nobody loses access.
-- Run once in Supabase > SQL Editor > New query > paste > Run. Safe to run again.

-- 1) Nobody can change who owns a project. The app only ever updates these five columns.
revoke update on public.projects from anon, authenticated;
grant update (id, position, name, data, rev) on public.projects to authenticated;

-- 2) Reading a project needs a role on it (Admin, pm, member or viewer); being the stored owner is no longer enough.
drop policy if exists "projects read" on public.projects;
create policy "projects read" on public.projects for select to authenticated
  using (public.project_role(id) is not null);

-- 3) Same rule for attachments. The owner clause here compared against the project's name, not the file path,
--    so it never matched; it is removed so that it cannot start matching after a later "fix".
drop policy if exists "attachments read" on storage.objects;
drop policy if exists "attachments add" on storage.objects;
drop policy if exists "attachments remove" on storage.objects;

create policy "attachments read" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and public.project_role((storage.foldername(name))[1]) is not null);

create policy "attachments add" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.project_role((storage.foldername(name))[1]) in ('admin', 'pm', 'member'));

create policy "attachments remove" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and public.project_role((storage.foldername(name))[1]) in ('admin', 'pm', 'member'));
