import { useState } from 'react';
import { useStore } from '../store/StoreContext';
import { useTasks } from '../store/useTasks';
import { Modal, useUI } from './UI';
import Menu from './Menu';
import { StatusIcon } from './Bits';
import { PRIORITIES, allTags, cleanTag, findTask, hasTag, statusesOf, tagColor } from '../lib/tasks';
import { useTags } from '../store/useTags';
import { TagAdder } from './Tags';
import { fdate } from '../lib/dates';
import { canSeeBudget, tabAllowed } from '../lib/access';
import { useCrLinks } from '../store/useCrLinks';
import { crMenuItems } from './CrLinks';

// Asks for one value (a date or a number) and applies it to every selected work item
function ValueDialog({ kind, count, tasks, container, onApply, onClose }) {
  const isDate = kind === 'start' || kind === 'due';
  const title = { start: 'Set start date', due: 'Set due date', effort: 'Set effort (hours)' }[kind];
  const [v, setV] = useState('');
  const neg = !isDate && v !== '' && parseFloat(v) < 0;
  const ok = v !== '' && (isDate || (!isNaN(parseFloat(v)) && !neg));
  const outside = isDate && v && container.start && container.end && (v < container.start || v > container.end);
  const clash = isDate && v ? tasks.filter((t) => (kind === 'start' ? t.due && t.due < v : t.start && t.start > v)).length : 0;
  const apply = () => {
    if (!ok) return;
    onApply(isDate ? v : parseFloat(v));
    onClose();
  };
  return (
    <Modal title={title} onClose={onClose}>
      <div onKeyDown={(e) => e.key === 'Enter' && apply()}>
        <label className="fld">{isDate ? 'Date' : 'Hours'}
          <input className="c" type={isDate ? 'date' : 'number'} step={isDate ? undefined : 'any'} min={isDate ? undefined : 0} autoFocus value={v} onChange={(e) => setV(e.target.value)} />
        </label>
        {neg && <p className="msg" style={{ color: 'var(--bad)' }} role="alert">Effort cannot be negative. Enter 0 or more hours.</p>}
        {outside && <p className="msg" style={{ color: 'var(--warn)' }}>This date is outside the sprint ({fdate(container.start)} – {fdate(container.end)}). It will stretch the project timeline and budget.</p>}
        {clash > 0 && <p className="msg" style={{ color: 'var(--warn)' }}>{clash} selected item{clash > 1 ? 's have' : ' has'} a {kind === 'start' ? 'due date before this start date' : 'start date after this due date'}.</p>}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!ok} onClick={apply}>Apply to {count} item{count > 1 ? 's' : ''}</button>
        </div>
      </div>
    </Modal>
  );
}

