// The read-only tools of the AI insights connector (supabase/functions/insights-mcp).
//
// Pure functions over projects that were already loaded for the signed-in person through load_projects(), so the database
// has already removed budget data for Team members. Nothing here writes anything. Every figure comes from the same report
// model as the Report button (report.js) and the Dashboard's My work card (myWork.js), so the AI sees the numbers the app shows.
//
// ctx = { projects: [{ id, role, S }], myPeople: { [projectId]: stakeholderId }, email }
//   role is 'admin' | 'pm' | 'member'. Viewer-only projects are never passed in (the connector refuses viewers).
import { buildReport } from './report';
import { myWork } from './myWork';
import { leafTasks } from './hier';
import { isDoneStatus, nameOf, statusOf, typeOf } from './tasks';
import { inPlan } from './calc';
import { hasValidDates } from './offdays';
import { today } from './dates';
import { toWorkspace } from './migrate';

export const CONNECTOR_ROLES = ['admin', 'pm', 'member'];
export const ROLE_LABEL = { admin: 'Admin', pm: 'Project Manager', member: 'Team member', viewer: 'Viewer' };
const seesMoney = (role) => role === 'admin' || role === 'pm';

const projectArg = { type: 'string', description: 'Project name or id. Leave out to cover every project you can open (or the only one).' };
const sprintArg = { type: 'string', description: 'Sprint name or id. Leave out for the sprint running today (or the latest one).' };

export const TOOLS = [
  { name: 'list_projects', title: 'List my projects', description: 'The projects you can open, your role in each, the sprint running today and the open, overdue and blocked work counts. Start here.', inputSchema: { type: 'object', properties: {} } },
  { name: 'project_status', title: 'Project status', description: 'One project\'s overall status: schedule (and cost for Admins and Project Managers), progress, forecast finish, key points, written insights, decisions needed and upcoming milestones.', inputSchema: { type: 'object', properties: { project: projectArg } } },
  { name: 'sprint_status', title: 'Sprint status', description: 'One sprint: dates, progress in items and hours, work by status, overdue and soon-due items, blocked items and who holds the open work.', inputSchema: { type: 'object', properties: { project: projectArg, sprint: sprintArg } } },
  { name: 'overdue_work', title: 'Overdue work', description: 'Open work items past their due date, and those due in the next 7 days, across your projects or one project.', inputSchema: { type: 'object', properties: { project: projectArg } } },
  { name: 'blockers', title: 'Blockers', description: 'What is holding work up: items waiting on a dependency, dependency conflicts, open issues, overdue RAID items, late milestones and sprints that ended with open work.', inputSchema: { type: 'object', properties: { project: projectArg } } },
  { name: 'workload', title: 'Team workload', description: 'Open, overdue and finished work by person (items and hours), for a project or one sprint.', inputSchema: { type: 'object', properties: { project: projectArg, sprint: sprintArg } } },
  { name: 'risks', title: 'Risks and issues', description: 'The RAID log: open risks by rating, the top risks, open issues and overdue RAID items.', inputSchema: { type: 'object', properties: { project: projectArg } } },
  { name: 'budget', title: 'Budget and cost', description: 'Admins and Project Managers only: budget, actual cost, earned value, CPI, forecast at completion, reserves and cost by element.', inputSchema: { type: 'object', properties: { project: projectArg } } },
  { name: 'my_work', title: 'My work', description: 'Your own work items across your projects: open, overdue, due soon, what to pick up next and your progress in the current sprint.', inputSchema: { type: 'object', properties: {} } },
];
TOOLS.forEach((t) => { t.annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }; });

export class ToolError extends Error {}

const norm = (s) => String(s == null ? '' : s).trim().toLowerCase();

// "project" may be an id, an exact name or part of a name. Without it: every project for the cross-project tools, or the only one.
function pickProjects(ctx, q, { one } = {}) {
  const all = ctx.projects;
  if (!all.length) throw new ToolError('You have no projects you can use with the AI connector.');
  if (!norm(q)) {
    if (!one || all.length === 1) return all;
    throw new ToolError('Say which project. Yours: ' + all.map((p) => p.S.meta.name || p.id).join(', ') + '.');
  }
  const k = norm(q);
  const exact = all.filter((p) => norm(p.id) === k || norm(p.S.meta.name) === k);
  const found = exact.length ? exact : all.filter((p) => norm(p.S.meta.name).includes(k));
  if (!found.length) throw new ToolError('No project of yours matches "' + q + '". Yours: ' + all.map((p) => p.S.meta.name || p.id).join(', ') + '.');
  if (found.length > 1 && one) throw new ToolError('"' + q + '" matches several projects: ' + found.map((p) => p.S.meta.name).join(', ') + '. Be more specific.');
  return found;
}

