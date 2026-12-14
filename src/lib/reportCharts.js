/* Charts for the Reports tab, drawn as plain SVG text with fixed colours (the report is always a white page).
   Each function returns one SVG string, so the same drawing can be shown on screen now and placed into the PDF later. */

export const PAL = {
  ink: '#1A2420', muted: '#5B6A65', line: '#D8DFDC', grid: '#E7ECEA',
  pv: '#8D9D97', ev: '#1B5E8C', ac: '#C9892B', good: '#1E7A4C', warn: '#B7791F', bad: '#A92E1C',
  series: ['#1B5E8C', '#C9892B', '#2E8B6A', '#7C5BA8', '#C2503C', '#5F7A74'],
};
const FONT = 'Helvetica, Arial, sans-serif';

export const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = (n) => Math.round(n * 10) / 10;
const open = (w, h, label) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label || 'Chart')}" font-family="${FONT}" style="width:100%;height:auto;max-width:${w}px;font-family:${FONT}">`;
const txt = (x, y, s, o = {}) => `<text x="${r1(x)}" y="${r1(y)}" font-size="${o.size || 11}" fill="${o.fill || PAL.muted}" text-anchor="${o.anchor || 'start'}"${o.weight ? ` font-weight="${o.weight}"` : ''}>${esc(s)}</text>`;
const short = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// a round top value for an axis
export function niceMax(max) {
  if (!(max > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  const f = max / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}
export const axisNum = (v) => (Math.abs(v) >= 1e6 ? r1(v / 1e6) + 'M' : Math.abs(v) >= 1000 ? r1(v / 1000) + 'k' : String(r1(v)));
const dShort = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/* Lines over time. series: [{ name, color, values (null = no point), dash }], ms: one date (UTC ms) per value.
   nowIdx marks the "as of" day. refs: [{ value, label, color }] horizontal reference lines. */
export function lineChart({ ms, series, nowIdx = -1, refs = [], fmt = axisNum, w = 720, h = 250, label = 'Chart', unit = '' }) {
  const L = 58, R = 16, T = 30, B = 28, pw = w - L - R, ph = h - T - B;
  const n = ms.length;
  if (n < 2) return open(w, 60, label) + txt(w / 2, 34, 'Not enough dates to draw this chart.', { anchor: 'middle' }) + '</svg>';
  let mx = 0;
  series.forEach((s) => s.values.forEach((v) => { if (v != null && v > mx) mx = v; }));
  refs.forEach((r) => { if (r.value > mx) mx = r.value; });
  const top = niceMax(mx * 1.04);
  const X = (i) => L + (pw * i) / (n - 1);
  const Y = (v) => T + ph - (ph * v) / top;
  let o = open(w, h, label);
  for (let k = 0; k <= 4; k++) {
    const v = (top * k) / 4, y = Y(v);
    o += `<line x1="${L}" y1="${r1(y)}" x2="${w - R}" y2="${r1(y)}" stroke="${k ? PAL.grid : PAL.line}" stroke-width="1"/>` + txt(L - 6, y + 4, fmt(v) + (k === 4 ? unit : ''), { anchor: 'end', size: 10 });
  }
  const ticks = Math.min(6, n);
  for (let k = 0; k < ticks; k++) {
    const i = Math.round(((n - 1) * k) / (ticks - 1));
    o += txt(X(i), h - 8, dShort(ms[i]), { anchor: k === 0 ? 'start' : k === ticks - 1 ? 'end' : 'middle', size: 10 });
  }
  refs.forEach((r) => {
    const y = Y(r.value);
    o += `<line x1="${L}" y1="${r1(y)}" x2="${w - R}" y2="${r1(y)}" stroke="${r.color || PAL.muted}" stroke-width="1" stroke-dasharray="5 4"/>` + txt(L + 4, y - 4, r.label, { anchor: 'start', size: 10, fill: r.color || PAL.muted });
  });
  if (nowIdx >= 0 && nowIdx < n) {
    const x = X(nowIdx);
    o += `<line x1="${r1(x)}" y1="${T}" x2="${r1(x)}" y2="${T + ph}" stroke="${PAL.muted}" stroke-width="1" stroke-dasharray="2 3"/>` + txt(x, T - 5, 'As of ' + dShort(ms[nowIdx]), { anchor: nowIdx > n * 0.8 ? 'end' : 'start', size: 10 });
  }
  series.forEach((s) => {
    let d = '', pen = false;
    s.values.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += (pen ? 'L' : 'M') + r1(X(i)) + ' ' + r1(Y(v)) + ' ';
      pen = true;
    });
    if (d) o += `<path d="${d.trim()}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`;
  });
  let lx = L;
  series.forEach((s) => {
    o += `<line x1="${lx}" y1="12" x2="${lx + 18}" y2="12" stroke="${s.color}" stroke-width="2.4"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>` + txt(lx + 23, 15.5, s.name, { size: 11, fill: PAL.ink });
    lx += 34 + s.name.length * 6;
  });
  return o + '</svg>';
}

