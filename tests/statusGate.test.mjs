// Run with: npm test
// The dependency warning on a status change (statusGate in src/lib/deps.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { statusGate } = await vite.ssrLoadModule('/src/lib/deps.js');
const { seedWorkspace } = await vite.ssrLoadModule('/src/lib/seed.js');
const { toWorkspace } = await vite.ssrLoadModule('/src/lib/migrate.js');
const { makeTask, firstOpenStatus } = await vite.ssrLoadModule('/src/lib/tasks.js');

const W0 = toWorkspace(seedWorkspace());
// a project with one sprint holding A and B, B waiting on A with the given type
function setup(type, aStatus, bStatus) {
  const p = structuredClone(W0.projects[0]);
  const sp = p.sprints[0];
  const open = firstOpenStatus(p);
  const A = makeTask(p, { name: 'A', status: aStatus || open });
  const B = makeTask(p, { name: 'B', status: bStatus || open, deps: [{ id: 'd1', pred: A.id, type, lag: 0 }] });
  delete A.pct; delete B.pct;
  sp.tasks.push(A, B);
  return { p, A, B };
}

test('FS: B to Done while A is open is reported', () => {
  const { p, B } = setup('FS');
  assert.equal(statusGate(p, [B.id], 'done').length, 1);
});
test('FS: B to In progress while A is open is reported', () => {
  const { p, B } = setup('FS');
  assert.equal(statusGate(p, [B.id], 'progress').length, 1);
});
test('FS: nothing when A is Done, or when A goes Done in the same change', () => {
  let { p, A, B } = setup('FS', 'done');
  assert.equal(statusGate(p, [B.id], 'done').length, 0);
  ({ p, A, B } = setup('FS'));
  assert.equal(statusGate(p, [A.id, B.id], 'done').length, 0);
});
test('FS: a link already broken is not reported again', () => {
  const { p, B } = setup('FS', null, 'progress');
  assert.equal(statusGate(p, [B.id], 'done').length, 0);
});
test('SS: In progress is fine once A has started', () => {
  const { p, B } = setup('SS', 'progress');
  assert.equal(statusGate(p, [B.id], 'progress').length, 0);
  const s = setup('SS');
  assert.equal(statusGate(s.p, [s.B.id], 'progress').length, 1);
});
test('FF and SF only care about finishing', () => {
  for (const t of ['FF', 'SF']) {
    const { p, B } = setup(t);
    assert.equal(statusGate(p, [B.id], 'progress').length, 0, t);
    assert.equal(statusGate(p, [B.id], 'done').length, 1, t);
  }
  const { p, B } = setup('SF', 'progress');
  assert.equal(statusGate(p, [B.id], 'done').length, 0);
});
