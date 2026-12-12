import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '../store/StoreContext';
import { projectEvm, roll, wbsOf, wstat } from '../lib/calc';
import { currentBaseline, drift, signedDays, signedMoney } from '../lib/change';
import { DAY, fdate, pd, today } from '../lib/dates';
import { hrsf, money, nz, pc } from '../lib/format';
import { DEFAULT_TL, SCALES, SCOPES, buildAxis, pickedSprint } from '../lib/gantt';
import { Fld } from '../components/Field';
import { TypeBadge } from '../components/Bits';
import { typeOf } from '../lib/tasks';
import { depIndex } from '../lib/deps';
import '../deps.css';
import '../timeline.css';

const HH = 78; // three sticky header rows of 26px
const MIN_H = 52; // a work item row is at least this tall; longer names wrap and the row grows

function Bar({ s, f, pct, cls, ax, tip, note }) {
  s = s || f;
  f = f || s;
  if (!s || !f) return null;
  const a = pd(s), b = pd(f);
  if (b < ax.r0 || a > ax.r1) return null; // entirely outside the visible range
  const fullL = ((a - ax.r0) / DAY) * ax.ppd;
  const fullW = ((b - a) / DAY + 1) * ax.ppd;
  const l = Math.max(0, fullL);
  const r = Math.min(ax.total, fullL + fullW);
  const wd = Math.max(6, r - l);
  const fill = Math.max(0, Math.min(r, fullL + fullW * Math.min(1, nz(pct))) - l);
  const clipL = fullL < 0, clipR = fullL + fullW > ax.total;
  return (
    <div
      className={'g-bar ' + cls + (clipL ? ' clipL' : '') + (clipR ? ' clipR' : '')}
      style={{ left: l.toFixed(1) + 'px', width: wd.toFixed(1) + 'px' }}
      title={(tip ? tip + ' · ' : '') + fdate(s) + ' – ' + fdate(f) + ' · ' + pc(pct, 0) + ' complete' + (note ? ' · ' + note : '')}
    >
      <i style={{ width: fill.toFixed(1) + 'px' }} />
    </div>
  );
}

// the baselined window of a sprint, drawn as a dashed outline under its bar when the sprint has moved since
function Ghost({ s, f, ax, tip }) {
  if (!s || !f) return null;
  const a = pd(s), b = pd(f);
  if (b < ax.r0 || a > ax.r1) return null;
  const l = Math.max(0, ((a - ax.r0) / DAY) * ax.ppd);
  const r = Math.min(ax.total, ((b - ax.r0) / DAY + 1) * ax.ppd);
  return <div className="g-ghost" style={{ left: l.toFixed(1) + 'px', width: Math.max(6, r - l).toFixed(1) + 'px' }} title={tip} />;
}

function useNarrow(px = 720) {
  const q = '(max-width: ' + px + 'px)';
  const [n, setN] = useState(() => typeof window !== 'undefined' && window.matchMedia && window.matchMedia(q).matches);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const m = window.matchMedia(q), on = () => setN(m.matches);
    on();
    m.addEventListener ? m.addEventListener('change', on) : m.addListener(on);
    return () => (m.removeEventListener ? m.removeEventListener('change', on) : m.removeListener(on));
  }, [q]);
  return n;
}

const span = (s, f) => (s && f && s !== f ? fdate(s) + ' – ' + fdate(f) : s || f ? fdate(s || f) : 'No dates');
const days = (s, f) => (s && f ? Math.round((pd(f) - pd(s)) / DAY) + 1 : 0);

// where a work item sits inside its sprint's window, as left/width percentages of a thin track
function Mini({ s, f, w0, w1, pct, cls, todayD }) {
  s = s || f; f = f || s;
  const tot = w0 && w1 ? (w1 - w0) / DAY + 1 : 0;
  if (!s || !tot) return <div className="tl-mini empty" />;
  const a = Math.max(0, (pd(s) - w0) / DAY), b = Math.min(tot, (pd(f) - w0) / DAY + 1);
  const l = (Math.min(a, tot - 0.5) / tot) * 100, w = Math.max(3, ((Math.max(b, a + 0.5) - a) / tot) * 100);
  const t = todayD >= w0 && todayD <= w1 ? (((todayD - w0) / DAY + 0.5) / tot) * 100 : null;
  return (
    <div className="tl-mini">
      <span className={'b ' + (cls || '')} style={{ left: l + '%', width: Math.min(w, 100 - l) + '%' }}><i style={{ width: Math.min(100, nz(pct) * 100) + '%' }} /></span>
      {t != null && <span className="t" style={{ left: t + '%' }} />}
    </div>
  );
}

