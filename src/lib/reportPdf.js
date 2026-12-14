import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { svg2pdf } from 'svg2pdf.js';
import { fdate } from './dates';
import { hrsf, money, pc } from './format';

/* Draws the report model (lib/report.js) as an A4 PDF. Loaded only when someone presses Download, so it does not slow the app down. */

const PW = 210, PH = 297, M = 14, CW = PW - 2 * M, TOP = 17, BOT = 17;
const INK = [26, 36, 32], MUTED = [91, 106, 101], LINE = [216, 223, 220], BLUE = [27, 94, 140];
const TONE = { good: [30, 122, 76], warn: [143, 90, 0], bad: [169, 46, 28], neutral: [91, 106, 101] };
const TONE_BG = { good: [221, 240, 229], warn: [251, 235, 200], bad: [248, 221, 215], neutral: [246, 248, 247] };
const hexRgb = (h) => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(String(h || '')); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [141, 157, 151]; };
const plural = (n, one) => n + ' ' + (n === 1 ? one : one + 's');
// svg2pdf measures text with the PDF's own fonts: name the built-in one, or right- and centre-aligned labels are placed by the wrong widths
const forPdf = (svg) => svg.replace(/ style="[^"]*"/, '').replace(/font-family="[^"]*"/g, 'font-family="helvetica"');
// svg2pdf places right- and centre-aligned text by a width estimate that runs long, so every label is moved to its left edge
// first, measured with the PDF's own font (the same Helvetica the text is drawn in)
function anchorStart(host, doc) {
  const keep = doc.getFont(), size = doc.getFontSize();
  host.querySelectorAll('text[text-anchor="end"], text[text-anchor="middle"]').forEach((t) => {
    doc.setFont('helvetica', t.getAttribute('font-weight') === 'bold' ? 'bold' : 'normal');
    const len = doc.getStringUnitWidth(clean(t.textContent)) * (parseFloat(t.getAttribute('font-size')) || 11);
    const k = t.getAttribute('text-anchor') === 'end' ? 1 : 0.5;
    t.setAttribute('x', String((parseFloat(t.getAttribute('x')) || 0) - len * k));
    t.setAttribute('text-anchor', 'start');
  });
  doc.setFont(keep.fontName, keep.fontStyle); doc.setFontSize(size);
}
const DOT = { good: [30, 122, 76], warn: [201, 137, 43], bad: [169, 46, 28], neutral: [141, 157, 151] };

// The built-in PDF fonts know Western European letters only. Anything else is swapped for a close plain character.
const CP1252 = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export function clean(s) {
  return String(s == null ? '' : s)
    .replace(/[\u2212\u2012]/g, '-').replace(/[\u2009\u202f\u00a0]/g, ' ').replace(/\u2192/g, '->').replace(/\u2265/g, '>=').replace(/\u2264/g, '<=')
    .replace(/[^\n\x20-\x7e\u00a1-\u00ff]/g, (c) => (CP1252.includes(c) ? c : '?'));
}

