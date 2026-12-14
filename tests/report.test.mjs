// Run with: npm test
// The report model (src/lib/report.js): the dashboard page, written insights, and the delivery report for Team members and Viewers.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
after(() => vite.close());
const { buildReport } = await vite.ssrLoadModule('/src/lib/report.js');
const { reportMarkdown } = await vite.ssrLoadModule('/src/lib/reportMd.js');
const { seedWorkspace } = await vite.ssrLoadModule('/src/lib/seed.js');
const { toWorkspace } = await vite.ssrLoadModule('/src/lib/migrate.js');

const project = () => {
  const S = toWorkspace(seedWorkspace()).projects[0];
  S.raid[0].owner = 'u1'; // owners are stored as person ids
  return S;
};

test('the full report has a dashboard page: pills, six tiles, charts and at most three lead insights', () => {
  const R = buildReport(project(), { scope: 'project' });
  assert.equal(R.dash.pills.length, 3);
  assert.equal(R.dash.tiles.length, 6);
  assert.ok(R.dash.donut.startsWith('<svg'));
  assert.ok(R.dash.top.length <= 3);
  R.dash.insights.forEach((t) => { assert.ok(t.title && t.text); assert.ok(['good', 'warn', 'bad', 'neutral'].includes(t.tone)); });
  assert.ok(R.cost, 'Admin and Project Manager reports keep the cost section');
});

test('risk owners are printed by name, not by id', () => {
  const R = buildReport(project(), { scope: 'project' });
  const r = R.risks.top.concat(R.risks.issues, R.risks.overdue).find((x) => x.id === 'R-01');
  assert.equal(r.owner, 'Nikhil');
});

test('the delivery report holds no money and no budget-based index', () => {
  const R = buildReport(project(), { scope: 'project', noCost: true });
  assert.equal(R.cost, undefined);
  assert.ok(!R.sections.includes('cost'));
  assert.deepEqual(R.fig, { ok: false });
  assert.deepEqual(R.calc, []);
  const text = JSON.stringify({ k: R.keyPoints, d: R.decisions, dash: { ...R.dash, burn: '', donut: '', tiles: R.dash.tiles.map(({ gauge, ...t }) => t) }, r: R.risks, c: R.changes, s: R.schedule });
  assert.doesNotMatch(text, /\$/);
  assert.doesNotMatch(text, /"(bac|pv|ev|ac|emvTotal|contingency)":/);
  assert.doesNotMatch(text, /\b(SPI|CPI)\b/);
  const md = reportMarkdown(R);
  assert.doesNotMatch(md, /\$|\bSPI\b|\bCPI\b/);
  assert.match(md, /```mermaid/);
});

test('the Markdown file carries Mermaid charts, text bars and the insights as callouts', () => {
  const md = reportMarkdown(buildReport(project(), { scope: 'project' }));
  assert.match(md, /## Dashboard/);
  assert.match(md, /pie showData title Work items by status/);
  assert.match(md, /`[█░▏▎▍▌▋▊▉]{20}`/);
  assert.match(md, /> \[!(CAUTION|WARNING|TIP|NOTE)\]/);
});
