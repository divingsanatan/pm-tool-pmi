import { leafTasks } from './hier';
import { cleanEffort, hrsf, nz } from './format';
import { findTask, statusesOf } from './tasks';

// Work-in-progress (WIP) limits, Kanban style. A status can have two limits on one sprint's board:
//   wip       the most work items it may hold
//   wipHours  the most estimated hours its work items may add up to
// Whichever limit is reached first triggers the warning, and the warning says which one. Both are set per project on the status
// and apply to every sprint. Finished statuses have no limits. The board shows only the lowest-level items (no parents), so only
// those count, and a parent and its child items are never added twice.
// Soft by default: going over asks first. With meta.wipHard the change is refused instead.

const pos = (v) => {
  const n = Number(v);
  return n > 0 ? n : null;
};
const statusOf = (S, id) => statusesOf(S).find((x) => x.id === id);

export function wipOf(S, statusId) {
  const st = statusOf(S, statusId);
  const n = st && !st.done ? pos(st.wip) : null;
  return n ? Math.floor(n) : null;
}
export function wipHoursOf(S, statusId) {
  const st = statusOf(S, statusId);
  return st && !st.done ? pos(st.wipHours) : null;
}
export const wipHard = (S) => !!(S.meta && S.meta.wipHard);

// What one status holds on one sprint's board: { n: items, h: estimated hours }
export function wipLoad(tasks, statusId) {
  const on = leafTasks(tasks).filter((t) => t.status === statusId);
  return { n: on.length, h: on.reduce((a, t) => a + nz(t.effort), 0) };
}
// Where a column stands against its limits: 'over', 'full' (a limit reached), or '' (room left / no limit)
export function wipState(load, limit, hlimit) {
  const over = (limit && load.n > limit) || (hlimit && load.h > hlimit + 1e-9);
  const full = (limit && load.n >= limit) || (hlimit && load.h >= hlimit - 1e-9);
  return over ? 'over' : full ? 'full' : '';
}

// The core check: adding `add` = { n, h } to `statusId` in sprint `c`. Returns a hit or null.
function check(S, c, statusId, add) {
  const limit = wipOf(S, statusId), hlimit = wipHoursOf(S, statusId);
  if ((!limit && !hlimit) || (!add.n && !(add.h > 0))) return null;
  const now = wipLoad(c.tasks, statusId);
  const after = { n: now.n + add.n, h: now.h + add.h };
  const items = !!limit && add.n > 0 && after.n > limit;
  const hours = !!hlimit && add.h > 0 && after.h > hlimit + 1e-9;
  if (!items && !hours) return null;
  return { c, label: statusOf(S, statusId).label, limit, hlimit, now, after, items, hours };
}

const per = () => {
  const m = new Map();
  return {
    bump(c, st, n, h) {
      const k = c.id + '|' + st;
      const o = m.get(k) || { c, st, n: 0, h: 0 };
      o.n += n;
      o.h += h;
      m.set(k, o);
    },
    hits(S) {
      return [...m.values()].map((o) => check(S, o.c, o.st, { n: o.n, h: o.h })).filter(Boolean);
    },
  };
};
const isParent = (f) => f.c.tasks.some((k) => k.parent === f.t.id);

// Moving the items `ids` into `statusId`
export function wipHits(S, ids, statusId) {
  const acc = per();
  [].concat(ids).forEach((id) => {
    const f = findTask(S, id);
    if (!f || f.c.id === 'backlog' || f.t.status === statusId || isParent(f)) return;
    acc.bump(f.c, statusId, 1, nz(f.t.effort));
  });
  return acc.hits(S);
}
// A new item of `effort` hours added to sprint `cid` in `statusId`
export function wipHitsAdd(S, cid, statusId, effort) {
  const c = (S.sprints || []).find((x) => x.id === cid);
  if (!c) return [];
  const h = check(S, c, statusId, { n: 1, h: nz(cleanEffort(effort)) });
  return h ? [h] : [];
}
// Changing the estimate of the items `ids` to `effort`: only a higher estimate can break an hours limit
export function wipHitsEffort(S, ids, effort) {
  const acc = per();
  const want = nz(cleanEffort(effort));
  [].concat(ids).forEach((id) => {
    const f = findTask(S, id);
    if (!f || f.c.id === 'backlog' || isParent(f) || !f.t.status) return;
    const d = want - nz(f.t.effort);
    if (d > 0) acc.bump(f.c, f.t.status, 0, d);
  });
  return acc.hits(S);
}

// One sentence per column over a limit, naming the limit that was reached (items, hours or both)
export function wipText(hits, multiSprint) {
  return hits
    .map((x) => {
      const parts = [];
      if (x.items) parts.push(x.after.n + ' work items (limit ' + x.limit + ')');
      if (x.hours) parts.push(hrsf(x.after.h) + ' h of work (limit ' + hrsf(x.hlimit) + ' h)');
      const which = x.items && x.hours ? 'item and hours limits' : x.items ? 'item limit' : 'hours limit';
      return x.label + (multiSprint ? ' in ' + x.c.name : '') + ' would go over its ' + which + ': ' + parts.join(' and ') + '.';
    })
    .join(' ');
}