// Phones: an agenda, one block per sprint with its dates and progress, its work items listed under it with dates, owner and a small bar for where they fall in the sprint.
function PhoneList({ S, rows, di, shut, flip, todayD, nameOfPerson }) {
  if (!rows.length) return <div className="g-empty">Nothing to show here yet. Give work items start and due dates, or widen the range.</div>;
  const out = [];
  let win = null;
  rows.forEach((x, i) => {
    if (x.type === 'Phase') {
      const r = roll(S, x);
      win = r.s && r.f ? [pd(r.s), pd(r.f)] : null;
      const now = win && todayD >= win[0] && todayD <= win[1];
      const left = win && now ? Math.round((win[1] - todayD) / DAY) : null;
      out.push(
        <div key={i} className={'tl-ph' + (now ? ' now' : '')}>
          <div className="tl-ph-h">
            <b>{x.name}</b>
            {now && <em className="g-tag now">Now</em>}
            <span className="tl-ph-pct">{r.pct != null ? pc(r.pct, 0) : ''}</span>
          </div>
          <div className="tl-ph-d">{span(r.s, r.f)}{r.s && r.f ? ' · ' + days(r.s, r.f) + ' d' : ''} · {r.n} item{r.n === 1 ? '' : 's'}{left != null ? ' · ' + left + ' d left' : ''}</div>
          <div className="tl-prog"><i style={{ width: Math.min(100, nz(r.pct) * 100) + '%' }} /></div>
        </div>
      );
      return;
    }
    const st = wstat(x), sum = x.type === 'Sum', ty = typeOf(S, x.kind), node = di.cpm.nodes.get(x.taskId);
    const who = (x.assignees || []).map(nameOfPerson).filter(Boolean).join(', ');
    const cls = sum ? 'sum' : ty.milestone ? 'ms' : st === 'Done' ? 'done' : st === 'Late' ? 'late' : node && node.linked && node.critical ? 'crit' : '';
    out.push(
      <div key={i} className={'tl-it' + (sum ? ' sum' : '')} style={{ paddingLeft: 10 + Math.min(x.depth || 0, 3) * 12 }}>
        <div className="tl-it-h">
          {sum ? <button className="g-exp" onClick={() => flip(x.taskId)} aria-expanded={!shut.has(x.taskId)} aria-label={(shut.has(x.taskId) ? 'Expand ' : 'Collapse ') + x.name}>{shut.has(x.taskId) ? '▸' : '▾'}</button> : null}
          <TypeBadge type={ty} size={14} />
          <span className="tl-it-n">{x.name}</span>
          <span className="tl-it-p">{x.pct != null ? pc(x.pct, 0) : ''}</span>
        </div>
        <div className="tl-it-m">
          <span>{span(x.start, x.finish)}</span>
          {who && <span>{who}</span>}
          {!sum && st === 'Late' && <em className="g-tag bad">Late {Math.max(1, Math.round((todayD - pd(x.finish)) / DAY))} d</em>}
          {node && node.linked && node.critical && <em className="g-tag crit">Critical</em>}
          {node && node.linked && !node.critical && node.float > 0 && <em className="g-tag">Float {node.float} d</em>}
        </div>
        <Mini s={x.start} f={x.finish} w0={win && win[0]} w1={win && win[1]} pct={x.pct} cls={cls} todayD={todayD} />
      </div>
    );
  });
  return <div className="tl-list">{out}</div>;
}

const cpNote = (n) => (!n || !n.linked ? '' : n.critical ? 'Critical path: no float' : 'Float ' + n.float + ' working day' + (n.float === 1 ? '' : 's'));

