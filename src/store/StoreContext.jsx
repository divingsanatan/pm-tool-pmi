import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { seedWorkspace } from '../lib/seed';
import { normalize, staleDates } from '../lib/calc';
import { fixNav, isV3, toWorkspace } from '../lib/migrate';
import { stampDone } from '../lib/tasks';
import { addActivity, autoEvents, diffProject, statusSnapshot } from '../lib/activity';
import { supabase } from '../lib/supabase';
import { claimInvites, createCloud, fetchCloud, markSynced, newSyncState, pushCloud, workspaceFromRows } from '../lib/cloud';
import { fetchCloudLight } from '../lib/cloudLight';
import { mergeProject } from '../lib/merge';
import { NO_ACCESS, canEdit, roleOf } from '../lib/access';
import { CloudImport, Splash } from '../components/CloudScreens';
import { DEMO_KEY } from '../lib/gate';

export const KEY = 'sprint-control-v3';
const OLD_KEY = 'sprint-control-v2';

// What this browser has saved, or null. Never falls back to sample data.
function loadLocal(key = KEY) {
  try {
    const j = localStorage.getItem(key);
    if (j) {
      const o = JSON.parse(j);
      if (isV3(o)) return toWorkspace(o);
    }
    const old = key === KEY ? localStorage.getItem(OLD_KEY) : null; // data saved by the earlier single-file version
    if (old) {
      const w = toWorkspace(JSON.parse(old));
      if (w) return w;
    }
  } catch (e) {
    /* storage blocked or corrupt */
  }
  return null;
}
const load = (key) => loadLocal(key) || toWorkspace(seedWorkspace());

// Whatever this person may not change is put back: a Viewer's edits, projects created or deleted by someone who is not an Admin.
function lockDown(prev, next, acc) {
  if (acc && acc.admin) return next; // an Admin may change, create and delete anything
  const was = new Map(prev.projects.map((p) => [p.id, p]));
  next.projects = next.projects.map((p) => { const o = was.get(p.id); return !o ? null : canEdit(roleOf(acc, p.id)) ? p : o; }).filter(Boolean);
  prev.projects.forEach((o) => { if (!next.projects.some((p) => p.id === o.id)) next.projects.push(o); });
  return next;
}

const curOf = (W) => W.projects.find((p) => p.id === W.nav.projectId) || W.projects[0];
const Ctx = createContext(null);