export async function reportPdf(R) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: clean(R.title), subject: clean(R.scopeLabel + ' · ' + R.period), creator: 'Sprint Control' });
  let y = TOP;
  const font = (size, style = 'normal', color = INK) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };
  const ensure = (h) => { if (y + h > PH - BOT) { doc.addPage(); y = TOP; } };
  const lines = (s, w, size = 9, style = 'normal') => { font(size, style); return doc.splitTextToSize(clean(s), w); };
  const LH = (size) => size * 0.42; // line height in mm

  function para(s, { size = 9, style = 'normal', color = INK, x = M, w = CW, gap = 2 } = {}) {
    const ls = lines(s, w, size, style);
    ensure(ls.length * LH(size) + gap);
    font(size, style, color);
    ls.forEach((l, i) => doc.text(l, x, y + LH(size) * (i + 0.8)));
    y += ls.length * LH(size) + gap;
  }
  function h2(title, n, need = 60) {
    ensure(need); // the heading stays with the figures that follow it
    y += 3;
    if (n != null) {
      doc.setFillColor(...BLUE); doc.circle(M + 3, y + 3.2, 3, 'F');
      font(8.5, 'bold', [255, 255, 255]); doc.text(String(n), M + 3, y + 4.3, { align: 'center' });
    }
    font(14, 'bold'); doc.text(clean(title), M + (n != null ? 9 : 0), y + 4.6);
    doc.setDrawColor(...BLUE); doc.setLineWidth(0.6); doc.line(M, y + 7.5, M + CW, y + 7.5);
    y += 11.5;
  }
  function h3(title) { ensure(16); y += 2; font(10.5, 'bold'); doc.text(clean(title), M, y + 3.5); y += 6.5; }

  // a row of figure tiles
  function kpis(list, perRowMax = 3) {
    if (!list || !list.length) return;
    const per = list.length <= 4 ? list.length : perRowMax, gap = 3, w = (CW - gap * (per - 1)) / per, h = 19;
    for (let i = 0; i < list.length; i += per) {
      ensure(h + 3);
      list.slice(i, i + per).forEach((k, j) => {
        const x = M + j * (w + gap);
        doc.setDrawColor(...LINE); doc.setLineWidth(0.25); doc.roundedRect(x, y, w, h, 1.5, 1.5, 'S');
        font(6.8, 'bold', MUTED); doc.text(clean(k.l).toUpperCase(), x + 2.5, y + 4.4, { maxWidth: w - 5 });
        font(13, 'bold', k.cls && TONE[k.cls] ? TONE[k.cls] : INK); doc.text(clean(k.v), x + 2.5, y + 10.4, { maxWidth: w - 5 });
        font(6.8, 'normal', MUTED); doc.text(doc.splitTextToSize(clean(k.s), w - 5).slice(0, 2), x + 2.5, y + 14.2);
      });
      y += h + 3;
    }
  }

  // a chart drawn as SVG, placed at the given width
  async function chart(svg, maxW = CW) {
    if (!svg) return;
    const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
    if (!m) return;
    const vw = +m[1], vh = +m[2], w = Math.min(maxW, CW), h = (w * vh) / vw;
    ensure(h + 3);
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:900px';
    host.innerHTML = forPdf(svg);
    document.body.appendChild(host);
    anchorStart(host, doc);
    try {
      await svg2pdf(host.firstElementChild, doc, { x: M + (maxW >= CW ? (CW - w) / 2 : 0), y, width: w, height: h });
    } finally { host.remove(); }
    y += h + 3;
  }

  // a table that breaks across pages and repeats its heading
  function table(head, rows, { right = [], widths = {}, startX = M, width = CW, tone = {} } = {}) {
    if (!rows.length) return;
    ensure(22);
    const columnStyles = {};
    head.forEach((_, i) => { columnStyles[i] = {}; if (right.includes(i)) columnStyles[i].halign = 'right'; if (widths[i]) columnStyles[i].cellWidth = widths[i]; });
    autoTable(doc, {
      startY: y, head: [head.map((h) => clean(h).toUpperCase())], body: rows.map((r) => r.map((c, i) => {
        const t = tone[i] && c && typeof c === 'object' ? c.tone : null;
        const txt = clean(c && typeof c === 'object' ? c.t : c);
        return t ? { content: txt, styles: { textColor: TONE[t] || INK, fontStyle: 'bold' } } : txt;
      })),
      margin: { left: startX, right: PW - startX - width, top: TOP, bottom: BOT }, theme: 'plain',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: { top: 1.5, bottom: 1.5, left: 1.5, right: 1.5 }, textColor: INK, overflow: 'linebreak', valign: 'top' },
      headStyles: { fontStyle: 'bold', fontSize: 6.8, textColor: MUTED, lineWidth: { bottom: 0.3 }, lineColor: INK },
      bodyStyles: { lineWidth: { bottom: 0.12 }, lineColor: LINE },
      alternateRowStyles: { fillColor: [248, 250, 249] }, columnStyles,
      didParseCell: (d) => { if (d.section === 'head' && right.includes(d.column.index)) d.cell.styles.halign = 'right'; }, // a heading sits over its figures
    });
    y = doc.lastAutoTable.finalY + 4;
  }
  const note = (s) => para(s, { size: 8, color: MUTED, gap: 2.5 });
  const T = (t, tone) => ({ t, tone }); // a cell with a colour
  const due = (d) => (d ? fdate(d) : '-');

  /* ---------- dashboard building blocks ---------- */
  const GAP = 3, PAD = 3;
  const svgSize = (svg, w) => { const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg || ''); return m ? (w * +m[2]) / +m[1] : 0; };
  async function svgAt(svg, x, top, w) {
    const h = svgSize(svg, w);
    if (!h) return 0;
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:900px';
    host.innerHTML = forPdf(svg);
    document.body.appendChild(host);
    anchorStart(host, doc);
    try { await svg2pdf(host.firstElementChild, doc, { x, y: top, width: w, height: h }); } finally { host.remove(); }
    return h;
  }
  const textAt = (s, x, top, w, size, style = 'normal', color = INK, maxLines = 99) => {
    const ls = lines(s, w, size, style).slice(0, maxLines);
    font(size, style, color);
    ls.forEach((l, i) => doc.text(l, x, top + LH(size) * (i + 0.8)));
    return ls.length * LH(size);
  };
  function legend(items, x, top) {
    let lx = x;
    items.forEach(([c, l]) => {
      doc.setFillColor(...c); doc.rect(lx, top + 0.6, 3, 2.2, 'F');
      font(6.8, 'normal', MUTED); doc.text(clean(l), lx + 4, top + 2.6);
      lx += 8 + doc.getTextWidth(clean(l));
    });
    return 4;
  }
  // a row of cards side by side: [{ title, sub, w (share), est (mm), draw: async (x, top, width) => height }]
  async function cards(list) {
    const parts = list.filter(Boolean);
    if (!parts.length) return;
    const total = parts.reduce((a, c) => a + (c.w || 1), 0), avail = CW - GAP * (parts.length - 1);
    ensure(Math.max(...parts.map((c) => c.est || 50)) + 2);
    const top = y;
    let x = M, bottom = top;
    for (const c of parts) {
      const w = (avail * (c.w || 1)) / total, iw = w - 2 * PAD;
      let cy = top + PAD;
      font(9.5, 'bold'); doc.text(clean(c.title), x + PAD, cy + 3.3); cy += 5;
      if (c.sub) cy += textAt(c.sub, x + PAD, cy, iw, 7, 'normal', MUTED, 2) + 1;
      cy += 1;
      cy += await c.draw(x + PAD, cy, iw);
      c._x = x; c._w = w;
      bottom = Math.max(bottom, cy + PAD);
      x += w + GAP;
    }
    doc.setPage(doc.getNumberOfPages());
    doc.setDrawColor(...LINE); doc.setLineWidth(0.25);
    parts.forEach((c) => doc.roundedRect(c._x, top, c._w, bottom - top, 1.5, 1.5, 'S'));
    y = bottom + GAP;
  }
  // a small table drawn inside a card; returns its height
  function cardTable(head, rows, x, top, w, { right = [], widths = {}, tone = {} } = {}) {
    if (!rows.length) return 0;
    const columnStyles = {};
    head.forEach((_, i) => { columnStyles[i] = {}; if (right.includes(i)) columnStyles[i].halign = 'right'; if (widths[i]) columnStyles[i].cellWidth = widths[i]; });
    autoTable(doc, {
      startY: top, head: [head.map((h) => clean(h).toUpperCase())],
      body: rows.map((r) => r.map((c, i) => { const t = tone[i] && c && typeof c === 'object' ? c.tone : null; const txt = clean(c && typeof c === 'object' ? c.t : c); return t ? { content: txt, styles: { textColor: TONE[t] || INK, fontStyle: 'bold' } } : txt; })),
      margin: { left: x, right: PW - x - w, top: TOP, bottom: BOT }, theme: 'plain', pageBreak: 'avoid', rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 7.3, cellPadding: { top: 1.1, bottom: 1.1, left: 1, right: 1 }, textColor: INK, overflow: 'linebreak', valign: 'top' },
      headStyles: { fontStyle: 'bold', fontSize: 6.2, textColor: MUTED, lineWidth: { bottom: 0.3 }, lineColor: INK },
      bodyStyles: { lineWidth: { bottom: 0.12 }, lineColor: LINE }, columnStyles,
      didParseCell: (d) => { if (d.section === 'head' && right.includes(d.column.index)) d.cell.styles.halign = 'right'; },
    });
    return doc.lastAutoTable.finalY - top;
  }
  // a numbered list inside a card; returns its height
  function cardList(list, x, top, w) {
    let h = 0;
    list.forEach((d, i) => {
      font(7.8, 'bold'); const tag = (i + 1) + '. ' + clean(d.tag);
      const tw = doc.getTextWidth(tag) + 1.5;
      const ls = lines(d.text, w - tw, 7.8);
      font(7.8, 'bold'); doc.text(tag, x, top + h + LH(7.8) * 0.8);
      font(7.8); ls.forEach((l, k) => doc.text(l, x + tw, top + h + LH(7.8) * (k + 0.8)));
      h += ls.length * LH(7.8) + 1.2;
    });
    return h;
  }
  // a figure tile row like the Dashboard's; tiles may carry a gauge or a progress bar
  async function tiles(list, per) {
    if (!list || !list.length) return;
    per = per || list.length;
    const w = (CW - 2.5 * (per - 1)) / per, h = list.some((k) => k.gauge) ? 27 : 22;
    for (let i = 0; i < list.length; i += per) {
      ensure(h + 3);
      for (const [j, k] of list.slice(i, i + per).entries()) {
        const x = M + j * (w + 2.5);
        doc.setDrawColor(...LINE); doc.setLineWidth(0.25); doc.roundedRect(x, y, w, h, 1.5, 1.5, 'S');
        font(6.3, 'bold', MUTED); doc.text(clean(k.l).toUpperCase(), x + 2.5, y + 4.2, { maxWidth: w - 5 });
        if (k.gauge) {
          const gh = await svgAt(k.gauge, x + (w - 24) / 2, y + 6, 24);
          font(12, 'bold'); doc.text(clean(k.v), x + w / 2, y + 6 + gh * 0.72, { align: 'center' });
          font(6.3, 'normal', MUTED); doc.text(clean(k.s), x + w / 2, y + 6 + gh + 1.5, { align: 'center' });
          continue;
        }
        const big = clean(k.v);
        font(big.length > 11 ? 10.5 : 13, 'bold', k.cls && TONE[k.cls] ? TONE[k.cls] : INK); doc.text(doc.splitTextToSize(big, w - 5)[0], x + 2.5, y + 10.6);
        let sy = y + 14.6;
        if (k.bar) {
          doc.setFillColor(231, 236, 234); doc.rect(x + 2.5, sy - 1.6, w - 5, 2.6, 'F');
          if (k.bar[0] > 0) { doc.setFillColor(193, 202, 198); doc.rect(x + 2.5, sy - 1.6, (w - 5) * Math.min(1, k.bar[0]), 2.6, 'F'); }
          if (k.bar[1] > 0) { doc.setFillColor(...BLUE); doc.rect(x + 2.5, sy - 0.9, (w - 5) * Math.min(1, k.bar[1]), 1.2, 'F'); }
          sy += 3.4;
        }
        font(6.5, 'normal', MUTED); doc.text(doc.splitTextToSize(clean(k.s || ''), w - 5).slice(0, k.bar ? 2 : 3), x + 2.5, sy);
      }
      y += h + 3;
    }
  }
  // a written insight with its suggested action
  function insight(t, short) {
    const iw = CW - 9;
    const b = lines(t.text + (t.more && !short ? ' ' + t.more : ''), iw, 8.3), a = t.action ? lines('Suggested action: ' + t.action, iw, 8) : [];
    const h = 5 + b.length * LH(8.3) + (a.length ? a.length * LH(8) + 1 : 0) + 3;
    ensure(h + 2);
    doc.setFillColor(246, 248, 247); doc.rect(M, y, CW, h, 'F');
    doc.setFillColor(...(TONE[t.tone] || TONE.neutral)); doc.rect(M, y, 1.2, h, 'F');
    font(9, 'bold', TONE[t.tone] || INK); doc.text(clean(t.title), M + 5, y + 4.6);
    let cy = y + 6.2;
    font(8.3); b.forEach((l, i) => doc.text(l, M + 5, cy + LH(8.3) * (i + 0.8))); cy += b.length * LH(8.3) + 1;
    if (a.length) {
      font(8, 'bold'); doc.text('Suggested action:', M + 5, cy + LH(8) * 0.8);
      const off = doc.getTextWidth('Suggested action: ');
      font(8); a.forEach((l, i) => doc.text(i === 0 ? l.replace(/^Suggested action:\s*/, '') : l, M + 5 + (i === 0 ? off : 0), cy + LH(8) * (i + 0.8)));
    }
    y += h + 2;
  }
  const insightsFor = (areas) => (R.dash.insights || []).filter((t) => areas.includes(t.area) && !R.dash.top.includes(t)).forEach((t) => insight(t)); // page one's insights are not repeated
  const newPage = () => { doc.addPage(); y = TOP; };
  const P_LEG = { pv: [141, 157, 151], ev: BLUE, ac: [201, 137, 43], good: [30, 122, 76], bad: [169, 46, 28], doneLite: [167, 209, 186] };

  let n = 1;
  const has = (id) => R.sections.includes(id);
  const { schedule: sc, cost, work, pending: pe, risks, changes, team, fig, dash: D } = R;

  /* ---------- page one: the dashboard ---------- */
  {
    const pillW = 31, pillsW = pillW * 3 + 4, tw = CW - pillsW - 6;
    font(8, 'bold', BLUE); doc.text(clean((R.noCost ? 'Delivery report · ' : 'Status report · ') + R.scopeLabel).toUpperCase(), M, y + 2);
    const tl = lines(R.title, tw, 19, 'bold');
    font(19, 'bold'); tl.forEach((l, i) => doc.text(l, M, y + 9 + i * 7.6));
    let ty = y + 9 + tl.length * 7.6 - 3;
    const meta = ['Period ' + R.period, 'Figures as of ' + R.asOfLabel, R.preparedBy ? 'Prepared by ' + R.preparedBy : '', 'Generated ' + new Date(R.generated).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ');
    ty += textAt(meta, M, ty, tw, 8, 'normal', MUTED);
    D.pills.forEach(([l, cls, label, sub], i) => {
      const x = M + CW - pillsW + i * (pillW + 2), ph = 19;
      doc.setFillColor(...(TONE_BG[cls] || TONE_BG.neutral)); doc.roundedRect(x, y, pillW, ph, 1.8, 1.8, 'F');
      font(6.3, 'bold', MUTED); doc.text(clean(l).toUpperCase(), x + 2.5, y + 4.3);
      const ls = lines(label, pillW - 5, 9.5, 'bold').slice(0, 2);
      font(9.5, 'bold', TONE[cls] || INK); ls.forEach((t, k) => doc.text(t, x + 2.5, y + 8.8 + k * 3.9));
      font(6.6, 'normal', MUTED); if (sub) doc.text(clean(sub), x + 2.5, y + 17);
    });
    y = Math.max(ty, y + 19) + 4;
  }
  await tiles(D.tiles, 6);
  if (R.notes) {
    const ls = lines(R.notes, CW - 10, 8.6);
    const h = ls.length * LH(8.6) + 10;
    ensure(h + 3);
    doc.setFillColor(227, 238, 245); doc.rect(M, y, CW, h, 'F'); doc.setFillColor(...BLUE); doc.rect(M, y, 1.2, h, 'F');
    font(8.3, 'bold', BLUE); doc.text('Comment', M + 4, y + 4.8);
    font(8.6); ls.forEach((l, i) => doc.text(l, M + 4, y + 9 + i * LH(8.6)));
    y += h + 3;
  }
  await cards([
    { title: 'Burn-up and forecast', sub: 'Hours of finished work against the plan, with the forecast finish (shaded: likely range)', w: 2, est: 66, draw: async (x, t, w) => { const h = D.burn ? await svgAt(D.burn, x, t, w) : textAt('Not enough dated sprints to draw this chart.', x, t, w, 8, 'normal', MUTED); return h + legend([[P_LEG.pv, 'Planned'], [P_LEG.ev, 'Done'], [P_LEG.bad, 'Forecast']], x, t + h + 1) + 1; } },
    { title: 'Work by status', sub: plural(work.n, 'work item'), w: 1, est: 66, draw: async (x, t, w) => {
      const h = await svgAt(D.donut, x + (w - 30) / 2, t, 30);
      font(13, 'bold'); doc.text(clean(D.donutCenter), x + w / 2, t + h / 2 + 1, { align: 'center' });
      font(6.3, 'normal', MUTED); doc.text('items done', x + w / 2, t + h / 2 + 4.2, { align: 'center' });
      let ly = t + h + 2;
      work.byStatus.slice().reverse().forEach((s) => { doc.setFillColor(...hexRgb(s.color)); doc.rect(x, ly, 2.6, 2.6, 'F'); font(7.6); doc.text(clean(s.label), x + 4, ly + 2.3); font(7.6, 'bold'); doc.text(String(s.n), x + w, ly + 2.3, { align: 'right' }); ly += 4.2; });
      return ly - t;
    } },
  ]);
  if (D.top.length) {
    ensure(30);
    font(10.5, 'bold'); doc.text('What the numbers say', M, y + 3.8);
    doc.setDrawColor(...BLUE); doc.setLineWidth(0.5); doc.line(M, y + 5.8, M + CW, y + 5.8); y += 8.5;
    D.top.forEach((t) => insight(t, true));
  }
  {
    const dec = R.decisions.slice(0, 4), mss = sc.milestones.filter((m) => !m.done).slice(0, 5);
    await cards([
      dec.length && { title: 'Decisions needed', sub: 'From change requests, high risks, overdue items and late sprints', w: 1, est: 14 + dec.length * 7, draw: async (x, t, w) => cardList(dec.map((d) => ({ tag: d.tag.replace(/ – .*/, ''), text: d.text })), x, t, w) },
      { title: 'Milestones', w: 1, est: 14 + Math.max(1, mss.length) * 6, draw: async (x, t, w) => (mss.length ? cardTable(['Milestone', 'Date', 'State'], mss.map((m) => [m.name, fdate(m.date), T(m.state, m.cls)]), x, t, w, { tone: { 2: 1 }, widths: { 1: 16, 2: 26 } }) : textAt('No open milestones in this scope.', x, t, w, 8, 'normal', MUTED)) },
    ]);
  }

  /* ---------- delivery: schedule, work and team ---------- */
  if (has('schedule') || has('work') || has('pending') || has('team')) {
    newPage();
    if (has('schedule') || has('work')) {
      h2('Schedule and delivery', n++, 40);
      const done = sc.sprints.filter((s) => s.status === 'Complete').length, late = sc.sprints.filter((s) => s.status === 'Overdue').length;
      const lateMs = sc.milestones.filter((m) => !m.done && m.cls === 'bad');
      const kp = (R.noCost ? [{ l: 'Hours done', v: hrsf(work.hoursDone) + ' of ' + hrsf(work.hoursTotal), s: work.pct == null ? '' : pc(work.pct, 0) + ' of planned hours' }, { l: 'Work items done', v: work.done + ' of ' + work.n, s: work.inProgress + ' in progress' }] : sc.kpis.slice(0, 2))
        .concat([{ l: 'Milestones', v: lateMs.length ? lateMs.length + ' late' : 'None late', s: lateMs.length ? lateMs[0].name + ', ' + fdate(lateMs[0].date) : (D.nextMilestone ? 'next: ' + D.nextMilestone.name + ', ' + fdate(D.nextMilestone.date) : ''), cls: lateMs.length ? 'bad' : 'good' }]);
      if (R.scope !== 'sprint') kp.push({ l: 'Sprints complete', v: done + ' of ' + sc.sprints.length, s: late ? late + ' ended with open work' : 'none ended with open work', cls: late ? 'warn' : '' });
      await tiles(kp, kp.length);
      const vel = work.velocityChart || (R.scope === 'sprint' ? sc.chart : '');
      await cards([
        work.bullets && { title: R.scope === 'sprint' ? 'Sprint progress' : 'Sprint progress', sub: 'Pale bar: share of the sprint’s time gone. Line: share of its hours done.', w: 1, est: 26 + sc.sprints.length * 5, draw: async (x, t, w) => { const h = await svgAt(work.bullets, x, t, w); return h + legend([[P_LEG.pv, 'Time gone'], [P_LEG.good, 'Done (complete)'], [P_LEG.bad, 'Done (overdue)']], x, t + h + 1) + 1; } },
        vel && { title: work.velocityChart ? 'Planned and done hours by sprint' : 'Sprint burn-up', sub: work.velocityChart ? 'How much each sprint planned and finished' : sc.chartNote, w: 1, est: 26 + sc.sprints.length * 6, draw: async (x, t, w) => svgAt(vel, x, t, w) },
      ]);
      insightsFor(['schedule', 'work']);
    }
    if (has('pending') || has('team')) {
      h2('Work and team', n++, 70);
      if (has('pending')) await tiles(pe.kpis, 4);
      const late = pe.late.slice(0, 7);
      await cards([
        has('team') && team.chart && { title: 'Workload by person', sub: 'Hours: done, open and overdue', w: 1, est: 22 + team.rows.length * 6, draw: async (x, t, w) => { const h = await svgAt(team.chart, x, t, w); return h + legend([[P_LEG.doneLite, 'Done'], [P_LEG.ev, 'Open'], [P_LEG.bad, 'Overdue']], x, t + h + 1) + 1; } },
        has('pending') && { title: 'Overdue work items', sub: plural(pe.lateN, 'item') + ' · ' + hrsf(pe.lateHours) + ' h', w: 1, est: 22 + Math.max(1, late.length) * 6, draw: async (x, t, w) => {
          let h = late.length ? cardTable(['Item', 'Assigned to', 'Late'], late.map((r) => [r.code + ' ' + r.name, r.who, T(r.days + ' d', 'bad')]), x, t, w, { right: [2], tone: { 2: 1 }, widths: { 2: 12 } }) : textAt('Nothing is overdue.', x, t, w, 8, 'normal', MUTED);
          if (pe.moreLate) h += textAt('...and ' + pe.moreLate + ' more in the detail tables.', x, t + h + 1, w, 7, 'normal', MUTED) + 1;
          if (pe.soon.length) h += textAt('Due in the next 7 days: ' + pe.soon.slice(0, 3).map((r) => r.code + ' ' + r.name + ' (' + r.who + ', ' + fdate(r.due) + ')').join('; ') + (pe.soonN > 3 ? '; and ' + (pe.soonN - 3) + ' more' : '') + '.', x, t + h + 2, w, 7, 'normal', MUTED) + 2;
          return h;
        } },
      ]);
      insightsFor(['team']);
    }
  }

  /* ---------- cost (never in a delivery report) ---------- */
  if (has('cost') && cost) {
    newPage();
    h2('Cost', n++, 40);
    if (!fig.ok) note('The budget is not set up for this scope, so cost performance cannot be measured.');
    await tiles(cost.kpis.map((k) => ({ ...k, v: /\$/.test(k.v) ? String(k.v).replace(/\.\d\d$/, '') : k.v })), 3);
    if (fig.period) note('In this period (' + fdate(R.from) + ' - ' + R.asOfLabel + '): planned value moved by ' + money(fig.period.dPV) + ', earned value by ' + money(fig.period.dEV) + ', and ' + money(fig.period.dAC) + ' of cost was recorded.');
    await cards([
      cost.curve && { title: 'Earned value against actual cost', sub: 'Amber above blue means the work is costing more than planned', w: 1.6, est: 62, draw: async (x, t, w) => svgAt(cost.curve, x, t, w) },
      cost.compare && { title: 'Budget position', w: 1, est: 50, draw: async (x, t, w) => svgAt(cost.compare, x, t, w) },
    ]);
    const els = cost.elements.slice(0, 8);
    await cards([
      cost.reserveChart && { title: 'Can the reserve absorb it?', sub: 'Contingency reserve against the forecast overrun plus the expected cost of open risks', w: 1, est: 40, draw: async (x, t, w) => svgAt(cost.reserveChart, x, t, w) },
      els.length && { title: 'Cost by element', sub: cost.elementsNote, w: 1, est: 22 + els.length * 6, draw: async (x, t, w) => cardTable(['Element', 'Planned', 'Actual', 'Used'], els.map((e) => [e.name, e.planned == null ? '-' : money(e.planned), money(e.actual), e.planned > 0 ? T(pc(e.actual / e.planned, 0), e.actual > e.planned ? 'bad' : '') : (e.actual > 0 && R.scope === 'project' ? T('no budget', 'bad') : '-')]), x, t, w, { right: [1, 2, 3], tone: { 3: 1 } }) },
    ]);
    insightsFor(['cost']);
  }

  /* ---------- risks, issues and changes ---------- */
  if (has('risks') || has('changes')) {
    newPage();
    h2(has('changes') ? 'Risks, issues and changes' : 'Risks and issues', n++, 40);
    if (has('risks')) {
      if (risks.scopeNote) note(risks.scopeNote);
      await tiles(risks.kpis, risks.kpis.length);
      const top = risks.top.slice(0, 6);
      await cards([
        { title: 'Open risks by probability and impact', w: 1, est: 70, draw: async (x, t, w) => svgAt(risks.grid, x + (w - Math.min(w, 70)) / 2, t, Math.min(w, 70)) },
        { title: 'Top risks', w: 1.25, est: 22 + Math.max(1, top.length) * 8, draw: async (x, t, w) => (top.length ? cardTable(['Risk', 'Owner', 'Rating'].concat(R.noCost ? [] : ['Exp. cost']), top.map((r) => [r.id + ' ' + r.desc + (r.resp ? '' : ' (no response)'), r.owner, T(r.rating + (r.score ? ' ' + r.score : ''), r.rating === 'High' ? 'bad' : r.rating === 'Medium' ? 'warn' : '')].concat(R.noCost ? [] : [r.exposure == null ? '-' : money(r.exposure)])), x, t, w, { right: [3], tone: { 2: 1 }, widths: { 1: 20, 2: 15, 3: 15 } }) : textAt('There are no open risks.', x, t, w, 8, 'normal', MUTED)) },
      ]);
    }
    const wait = has('changes') ? changes.awaiting.concat(changes.approved) : [];
    const raidL = has('risks') ? risks.issues.concat(risks.overdue.filter((r) => r.type !== 'Issue')).slice(0, 6) : [];
    await cards([
      has('changes') && { title: 'Change requests', sub: wait.length ? plural(wait.length, 'request') + ' waiting for a decision or implementation' : 'None waiting', w: 1, est: 22 + Math.max(1, wait.length) * 6, draw: async (x, t, w) => (wait.length ? cardTable(['Request', 'Status'].concat(R.noCost ? [] : ['Cost']).concat(['Days']), wait.map((c) => [c.code + ' ' + c.title, T(c.status, c.status === 'Approved' ? 'good' : 'warn')].concat(R.noCost ? [] : [money(c.cost)]).concat([String(c.days)])), x, t, w, { right: R.noCost ? [2] : [2, 3], tone: { 1: 1 } }) : textAt(changes.total + ' change requests in total.', x, t, w, 8, 'normal', MUTED)) },
      has('risks') && { title: 'Open issues and overdue RAID items', w: 1, est: 22 + Math.max(1, raidL.length) * 6, draw: async (x, t, w) => (raidL.length ? cardTable(['Item', 'Owner', 'Due'], raidL.map((r) => [r.id + ' ' + r.desc, r.owner, T(due(r.due), r.overdue ? 'bad' : '')]), x, t, w, { tone: { 2: 1 }, widths: { 1: 22, 2: 16 } }) : textAt('No open issues and nothing overdue.', x, t, w, 8, 'normal', MUTED)) },
    ]);
    insightsFor(['risks']);
  }

  /* ---------- detail tables (the full lists, as before) ---------- */
  newPage();
  h2('Detail tables', n++, 30);
  note('The full lists behind the dashboard pages.');
  if (has('schedule')) {
    if (sc.forecast.length) { h3('Forecast finish'); kpis(sc.forecast, 4); }
    h3(R.scope === 'sprint' ? 'Sprint status' : 'Sprints');
    table(['Sprint', 'Dates', 'Status', 'Planned', 'Earned'].concat(R.noCost ? [] : ['SPI']).concat(['Hours done']), sc.sprints.map((s) => [s.name + (s.inPlan ? '' : ' (outside baseline)'), due(s.start) + ' - ' + due(s.end), T(s.status, s.cls), pc(s.plannedPct, 0), pc(s.earnedPct, 0)].concat(R.noCost ? [] : [s.spi == null ? '-' : s.spi.toFixed(2)]).concat([hrsf(s.doneH) + ' / ' + hrsf(s.plannedH)])), { right: R.noCost ? [3, 4, 5] : [3, 4, 5, 6], tone: { 2: 1 } });
    if (sc.milestones.length) { h3('Milestones'); table(['Milestone', 'Sprint', 'Date', 'State'], sc.milestones.map((m) => [m.code + ' ' + m.name, m.sprint, fdate(m.date), T(m.state, m.cls)]), { tone: { 3: 1 } }); }
    if (sc.critical && sc.critical.n > 0) note('Critical path: ' + sc.critical.n + ' work item' + (sc.critical.n === 1 ? '' : 's') + (sc.critical.end ? ', ending ' + fdate(sc.critical.end) : '') + '.');
  }
  if (has('cost') && cost) {
    if (cost.eac.length) { h3('Forecast cost at completion'); table(['If...', 'Formula', 'Forecast', 'Against budget'], cost.eac.map((e) => [e.name, e.f, money(e.v), T(e.vac >= 0 ? money(e.vac) + ' under' : money(-e.vac) + ' over', e.vac >= 0 ? 'good' : 'bad')]), { right: [2, 3], tone: { 3: 1 } }); }
    if (cost.reserve) {
      const r = cost.reserve;
      h3('Reserves and pending changes');
      kpis([{ l: 'Contingency reserve', v: money(r.contingency), s: 'inside the budget, for known risks' }, { l: 'Management reserve', v: money(r.management), s: 'held outside the budget' }, { l: 'Total with reserves', v: money(r.total), s: r.locked ? 'baseline ' + r.version : 'no baseline yet' }, { l: 'Pending change requests', v: String(r.pendingN), s: r.pendingN ? '+' + money(r.pendingCost) + ' / ' + r.pendingDays + ' days' : 'none waiting', cls: r.pendingN ? 'warn' : '' }], 4);
    }
    if (cost.elements.length > 8) { h3('Cost by element'); table(['Cost element', 'Planned', 'Actual'], cost.elements.map((e) => [e.name, e.planned == null ? '-' : money(e.planned), money(e.actual)]), { right: [1, 2] }); }
    if (cost.spends && cost.spends.length) { h3('Largest cost entries'); table(['Date', 'Element', 'Description', 'Amount'], cost.spends.map((e) => [due(e.date), e.element, e.desc, money(e.amount)]), { right: [3] }); }
  }
  if (has('work') && work.sprints.length) {
    h3('Work items by sprint');
    table(['Sprint', 'Items done', 'Hours done', 'Hours planned'], work.sprints.map((s) => [s.name, s.done + ' of ' + s.n, hrsf(s.hDone), hrsf(s.hPlanned)]), { right: [1, 2, 3] });
    if (work.byStatus.length) note(work.byStatus.map((s) => s.label + ' ' + s.n).join('   |   '));
    if (work.backlog) note('Backlog (not yet planned): ' + work.backlog.n + ' work item' + (work.backlog.n === 1 ? '' : 's') + ', ' + hrsf(work.backlog.hours) + ' h.');
  }
  if (has('pending')) {
    const tw = { 1: 21, 2: 25, 3: 19, 4: 14, 5: 14, 6: 14 };
    const rowsOf = (l) => l.map((r) => [r.code + ' ' + r.name, r.sprint, r.who, r.status, due(r.due), r.days == null ? '-' : String(r.days), r.hours ? hrsf(r.hours) : '-']);
    h3('Overdue work items');
    if (pe.late.length) { table(['Work item', 'Sprint', 'Assigned to', 'Status', 'Due', 'Days late', 'Hours'], rowsOf(pe.late), { right: [5, 6], widths: tw }); if (pe.moreLate) note('...and ' + pe.moreLate + ' more overdue items.'); } else note('Nothing is overdue.');
    h3('Due in the next 7 days');
    if (pe.soon.length) { table(['Work item', 'Sprint', 'Assigned to', 'Status', 'Due', 'In days', 'Hours'], rowsOf(pe.soon), { right: [5, 6], widths: tw }); if (pe.moreSoon) note('...and ' + pe.moreSoon + ' more.'); } else note('Nothing falls due in the next 7 days.');
    if (pe.blocked.length) { h3('Blocked by a dependency'); table(['Work item', 'Sprint'], pe.blocked.map((b) => [b.code + ' ' + b.name, b.sprint]), { widths: { 1: 40 } }); }
    if (pe.noDue.length) { h3('Open items with no due date'); table(['Work item', 'Sprint', 'Assigned to', 'Status', 'Due', 'In days', 'Hours'], rowsOf(pe.noDue), { right: [5, 6], widths: tw }); if (pe.moreNoDue) note('...and ' + pe.moreNoDue + ' more.'); }
  }
  if (has('team') && team.rows.length) {
    h3('Team workload');
    note('Work items in this report, by assignee. The hours of a shared item are split equally.');
    table(['Person', 'Open items', 'Overdue', 'Open hours', 'Done items', 'Done hours'], team.rows.map((p) => [p.name, p.open, p.late ? T(String(p.late), 'bad') : '0', hrsf(p.openH), p.done, hrsf(p.doneH)]), { right: [1, 2, 3, 4, 5], tone: { 2: 1 } });
  }
  if (has('risks')) {
    const rr = (r) => [r.id, r.desc, r.owner, T(r.rating + (r.score ? ' (' + r.score + ')' : ''), r.rating === 'High' ? 'bad' : r.rating === 'Medium' ? 'warn' : 'neutral')].concat(R.noCost ? [] : [r.exposure == null ? '-' : money(r.exposure)]).concat([r.resp || 'none recorded']);
    if (risks.top.length > 6) { h3('Top risks'); table(['Item', 'Description', 'Owner', 'Rating'].concat(R.noCost ? [] : ['Expected cost']).concat(['Response']), risks.top.map(rr), { right: R.noCost ? [] : [4], widths: { 0: 12, 2: 22, 3: 20 }, tone: { 3: 1 } }); }
    h3('RAID log summary');
    table(['Type', 'Open', 'Overdue', 'Closed'], risks.mix.map((m) => [m.type, m.open, m.overdue, m.closed]), { right: [1, 2, 3] });
    if (risks.addedInPeriod != null) note(risks.addedInPeriod + ' RAID item' + (risks.addedInPeriod === 1 ? '' : 's') + ' added in this period (Activity log, kept since ' + fdate(risks.logSince) + ').');
    const oi = (r) => [r.id, r.desc, r.owner, r.status + (r.overdue ? ' (overdue)' : ''), due(r.due)];
    if (risks.overdue.length) { h3('Overdue RAID items'); table(['Item', 'Description', 'Owner', 'Status', 'Due'], risks.overdue.map(oi), { widths: { 0: 12, 2: 24, 3: 30, 4: 16 } }); }
  }
  if (has('changes')) {
    h3('Change requests');
    para(changes.total + ' change request' + (changes.total === 1 ? '' : 's') + ' in total' + (changes.baseline ? '; current baseline ' + changes.baseline : '; no baseline recorded yet') + '.', { size: 9 });
    if (changes.mix.length) note(changes.mix.map((m) => m.status + ' ' + m.n).join('   |   '));
    if (changes.implementedInPeriod.length) { h3('Implemented in this period'); table(['Request'].concat(R.noCost ? [] : ['Cost']).concat(['Days']), changes.implementedInPeriod.map((c) => [c.code + ' ' + c.title].concat(R.noCost ? [] : [money(c.cost)]).concat([c.days])), { right: R.noCost ? [1] : [1, 2] }); }
  }

  /* ---------- how the figures are calculated ---------- */
  if (has('appendix')) {
    h2('How the figures are calculated', n++);
    if (R.calc.length) table(['Figure', 'How it is worked out', 'Value'], R.calc.map((c) => [c.label, c.how, c.value]), { right: [2], widths: { 0: 42, 2: 28 } });
    note('- Burn-up: planned hours pile up to each sprint’s end; done hours are the hours of finished work items by their completion date.');
    note('- The written insights are fixed rules over these figures. They do not use AI.');
    R.notes_scope.forEach((t) => note('- ' + t));
  }

  /* ---------- page headers and footers ---------- */
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.2);
    if (p > 1) { font(7.5, 'normal', MUTED); doc.text(clean(R.project), M, 10); doc.text(clean(R.scopeLabel), PW - M, 10, { align: 'right' }); doc.line(M, 12, PW - M, 12); }
    doc.line(M, PH - 12, PW - M, PH - 12);
    font(7.5, 'normal', MUTED); doc.text('Figures as of ' + clean(R.asOfLabel), M, PH - 8); doc.text('Page ' + p + ' of ' + total, PW - M, PH - 8, { align: 'right' });
  }
  return doc;
}

export const reportFilename = (R, ext) => {
  const slug = (s) => String(s || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 40) || 'report';
  const part = R.scope === 'sprint' ? R.scopeLabel.replace(/^Sprint:\s*/, '') : R.scope === 'custom' ? R.from + '-to-' + R.to : 'project';
  return slug(R.project) + '-' + slug(part) + '-report-' + R.asOf + '.' + ext;
};
