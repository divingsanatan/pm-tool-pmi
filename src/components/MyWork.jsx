import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store/StoreContext';
import { supabase } from '../lib/supabase';
import { myWork } from '../lib/myWork';
import { fdate, today } from '../lib/dates';
import { pc } from '../lib/format';
import { canManageMembers } from '../lib/access';

// Which stakeholder the signed-in person is, per project. Found through the directory email (my_people, migration 0012);
// otherwise the person picks themselves once, kept in this browser.
let linked = null; // { [projectId]: personId }, fetched once per page load
async function fetchLinked(online) {
  if (linked || !supabase || !online) return linked || {}; // local mode and the demo never ask Supabase
  try {
    const r = await supabase.rpc('my_people');
    linked = {};
    (r.data || []).forEach((x) => { if (!linked[x.project_id]) linked[x.project_id] = x.person_id; });
  } catch (e) {
    linked = {};
  }
  return linked;
}
const pickKey = (pid) => 'sprint-control-me:' + pid;
const readPick = (pid) => { try { return localStorage.getItem(pickKey(pid)) || ''; } catch (e) { return ''; } };
const writePick = (pid, v) => { try { if (v) localStorage.setItem(pickKey(pid), v); else localStorage.removeItem(pickKey(pid)); } catch (e) { /* private mode */ } };

const PACE = { good: ['On pace', 'var(--good)'], warn: ['A little behind', 'var(--warn)'], bad: ['Behind', 'var(--bad)'] };

export default function MyWork() {
  const { S, setNav, role, cloud } = useStore();
  const manager = canManageMembers(role); // Admins and PMs may look at anyone's work, including people who never sign in
  const [auto, setAuto] = useState(() => (linked ? linked[S.id] || '' : ''));
  const [pick, setPick] = useState(() => readPick(S.id));
  const [viewAs, setViewAs] = useState('');
  useEffect(() => {
    let off = false;
    setPick(readPick(S.id));
    setViewAs('');
    fetchLinked(!!cloud).then((m) => { if (!off) setAuto(m[S.id] || ''); });
    return () => { off = true; };
  }, [S.id]);

  const people = S.people.filter((p) => p.name);
  const self = (auto && people.some((p) => p.id === auto) && auto) || (pick && people.some((p) => p.id === pick) && pick) || '';
  const me = (manager && viewAs && people.some((p) => p.id === viewAs) && viewAs) || self;
  const others = !!me && me !== self;
  const asOf = today();
  const M = useMemo(() => myWork(S, me, asOf), [S, me, asOf]);
  const choose = (v) => { writePick(S.id, v); setPick(v); };
  const name = (people.find((p) => p.id === me) || {}).name;

  return (
    <section className="card">
      <div className="row sp" style={{ alignItems: 'flex-start' }}>
        <div>
          <h2 style={{ margin: 0 }}>{!me ? 'My work' : others ? 'Work of ' + name : 'My work · ' + name}</h2>
          <p className="hint" style={{ margin: '4px 0 12px' }}>{others ? name + '’s work items in this project, in hours. Shared items count by their share.' : 'Your own work items in this project, in hours. Shared items count by your share.'}</p>
        </div>
        {people.length > 0 && (manager ? (
          <label className="row" style={{ gap: 6, fontSize: 13 }}>
            <span className="msg">View as</span>
            <select value={me} onChange={(e) => setViewAs(e.target.value === self ? '' : e.target.value)} aria-label="Whose work to show">
              {!self && <option value="">Choose…</option>}
              {people.map((p) => (<option key={p.id} value={p.id}>{p.id === self ? p.name + ' (me)' : p.name}</option>))}
            </select>
          </label>
        ) : !auto && (
          <label className="row" style={{ gap: 6, fontSize: 13 }}>
            <span className="msg">I am</span>
            <select value={me} onChange={(e) => choose(e.target.value)} aria-label="Which stakeholder are you">
              <option value="">Choose…</option>
              {people.map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}
            </select>
          </label>
        ))}
      </div>

      {!me && <p className="msg" style={{ margin: 0 }}>{manager ? 'Choose a person to see their progress.' : 'Choose who you are to see your own progress. This is kept in this browser only.'}</p>}
      {me && M && !M.total && <p className="msg" style={{ margin: 0 }}>No work items in the sprints are assigned to {others ? name : 'you'} yet.</p>}
      {me && M && M.total > 0 && (
        <>
          <div className="dc-big">
            <div>
              <span>This sprint</span>
              {M.sprint && M.sprint.pct != null ? (
                <>
                  <b style={{ color: PACE[M.sprint.pace][1] }}>{pc(M.sprint.pct, 0)} done</b>
                  <small>{M.sprint.done} h of {M.sprint.planned} h · {PACE[M.sprint.pace][0]} ({pc(M.sprint.passed, 0)} of {M.sprint.name} has passed)</small>
                </>
              ) : (<><b>–</b><small>{M.sprint ? 'No hours of yours planned in ' + M.sprint.name : 'No sprint is running today'}</small></>)}
            </div>
            <div>
              <span>Finished, last 14 days</span>
              <b>{M.recent} item{M.recent === 1 ? '' : 's'}</b>
              <small>{M.recentH} h · {M.recent > M.before ? 'up from' : M.recent < M.before ? 'down from' : 'same as'} {M.before} in the 14 days before</small>
            </div>
            <div>
              <span>Still open</span>
              <b style={M.late ? { color: 'var(--bad)' } : undefined}>{M.open} item{M.open === 1 ? '' : 's'}</b>
              <small>{M.openH} h left · {M.late ? M.late + ' late · ' : ''}{M.soon} due in 7 days</small>
            </div>
            <div>
              <span>Finished on time</span>
              <b>{M.onTime == null ? '–' : pc(M.onTime, 0)}</b>
              <small>{M.onTimeN ? 'of ' + M.onTimeN + ' finished item' + (M.onTimeN === 1 ? '' : 's') + ' with a due date' : 'Needs finished items with a due date'}</small>
            </div>
          </div>
          {M.sprint && M.sprint.pct != null && (
            <div className="bar" style={{ position: 'relative', marginBottom: 14 }} title={'Done ' + pc(M.sprint.pct, 0) + ' · time passed ' + pc(M.sprint.passed, 0)}>
              <i style={{ width: Math.min(100, M.sprint.pct * 100) + '%', background: PACE[M.sprint.pace][1] }} />
              <span style={{ position: 'absolute', top: -3, bottom: -3, left: M.sprint.passed * 100 + '%', width: 2, background: 'var(--ink)' }} />
            </div>
          )}
          <div className="flabel">Up next</div>
          <ul className="dc-list">
            {M.next.map((x) => (
              <li key={x.id}>
                <span>
                  <button type="button" className="linkish" onClick={() => setNav({ view: 'sprint', sprintId: x.sprintId })} title={'Open ' + x.sprint} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', color: 'inherit', font: 'inherit' }}>
                    <b className="mono">{x.code}</b> {x.name}
                  </button>
                </span>
                <span className="mono" style={x.days != null && x.days < 0 ? { color: 'var(--bad)' } : undefined}>
                  {x.days == null ? 'no due date' : x.days < 0 ? -x.days + ' d late' : x.days === 0 ? 'due today' : 'due ' + fdate(x.due)}
                </span>
              </li>
            ))}
            {!M.next.length && <li className="msg">Nothing open.</li>}
          </ul>
        </>
      )}
    </section>
  );
}