/* One bar per row, with the figure at the end. rows: [{ label, value, color, text }] */
export function hbars({ rows, w = 720, labelW = 170, fmt = axisNum, label = 'Chart', barH = 20 }) {
  if (!rows.length) return open(w, 40, label) + txt(8, 24, 'Nothing to show yet.') + '</svg>';
  const gap = 10, T = 6, pw = w - labelW - 92;
  const mx = Math.max(1e-9, ...rows.map((r) => Math.abs(r.value || 0)));
  const h = T * 2 + rows.length * (barH + gap) - gap;
  let o = open(w, h, label);
  rows.forEach((r, i) => {
    const y = T + i * (barH + gap), len = Math.max(r.value ? 2 : 0, (pw * Math.abs(r.value || 0)) / mx);
    o += txt(labelW - 8, y + barH / 2 + 4, short(r.label, 26), { anchor: 'end', fill: PAL.ink }) + `<rect x="${labelW}" y="${y}" width="${r1(len)}" height="${barH}" rx="3" fill="${r.color || PAL.ev}"/>` + txt(labelW + len + 6, y + barH / 2 + 4, r.text != null ? r.text : fmt(r.value), { fill: PAL.ink, weight: 'bold' });
  });
  return o + '</svg>';
}

/* Two bars per row (for example planned and actual). rows: [{ label, a, b }], names: [nameA, nameB] */
export function groupedBars({ rows, names, colors = [PAL.pv, PAL.ev], w = 720, labelW = 170, fmt = axisNum, label = 'Chart' }) {
  if (!rows.length) return open(w, 40, label) + txt(8, 24, 'Nothing to show yet.') + '</svg>';
  const bh = 12, pad = 12, T = 26, pw = w - labelW - 92;
  const mx = Math.max(1e-9, ...rows.map((r) => Math.max(r.a || 0, r.b || 0)));
  const h = T + rows.length * (bh * 2 + pad) + 4;
  let o = open(w, h, label);
  [0, 1].forEach((k) => { o += `<rect x="${labelW + k * 130}" y="6" width="12" height="12" rx="2" fill="${colors[k]}"/>` + txt(labelW + k * 130 + 17, 16, names[k], { fill: PAL.ink }); });
  rows.forEach((r, i) => {
    const y = T + i * (bh * 2 + pad);
    o += txt(labelW - 8, y + bh + 4, short(r.label, 26), { anchor: 'end', fill: PAL.ink });
    [r.a, r.b].forEach((v, k) => {
      const len = v ? Math.max(2, (pw * v) / mx) : 0;
      o += `<rect x="${labelW}" y="${y + k * bh}" width="${r1(len)}" height="${bh - 1}" rx="2" fill="${colors[k]}"/>` + txt(labelW + len + 5, y + k * bh + bh - 2, fmt(v || 0), { size: 10, fill: PAL.ink });
    });
  });
  return o + '</svg>';
}

