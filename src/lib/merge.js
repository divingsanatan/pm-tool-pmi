// Three-way merge of one project, used when two people save the same project at nearly the same time.
//
// base   = the project as this device last saved or loaded it (what both edits started from)
// ours   = the project as it is on this device now (base + this person's edits)
// theirs = the project as it is in the cloud now (base + someone else's edits)
//
// The result keeps both sets of edits:
// - objects are merged key by key; a key changed on only one side takes that side's value
// - lists of things that have an `id` (work items, sprints, risks, people, activity entries...) are merged item by item:
//   items added on either side are kept, items deleted on either side are removed, and an item edited on both sides
//   is merged field by field. An item moved to another list (a work item moved from the backlog into a sprint) follows the move.
// - other lists take the side that changed them; if both changed a list of plain values (tags, ids) the additions and
//   removals of both are applied
// - if both people changed the very same field, this device's value wins (it is the newer edit)
// Afterwards work item and change request codes that both people created at once (two "T-12"s) are renumbered on this
// device's side, and the activity log is kept to its usual length.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const hasId = (v) => isObj(v) && (typeof v.id === 'string' || typeof v.id === 'number');
const idList = (a) => Array.isArray(a) && a.length > 0 && a.every(hasId);

// Every object with an id anywhere in the project, by id. Ids seen more than once are left out, so a "move" is only
// followed when it is certain which object it is.
function indexIds(root) {
  const seen = new Map();
  const dup = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!isObj(v)) return;
    if (hasId(v)) {
      const k = String(v.id);
      if (seen.has(k)) dup.add(k);
      else seen.set(k, v);
    }
    Object.keys(v).forEach((k) => walk(v[k]));
  };
  walk(root);
  dup.forEach((k) => seen.delete(k));
  return seen;
}

function mergeValue(b, o, t, cx) {
  if (same(o, t)) return o;
  // Containers are always walked, even when only one side changed them: an item one side moved in here may have been
  // edited by the other side where it was before.
  if (isObj(o) && isObj(t)) return mergeObj(isObj(b) ? b : {}, o, t, cx);
  if (Array.isArray(o) && Array.isArray(t)) return mergeArr(Array.isArray(b) ? b : [], o, t, cx);
  if (same(b, o)) return t; // only they changed it
  if (same(b, t)) return o; // only we changed it
  return o; // both changed the same value: ours is the newer edit
}

function mergeObj(b, o, t, cx) {
  const out = {};
  const keys = new Set([...Object.keys(o), ...Object.keys(t)]);
  keys.forEach((k) => {
    const inB = Object.prototype.hasOwnProperty.call(b, k);
    const inO = Object.prototype.hasOwnProperty.call(o, k);
    const inT = Object.prototype.hasOwnProperty.call(t, k);
    if (inO && inT) out[k] = mergeValue(b[k], o[k], t[k], cx);
    else if (inO) { if (!inB || !same(b[k], o[k])) out[k] = o[k]; } // they removed it: keep it only if we changed it
    else if (inT) { if (!inB || !same(b[k], t[k])) out[k] = t[k]; } // we removed it: keep it only if they changed it
  });
  return out;
}

function mergeArr(b, o, t, cx) {
  if ((idList(o) || o.length === 0) && (idList(t) || t.length === 0) && (idList(b) || b.length === 0) && (o.length || t.length)) {
    return mergeIdArr(b, o, t, cx);
  }
  if (same(b, o)) return t; // only they changed this list
  if (same(b, t)) return o; // only we changed it
  const prim = (a) => a.every((x) => x === null || typeof x !== 'object');
  const uniq = (a) => new Set(a.map((x) => JSON.stringify(x))).size === a.length;
  if (prim(b) && prim(o) && prim(t) && uniq(b) && uniq(o) && uniq(t)) {
    const key = (x) => JSON.stringify(x);
    const kb = new Set(b.map(key)), ko = new Set(o.map(key));
    const removed = new Set(b.filter((x) => !ko.has(key(x))).map(key));
    const out = t.filter((x) => !removed.has(key(x)));
    const ks = new Set(out.map(key));
    o.forEach((x) => { if (!kb.has(key(x)) && !ks.has(key(x))) { out.push(x); ks.add(key(x)); } });
    return out;
  }
  return o;
}