// cloud = { userId, email, signOut } when signed in to Supabase, otherwise undefined (saves to this browser only).
// In cloud mode this browser's saved copy is deliberately left untouched, so it stays a backup.
// demo = { exit } for the demo opened from the home page: local mode with sample data under its own storage key (lib/gate.js).
export function StoreProvider({ children, cloud, demo }) {
  const isCloud = !!cloud;
  const userId = cloud ? cloud.userId : null;
  const storeKey = demo ? DEMO_KEY : KEY;
  const [W, setW] = useState(() => (isCloud ? toWorkspace(seedWorkspace()) : load(storeKey)));
  const [saved, setSaved] = useState('');
  const [status, setStatus] = useState(isCloud ? 'loading' : 'ready'); // loading | import | error | ready
  const [problem, setProblem] = useState('');
  const [conflict, setConflict] = useState(false);
  const [access, setAccess] = useState(isCloud ? NO_ACCESS : { admin: true, roles: {} });
  const acc = useRef(access);
  acc.current = access;

  const by = useRef('You');
  by.current = cloud ? cloud.email || 'You' : 'You';
  const sync = useRef(newSyncState());
  const latest = useRef(W);
  latest.current = W;
  const timer = useRef(null);
  const busy = useRef(false);
  const again = useRef(false);
  const halted = useRef(false);
  const local = useMemo(() => (isCloud ? loadLocal() : null), [isCloud]);

  const loadCloud = useCallback(async () => {
    setStatus('loading');
    setProblem('');
    try {
      await claimInvites(supabase); // an invitation sent to this email becomes a membership
      const { rows, navRow, access: a } = await fetchCloud(supabase, userId);
      acc.current = a;
      setAccess(a);
      if (!rows.length) {
        setStatus(a.admin ? 'import' : 'noaccess');
        return;
      }
      const w = workspaceFromRows(rows, navRow);
      if (!w) throw new Error('The cloud data is not in the expected format.');
      markSynced(sync.current, w, rows);
      // a project whose stored dates are stale (derived by the app now) is written back cleaned, even before it is edited
      rows.forEach((r) => { if (staleDates(r.data) && sync.current.projects[r.id]) sync.current.projects[r.id].json = ''; });
      setW(w);
      setSaved('Loaded from cloud');
      setStatus('ready');
    } catch (e) {
      setProblem((e && e.message) || 'Unknown error');
      setStatus('error');
    }
  }, [userId]);

  useEffect(() => {
    if (isCloud) loadCloud();
  }, [isCloud, loadCloud]);

  // First run: upload this browser's work (or the sample workspace) to the cloud
  const startCloud = useCallback(
    async (w) => {
      const first = w || toWorkspace(seedWorkspace());
      await createCloud(supabase, sync.current, userId, first);
      setW(first);
      setSaved('Saved to cloud');
      setStatus('ready');
    },
    [userId]
  );

  const flush = useCallback(async () => {
    if (halted.current) return;
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      let mergedAny = false;
      do {
        again.current = false;
        const merged = await pushCloud(supabase, sync.current, userId, latest.current, acc.current);
        if (merged.length) {
          mergedAny = true;
          // Someone else saved the same project at the same time: both sets of edits are now saved. Show the merged project,
          // keeping any edit made here while the save was running.
          const adopt = (w) => {
            const next = { ...w, projects: w.projects.slice() };
            merged.forEach((m) => {
              const k = next.projects.findIndex((x) => x.id === m.id);
              if (k < 0) return;
              const cur = next.projects[k];
              if (JSON.stringify(cur) === JSON.stringify(m.sent)) next.projects[k] = m.data;
              else {
                const mp = mergeProject(m.sent, cur, m.data);
                normalize(mp);
                next.projects[k] = mp;
              }
            });
            return next;
          };
          latest.current = adopt(latest.current);
          setW(adopt);
        }
      } while (again.current);
      setSaved(mergedAny ? 'Saved to cloud (merged with edits from another person)' : 'Saved to cloud');
    } catch (e) {
      if (e && e.conflict) {
        halted.current = true;
        setConflict(true);
        setSaved('Not saved: changed elsewhere');
      } else {
        setSaved('Cloud save failed, retrying…');
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, 5000);
      }
    } finally {
      busy.current = false;
    }
  }, [userId]);

  useEffect(() => {
    if (status !== 'ready') return undefined;
    if (!isCloud) {
      try {
        localStorage.setItem(storeKey, JSON.stringify(W));
        setSaved('Saved in this browser');
      } catch (e) {
        setSaved('Not saved (storage blocked)');
      }
      return undefined;
    }
    if (halted.current) return undefined;
    setSaved('Saving…');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 800);
    return () => clearTimeout(timer.current);
  }, [W, status, isCloud, flush, storeKey]);

  // Live sync: every device sees changes made on another one. Supabase Realtime announces a change to a project row (and a
  // 20 s check backs it up in case a connection drops). When another device has saved a newer revision and this device has
  // nothing unsaved, the newer data is loaded. This device's own screen position (nav) is kept. If this device has unsaved edits
  // they are saved first: pushCloud sees the newer revision and merges both sets of edits (lib/merge.js).
  // To keep bandwidth low, each check first asks only for the revision numbers (a few bytes, fetchCloudLight) and downloads the
  // full project data (fetchCloud) only when a revision or this person's access has actually changed.
  useEffect(() => {
    if (!isCloud || status !== 'ready') return undefined;
    let off = false, wait = null;
    const clean = () => {
      const st = sync.current.projects;
      const ps = latest.current.projects;
      return !busy.current && ps.length === Object.keys(st).length && ps.every((p, i) => st[p.id] && st[p.id].pos === i && st[p.id].json === JSON.stringify(p));
    };
    const pull = async () => {
      if (off || halted.current) return;
      try {
        const light = await fetchCloudLight(supabase, userId);
        if (off) return;
        if (!light.rows.length) {
          if (!light.access.admin) setStatus('noaccess'); // removed from every project
          return;
        }
        const st = sync.current.projects;
        const roleSame = JSON.stringify(light.access) === JSON.stringify(acc.current);
        const same = roleSame && light.rows.length === Object.keys(st).length && light.rows.every((r) => st[r.id] && st[r.id].rev === r.rev);
        if (same) return; // nothing changed anywhere: nothing more to download
        if (!clean()) {
          wait = setTimeout(pull, 1500); // this device is saving or has unsaved edits: look again in a moment
          return;
        }
        const { rows, navRow, access: a } = await fetchCloud(supabase, userId);
        if (off) return;
        if (!rows.length) {
          if (!a.admin) setStatus('noaccess'); // removed from every project
          return;
        }
        const w = workspaceFromRows(rows, navRow);
        if (!w) return;
        w.nav = latest.current.nav;
        const next = fixNav(w);
        markSynced(sync.current, next, rows);
        acc.current = a;
        setAccess(a);
        setW(next);
        setSaved('Updated from another device');
      } catch (e) {
        /* offline: the next check tries again */
      }
    };
    const soon = () => {
      clearTimeout(wait);
      wait = setTimeout(pull, 400);
    };
    // project_revs (migration 0010) is readable by every role; projects itself only by Admins and Project Managers. Listening to both
    // keeps live updates working before and after that migration.
    const ch = supabase.channel('pm-sync-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_revs' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, soon)
      .subscribe();
    const poll = setInterval(() => document.visibilityState === 'visible' && pull(), 20000);
    const vis = () => document.visibilityState === 'visible' && pull();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', vis);
    return () => {
      off = true;
      clearTimeout(wait);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('online', vis);
      supabase.removeChannel(ch);
    };
  }, [isCloud, status, userId]);

  // Save right away when the tab is hidden or the app is switched away from
  useEffect(() => {
    if (!isCloud) return undefined;
    const h = () => {
      if (document.visibilityState === 'hidden' && status === 'ready') {
        clearTimeout(timer.current);
        flush();
      }
    };
    document.addEventListener('visibilitychange', h);
    return () => document.removeEventListener('visibilitychange', h);
  }, [isCloud, status, flush]);

  // Every edit is compared with the project as it was, and what changed is written to the project's activity log
  // with the time the edit was made (taken here, when it happens, not when the screen next redraws).
  // update((project, workspace) => { ...mutate... }) edits the CURRENT project on a clone
  const update = useCallback((fn) => {
    const at = new Date().toISOString();
    const who = by.current;
    setW((prev) => {
      const next = structuredClone(prev);
      const p = curOf(next);
      const before = curOf(prev);
      fn(p, next);
      const events = diffProject(before, p);
      const snap = statusSnapshot(p);
      stampDone(before, p);
      normalize(p);
      addActivity(p, events.concat(autoEvents(p, snap)), at, who);
      return lockDown(prev, next, acc.current);
    });
  }, []);

  // updateW(workspace => { ... }) edits anything (projects list, navigation)
  const updateW = useCallback((fn) => {
    const at = new Date().toISOString();
    const who = by.current;
    setW((prev) => {
      const next = structuredClone(prev);
      fn(next);
      const found = new Map();
      next.projects.forEach((pn) => {
        const pb = prev.projects.find((x) => x.id === pn.id);
        found.set(pn.id, pb ? diffProject(pb, pn) : [{ cat: 'project', act: 'created', text: 'Project “' + (pn.meta.name || 'New project') + '” created' }]);
      });
      next.projects.forEach(normalize);
      next.projects.forEach((pn) => addActivity(pn, found.get(pn.id), at, who));
      return fixNav(lockDown(prev, next, acc.current));
    });
  }, []);

  // Records something that happened but is not a change to the data (an export, for example)
  const track = useCallback((cat, text) => {
    const at = new Date().toISOString();
    const who = by.current;
    setW((prev) => {
      const next = structuredClone(prev);
      addActivity(curOf(next), [{ cat, act: 'event', text }], at, who);
      return lockDown(prev, next, acc.current);
    });
  }, []);

  const setNav = useCallback((patch) => setW((prev) => fixNav({ ...prev, nav: { ...prev.nav, ...patch } })), []);

  const replace = useCallback((next) => {
    if (!acc.current.admin) return false; // replacing everything is for Admins only
    const w = toWorkspace(next);
    if (w) {
      addActivity(curOf(w), [{ cat: 'data', act: 'imported', text: 'The workspace data was replaced by an import or reset' }], new Date().toISOString(), by.current);
      setW(w);
    }
    return !!w;
  }, []);

  // setField(section, index, field, value) edits project-level tables (meta, report, team, raid...)
  const setField = useCallback(
    (sec, i, f, v) => {
      update((p) => {
        const o = sec === 'meta' || sec === 'ui' ? p[sec] : p[sec] ? p[sec][i] : undefined;
        if (!o) return;
        if (sec === 'meta' && f === 'sprintWeeks' && !(v >= 1)) v = 2;
        if (sec === 'meta' && f === 'start' && (!v || (p.baselines && p.baselines.length))) return; // the start date is part of the baseline
        o[f] = v;
      });
    },
    [update]
  );

  if (status === 'loading') return <Splash><div className="msg">Loading your workspace…</div></Splash>;
  if (status === 'error') {
    return (
      <Splash>
        <h1>Could not load your workspace</h1>
        <div className="msg" style={{ color: 'var(--bad)' }}>{problem}</div>
        <button className="btn primary" onClick={loadCloud}>Try again</button>
        <button className="btn" onClick={cloud.signOut}>Sign out</button>
      </Splash>
    );
  }
  if (status === 'noaccess') {
    return (
      <Splash>
        <h1>No projects yet</h1>
        <div className="msg">Signed in as {cloud.email}. You have not been added to any project. Ask your Project Manager or Admin to invite this exact email address, then check again.</div>
        <button className="btn primary" onClick={loadCloud}>Check again</button>
        <button className="btn" onClick={cloud.signOut}>Sign out</button>
      </Splash>
    );
  }
  if (status === 'import') return <CloudImport local={local} onStart={startCloud} email={cloud.email} signOut={cloud.signOut} />;

  const S = curOf(W);
  const role = isCloud ? roleOf(access, S.id) || 'viewer' : 'admin';
  return (
    <Ctx.Provider value={{ W, S, nav: W.nav, saved, role, access, cloud: cloud ? { email: cloud.email, userId, signOut: cloud.signOut } : null, demo: demo || null, update, updateW, setNav, replace, setField, track }}>
      {children}
      {conflict && (
        <div role="alert" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 50, padding: '12px 16px', background: 'var(--bad-bg)', color: 'var(--bad)', display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', borderTop: '1px solid var(--bad)' }}>
          <span>This project was deleted or your access to it changed on another device, so your latest edits here could not be saved. Reload to get the current version.</span>
          <button className="btn" onClick={() => window.location.reload()}>Reload</button>
        </div>
      )}
    </Ctx.Provider>
  );
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore must be used inside <StoreProvider>');
  return v;
}
