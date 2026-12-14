import { leafTasks } from './hier';
import { findTask, statusesOf } from './tasks';

// Work-in-progress (WIP) limits, Kanban style. A limit is the most work items one status may hold in one sprint's board.
// It is set per project on the status (status.wip) and applies to every sprint. Finished statuses have no limit.
// The board shows only the lowest-level items (no parents), so only those count.
// Soft by default: going over the limit asks first. With meta.wipHard the change is refused instead.

export function wipOf(S, statusId) {
  const st = statusesOf(S).find((x) => x.id === statusId);
  if (!st || st.done) return null;
  const n = Number(st.wip);
  return n > 0 ? Math.floor(n) : null;
}
export const wipHard = (S) => !!(S.meta && S.meta.wipHard);

// How many board items a sprint holds in a status
export function wipCount(tasks, statusId) {
  return leafTasks(tasks).filter((t) => t.status === statusId).length;
}

// The sprints whose column `statusId` would go over its limit if the items `ids` moved into it.
// `adding` counts new items not yet in the project: { [sprintId]: n }.
// Returns [{ c, label, limit, now, after }] (one per sprint that would be over).
export function wipHits(S, ids, statusId, adding = {}) {
  const limit = wipOf(S, statusId);
  if (!limit) return [];
  const label = statusesOf(S).find((x) => x.id === statusId).label;
  const per = new Map(); // sprint id -> { c, add }
  const bump = (c, n) => {
    const o = per.get(c.id) || { c, add: 0 };
    o.add += n;
    per.set(c.id, o);
  };
  [].concat(ids).forEach((id) => {
    const f = findTask(S, id);
    if (!f || f.c.id === 'backlog' || f.t.status === statusId) return;
    if (f.c.tasks.some((k) => k.parent === f.t.id)) return; // a parent is not on the board
    bump(f.c, 1);
  });
  Object.entries(adding).forEach(([cid, n]) => {
    const c = (S.sprints || []).find((x) => x.id === cid);
    if (c && n > 0) bump(c, n);
  });
  const out = [];
  per.forEach(({ c, add }) => {
    const now = wipCount(c.tasks, statusId);
    if (add && now + add > limit) out.push({ c, label, limit, now, after: now + add });
  });
  return out;
}

// One sentence per sprint over the limit, for the warning or the refusal
export function wipText(hits, multiSprint) {
  return hits
    .map((h) => h.label + (multiSprint ? ' in ' + h.c.name : '') + ' already has ' + h.now + ' of its limit of ' + h.limit + ' work item' + (h.limit === 1 ? '' : 's') + '; this makes ' + h.after + '.')
    .join(' ');
}
