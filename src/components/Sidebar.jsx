import { useState } from 'react';
import Logo from './Logo.jsx';
import { useStore } from '../store/StoreContext';
import { useUI } from './UI';
import Menu from './Menu';
import { BacklogIcon, FolderIcon, SprintIcon } from './Bits';
import { blankProject, containerById, isOpen } from '../lib/tasks';
import { downloadCsv, exportCsv } from '../lib/csvImport';
import { leafTasks } from '../lib/hier';
import DirectoryPanel from './DirectoryPanel';
import ImportDialog from './ImportDialog';
import { canEdit, canSeeSettings, roleOf } from '../lib/access';
import '../drafts.css';
import '../team.css';

function InlineEdit({ value, onDone }) {
  const [v, setV] = useState(value);
  const finish = (save) => onDone(save && v.trim() ? v.trim() : null);
  return (
    <input
      className="c sb-edit"
      autoFocus
      value={v}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      }}
      aria-label="Name"
    />
  );
}

export default function Sidebar({ onNavigate }) {
  const { W, nav, updateW, setNav, saved, cloud, access } = useStore();
  const isAdmin = !cloud || access.admin;
  // Download a sprint or the backlog as a CSV in the import layout (it has the Code column): edit it, then Import work items to update
  const slug = (x) => String(x || 'items').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'items';
  const dl = (p, cid) => {
    const c = containerById(p, cid);
    if (!c || !c.tasks.length) return;
    downloadCsv(exportCsv(p, cid), slug(p.name) + '-' + slug(cid === 'backlog' ? 'Backlog' : c.name) + '-work-items.csv');
  };
  const mayManage = (pid) => !cloud || canSeeSettings(roleOf(access, pid)); // Admin and Project Manager
  const mayCsv = (pid) => !cloud || canEdit(roleOf(access, pid)); // CSV download and import: Admin, Project Manager and Team member (not Viewer)
  const csvItems = (p, cid, has) => (mayCsv(p.id) ? [
    { label: 'Download work items (CSV)', disabled: !has, onClick: () => dl(p, cid) },
    { label: 'Import work items (CSV)…', onClick: () => setImp({ pid: p.id, cid }) },
  ] : []);
  const ui = useUI();
  const [closed, setClosed] = useState({});
  const [editing, setEditing] = useState(null);
  const [dir, setDir] = useState(false);
  const [imp, setImp] = useState(null); // { pid, cid } while the CSV import is open
  const go = (patch) => {
    setNav(patch);
    onNavigate && onNavigate();
  };

  const addProject = () => {
    const p = blankProject('New project');
    updateW((w) => {
      w.projects.push(p);
      w.nav = { ...w.nav, projectId: p.id, view: 'project', sprintId: null, tab: 'dash' };
    });
    setClosed((c) => ({ ...c, [p.id]: false }));
    setEditing('p:' + p.id);
  };
  // a sprint is only created from the form, which asks for its name, dates and planned hours
  const addSprint = (pid) => ui.openSprint(pid, { onCreated: () => setClosed((c) => ({ ...c, [pid]: false })) });
  const rename = (kind, pid, sid, name) => {
    setEditing(null);
    if (!name) return;
    updateW((w) => {
      const p = w.projects.find((x) => x.id === pid);
      if (kind === 'p') p.meta.name = name;
      else p.sprints.find((s) => s.id === sid).name = name;
    });
  };
  // Move a project one place up (-1) or down (+1) in the list. The order is shared: it is saved as each project's position in
  // Supabase, and only an Admin's order is saved (lib/cloud.js), so only Admins get these menu items.
  const moveProject = (pid, step) =>
    updateW((w) => {
      const i = w.projects.findIndex((x) => x.id === pid);
      const j = i + step;
      if (i < 0 || j < 0 || j >= w.projects.length) return;
      const [p] = w.projects.splice(i, 1);
      w.projects.splice(j, 0, p);
    });
  const delProject = (p) =>
    ui.ask({
      title: 'Delete project?',
      body: `“${p.meta.name}” and everything in it (sprints, tasks, budget, RACI, RAID) will be permanently deleted.`,
      confirm: 'Delete project',
      danger: true,
      onConfirm: () => updateW((w) => (w.projects = w.projects.filter((x) => x.id !== p.id))),
    });
  const delDraft = (p, d) =>
    ui.ask({
      title: 'Delete this draft sprint?',
      body: `“${d.name}” is only a draft, so no work items are lost. Its change request stays as it is.`,
      confirm: 'Delete draft',
      danger: true,
      onConfirm: () =>
        updateW((w) => {
          const pr = w.projects.find((x) => x.id === p.id);
          pr.drafts = (pr.drafts || []).filter((x) => x.id !== d.id);
        }),
    });
  const delSprint = (p, s) =>
    ui.ask({
      title: 'Delete sprint?',
      body: `“${s.name}” and its ${s.tasks.length} task${s.tasks.length === 1 ? '' : 's'} will be permanently deleted.`,
      confirm: 'Delete sprint',
      danger: true,
      onConfirm: () =>
        updateW((w) => {
          const pr = w.projects.find((x) => x.id === p.id);
          pr.sprints = pr.sprints.filter((x) => x.id !== s.id);
        }),
    });

  return (
    <aside className="sb" aria-label="Projects and sprints">
      <div className="sb-head">
        <Logo className="sb-logo" />
        <span className="sb-ws">Sprint Control</span>
        {isAdmin && <button className="btn icon" onClick={addProject} title="New project" aria-label="New project">+</button>}
      </div>

      <div className="sb-scroll">
        <div className="sb-sec">Projects</div>
        {W.projects.map((p, pi) => {
          const isCur = p.id === nav.projectId;
          const open = !closed[p.id];
          const key = 'p:' + p.id;
          return (
            <div key={p.id}>
              <div className={'sb-row' + (isCur && nav.view === 'project' ? ' on' : '')}>
                <button className="sb-chev" onClick={() => setClosed((c) => ({ ...c, [p.id]: open }))} aria-label={open ? 'Collapse' : 'Expand'}>{open ? '▾' : '▸'}</button>
                {editing === key ? (
                  <InlineEdit value={p.meta.name} onDone={(n) => rename('p', p.id, null, n)} />
                ) : (
                  <button className="sb-main" onClick={() => go({ projectId: p.id, view: 'project' })}>
                    <FolderIcon />
                    <span className="sb-name">{p.meta.name}</span>
                  </button>
                )}
                {mayManage(p.id) && <button className="sb-act" title="Add sprint" aria-label="Add sprint" onClick={() => addSprint(p.id)}>+</button>}
                {mayManage(p.id) && (
                  <Menu
                    className="sb-act"
                    label="⋯"
                    title="Project actions"
                    items={[
                      { label: 'Rename', onClick: () => setEditing(key) },
                      { label: 'Add sprint', onClick: () => addSprint(p.id) },
                      ...(isAdmin && W.projects.length > 1 ? [
                        { sep: true },
                        { label: 'Move up', disabled: pi === 0, onClick: () => moveProject(p.id, -1) },
                        { label: 'Move down', disabled: pi === W.projects.length - 1, onClick: () => moveProject(p.id, 1) },
                      ] : []),
                      ...(isAdmin ? [{ sep: true }, { label: W.projects.length > 1 ? 'Delete project' : 'Delete project (keep at least one)', danger: true, disabled: W.projects.length < 2, onClick: () => delProject(p) }] : []),
                    ]}
                  />
                )}
              </div>
              {open && (
                <div className="sb-kids">
                  {p.sprints.map((s) => {
                    const sk = 's:' + s.id;
                    const n = leafTasks(s.tasks).filter((t) => isOpen(p, t)).length;
                    return (
                      <div key={s.id} className={'sb-row kid' + (isCur && nav.view === 'sprint' && nav.sprintId === s.id ? ' on' : '')}>
                        {editing === sk ? (
                          <InlineEdit value={s.name} onDone={(v) => rename('s', p.id, s.id, v)} />
                        ) : (
                          <button className="sb-main" onClick={() => go({ projectId: p.id, view: 'sprint', sprintId: s.id })}>
                            <SprintIcon status={s.status} />
                            <span className="sb-name">{s.name}</span>
                            {n > 0 && <span className="badge">{n}</span>}
                          </button>
                        )}
                        {mayCsv(p.id) && (
                          <Menu
                            className="sb-act"
                            label="⋯"
                            title="Sprint actions"
                            items={[
                              ...csvItems(p, s.id, s.tasks.length > 0),
                              ...(mayManage(p.id) ? [
                                { sep: true },
                                { label: 'Rename', onClick: () => setEditing(sk) },
                                { label: 'Delete sprint', danger: true, onClick: () => delSprint(p, s) },
                              ] : []),
                            ]}
                          />
                        )}
                      </div>
                    );
                  })}
                  {(p.drafts || []).map((d) => (
                    <div key={d.id} className={'sb-row kid' + (isCur && nav.view === 'draft' && nav.draftId === d.id ? ' on' : '')}>
                      <button className="sb-main" title="Draft sprint: waiting for its change request to be approved" onClick={() => go({ projectId: p.id, view: 'draft', sprintId: null, draftId: d.id })}>
                        <span className="sb-draft" aria-hidden="true" />
                        <span className="sb-name dr">{d.name}</span>
                        <span className="badge draft">Draft</span>
                      </button>
                      {mayManage(p.id) && <Menu className="sb-act" label="⋯" title="Draft sprint actions" items={[{ label: 'Delete draft', danger: true, onClick: () => delDraft(p, d) }]} />}
                    </div>
                  ))}
                  <div className={'sb-row kid' + (isCur && nav.view === 'sprint' && nav.sprintId === 'backlog' ? ' on' : '')}>
                    <button className="sb-main" onClick={() => go({ projectId: p.id, view: 'sprint', sprintId: 'backlog' })}>
                      <BacklogIcon />
                      <span className="sb-name">Backlog</span>
                      {p.backlog.tasks.length > 0 && <span className="badge">{p.backlog.tasks.length}</span>}
                    </button>
                    {mayCsv(p.id) && <Menu className="sb-act" label="⋯" title="Backlog actions" items={csvItems(p, 'backlog', p.backlog.tasks.length > 0)} />}
                  </div>
                  {mayManage(p.id) && <button className="sb-add" onClick={() => addSprint(p.id)}>+ Add sprint</button>}
                </div>
              )}
            </div>
          );
        })}
        {isAdmin && <button className="sb-add top" onClick={addProject}>+ New project</button>}
      </div>

      <div className="sb-foot">
        {isAdmin && cloud && <button className="btn sb-foot-wide" onClick={() => setDir(true)}>Stakeholder directory</button>}
        <div className="sb-foot-row">
          {!cloud && isAdmin && <button className="btn" onClick={() => { ui.openData(); onNavigate && onNavigate(); }}>Data</button>}
          {cloud && <button className="btn" onClick={cloud.signOut} title={cloud.email}>Sign out</button>}
          <span className="msg sb-saved" title={saved}>{saved}</span>
        </div>
      </div>
      {dir && <DirectoryPanel onClose={() => setDir(false)} />}
      {imp && <ImportDialog pid={imp.pid} cid={imp.cid} onClose={() => setImp(null)} />}
    </aside>
  );
}
