// Run with: npm test
// Work-in-progress limits on board columns (src/lib/wip.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { wipHits, wipOf, wipLoad } = await vite.ssrLoadModule('/src/lib/wip.js');
const { seedWorkspace } = await vite.ssrLoadModule('/src/lib/seed.js');
const { toWorkspace } = await vite.ssrLoadModule('/src/lib/migrate.js');
const { makeTask } = await vite.ssrLoadModule('/src/lib/tasks.js');

const W0 = toWorkspace(seedWorkspace());
// one sprint with `inProg` leaf items in progress and two to do (one of them a parent with a child)
function setup(limit, inProg = 2) {
  const p = structuredClone(W0.projects[0]);
  p.statuses.find((s) => s.id === 'progress').wip = limit;
  const sp = p.sprints[0];
  sp.tasks = [];
  for (let i = 0; i < inProg; i++) sp.tasks.push(makeTask(p, { name: 'P' + i, status: 'progress' }));
  const A = makeTask(p, { name: 'A', status: 'todo' });
  const Par = makeTask(p, { name: 'Parent', status: 'todo' });
  const Kid = makeTask(p, { name: 'Kid', status: 'todo', parent: Par.id });
  sp.tasks.push(A, Par, Kid);
  return { p, sp, A, Par, Kid };
}

test('no limit, no hits; done statuses never have a limit', () => {
  const { p, A } = setup(null);
  assert.equal(wipOf(p, 'progress'), null);
  assert.deepEqual(wipHits(p, [A.id], 'progress'), []);
  p.statuses.find((s) => s.id === 'done').wip = 1;
  assert.equal(wipOf(p, 'done'), null);
});

test('moving into a column with room is fine, going over is reported', () => {
  const { p, A, Kid } = setup(3, 2);
  assert.deepEqual(wipHits(p, [A.id], 'progress'), []);
  const h = wipHits(p, [A.id, Kid.id], 'progress');
  assert.equal(h.length, 1);
  assert.equal(h[0].now.n, 2);
  assert.equal(h[0].after.n, 4);
});

test('parents are not on the board, so they do not count', () => {
  const { p, sp, Par } = setup(2, 2);
  assert.deepEqual(wipHits(p, [Par.id], 'progress'), []);
  assert.equal(wipLoad(sp.tasks, 'todo').n, 2); // A and Kid, not Parent
});

test('an item already in the status does not count twice', () => {
  const { p, sp } = setup(2, 2);
  assert.deepEqual(wipHits(p, [sp.tasks[0].id], 'progress'), []);
});

test('a new item counts against its sprint', async () => {
  const { p, sp } = setup(2, 2);
  const { wipHitsAdd } = await vite.ssrLoadModule('/src/lib/wip.js');
  assert.equal(wipHitsAdd(p, sp.id, 'progress', 0).length, 1);
  assert.equal(wipHitsAdd(p, sp.id, 'todo', 0).length, 0);
});

const { wipHoursOf, wipHitsEffort, wipText } = await vite.ssrLoadModule('/src/lib/wip.js');
function hoursSetup(items, hours) {
  const { p, sp, A } = setup(items, 2);
  p.statuses.find((s) => s.id === 'progress').wipHours = hours;
  sp.tasks.filter((t) => t.status === 'progress').forEach((t) => { t.effort = 5; }); // 10 h in progress
  A.effort = 4;
  return { p, sp, A };
}

test('hours limit: reached first while the item limit still has room', () => {
  const { p, A } = hoursSetup(5, 12);
  assert.equal(wipHoursOf(p, 'progress'), 12);
  const h = wipHits(p, [A.id], 'progress');
  assert.equal(h.length, 1);
  assert.equal(h[0].hours, true);
  assert.equal(h[0].items, false);
  assert.match(wipText(h), /hours limit: 14 h of work \(limit 12 h\)/);
});

test('item limit reached first while hours have room', () => {
  const { p, A } = hoursSetup(2, 100);
  const h = wipHits(p, [A.id], 'progress');
  assert.equal(h[0].items, true);
  assert.equal(h[0].hours, false);
  assert.match(wipText(h), /item limit/);
});

test('both limits broken are both named', () => {
  const { p, A } = hoursSetup(2, 12);
  assert.match(wipText(wipHits(p, [A.id], 'progress')), /item and hours limits/);
});

test('a new item with hours and a higher estimate count against the hours limit', async () => {
  const { p, sp } = hoursSetup(10, 12);
  const { wipHitsAdd } = await vite.ssrLoadModule('/src/lib/wip.js');
  assert.equal(wipHitsAdd(p, sp.id, 'progress', 1).length, 0);
  assert.equal(wipHitsAdd(p, sp.id, 'progress', 3).length, 1);
  const inProg = sp.tasks.find((t) => t.status === 'progress');
  assert.equal(wipHitsEffort(p, [inProg.id], 7).length, 0); // 12 h exactly is allowed
  assert.equal(wipHitsEffort(p, [inProg.id], 8).length, 1);
  assert.equal(wipHitsEffort(p, [inProg.id], 2).length, 0); // lower estimate never warns
});
