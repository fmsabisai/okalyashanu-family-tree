/* Family tree PDFs, made in the browser with jsPDF (loaded only when someone asks for a PDF).
   - Whole tree: a register of every family (each parent with their immediate children), generation by
     generation, as many pages as it takes, with an index of every name at the end.
   - Branch: one person on top, their children listed underneath in colourful cards.
   Both come in A4 or A3 and carry the family logo and the app's own brand style (theme.style:
   'zebra' = ink and ivory stripes under a sunset; 'millet' = blue-violet-magenta with millet gold).
   This file is shared by the Aatundu and Okalyashanu apps; the look comes from the theme they pass. */

const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js';
let jsPdfLoading = null;
function loadJsPdf() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return jsPdfLoading ||= new Promise((ok, bad) => {
    const s = document.createElement('script'); s.src = JSPDF_URL; s.async = true;
    s.onload = () => window.jspdf?.jsPDF ? ok(window.jspdf.jsPDF) : bad(new Error('The PDF tool did not load.'));
    s.onerror = () => { jsPdfLoading = null; s.remove(); bad(new Error('Could not load the PDF tool. Check your internet connection and try again.')); };
    document.head.appendChild(s);
  });
}

/* ---------- colours & text ---------- */
const rgb = h => { h = String(h).replace('#', ''); if (h.length === 3) h = [...h].map(c => c + c).join(''); const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const hex = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return hex(A.map((v, i) => v + (B[i] - v) * t)); };
const tint = (c, t) => mix(c, '#ffffff', t);
function gradAt(stops, t) {
  if (stops.length === 1) return stops[0];
  const f = Math.max(0, Math.min(1, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f));
  return mix(stops[i], stops[i + 1], f - i);
}
// The PDF's built-in Helvetica covers Western European letters only: map typographic marks, strip what it cannot show.
const MARKS = { '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u2022': '-', '\u00A0': ' ', '\u203A': '>', '\u2020': '+' };
function T(s) {
  return String(s ?? '').replace(/[\u2018\u2019\u201C\u201D\u2013\u2014\u2026\u2022\u00A0\u203A\u2020]/g, c => MARKS[c]).normalize('NFC')
    .replace(/[^\x20-\x7E\u00A1-\u00FF]/g, c => { const d = c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return /^[\x20-\x7E\u00A1-\u00FF]+$/.test(d) ? d : ''; })
    .replace(/\s+/g, ' ').trim();
}
const PLURALS = { child: 'children', family: 'families', person: 'people', grandchild: 'grandchildren' };
const plural = (n, w) => `${n} ${n === 1 ? w : (PLURALS[w] || w + 's')}`;
const slugify = s => T(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'family';

/* ---------- page set-up ---------- */
function makeCtx(jsPDF, o) {
  const doc = new jsPDF({ unit: 'mm', format: o.size, orientation: 'portrait', compress: true });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const k = o.size === 'a3' ? 1.25 : 1, M = 14 * k;
  const ctx = { doc, W, H, k, M, o, th: o.theme, d: o.data, y: 0, top: 0, bottom: H - 17 * k, title: '' };
  ctx.gen = g => o.theme.genColors[((g % o.theme.genColors.length) + o.theme.genColors.length) % o.theme.genColors.length];
  ctx.font = (sz, st = 'normal', col) => { doc.setFont('helvetica', st); doc.setFontSize(sz * k); if (col) doc.setTextColor(col); };
  ctx.tw = s => doc.getTextWidth(s);
  ctx.fit = (s, w) => { s = T(s); if (doc.getTextWidth(s) <= w) return s; while (s.length > 1 && doc.getTextWidth(s + '...') > w) s = s.slice(0, -1); return s.trimEnd() + '...'; };
  ctx.lines = (s, w, max = 99) => { const L = doc.splitTextToSize(T(s), w); if (L.length <= max) return L; const out = L.slice(0, max); out[max - 1] = ctx.fit(out[max - 1] + ' ...', w); return out; };
  ctx.page = () => doc.internal.getCurrentPageInfo().pageNumber;
  ctx.need = h => { if (ctx.y + h > ctx.bottom && ctx.y > ctx.top + 0.1) { newPage(ctx); return true; } return false; };
  if (o.logo) doc.addImage(o.logo, 'PNG', -100, -100, 1, 1, 'logo');   // register once, reuse by alias
  return ctx;
}
const logoAt = (ctx, x, y, s) => { if (ctx.o.logo) ctx.doc.addImage(ctx.o.logo, 'PNG', x, y, s, s, 'logo'); };
function clipTo(doc, x, y, w, h, r, draw) {
  doc.saveGraphicsState();
  if (r) doc.roundedRect(x, y, w, h, r, r, null); else doc.rect(x, y, w, h, null);
  doc.clip(); doc.discardPath(); draw(); doc.restoreGraphicsState();
}
function gradRect(doc, x, y, w, h, stops) {
  const n = Math.max(12, Math.ceil(w / 1.2)), sw = w / n;
  for (let i = 0; i < n; i++) { doc.setFillColor(gradAt(stops, i / (n - 1))); doc.rect(x + i * sw, y, sw + .25, h, 'F'); }
}
// slanted, gently curved zebra stripes across a box
function zebraStripes(doc, x, y, w, h, color, step, sw) {
  doc.setFillColor(color);
  for (let sx = x - h; sx < x + w + h; sx += step) {
    doc.lines([[h * .3, -h * .4, h * .2, -h * .7, h * .55, -h], [sw, 0], [-h * .35, h * .3, -h * .25, h * .6, -h * .55, h]], sx, y + h, [1, 1], 'F', true);
  }
}
// a small upright pearl-millet head: golden grain on a stalk
function milletHead(doc, cx, base, hgt, wid, th) {
  doc.setDrawColor('#5f9b2c'); doc.setLineWidth(wid * .16); doc.line(cx, base, cx, base - hgt * .45);
  doc.setFillColor(th.gold); doc.roundedRect(cx - wid / 2, base - hgt, wid, hgt * .6, wid / 2, wid / 2, 'F');
  doc.setFillColor(th.grain);
  const r = wid * .12;
  for (let yy = base - hgt + wid * .35, row = 0; yy < base - hgt * .45 - r; yy += r * 2.3, row++)
    for (let xx = cx - wid / 2 + wid * .28 + (row % 2) * r * 1.1; xx < cx + wid / 2 - r; xx += r * 2.4) doc.circle(xx, yy, r, 'F');
}
// the brand's decoration in a coloured box (card headers, hero)
function ornament(ctx, x, y, w, h, col) {
  const { doc, th, k } = ctx;
  if (th.style === 'zebra') clipTo(doc, x, y, w, h, 0, () => zebraStripes(doc, x, y, w, h, mix(col, '#ffffff', .13), 7 * k, 2.6 * k));
  else {
    doc.setFillColor(mix(col, th.gold, .35));
    for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) { const cx = x + w - 3 * k - i * 3.2 * k - (j % 2) * 1.6 * k, cy = y + h * (.25 + j * .25); if (cx > x + 1) doc.circle(cx, cy, .55 * k * (1 - i / 12), 'F'); }
  }
}
// the brand band across a page (cover = tall)
function band(ctx, x, y, w, h, tall) {
  const { doc, th, k } = ctx;
  if (th.style === 'zebra') {
    doc.setFillColor(th.ink); doc.rect(x, y, w, h, 'F');
    if (tall) clipTo(doc, x, y, w, h, 0, () => { const cx = x + w - 34 * k, cy = y + h * .78; doc.setFillColor('#7a3410'); doc.circle(cx, cy, 21 * k, 'F'); doc.setFillColor(th.gold); doc.circle(cx, cy, 17 * k, 'F'); doc.setFillColor(th.sun); doc.circle(cx, cy, 12 * k, 'F'); });
    clipTo(doc, x, y, w, h, 0, () => zebraStripes(doc, x, y, w, h, mix(th.ink, th.ivory, tall ? .16 : .12), 9 * k, 3.2 * k));
    gradRect(doc, x, y + h, w, 1.5 * k, [th.accent, th.gold, th.sun, th.gold, th.accent]);
  } else {
    gradRect(doc, x, y, w, h, th.gradient);
    if (tall) { const bx = x + w - 20 * k; [[-14, 30, 7], [0, 38, 8], [14, 30, 7]].forEach(([dx, hh, ww]) => milletHead(doc, bx + dx * k, y + h - 4 * k, hh * k, ww * k, th)); }
    gradRect(doc, x, y + h, w, 1.3 * k, [th.gold, th.grain, th.gold]);
  }
}
function cover(ctx, title, sub) {
  const { doc, W, k, M, th, o } = ctx, h = 50 * k;
  band(ctx, 0, 0, W, h, true);
  const ls = 30 * k, ly = (h - ls) / 2;
  doc.setFillColor('#ffffff'); doc.roundedRect(M - 1.2 * k, ly - 1.2 * k, ls + 2.4 * k, ls + 2.4 * k, 6 * k, 6 * k, 'F');
  logoAt(ctx, M, ly, ls);
  const tx = M + ls + 8 * k, tw = W - tx - 46 * k;
  let y = 13 * k;
  ctx.font(7.5, 'bold', th.kicker); doc.setCharSpace(.9 * k); doc.text(T(o.brand.kicker).toUpperCase(), tx, y); doc.setCharSpace(0);
  ctx.font(22, 'bold', '#ffffff'); const fam = ctx.lines(o.brand.family, tw, 2); y += 8.5 * k; doc.text(fam, tx, y); y += (fam.length - 1) * 8.5 * k;
  if (o.brand.slogan) { ctx.font(10, 'italic', tint(th.kicker, .45)); y += 6 * k; doc.text(ctx.fit(`"${o.brand.slogan}"`, tw), tx, y); }
  ctx.font(12, 'bold', th.kicker); y += 7.5 * k; doc.text(ctx.fit(title, tw), tx, y);
  if (sub) { ctx.font(8.5, 'normal', '#ffffff'); y += 5 * k; doc.text(ctx.fit(sub, tw), tx, y); }
  ctx.top = 14 * k + 1.3 * k + 8 * k;
  ctx.y = h + 10 * k;
}
function runningHeader(ctx) {
  const { doc, W, k, M, o } = ctx, h = 14 * k;
  band(ctx, 0, 0, W, h, false);
  const ls = 9.5 * k; doc.setFillColor('#ffffff'); doc.roundedRect(M - .7 * k, (h - ls) / 2 - .7 * k, ls + 1.4 * k, ls + 1.4 * k, 2.6 * k, 2.6 * k, 'F');
  logoAt(ctx, M, (h - ls) / 2, ls);
  ctx.font(11, 'bold', '#ffffff'); const nm = ctx.fit(o.brand.family, W / 2 - M - ls); doc.text(nm, M + ls + 4 * k, h / 2 + 1.5 * k);
  ctx.font(8.5, 'normal', '#ffffff'); doc.text(ctx.fit(ctx.title, W / 2 - M), W - M, h / 2 + 1.3 * k, { align: 'right' });
  ctx.top = h + 1.3 * k + 8 * k;
}
function newPage(ctx) { ctx.doc.addPage(); runningHeader(ctx); ctx.y = ctx.top; }
function footers(ctx) {
  const { doc, W, H, k, M, th, o } = ctx, n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    const fy = H - 9 * k;
    doc.setDrawColor(th.line); doc.setLineWidth(.3); doc.line(M, fy - 4.5 * k, W - M, fy - 4.5 * k);
    ctx.font(7.5, 'normal', th.muted);
    doc.text(ctx.fit(`${o.brand.family} - ${ctx.title}`, W / 2 - M - 20 * k), M, fy);
    doc.text(T(o.theme.site), W / 2, fy, { align: 'center' });
    doc.text(`Page ${i} of ${n}`, W - M, fy, { align: 'right' });
    const sh = 2.6 * k;
    if (th.style === 'zebra') { doc.setFillColor(th.ink); doc.rect(0, H - sh, W, sh, 'F'); clipTo(doc, 0, H - sh, W, sh, 0, () => zebraStripes(doc, 0, H - sh, W, sh, th.ivory, 5 * k, 1.6 * k)); }
    else gradRect(doc, 0, H - sh, W, sh, th.gradient);
  }
}
function cross(doc, x, y, s, col) {   // a small memorial cross; (x, y) = text baseline start
  doc.setFillColor(col); const w = s * .22;
  doc.rect(x + s * .39, y - s * 1.0, w, s * 1.05, 'F'); doc.rect(x + s * .12, y - s * .72, s * .76, w, 'F');
}
function heading(ctx, text, sub) {
  const { doc, k, M, W, th } = ctx;
  ctx.font(15, 'bold', th.ink); doc.text(T(text), M, ctx.y);
  const bw = Math.min(46 * k, ctx.tw(T(text)));
  if (th.style === 'zebra') { doc.setFillColor(th.ink); doc.rect(M, ctx.y + 2 * k, bw, 2 * k, 'F'); clipTo(doc, M, ctx.y + 2 * k, bw, 2 * k, 0, () => zebraStripes(doc, M, ctx.y + 2 * k, bw, 2 * k, th.gold, 4 * k, 1.4 * k)); }
  else gradRect(doc, M, ctx.y + 2 * k, bw, 1.4 * k, th.gradient);
  ctx.y += 8 * k;
  if (sub) { ctx.font(8.5, 'normal', th.muted); const L = ctx.lines(sub, W - 2 * M); doc.text(L, M, ctx.y); ctx.y += L.length * 4 * k + 3 * k; }
}

