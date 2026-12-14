import { useEffect, useMemo, useRef, useState } from 'react';
import { ReportButton } from '../components/ReportDialog';
import { dateCrOf, hoursCrOf, hoursLocked, inBaseline, sprintOverlaps } from '../lib/sprintGuard';
import { useStore } from '../store/StoreContext';
import { useTasks } from '../store/useTasks';
import { useUI } from '../components/UI';
import { Cell } from '../components/Field';
import Menu from '../components/Menu';
import { SprintIcon, StatusIcon } from '../components/Bits';
import { AddChildMenu, AssigneeMenu, PriorityMenu, StatusMenu, TagMenu, TypeMenu } from '../components/Pickers';
import { RollCell } from '../components/OwnValues';
import { AddRow, TriBox } from '../components/ListBits';
import { PRIORITIES, SPRINT_STATUSES, allTags, containerById, hasTag, tagColor, isDoneStatus, isOpen, priorityOf, statusOf, statusPct, statusesOf, typeOf, typesOf } from '../lib/tasks';
import { addDays, fdate, pd, today } from '../lib/dates';
import { outsideSprint, sprintEvm, stCls } from '../lib/calc';
import { hrsf, money, nz, pc } from '../lib/format';
import { crCls, currentBaseline, signedMoney } from '../lib/change';
import { flatTree, kidsMap, leafTasks, rootTasks, subtreeIds, summarize, withAncestors } from '../lib/hier';
import '../sprintlist.css';
import { WEEKDAYS_SHORT, calendarOf, sprintDayList, workDaysAfter } from '../lib/offdays';
import { StakeholderOffDays, SprintCapacity } from '../components/CapacityViews';
import BulkBar from '../components/BulkBar';
import { ItemMarks, usePeek } from '../components/ItemPeek';
import { CrLink } from '../components/CrLinks';
import { crsFor } from '../lib/crLinks';
import NameInput from '../components/NameInput';
import { LIST_COLS, useListCols } from '../lib/listCols';
import TaskDrawer from './TaskDrawer';
import ChangeDrawer from './ChangeDrawer';
import DateChangeDialog from '../components/DateChangeDialog';
import Board from './Board';
import DependencyView from './DependencyView';
import { DepsCell, useDepIndex } from '../components/Dependencies';
import '../offdays.css';
import '../deps.css';

export { AddRow, TriBox };

// One work item in the list: the full work breakdown row. Items with children are parents: their hours, dates, progress and status are roll-ups.
// The name is edited in place (Enter adds an item below, Tab / Shift+Tab indent and outdent, Alt+Up / Down reorder);
// drag the grip to reorder, or drop onto an item to nest under it.
function Row({ t, depth, kidList, expanded, onToggle, ctx, wbs }) {
  const tk = useTasks();
  const ui = useUI();
  const { S } = useStore();
  const peek = usePeek(t); // hover the item to see its description and attachments
  const { onOpen, sel, onSelect, drag, over, setDrag, setOver, drop, focus, ask, expand, tasks } = ctx;
  const selected = sel.has(t.id);
  const ty = typeOf(S, t.type);
  const done = isDoneStatus(S, t.status);
  const late = !done && t.due && t.due < today();
  const parent = kidList.length > 0;
  // A parent shows what its child items add up to (Σ); when it has values of its own they are added on top (click the Σ to enter them).
  // With nothing rolling up from below, its own estimate and dates are plain editable cells.
  const effortRolled = parent && kidList.some((k) => nz(k.effort) > 0);
  const datesRolled = parent && kidList.some((k) => k.start || k.due);
  const cc = { tasks };
  const kidsDone = kidList.filter((k) => isDoneStatus(S, k.status)).length;
  const milestone = ty.milestone;
  const pct = parent ? nz(t.pct) : statusPct(S, t.status);
  const st = statusOf(S, t.status);
  const upName = t.parent ? ((tasks.find((x) => x.id === t.parent) || {}).name || '') : '';
  const keys = {
    enter: () => ask({ id: tk.addSibling(t.id, { name: 'New ' + ty.label.toLowerCase() }), select: true }),
    indent: () => { tk.indent(t.id); ask({ id: t.id }); },
    outdent: () => { tk.outdent(t.id); ask({ id: t.id }); },
    up: () => { tk.moveUp(t.id); ask({ id: t.id }); },
    down: () => { tk.moveDown(t.id); ask({ id: t.id }); },
  };
  const addChild = () => { const id = tk.addChild(t.id, {}); expand(t.id); ask({ id, select: true }); };
  const actions = [
    { label: 'Open details', onClick: () => onOpen(t.id) },
    { label: 'Add child item', onClick: addChild },
    { label: 'Add item below', onClick: keys.enter },
    { sep: true },
    { label: 'Indent (make child of the item above)', onClick: keys.indent },
    { label: 'Outdent (move up one level)', disabled: !t.parent, onClick: keys.outdent },
    { label: 'Move up', onClick: keys.up },
    { label: 'Move down', onClick: keys.down },
    { sep: true },
    { label: 'Duplicate (with its children)', onClick: () => tk.duplicateMany([t.id]) },
    {
      label: 'Delete…',
      danger: true,
      onClick: () => {
        const n = subtreeIds(tasks, t.id).length - 1;
        ui.ask({
          title: 'Delete work item?',
          body: `“${t.name}”${n ? ' and its ' + n + ' child item' + (n > 1 ? 's' : '') : ''} will be permanently deleted.` + tk.depNote([t.id]),
          confirm: 'Delete',
          danger: true,
          onConfirm: () => tk.remove(t.id),
        });
      },
    },
  ];
  const dropCls = over && over.id === t.id ? ' drop-' + over.zone : '';
  return (
    <div
      className={'tg-row' + (selected ? ' sel' : '') + (parent ? ' par' : '') + (drag && drag.id === t.id ? ' dragging' : '') + dropCls}
      onDragOver={(e) => {
        if (!drag || drag.sub.has(t.id)) return;
        e.preventDefault();
        const b = e.currentTarget.getBoundingClientRect();
        const y = (e.clientY - b.top) / b.height;
        const zone = y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside';
        // grouped by status, a row dragged over another status group is a status change: the group handles it, no reorder line
        if (ctx.by === 'status' && drag.status !== ctx.grp && zone !== 'inside') { if (over) setOver(null); return; }
        if (!over || over.id !== t.id || over.zone !== zone) setOver({ id: t.id, zone });
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); }}
      onDrop={(e) => {
        if (!over || over.id !== t.id) return; // not a reorder / nest drop: the status group (if any) takes it
        e.preventDefault();
        e.stopPropagation();
        drop(t, over.zone);
        setDrag(null);
        setOver(null);
      }}
    >
      <div className="c-wbs mono" title="WBS number">{wbs}</div>
      <div className="tg-name" style={depth ? { paddingLeft: depth * 18 } : undefined} {...peek.bind}>
        <span
          className="w-grip"
          draggable
          title="Drag to reorder, or drop onto an item to nest under it"
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', t.id);
            const row = e.currentTarget.closest('.tg-row');
            if (row) e.dataTransfer.setDragImage(row, 12, 12);
            setDrag({ id: t.id, status: t.status, sub: new Set(subtreeIds(tasks, t.id)) });
          }}
          onDragEnd={() => { setDrag(null); setOver(null); ctx.setGover && ctx.setGover(null); }}
        >⋮⋮</span>
        <input type="checkbox" className="tg-sel" checked={selected} onChange={() => {}} onClick={(e) => onSelect(t.id, e.shiftKey)} aria-label={'Select ' + t.name} />
        {parent ? (
          <button className="x tg-exp" onClick={onToggle} aria-expanded={!!expanded} aria-label={expanded ? 'Hide child items' : 'Show child items'} title={expanded ? 'Collapse' : 'Expand'}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        ) : (
          <span className="w-exp sp" aria-hidden="true" />
        )}
        <TypeMenu task={t} size={16} />
        <StatusMenu task={t} />
        <NameInput t={t} onOpen={() => onOpen(t.id)} focus={focus} bold={parent} done={done} keys={keys} wrap={ctx.wrap}>
          <span className="tags-inline"><TagMenu task={t} inline max={99} /><CrLink kind="tasks" id={t.id} inline /></span>
        </NameInput>
        <ItemMarks t={t} />
        {peek.node}
        {parent && <span className="subc" title="Direct child items done">⑂ {kidsDone}/{kidList.length}</span>}
        <AddChildMenu parent={t} onAdded={(id) => { expand(t.id); ask({ id, select: true }); }} />
      </div>
      <div className="c-ass"><AssigneeMenu task={t} /></div>
      <div className="c-start">
        {datesRolled ? (
          <RollCell task={t} c={cc} kind="start" />
        ) : parent ? (
          <Cell value={t.ownStart !== undefined ? t.ownStart : t.start} type="date" cls="w-date" label="Start date" hi={(t.ownDue !== undefined ? t.ownDue : t.due) || undefined} disabled={milestone} onCommit={(v) => tk.patchOwn(t.id, { start: v })} />
        ) : (
          <Cell value={t.start} type="date" cls="w-date" label="Start date" hi={t.due || undefined} disabled={milestone} onCommit={(v) => tk.patch(t.id, { start: v })} />
        )}
      </div>
      <div className="c-due">
        {datesRolled ? (
          <RollCell task={t} c={cc} kind="due" late={late} />
        ) : parent ? (
          <Cell value={t.ownDue !== undefined ? t.ownDue : t.due} type="date" cls={'w-date' + (late ? ' od' : '')} label={milestone ? 'Date' : 'Due date'} lo={milestone ? undefined : (t.ownStart !== undefined ? t.ownStart : t.start) || undefined} onCommit={(v) => tk.patchOwn(t.id, { due: v })} />
        ) : (
          <Cell value={t.due} type="date" cls={'w-date' + (late ? ' od' : '')} label={milestone ? 'Date' : 'Due date'} lo={milestone ? undefined : t.start || undefined} onCommit={(v) => tk.patch(t.id, { due: v })} />
        )}
      </div>
      <div className="c-pri"><PriorityMenu task={t} /></div>
      <div className="c-eff">
        {effortRolled ? (
          <RollCell task={t} c={cc} kind="effort" />
        ) : parent ? (
          <Cell value={t.effort} type="num" cls="n w-sm" label="Effort in hours" min={0} placeholder={milestone ? '' : '–'} disabled={milestone} onCommit={(v) => tk.patchOwn(t.id, { effort: v })} />
        ) : (
          <Cell value={t.effort} type="num" cls="n w-sm" label="Effort in hours" min={0} placeholder={milestone ? '' : '–'} disabled={milestone} onCommit={(v) => tk.patch(t.id, { effort: v })} />
        )}
      </div>
      <div className="c-pct w-pct" title={parent ? 'Added up from the child items. A status set by hand counts as at least its "Counts as" %.' : st.label + ' counts as ' + pc(pct, 0)}>
        {pct == null ? <span className="msg">–</span> : (<><div className="bar"><i style={{ width: Math.min(100, pct * 100) + '%' }} /></div><span className="mono">{pc(pct, 0)}</span></>)}
      </div>
      <div className="c-st"><StatusMenu task={t} pill /></div>
      <div className="c-deps"><DepsCell task={t} idx={ctx.depIdx} onOpen={onOpen} /></div>
      <div className="c-tags"><TagMenu task={t} /><CrLink kind="tasks" id={t.id} /></div>
      <div className="c-code mono msg" title="Work item ID">{t.code || '–'}</div>
      <div className="c-type msg">{ty.label}</div>
      <div className="c-doneon msg">{t.doneOn ? fdate(t.doneOn) : '–'}</div>
      <div className="c-parent msg" title={upName}>{upName || '–'}</div>
      <div className="c-open">
        <button className="x" onClick={() => onOpen(t.id)} aria-label="Open details" title="Open details">⤢</button>
        <Menu className="x" label="⋯" title="More actions" items={actions} />
      </div>
    </div>
  );
}

