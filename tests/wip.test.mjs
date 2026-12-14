// Run with: npm test
// Work-in-progress limits on board columns (src/lib/wip.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { wipHits, wipOf, wipCount } = await vite.ssrLoadModule('/src/lib/wip.js');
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
  assert.equal(h[0].now, 2);
  assert.equal(h[0].after, 4);
});

test('parents are not on the board, so they do not count', () => {
  const { p, sp, Par } = setup(2, 2);
  assert.deepEqual(wipHits(p, [Par.id], 'progress'), []);
  assert.equal(wipCount(sp.tasks, 'todo'), 2); // A and Kid, not Parent
});

test('an item already in the status does not count twice', () => {
  const { p, sp } = setup(2, 2);
  assert.deepEqual(wipHits(p, [sp.tasks[0].id], 'progress'), []);
});

test('a new item counts against its sprint', () => {
  const { p, sp } = setup(2, 2);
  assert.equal(wipHits(p, [], 'progress', { [sp.id]: 1 }).length, 1);
  assert.equal(wipHits(p, [], 'progress', { [sp.id]: 0 }).length, 0);
});