// the sprint running today, else the latest sprint that has started, else the first
function currentSprint(S, t0 = today()) {
  const dated = S.sprints.filter((s) => hasValidDates(s));
  return dated.find((s) => s.start <= t0 && t0 <= s.end && inPlan(S, s))
    || dated.filter((s) => s.start <= t0).sort((a, b) => (a.start < b.start ? 1 : -1))[0]
    || S.sprints[0] || null;
}
function pickSprint(S, q) {
  if (!norm(q)) return currentSprint(S);
  const k = norm(q);
  const sp = S.sprints.find((s) => norm(s.id) === k || norm(s.name) === k) || S.sprints.find((s) => norm(s.name).includes(k));
  if (!sp) throw new ToolError('No sprint matches "' + q + '" in ' + (S.meta.name || 'this project') + '. Sprints: ' + S.sprints.map((s) => s.name).join(', ') + '.');
  return sp;
}

const report = (P, o = {}) => buildReport(P.S, { ...o, noCost: !seesMoney(P.role) });
const head = (P) => ({ project: P.S.meta.name || P.id, projectId: P.id, yourRole: ROLE_LABEL[P.role] });
const item = (r) => ({ code: r.code || '', name: r.name, sprint: r.sprint, assignees: r.who, due: r.due || null, status: r.status, hours: r.hours || 0, ...(r.days != null ? { days: r.days } : {}) });
const pill = (p) => ({ area: p[0], tone: p[1], text: p[2], detail: p[3] || '' });
const kpi = (k) => ({ label: k.l, value: k.v, note: k.s || '', ...(k.cls ? { tone: k.cls } : {}) });
const insight = (x) => ({ area: x.area, tone: x.tone, title: x.title, text: x.text, action: x.action || '' });

function listProjects(ctx) {
  return {
    asOf: today(),
    projects: ctx.projects.map((P) => {
      const S = P.S, sp = currentSprint(S);
      const R = report(P, { sections: ['work', 'pending'] });
      return {
        ...head(P),
        currentSprint: sp ? { name: sp.name, start: sp.start || null, end: sp.end || null } : null,
        sprints: S.sprints.length,
        openItems: R.pending ? R.pending.open : 0, overdue: R.pending ? R.pending.lateN : 0, blocked: R.schedule ? R.schedule.blocked.length : 0,
        status: R.status ? R.status.overall.label : 'Not enough data',
      };
    }),
  };
}

function projectStatus(ctx, a) {
  const [P] = pickProjects(ctx, a.project, { one: true });
  const R = report(P, { scope: 'project' });
  if (R.empty) return { ...head(P), note: R.empty };
  return {
    ...head(P), asOf: R.asOf, period: R.period,
    status: R.dash.pills.map(pill),
    headline: R.dash.tiles.map(({ gauge, ...t }) => kpi(t)),
    keyPoints: (R.keyPoints || []).map((k) => ({ area: k.area, tone: k.tone, text: k.text })),
    insights: R.dash.insights.map(insight),
    decisionsNeeded: R.decisions.map((d) => d.tag + ': ' + d.text),
    forecast: R.schedule.forecast.map(kpi),
    milestones: R.schedule.milestones.map((m) => ({ code: m.code, name: m.name, date: m.date, state: m.state })),
    work: { items: R.work.n, done: R.work.done, inProgress: R.work.inProgress, hoursDone: R.work.hoursDone, hoursTotal: R.work.hoursTotal, backlog: R.work.backlog },
    ...(seesMoney(P.role) ? {} : { note: 'Cost figures are for Admins and Project Managers only.' }),
  };
}