// a work item and, when expanded, everything below it
function Branch({ t, depth, ctx }) {
  const all = ctx.kids.get(t.id) || [];
  const list = all.filter((k) => ctx.visible.has(k.id));
  const expanded = ctx.isExp(t) && depth + 1 < ctx.maxDepth;
  return (
    <>
      <Row t={t} depth={depth} kidList={all} expanded={expanded} onToggle={() => ctx.toggle(t)} ctx={ctx} wbs={ctx.wbsOf.get(t.id) || ''} />
      {expanded && (
        <>
          {list.map((k) => (<Branch key={k.id} t={k} depth={depth + 1} ctx={ctx} />))}
        </>
      )}
    </>
  );
}

// Due date buckets for "Group by Due date": relative to today, in the order they are listed
const DUE_GROUPS = [
  ['overdue', 'Overdue', 'var(--bad)'], ['today', 'Today', 'var(--warn)'], ['tomorrow', 'Tomorrow', 'var(--accent)'],
  ['week', 'This week', 'var(--accent)'], ['next', 'Next week', 'var(--accent)'], ['later', 'Later', 'var(--muted)'],
  ['earlier', 'Earlier (done)', 'var(--muted)'], ['none', 'No due date', 'var(--muted)'],
];
function dueBucket(S, t) {
  if (!t.due) return 'none';
  const now = today();
  if (t.due < now) return isDoneStatus(S, t.status) ? 'earlier' : 'overdue';
  if (t.due === now) return 'today';
  if (t.due === addDays(now, 1)) return 'tomorrow';
  const sinceMon = (new Date(pd(now)).getUTCDay() + 6) % 7;
  const weekEnd = addDays(now, 6 - sinceMon);
  if (t.due <= weekEnd) return 'week';
  if (t.due <= addDays(weekEnd, 7)) return 'next';
  return 'later';
}

// What the List can be grouped by (ClickUp's list): the Backlog offers the ones that do not need a status or dates
export const GROUP_BYS = [['status', 'Status'], ['assignee', 'Assignee'], ['priority', 'Priority'], ['type', 'Type'], ['tag', 'Tags'], ['due', 'Due date'], ['none', 'None']];

