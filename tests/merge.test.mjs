// Run with: npm test
// Loads the app's own modules through Vite, then checks the merge and the save-with-retry against a fake database.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { mergeProject } = await vite.ssrLoadModule('/src/lib/merge.js');
const { pushCloud, markSynced, newSyncState } = await vite.ssrLoadModule('/src/lib/cloud.js');
const { seedWorkspace } = await vite.ssrLoadModule('/src/lib/seed.js');
const { toWorkspace } = await vite.ssrLoadModule('/src/lib/migrate.js');
const { makeTask } = await vite.ssrLoadModule('/src/lib/tasks.js');

const W0 = toWorkspace(seedWorkspace());
const base = () => structuredClone(W0.projects[0]);
const allTasks = (p) => [p.backlog, ...p.sprints].flatMap((c) => c.tasks);
const task = (p, id) => allTasks(p).find((t) => t.id === id);
const listOf = (p, id) => [p.backlog, ...p.sprints].find((c) => c.tasks.some((t) => t.id === id));

test('edits to different work items are both kept', () => {
  const b = base(), o = base(), t = base();
  const [x, y] = allTasks(b);
  task(o, x.id).name = 'ours';
  task(t, y.id).name = 'theirs';
  const m = mergeProject(b, o, t);
  assert.equal(task(m, x.id).name, 'ours');
  assert.equal(task(m, y.id).name, 'theirs');
});

test('different fields of the same work item are both kept', () => {
  const b = base(), o = base(), t = base();
  const x = allTasks(b)[0];
  task(o, x.id).name = 'renamed';
  task(t, x.id).priority = 'high';
  const m = mergeProject(b, o, t);
  assert.equal(task(m, x.id).name, 'renamed');
  assert.equal(task(m, x.id).priority, 'high');
});

test('same field edited on both sides: this device wins', () => {
  const b = base(), o = base(), t = base();
  const x = allTasks(b)[0];
  task(o, x.id).name = 'mine';
  task(t, x.id).name = 'yours';
  assert.equal(task(mergeProject(b, o, t), x.id).name, 'mine');
});