function sprintStatus(ctx, a) {
  const [P] = pickProjects(ctx, a.project, { one: true });
  const sp = pickSprint(P.S, a.sprint);
  if (!sp) return { ...head(P), note: 'This project has no sprints yet.' };
  const R = report(P, { scope: 'sprint', sprintId: sp.id });
  const row = R.schedule.sprints[0] || {};
  return {
    ...head(P), sprint: sp.name, start: sp.start || null, end: sp.end || null, sprintState: sp.status || '', health: row.status || '', why: row.why || '',
    status: R.dash.pills.map(pill),
    progress: R.work.kpis.map(kpi),
    byStatus: R.work.byStatus.map((s) => ({ status: s.label, items: s.n })),
    overdue: R.pending.late.map(item), dueIn7Days: R.pending.soon.map(item),
    moreOverdue: R.pending.moreLate, blocked: R.schedule.blocked,
    openWorkByPerson: R.team.rows.filter((p) => p.open).map((p) => ({ person: p.name, openItems: p.open, openHours: p.openH, overdueItems: p.late })),
    insights: R.dash.insights.map(insight),
  };
}

function overdueWork(ctx, a) {
  const out = pickProjects(ctx, a.project).map((P) => {
    const R = report(P, { scope: 'project', sections: ['pending'] });
    if (R.empty) return { ...head(P), overdueCount: 0, overdue: [], dueIn7Days: [] };
    return { ...head(P), overdueCount: R.pending.lateN, overdueHours: R.pending.lateHours, overdue: R.pending.late.map(item), moreOverdue: R.pending.moreLate, dueIn7Days: R.pending.soon.map(item), noDueDate: R.pending.noDueN, unassigned: R.pending.unassignedN };
  });
  return { asOf: today(), projects: out };
}

function blockers(ctx, a) {
  const t0 = today();
  const out = pickProjects(ctx, a.project).map((P) => {
    const R = report(P, { scope: 'project' });
    if (R.empty) return { ...head(P), note: R.empty };
    const late = (R.schedule.milestones || []).filter((m) => m.cls === 'bad');
    return {
      ...head(P),
      waitingOnDependency: R.schedule.blocked,
      dependencyConflicts: R.schedule.conflicts || 0,
      openIssues: R.risks.issues.map((r) => ({ id: r.id, text: r.desc, owner: r.owner, due: r.due || null, status: r.status })),
      overdueRaid: R.risks.overdue.map((r) => ({ id: r.id, type: r.type, text: r.desc, owner: r.owner, due: r.due })),
      lateMilestones: late.map((m) => ({ code: m.code, name: m.name, date: m.date, state: m.state })),
      sprintsEndedWithOpenWork: R.schedule.sprints.filter((s) => s.status === 'Overdue').map((s) => s.name),
      unassignedOpenItems: R.pending.unassignedN,
    };
  });
  return { asOf: t0, projects: out };
}

function workload(ctx, a) {
  const [P] = pickProjects(ctx, a.project, { one: true });
  const sp = a.sprint ? pickSprint(P.S, a.sprint) : null;
  const R = report(P, sp ? { scope: 'sprint', sprintId: sp.id } : { scope: 'project' });
  if (R.empty) return { ...head(P), note: R.empty };
  return {
    ...head(P), scope: sp ? 'Sprint: ' + sp.name : 'Entire project',
    people: R.team.rows.map((p) => ({ person: p.name, openItems: p.open, openHours: p.openH, overdueItems: p.late, overdueHours: p.lateH, doneItems: p.done, doneHours: p.doneH })),
    note: 'Hours of work shared by several assignees are split between them.',
  };
}

function risks(ctx, a) {
  const [P] = pickProjects(ctx, a.project, { one: true });
  const R = report(P, { scope: 'project', sections: ['risks'] });
  if (R.empty) return { ...head(P), note: R.empty };
  const rk = R.risks;
  const row = (r) => ({ id: r.id, type: r.type, text: r.desc, owner: r.owner, rating: r.rating, score: r.score, status: r.status, due: r.due || null, response: r.resp || '', overdue: r.overdue, ...(seesMoney(P.role) && r.exposure != null ? { expectedCost: r.exposure } : {}) });
  return {
    ...head(P),
    summary: rk.kpis.filter((k) => seesMoney(P.role) || k.l !== 'Expected cost of risks').map(kpi),
    openRisks: rk.openRisks, high: rk.hi, medium: rk.me, low: rk.lo, notRated: rk.unrated,
    topRisks: rk.top.map(row), openIssues: rk.issues.map(row), overdue: rk.overdue.map(row),
  };
}