/* Each row is a bar split into coloured parts (a row always fills the full width). rows: [{ label, segs: [{ v, color }], total }] */
export function stackedRows({ rows, legend, w = 720, labelW = 170, label = 'Chart' }) {
  if (!rows.length) return open(w, 40, label) + txt(8, 24, 'Nothing to show yet.') + '</svg>';
  const bh = 20, gap = 10, T = 28, pw = w - labelW - 50;
  const h = T + rows.length * (bh + gap);
  let o = open(w, h, label);
  let lx = labelW;
  legend.forEach((l) => { o += `<rect x="${lx}" y="6" width="11" height="11" rx="2" fill="${l.color}"/>` + txt(lx + 15, 15.5, l.label, { size: 10, fill: PAL.ink }); lx += 26 + l.label.length * 5.6; });
  rows.forEach((r, i) => {
    const y = T + i * (bh + gap);
    o += txt(labelW - 8, y + bh / 2 + 4, short(r.label, 26), { anchor: 'end', fill: PAL.ink });
    let x = labelW;
    r.segs.forEach((s) => {
      if (!(s.v > 0)) return;
      const len = (pw * s.v) / r.total;
      o += `<rect x="${r1(x)}" y="${y}" width="${r1(len)}" height="${bh}" fill="${s.color}" stroke="#fff" stroke-width="1"/>`;
      if (len > 18) o += txt(x + len / 2, y + bh / 2 + 4, s.v, { anchor: 'middle', size: 10, fill: '#fff', weight: 'bold' });
      x += len;
    });
    o += txt(labelW + pw + 6, y + bh / 2 + 4, r.total, { fill: PAL.ink, weight: 'bold' });
  });
  return o + '</svg>';
}

/* 5 x 5 risk grid: impact up, probability across; each cell shows how many open risks sit there. cells[i][p] = list (impact i+1, probability p+1) */
export function riskGrid({ cells, w = 360, label = 'Risk matrix' }) {
  const cs = 46, L = 64, T = 8, h = T + 5 * cs + 34;
  let o = open(Math.max(w, L + 5 * cs + 10), h, label);
  for (let im = 5; im >= 1; im--) {
    const row = 5 - im;
    o += txt(L - 8, T + row * cs + cs / 2 + 4, String(im), { anchor: 'end', fill: PAL.ink });
    for (let p = 1; p <= 5; p++) {
      const sc = im * p, n = (cells[im - 1] && cells[im - 1][p - 1] ? cells[im - 1][p - 1].length : 0);
      const fill = sc >= 15 ? '#F2B8AE' : sc >= 8 ? '#F6D99A' : '#BFE3CB';
      o += `<rect x="${L + (p - 1) * cs}" y="${T + row * cs}" width="${cs - 2}" height="${cs - 2}" rx="3" fill="${fill}"/>`;
      if (n) o += txt(L + (p - 1) * cs + cs / 2 - 1, T + row * cs + cs / 2 + 5, n, { anchor: 'middle', size: 15, fill: PAL.ink, weight: 'bold' });
    }
  }
  for (let p = 1; p <= 5; p++) o += txt(L + (p - 1) * cs + cs / 2 - 1, T + 5 * cs + 13, String(p), { anchor: 'middle', fill: PAL.ink });
  o += txt(L + (5 * cs) / 2, T + 5 * cs + 28, 'Probability (1 low – 5 high)', { anchor: 'middle', size: 10 });
  o += `<text x="12" y="${T + (5 * cs) / 2}" font-size="10" fill="${PAL.muted}" text-anchor="middle" transform="rotate(-90 12 ${T + (5 * cs) / 2})">Impact</text>`;
  return o + '</svg>';
}

/* ---------- dashboard charts (page one and the section pages of the report) ---------- */
const TONE = { good: PAL.good, warn: PAL.warn, bad: PAL.bad, neutral: PAL.muted };