/* ---------- the whole tree ---------- */
function families(d) {
  const fams = [], no = new Map(), q = d.rootId ? [d.rootId] : [];
  while (q.length) { const id = q.shift(), kids = d.kids(id); if (kids.length) { fams.push(id); no.set(id, fams.length); } q.push(...kids); }
  return { fams, no };
}
function renderTree(jsPDF, o, refs) {
  const ctx = makeCtx(jsPDF, o), { doc, W, k, M, d, th } = ctx;
  const { fams, no } = families(d), rec = { fam: new Map(), person: new Map() };
  const all = [...d.persons.values()], gens = Math.max(0, ...[...d.depth.values()]) + 1, memory = all.filter(p => p.deceased).length;
  ctx.title = 'The whole family tree';
  cover(ctx, 'The whole family tree', `${o.when} - ${plural(all.length, 'person')} - ${plural(gens, 'generation')} - ${plural(fams.length, 'family')}`);

  // totals
  const tiles = [[all.length, 'People in the tree'], [gens, 'Generations'], [fams.length, 'Families'], [memory, 'Remembered in memory']];
  const gap = 4 * k, tw = (W - 2 * M - gap * 3) / 4, thh = 19 * k;
  tiles.forEach(([v, l], i) => {
    const x = M + i * (tw + gap), c = ctx.gen(i);
    doc.setFillColor(tint(c, .88)); doc.roundedRect(x, ctx.y, tw, thh, 3 * k, 3 * k, 'F');
    doc.setFillColor(c); doc.roundedRect(x, ctx.y, 2 * k, thh, 1 * k, 1 * k, 'F');
    ctx.font(19, 'bold', c); doc.text(String(v), x + 5 * k, ctx.y + 10 * k);
    ctx.font(7.5, 'normal', th.ink); doc.text(ctx.fit(l, tw - 7 * k), x + 5 * k, ctx.y + 15.3 * k);
  });
  ctx.y += thh + 8 * k;
  // how to read
  doc.setFillColor(th.soft); const hw = W - 2 * M;
  ctx.font(8.5, 'normal');
  const how = ctx.lines('Every card is one family: a parent with their children, in birth order where it is known. The families follow one another generation by generation, starting with the first known ancestor. A coloured tag such as "F12 p.4" beside a child means that child has a family card of their own: card 12, on page 4. A small cross marks a relative who has passed away. Every name is listed from A to Z in the index at the end.', hw - 10 * k);
  const hh = 9 * k + how.length * 4 * k;
  doc.roundedRect(M, ctx.y, hw, hh, 3 * k, 3 * k, 'F');
  ctx.font(9.5, 'bold', th.accent); doc.text('How to read this family register', M + 5 * k, ctx.y + 6.5 * k);
  ctx.font(8.5, 'normal', th.ink); doc.text(how, M + 5 * k, ctx.y + 11.5 * k);
  ctx.y += hh + 9 * k;

  if (d.rootId) rec.person.set(d.rootId, 1);
  const perGen = new Map(); for (const id of fams) { const g = d.depth.get(id) || 0; perGen.set(g, (perGen.get(g) || 0) + 1); }
  const peopleGen = new Map(); for (const p of all) { const g = d.depth.get(p.id) || 0; peopleGen.set(g, (peopleGen.get(g) || 0) + 1); }
  const cols = o.size === 'a3' ? 4 : 3, headH = 13.5 * k, rowH = 6.3 * k, padT = 2.6 * k, padB = 2.4 * k, genH = 12 * k;
  let curGen = -1;
  if (!fams.length && d.rootId) { ctx.font(10, 'normal', th.muted); doc.text(`Only ${T(d.persons.get(d.rootId).name)} is in the tree so far.`, M, ctx.y); }
  for (const id of fams) {
    const g = d.depth.get(id) || 0, kids = d.kids(id), rows = Math.ceil(kids.length / cols);
    if (g !== curGen) {
      ctx.need(genH + headH + padT + padB + Math.min(rows, 2) * rowH);
      curGen = g; const c = ctx.gen(g);
      ctx.font(9, 'bold'); const lab = `GENERATION ${g + 1}`, lw = ctx.tw(lab) + 8 * k;
      doc.setFillColor(c); doc.roundedRect(M, ctx.y, lw, 7.4 * k, 3.7 * k, 3.7 * k, 'F');
      doc.setTextColor('#ffffff'); doc.text(lab, M + 4 * k, ctx.y + 5.1 * k);
      ctx.font(8.5, 'normal', th.muted); const s = `${plural(perGen.get(g) || 0, 'family')} - ${plural(peopleGen.get(g) || 0, 'person')} in this generation`;
      doc.text(s, M + lw + 3 * k, ctx.y + 5.1 * k);
      const ex = M + lw + 6 * k + ctx.tw(s); doc.setDrawColor(tint(c, .55)); doc.setLineWidth(.4 * k); if (ex < W - M) doc.line(ex, ctx.y + 3.7 * k, W - M, ctx.y + 3.7 * k);
      ctx.y += genH;
    }
    familyCard(ctx, id, kids, { no, refs, rec, cols, headH, rowH, padT, padB });
  }
  nameIndex(ctx, all, no, rec);
  footers(ctx);
  return { doc, rec };
}
function familyCard(ctx, id, kids, { no, refs, rec, cols, headH, rowH, padT, padB }) {
  const { doc, W, k, M, d, th, o } = ctx;
  const p = d.persons.get(id), g = d.depth.get(id) || 0, col = ctx.gen(g), kc = ctx.gen(g + 1);
  const x0 = M, w = W - 2 * M, colW = (w - 8 * k) / cols, rows = Math.ceil(kids.length / cols);
  let r0 = 0;
  while (r0 < rows) {
    const room = Math.floor((ctx.bottom - ctx.y - headH - padT - padB) / rowH);
    if (room < Math.min(rows - r0, 2) && ctx.y > ctx.top + .1) { newPage(ctx); continue; }
    const fit = Math.max(1, Math.min(room, rows - r0)), cardH = headH + padT + fit * rowH + padB, y = ctx.y, pg = ctx.page();
    if (!rec.fam.has(id)) rec.fam.set(id, pg);
    doc.setFillColor(tint(col, .94)); doc.setDrawColor(tint(col, .65)); doc.setLineWidth(.25);
    doc.roundedRect(x0, y, w, cardH, 2.4 * k, 2.4 * k, 'FD');
    doc.setFillColor(col); doc.roundedRect(x0, y, w, headH, 2.4 * k, 2.4 * k, 'F'); doc.rect(x0, y + headH - 3 * k, w, 3 * k, 'F');
    ornament(ctx, x0 + w - 60 * k, y, 60 * k, headH, col);
    // family number
    const bx = x0 + 7.5 * k, by = y + headH / 2, num = String(no.get(id));
    doc.setFillColor('#ffffff'); doc.circle(bx, by, 4.6 * k, 'F');
    ctx.font(num.length > 3 ? 6.5 : num.length > 2 ? 7.5 : 9, 'bold', col); doc.text(num, bx, by + 1.15 * k, { align: 'center' });
    // name
    let nx = bx + 7.5 * k;
    if (p.deceased) { cross(doc, nx, y + 6.3 * k, 3.3 * k, '#ffffff'); nx += 3.8 * k; }
    ctx.font(7.5, 'bold'); const right = r0 ? '(continued)' : plural(kids.length, 'child'), rw = ctx.tw(right);
    ctx.font(11.5, 'bold', '#ffffff'); doc.text(ctx.fit(p.name, x0 + w - nx - rw - 10 * k), nx, y + 6.3 * k);
    ctx.font(7.5, 'bold', '#ffffff'); doc.text(right, x0 + w - 4 * k, y + 6.1 * k, { align: 'right' });
    // details line
    const par = d.persons.get(p.parentId), bits = [`Family F${no.get(id)}`, `Generation ${g + 1}`];
    if (par) bits.push(`child of ${T(par.name)}${no.has(par.id) ? ` (F${no.get(par.id)}${refs?.fam.get(par.id) ? ', p.' + refs.fam.get(par.id) : ''})` : ''}`);
    else bits.push('first known ancestor');
    if (p.married) bits.push(p.spouse ? `married to ${T(p.spouse)}` : 'married');
    if (p.deceased) bits.push(`in loving memory${p.deathDate ? ', died ' + String(p.deathDate).slice(0, 4) : ''}`);
    ctx.font(7.5, 'normal', tint(col, .82)); doc.text(ctx.fit(bits.join('  -  '), w - (nx - x0) - 4 * k), bx + 7.5 * k, y + 10.9 * k);
    // children
    for (let r = 0; r < fit; r++) for (let c = 0; c < cols; c++) {
      const idx = (r0 + r) * cols + c; if (idx >= kids.length) break;
      const cid = kids[idx], cp = d.persons.get(cid), cx = x0 + 4 * k + c * colW, cy = y + headH + padT + r * rowH, base = cy + rowH * .68;
      rec.person.set(cid, pg);
      ctx.font(7.5, 'bold', kc); doc.text(`${idx + 1}.`, cx, base);
      let tx = cx + 5.6 * k, avail = colW - 6.6 * k;
      if (no.has(cid)) {
        const lab = `F${no.get(cid)}${refs?.fam.get(cid) ? ' p.' + refs.fam.get(cid) : ''}`;
        ctx.font(6.5, 'bold'); const cw = ctx.tw(lab) + 3 * k, chx = cx + colW - 2.5 * k - cw;
        doc.setFillColor(kc); doc.roundedRect(chx, cy + rowH * .17, cw, rowH * .66, 1.4 * k, 1.4 * k, 'F');
        doc.setTextColor('#ffffff'); doc.text(lab, chx + 1.5 * k, base - .2 * k); avail -= cw + 1.5 * k;
      }
      if (cp.deceased) { cross(doc, tx, base, 2.7 * k, th.muted); tx += 3.2 * k; avail -= 3.2 * k; }
      ctx.font(9, no.has(cid) ? 'bold' : 'normal', cp.deceased ? th.muted : th.ink); doc.text(ctx.fit(cp.name, avail), tx, base);
    }
    ctx.y += cardH + 4 * k; r0 += fit;
  }
}
function nameIndex(ctx, all, no, rec) {
  const { doc, W, k, M, d, th, o } = ctx;
  ctx.y += 4 * k; ctx.need(40 * k);
  heading(ctx, 'Index of names', `${all.length} names from A to Z. "p." is the page of the family card where the person is listed as a child; "F" is their own family card, if they have children recorded.`);
  const items = all.map(p => ({ p, n: T(p.name) || '?' })).sort((a, b) => a.n.localeCompare(b.n, undefined, { sensitivity: 'base' }));
  const cols = o.size === 'a3' ? 4 : 3, gap = 5 * k, cw = (W - 2 * M - gap * (cols - 1)) / cols, rowH = 5 * k, letH = 7 * k;
  let col = 0, y0 = ctx.y, y = y0, letter = '';
  const advance = h => { if (y + h > ctx.bottom) { col++; y = y0; if (col >= cols) { newPage(ctx); col = 0; y0 = y = ctx.y; } } };
  for (const { p, n } of items) {
    const L = n[0].toUpperCase();
    if (L !== letter) {
      advance(letH + rowH); letter = L; const x = M + col * (cw + gap);
      ctx.font(10, 'bold', th.accent); doc.text(L, x, y + 5 * k);
      doc.setDrawColor(tint(th.accent, .6)); doc.setLineWidth(.3); doc.line(x + 6 * k, y + 3.6 * k, x + cw, y + 3.6 * k);
      y += letH;
    }
    advance(rowH);
    const x = M + col * (cw + gap), g = d.depth.get(p.id) || 0, base = y + rowH * .72;
    doc.setFillColor(ctx.gen(g)); doc.circle(x + 1.3 * k, base - 1.1 * k, 1.1 * k, 'F');
    const ref = [no.has(p.id) ? `F${no.get(p.id)}` : '', rec.person.get(p.id) ? `p.${rec.person.get(p.id)}` : ''].filter(Boolean).join(' ');
    ctx.font(7, 'normal', th.muted); doc.text(ref, x + cw, base, { align: 'right' });
    const rw = ctx.tw(ref) + 2 * k;
    let tx = x + 3.8 * k;
    if (p.deceased) { cross(doc, tx, base, 2.3 * k, th.muted); tx += 2.8 * k; }
    ctx.font(8, 'normal', th.ink); doc.text(ctx.fit(p.name, x + cw - rw - tx), tx, base);
    y += rowH;
  }
  ctx.y = y;
}

