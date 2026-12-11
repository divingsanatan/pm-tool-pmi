import { toWorkspace } from './migrate';
import { canEdit, roleOf } from './access';
import { mergeProject } from './merge';
import { normalize } from './calc';

// Cloud storage: one row per project in public.projects (the whole project as JSONB) plus one
// public.workspaces row for navigation. `state` remembers what the cloud already holds so that
// only changed projects are sent. Every update is guarded by `rev`, so a stale tab or device can
// never overwrite newer data. When someone else saved the same project first, this device downloads their version, merges
// both sets of edits (lib/merge.js) and saves the merged project, so neither person loses work.

export class ConflictError extends Error {
  constructor() {
    super('This workspace was changed somewhere else.');
    this.conflict = true;
  }
}

export const newSyncState = () => ({ projects: {}, nav: '' });

const nameOf = (p) => (p.meta && p.meta.name) || '';
const rowOf = (p, i) => ({ id: p.id, position: i, name: nameOf(p), data: p });

// The database functions from migration 0010 (budget data only for Admins and Project Managers). Until that migration is
// run the app falls back to reading and updating the projects table directly, as before.
export const noFunction = (e) => !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function/i.test(e.message || ''));

// Every project this person may open. Team members and Viewers receive them without the budget data.
export async function loadProjects(sb) {
  const r = await sb.rpc('load_projects');
  if (!noFunction(r.error)) return r;
  return sb.from('projects').select('id,data,rev,position').order('position', { ascending: true });
}

// One project as this person may see it ({ data, rev }), or null if it is gone or they lost access
async function loadProject(sb, id) {
  const r = await sb.rpc('load_project', { pid: id });
  if (!noFunction(r.error)) {
    if (r.error) throw r.error;
    const row = Array.isArray(r.data) ? r.data[0] : r.data;
    return row ? { data: row.data, rev: row.rev } : null;
  }
  const cur = await sb.from('projects').select('data,rev').eq('id', id).maybeSingle();
  if (cur.error) throw cur.error;
  return cur.data || null;
}

// Saves a project if the cloud still holds revision `rev`. Returns true if saved, false if someone else saved first.
async function saveProject(sb, data, i, rev, admin) {
  const r = await sb.rpc('save_project', { pid: data.id, d: data, expected_rev: rev, pos: admin ? i : null });
  if (!noFunction(r.error)) {
    if (r.error) throw r.error;
    return r.data != null;
  }
  const row = { ...rowOf(data, i), rev: rev + 1 };
  if (!admin) delete row.position; // a shared project keeps the position the Admin gave it
  const up = await sb.from('projects').update(row).eq('id', data.id).eq('rev', rev).select('rev');
  if (up.error) throw up.error;
  return !!(up.data && up.data.length);
}

export async function fetchCloud(sb, userId) {
  const [pr, wr, ad, mb] = await Promise.all([
    loadProjects(sb),
    sb.from('workspaces').select('nav').maybeSingle(),
    sb.from('app_admins').select('user_id').maybeSingle(),
    sb.from('project_members').select('project_id,role').eq('user_id', userId),
  ]);
  if (pr.error) throw pr.error;
  if (wr.error) throw wr.error;
  // If the sharing tables are not set up yet (migration 0003 not run) the app keeps working as before: the signed-in person is the Admin.
  const missing = (e) => e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message || ''));
  const legacy = missing(ad.error) || missing(mb.error);
  if (!legacy && ad.error) throw ad.error;
  if (!legacy && mb.error) throw mb.error;
  const roles = {};
  (mb.data || []).forEach((m) => { roles[m.project_id] = m.role; });
  const access = { admin: legacy ? true : !!ad.data, roles };
  return { rows: pr.data || [], navRow: wr.data || null, access };
}

// Turns an invitation for this person's email into a membership (does nothing if there is none)
export async function claimInvites(sb) {
  try {
    const r = await sb.rpc('claim_invites');
    return r.error ? 0 : r.data || 0;
  } catch (e) {
    return 0;
  }
}