// Bulk actions for the selected work items of a sprint or the Backlog
export default function BulkBar({ ids, container, onDone }) {
  const { S, setNav, role } = useStore();
  const tk = useTasks();
  const tg = useTags();
  const lk = useCrLinks();
  const ui = useUI();
  const [dlg, setDlg] = useState(null);
  if (!ids.length) return null;

  const backlog = container.id === 'backlog';
  const tasks = ids.map((id) => findTask(S, id)).filter(Boolean).map((f) => f.t);
  const n = ids.length;

  const people = S.people.filter((p) => p.name && !p.left).map((p) => {
    const has = tasks.filter((t) => (t.assignees || []).includes(p.id)).length;
    return { label: p.name, active: has === tasks.length, hint: has && has < tasks.length ? 'some' : '', keepOpen: true, onClick: () => tk.assignMany(ids, p.id, has !== tasks.length) };
  });
  const assigneeItems = people.concat([
    { sep: true },
    { label: 'Clear all assignees', onClick: () => tk.patchMany(ids, { assignees: [] }) },
    tabAllowed(role, 'people') && { label: 'Manage stakeholders…', onClick: () => setNav({ view: 'project', tab: 'people' }) },
  ].filter(Boolean));
  // bulk tagging: a tag is on for all (tick), some, or none of the selected work items; one click sets it on all, or takes it off all
  const tagItems = allTags(S).map((g) => {
    const has = tasks.filter((t) => hasTag(t, g)).length;
    return {
      label: <span className="sm-item"><i className="tag-dot" style={{ '--tc': tagColor(S, g) }} />{g}</span>,
      active: has === tasks.length, hint: has && has < tasks.length ? 'some' : '', keepOpen: true,
      onClick: () => tg.tagMany(ids, g, has !== tasks.length),
    };
  });
  if (!tagItems.length) tagItems.push({ label: 'No tags in this project yet', disabled: true });
  tagItems.push(
    { sep: true },
    { label: 'Remove all tags', disabled: !tasks.some((t) => (t.tags || []).length), onClick: () => tg.clearMany(ids) },
    { label: 'Manage tags…', onClick: () => ui.openTags() }
  );
  const prio = PRIORITIES.map((p) => ({ label: p.label, active: tasks.every((t) => t.priority === p.id), onClick: () => tk.patchMany(ids, { priority: p.id }) })).concat([
    { sep: true },
    { label: 'Clear priority', onClick: () => tk.patchMany(ids, { priority: '' }) },
  ]);
  const dates = [
    { label: 'Set start date…', onClick: () => setDlg('start') },
    { label: 'Set due date…', onClick: () => setDlg('due') },
    { sep: true },
    { label: 'Clear start date', onClick: () => tk.patchMany(ids, { start: '' }) },
    { label: 'Clear due date', onClick: () => tk.patchMany(ids, { due: '' }) },
  ];
  const effort = [
    { label: 'Set effort…', onClick: () => setDlg('effort') },
    { label: 'Clear effort', onClick: () => tk.patchMany(ids, { effort: null }) },
  ];
  const targets = S.sprints.filter((s) => s.id !== container.id).map((s) => ({ label: s.name, hint: s.status === 'Not started' ? '' : s.status, onClick: () => { tk.moveMany(ids, s.id); onDone(); } }));
  if (!backlog) targets.push({ sep: true }, { label: 'Backlog', hint: 'clears status and dates', onClick: () => { tk.moveMany(ids, 'backlog'); onDone(); } });
  const more = [
    { label: 'Duplicate', onClick: () => tk.duplicateMany(ids) },
    { sep: true },
    {
      label: 'Delete…',
      danger: true,
      onClick: () =>
        ui.ask({
          title: 'Delete ' + n + ' work item' + (n > 1 ? 's' : '') + '?',
          body: 'The selected work items and everything below them will be permanently deleted.' + tk.depNote(ids),
          confirm: 'Delete',
          danger: true,
          onConfirm: () => {
            tk.removeMany(ids);
            onDone();
          },
        }),
    },
  ];

  return (
    <>
      <div className="selbar" role="region" aria-label="Bulk actions">
        <b>{n} selected</b>
        {!backlog && (
          <Menu
            className="btn primary"
            label="Status ▾"
            title="Set status for selected work items"
            items={statusesOf(S).map((st) => ({
              label: (<span className="sm-item"><StatusIcon status={st} size={14} />{st.label}</span>),
              active: tasks.every((t) => t.status === st.id),
              onClick: () => { tk.setStatus(ids, st.id); onDone(); }, // the selection ends with the action, so it cannot be reused by accident on the next one
            }))}
          />
        )}
        <Menu className="btn" label="Assignees ▾" title="Assign selected work items" items={assigneeItems} />
        <Menu
          className="btn"
          label="Tags ▾"
          title="Add or remove tags on the selected work items"
          items={tagItems}
          footer={() => <TagAdder placeholder="New tag for all selected" autoFocus={false} onAdd={(name) => { const g = cleanTag(name); if (g) tg.tagMany(ids, g, true); }} />}
        />
        {canSeeBudget(role) && <Menu className="btn" label="Change request ▾" title="Link the selected work items to a change request, or unlink them" items={crMenuItems(S, 'tasks', ids, lk, setNav)} />}
        <Menu className="btn" label="Priority ▾" title="Set priority for selected work items" items={prio} />
        {!backlog && <Menu className="btn" label="Dates ▾" title="Set dates for selected work items" items={dates} />}
        <Menu className="btn" label="Effort ▾" title="Set effort for selected work items" items={effort} />
        {targets.length > 0 && <Menu className="btn" label="Move to ▾" title="Move selected work items" items={targets} />}
        <Menu className="btn" label="More ▾" title="More actions" items={more} />
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={onDone}>Clear selection</button>
      </div>
      {dlg && (
        <ValueDialog
          kind={dlg}
          count={n}
          tasks={tasks}
          container={container}
          onClose={() => setDlg(null)}
          onApply={(v) => tk.patchMany(ids, dlg === 'effort' ? { effort: v } : dlg === 'start' ? { start: v } : { due: v })}
        />
      )}
    </>
  );
}