/* ---------- one person's branch ---------- */
function renderBranch(jsPDF, o) {
  const ctx = makeCtx(jsPDF, o), { doc, W, k, M, d, th } = ctx;
  const id = o.personId, p = d.persons.get(id), g = d.depth.get(id) || 0, col = ctx.gen(g), kids = d.kids(id);
  const grand = kids.reduce((n, c) => n + d.kids(c).length, 0), desc = (() => { let n = 0; const st = [...kids]; while (st.length) { const c = st.pop(); n++; st.push(...d.kids(c)); } return n; })();
  const first = T(p.name).split(' ')[0] || T(p.name);
  ctx.title = `Family branch of ${T(p.name)}`;
  cover(ctx, `Family branch of ${T(p.name)}`, `${o.when} - ${plural(kids.length, 'child')} - ${plural(grand, 'grandchild')}`);

  // hero: the person on top
  const w = W - 2 * M;
  ctx.font(23, 'bold'); const nameL = ctx.lines(p.name, w - 20 * k, 3);
  const par = d.persons.get(p.parentId);
  const meta = [`Generation ${g + 1}`, plural(kids.length, 'child'), plural(grand, 'grandchild'), `${desc} descendant${desc === 1 ? '' : 's'}`].join('   -   ');
  const extra = [];
  if (par) extra.push(`Child of ${T(par.name)}`); else extra.push('The first known ancestor of the family');
  if (p.married) extra.push(p.spouse ? `Married to ${T(p.spouse)}` : 'Married');
  if (p.deceased) extra.push(['In loving memory', p.deathDate ? 'passed away ' + o.fmtDate(p.deathDate) : '', p.burialPlace ? 'resting at ' + T(p.burialPlace) : ''].filter(Boolean).join(', '));
  ctx.font(9.5, 'normal'); const extraL = extra.flatMap(s => ctx.lines(s, w - 20 * k, 2));
  const heroH = 14 * k + nameL.length * 9 * k + 6 * k + extraL.length * 4.8 * k + 5 * k;
  ctx.need(heroH);
  const hy = ctx.y;
  doc.setFillColor(col); doc.roundedRect(M, hy, w, heroH, 4 * k, 4 * k, 'F');
  clipTo(doc, M, hy, w, heroH, 4 * k, () => { ornament(ctx, M + w * .55, hy, w * .45, heroH, col); doc.setFillColor(th.gold); doc.rect(M, hy + heroH - 1.6 * k, w, 1.6 * k, 'F'); });
  let y = hy + 9 * k;
  ctx.font(8, 'bold', tint(col, .7)); doc.setCharSpace(.8 * k); doc.text(p.deceased ? 'IN LOVING MEMORY OF' : 'FAMILY BRANCH OF', M + 8 * k, y); doc.setCharSpace(0);
  y += 9.5 * k;
  if (p.deceased) cross(doc, M + w - 14 * k, hy + 14 * k, 7 * k, '#ffffff');
  ctx.font(23, 'bold', '#ffffff'); doc.text(nameL, M + 8 * k, y, { lineHeightFactor: 1.12 }); y += (nameL.length - 1) * 9 * k + 7 * k;
  ctx.font(9.5, 'bold', '#ffffff'); doc.text(meta, M + 8 * k, y); y += 5.5 * k;
  ctx.font(9.5, 'normal', tint(col, .85)); extraL.forEach(s => { doc.text(s, M + 8 * k, y); y += 4.8 * k; });
  ctx.y = hy + heroH + 9 * k;

  // line of descent
  const line = []; for (let q = p, n = 0; q && n < 60; q = d.persons.get(q.parentId), n++) line.unshift(q);
  if (line.length > 1) {
    ctx.need(18 * k);
    ctx.font(8, 'bold', th.muted); doc.setCharSpace(.7 * k); doc.text('LINE OF DESCENT, FROM THE FIRST GENERATION', M, ctx.y); doc.setCharSpace(0); ctx.y += 3 * k;
    let x = M; const ch = 6.6 * k;
    line.forEach((q, i) => {
      const gc = ctx.gen(d.depth.get(q.id) || 0); ctx.font(8, i === line.length - 1 ? 'bold' : 'normal');
      const lab = `G${(d.depth.get(q.id) || 0) + 1}  ${ctx.fit(q.name, w * .6)}`, cw = ctx.tw(lab) + 6 * k;
      if (x + cw > W - M) { x = M; ctx.y += ch + 2.2 * k; ctx.need(ch + 2 * k); }
      doc.setFillColor(i === line.length - 1 ? gc : tint(gc, .85)); doc.roundedRect(x, ctx.y, cw, ch, ch / 2, ch / 2, 'F');
      doc.setTextColor(i === line.length - 1 ? '#ffffff' : gc); doc.text(lab, x + 3 * k, ctx.y + ch * .68);
      x += cw;
      if (i < line.length - 1) { ctx.font(9, 'bold', th.muted); if (x + 6 * k > W - M) { x = M; ctx.y += ch + 2.2 * k; } else { doc.text('>', x + 1.7 * k, ctx.y + ch * .7); x += 5.5 * k; } }
    });
    ctx.y += ch + 9 * k;
  }
  // about
  if (p.note && T(p.note)) {
    ctx.font(9, 'normal'); const L = ctx.lines(p.note, w - 10 * k, 10), bh = 11 * k + L.length * 4.3 * k;
    ctx.need(bh);
    doc.setFillColor(th.soft); doc.roundedRect(M, ctx.y, w, bh, 3 * k, 3 * k, 'F');
    ctx.font(9, 'bold', th.accent); doc.text(`About ${first}`, M + 5 * k, ctx.y + 6.5 * k);
    ctx.font(9, 'normal', th.ink); doc.text(L, M + 5 * k, ctx.y + 11.5 * k);
    ctx.y += bh + 9 * k;
  }
  // the children
  ctx.need(30 * k);
  heading(ctx, `Children of ${first} (${kids.length})`, kids.length ? 'In birth order where it is known. Under each child are their own children.' : '');
  if (!kids.length) {
    doc.setFillColor(tint(col, .9)); doc.roundedRect(M, ctx.y, w, 16 * k, 3 * k, 3 * k, 'F');
    ctx.font(10, 'normal', th.ink); doc.text(`No children are recorded for ${T(p.name)} yet. They can be added in the app.`, M + 6 * k, ctx.y + 9.5 * k);
    ctx.y += 22 * k;
  }
  const cols = o.size === 'a3' ? 3 : 2, gap = 5 * k, cw = (w - gap * (cols - 1)) / cols;
  const cards = kids.map((cid, i) => {
    const cp = d.persons.get(cid), cc = th.genColors[(g + 1 + i) % th.genColors.length], gk = d.kids(cid);
    ctx.font(12.5, 'bold'); const nl = ctx.lines(cp.name, cw - 22 * k, 3);
    const info = [];
    let cd = 0; { const st = [...gk]; while (st.length) { const x = st.pop(); cd++; st.push(...d.kids(x)); } }
    info.push(gk.length ? `${plural(gk.length, 'child')}${cd > gk.length ? ' - ' + cd + ' descendants' : ''}` : 'No children recorded yet');
    if (cp.married) info.push(cp.spouse ? `Married to ${T(cp.spouse)}` : 'Married');
    if (cp.deceased) info.push(`In loving memory${cp.deathDate ? ', passed away ' + o.fmtDate(cp.deathDate) : ''}`);
    ctx.font(9, 'normal'); const infoL = info.flatMap(s => ctx.lines(s, cw - 10 * k, 2));
    ctx.font(8.5, 'normal'); const gl = gk.length ? ctx.lines(gk.map(x => T(d.persons.get(x).name)).join('   -   '), cw - 10 * k, 7) : [];
    const topH = 7 * k + nl.length * 5.4 * k, bodyH = 5 * k + infoL.length * 4.5 * k + (gl.length ? 6 * k + gl.length * 4.1 * k : 0) + 2 * k;
    return { cid, cp, cc, nl, infoL, gl, topH, h: topH + bodyH, n: i + 1 };
  });
  for (let i = 0; i < cards.length; i += cols) {
    const row = cards.slice(i, i + cols), rh = Math.max(...row.map(c => c.h)), topH = Math.max(...row.map(c => c.topH));
    ctx.need(rh);
    row.forEach((c, j) => {
      const x = M + j * (cw + gap), y = ctx.y;
      doc.setFillColor(tint(c.cc, .9)); doc.roundedRect(x, y, cw, rh, 3 * k, 3 * k, 'F');
      doc.setFillColor(c.cc); doc.roundedRect(x, y, cw, topH, 3 * k, 3 * k, 'F'); doc.rect(x, y + topH - 3 * k, cw, 3 * k, 'F');
      ornament(ctx, x + cw - 30 * k, y, 30 * k, topH, c.cc);
      const bx = x + 7.5 * k, by = y + 3.5 * k + 4 * k;
      doc.setFillColor('#ffffff'); doc.circle(bx, by, 4.4 * k, 'F');
      ctx.font(c.n > 99 ? 7.5 : 10, 'bold', c.cc); doc.text(String(c.n), bx, by + 1.25 * k, { align: 'center' });
      let nx = bx + 7 * k;
      if (c.cp.deceased) { cross(doc, nx, y + 9.2 * k, 3.5 * k, '#ffffff'); nx += 4.2 * k; }
      ctx.font(12.5, 'bold', '#ffffff'); doc.text(c.nl, nx, y + 9.2 * k, { lineHeightFactor: 1.2 });
      let yy = y + topH + 5.5 * k;
      ctx.font(9, 'normal', th.ink); c.infoL.forEach(s => { doc.text(s, x + 5 * k, yy); yy += 4.5 * k; });
      if (c.gl.length) {
        yy += 1.5 * k; ctx.font(7.5, 'bold', c.cc); doc.setCharSpace(.5 * k); doc.text(`${T(c.cp.name).split(' ')[0].toUpperCase()}'S CHILDREN`, x + 5 * k, yy); doc.setCharSpace(0); yy += 4.6 * k;
        ctx.font(8.5, 'normal', mix(th.ink, c.cc, .25)); doc.text(c.gl, x + 5 * k, yy, { lineHeightFactor: 1.15 });
      }
    });
    ctx.y += rh + gap;
  }
  ctx.y += 4 * k; ctx.need(12 * k);
  ctx.font(8, 'italic', th.muted);
  doc.text(ctx.lines(`Made on ${o.when} from the ${T(o.brand.app)} app (${T(th.site)}). Names are shown as they are recorded in the family tree; please tell the family admin about anything that needs correcting.`, w), M, ctx.y);
  footers(ctx);
  return { doc };
}