function mergeIdArr(b, o, t, cx) {
  const k = (x) => String(x.id);
  const B = new Map(b.map((x) => [k(x), x]));
  const O = new Map(o.map((x) => [k(x), x]));
  const T = new Map(t.map((x) => [k(x), x]));

  // One item, as it should end up. undefined = it is gone.
  const resolveItem = (id) => {
    const inB = B.has(id), inO = O.has(id), inT = T.has(id);
    if (inO && inT) return mergeValue(inB ? B.get(id) : cx.base.get(id) || {}, O.get(id), T.get(id), cx);
    if (inO && !inT) {
      // they took it out of this list: moved (it lives where they put it) or deleted (a delete wins over an edit)
      if (inB) return undefined;
      // we added it here (new, or moved here by us): carry over any edit they made to it where it was before
      const tb = cx.base.get(id), tt = cx.theirs.get(id);
      return tb && tt ? mergeValue(tb, O.get(id), tt, cx) : O.get(id);
    }
    if (!inO && inT) {
      if (inB) return undefined; // we took it out of this list (deleted or moved)
      // they added it here (new, or moved here by them)
      if (cx.ours.has(id) && cx.base.has(id)) return mergeValue(cx.base.get(id), cx.ours.get(id), T.get(id), cx);
      if (cx.base.has(id) && !cx.ours.has(id)) return undefined; // they moved it, we deleted it
      return T.get(id);
    }
    return undefined;
  };

  // Order: theirs, with our new items placed after the item they follow on our side.
  const order = t.map(k);
  const placed = new Set(order);
  o.forEach((x, i) => {
    const id = k(x);
    if (placed.has(id)) return;
    let at = order.length;
    for (let j = i - 1; j >= 0; j--) {
      const p = order.indexOf(k(o[j]));
      if (p >= 0) { at = p + 1; break; }
    }
    if (i === 0) at = 0;
    order.splice(at, 0, id);
    placed.add(id);
  });
  const out = [];
  order.forEach((id) => {
    const v = resolveItem(id);
    if (v !== undefined) out.push(v);
  });
  return out;
}

// Containers that hold work items: the backlog and every sprint
const taskLists = (p) => [p.backlog, ...(Array.isArray(p.sprints) ? p.sprints : [])].filter((c) => c && Array.isArray(c.tasks));

function fixUp(m, base, ours, theirs) {
  const baseIds = indexIds(base);
  const theirIds = indexIds(theirs);
  const newOurs = (x) => x && !baseIds.has(String(x.id)) && !theirIds.has(String(x.id));

  // A work item both people moved to different lists would now be in two lists: keep it where this device put it.
  const where = new Map();
  taskLists(ours).forEach((c) => c.tasks.forEach((x) => where.set(String(x.id), c.id)));
  const lists = new Map();
  taskLists(m).forEach((c) => c.tasks.forEach((x) => { const id = String(x.id); lists.set(id, (lists.get(id) || []).concat(c.id)); }));
  lists.forEach((cs, id) => {
    if (cs.length < 2) return;
    const keep = cs.includes(where.get(id)) ? where.get(id) : cs[0];
    let kept = false;
    taskLists(m).forEach((c) => {
      c.tasks = c.tasks.filter((x) => {
        if (String(x.id) !== id) return true;
        if (c.id === keep && !kept) { kept = true; return true; }
        return false;
      });
    });
  });

  // Work item codes: both people may have taken the same number. Theirs keep it; ours get the next free one.
  const tasks = taskLists(m).flatMap((c) => c.tasks);
  const num = (code) => { const r = /^T-(\d+)$/.exec(String(code || '')); return r ? parseInt(r[1], 10) : 0; };
  let counter = Math.max(m.counter || 1, ours.counter || 1, theirs.counter || 1, ...tasks.map((x) => num(x.code) + 1));
  const used = new Map();
  tasks.forEach((x) => { if (x.code) used.set(x.code, (used.get(x.code) || 0) + 1); });
  tasks.forEach((x) => {
    if (newOurs(x) && used.get(x.code) > 1) {
      used.set(x.code, used.get(x.code) - 1);
      x.code = 'T-' + counter++;
    }
  });
  m.counter = counter;

  // Change request codes (CR-07): same rule
  if (Array.isArray(m.cr)) {
    const crNum = (c) => parseInt(String(c.code || '').slice(3), 10) || 0;
    let mx = Math.max(0, ...m.cr.map(crNum));
    const cnt = new Map();
    m.cr.forEach((c) => { if (c.code) cnt.set(c.code, (cnt.get(c.code) || 0) + 1); });
    m.cr.forEach((c) => {
      if (newOurs(c) && cnt.get(c.code) > 1) {
        cnt.set(c.code, cnt.get(c.code) - 1);
        mx += 1;
        c.code = 'CR-' + ('0' + mx).slice(-2);
      }
    });
  }

  // The activity log keeps its newest 1000 entries, oldest first
  if (Array.isArray(m.activity)) {
    m.activity.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
    if (m.activity.length > 1000) m.activity.splice(0, m.activity.length - 1000);
  }
  return m;
}

export function mergeProject(base, ours, theirs) {
  if (!base) return structuredClone(ours); // nothing to compare with: keep ours
  const cx = { base: indexIds(base), ours: indexIds(ours), theirs: indexIds(theirs) };
  const m = structuredClone(mergeValue(base, ours, theirs, cx));
  return fixUp(m, base, ours, theirs);
}
