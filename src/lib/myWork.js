// "My work": one person's own progress, for the Dashboard. Everything is in hours and work items, never money,
// so it is the same for every role. Work shared by several assignees counts for each of them by their share.
import { leafTasks } from './hier';
import { isDoneStatus, statusPct, typeOf } from './tasks';
import { addDays, DAY, pd, today } from './dates';
import { inPlan } from './calc';

const hrs = (v) => Math.round(v * 10) / 10;

export function myWork(S, me, asOf = today()) {
  if (!me) return null;
  const items = [];
  S.sprints.forEach((sp) => leafTasks(sp.tasks).forEach((t) => {
    const who = t.assignees || [];
    if (!who.includes(me) || typeOf(S, t.type).milestone) return;
    const share = 1 / who.length;
    const done = !!t.status && isDoneStatus(S, t.status);
    items.push({ t, sp, done, h: (Number(t.effort) || 0) * share, frac: done ? 1 : statusPct(S, t.status) || 0 });
  }));

  const soonEnd = addDays(asOf, 7);
  const open = items.filter((x) => !x.done);
  const late = open.filter((x) => x.t.due && x.t.due < asOf);
  const soon = open.filter((x) => x.t.due && x.t.due >= asOf && x.t.due <= soonEnd);

  // finished in the last 14 days, against the 14 days before
  const from = addDays(asOf, -13), prevFrom = addDays(asOf, -27);
  const recent = items.filter((x) => x.done && x.t.doneOn && x.t.doneOn >= from && x.t.doneOn <= asOf);
  const before = items.filter((x) => x.done && x.t.doneOn && x.t.doneOn >= prevFrom && x.t.doneOn < from);

  // finished on or before the due date
  const dated = items.filter((x) => x.done && x.t.doneOn && x.t.due);
  const onTime = dated.length ? dated.filter((x) => x.t.doneOn <= x.t.due).length / dated.length : null;

  // the sprint running today: my hours done against my hours planned, and how much of the sprint has passed
  const sp = S.sprints.find((s) => inPlan(S, s) && s.start && s.end && s.start <= asOf && asOf <= s.end);
  let sprint = null;
  if (sp) {
    const mine = items.filter((x) => x.sp === sp);
    const planned = mine.reduce((a, x) => a + x.h, 0);
    const doneH = mine.reduce((a, x) => a + x.h * x.frac, 0);
    const length = Math.round((pd(sp.end) - pd(sp.start)) / DAY) + 1;
    const passed = Math.min(1, Math.max(0, (Math.round((pd(asOf) - pd(sp.start)) / DAY) + 1) / length));
    const pct = planned > 0 ? doneH / planned : null;
    sprint = {
      id: sp.id, name: sp.name, end: sp.end, planned: hrs(planned), done: hrs(doneH), pct, passed,
      left: mine.filter((x) => !x.done).length,
      pace: pct == null ? null : pct >= passed - 0.05 ? 'good' : pct >= passed - 0.2 ? 'warn' : 'bad',
    };
  }

  // what to pick up next: late work first (most late first), then by due date, then undated
  const next = open.slice().sort((a, b) => {
    const ad = a.t.due || '9999', bd = b.t.due || '9999';
    return ad < bd ? -1 : ad > bd ? 1 : 0;
  }).slice(0, 6).map((x) => ({
    id: x.t.id, code: x.t.code, name: x.t.name, sprintId: x.sp.id, sprint: x.sp.name, due: x.t.due || '',
    days: x.t.due ? Math.round((pd(x.t.due) - pd(asOf)) / DAY) : null,
  }));

  return {
    total: items.length,
    open: open.length, openH: hrs(open.reduce((a, x) => a + x.h * (1 - x.frac), 0)),
    late: late.length, soon: soon.length,
    recent: recent.length, recentH: hrs(recent.reduce((a, x) => a + x.h, 0)), before: before.length,
    onTime, onTimeN: dated.length,
    sprint, next,
  };
}