/* ---------- everyone in one generation ---------- */
function renderGeneration(jsPDF, o) {
  const ctx = makeCtx(jsPDF, o), { doc, W, k, M, d, th } = ctx, g = o.gen, col = ctx.gen(g), w = W - 2 * M;
  let ids = d.rootId ? [d.rootId] : []; for (let i = 0; i < g; i++) ids = ids.flatMap(id => d.kids(id));
  const groups = new Map(); for (const id of ids) { const pid = d.persons.get(id).parentId || ''; groups.has(pid) ? groups.get(pid).push(id) : groups.set(pid, [id]); }
  const memory = ids.filter(id => d.persons.get(id).deceased).length, withParent = [...groups.keys()].filter(x => d.persons.has(x)).length;
  ctx.title = `Everyone in generation ${g + 1}`;
  cover(ctx, `Generation ${g + 1}`, `${o.when} - ${plural(ids.length, 'person')}${withParent ? ' - ' + plural(withParent, 'family') : ''}${memory ? ` - ${memory} in loving memory` : ''}`);
  heading(ctx, `Everyone in generation ${g + 1} (${ids.length})`, withParent ? 'Brothers and sisters are together under their parent. The line under each parent shows how they descend from the first known ancestor. A small cross marks a relative who has passed away.' : 'The first known ancestor of the family.');
  const cols = o.size === 'a3' ? 3 : 2, colW = (w - 8 * k) / cols, headH = 12.5 * k, rowH = 9.6 * k, pad = 2.6 * k; let n = 0;
  for (const [pid, kids] of groups) {
    const par = d.persons.get(pid), rows = Math.ceil(kids.length / cols), line = []; let q = par && d.persons.get(par.parentId);
    for (let i = 0; q && i < 60; q = d.persons.get(q.parentId), i++) line.push(`child of ${T(q.name)}`);
    const hd = par ? headH : 0;
    for (let r0 = 0; r0 < rows;) {
      const room = Math.floor((ctx.bottom - ctx.y - hd - 2 * pad) / rowH);
      if (room < Math.min(rows - r0, 2) && ctx.y > ctx.top + .1) { newPage(ctx); continue; }
      const fit = Math.max(1, Math.min(room, rows - r0)), h = hd + 2 * pad + fit * rowH, y = ctx.y;
      doc.setFillColor(tint(col, .94)); doc.setDrawColor(tint(col, .65)); doc.setLineWidth(.25); doc.roundedRect(M, y, w, h, 2.4 * k, 2.4 * k, 'FD');
      if (par) {
        doc.setFillColor(col); doc.roundedRect(M, y, w, hd, 2.4 * k, 2.4 * k, 'F'); doc.rect(M, y + hd - 3 * k, w, 3 * k, 'F');
        ornament(ctx, M + w - 60 * k, y, 60 * k, hd, col);
        ctx.font(8, 'bold'); const right = r0 ? '(continued)' : plural(kids.length, 'child'), rw = ctx.tw(right);
        ctx.font(11, 'bold', '#ffffff'); doc.text(ctx.fit(`Children of ${T(par.name)}${par.deceased ? ' (in loving memory)' : ''}`, w - rw - 14 * k), M + 4 * k, y + 5.6 * k);
        ctx.font(8, 'bold', '#ffffff'); doc.text(right, M + w - 4 * k, y + 5.5 * k, { align: 'right' });
        ctx.font(7.5, 'normal', tint(col, .85)); doc.text(ctx.fit(line.length ? `${T(par.name)} is a ${line.join(', ')}` : `${T(par.name)} is the first known ancestor`, w - 8 * k), M + 4 * k, y + 10 * k);
      }
      for (let r = 0; r < fit; r++) for (let c = 0; c < cols; c++) {
        const i = (r0 + r) * cols + c; if (i >= kids.length) break;
        const p = d.persons.get(kids[i]), x = M + 4 * k + c * colW, b = y + hd + pad + r * rowH + 4 * k, nk = d.kids(kids[i]).length;
        ctx.font(8, 'bold', col); doc.text(`${n + i + 1}.`, x, b);
        let tx = x + 8 * k; const end = x + colW - 3 * k;
        if (p.deceased) { cross(doc, tx, b, 3 * k, th.muted); tx += 3.6 * k; }
        let fs = 10; ctx.font(fs, 'bold', p.deceased ? th.muted : th.ink); while (fs > 6.5 && ctx.tw(T(p.name)) > end - tx) ctx.font(fs -= .5, 'bold'); doc.text(ctx.fit(p.name, end - tx), tx, b);
        const sub = [nk ? plural(nk, 'child') : 'No children recorded']; if (p.married) sub.push(p.spouse ? `married to ${T(p.spouse)}` : 'married');
        ctx.font(7.5, 'normal', th.muted); doc.text(ctx.fit(sub.join(' - '), end - x - 8 * k), x + 8 * k, b + 3.7 * k);
      }
      ctx.y += h + 4 * k; r0 += fit;
    }
    n += kids.length;
  }
  footers(ctx);
  return { doc };
}