/* A half-circle gauge for an index such as SPI or CPI: the arc runs from 0 to 1.5, the tick marks 1.00 (on plan). */
export function gauge({ value, cls = 'neutral', sub = 'target 1.00', label = 'Gauge', bare = false }) {
  const w = 120, h = 74, cx = 60, cy = 56, r = 44;
  const pt = (a, rr = r) => [r1(cx + rr * Math.cos(a)), r1(cy - rr * Math.sin(a))];
  const frac = value == null || !isFinite(value) ? 0 : Math.max(0, Math.min(1.5, value)) / 1.5;
  const [x0, y0] = pt(Math.PI), [xe, ye] = pt(0), [x1, y1] = pt(Math.PI - frac * Math.PI);
  const ta = Math.PI - Math.PI / 1.5, [t1x, t1y] = pt(ta, r - 9), [t2x, t2y] = pt(ta, r + 7);
  let o = open(w, h, label);
  o += `<path d="M${x0} ${y0} A${r} ${r} 0 0 1 ${xe} ${ye}" stroke="${PAL.grid}" stroke-width="10" fill="none"/>`;
  if (frac > 0) o += `<path d="M${x0} ${y0} A${r} ${r} 0 0 1 ${x1} ${y1}" stroke="${TONE[cls] || PAL.muted}" stroke-width="10" fill="none"/>`;
  o += `<line x1="${t1x}" y1="${t1y}" x2="${t2x}" y2="${t2y}" stroke="${PAL.ink}" stroke-width="1.6"/>`;
  if (!bare) o += txt(cx, 52, value == null || !isFinite(value) ? '-' : value.toFixed(2), { anchor: 'middle', size: 19, fill: PAL.ink, weight: 'bold' }) + txt(cx, 69, sub, { anchor: 'middle', size: 8.5 });
  return o + '</svg>';
}

/* A ring split by share. rows: [{ label, n, color }]; the centre shows `center` over `sub`. */
export function donut({ rows, center = '', sub = '', label = 'Donut', bare = false }) {
  const w = 120, h = 120, cx = 60, cy = 60, r = 46, ri = 30;
  const total = rows.reduce((a, x) => a + (x.n || 0), 0);
  let o = open(w, h, label);
  if (!total) return o + `<circle cx="${cx}" cy="${cy}" r="${(r + ri) / 2}" stroke="${PAL.grid}" stroke-width="${r - ri}" fill="none"/>` + txt(cx, cy + 4, 'No items', { anchor: 'middle' }) + '</svg>';
  let a = -Math.PI / 2;
  const p = (ang, rr) => r1(cx + rr * Math.cos(ang)) + ' ' + r1(cy + rr * Math.sin(ang));
  rows.forEach((s) => {
    if (!(s.n > 0)) return;
    if (s.n === total) { o += `<circle cx="${cx}" cy="${cy}" r="${(r + ri) / 2}" stroke="${s.color}" stroke-width="${r - ri}" fill="none"/>`; return; }
    const b = a + (s.n / total) * 2 * Math.PI, la = b - a > Math.PI ? 1 : 0;
    o += `<path d="M${p(a, r)} A${r} ${r} 0 ${la} 1 ${p(b, r)} L${p(b, ri)} A${ri} ${ri} 0 ${la} 0 ${p(a, ri)} Z" fill="${s.color}" stroke="#fff" stroke-width="1.2"/>`;
    a = b;
  });
  if (!bare) o += txt(cx, cy + 3, center, { anchor: 'middle', size: 18, fill: PAL.ink, weight: 'bold' }) + txt(cx, cy + 16, sub, { anchor: 'middle', size: 8.5 });
  return o + '</svg>';
}

/* Burn-up in hours with the forecast finish. plan/done: [[ms, hours]]; scope: total hours; now: ms;
   planEnd, fcEnd, fcHi (ms or null): the planned end, the forecast end, and the far edge of the forecast range. */