test('work items added on both sides are kept, colliding codes renumbered', () => {
  const b = base(), o = base(), t = base();
  const a = makeTask(o, { name: 'A' }); o.backlog.tasks.push(a);
  const c = makeTask(t, { name: 'C' }); t.backlog.tasks.push(c);
  assert.equal(a.code, c.code); // both took the same number
  const m = mergeProject(b, o, t);
  assert.ok(task(m, a.id) && task(m, c.id));
  assert.equal(task(m, c.id).code, c.code); // theirs keeps it
  assert.notEqual(task(m, a.id).code, c.code); // ours gets a new one
  const codes = allTasks(m).map((x) => x.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(m.counter > Math.max(o.counter, t.counter) - 1);
});

test('a delete on one side and an edit elsewhere on the other', () => {
  const b = base(), o = base(), t = base();
  const [x, y] = allTasks(b);
  const L = listOf(o, x.id); L.tasks = L.tasks.filter((z) => z.id !== x.id);
  task(t, y.id).name = 'edited';
  const m = mergeProject(b, o, t);
  assert.equal(task(m, x.id), undefined);
  assert.equal(task(m, y.id).name, 'edited');
});

test('a work item moved on one side keeps the edit made on the other', () => {
  const b = base(), o = base(), t = base();
  assert.ok(b.sprints.length >= 1);
  const x = allTasks(b).find((z) => listOf(b, z.id) !== b.sprints[0]);
  const from = listOf(o, x.id);
  const moved = from.tasks.find((z) => z.id === x.id);
  from.tasks = from.tasks.filter((z) => z.id !== x.id);
  o.sprints[0].tasks.push(moved);
  task(t, x.id).name = 'edited by them';
  const m = mergeProject(b, o, t);
  assert.equal(allTasks(m).filter((z) => z.id === x.id).length, 1);
  assert.equal(listOf(m, x.id).id, o.sprints[0].id);
  assert.equal(task(m, x.id).name, 'edited by them');
});

test('activity entries from both sides are kept, in time order', () => {
  const b = base(), o = base(), t = base();
  o.activity = (o.activity || []).concat({ id: 'o1', at: '2030-01-01T00:00:02Z', text: 'ours' });
  t.activity = (t.activity || []).concat({ id: 't1', at: '2030-01-01T00:00:01Z', text: 'theirs' });
  const m = mergeProject(b, o, t);
  const ids = m.activity.map((a) => a.id);
  assert.ok(ids.indexOf('t1') >= 0 && ids.indexOf('t1') < ids.indexOf('o1'));
});

// Fake Supabase table with the same revision guard as the real update
function fakeDb(rows) {
  const db = new Map(rows.map((r) => [r.id, structuredClone(r)]));
  const q = () => {
    const f = { filters: {}, op: 'select', row: null };
    const run = async () => {
      const match = [...db.values()].filter((r) => Object.entries(f.filters).every(([k, v]) => r[k] === v));
      if (f.op === 'update') {
        match.forEach((r) => Object.assign(r, structuredClone(f.row)));
        return { data: match.map((r) => ({ rev: r.rev })), error: null };
      }
      return { data: f.single ? (match[0] ? structuredClone(match[0]) : null) : match.map((r) => structuredClone(r)), error: null };
    };
    const api = {
      update(row) { f.op = 'update'; f.row = row; return api; },
      select() { return api; },
      eq(k, v) { f.filters[k] = v; return api; },
      maybeSingle() { f.single = true; return run(); },
      then(res, rej) { return run().then(res, rej); },
    };
    return api;
  };
  // the database functions of migration 0010, with the same revision guard
  const rpc = async (name, a) => {
    const r = db.get(a && a.pid);
    if (name === 'load_project') return { data: r ? [{ id: r.id, rev: r.rev, data: structuredClone(r.data) }] : [], error: null };
    if (name === 'save_project') {
      if (!r || r.rev !== a.expected_rev) return { data: null, error: null };
      Object.assign(r, { data: structuredClone(a.d), name: a.d.meta.name, rev: r.rev + 1 });
      if (a.pos != null) r.position = a.pos;
      return { data: r.rev, error: null };
    }
    return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
  };
  return { db, sb: { from: () => q(), rpc } };
}

// The same database before migration 0010: the functions do not exist yet
function oldDb(rows) {
  const f = fakeDb(rows);
  f.sb.rpc = async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.save_project' } });
  return f;
}

test('two devices saving at once: the second merges instead of failing', async () => {
  const p = base();
  const { db, sb } = fakeDb([{ id: p.id, position: 0, name: p.meta.name, data: p, rev: 1 }]);
  const acc = { admin: true, roles: {} };
  const devA = newSyncState(), devB = newSyncState();
  const wA = { projects: [structuredClone(p)], nav: W0.nav };
  const wB = { projects: [structuredClone(p)], nav: W0.nav };
  markSynced(devA, wA, [{ id: p.id, rev: 1, position: 0 }]);
  markSynced(devB, wB, [{ id: p.id, rev: 1, position: 0 }]);
  devA.nav = devB.nav = JSON.stringify(W0.nav);
  const [x, y] = allTasks(p);
  task(wA.projects[0], x.id).name = 'from A';
  task(wB.projects[0], y.id).name = 'from B';

  const mA = await pushCloud(sb, devA, 'u', wA, acc);
  assert.equal(mA.length, 0);
  const mB = await pushCloud(sb, devB, 'u', wB, acc); // A saved first: B's revision is stale
  assert.equal(mB.length, 1);
  const row = db.get(p.id);
  assert.equal(row.rev, 3);
  assert.equal(task(row.data, x.id).name, 'from A');
  assert.equal(task(row.data, y.id).name, 'from B');
  assert.equal(devB.projects[p.id].rev, 3);
  assert.equal(task(mB[0].data, x.id).name, 'from A'); // B's screen gets A's edit
});

test('before migration 0010 the same save still works through the table', async () => {
  const p = base();
  const { db, sb } = oldDb([{ id: p.id, position: 0, name: p.meta.name, data: p, rev: 1 }]);
  const acc = { admin: true, roles: {} };
  const devA = newSyncState(), devB = newSyncState();
  const wA = { projects: [structuredClone(p)], nav: W0.nav };
  const wB = { projects: [structuredClone(p)], nav: W0.nav };
  markSynced(devA, wA, [{ id: p.id, rev: 1, position: 0 }]);
  markSynced(devB, wB, [{ id: p.id, rev: 1, position: 0 }]);
  devA.nav = devB.nav = JSON.stringify(W0.nav);
  const [x, y] = allTasks(p);
  task(wA.projects[0], x.id).name = 'from A';
  task(wB.projects[0], y.id).name = 'from B';

  const mA = await pushCloud(sb, devA, 'u', wA, acc);
  assert.equal(mA.length, 0);
  const mB = await pushCloud(sb, devB, 'u', wB, acc); // A saved first: B's revision is stale
  assert.equal(mB.length, 1);
  const row = db.get(p.id);
  assert.equal(row.rev, 3);
  assert.equal(task(row.data, x.id).name, 'from A');
  assert.equal(task(row.data, y.id).name, 'from B');
  assert.equal(devB.projects[p.id].rev, 3);
  assert.equal(task(mB[0].data, x.id).name, 'from A'); // B's screen gets A's edit
});

test('a work item moved by them keeps the edit made here', () => {
  const b = base(), o = base(), t = base();
  const x = allTasks(b).find((z) => listOf(b, z.id) !== b.sprints[0]);
  const from = listOf(t, x.id);
  const moved = from.tasks.find((z) => z.id === x.id);
  from.tasks = from.tasks.filter((z) => z.id !== x.id);
  t.sprints[0].tasks.push(moved);
  task(o, x.id).name = 'edited here';
  const m = mergeProject(b, o, t);
  assert.equal(allTasks(m).filter((z) => z.id === x.id).length, 1);
  assert.equal(listOf(m, x.id).id, t.sprints[0].id);
  assert.equal(task(m, x.id).name, 'edited here');
});

test('the same work item moved to different sprints on both sides ends up once, where this device put it', () => {
  const b = base(), o = base(), t = base();
  const x = b.backlog.tasks[0] || allTasks(b)[0];
  const mv = (p, to) => { const f = listOf(p, x.id); const it = f.tasks.find((z) => z.id === x.id); f.tasks = f.tasks.filter((z) => z.id !== x.id); p.sprints[to].tasks.push(it); };
  mv(o, 0); mv(t, 1);
  const m = mergeProject(b, o, t);
  assert.equal(allTasks(m).filter((z) => z.id === x.id).length, 1);
  assert.equal(listOf(m, x.id).id, o.sprints[0].id);
});

test('a large project merges quickly', () => {
  const b = base();
  for (let i = 0; i < 400; i++) b.backlog.tasks.push(makeTask(b, { name: 'bulk ' + i, desc: 'x'.repeat(150) }));
  const o = structuredClone(b), t = structuredClone(b);
  o.backlog.tasks[5].name = 'o'; t.backlog.tasks[300].name = 't';
  const s = performance.now();
  const m = mergeProject(b, o, t);
  const ms = performance.now() - s;
  assert.ok(JSON.stringify(b).length > 100000);
  assert.equal(m.backlog.tasks[5].name, 'o');
  assert.equal(m.backlog.tasks[300].name, 't');
  assert.ok(ms < 500, 'took ' + ms + ' ms');
});