/* ---------- entry point ---------- */
// o = { kind: 'tree'|'branch'|'generation', size: 'a4'|'a3', personId, gen (from 0), data: { persons, kids(id), depth, rootId }, theme, brand: { family, slogan, kicker, app }, logo, fmtDate }
export async function buildFamilyPdf(o) {
  const jsPDF = await loadJsPdf();
  o.when = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  o.fmtDate = o.fmtDate || (s => s);
  let doc;
  if (o.kind === 'branch') doc = renderBranch(jsPDF, o).doc;
  else if (o.kind === 'generation') doc = renderGeneration(jsPDF, o).doc;
  else { const first = renderTree(jsPDF, o, null); doc = renderTree(jsPDF, o, first.rec).doc; }   // 2nd pass knows every card's page
  const date = new Date().toISOString().slice(0, 10), size = o.size.toUpperCase();
  const name = o.kind === 'branch' ? `${o.theme.slug}-branch-${slugify(o.data.persons.get(o.personId).name)}-${size}-${date}.pdf` : o.kind === 'generation' ? `${o.theme.slug}-generation-${o.gen + 1}-${size}-${date}.pdf` : `${o.theme.slug}-family-tree-${size}-${date}.pdf`;
  return { blob: doc.output('blob'), filename: name, pages: doc.getNumberOfPages() };
}