export function groupsOf(tasks, by, S, showEmpty) {
  const who = (t) => t.assignees || [];
  let g;
  if (by === 'status') g = statusesOf(S).map((st) => ({ key: st.id, label: st.label, color: st.color, tasks: tasks.filter((t) => t.status === st.id), defaults: { status: st.id } }));
  else if (by === 'priority')
    g = PRIORITIES.map((p) => ({ key: p.id, label: p.label, color: p.color, tasks: tasks.filter((t) => t.priority === p.id), defaults: { priority: p.id } })).concat([
      { key: 'none', label: 'No priority', color: 'var(--muted)', tasks: tasks.filter((t) => !priorityOf(t.priority)), defaults: { priority: '' } },
    ]);
  else if (by === 'assignee')
    // a task with several assignees shows up under each of them
    g = S.people.map((p) => ({ key: p.id, label: p.name || '(unnamed)', color: 'var(--accent)', tasks: tasks.filter((t) => who(t).includes(p.id)), defaults: { assignees: [p.id] } })).concat([
      { key: 'un', label: 'Unassigned', color: 'var(--muted)', tasks: tasks.filter((t) => !who(t).length), defaults: { assignees: [] } },
    ]);
  else if (by === 'type')
    g = typesOf(S).map((ty) => ({ key: ty.id, label: ty.label, color: ty.color, tasks: tasks.filter((t) => t.type === ty.id), defaults: { type: ty.id } }));
  else if (by === 'tag')
    // a work item with several tags shows up under each of them
    g = allTags(S).map((tag) => ({ key: 'tag:' + tag.toLowerCase(), label: tag, color: tagColor(S, tag), tasks: tasks.filter((t) => hasTag(t, tag)), defaults: { tags: [tag] } })).concat([
      { key: 'notag', label: 'No tags', color: 'var(--muted)', tasks: tasks.filter((t) => !(t.tags || []).length), defaults: {} },
    ]);
  else if (by === 'due')
    g = DUE_GROUPS.map(([k, label, color]) => ({ key: 'due:' + k, label, color, tasks: tasks.filter((t) => dueBucket(S, t) === k), defaults: {} }));
  else g = [{ key: 'all', label: 'All tasks', color: 'var(--accent)', tasks, defaults: {} }];
  return g.filter((x) => x.tasks.length || (showEmpty && by === 'status'));
}

// One tile of the sprint panel. Every tile has the same label, value and note styles, so the row lines up.
// 18-Oct-2026, the same look as the date boxes
const longDate = (d) => (d ? new Date(Date.parse(d + 'T00:00:00Z')).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/ /g, '-') : '–');

function Tile({ l, s, cls = '', vcls = '', title, children, bar }) {
  return (
    <div className={'kpi sp-t ' + cls} title={title}>
      <div className="l">{l}</div>
      <div className={'v ' + vcls}>{children}</div>
      {s != null && <div className="s">{s}</div>}
      {bar}
    </div>
  );
}
const Bar = ({ f, tone, label }) => <div className={'bar ' + (tone || '')} role="img" aria-label={label}><i style={{ width: Math.max(0, Math.min(100, f * 100)) + '%' }} /></div>;
const ratio = (v) => (v == null ? '–' : v.toFixed(2) + ' (' + Math.round(v * 100) + '%)');

// Off days of one sprint, for viewing only. Weekly off days and holidays are managed in the project's Working calendar
// (Stakeholders tab), so nothing here is clickable: the strip just shows which days of the sprint are working and which are off.
function OffDays({ c, E }) {
  const { S, setNav } = useStore();
  const list = sprintDayList(c, calendarOf(S));
  if (!list.length) return null;
  const now = today();
  const parts = [E.offWeekly && E.offWeekly + ' weekly off', E.offHoliday && E.offHoliday + ' holiday' + (E.offHoliday === 1 ? '' : 's')].filter(Boolean);
  return (
    <div className="card od-card">
      <div className="row sp" style={{ alignItems: 'flex-start' }}>
        <div>
          <h3 className="sp-h" style={{ margin: 0 }}>Off days · {E.offN} of {E.calDays}{parts.length ? ' (' + parts.join(', ') + ')' : ''}</h3>
          <p className="hint" style={{ margin: '4px 0 0' }}>
            Planned % counts the <b>{E.days}</b> working day{E.days === 1 ? '' : 's'} only: {E.calDays} calendar − {E.offN} off. Weekly off days and holidays come from the project&apos;s Working calendar and each stakeholder&apos;s leave from the Team leave calendar (both on the Stakeholders tab); they are shown here for reference.
            Work can still be planned on an off day, but you will see a warning.
          </p>
        </div>
        <button className="btn" onClick={() => setNav({ view: 'project', tab: 'people' })}>Open Working calendar</button>
      </div>
      <div className="od-strip" role="list" aria-label="Days of the sprint">
        {list.map((d) => (
          <div
            key={d.date}
            role="listitem"
            className={'od ro' + (d.off ? ' off' : '') + (d.locked ? ' lock' : '') + (d.date === now ? ' today' : '') + (d.dow === 0 || d.dow === 6 ? ' we' : '')}
            title={fdate(d.date) + (d.kind === 'holiday' ? ' \u00b7 holiday: ' + d.label : d.kind === 'weekly' ? ' \u00b7 weekly off day' : ' \u00b7 working day')}
          >
            <span>{WEEKDAYS_SHORT[d.dow]}</span>
            <b>{d.day}</b>
          </div>
        ))}
      </div>
      <StakeholderOffDays c={c} />
    </div>
  );
}