function budget(ctx, a) {
  const [P] = pickProjects(ctx, a.project, { one: true });
  if (!seesMoney(P.role)) throw new ToolError('Budget and cost figures are for Admins and Project Managers only. You are a ' + ROLE_LABEL[P.role] + ' in ' + (P.S.meta.name || 'this project') + '.');
  const R = report(P, { scope: 'project', sections: ['cost'] });
  if (R.empty) return { ...head(P), note: R.empty };
  const c = R.cost, f = R.fig;
  return {
    ...head(P), asOf: R.asOf, cost: R.status.cost.label,
    figures: f.ok ? { budgetBAC: f.bac, plannedValue: f.pv, earnedValue: f.ev, actualCost: f.ac, cpi: f.cpi, spi: f.spi, costVariance: f.cv, forecastAtCompletion: f.eac, varianceAtCompletion: f.vac } : null,
    headline: c.kpis.map(kpi),
    forecasts: c.eac.map((r) => ({ assumption: r.name, formula: r.f, forecast: r.v, varianceAtCompletion: r.vac })),
    reserves: c.reserve,
    byCostElement: c.elements.map((e) => ({ element: e.name, planned: e.planned, actual: e.actual })),
    ...(f.ok ? {} : { note: 'Schedule and cost cannot be worked out until planned hours, sprint dates and the budget are set.' }),
  };
}

function myWorkTool(ctx) {
  const out = ctx.projects.map((P) => {
    const me = ctx.myPeople[P.id];
    if (!me) return null;
    const W = myWork(P.S, me);
    if (!W) return null;
    const S = P.S, t0 = today();
    const mine = [];
    S.sprints.forEach((sp) => leafTasks(sp.tasks).forEach((t) => {
      if (!(t.assignees || []).includes(me) || typeOf(S, t.type).milestone || (t.status && isDoneStatus(S, t.status))) return;
      mine.push({ code: t.code || '', name: t.name, sprint: sp.name, due: t.due || null, status: statusOf(S, t.status).label, hours: Number(t.effort) || 0, overdue: !!(t.due && t.due < t0) });
    }));
    mine.sort((a, b) => ((a.due || '9999') < (b.due || '9999') ? -1 : 1));
    return {
      ...head(P), youAre: nameOf(S, me),
      open: W.open, openHours: W.openH, overdue: W.late, dueIn7Days: W.soon, finishedLast14Days: W.recent,
      onTimeRate: W.onTime, currentSprint: W.sprint,
      openItems: mine.slice(0, 25), moreOpenItems: Math.max(0, mine.length - 25),
    };
  }).filter(Boolean);
  if (!out.length) return { note: 'None of your projects lists you as a stakeholder linked to your email (' + ctx.email + '), so there is no personal work to show. An Admin can link you in the Stakeholder directory.' };
  return { asOf: today(), projects: out };
}

const RUN = { list_projects: listProjects, project_status: projectStatus, sprint_status: sprintStatus, overdue_work: overdueWork, blockers, workload, risks, budget, my_work: myWorkTool };

// Runs one tool. Returns plain data; throws ToolError for a refusal or a question the person can fix.
export function runTool(name, args, ctx) {
  const fn = RUN[name];
  if (!fn) throw new ToolError('Unknown tool: ' + name);
  return fn(ctx, args && typeof args === 'object' ? args : {});
}

// Which projects the connector may use: the person's projects where they are Admin, Project Manager or Team member.
// Returns null when the person may not use the connector at all (a Viewer everywhere, or no access).
export function connectorProjects(rows, { admin, roles }) {
  const out = [];
  rows.forEach((r) => {
    const role = admin ? 'admin' : roles[r.id];
    if (CONNECTOR_ROLES.includes(role)) out.push({ id: r.id, role, data: r.data });
  });
  const any = admin || Object.values(roles).some((x) => CONNECTOR_ROLES.includes(x));
  return any ? out : null;
}

// Builds the tools' context from what the database returned for the signed-in person:
// rows from load_projects(), { admin, roles: { projectId: role } }, rows from my_people(), and their email.
// Returns null when the person may not use the connector. A project whose stored data cannot be read is left out.
export function buildContext(rows, access, peopleRows, email) {
  const allowed = connectorProjects(rows, access);
  if (!allowed) return null;
  const projects = [];
  allowed.forEach((r) => {
    try {
      const w = toWorkspace({ v: 3, projects: [{ ...r.data, id: r.id }], nav: {} });
      if (w) projects.push({ id: r.id, role: r.role, S: w.projects[0] });
    } catch (e) { /* unreadable project: skipped */ }
  });
  const myPeople = {};
  (peopleRows || []).forEach((x) => { myPeople[x.project_id] = x.person_id; });
  return { projects, myPeople, email: email || '' };
}