export function burnUp({ plan, done, scope, now, planEnd, fcEnd = null, fcHi = null, fcLabel = 'Forecast', label = 'Burn-up' }) {
  const w = 400, h = 150, L = 36, R = 12, T = 16, B = 22, pw = w - L - R, ph = h - T - B;
  const all = plan.map((x) => x[0]).concat(done.map((x) => x[0]), [now, planEnd], fcEnd ? [fcEnd] : [], fcHi ? [fcHi] : []).filter((x) => x != null);
  const t0 = Math.min(...all), t1 = Math.max(...all) + 3 * DAY_MS;
  if (!(t1 > t0) || !(scope > 0)) return open(w, 60, label) + txt(w / 2, 34, 'Not enough planned hours to draw this chart.', { anchor: 'middle' }) + '</svg>';
  const step = scope > 2000 ? 500 : scope > 400 ? 100 : scope > 80 ? 20 : 5, top = Math.ceil((scope * 1.1) / step) * step;
  const X = (t) => L + (pw * (t - t0)) / (t1 - t0), Y = (v) => T + ph - (ph * v) / top;
  const path = (pts) => pts.map(([t, v], i) => (i ? 'L' : 'M') + r1(X(t)) + ' ' + r1(Y(v))).join(' ');
  let o = open(w, h, label);
  for (let k = 0; k <= 4; k++) { const v = (top * k) / 4; o += `<line x1="${L}" y1="${r1(Y(v))}" x2="${w - R}" y2="${r1(Y(v))}" stroke="${k ? PAL.grid : PAL.line}"/>` + txt(L - 5, Y(v) + 3, axisNum(v) + 'h', { anchor: 'end', size: 8 }); }
  for (let k = 0; k <= 4; k++) { const t = t0 + ((t1 - t0) * k) / 4; o += txt(X(t), h - 8, dShort(t), { anchor: k === 0 ? 'start' : k === 4 ? 'end' : 'middle', size: 8 }); }
  o += `<line x1="${L}" y1="${r1(Y(scope))}" x2="${w - R}" y2="${r1(Y(scope))}" stroke="${PAL.pv}" stroke-dasharray="4 3"/>` + txt(L + 4, Y(scope) - 4, 'Scope ' + axisNum(scope) + ' h', { size: 8 });
  o += `<path d="${path(plan)}" stroke="${PAL.pv}" stroke-width="2" fill="none"/>`;
  if (done.length) o += `<path d="${path(done)}" stroke="${PAL.ev}" stroke-width="2.4" fill="none"/>`;
  const last = done.length ? done[done.length - 1] : [now, 0];
  if (fcEnd && last[1] < scope) {
    if (fcHi && fcHi > fcEnd) o += `<path d="M${r1(X(last[0]))} ${r1(Y(last[1]))} L${r1(X(fcEnd))} ${r1(Y(scope))} L${r1(X(fcHi))} ${r1(Y(scope))} Z" fill="${PAL.bad}" fill-opacity="0.10"/>`;
    o += `<path d="M${r1(X(last[0]))} ${r1(Y(last[1]))} L${r1(X(fcEnd))} ${r1(Y(scope))}" stroke="${PAL.bad}" stroke-width="1.6" stroke-dasharray="4 3" fill="none"/>`;
  }
  o += `<line x1="${r1(X(now))}" y1="${T}" x2="${r1(X(now))}" y2="${T + ph}" stroke="${PAL.ink}" stroke-dasharray="2 2"/>` + txt(X(now) + 3, T + 7, 'Today', { size: 8, fill: PAL.ink });
  if (planEnd) o += `<circle cx="${r1(X(planEnd))}" cy="${r1(Y(scope))}" r="3.5" fill="${PAL.pv}"/>` + txt(X(planEnd), Y(scope) - 6, 'Plan ' + dShort(planEnd), { anchor: 'middle', size: 8 });
  if (fcEnd && last[1] < scope) o += `<circle cx="${r1(X(fcEnd))}" cy="${r1(Y(scope))}" r="3.5" fill="${PAL.bad}"/>` + txt(X(fcEnd), Y(scope) + 16, fcLabel + ' ' + dShort(fcEnd), { anchor: fcEnd > t0 + (t1 - t0) * 0.85 ? 'end' : 'middle', size: 8, fill: PAL.bad, weight: 'bold' });
  return o + '</svg>';
}
const DAY_MS = 86400000;