// Sprint plan, live progress and earned value for one sprint, with the working shown underneath.
function SprintPanel({ S, c, E, cr, tk, setNav }) {
  const hasPlan = E.typed && E.planned > 0;
  const [askDates, setAskDates] = useState(false);
  const [crOpen, setCrOpen] = useState(null);
  const datesLocked = inBaseline(S, c.id) && !dateCrOf(S, c); // after the first baseline the sprint dates are read-only (unless a date change request is already open on it)
  const over = E.planned > 0 && E.itemsH > E.planned;
  const tone = (cls) => (cls === 'good' || cls === 'warn' || cls === 'bad' ? cls : '');
  const sMoney = (n) => (n == null ? '–' : signedMoney(n, money));
  const rows = [
    ['Project budget (BAC)', 'From the Budget tab', '', money(E.bac)],
    ['Share of the project plan', 'Planned hours ÷ planned hours of all sprints', hrsf(E.planned) + ' h ÷ ' + hrsf(E.total) + ' h' + (E.typed ? '' : ' (no planned hours typed, so its work item hours are used)'), pc(E.share, 2)],
    ['Sprint budget', 'BAC × share', money(E.bac) + ' × ' + pc(E.share, 2), money(E.budget)],
    ['Working days in the sprint', 'Calendar days − off days', E.hasDates ? E.calDays + ' − ' + E.offN + ' off' : 'no dates', E.hasDates ? E.days + ' day' + (E.days === 1 ? '' : 's') : '–'],
    ['Planned % (time gone)', 'Working days gone ÷ working days in the sprint', E.hasDates ? E.elapsed + ' ÷ ' + E.days + ' working days' : 'no dates', pc(E.plannedPct, 1)],
    ['Planned value (PV)', 'Sprint budget × planned %', money(E.budget) + ' × ' + pc(E.plannedPct, 1), money(E.pv)],
    ['Earned % (work done)', 'Done work item hours ÷ planned hours, at most 100%', hrsf(E.doneH) + ' h ÷ ' + hrsf(E.planned) + ' h', pc(E.earnedPct, 1)],
    ['Earned value (EV)', 'Sprint budget × earned %', money(E.budget) + ' × ' + pc(E.earnedPct, 1), money(E.ev)],
    ['Schedule performance (SPI)', 'EV ÷ PV', E.pv > 0 ? money(E.ev) + ' ÷ ' + money(E.pv) : 'planned value is 0 so far', ratio(E.spi)],
    ['Actual cost (AC)', 'Cost entries dated inside the sprint, up to today', E.entries.length + ' entr' + (E.entries.length === 1 ? 'y' : 'ies'), money(E.ac)],
    ['Cost performance (CPI)', 'EV ÷ AC', E.ac > 0 ? money(E.ev) + ' ÷ ' + money(E.ac) : 'no cost entries yet', ratio(E.cpi)],
    ['Schedule variance (SV)', 'EV − PV', money(E.ev) + ' − ' + money(E.pv), sMoney(E.sv)],
    ['Cost variance (CV)', 'EV − AC', E.ac > 0 ? money(E.ev) + ' − ' + money(E.ac) : 'no cost entries yet', sMoney(E.cv)],
  ];
  return (
    <section className="sp-wrap" aria-label="Sprint plan and performance">
      <div>
        <h3 className="sp-h">Plan</h3>
        <div className="sp-grid">
          <Tile l="Start date" s={datesLocked ? 'Fixed by baseline ' + currentBaseline(S).version : 'Editable'}>
            {datesLocked ? <span className="sp-ro mono" title="This date is fixed by the baseline">{longDate(c.start)}</span> : <Cell value={c.start} type="date" label="Sprint start" onCommit={(v) => v && tk.patchContainer(c.id, { start: v })} />}
          </Tile>
          <Tile l="End date" s={(E.calDays ? E.calDays + ' calendar day' + (E.calDays === 1 ? '' : 's') + ' · ' : '') + (datesLocked ? 'fixed by baseline ' + currentBaseline(S).version : 'editable')}>
            {datesLocked ? <span className="sp-ro mono" title="This date is fixed by the baseline">{longDate(c.end)}</span> : <Cell value={c.end} type="date" label="Sprint end" onCommit={(v) => v && tk.patchContainer(c.id, { end: v })} />}
          </Tile>
          <Tile l="Working days" cls={E.hasDates && !E.days ? 'need' : ''} s={E.hasDates ? E.calDays + ' calendar − ' + E.offN + ' off day' + (E.offN === 1 ? '' : 's') : 'Needs dates'} title="Calendar days in the sprint minus its off days. Planned % is counted over these.">
            {E.hasDates ? E.days : '–'}
          </Tile>
          <Tile l={'Planned hours' + (hasPlan ? '' : ' · required')} cls={hasPlan ? '' : 'need'} s={hasPlan ? pc(E.share, 1) + ' of the project plan (' + hrsf(E.total) + ' h) · editable' : 'Enter how many hours this sprint can take'}>
            <Cell value={c.plannedHours} type="num" min={0} placeholder="Enter hours" label="Planned hours" onCommit={(v) => tk.patchContainer(c.id, { plannedHours: v })} />
          </Tile>
          <Tile l="Sprint budget" s={hasPlan || E.planned > 0 ? 'BAC ' + money(E.bac) + ' × ' + pc(E.share, 1) : 'Needs planned hours'} title="BAC × the sprint's share of the planned hours">
            {money(E.budget)}
          </Tile>
        </div>
        {datesLocked && (
          <div className="row" style={{ margin: '10px 0 0', gap: 12, alignItems: 'center' }}>
            <p className="hint" style={{ margin: 0, flex: '1 1 260px' }}>
              The start and end dates of this sprint are fixed by baseline {currentBaseline(S).version}. To move them, raise a change request: the dates unlock while it is open, and the next baseline records them.
            </p>
            <button className="btn" onClick={() => setAskDates(true)}>Request a date change</button>
          </div>
        )}
        {!datesLocked && dateCrOf(S, c) && (
          <p className="hint" style={{ margin: '10px 0 0' }}>
            The dates of this sprint are open for change under <button className="linkbtn" onClick={() => setCrOpen(dateCrOf(S, c).id)}>{dateCrOf(S, c).code}{dateCrOf(S, c).title ? ' · ' + dateCrOf(S, c).title : ''}</button>. The next baseline will record them.
          </p>
        )}
        {askDates && (
          <DateChangeDialog
            S={S}
            c={c}
            onClose={() => setAskDates(false)}
            onPick={({ crId, reason }) => {
              const id = tk.unlockDates(c.id, { crId, reason });
              setAskDates(false);
              if (!crId) setCrOpen(id); // a new request opens right away so its details can be filled in
            }}
          />
        )}
        {crOpen && <ChangeDrawer id={crOpen} onClose={() => setCrOpen(null)} />}
        {(hoursCrOf(S, c) || hoursLocked(S, c)) && (
          <p className="hint" style={{ margin: '10px 0 0' }}>
            {hoursCrOf(S, c)
              ? <>The work item hours and planned hours of this sprint are covered by <b>{hoursCrOf(S, c).code}</b>{hoursCrOf(S, c).title ? ' · ' + hoursCrOf(S, c).title : ''}. The next baseline will record them.</>
              : <>Work item hours and planned hours are fixed by baseline {currentBaseline(S).version}. Changing either needs a change request, raised or linked when you make the change. Moving work items out to the Backlog needs none.</>}
          </p>
        )}
      </div>

      <div>
        <h3 className="sp-h">Progress · live</h3>
        <div className="sp-grid">
          <Tile l="Work item hours" vcls={over ? 'bad' : ''} s={E.nItems + ' item' + (E.nItems === 1 ? '' : 's') + ' · ' + hrsf(E.doneH) + ' h done · ' + hrsf(E.openH) + ' h open'}
            bar={E.planned > 0 && <Bar f={E.itemsH / E.planned} tone={over ? 'bad' : 'good'} label={pc(E.itemsH / E.planned, 0) + ' of planned hours'} />}>
            {hrsf(E.itemsH)} h
          </Tile>
          <Tile l="Planned %" s={E.hasDates ? (E.started ? 'Working day ' + E.elapsed + ' of ' + E.days + (E.offToday ? ' · today is an off day' : '') : 'Starts ' + fdate(c.start)) : 'Needs dates'} title="Working days gone ÷ working days in the sprint (off days are skipped)"
            bar={E.hasDates && <Bar f={E.plannedPct} label={pc(E.plannedPct, 0) + ' of the time has gone'} />}>
            {E.hasDates ? pc(E.plannedPct, 0) : '–'}
          </Tile>
          <Tile l="Earned %" s={E.planned > 0 ? hrsf(E.doneH) + ' of ' + hrsf(E.planned) + ' planned hours done' : 'Needs planned hours'} title="Done work item hours ÷ planned hours"
            bar={E.planned > 0 && <Bar f={E.earnedPct} tone="good" label={pc(E.earnedPct, 0) + ' of the work is done'} />}>
            {E.planned > 0 ? pc(E.earnedPct, 0) : '–'}
          </Tile>
          <Tile l="Status" s={E.why}>
            <span className={'pill lg ' + E.cls}>{E.status}</span>
          </Tile>
        </div>
      </div>

      <div>
        <h3 className="sp-h">Earned value · as of {fdate(today())}</h3>
        <div className="sp-grid sp-grid5">
          <Tile l="PV · planned value" s="Sprint budget × planned %" title="What should be earned by today">{E.hasDates && E.planned > 0 ? money(E.pv) : '–'}</Tile>
          <Tile l="EV · earned value" s="Sprint budget × earned %" title="What the finished work is worth">{E.planned > 0 ? money(E.ev) : '–'}</Tile>
          <Tile l="AC · actual cost" s={E.entries.length + ' cost entr' + (E.entries.length === 1 ? 'y' : 'ies') + ' in the sprint'} title="Cost entries dated inside the sprint, up to today">{money(E.ac)}</Tile>
          <Tile l="SPI · schedule" vcls={tone(stCls(E.spi))} s={E.spi == null ? 'Not started yet' : 'EV ÷ PV · SV ' + sMoney(E.sv)} title="EV ÷ PV. Above 100% is ahead.">{E.spi == null ? '–' : pc(E.spi, 0)}</Tile>
          <Tile l="CPI · cost" vcls={tone(E.costCls)} s={E.cpi == null ? 'No cost entries yet' : E.costStatus + ' · CV ' + sMoney(E.cv)} title="EV ÷ AC. Above 100% is under budget.">{E.cpi == null ? '–' : pc(E.cpi, 0)}</Tile>
        </div>
      </div>

      <details className="card sp-calc">
        <summary>How these numbers are calculated</summary>
        <p className="hint" style={{ marginTop: 10 }}>Worked out automatically as of {fdate(today())} from this sprint's planned hours, dates, work items and cost entries. Only the planned hours and dates are typed in. Everything updates when you change a work item's status or a date, and as days pass.</p>
        <div className="scroll">
          <table className="tbl rwd sp-tbl">
            <thead><tr><th>Measure</th><th>Formula</th><th>With this sprint's numbers</th><th className="r">Result</th></tr></thead>
            <tbody>
              {rows.map((r) => (<tr key={r[0]}><td data-l="Measure"><b>{r[0]}</b></td><td data-l="Formula" className="msg">{r[1]}</td><td data-l="Numbers" className="mono">{r[2]}</td><td data-l="Result" className="r mono"><b>{r[3]}</b></td></tr>))}
            </tbody>
          </table>
        </div>
        {E.entries.length > 0 && (
          <>
            <h4 className="sp-h" style={{ margin: '14px 0 6px' }}>Cost entries counted in actual cost</h4>
            <div className="scroll">
              <table className="tbl rwd sp-tbl">
                <thead><tr><th>Date</th><th>Cost element</th><th>Description</th><th className="r">Amount</th></tr></thead>
                <tbody>
                  {E.entries.map((e, i) => (<tr key={e.id || i}><td data-l="Date" className="mono">{fdate(e.date)}</td><td data-l="Element">{e.element || '–'}</td><td data-l="Description" className="msg">{e.desc || ''}</td><td data-l="Amount" className="r mono">{money(nz(e.amount))}</td></tr>))}
                  <tr><td data-l=""></td><td data-l=""></td><td data-l="Total" className="msg"></td><td data-l="Total" className="r mono"><b>{money(E.ac)}</b></td></tr>
                </tbody>
              </table>
            </div>
          </>
        )}
        <h4 className="sp-h" style={{ margin: '14px 0 6px' }}>Status rules</h4>
        <ul className="msg" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li><b>Complete:</b> every work item in the sprint is done. <b>Overdue:</b> the end date has passed with work still open.</li>
          <li>Otherwise by SPI: <b>Ahead</b> 105% or more, <b>On track</b> 95% to 105%, <b>At risk</b> 80% to 95%, <b>Behind</b> below 80%. Cost status uses CPI: under budget at 100% or more, slightly over from 90%, over budget below 90%.</li>
          <li>Only working days count: off days marked on this sprint are skipped, and today counts as gone when it is a working day, so planned value reaches 100% on the sprint's last working day. Cost entries dated outside every sprint are not counted in any sprint.</li>
          <li>The Dashboard adds up these same sprint figures, so its planned value, SPI and S-curve follow the off days marked here.</li>
        </ul>
      </details>

      <SprintCapacity c={c} />
      <OffDays c={c} E={E} />
    </section>
  );
}

