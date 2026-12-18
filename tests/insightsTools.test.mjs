// Run with: npm test
// The AI insights connector's read-only tools (src/lib/insightsTools.js): who may use them and what each role gets.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const T = await vite.ssrLoadModule('/src/lib/insightsTools.js');
const { seedWorkspace } = await vite.ssrLoadModule('/src/lib/seed.js');
const { toWorkspace } = await vite.ssrLoadModule('/src/lib/migrate.js');

const rows = () => toWorkspace(seedWorkspace()).projects.map((p, i) => ({ id: p.id, rev: 1, position: i, data: JSON.parse(JSON.stringify(p)) }));
const ctxFor = (access) => T.buildContext(rows(), access, [], 'someone@example.com');

test('viewers and people with no role get nothing', () => {
  const r = rows();
  assert.equal(T.buildContext(r, { admin: false, roles: {} }, [], ''), null);
  assert.equal(T.buildContext(r, { admin: false, roles: { [r[0].id]: 'viewer' } }, [], ''), null);
});

test('a viewer in one project and a member in another sees only the member project', () => {
  const r = rows();
  if (r.length < 2) r.push({ ...r[0], id: 'other' });
  const ctx = T.buildContext(r, { admin: false, roles: { [r[0].id]: 'viewer', [r[1].id]: 'member' } }, [], '');
  assert.deepEqual(ctx.projects.map((p) => p.id), [r[1].id]);
});

test('every tool is marked read-only and runs for an admin', () => {
  const ctx = ctxFor({ admin: true, roles: {} });
  assert.ok(ctx.projects.length >= 1);
  const project = ctx.projects[0].id;
  T.TOOLS.forEach((t) => {
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.annotations.destructiveHint, false);
    const out = T.runTool(t.name, { project }, ctx);
    assert.ok(out && typeof out === 'object', t.name);
    assert.doesNotThrow(() => JSON.stringify(out));
  });
});

test('team members get no money figures and the budget tool refuses them', () => {
  const r = rows();
  const ctx = T.buildContext(r, { admin: false, roles: { [r[0].id]: 'member' } }, [], '');
  const project = r[0].id;
  assert.throws(() => T.runTool('budget', { project }, ctx), T.ToolError);
  ['project_status', 'sprint_status', 'risks', 'workload', 'overdue_work', 'blockers', 'list_projects'].forEach((n) => {
    const text = JSON.stringify(T.runTool(n, { project }, ctx));
    assert.doesNotMatch(text, /\$/, n);
    assert.doesNotMatch(text, /\b(SPI|CPI)\b/, n);
    assert.doesNotMatch(text, /"(expectedCost|budgetBAC|actualCost)":/, n);
  });
});

test('project managers get the budget tool', () => {
  const r = rows();
  const ctx = T.buildContext(r, { admin: false, roles: { [r[0].id]: 'pm' } }, [], '');
  const b = T.runTool('budget', { project: r[0].id }, ctx);
  assert.equal(b.yourRole, 'Project Manager');
  assert.ok(Array.isArray(b.headline));
});

test('an unknown project is a clear refusal, not someone else’s data', () => {
  const ctx = ctxFor({ admin: true, roles: {} });
  assert.throws(() => T.runTool('project_status', { project: 'no such project zzz' }, ctx), /No project of yours/);
  assert.throws(() => T.runTool('delete_everything', {}, ctx), /Unknown tool/);
});

test('my work uses the stakeholder linked to the signed-in email', () => {
  const r = rows();
  const ctx = T.buildContext(r, { admin: true, roles: {} }, [], 'x@example.com');
  assert.match(T.runTool('my_work', {}, ctx).note, /linked/);
  const S = toWorkspace(seedWorkspace()).projects[0];
  const who = S.sprints.flatMap((s) => s.tasks).flatMap((t) => t.assignees || [])[0];
  const ctx2 = T.buildContext(r, { admin: true, roles: {} }, [{ project_id: r[0].id, person_id: who }], 'x@example.com');
  const out = T.runTool('my_work', {}, ctx2);
  assert.ok(out.projects.length >= 1);
  assert.ok(out.projects[0].youAre);
});