/* Hours per person: done (pale), open (blue) and overdue (red). rows: [{ name, doneH, openH, lateH }] */
export function workload({ rows, label = 'Workload' }) {
  const w = 340, rowH = 22, L = 84, R = 58;
  if (!rows.length) return open(w, 40, label) + txt(8, 24, 'No work items in this scope.') + '</svg>';
  const max = Math.max(1, ...rows.map((p) => p.doneH + p.openH));
  const X = (v) => ((w - L - R) * v) / max;
  let o = open(w, 8 + rows.length * rowH, label);
  rows.forEach((p, i) => {
    const y = 6 + i * rowH, late = Math.min(p.openH, p.lateH || 0);
    o += txt(L - 6, y + 12, short(p.name, 16), { anchor: 'end', size: 9, fill: PAL.ink });
    if (p.doneH > 0) o += `<rect x="${L}" y="${y + 3}" width="${r1(X(p.doneH))}" height="13" fill="${PAL.good}" fill-opacity="0.35"/>`;
    if (p.openH - late > 0) o += `<rect x="${r1(L + X(p.doneH))}" y="${y + 3}" width="${r1(X(p.openH - late))}" height="13" fill="${PAL.ev}"/>`;
    if (late > 0) o += `<rect x="${r1(L + X(p.doneH + p.openH - late))}" y="${y + 3}" width="${r1(X(late))}" height="13" fill="${PAL.bad}"/>`;
    o += txt(L + X(p.doneH + p.openH) + 4, y + 13, r1(p.openH) + ' h open', { size: 8.5 });
  });
  return o + '</svg>';
}

/* One row per sprint: a pale bar for the share planned by today and a thin bar for the share earned. rows: [{ label, planned, earned, cls, text }] */
export function bullets({ rows, label = 'Sprint progress' }) {
  const w = 340, rowH = 17, L = 120, R = 34, bw = w - L - R;
  if (!rows.length) return open(w, 40, label) + txt(8, 24, 'No sprints in this scope.') + '</svg>';
  let o = open(w, 8 + rows.length * rowH, label);
  rows.forEach((s, i) => {
    const y = 4 + i * rowH, col = TONE[s.cls] || PAL.ev;
    o += txt(L - 6, y + 10, short(s.label, 24), { anchor: 'end', size: 8.5, fill: PAL.ink });
    o += `<rect x="${L}" y="${y + 2}" width="${bw}" height="10" fill="${PAL.grid}"/>`;
    if (s.planned > 0) o += `<rect x="${L}" y="${y + 2}" width="${r1(bw * Math.min(1, s.planned))}" height="10" fill="${PAL.pv}" fill-opacity="0.45"/>`;
    if (s.earned > 0) o += `<rect x="${L}" y="${y + 4.5}" width="${r1(bw * Math.min(1, s.earned))}" height="5" fill="${col}"/>`;
    o += txt(w - R + 4, y + 10, s.text, { size: 8, fill: s.cls === 'bad' ? PAL.bad : PAL.muted, weight: s.cls === 'bad' ? 'bold' : null });
  });
  return o + '</svg>';
}

/* The contingency reserve against what it may have to cover: the forecast overrun plus the expected cost of open risks. */
export function reserveMeter({ reserve, overrun, risk, fmt = axisNum, label = 'Reserve' }) {
  const w = 300, need = Math.max(0, overrun) + Math.max(0, risk), max = Math.max(1, reserve, need) * 1.05;
  const X = (v) => ((w - 70) * v) / max;
  let o = open(w, 80, label);
  o += txt(0, 10, 'Contingency reserve', { size: 8.5 }) + `<rect x="0" y="14" width="${r1(Math.max(1, X(reserve)))}" height="12" fill="${PAL.good}" fill-opacity="0.7"/>` + txt(X(reserve) + 4, 24, fmt(reserve), { size: 8.5, fill: PAL.ink, weight: 'bold' });
  o += txt(0, 44, 'Forecast overrun ' + fmt(Math.max(0, overrun)) + ' + expected risk cost ' + fmt(Math.max(0, risk)), { size: 8.5 });
  if (overrun > 0) o += `<rect x="0" y="48" width="${r1(X(overrun))}" height="12" fill="${PAL.bad}"/>`;
  if (risk > 0) o += `<rect x="${r1(X(Math.max(0, overrun)))}" y="48" width="${r1(X(risk))}" height="12" fill="${PAL.warn}"/>`;
  o += txt(X(need) + 4, 58, fmt(need), { size: 8.5, fill: need > reserve ? PAL.bad : PAL.ink, weight: 'bold' });
  o += `<line x1="${r1(X(reserve))}" y1="12" x2="${r1(X(reserve))}" y2="64" stroke="${PAL.ink}" stroke-dasharray="2 2"/>`;
  return o + '</svg>';
}