export default function Timeline() {
  const { S, update } = useStore();
  const box = useRef(null);
  const [shut, setShut] = useState(() => new Set()); // collapsed parents
  const [showDeps, setShowDeps] = useState(true);
  const [showCrit, setShowCrit] = useState(true);
  const narrow = useNarrow(720);
  const [phoneView, setPhoneView] = useState(() => { try { return localStorage.getItem('sprint-control-tl-phone') || 'list'; } catch (e) { return 'list'; } });
  const pickPhoneView = (v) => { setPhoneView(v); try { localStorage.setItem('sprint-control-tl-phone', v); } catch (e) { /* not saved */ } };
  const list = narrow && phoneView === 'list';
  const di = depIndex(S);
  const tl = { ...DEFAULT_TL, ...(S.tl || {}) };
  const set = (patch) => update((p) => { p.tl = { ...DEFAULT_TL, ...(p.tl || {}), ...patch }; });
  const sp = pickedSprint(S, tl);
  // width available to the chart area (the box minus the label column), so a short range stretches to fill the page
  const [avail, setAvail] = useState(0);
  // work item names wrap, so rows differ in height: measure them (before paint) so the dependency arrows meet the right rows
  const [pos, setPos] = useState({ tops: [], hs: [] });
  const [fontTick, setFontTick] = useState(0);
  useEffect(() => {
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setFontTick((n) => n + 1));
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const tops = [], hs = [];
    el.querySelectorAll('.g-row[data-r]').forEach((r) => {
      const i = Number(r.dataset.r);
      tops[i] = r.offsetTop - HH;
      hs[i] = r.offsetHeight;
    });
    setPos((p) => (p.tops.length === tops.length && p.tops.every((v, i) => v === tops[i]) && p.hs.every((v, i) => v === hs[i]) ? p : { tops, hs }));
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => {
      const lw = parseFloat(getComputedStyle(el).getPropertyValue('--lw')) || 320;
      setAvail(Math.max(0, Math.floor(el.clientWidth - lw - 1)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const ax = buildAxis(S, tl, avail);

  // which rows to show
  const everyRow = wbsOf(S);
  let rows = everyRow;
  let hidden = 0;
  if (tl.scope === 'sprint' && sp) rows = rows.filter((x) => x.sprintId === sp.id);
  if (tl.scope === 'custom') {
    const vis = (x) => {
      const s = x.start || x.finish, f = x.finish || x.start;
      return !!s && pd(f) >= ax.r0 && pd(s) <= ax.r1;
    };
    const keep = new Set();
    rows.forEach((x) => x.type !== 'Phase' && vis(x) && keep.add(x.sprintId));
    hidden = rows.filter((x) => x.type !== 'Phase' && !vis(x)).length;
    rows = rows.filter((x) => (x.type === 'Phase' ? keep.has(x.sprintId) : vis(x)));
  }

  // hide everything below a collapsed parent
  const gone = new Set();
  rows = rows.filter((x) => {
    if (x.type === 'Phase' || !x.parentId) return true;
    if (shut.has(x.parentId) || gone.has(x.parentId)) {
      gone.add(x.taskId);
      return false;
    }
    return true;
  });
  // schedule picture for the PM: finish against the baseline, progress against plan (EVM), critical path, what is late or broken
  const base = currentBaseline(S);
  const dr = drift(S);
  const evm = projectEvm(S);
  const leaves = everyRow.filter((x) => x.type === 'WP');
  const todayD = pd(today());
  const lateN = leaves.filter((x) => wstat(x) === 'Late').length;
  const brokenN = di.all.filter((e) => e.ev && e.ev.state === 'conflict').length;
  const critN = di.cpm.list.length;
  const finish = dr ? dr.live.end : leaves.reduce((m, x) => (x.finish && x.finish > m ? x.finish : m), '');
  const nextMs = everyRow.filter((x) => x.taskId && typeOf(S, x.kind).milestone && x.finish && pd(x.finish) >= todayD).sort((a, b) => (a.finish < b.finish ? -1 : 1))[0];
  const spiTone = evm.spi == null ? '' : evm.spi >= 0.95 ? 'good' : evm.spi >= 0.8 ? 'warn' : 'bad';
  const nameOfPerson = (id) => { const p = S.people.find((q) => q.id === id); return p ? (p.name || '').trim().split(/\s+/)[0] : ''; };
  const parents = everyRow.filter((x) => x.type === 'Sum').map((x) => x.taskId);
  const itemCount = rows.filter((x) => x.type !== 'Phase').length;
  const flip = (id) => setShut((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const setScope = (scope) => set({ scope, scale: scope === 'sprint' ? 'day' : scope === 'project' ? 'week' : tl.scale });
  const jumpToday = () => {
    if (ax.todayX == null || !box.current) return;
    const lw = parseFloat(getComputedStyle(box.current).getPropertyValue('--lw')) || 320;
    box.current.scrollTo({ left: Math.max(0, ax.todayX - (box.current.clientWidth - lw) / 2), behavior: 'smooth' });
  };

  // dependency arrows between the visible rows
  const G = 9;
  // the baselined finish, as a dashed line at the end of that day
  const blX = base && base.end && pd(base.end) >= ax.r0 && pd(base.end) <= ax.r1 ? ((pd(base.end) - ax.r0) / DAY + 1) * ax.ppd : null;
  const rowTop = (i) => (pos.tops[i] != null ? pos.tops[i] : i * MIN_H);
  const rowH = (i) => (pos.hs[i] != null ? pos.hs[i] : MIN_H);
  const chartH = rows.length ? rowTop(rows.length - 1) + rowH(rows.length - 1) : 0;
  const rowOf = new Map();
  rows.forEach((x, i) => x.taskId && rowOf.set(x.taskId, i));
  const geo = (x) => {
    const s = x.start || x.finish, f = x.finish || x.start;
    if (!s || !f) return null;
    const l = ((pd(s) - ax.r0) / DAY) * ax.ppd;
    return { l, r: Math.max(l + 6, l + ((pd(f) - pd(s)) / DAY + 1) * ax.ppd) };
  };
  const arrows = showDeps ? di.all.filter((e) => e.pred && rowOf.has(e.pred.id) && rowOf.has(e.succ.id)).map((e) => {
    const i1 = rowOf.get(e.pred.id), i2 = rowOf.get(e.succ.id);
    const a = geo(rows[i1]), b = geo(rows[i2]);
    if (!a || !b) return null;
    const t = e.dep.type, fromR = t === 'FS' || t === 'FF', toL = t === 'FS' || t === 'SS';
    const x1 = fromR ? a.r : a.l, y1 = rowTop(i1) + rowH(i1) / 2, xe = toL ? b.l : b.r, y2 = rowTop(i2) + rowH(i2) / 2;
    const d1 = fromR ? 1 : -1, d2 = toL ? -1 : 1;
    const xo = x1 + d1 * G, xs = xe + d2 * G;
    const ym = y1 + (y2 > y1 ? 1 : -1) * (rowH(i1) / 2);
    const pts = d1 === 1 && d2 === -1 && xs > xo
      ? [[x1, y1], [(xo + xs) / 2, y1], [(xo + xs) / 2, y2], [xe, y2]]
      : [[x1, y1], [xo, y1], [xo, ym], [xs, ym], [xs, y2], [xe, y2]];
    const ed = di.cpm.edges.get(e.dep.id);
    const cls = e.ev.state === 'conflict' ? 'bad' : e.ev.met ? 'met' : showCrit && ed && ed.critical ? 'crit' : '';
    return { id: e.dep.id, d: 'M' + pts.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' L'), cls, tip: e.succ.code + ' waits on ' + e.pred.code + ' (' + t + ')' };
  }).filter(Boolean) : [];

  
  return (
    <div className="card tl">
      <div className="tl-top">
        <h2>Timeline</h2>
        <p className="hint">{itemCount === everyRow.filter((x) => x.type !== 'Phase').length ? itemCount + ' work item' + (itemCount === 1 ? '' : 's') + ' across ' + S.sprints.length + ' sprint' + (S.sprints.length === 1 ? '' : 's') : 'Showing ' + itemCount + ' of ' + everyRow.filter((x) => x.type !== 'Phase').length + ' work items'}, as of {fdate(today())}. The filled part of a bar is percent complete; Float is in working days.</p>
      </div>

      <div className="tl-kpis">
        <div className="tl-k">
          <span className="l">Forecast finish</span>
          <span className="v">{finish ? fdate(finish) : '–'}</span>
          <span className={'s' + (dr && dr.dDays > 0 ? ' bad' : dr && dr.dDays < 0 ? ' good' : '')}>{base ? 'Baseline ' + fdate(base.end) + ' · ' + (dr.dDays ? 'plan finishes ' + fdate(dr.live.end) : 'on the baseline') : 'No baseline set yet'}</span>
        </div>
        <div className="tl-k">
          <span className="l">Progress</span>
          <span className="v">{evm.hasPlan && evm.pctComplete != null ? pc(evm.pctComplete, 0) : '–'}</span>
          <span className="s">{evm.hasPlan && evm.bac ? 'Planned by today ' + pc(evm.pv / evm.bac, 0) : 'Enter planned hours to measure'}</span>
        </div>
        <div className="tl-k">
          <span className="l">Schedule performance</span>
          <span className={'v ' + spiTone}>{evm.spi != null ? 'SPI ' + evm.spi.toFixed(2) : '–'}</span>
          <span className="s">{evm.sv != null ? 'Schedule variance ' + signedMoney(Math.round(evm.sv), money) : 'Needs dated sprints and planned hours'}</span>
        </div>
        <div className="tl-k">
          <span className="l">Critical path</span>
          <span className="v">{critN ? critN + ' item' + (critN === 1 ? '' : 's') : '–'}</span>
          <span className="s">{critN ? di.cpm.length + ' working days, ends ' + fdate(di.cpm.end) : di.all.length ? 'Linked work has float, none is critical' : 'Add dependencies to find it'}</span>
        </div>
        <div className="tl-k">
          <span className="l">Needs attention</span>
          <span className={'v ' + (lateN || brokenN ? 'bad' : 'good')}>{lateN + brokenN === 0 ? 'None' : lateN + ' late'}</span>
          <span className="s">{brokenN ? brokenN + ' dependenc' + (brokenN === 1 ? 'y' : 'ies') + ' broken by the plan' : nextMs ? 'Next milestone: ' + nextMs.name + ', ' + fdate(nextMs.finish) : lateN ? 'past their due date' : 'Nothing late or broken'}</span>
        </div>
      </div>

      <div className="tl-tools">
        <div className="tl-grp">
          {narrow && (
            <div className="seg tl-pv" role="group" aria-label="Layout">
              <button type="button" aria-pressed={list} onClick={() => pickPhoneView('list')}>List</button>
              <button type="button" aria-pressed={!list} onClick={() => pickPhoneView('gantt')}>Gantt</button>
            </div>
          )}
          {!list && <div className="seg" role="group" aria-label="Zoom">
            {SCALES.map(([id, l]) => (<button key={id} aria-pressed={ax.scale === id} onClick={() => set({ scale: id })}>{l}</button>))}
          </div>}
          <div className="seg" role="group" aria-label="Range">
            {SCOPES.map(([id, l]) => (<button key={id} aria-pressed={tl.scope === id} onClick={() => setScope(id)}>{l}</button>))}
          </div>
          {tl.scope === 'sprint' && (
            <select className="c" value={sp ? sp.id : ''} onChange={(e) => set({ sprintId: e.target.value })} aria-label="Sprint">
              {S.sprints.map((s) => (<option key={s.id} value={s.id}>{s.name}{s.start && s.end ? ' · ' + fdate(s.start) + ' – ' + fdate(s.end) : ''}</option>))}
              {!S.sprints.length && <option value="">No sprints</option>}
            </select>
          )}
          {tl.scope === 'custom' && (
            <>
              <label className="tl-f">From<input className="c" type="date" value={tl.from} onChange={(e) => set({ from: e.target.value })} aria-label="From date" /></label>
              <label className="tl-f">To<input className="c" type="date" value={tl.to} onChange={(e) => set({ to: e.target.value })} aria-label="To date" /></label>
            </>
          )}
        </div>
        {!list && <div className="tl-grp">
          <button className="tl-chip" aria-pressed={showDeps} onClick={() => setShowDeps(!showDeps)}><i />Dependencies</button>
          <button className="tl-chip" aria-pressed={showCrit} onClick={() => setShowCrit(!showCrit)}><i />Critical path</button>
          <button className="btn" onClick={jumpToday} disabled={ax.todayX == null} title={ax.todayX == null ? 'Today is outside the range shown, so there is nothing to scroll to' : 'Scroll the chart to today'}>Today</button>
        </div>}
      </div>
      {(ax.notice || hidden > 0) && (
        <p className="msg" style={{ marginBottom: 10 }}>{ax.notice} {hidden > 0 ? hidden + ' task' + (hidden > 1 ? 's' : '') + ' outside this range (or without dates) are hidden.' : ''}</p>
      )}

      {list && <PhoneList S={S} rows={rows} di={di} shut={shut} flip={flip} todayD={todayD} nameOfPerson={nameOfPerson} />}
      <div className={'gantt' + (list ? ' tl-off' : '')} ref={box} style={{ '--tw': ax.total.toFixed(1) + 'px', '--hh': HH + 'px' }}>
        <div className="g-in">
          <div className="g-layer">
            {ax.weekend.map((c, i) => (<span key={'w' + i} className="g-we" style={{ left: c.l, width: c.w }} />))}
            {ax.lines.map((l, i) => (<span key={'l' + i} className="g-gl" style={{ left: l.toFixed(1) + 'px' }} />))}
          </div>

          <div className="g-row g-h h1">
            <div className="g-lab"><b>Work items</b><span className="g-count">{itemCount}</span></div>
            <div className="g-trk">{ax.top.map((c, i) => (<span key={i} className="g-m" style={{ left: c.l.toFixed(1) + 'px', width: c.w.toFixed(1) + 'px' }}>{c.label}</span>))}</div>
          </div>
          <div className="g-row g-h h2">
            <div className="g-lab" />
            <div className="g-trk">
              {ax.bot.map((c, i) => (<span key={i} className={'g-w ' + c.cls} style={{ left: c.l.toFixed(1) + 'px', width: c.w.toFixed(1) + 'px' }} title={c.title + (c.cls.includes('now') ? ' (today)' : '')} aria-current={c.cls.includes('now') ? 'date' : undefined}>{c.label}</span>))}
            </div>
          </div>
          <div className="g-row g-h h3">
            <div className="g-lab">
              {parents.length > 0 && (
                <span className="g-all">
                  <button type="button" onClick={() => setShut(new Set(parents))}>Collapse all</button>
                  <button type="button" onClick={() => setShut(new Set())}>Expand all</button>
                </span>
              )}
            </div>
            <div className="g-trk">{ax.band.map((c, i) => (<span key={i} className={'g-s' + (c.alt ? ' alt' : '')} style={{ left: c.l.toFixed(1) + 'px', width: c.w.toFixed(1) + 'px' }} title={c.title}>{c.label}</span>))}</div>
          </div>

          {rows.map((x, i) => {
            if (x.type === 'Phase') {
              const r = roll(S, x);
              const sprintNow = S.sprints.find((q) => q.id === x.sprintId);
              const bsAll = base && base.sprints ? base.sprints.find((q) => q.id === x.sprintId) : null;
              const bs = bsAll && sprintNow && bsAll.start && bsAll.end && (bsAll.start !== sprintNow.start || bsAll.end !== sprintNow.end) ? bsAll : null;
              return (
                <div key={i} className="g-row g-ph" data-r={i}>
                  <div className="g-lab" title={x.name}>
                    <span className="g-code">{x.id}</span>
                    <span className="g-name"><b>{x.name}</b><small>{r.n} item{r.n === 1 ? '' : 's'}{r.pct != null ? ' · ' + pc(r.pct, 0) + ' complete' : ''}</small></span>
                  </div>
                  <div className="g-trk">
                    <Bar s={r.s} f={r.f} pct={r.pct} cls="ph" ax={ax} tip={x.name} />
                    {bs && <Ghost s={bs.start} f={bs.end} ax={ax} tip={'Baselined ' + fdate(bs.start) + ' – ' + fdate(bs.end)} />}
                  </div>
                </div>
              );
            }
            const st = wstat(x);
            const sum = x.type === 'Sum';
            const ty = typeOf(S, x.kind);
            const node = di.cpm.nodes.get(x.taskId);
            return (
              <div key={i} className={'g-row' + (sum ? ' g-sum' : '')} data-r={i}>
                <div className="g-lab" title={x.wbs + ' ' + x.name}>
                  {Array.from({ length: x.depth || 0 }, (_, k) => (<i key={k} className="g-ind" />))}
                  {sum ? (
                    <button className="g-exp" onClick={() => flip(x.taskId)} aria-expanded={!shut.has(x.taskId)} aria-label={(shut.has(x.taskId) ? 'Expand ' : 'Collapse ') + x.name}>{shut.has(x.taskId) ? '▸' : '▾'}</button>
                  ) : (
                    <span className="g-exp" aria-hidden="true" />
                  )}
                  <TypeBadge type={ty} size={14} />
                  <span className="g-code">{x.wbs}</span>
                  <span className="g-name">
                    <span className="g-nm">{x.name}</span>
                    <span className="g-meta">
                      <span>{x.start || x.finish ? (x.start && x.finish && x.start !== x.finish ? fdate(x.start) + ' – ' + fdate(x.finish) : fdate(x.start || x.finish)) : 'No dates'}</span>
                      {nz(x.hrs) > 0 && <span>{hrsf(x.hrs)} h</span>}
                      {(x.assignees || []).length > 0 && <span>{(x.assignees || []).map(nameOfPerson).filter(Boolean).join(', ')}</span>}
                      {!sum && st === 'Late' && <em className="g-tag bad">Late {Math.max(1, Math.round((todayD - pd(x.finish)) / DAY))} d</em>}
                      {node && node.linked && node.critical && <em className="g-tag crit">Critical</em>}
                      {node && node.linked && !node.critical && node.float > 0 && <em className="g-tag" title="Float: working days this can slip without moving the finish">Float {node.float} d</em>}
                    </span>
                  </span>
                </div>
                <div className="g-trk"><Bar s={x.start} f={x.finish} pct={x.pct} cls={(sum ? 'sum' : ty.milestone ? 'ms' : st === 'Done' ? 'done' : st === 'Late' ? 'late' : '') + (showCrit && node && node.critical ? ' crit' : '')} ax={ax} tip={x.name} note={cpNote(node)} /></div>
              </div>
            );
          })}
          {!rows.length && <div className="g-empty">Nothing to show here yet. Give work items start and due dates, or widen the range.</div>}

          {arrows.length > 0 && (
            <svg className="g-deps" width={ax.total} height={chartH} aria-hidden="true">
              <defs>
                {[['', 'var(--muted)'], ['met', 'var(--good)'], ['bad', 'var(--bad)'], ['crit', 'var(--bad)']].map(([k, c]) => (
                  <marker key={k} id={'gd-' + (k || 'n')} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill={c} stroke="none" /></marker>
                ))}
              </defs>
              {arrows.map((a) => (<path key={a.id} className={a.cls} d={a.d} markerEnd={'url(#gd-' + (a.cls || 'n') + ')'}><title>{a.tip}</title></path>))}
            </svg>
          )}
          {(ax.todayX != null || blX != null) && (
            <div className="g-layer t">
              {blX != null && <span className="g-bl" style={{ left: blX.toFixed(1) + 'px' }} title={'Baseline finish ' + fdate(base.end)}><b>Baseline finish</b></span>}
              {ax.todayX != null && <span className="g-today" style={{ left: ax.todayX.toFixed(1) + 'px' }} />}
            </div>
          )}
        </div>
      </div>

      {!list && <div className="tl-key" aria-label="Legend">
        <span><i className="k-bar" />Planned</span>
        <span><i className="k-bar done" />Done</span>
        <span><i className="k-bar late" />Late</span>
        <span><i className="k-sum" />Parent (spans its children)</span>
        <span><i className="k-ms" />Milestone</span>
        {base && <span><i className="k-gh" />Sprint as baselined (shown when it moved)</span>}
        {base && <span><i className="k-bl" />Baseline finish</span>}
        <span><i className="k-td" />Today</span>
        {showCrit && <span><i className="k-bar crit" />Critical path (no float)</span>}
        {showDeps && <span><i className="k-ln" />Dependency</span>}
        {showDeps && <span><i className="k-ln met" />Satisfied</span>}
        {showDeps && <span><i className="k-ln bad" />Broken by the plan</span>}
      </div>}
    </div>
  );
}