// Rows -> normalized workspace (null if the stored data is not in the expected shape)
export function workspaceFromRows(rows, navRow) {
  if (!rows.length) return null;
  const projects = rows.map((r) => ({ ...r.data, id: r.id }));
  return toWorkspace({ v: 3, projects, nav: (navRow && navRow.nav) || {} });
}

// Remember what the cloud holds for this workspace
export function markSynced(state, w, rows) {
  const revs = {};
  const pos = {};
  rows.forEach((r) => { revs[r.id] = r.rev; pos[r.id] = r.position; });
  state.projects = {};
  w.projects.forEach((p, i) => {
    state.projects[p.id] = { json: JSON.stringify(p), pos: pos[p.id] == null ? i : pos[p.id], rev: revs[p.id] || 1 };
  });
  state.nav = JSON.stringify(w.nav);
}

// First upload: the cloud is empty, send the whole workspace
export async function createCloud(sb, state, userId, w) {
  const rows = w.projects.map((p, i) => ({ ...rowOf(p, i), rev: 1 }));
  const ins = await sb.from('projects').insert(rows);
  if (ins.error) throw ins.error;
  const nav = await sb.from('workspaces').upsert({ user_id: userId, nav: w.nav }, { onConflict: 'user_id' });
  if (nav.error) throw nav.error;
  markSynced(state, w, rows.map((r) => ({ id: r.id, rev: 1, position: r.position })));
}

// Send what changed since the last push
// Returns the projects that had to be merged with someone else's edits ([{ id, sent, data }]): the screen should show `data`.
export async function pushCloud(sb, state, userId, w, access) {
  const merged = [];
  const ids = new Set(w.projects.map((p) => p.id));
  const admin = !!(access && access.admin);

  for (const id of Object.keys(state.projects)) {
    if (ids.has(id) || !admin) continue; // only an Admin deletes projects
    const del = await sb.from('projects').delete().eq('id', id);
    if (del.error) throw del.error;
    delete state.projects[id];
  }

  for (let i = 0; i < w.projects.length; i++) {
    const p = w.projects[i];
    const json = JSON.stringify(p);
    const prev = state.projects[p.id];
    if (prev && prev.json === json && (prev.pos === i || !admin)) continue; // only an Admin's ordering is saved
    if (!canEdit(roleOf(access, p.id))) continue; // a Viewer's copy is never sent back

    if (!prev) {
      if (!admin) continue; // only an Admin creates projects
      const ins = await sb.from('projects').insert({ ...rowOf(p, i), rev: 1 });
      if (ins.error) {
        if (ins.error.code === '23505') throw new ConflictError();
        throw ins.error;
      }
      state.projects[p.id] = { json, pos: i, rev: 1 };
    } else {
      const saved = await saveMerging(sb, p, i, prev, admin);
      state.projects[p.id] = { json: JSON.stringify(saved.data), pos: admin ? i : prev.pos, rev: saved.rev };
      if (saved.merged) merged.push({ id: p.id, sent: p, data: saved.data });
    }
  }

  const nav = JSON.stringify(w.nav);
  if (nav !== state.nav) {
    const up = await sb.from('workspaces').upsert({ user_id: userId, nav: w.nav }, { onConflict: 'user_id' });
    if (up.error) throw up.error;
    state.nav = nav;
  }
  return merged;
}

const MERGE_TRIES = 5;

// Save one project guarded by its revision. If someone else saved it first, fetch theirs, merge, and try again.
async function saveMerging(sb, p, i, prev, admin) {
  let base = prev.json ? JSON.parse(prev.json) : null;
  let data = p;
  let rev = prev.rev;
  let merged = false;
  for (let n = 0; n < MERGE_TRIES; n++) {
    if (await saveProject(sb, data, i, rev, admin)) return { data, rev: rev + 1, merged };

    // Someone else saved this project since we last saw it
    const cur = await loadProject(sb, p.id);
    if (!cur) throw new ConflictError(); // deleted, or this person no longer has access
    const theirs = { ...cur.data, id: p.id };
    const next = mergeProject(base, data, theirs);
    normalize(next);
    base = theirs; // if this try is beaten too, the next merge starts from what we just merged with
    data = next;
    rev = cur.rev;
    merged = true;
  }
  throw new ConflictError();
}