export default function SprintView() {
  const { S, nav, setNav } = useStore();
  const tk = useTasks();
  const c = containerById(S, nav.sprintId);
  const [q, setQ] = useState('');
  const [by, setBy] = useState('status');
  const [who, setWho] = useState('all');
  const [ft, setFt] = useState('all'); // work item type filter
  const [fg, setFg] = useState('all'); // tag filter
  const [lvl, setLvl] = useState(0); // levels shown in the list (0 = all)
  const [focus, setFocus] = useState(null); // name box to focus after an item is added or moved
  const [drag, setDrag] = useState(null); // { id, sub } while a row is dragged
  const [over, setOver] = useState(null); // { id, zone } the row it is over
  const [colDrag, setColDrag] = useState(null); // header being dragged
  const [colOver, setColOver] = useState(null); // { id, after } where it would land
  const [gover, setGover] = useState(null); // status group a row is being dragged over
  const [open, setOpen] = useState(null); // task shown in the drawer
  const [exp, setExp] = useState({});
  const [shut, setShut] = useState({});
  const [sel, setSel] = useState(() => new Set()); // ids of selected work items (list view)
  const last = useRef(null); // last clicked id, for shift-click range selection
  const hbar = useRef(null); // the sticky column-heading bar of the list
  const lbody = useRef(null); // the rows of the list (scrolls sideways when the columns need more room than the screen has)
  const [slid, setSlid] = useState(false); // phone: the rows are swiped sideways, so the pinned Name column shrinks to leave room for the others

  const ui = useUI();
  // "Filter by tag" in a tag's editor sets the Tag filter of the open sprint
  useEffect(() => {
    const f = (e) => e.detail && setFg(e.detail);
    window.addEventListener('sc-tag-filter', f);
    return () => window.removeEventListener('sc-tag-filter', f);
  }, []);
  const lc = useListCols();
  const depIdx = useDepIndex();
  const people = S.people.filter((p) => p.name);
  const kids = useMemo(() => kidsMap(c ? c.tasks : []), [c]);
  // items that match the search and assignee filter; their parents stay visible so you can see where they live
  const matched = useMemo(() => {
    if (!c) return new Set();
    const ql = q.trim().toLowerCase();
    return new Set(c.tasks.filter((t) => (!ql || t.name.toLowerCase().includes(ql) || (t.code || '').toLowerCase().includes(ql) || (t.tags || []).some((g) => g.toLowerCase().includes(ql.replace(/^#/, ''))) || crsFor(S, 'tasks', t.id).some((x) => (x.code + ' ' + (x.title || '')).toLowerCase().includes(ql))) && (ft === 'all' || t.type === ft) && (fg === 'all' || (fg === 'none' ? !(t.tags || []).length : hasTag(t, fg))) && (who === 'all' || (who === 'none' ? !(t.assignees || []).length : (t.assignees || []).includes(who)))).map((t) => t.id));
  }, [c, q, who, ft, fg]);
  const filtering = !!q.trim() || who !== 'all' || ft !== 'all' || fg !== 'all';
  const shown = useMemo(() => (!c ? new Set() : filtering ? withAncestors(c.tasks, matched) : new Set(c.tasks.map((t) => t.id))), [c, matched, filtering]);
  const tasks = useMemo(() => (c ? c.tasks.filter((t) => shown.has(t.id)) : []), [c, shown]);
  // a selection belongs to one sprint and one view
  useEffect(() => { setSel(new Set()); last.current = null; }, [nav.sprintId, nav.sprintView]);
  const [, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 60000); return () => clearInterval(t); }, []); // keeps today-based figures current on a page left open
  if (!c) return <div className="card">This sprint no longer exists. Pick another from the left.</div>;

  const idx = S.sprints.findIndex((s) => s.id === c.id);
  const next = S.sprints[idx + 1];
  const leaves = leafTasks(c.tasks);
  const work = leaves.filter((t) => !typeOf(S, t.type).milestone); // milestones carry no effort
  const unfinished = leaves.filter((t) => isOpen(S, t));
  // A sprint is only marked Done once its unfinished work has somewhere to go: the next sprint that is not done, or the Backlog.
  const nextOpen = S.sprints.slice(idx + 1).find((s) => s.status !== 'Done');
  const setStatus = (s) => {
    if (s !== 'Done' || c.status === 'Done' || !unfinished.length) { tk.patchContainer(c.id, { status: s }); return; }
    const n = unfinished.length;
    ui.ask({
      title: 'Mark ' + c.name + ' as Done?',
      body: n + ' work item' + (n === 1 ? ' is' : 's are') + ' not finished. Move ' + (n === 1 ? 'it' : 'them') + ' first: the sprint is marked Done only after the move. Items with children move with everything below them.',
      actions: [
        nextOpen && { label: 'Move to ' + nextOpen.name + ' and mark Done', primary: true, onClick: () => tk.moveOpen(c.id, nextOpen.id, { status: 'Done' }) },
        { label: 'Move to Backlog and mark Done', primary: !nextOpen, onClick: () => tk.moveOpen(c.id, 'backlog', { status: 'Done' }) },
      ].filter(Boolean),
    });
  };
  const outside = outsideSprint(S).filter((x) => x.sp.id === c.id).length;
  const E = sprintEvm(S, c); // live earned value figures for this sprint, recalculated on every change
  const cr = c.crId ? S.cr.find((x) => x.id === c.crId) : null;
  const missing = work.filter((t) => !t.effort).length;
  const assigned = leaves.filter((t) => (t.assignees || []).length).length;
  const pctA = leaves.length ? Math.round((assigned / leaves.length) * 100) : null;
  const tops = tasks.filter((t) => !t.parent);
  const groups = groupsOf(tops, by, S, !filtering);
  const view = nav.sprintView === 'wbs' ? 'list' : nav.sprintView; // the WBS view was merged into the list
  const maxDepth = lvl || Infinity;
  const nFilters = (who !== 'all') + (ft !== 'all') + (fg !== 'all') + (view === 'list' && lvl !== 0);
  const wbsOf = new Map(flatTree(c.tasks).map((r) => [r.t.id, r.wbs]));
  const parentIds = c.tasks.filter((t) => (kids.get(t.id) || []).length).map((t) => t.id);
  const ask = (f) => setFocus({ ...f, n: Date.now() });
  const expand = (id) => setExp((e) => ({ ...e, [id]: true }));
  const drop = (target, zone) => {
    if (!drag) return;
    if (zone === 'inside') {
      tk.place(drag.id, { parent: target.id });
      expand(target.id);
    } else tk.place(drag.id, { parent: target.parent || '', ref: target.id, pos: zone });
  };
  const sum = summarize(S, c);
  // effort is work added up; the duration is the time from the first start to the last due date, in working days
  const spanDays = sum.start && sum.end ? workDaysAfter(calendarOf(S), addDays(sum.start, -1), sum.end) : 0;
  // drag the right edge of the Name heading to change the column's width
  const startResize = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = e.currentTarget.parentElement.getBoundingClientRect().width;
    let last = startW;
    const move = (ev) => { last = startW + ev.clientX - startX; lc.setNameW(last, false); };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('col-resizing');
      lc.setNameW(last, true);
    };
    document.body.classList.add('col-resizing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const spCls = 'tg sp' + (lc.wrap ? ' wrapn' : '') + (lc.phone ? ' phone no-wbs' : '') + LIST_COLS.filter((x) => !lc.has(x.id) && !(lc.phone && x.id === 'wbs')).map((x) => ' no-' + x.id).join('');
  const boardTasks = leaves.filter((t) => matched.has(t.id));

  // an item is expanded when you opened it, or when it has children and you did not close it
  const isExp = (t) => (exp[t.id] != null ? exp[t.id] : (kids.get(t.id) || []).length > 0);
  const toggle = (t) => setExp({ ...exp, [t.id]: !isExp(t) });
  const branchIds = (t, d = 0) => [t.id].concat(isExp(t) && d + 1 < maxDepth ? (kids.get(t.id) || []).filter((k) => shown.has(k.id)).flatMap((k) => branchIds(k, d + 1)) : []);
  const allBranchIds = (t) => [t.id].concat((kids.get(t.id) || []).filter((k) => shown.has(k.id)).flatMap(allBranchIds));

  // selection only counts items that are currently visible (search / assignee filters can hide some)
  const order = [];
  groups.forEach((g) => !shut[g.key] && g.tasks.forEach((t) => branchIds(t).forEach((id) => !order.includes(id) && order.push(id))));
  const visible = new Set(tasks.map((t) => t.id));
  const chosen = [...sel].filter((id) => visible.has(id));
  // selecting a parent selects every work item below it (collapsed or not); clearing it clears them too
  const withKids = (id) => subtreeIds(c.tasks, id).filter((x) => shown.has(x));
  const toggleOne = (id, range) => {
    const n = new Set(sel);
    const on = !sel.has(id);
    const mark = (x) => withKids(x).forEach((k) => (on ? n.add(k) : n.delete(k)));
    if (range && last.current && order.includes(last.current) && order.includes(id)) {
      const a = order.indexOf(last.current), b = order.indexOf(id);
      order.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(mark);
    } else mark(id);
    last.current = id;
    setSel(n);
  };
  const setMany = (ids, on) => {
    const n = new Set(sel);
    ids.forEach((x) => withKids(x).forEach((k) => (on ? n.add(k) : n.delete(k))));
    setSel(n);
  };
  const addTo = (defaults) => (name) => tk.add(c.id, { name, ...defaults });
  const quickAdd = () => setOpen(tk.add(c.id, { name: 'Untitled task' }));

  return (
    <div className="sprint">
      <div className="crumb">
        <span>{S.meta.name}</span><span aria-hidden="true">/</span><span>{c.name}</span>
      </div>
      <div className="s-head">
        <div className="row" style={{ gap: 10, flexWrap: 'nowrap', minWidth: 0 }}>
          <SprintIcon status={c.status} size={22} />
          <Cell value={c.name} cls="h-name" label="Sprint name" onCommit={(v) => v && tk.patchContainer(c.id, { name: v })} />
        </div>
        <div className="row s-meta">
          <>
              <Menu
                className={'pill st-' + c.status.replace(' ', '')}
                label={c.status + ' ▾'}
                title="Sprint status"
                items={SPRINT_STATUSES.map((s) => ({ label: s, active: s === c.status, onClick: () => setStatus(s) }))}
              />
          </>
          <span className={'chip-d' + (missing ? ' warnc' : '')} style={{ padding: '0 10px' }} title="Work items with no effort (hours) entered">{missing ? missing + (missing === 1 ? ' item' : ' items') + ' without effort' : 'All items estimated'}</span>
          {cr && <button className={'pill ' + crCls(cr.status)} onClick={() => setNav({ view: 'project', tab: 'change' })} title="Open change control">{cr.code} · {cr.status}</button>}
          <ReportButton sprintId={c.id} />
        </div>
      </div>

      <div className="vtabs" role="tablist">
        {[['dash', 'Dashboard'], ['list', 'List'], ['board', 'Board'], ['deps', 'Dependencies']].map(([id, l]) => (
          <button key={id} className="vtab" role="tab" aria-selected={view === id} onClick={() => setNav({ sprintView: id })}>{l}</button>
        ))}
      </div>

      {view !== 'dash' && view !== 'deps' && (
      <div className="tools">
        <input className="c" style={{ maxWidth: 240 }} type="search" placeholder="Search tasks or tags" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tasks or tags" />
        {view === 'list' && (
          <label className="fld" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            Group by
            <select className="c" value={by} onChange={(e) => setBy(e.target.value)} style={{ width: 'auto' }}>
              {GROUP_BYS.map(([id, l]) => (<option key={id} value={id}>{l}</option>))}
            </select>
          </label>
        )}
        <span style={{ flex: 1 }} />
        <Menu
          className={'btn' + (nFilters ? ' on-filter' : '')}
          label={'Filters' + (nFilters ? ' · ' + nFilters + ' on' : '') + ' ▾'}
          title="Filter the work items"
          align="right"
          items={[]}
          footer={() => (
            <div className="filter-pnl">
              <label className="fld">Assignee
                <select className="c" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Filter by assignee">
                  <option value="all">Everyone</option><option value="none">Unassigned</option>
                  {people.map((x) => (<option key={x.id} value={x.id}>{x.name}</option>))}
                </select>
              </label>
              <label className="fld">Type
                    <select className="c" value={ft} onChange={(e) => setFt(e.target.value)} aria-label="Filter by type">
                      <option value="all">All types</option>
                      {typesOf(S).map((x) => (<option key={x.id} value={x.id}>{x.label}</option>))}
                    </select>
                  </label>
              {view === 'list' && (
                  <label className="fld">Show
                    <select className="c" value={lvl} onChange={(e) => setLvl(parseInt(e.target.value, 10))} aria-label="Levels to show">
                      <option value={0}>All levels</option><option value={1}>Level 1</option><option value={2}>Down to level 2</option><option value={3}>Down to level 3</option><option value={4}>Down to level 4</option>
                    </select>
                  </label>
              )}
                  <label className="fld">Tag
                    <select className="c" value={fg} onChange={(e) => setFg(e.target.value)} aria-label="Filter by tag">
                      <option value="all">All tags</option><option value="none">No tags</option>
                      {allTags(S).map((g) => (<option key={g} value={g}>{g}</option>))}
                    </select>
                  </label>
              <button className="btn" disabled={!nFilters} onClick={() => { setWho('all'); setFt('all'); setLvl(0); setFg('all'); }}>Clear filters</button>
            </div>
          )}
        />
        {view === 'list' && (
          <Menu
            className="btn"
            label="View ▾"
            title="Columns, wrapping and expanding"
            align="right"
            items={[
              { label: 'Wrap names', active: lc.wrap, keepOpen: true, onClick: () => lc.setWrap(!lc.wrap) },
              { label: 'Expand all', onClick: () => setExp(Object.fromEntries(parentIds.map((id) => [id, true]))) },
              { label: 'Collapse all', onClick: () => setExp(Object.fromEntries(parentIds.map((id) => [id, false]))) },
              { sep: true },
              { label: 'Columns shown', disabled: true },
              ...lc.items(),
            ]}
          />
        )}
        <Menu
          className="btn"
          label="Set up ▾"
          title="Tags, work item types and statuses"
          align="right"
          items={[
            view === 'list' && { label: 'Manage tags', onClick: () => ui.openTags() },
            view === 'list' && { label: 'Work item types', onClick: ui.openTypes },
            { label: 'Statuses', onClick: ui.openStatuses },
          ].filter(Boolean)}
        />
        <button className="btn primary" onClick={quickAdd}>+ Task</button>
      </div>
      )}

      {view === 'list' && <BulkBar ids={chosen} container={c} onDone={() => { setSel(new Set()); last.current = null; }} />}

      {sprintOverlaps(S).filter(([a, b]) => a.id === c.id || b.id === c.id).map(([a, b]) => (
        <div className="banner" key={a.id + b.id}>
          <span>{a.name} ({fdate(a.start)} – {fdate(a.end)}) overlaps {b.name} ({fdate(b.start)} – {fdate(b.end)}). Sprints in the same project cannot overlap: change the start or end date of one of them.</span>
        </div>
      ))}

      {outside > 0 && (
        <div className="banner warn">
          <span>{outside} work item{outside > 1 ? 's are' : ' is'} dated outside this sprint ({fdate(c.start)} – {fdate(c.end)}). Dates after the sprint ends stretch the whole project timeline and budget.</span>
          <button className="btn" onClick={() => tk.alignDates(c.id)}>Move dates into the sprint</button>
        </div>
      )}

      {c.status === 'Done' && unfinished.length > 0 && (
        <div className="banner">
          <span>This sprint has {unfinished.length} unfinished task{unfinished.length > 1 ? 's' : ''}</span>
          <span className="row">
            {next && <button className="btn" onClick={() => tk.moveOpen(c.id, next.id)}>Move to {next.name}</button>}
            <button className="btn" onClick={() => tk.moveOpen(c.id, 'backlog')}>Move to Backlog</button>
          </span>
        </div>
      )}

      <div className="s-cards">
        <div className="s-card"><span className={'s-ic ' + (c.tasks.length ? 'good' : 'warn')}>{c.tasks.length ? '✓' : '!'}</span><div><b>Work items</b><div className="msg">{c.tasks.length} planned{leaves.length !== c.tasks.length ? ' · ' + leaves.length + ' at the lowest level' : ''}</div></div></div>
        <div className="s-card"><span className={'s-ic ' + (pctA === 100 ? 'good' : 'warn')}>{pctA === 100 ? '✓' : '!'}</span><div><b>Assigned</b><div className="msg">{pctA == null ? 'No tasks yet' : pctA + '% assigned'}</div></div></div>
        <div className="s-card"><span className={'s-ic ' + (!c.tasks.length || missing ? 'warn' : 'good')}>{!c.tasks.length || missing ? '!' : '✓'}</span><div><b>Effort</b><div className="msg">{!c.tasks.length ? 'No tasks yet' : missing ? missing + ' task' + (missing > 1 ? 's' : '') + ' missing effort' : 'All tasks estimated'}</div></div></div>
      </div>

      {view === 'dash' ? (
        <SprintPanel S={S} c={c} E={E} cr={cr} tk={tk} setNav={setNav} />
      ) : view === 'deps' ? (
        <DependencyView c={c} onOpen={setOpen} />
      ) : view === 'list' ? (
        <>
        <p className="msg wbs-help">Click a name to edit it · Enter adds an item below · Tab / Shift+Tab indent and outdent · Alt+↑ / ↓ reorder · drag ⋮⋮ to reorder or drop onto an item to nest, or (grouped by Status) drop into another status group to change its status · click a Status to change it · Σ values add up from the child items.</p>
        <div className={'sp-list' + (lc.phone && slid ? ' slid' : '')} style={lc.vars}>
          <div
            className="sp-hbar"
            ref={hbar}
            onWheel={(e) => { if (lbody.current && Math.abs(e.deltaX) > Math.abs(e.deltaY)) lbody.current.scrollLeft += e.deltaX; }}
          >
          <div className={spCls}>
            <div className="tg-row tg-h">
              {LIST_COLS.slice(0, 1).map((c) => (<div key={c.id} className="h-wbs">WBS</div>))}
              <div className="tg-name"><TriBox all={tasks.length > 0 && chosen.length === tasks.length} some={chosen.length > 0} onChange={(e) => setMany(tasks.map((t) => t.id), e.target.checked)} label="Select all tasks" />Name<span
                className="col-rs"
                role="separator"
                aria-orientation="vertical"
                aria-label="Name column width. Drag to resize, double-click to reset, or use the left and right arrow keys."
                tabIndex={0}
                title="Drag to change the width of the Name column. Double-click to reset."
                onPointerDown={startResize}
                onDoubleClick={() => lc.setNameW(null, true)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                  e.preventDefault();
                  const w = e.currentTarget.parentElement.getBoundingClientRect().width;
                  lc.setNameW(w + (e.key === 'ArrowRight' ? 24 : -24), true);
                }}
              /></div>
              {LIST_COLS.slice(1).map((c) => (
                <div
                  key={c.id}
                  className={'th h-' + c.id + (colDrag === c.id ? ' dragging' : '') + (colOver && colOver.id === c.id ? (colOver.after ? ' ins-after' : ' ins-before') : '')}
                  draggable
                  title="Drag to move this column"
                  onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'col:' + c.id); setColDrag(c.id); }}
                  onDragEnd={() => { setColDrag(null); setColOver(null); }}
                  onDragOver={(e) => {
                    if (!colDrag || colDrag === c.id) return;
                    e.preventDefault();
                    const b = e.currentTarget.getBoundingClientRect();
                    const after = e.clientX > b.left + b.width / 2;
                    if (!colOver || colOver.id !== c.id || colOver.after !== after) setColOver({ id: c.id, after });
                  }}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setColOver(null); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (colDrag && colOver && colOver.id === c.id) lc.move(colDrag, c.id, colOver.after);
                    setColDrag(null);
                    setColOver(null);
                  }}
                >
                  <span>{c.label}</span>
                  <Menu className="x th-x" label="▾" title={'Column options: ' + c.label} items={[{ label: 'Hide column', onClick: () => lc.toggle(c.id) }]} />
                </div>
              ))}
              <div className="h-open"><Menu className="x th-plus" label="＋" title="Add or remove columns" items={lc.items()} /></div>
            </div>
          </div>
          </div>
          <div className="sp-body" ref={lbody} onScroll={(e) => { const x = e.currentTarget.scrollLeft; if (hbar.current) hbar.current.scrollLeft = x; if ((x > 8) !== slid) setSlid(x > 8); }}>
          <div className={spCls}>
            {groups.map((g) => {
              const hide = shut[g.key];
              return (
                <div
                  key={g.key}
                  className={'tg-group' + (gover === g.key ? ' drop-group' : '')}
                  onDragOver={(e) => {
                    if (by !== 'status' || !drag || drag.status === g.key) return;
                    e.preventDefault(); // drop here to set the status of the dragged work item
                    if (gover !== g.key) setGover(g.key);
                  }}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setGover(null); }}
                  onDrop={(e) => {
                    if (by === 'status' && drag && drag.status !== g.key) {
                      e.preventDefault();
                      tk.setStatus(drag.id, g.key);
                    }
                    setDrag(null);
                    setOver(null);
                    setGover(null);
                  }}
                >
                  <div className="g-hd">
                    <TriBox
                      all={g.tasks.length > 0 && g.tasks.flatMap(allBranchIds).every((id) => sel.has(id))}
                      some={g.tasks.flatMap(allBranchIds).some((id) => sel.has(id))}
                      onChange={(e) => setMany(g.tasks.flatMap(allBranchIds), e.target.checked)}
                      label={'Select all in ' + g.label}
                    />
                    <button className="x" onClick={() => setShut({ ...shut, [g.key]: !hide })} aria-label={hide ? 'Expand group' : 'Collapse group'}>{hide ? '▸' : '▾'}</button>
                    <span className="g-chip" style={{ background: g.color }}>{g.label}</span>
                    <span className="msg">{g.tasks.length}</span>
                  </div>
                  {!hide && g.tasks.map((t) => (
                    <Branch key={t.id} t={t} depth={0} ctx={{ kids, visible: shown, isExp, toggle, onOpen: setOpen, sel, onSelect: toggleOne, filtering, tk, maxDepth, wbsOf, drag, over, setDrag, setOver, drop, focus, ask, expand, tasks: c.tasks, by, grp: g.key, setGover, wrap: lc.wrap, depIdx }} />
                  ))}
                  {!hide && <div className="tg-add"><AddRow onAdd={addTo(g.defaults)} /></div>}
                </div>
              );
            })}
            {c.tasks.length > 0 && (
              <div className="tg-row tg-tot">
                <div className="h-wbs" /><div className="tg-name"><b>Total</b> <span className="msg">{sum.items} work item{sum.items === 1 ? '' : 's'} · {sum.leaves} at the lowest level · {hrsf(sum.hrs)} h of work · {spanDays ? spanDays + ' working day' + (spanDays === 1 ? '' : 's') + ' from start to due' : 'no dates yet, so no duration'}</span></div>
                <div className="h-assignee" /><div className="c-start msg">{sum.start ? fdate(sum.start) : ''}</div><div className="c-due msg">{sum.end ? fdate(sum.end) : ''}</div><div className="h-priority" />
                <div className="c-eff mono" title="Effort is the work in hours added up. It is not elapsed time: people working in parallel finish sooner than the hours suggest. The duration is shown next to Total.">{hrsf(sum.hrs)}</div>
                <div className="c-pct w-pct">{sum.pct == null ? null : (<><div className="bar"><i style={{ width: Math.min(100, sum.pct * 100) + '%' }} /></div><span className="mono">{pc(sum.pct, 0)}</span></>)}</div>
                <div className="h-status" /><div className="h-deps" /><div className="h-tags" /><div className="h-code" /><div className="h-type" /><div className="h-doneOn" /><div className="h-parent" /><div className="c-open" />
              </div>
            )}
            {!groups.length && <div className="empty">{filtering ? 'No tasks match your search or filter.' : 'No tasks yet. Use + Task to add the first one.'}</div>}
          </div>
          </div>
        </div>
        </>
      ) : (
        <Board tasks={boardTasks} all={leaves} onOpen={setOpen} onAdd={(status, name) => tk.add(c.id, { name, status })} />
      )}

      {open && <TaskDrawer taskId={open} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </div>
  );
}
