/* Okalyashanu Family Tree — main app */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut, reauthenticateWithPopup
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, addDoc, updateDoc, setDoc, deleteDoc, getDoc, writeBatch, serverTimestamp,
  query, where, arrayUnion, arrayRemove, deleteField
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig, PHOTO_API } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch { db = initializeFirestore(app, {}); }

/* ================= state ================= */
const GEN_COLORS = ['#B8141A', '#1F4FB0', '#1D6B3A', '#8A3B00', '#4B2E83', '#005F73', '#7A1E48', '#3D405B', '#6B4E00', '#2E5E1E'];
const genColor = g => GEN_COLORS[g % GEN_COLORS.length];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Windhoek';

const S = {
  persons: new Map(), kids: new Map(), depth: new Map(), rootId: null,
  expanded: new Set(), selected: null, pos: new Map(), firstRender: true, view: 'tree',
  user: null, email: null, isAdmin: false, myPersonId: null, helps: [], myClaim: null, ownerReady: false,
  thumbs: new Map(), fullPhotos: new Map(),
  members: [], annParts: {}, ann: new Map(), myReports: [], myHelpReqs: [],
  claims: [], helpReqs: [], reports: [],
  newsFilter: 'upcoming', adminTab: 'requests',
  settings: JSON.parse(localStorage.getItem('ft-settings') || '{}'),
};
S.settings.scale ||= 1;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = n => (n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const childIds = id => S.kids.get(id) || [];
const P = id => S.persons.get(id);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : (w === 'child' ? 'ren' : 's')}`;
const clean = s => String(s || '').trim().replace(/\s+/g, ' ');
function descendantsCount(id) { let n = 0; const st = [...childIds(id)]; while (st.length) { const c = st.pop(); n++; st.push(...childIds(c)); } return n; }
function ancestors(id) { const a = []; let p = P(id)?.parentId; while (p && S.persons.has(p)) { a.unshift(p); p = P(p).parentId; } return a; }
const isDead = id => !!P(id)?.deceased;
const year = s => (s ? String(s).slice(0, 4) : '');
function fmtDate(s, opts = { day: 'numeric', month: 'long', year: 'numeric' }) {
  if (!s) return ''; const [y, m, d] = s.split('-').map(Number); if (!y) return s;
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString(undefined, opts);
}
const thumbOf = id => S.thumbs.get(id) || null;
function dotHTML(id) {
  const p = P(id), t = thumbOf(id), mem = isDead(id) ? ' memorial' : '';
  return `<span class="dot${mem}" style="--c:${genColor(S.depth.get(id) || 0)}" aria-hidden="true">${t ? `<img src="${t}" alt="">` : esc(initials(p?.name))}</span>`;
}

/* ================= permissions (mirror firestore.rules) ================= */
const isMember = () => !!S.myPersonId;
const manages = id => !!id && (S.myPersonId === id || S.helps.includes(id));
const canAddChild = id => S.isAdmin || manages(id);
const canEdit = id => S.isAdmin || manages(P(id)?.parentId);
const canPhoto = id => S.isAdmin || manages(id) || manages(P(id)?.parentId);
const canSeePhotos = () => S.isAdmin || isMember();

/* ================= toast ================= */
let toastT;
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast', 4200);
}
function friendlyError(e) {
  if (e?.code === 'permission-denied') return 'You do not have permission to do that.';
  if (e?.code === 'auth/popup-closed-by-user') return 'The Google window was closed before finishing.';
  if (e?.code === 'auth/unauthorized-domain') return 'This website is not yet authorised for Google sign-in.';
  return e?.message || 'Something went wrong.';
}

/* ================= splash ================= */
const splashStart = performance.now();
let splashDone = false;
function hideSplash() {
  if (splashDone) return; splashDone = true;
  const wait = Math.max(0, (reduceMotion ? 300 : 3100) - (performance.now() - splashStart));
  setTimeout(() => { $('#splash')?.classList.add('out'); setTimeout(() => $('#splash')?.remove(), 800); }, wait);
}
setTimeout(hideSplash, 8000);

/* ================= settings ================= */
const SCALES = [0.9, 1, 1.2, 1.45, 1.7];
function saveSettings() { localStorage.setItem('ft-settings', JSON.stringify(S.settings)); }
function setTopVar() { document.documentElement.style.setProperty('--top', document.querySelector('.masthead').offsetHeight + 'px'); }
addEventListener('resize', setTopVar);
function applySettings(rerender = true) {
  document.documentElement.style.setProperty('--scale', S.settings.scale);
  document.documentElement.classList.toggle('hc', !!S.settings.hc);
  $('#contrast').setAttribute('aria-pressed', String(!!S.settings.hc));
  document.querySelector('meta[name=theme-color]').content = S.settings.hc ? '#000000' : '#B8141A';
  setTopVar();
  if (rerender && S.rootId) { gNodes.selectAll('*').remove(); gLinks.selectAll('*').remove(); S.pos.clear(); update(null, false); }
}
function bumpScale(d) {
  const i = SCALES.indexOf(+S.settings.scale);
  S.settings.scale = SCALES[Math.max(0, Math.min(SCALES.length - 1, (i < 0 ? 1 : i) + d))];
  saveSettings(); applySettings(); toast(`Text size ${Math.round(S.settings.scale * 100)}%`);
}
$('#text-inc').onclick = () => bumpScale(1);
$('#text-dec').onclick = () => bumpScale(-1);
$('#contrast').onclick = () => { S.settings.hc = !S.settings.hc; saveSettings(); applySettings(); toast(S.settings.hc ? 'High contrast on' : 'High contrast off'); };

/* ================= D3 tree ================= */
const svg = d3.select('#tree');
const defs = svg.append('defs');
const cardClip = defs.append('clipPath').attr('id', 'cardClip').append('rect');
const avClip = defs.append('clipPath').attr('id', 'avClip').append('circle');
const gRoot = svg.append('g');
const gLinks = gRoot.append('g');
const gNodes = gRoot.append('g');
const gFx = gRoot.append('g');
const zoom = d3.zoom().scaleExtent([0.15, 2.5]).on('zoom', e => gRoot.attr('transform', e.transform));
svg.call(zoom).on('dblclick.zoom', null);

function dims() { const s = +S.settings.scale; const W = 300 * s, H = 82 * s; return { s, W, H, gapY: H + 24 * s, gapX: W + 110 * s, R: 26 * s }; }
function splitName(name, max) {
  if (name.length <= max) return [name];
  const words = name.split(' '); let a = '';
  for (const w of words) { if ((a + ' ' + w).trim().length > max) break; a = (a + ' ' + w).trim(); }
  if (!a) a = name.slice(0, max);
  let b = name.slice(a.length).trim(); if (b.length > max) b = b.slice(0, max - 1) + '…';
  return [a, b];
}
const linkPath = (sx, sy, tx, ty) => { const mx = (sx + tx) / 2; return `M${sx},${sy}C${mx},${sy} ${mx},${ty} ${tx},${ty}`; };

function update(sourceId, animate = true) {
  if (!S.rootId) return;
  const { s, W, H, gapY, gapX, R } = dims();
  cardClip.attr('x', 0).attr('y', -H / 2).attr('width', W).attr('height', H).attr('rx', 18 * s);
  avClip.attr('cx', 46 * s).attr('cy', 0).attr('r', R);
  const dur = animate && !reduceMotion ? 550 : 0;
  const root = d3.hierarchy(S.rootId, id => (S.expanded.has(id) ? childIds(id) : null));
  d3.tree().nodeSize([gapY, gapX]).separation((a, b) => (a.parent === b.parent ? 1 : 1.25))(root);
  const nodes = root.descendants(), links = root.links();
  const newPos = new Map(nodes.map(d => [d.data, { x: d.x, y: d.y }]));
  const src = sourceId && (newPos.get(sourceId) || S.pos.get(sourceId));
  const srcOld = sourceId && (S.pos.get(sourceId) || newPos.get(sourceId));
  const hiSet = new Set(S.selected ? [...ancestors(S.selected), S.selected] : []);

  const link = gLinks.selectAll('path.link').data(links, d => d.target.data);
  const linkEnter = link.enter().append('path').attr('class', 'link')
    .attr('d', d => { const o = S.pos.get(d.source.data) || srcOld || { x: d.source.x, y: d.source.y }; return linkPath(o.y + W, o.x, o.y + W, o.x); });
  link.merge(linkEnter).classed('hi', d => hiSet.has(d.target.data))
    .transition().duration(dur).ease(d3.easeCubicOut)
    .attr('d', d => linkPath(d.source.y + W + R * 0.9, d.source.x, d.target.y, d.target.x));
  link.exit().transition().duration(dur).ease(d3.easeCubicIn)
    .attr('d', () => { const o = src || { x: 0, y: 0 }; return linkPath(o.y + W, o.x, o.y + W, o.x); }).remove();

  const node = gNodes.selectAll('g.node').data(nodes, d => d.data);
  const enter = node.enter().append('g').attr('class', 'node').attr('tabindex', 0).attr('role', 'button')
    .attr('transform', d => { const o = (d.parent && S.pos.get(d.parent.data)) || srcOld || { x: d.x, y: d.y }; return `translate(${o.y},${o.x}) scale(.3)`; })
    .attr('opacity', 0)
    .on('click', (e, d) => onNodeActivate(d.data, e))
    .on('keydown', (e, d) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNodeActivate(d.data, e); } });
  enter.append('rect').attr('class', 'sel-glow');
  enter.append('rect').attr('class', 'focus-halo');
  enter.append('rect').attr('class', 'card');
  enter.append('rect').attr('class', 'band');
  enter.append('g').attr('class', 'ribbon').attr('clip-path', 'url(#cardClip)').append('path');
  enter.append('circle').attr('class', 'avatar-ring');
  enter.append('circle').attr('class', 'avatar');
  enter.append('text').attr('class', 'initials');
  enter.append('image').attr('class', 'photo').attr('clip-path', 'url(#avClip)').attr('preserveAspectRatio', 'xMidYMid slice');
  enter.append('text').attr('class', 'name');
  enter.append('text').attr('class', 'sub');
  for (const [cls, txt] of [['tag-mem', '† IN MEMORY'], ['tag-me', 'YOU'], ['tag-help', 'HELPING']]) {
    const t = enter.append('g').attr('class', `tag ${cls}`); t.append('rect'); t.append('text').text(txt);
  }
  const badge = enter.append('g').attr('class', 'kids-badge'); badge.append('circle'); badge.append('text');
  enter.append('title');

  const all = node.merge(enter);
  all.each(function (d) {
    const id = d.data, p = P(id), g = d3.select(this);
    const gen = S.depth.get(id) || 0, c = genColor(gen), dead = !!p.deceased;
    const kids = childIds(id).length, open = S.expanded.has(id) && kids > 0;
    const me = S.myPersonId === id, helping = S.helps.includes(id);
    const lines = splitName((dead ? '† ' : '') + p.name, 18);
    const thumb = canSeePhotos() ? thumbOf(id) : null;
    g.attr('style', `--c:${c}`)
      .classed('open', open).classed('selected', S.selected === id).classed('me', me).classed('helping', helping).classed('deceased', dead)
      .attr('aria-label', `${p.name}.${dead ? ' Deceased, in loving memory' + (p.deathDate ? ', passed away ' + fmtDate(p.deathDate) : '') + '.' : ''} Generation ${gen + 1}. ${kids ? plural(kids, 'child') + (open ? ', shown' : ', hidden') : 'No children recorded'}.${me ? ' This is you.' : ''}${helping ? ' You are helping this person.' : ''}`)
      .attr('aria-expanded', kids ? String(open) : null);
    g.select('.card').attr('x', 0).attr('y', -H / 2).attr('width', W).attr('height', H).attr('rx', 18 * s);
    g.select('.sel-glow').attr('x', -6 * s).attr('y', -H / 2 - 6 * s).attr('width', W + 12 * s).attr('height', H + 12 * s).attr('rx', 22 * s);
    g.select('.focus-halo').attr('x', -9 * s).attr('y', -H / 2 - 9 * s).attr('width', W + 18 * s).attr('height', H + 18 * s).attr('rx', 25 * s);
    g.select('.band').attr('x', 0).attr('y', -H / 2).attr('width', 8 * s).attr('height', H).attr('rx', 4 * s);
    g.select('.ribbon path').attr('d', `M0,${-H / 2 + 26 * s} L${26 * s},${-H / 2} L${44 * s},${-H / 2} L0,${-H / 2 + 44 * s} Z`);
    g.select('.avatar-ring').attr('cx', 46 * s).attr('cy', 0).attr('r', R + 6 * s);
    g.select('.avatar').attr('cx', 46 * s).attr('cy', 0).attr('r', R);
    g.select('.initials').attr('x', 46 * s).attr('y', 0).attr('font-size', 16 * s).text(initials(p.name)).style('display', thumb ? 'none' : null);
    g.select('.photo').attr('x', 46 * s - R).attr('y', -R).attr('width', 2 * R).attr('height', 2 * R)
      .attr('href', thumb || null).style('display', thumb ? null : 'none');
    const nameT = g.select('.name').attr('x', 86 * s).attr('font-size', 16 * s);
    nameT.selectAll('tspan').remove();
    const baseY = lines.length > 1 ? -16 * s : -6 * s;
    lines.forEach((ln, i) => nameT.append('tspan').attr('x', 86 * s).attr('y', baseY + i * 19 * s).attr('dominant-baseline', 'central').text(ln));
    const sub = dead ? `In memory${p.deathDate ? ' · † ' + year(p.deathDate) : ''}` : `Gen ${gen + 1}${kids ? ' · ' + plural(kids, 'child') : ''}`;
    g.select('.sub').attr('x', 86 * s).attr('y', (lines.length > 1 ? 23 : 16) * s).attr('dominant-baseline', 'central').attr('font-size', 12.5 * s).text(sub);
    let cx = W - 14 * s;
    for (const [cls, on, w] of [['tag-mem', dead, 104], ['tag-me', me, 46], ['tag-help', helping, 78]]) {
      if (!on) continue;
      const t = g.select('.' + cls), ww = w * s; cx -= ww / 2;
      t.attr('transform', `translate(${cx},${-H / 2})`);
      t.select('rect').attr('x', -ww / 2).attr('y', -11 * s).attr('width', ww).attr('height', 22 * s).attr('rx', 11 * s);
      t.select('text').attr('font-size', 10.5 * s);
      cx -= ww / 2 + 6 * s;
    }
    const b = g.select('.kids-badge').style('display', kids ? null : 'none').attr('transform', `translate(${W},0)`);
    b.select('circle').attr('r', R * 0.9);
    b.select('text').attr('font-size', (kids > 99 ? 12 : 15) * s).text(open ? '−' : kids);
    g.select('title').text(`${dead ? '† ' : ''}${p.name} — ${kids ? (open ? 'click to hide children' : 'click to show children') : 'no children recorded'}`);
  });

  all.transition().duration(dur).ease(d3.easeBackOut.overshoot(0.9)).attr('transform', d => `translate(${d.y},${d.x}) scale(1)`).attr('opacity', 1);
  if (dur) enter.transition().delay((d, i) => Math.min(i * 25, 300)).duration(dur).ease(d3.easeBackOut.overshoot(1.1))
    .attr('transform', d => `translate(${d.y},${d.x}) scale(1)`).attr('opacity', 1);
  node.exit().transition().duration(dur * 0.8).ease(d3.easeCubicIn)
    .attr('transform', () => { const o = src || { x: 0, y: 0 }; return `translate(${o.y},${o.x}) scale(.2)`; }).attr('opacity', 0).remove();
  gNodes.selectAll('g.node').sort((a, b) => (a.x - b.x) || (a.depth - b.depth));
  S.pos = newPos;
}

function burst(id) {
  if (reduceMotion) return;
  const p = S.pos.get(id); if (!p) return;
  const { s, R } = dims(), dead = isDead(id);
  const c = S.settings.hc ? '#FFD400' : dead ? '#6D6F71' : genColor(S.depth.get(id) || 0);
  const cx = p.y + 46 * s, cy = p.x;
  for (let k = 0; k < 2; k++) gFx.append('circle').attr('class', 'ripple').attr('cx', cx).attr('cy', cy).attr('r', R).attr('stroke', c).attr('opacity', .8)
    .transition().delay(k * 140).duration(700).ease(d3.easeCubicOut).attr('r', R * 3.4).attr('opacity', 0).remove();
  const colors = dead ? ['#FFFFFF', '#C9CACC', '#FEC017'] : [c, '#FEC017', '#E11B22'];
  for (let i = 0; i < 14; i++) {
    const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.3, d = (60 + Math.random() * 50) * s;
    gFx.append('circle').attr('class', 'spark').attr('cx', cx).attr('cy', cy).attr('r', (3 + Math.random() * 3) * s)
      .attr('fill', colors[i % 3]).attr('stroke', 'rgba(0,0,0,.2)')
      .transition().duration(650 + Math.random() * 250).ease(d3.easeCubicOut)
      .attr('cx', cx + Math.cos(a) * d).attr('cy', cy + Math.sin(a) * d).attr('r', 0).remove();
  }
}
function focusOn(id, { k, dur = 750, frac = 0.28 } = {}) {
  const p = S.pos.get(id); if (!p) return;
  const box = svg.node().getBoundingClientRect(); if (!box.width) return;
  const cur = d3.zoomTransform(svg.node());
  const scale = k ?? Math.max(cur.k, box.width < 700 ? 0.55 : 0.75);
  const panelOpen = !$('#panel').hidden && box.width > 760;
  const visibleW = box.width - (panelOpen ? Math.min(440, box.width) : 0);
  const tx = visibleW * frac - p.y * scale;
  const ty = (box.width < 760 && !$('#panel').hidden ? box.height * 0.25 : box.height / 2) - p.x * scale;
  svg.transition().duration(reduceMotion ? 0 : dur).ease(d3.easeCubicInOut).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
}
function fitAll() {
  const b = gRoot.node().getBBox(), box = svg.node().getBoundingClientRect(); if (!b.width) return;
  const k = Math.min(1.2, 0.9 / Math.max(b.width / box.width, b.height / box.height));
  svg.transition().duration(reduceMotion ? 0 : 750).call(zoom.transform, d3.zoomIdentity.translate(box.width / 2 - (b.x + b.width / 2) * k, box.height / 2 - (b.y + b.height / 2) * k).scale(k));
}
$('#zoom-in').onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1.3);
$('#zoom-out').onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1 / 1.3);
$('#zoom-fit').onclick = fitAll;
$('#collapse-all').onclick = () => { S.expanded = new Set([S.rootId]); update(S.rootId); setTimeout(() => focusOn(S.rootId, { frac: 0.15 }), 50); };

function onNodeActivate(id, ev) {
  const wasSelected = S.selected === id;
  if (childIds(id).length) { if (S.expanded.has(id) && wasSelected) collapse(id); else S.expanded.add(id); }
  S.selected = id; update(id); burst(id); openPanel(id);
  setTimeout(() => focusOn(id), 60);
  if (ev?.type === 'keydown') setTimeout(() => gNodes.selectAll('g.node').filter(d => d.data === id).node()?.focus(), 600);
}
function collapse(id) { const st = [id]; while (st.length) { const c = st.pop(); S.expanded.delete(c); st.push(...childIds(c)); } }
function reveal(id, { open = true } = {}) {
  if (!S.persons.has(id)) return;
  ancestors(id).forEach(a => S.expanded.add(a));
  if (open && childIds(id).length) S.expanded.add(id);
  S.selected = id;
  if (S.view !== 'tree') setView('tree');
  update(id); openPanel(id);
  setTimeout(() => { focusOn(id); burst(id); }, 80);
}

/* ================= panel ================= */
const CANDLE = `<svg class="candle" viewBox="0 0 44 92" aria-hidden="true"><path class="flame" d="M22 3c6 8 7 13 7 16a7 7 0 0 1-14 0c0-3 1-8 7-16z" fill="#FEC017"/><path class="flame" d="M22 11c3 4 3.5 6.5 3.5 8a3.5 3.5 0 0 1-7 0c0-1.5.5-4 3.5-8z" fill="#fff" opacity=".85"/><rect x="20.5" y="26" width="3" height="7" fill="#1D1D1F"/><rect x="10" y="33" width="24" height="56" rx="4" fill="#FFFFFF" stroke="#1D1D1F" stroke-width="2.5"/></svg>`;
const btn = (act, cls, ico, label) => `<button class="btn ${cls}" data-act="${act}"><svg class="ico" aria-hidden="true"><use href="#${ico}"/></svg>${label}</button>`;

function openPanel(id) {
  const p = P(id); if (!p) return;
  const gen = S.depth.get(id) || 0, c = genColor(gen), dead = !!p.deceased;
  const kids = childIds(id), desc = descendantsCount(id), anc = ancestors(id);
  const panel = $('#panel'); panel.style.setProperty('--c', c); panel.dataset.id = id;
  const me = S.myPersonId === id, helping = S.helps.includes(id);
  const myHelpReq = S.myHelpReqs.find(r => r.personId === id);
  const thumb = canSeePhotos() ? thumbOf(id) : null;
  const full = canSeePhotos() ? S.fullPhotos.get(id) : null;

  let h = `<div class="p-hero${dead ? ' memorial' : ''}">
      <div class="p-avatar" id="p-avatar" aria-hidden="true">${(full || thumb) ? `<img src="${full || thumb}" alt="">` : esc(initials(p.name))}</div>
      <h2 id="panel-name">${dead ? '† ' : ''}${esc(p.name)}</h2>
      <p class="p-meta">Generation ${gen + 1} · ${plural(kids.length, 'child')} · ${desc} descendant${desc === 1 ? '' : 's'}</p>
      <div class="p-tags">
        ${dead ? '<span class="p-tag mem">† In loving memory</span>' : ''}
        ${me ? '<span class="p-tag gold">This is you</span>' : ''}
        ${S.myPersonId && S.myPersonId === p.parentId ? '<span class="p-tag gold">Your child</span>' : ''}
        ${helping ? '<span class="p-tag gold">You are helping</span>' : ''}
        ${id === S.rootId ? '<span class="p-tag">Family root</span>' : ''}
      </div></div>`;
  if (dead) {
    h += `<section class="p-section"><h3>In loving memory</h3><div class="memorial-box">${CANDLE}<dl>
      <div><dt>Passed away</dt><dd>${p.deathDate ? esc(fmtDate(p.deathDate)) : 'Date not recorded'}</dd></div>
      <div><dt>Laid to rest</dt><dd>${p.burialDate ? esc(fmtDate(p.burialDate)) : 'Date not recorded'}</dd></div>
      <div><dt>Resting place</dt><dd>${p.burialPlace ? esc(p.burialPlace) : 'Not recorded'}</dd></div>
      </dl></div></section>`;
  }
  if (anc.length) h += `<section class="p-section"><h3>Lineage</h3><nav class="lineage" aria-label="Lineage">` +
    anc.map(a => `<button data-go="${a}">${isDead(a) ? '† ' : ''}${esc(P(a).name)}</button><span class="sep" aria-hidden="true">›</span>`).join('') +
    `<strong>${esc(p.name)}</strong></nav></section>`;
  if (p.note) h += `<section class="p-section"><h3>About</h3><p class="p-note">${esc(p.note)}</p></section>`;

  h += `<section class="p-section"><h3>Children (${kids.length})</h3>`;
  h += kids.length ? '<div class="kids">' + kids.map((k, i) => {
    const kp = P(k), kc = childIds(k).length, kd = !!kp.deceased;
    return `<div class="kid-row" style="animation-delay:${Math.min(i * 40, 400)}ms">
      <button class="kid${kd ? ' memorial' : ''}" data-go="${k}" style="--c:${genColor(gen + 1)}">
        ${dotHTML(k)}<span class="nm">${kd ? '† ' : ''}${esc(kp.name)}</span>
        <span class="ct">${kd ? 'In memory' : kc ? plural(kc, 'child') : ''}</span></button>
      ${canPhoto(k) ? `<button class="icon-act" data-photo="${k}" aria-label="Add or change photo of ${esc(kp.name)}" title="Photo"><svg class="ico" aria-hidden="true"><use href="#i-camera"/></svg></button>` : ''}
      ${canEdit(k) ? `<button class="icon-act" data-edit="${k}" aria-label="Edit ${esc(kp.name)}" title="Edit"><svg class="ico" aria-hidden="true"><use href="#i-edit"/></svg></button>` : ''}
    </div>`;
  }).join('') + '</div>' : '<p class="empty-note">No children recorded yet.</p>';
  h += '</section>';

  h += '<section class="p-section"><h3>Actions</h3><div class="actions">';
  if (canAddChild(id)) h += btn('add', 'primary', 'i-add', 'Add child');
  if (canEdit(id)) h += btn('edit', 'ghost', 'i-edit', S.isAdmin ? 'Edit details' : 'Edit name');
  if (canPhoto(id)) h += btn('photo', 'ghost', 'i-camera', thumbOf(id) ? 'Change photo' : 'Add photo');
  if (canPhoto(id) && thumbOf(id)) h += btn('rmphoto', 'ghost', 'i-trash', 'Remove photo');
  h += btn('center', 'ghost', 'i-target', 'Centre in tree');
  if (S.user && !S.isAdmin && !S.myPersonId && !S.myClaim && !dead) h += btn('claim', 'accent', 'i-me', 'This is me');
  if (isMember() && !manages(id) && !dead && !myHelpReq) h += btn('help', 'ghost', 'i-help', 'Help this person');
  if (S.user) h += btn('report', 'ghost', 'i-share', 'Share news about this person');
  if (S.isAdmin) {
    h += btn('link', 'ghost', 'i-link', 'Link Google account');
    if (id !== S.rootId) h += btn('delete', 'danger', 'i-trash', 'Delete');
  }
  h += '</div>';
  if (!S.user) h += `<p class="perm-note">Sign in with Google and find your own name to add and edit your children.</p>`;
  else if (myHelpReq) h += `<p class="perm-note">Your offer to help <strong>${esc(p.name)}</strong> is waiting for the admin's approval.</p>`;
  else if (!S.isAdmin && !canAddChild(id) && !canEdit(id)) {
    h += `<p class="perm-note">${S.myPersonId ? 'You can add and edit your own children. Use “Help this person” to assist someone who is not comfortable with computers.' :
      S.myClaim ? `Your request to be verified as <strong>${esc(S.myClaim.personName)}</strong> is waiting for the admin.` :
      'Find yourself in the tree and press “This is me”. Once the admin verifies you, you can add and edit your children.'}</p>`;
  }
  h += '</section>';

  $('#panel-body').innerHTML = h; panel.scrollTop = 0;
  const wasHidden = panel.hidden; panel.hidden = false;
  requestAnimationFrame(() => panel.classList.add('show'));
  if (wasHidden && innerWidth > 760) setTimeout(() => focusOn(id), 100);
  if (thumb && !full) loadFullPhoto(id);
}
function closePanel() {
  const panel = $('#panel'); panel.classList.remove('show');
  setTimeout(() => { panel.hidden = true; }, 380);
  S.selected = null; update(null, false);
}
$('#panel-close').onclick = closePanel;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#panel').hidden && !$('#dialog').open) closePanel(); });
$('#panel').addEventListener('click', e => {
  const go = e.target.closest('[data-go]'), ed = e.target.closest('[data-edit]'), ph = e.target.closest('[data-photo]'), act = e.target.closest('[data-act]');
  const id = $('#panel').dataset.id;
  if (ed) return editPerson(ed.dataset.edit);
  if (ph) return pickPhoto(ph.dataset.photo);
  if (go) return reveal(go.dataset.go);
  if (!act) return;
  ({ add: () => addChild(id), edit: () => editPerson(id), center: () => { focusOn(id); burst(id); },
     claim: () => claimPerson(id), link: () => linkAccount(id), delete: () => deletePerson(id),
     help: () => offerHelp(id), report: () => shareNews(id), photo: () => pickPhoto(id), rmphoto: () => removePhoto(id) })[act.dataset.act]?.();
});
(() => { let y0 = null; const p = $('#panel');
  p.addEventListener('touchstart', e => { y0 = p.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  p.addEventListener('touchend', e => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 90 && innerWidth <= 760) closePanel(); y0 = null; });
})();

/* ================= dialog / forms ================= */
function field(f) {
  const id = `f-${f.name}`;
  if (f.type === 'checkbox') return `<div class="field check"><input id="${id}" name="${f.name}" type="checkbox" ${f.value ? 'checked' : ''}><label for="${id}">${esc(f.label)}</label></div>`;
  let input;
  if (f.type === 'textarea') input = `<textarea id="${id}" name="${f.name}" rows="${f.rows || 3}" maxlength="${f.max || 500}" ${f.required ? 'required' : ''}>${esc(f.value || '')}</textarea>`;
  else if (f.type === 'select') input = `<select id="${id}" name="${f.name}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${v === f.value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  else input = `<input id="${id}" name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" maxlength="${f.max || 120}" ${f.required ? 'required' : ''} autocomplete="off">`;
  return `<div class="field"><label for="${id}">${esc(f.label)}</label>${input}${f.help ? `<span class="help">${esc(f.help)}</span>` : ''}</div>`;
}
function formDialog({ title, fields = [], html = '', after = '', ok = 'Save', okClass = 'primary', onSubmit, onOpen, hideOk = false }) {
  const dlg = $('#dialog');
  $('#dialog-title').textContent = title;
  $('#dialog-body').innerHTML = html + fields.map(f => f.raw ?? field(f)).join('') + after;
  const okBtn = $('#dialog-ok'); okBtn.textContent = ok; okBtn.className = 'btn ' + okClass; okBtn.hidden = hideOk;
  $('#dialog-cancel').textContent = hideOk ? 'Close' : 'Cancel';
  const form = $('#dialog-form');
  form.onsubmit = async e => {
    e.preventDefault();
    const vals = {};
    for (const [k, v] of new FormData(form).entries()) vals[k] = vals[k] !== undefined ? [].concat(vals[k], v) : v;
    form.querySelectorAll('input[type=checkbox][name]').forEach(cb => { if (!cb.name.endsWith('[]')) vals[cb.name] = cb.checked; });
    okBtn.disabled = true;
    try { const r = await onSubmit?.(vals, form); if (r !== false) dlg.close(); }
    catch (err) { console.error(err); toast(friendlyError(err), true); }
    finally { okBtn.disabled = false; }
  };
  $('#dialog-cancel').onclick = () => dlg.close();
  if (!dlg.open) dlg.showModal();
  onOpen?.(dlg);
  setTimeout(() => dlg.querySelector('input:not([type=checkbox]):not([type=radio]),textarea,select')?.focus(), 60);
  return dlg;
}

/* ================= person editing ================= */
function addChild(parentId) {
  formDialog({
    title: `Add a child to ${P(parentId).name}`, ok: 'Add child',
    fields: [{ name: 'name', label: 'Full name', required: true, max: 80 },
             { name: 'note', label: 'Notes (optional)', type: 'textarea', help: 'e.g. year of birth, where they live' }],
    onSubmit: async v => {
      const name = clean(v.name); if (!name) return false;
      const order = Math.max(-1, ...childIds(parentId).map(k => P(k).order ?? 0)) + 1;
      const data = { name, parentId, order, createdAt: serverTimestamp(), createdBy: S.user.uid, updatedAt: serverTimestamp(), updatedBy: S.user.uid };
      if (clean(v.note)) data.note = v.note.trim();
      const ref = await addDoc(collection(db, 'persons'), data);
      S.expanded.add(parentId); toast(`${name} has been added to the family`);
      setTimeout(() => { if (S.persons.has(ref.id)) { S.selected = parentId; update(parentId); openPanel(parentId); burst(ref.id); } }, 400);
    }
  });
}
function editPerson(id) {
  const p = P(id);
  const fields = [{ name: 'name', label: 'Full name', value: p.name, required: true, max: 80 },
                  { name: 'note', label: 'Notes (optional)', type: 'textarea', value: p.note || '' }];
  let after = '';
  if (S.isAdmin) {
    after = `<div class="field check"><input id="f-deceased" name="deceased" type="checkbox" ${p.deceased ? 'checked' : ''}>
        <label for="f-deceased">† This person has passed away</label></div>
      <div class="memorial-fields" id="mem-fields" ${p.deceased ? '' : 'hidden'}>
        <div class="field-row">${field({ name: 'deathDate', label: 'Date passed away', type: 'date', value: p.deathDate || '' })}
          ${field({ name: 'burialDate', label: 'Date of burial', type: 'date', value: p.burialDate || '' })}</div>
        ${field({ name: 'burialPlace', label: 'Place of burial', value: p.burialPlace || '', help: 'e.g. cemetery, village and region' })}
      </div>`;
  }
  formDialog({
    title: `Edit ${p.name}`, fields, after,
    onOpen: () => { const cb = $('#f-deceased'); if (cb) cb.onchange = () => { $('#mem-fields').hidden = !cb.checked; }; },
    onSubmit: async v => {
      const name = clean(v.name); if (!name) return false;
      const data = { name, note: (v.note || '').trim(), updatedAt: serverTimestamp(), updatedBy: S.user.uid };
      if (S.isAdmin) {
        if (v.deceased) Object.assign(data, { deceased: true, deathDate: v.deathDate || '', burialDate: v.burialDate || '', burialPlace: clean(v.burialPlace) });
        else if (p.deceased) Object.assign(data, { deceased: deleteField(), deathDate: deleteField(), burialDate: deleteField(), burialPlace: deleteField() });
      }
      await updateDoc(doc(db, 'persons', id), data);
      toast(v.deceased && !p.deceased ? `${name} is now remembered in the tree` : 'Saved');
    }
  });
}
function deletePerson(id) {
  const p = P(id), n = descendantsCount(id);
  formDialog({
    title: `Delete ${p.name}?`, ok: n ? `Delete ${n + 1} people` : 'Delete', okClass: 'danger',
    html: `<p>${n ? `This also deletes <strong>${n}</strong> descendant${n === 1 ? '' : 's'} of ${esc(p.name)}.` : `${esc(p.name)} will be removed from the tree.`} This cannot be undone.</p>
      <p>To record that someone has passed away, use <strong>Edit details</strong> instead.</p>`,
    onSubmit: async () => {
      const ids = [id]; const st = [...childIds(id)]; while (st.length) { const c = st.pop(); ids.push(c); st.push(...childIds(c)); }
      for (let i = 0; i < ids.length; i += 450) { const b = writeBatch(db); ids.slice(i, i + 450).forEach(x => b.delete(doc(db, 'persons', x))); await b.commit(); }
      const parent = p.parentId; closePanel(); toast(`Deleted ${ids.length} ${ids.length === 1 ? 'person' : 'people'}`);
      if (parent) setTimeout(() => reveal(parent), 300);
    }
  });
}
function linkAccount(id) {
  const p = P(id);
  formDialog({
    title: `Link a Google account to ${p.name}`, ok: 'Link account',
    fields: [{ name: 'email', label: 'Google email address', type: 'email', required: true, help: 'They can then add and edit their own children.' }],
    onSubmit: async v => {
      const e = clean(v.email).toLowerCase(); if (!e.includes('@')) return false;
      await setDoc(doc(db, 'owners', e), { personId: id, personName: p.name, email: e, assignedAt: serverTimestamp() }, { merge: true });
      await deleteDoc(doc(db, 'claims', e)).catch(() => {});
      toast(`${e} is now verified as ${p.name}`);
    }
  });
}

/* ================= photos (private Google Drive via Apps Script) ================= */
async function photoApi(body) {
  if (!PHOTO_API) throw new Error('Photo storage is being connected by the admin. Please try again later.');
  const idToken = await auth.currentUser.getIdToken();
  const r = await fetch(PHOTO_API, { method: 'POST', body: JSON.stringify({ ...body, idToken }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j;
}
function pickPhoto(id) {
  if (!PHOTO_API) return toast('Photo storage is being connected by the admin. Please try again later.', true);
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => inp.files[0] && uploadPhoto(id, inp.files[0]);
  inp.click();
}
async function squareJpeg(file, size, quality) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) * 0.35, side, side, 0, 0, size, size);
  return c.toDataURL('image/jpeg', quality);
}
async function uploadPhoto(id, file) {
  try {
    toast('Uploading photo…');
    const full = await squareJpeg(file, 1024, 0.86);
    let thumb = await squareJpeg(file, 160, 0.78);
    if (thumb.length > 55000) thumb = await squareJpeg(file, 120, 0.6);
    await photoApi({ action: 'upload', personId: id, personName: P(id).name, data: full.split(',')[1] });
    await setDoc(doc(db, 'thumbs', id), { img: thumb, updatedAt: serverTimestamp(), updatedBy: S.user.uid });
    S.fullPhotos.set(id, full);
    toast(`Photo saved for ${P(id).name}`); burst(id); refreshPanel();
  } catch (e) { console.error(e); toast(friendlyError(e), true); }
}
function removePhoto(id) {
  formDialog({
    title: `Remove photo of ${P(id).name}?`, ok: 'Remove photo', okClass: 'danger',
    html: '<p>The photo moves to the Google Drive bin, where the admin can still restore it for 30 days.</p>',
    onSubmit: async () => {
      if (PHOTO_API) await photoApi({ action: 'delete', personId: id });
      await deleteDoc(doc(db, 'thumbs', id)); S.fullPhotos.delete(id); toast('Photo removed');
    }
  });
}
async function loadFullPhoto(id) {
  if (!PHOTO_API || !S.user || S.fullPhotos.has(id)) return;
  try {
    const j = await photoApi({ action: 'get', personId: id });
    if (!j.data) return;
    const url = `data:${j.mime || 'image/jpeg'};base64,${j.data}`;
    S.fullPhotos.set(id, url);
    if ($('#panel').dataset.id === id) { const a = $('#p-avatar'); if (a) a.innerHTML = `<img src="${url}" alt="">`; }
  } catch (e) { console.warn('photo', e.message); }
}

/* ================= claims / help / news ================= */
function claimPerson(id) {
  const p = P(id);
  formDialog({
    title: `Are you ${p.name}?`, ok: 'Send to admin', okClass: 'accent',
    html: `<p>The family admin will verify that your Google account (<strong>${esc(S.user.email)}</strong>) belongs to <strong>${esc(p.name)}</strong>. After that you can add and edit your children and their photos.</p>`,
    fields: [{ name: 'message', label: 'Message to the admin (optional)', type: 'textarea', help: 'e.g. your parents’ names, to help the admin confirm' }],
    onSubmit: async v => {
      await setDoc(doc(db, 'claims', S.email), { personId: id, personName: p.name, displayName: S.user.displayName || '', message: (v.message || '').trim().slice(0, 500), createdAt: serverTimestamp() });
      S.myClaim = { personId: id, personName: p.name };
      toast('Thank you! Your request was sent to the admin'); renderBanner(); openPanel(id);
    }
  });
}
function findMyself() {
  if (!S.user) return signIn();
  let chosen = null;
  formDialog({
    title: 'Find yourself in the family tree', ok: 'Send to admin', okClass: 'accent',
    html: `<p>Search for <strong>your own name</strong>. The admin will verify you, then you can add and edit your children.</p>
      <div class="field"><label for="me-q">Your name</label><input id="me-q" type="search" autocomplete="off" placeholder="Type at least 2 letters"></div>
      <div class="pick-results" id="me-res"></div>`,
    fields: [{ name: 'message', label: 'Message to the admin (optional)', type: 'textarea', help: 'e.g. your parents’ names, to help the admin confirm' }],
    onOpen: () => {
      const q = $('#me-q'), res = $('#me-res');
      q.oninput = () => {
        const t = q.value.trim().toLowerCase(); if (t.length < 2) { res.innerHTML = ''; return; }
        const hits = [...S.persons.values()].filter(p => !p.deceased && p.name.toLowerCase().includes(t)).slice(0, 12);
        res.innerHTML = hits.length ? hits.map(p => `<button type="button" data-pick="${p.id}" aria-pressed="${chosen === p.id}">${dotHTML(p.id)}
          <span><strong>${esc(p.name)}</strong><br><span class="help">${P(p.parentId) ? 'Child of ' + esc(P(p.parentId).name) : 'Family root'}</span></span></button>`).join('')
          : '<p class="empty-note">No match. Ask a family member or the admin to add you first.</p>';
      };
      res.onclick = e => { const b = e.target.closest('[data-pick]'); if (!b) return; chosen = b.dataset.pick;
        res.querySelectorAll('[data-pick]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); };
    },
    onSubmit: async v => {
      if (!chosen) { toast('Please select your name from the list', true); return false; }
      await setDoc(doc(db, 'claims', S.email), { personId: chosen, personName: P(chosen).name, displayName: S.user.displayName || '', message: (v.message || '').trim().slice(0, 500), createdAt: serverTimestamp() });
      S.myClaim = { personId: chosen, personName: P(chosen).name };
      toast('Thank you! The admin will verify you soon'); renderBanner(); reveal(chosen);
    }
  });
}
function offerHelp(id) {
  const p = P(id);
  formDialog({
    title: `Help ${p.name}`, ok: 'Send request', okClass: 'accent',
    html: `<p>If <strong>${esc(p.name)}</strong> is not comfortable using computers or phones, you can ask the admin for permission to add and edit their children (and photos) for them.</p>`,
    fields: [{ name: 'reason', label: 'How are you related, and why are you helping?', type: 'textarea', required: true }],
    onSubmit: async v => {
      await setDoc(doc(db, 'helpRequests', `${S.email}__${id}`), { helperEmail: S.email, helperName: S.user.displayName || '', helperPersonId: S.myPersonId,
        personId: id, personName: p.name, reason: (v.reason || '').trim().slice(0, 500), createdAt: serverTimestamp() });
      toast('Request sent. The admin will review it');
    }
  });
}
const REPORT_TYPES = [['birth', 'New baby / birth'], ['marriage', 'Marriage'], ['death', 'Someone passed away'], ['correction', 'Correction to the tree'], ['milestone', 'Achievement or milestone'], ['other', 'Other news']];
function shareNews(personId = '') {
  if (!S.user) { toast('Please sign in first to share news'); return signIn(); }
  const p = personId ? P(personId) : null;
  formDialog({
    title: 'Share family news with the admin', ok: 'Send news',
    html: `<p>Tell the admin about new developments in the family. The admin will update the tree.</p>${p ? `<p><strong>About:</strong> ${esc(p.name)}</p>` : ''}`,
    fields: [{ name: 'type', label: 'What kind of news?', type: 'select', options: REPORT_TYPES, value: 'birth' },
             { name: 'message', label: 'Details', type: 'textarea', rows: 5, max: 3000, required: true, help: 'Names, dates, places, and anything else the admin should know' }],
    onSubmit: async v => {
      const message = (v.message || '').trim(); if (!message) return false;
      await addDoc(collection(db, 'reports'), { type: v.type, personId: personId || '', personName: p?.name || '', message,
        createdByEmail: S.email, createdByName: S.user.displayName || '', status: 'new', createdAt: serverTimestamp() });
      toast('Thank you! Your news was sent to the admin');
    }
  });
}
$('#nav-share').onclick = () => shareNews('');

/* ================= announcements ================= */
const ANN_TYPES = {
  wedding: { label: 'Wedding', icon: 'i-ring', color: '#B8141A' },
  baptism: { label: 'Baptism', icon: 'i-drop', color: '#1F4FB0' },
  confirmation: { label: 'Confirmation', icon: 'i-dove', color: '#1D6B3A' },
  birthday: { label: 'Birthday', icon: 'i-cake', color: '#8A3B00' },
  gathering: { label: 'Family gathering', icon: 'i-people', color: '#4B2E83' },
  memorial: { label: 'Funeral / Memorial', icon: 'i-candle', color: '#2A2E35' },
  other: { label: 'Announcement', icon: 'i-news', color: '#3D405B' },
};
const typeOf = t => ANN_TYPES[t] || ANN_TYPES.other;
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => ymd(new Date());
function addHours(t, h) { const [H, M] = t.split(':').map(Number); const m = Math.min(23 * 60 + 59, H * 60 + M + h * 60); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; }
function nextDay(s) { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + 1)); }
const endOf = a => a.endTime || addHours(a.time, 2);
const compact = s => s.replace(/[-:]/g, '');
function gcalLink(a) {
  const dates = a.time ? `${compact(a.date)}T${compact(a.time)}00/${compact(a.date)}T${compact(endOf(a))}00` : `${compact(a.date)}/${compact(nextDay(a.date))}`;
  const u = new URL('https://calendar.google.com/calendar/render');
  u.searchParams.set('action', 'TEMPLATE'); u.searchParams.set('text', a.title); u.searchParams.set('dates', dates);
  u.searchParams.set('details', (a.details || '') + '\n\nOkalyashanu Family Tree'); if (a.location) u.searchParams.set('location', a.location);
  if (a.time) u.searchParams.set('ctz', TZ);
  return u.toString();
}
function downloadIcs(a) {
  const e = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Okalyashanu//Family Tree//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${a.id}@okalyashanu-family-tree`, `DTSTAMP:${stamp}`,
    a.time ? `DTSTART:${compact(a.date)}T${compact(a.time)}00` : `DTSTART;VALUE=DATE:${compact(a.date)}`,
    a.time ? `DTEND:${compact(a.date)}T${compact(endOf(a))}00` : `DTEND;VALUE=DATE:${compact(nextDay(a.date))}`,
    `SUMMARY:${e(a.title)}`, `DESCRIPTION:${e(a.details)}`, a.location ? `LOCATION:${e(a.location)}` : '', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  link.download = `${a.title.replace(/[^\w\- ]+/g, '').slice(0, 40) || 'event'}.ics`;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
let calToken = null, calTokenAt = 0;
async function calendarToken() {
  if (calToken && Date.now() - calTokenAt < 45 * 60e3) return calToken;
  const p = new GoogleAuthProvider();
  p.addScope('https://www.googleapis.com/auth/calendar.events');
  p.setCustomParameters({ login_hint: S.user.email });
  const r = await reauthenticateWithPopup(auth.currentUser, p);
  calToken = GoogleAuthProvider.credentialFromResult(r)?.accessToken; calTokenAt = Date.now();
  if (!calToken) throw new Error('Google Calendar permission was not granted.');
  return calToken;
}
async function sendInvites(a) {
  const emails = [...new Set((a.audienceAll ? S.members.map(m => m.email) : a.audienceEmails).filter(e => e && e !== S.email))];
  if (!emails.length) { toast('There are no other verified members to invite yet.', true); return; }
  toast('Opening Google Calendar permission…');
  const token = await calendarToken();
  const body = {
    summary: a.title, location: a.location || undefined,
    description: `${a.details || ''}\n\n— ${typeOf(a.type).label} shared via the Okalyashanu Family Tree`,
    start: a.time ? { dateTime: `${a.date}T${a.time}:00`, timeZone: TZ } : { date: a.date },
    end: a.time ? { dateTime: `${a.date}T${endOf(a)}:00`, timeZone: TZ } : { date: nextDay(a.date) },
    attendees: emails.map(email => ({ email })), guestsCanSeeOtherGuests: true, reminders: { useDefault: true },
  };
  const r = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) { if (r.status === 401) calToken = null; throw new Error('Google Calendar: ' + (j.error?.message || r.status)); }
  await updateDoc(doc(db, 'announcements', a.id), { invitesSentAt: serverTimestamp(), invitesCount: emails.length, calendarLink: j.htmlLink || '' });
  toast(`Calendar invitations sent to ${emails.length} family member${emails.length === 1 ? '' : 's'}`);
}
const memberLabel = m => `${m.displayName || m.personName || m.email}${m.personName && m.displayName ? ` (${m.personName})` : ''}`;
function newAnnouncement() {
  const others = S.members.filter(m => m.email !== S.email).sort((a, b) => memberLabel(a).localeCompare(memberLabel(b)));
  formDialog({
    title: 'New family announcement', ok: 'Publish announcement',
    fields: [
      { name: 'type', label: 'Type of event', type: 'select', value: 'wedding', options: Object.entries(ANN_TYPES).map(([k, v]) => [k, v.label]) },
      { name: 'title', label: 'Title', required: true, max: 140, help: 'e.g. Wedding of Maria and Johannes' },
      { raw: `<div class="field-row">${field({ name: 'date', label: 'Date', type: 'date', required: true, value: todayStr() })}${field({ name: 'location', label: 'Place', max: 200 })}</div>` },
      { raw: `<div class="field-row">${field({ name: 'time', label: 'Start time (optional)', type: 'time' })}${field({ name: 'endTime', label: 'End time (optional)', type: 'time' })}</div>` },
      { name: 'details', label: 'Details', type: 'textarea', rows: 4, max: 3000 },
    ],
    after: `<div class="field"><span class="lbl">Who should see it?</span>
        <div class="radio-row"><label><input type="radio" name="aud" value="all" checked> Whole family</label>
        <label><input type="radio" name="aud" value="some"> Selected members</label></div></div>
      <div class="field" id="pick-wrap" hidden><label for="pick-filter">Choose family members (${others.length})</label>
        <input id="pick-filter" type="search" placeholder="Filter names…" autocomplete="off">
        <div class="member-pick" id="member-pick">${others.length ? others.map(m => `<label data-n="${esc(memberLabel(m).toLowerCase())}"><input type="checkbox" name="who[]" value="${esc(m.email)}"> ${esc(memberLabel(m))}</label>`).join('') : '<p class="empty-note">No other verified members yet.</p>'}</div></div>
      <div class="field check"><input id="f-invite" name="invite" type="checkbox" checked><label for="f-invite">Also email Google Calendar invitations (sent from your own Google Calendar)</label></div>`,
    onOpen: () => {
      document.querySelectorAll('input[name=aud]').forEach(r => r.onchange = () => { $('#pick-wrap').hidden = document.querySelector('input[name=aud]:checked').value !== 'some'; });
      $('#pick-filter').oninput = e => { const t = e.target.value.toLowerCase(); document.querySelectorAll('#member-pick label').forEach(l => l.hidden = !l.dataset.n.includes(t)); };
    },
    onSubmit: async v => {
      const title = clean(v.title); if (!title || !v.date) return false;
      const all = v.aud !== 'some';
      const picked = [].concat(v['who[]'] || []);
      if (!all && !picked.length) { toast('Please choose at least one family member', true); return false; }
      const data = { type: v.type, title, date: v.date, time: v.time || '', endTime: v.endTime || '', location: clean(v.location), details: (v.details || '').trim(),
        audienceAll: all, audienceEmails: all ? [] : picked, createdByEmail: S.email, createdByName: S.user.displayName || '', createdAt: serverTimestamp() };
      const ref = await addDoc(collection(db, 'announcements'), data);
      toast('Announcement published');
      if (v.invite) { try { await sendInvites({ id: ref.id, ...data }); } catch (e) { toast(friendlyError(e), true); } }
    }
  });
}
const emptyCard = (ico, text, actions = '') => `<div class="empty-card"><svg class="ico" aria-hidden="true"><use href="#${ico}"/></svg><p>${text}</p>${actions}</div>`;
function renderNews() {
  const body = $('#news-body');
  if (!S.user) { body.innerHTML = emptyCard('i-news', 'Family announcements are for verified family members.', `<button class="btn primary" data-n="signin">Sign in with Google</button>`); return; }
  if (!isMember() && !S.isAdmin) {
    body.innerHTML = emptyCard('i-me', S.myClaim ? `Thank you! Once the admin verifies you as <strong>${esc(S.myClaim.personName)}</strong>, you will see family announcements here.` :
      'Announcements are shared with verified family members. First show us who you are in the tree.', S.myClaim ? '' : `<button class="btn accent" data-n="findme">Find myself</button>`) + myReportsHTML();
    return;
  }
  const today = todayStr();
  let list = [...S.ann.values()];
  if (S.newsFilter === 'upcoming') list = list.filter(a => a.date >= today).sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
  else if (S.newsFilter === 'past') list = list.filter(a => a.date < today).sort((a, b) => b.date.localeCompare(a.date));
  else list.sort((a, b) => b.date.localeCompare(a.date));
  body.innerHTML = `<div class="news-toolbar">
      <div class="tabs" role="group" aria-label="Show">${[['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All']].map(([k, l]) => `<button data-filter="${k}" aria-pressed="${S.newsFilter === k}">${l}</button>`).join('')}</div>
      <button class="btn primary" data-n="new"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg>New announcement</button></div>
    ${list.length ? `<div class="cards">${list.map((a, i) => annCard(a, i, today)).join('')}</div>` : emptyCard('i-calendar', S.newsFilter === 'upcoming' ? 'No upcoming family events yet. Be the first to share one!' : 'Nothing here yet.')}
    ${myReportsHTML()}`;
}
function annCard(a, i, today) {
  const t = typeOf(a.type), [y, m, d] = a.date.split('-');
  const canManage = a.createdByEmail === S.email || S.isAdmin;
  const month = new Date(+y, +m - 1, 1).toLocaleDateString(undefined, { month: 'short' });
  return `<article class="ann${a.date < today ? ' past' : ''}" style="--t:${t.color};animation-delay:${Math.min(i * 60, 400)}ms">
    <div class="ann-date" aria-hidden="true"><span class="d">${+d}</span><span class="m">${esc(month)}</span><span class="y">${y}</span></div>
    <div class="ann-body">
      <span class="ann-type"><svg class="ico" aria-hidden="true"><use href="#${t.icon}"/></svg>${t.label}</span>
      <h3>${esc(a.title)}</h3>
      <div class="meta"><span><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg>${esc(fmtDate(a.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</span>
        ${a.time ? `<span><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg>${esc(a.time)}${a.endTime ? '–' + esc(a.endTime) : ''}</span>` : ''}
        ${a.location ? `<span><svg class="ico" aria-hidden="true"><use href="#i-pin"/></svg>${esc(a.location)}</span>` : ''}</div>
      ${a.details ? `<p class="details">${esc(a.details)}</p>` : ''}
      <p class="foot">Shared by ${esc(a.createdByName || a.createdByEmail)} · ${a.audienceAll ? 'Whole family' : `${a.audienceEmails.length} invited`}${a.invitesSentAt ? ` · <span class="badge green">Invitations sent</span>` : ''}</p>
      <div class="row">
        <a class="btn small ghost" href="${esc(gcalLink(a))}" target="_blank" rel="noopener"><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg>Add to Google Calendar</a>
        <button class="btn small ghost" data-ics="${a.id}"><svg class="ico" aria-hidden="true"><use href="#i-download"/></svg>Phone calendar (.ics)</button>
        ${canManage ? `<button class="btn small primary" data-invite="${a.id}"><svg class="ico" aria-hidden="true"><use href="#i-send"/></svg>${a.invitesSentAt ? 'Send invitations again' : 'Send calendar invitations'}</button>
          <button class="btn small danger" data-delann="${a.id}"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg>Delete</button>` : ''}
      </div></div></article>`;
}
const STATUS = { new: ['New', 'badge'], progress: ['In progress', 'badge navy'], done: ['Done', 'badge green'] };
function myReportsHTML() {
  if (!S.myReports.length) return '';
  return `<h2 class="section-title" style="margin-top:2rem">Your news sent to the admin</h2><div class="admin-list">${
    [...S.myReports].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)).map(r => `<div class="admin-item ${r.status === 'done' ? 'done' : 'new'}">
      <div class="who">${esc(REPORT_TYPES.find(t => t[0] === r.type)?.[1] || 'News')}${r.personName ? ' · ' + esc(r.personName) : ''} <span class="${STATUS[r.status]?.[1] || 'badge'}">${STATUS[r.status]?.[0] || esc(r.status)}</span></div>
      <p class="msg">${esc(r.message)}</p></div>`).join('')}</div>`;
}
$('#news-body').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  try {
    if (t.dataset.filter) { S.newsFilter = t.dataset.filter; renderNews(); }
    else if (t.dataset.n === 'new') newAnnouncement();
    else if (t.dataset.n === 'signin') signIn();
    else if (t.dataset.n === 'findme') findMyself();
    else if (t.dataset.ics) downloadIcs(S.ann.get(t.dataset.ics));
    else if (t.dataset.invite) { t.disabled = true; await sendInvites(S.ann.get(t.dataset.invite)); }
    else if (t.dataset.delann) {
      const a = S.ann.get(t.dataset.delann);
      formDialog({ title: `Delete “${a.title}”?`, ok: 'Delete', okClass: 'danger', html: '<p>The announcement will be removed for everyone. Calendar invitations already sent are not cancelled.</p>',
        onSubmit: async () => { await deleteDoc(doc(db, 'announcements', a.id)); toast('Announcement deleted'); } });
    }
  } catch (err) { toast(friendlyError(err), true); } finally { t.disabled = false; }
});

/* ================= admin desk ================= */
function renderAdmin() {
  if (!S.isAdmin) { $('#admin-body').innerHTML = emptyCard('i-shield', 'Only the family admin can open this page.'); return; }
  const openReports = S.reports.filter(r => r.status !== 'done');
  const tabs = [['requests', `Requests (${S.claims.length + S.helpReqs.length})`], ['news', `Family news (${openReports.length})`], ['members', `Members (${S.members.length})`]];
  let h = `<div class="news-toolbar"><div class="tabs" role="group" aria-label="Admin sections">${tabs.map(([k, l]) => `<button data-tab="${k}" aria-pressed="${S.adminTab === k}">${l}</button>`).join('')}</div></div>`;
  if (S.adminTab === 'requests') {
    h += `<h2 class="section-title">“This is me” requests</h2><div class="admin-list">${S.claims.length ? S.claims.map(x => `
      <div class="admin-item new"><div class="who">${esc(x.displayName || x.email)} <span class="what">${esc(x.email)}</span></div>
        <div class="what">Says they are <strong>${esc(x.personName)}</strong>${P(x.personId) && P(P(x.personId).parentId) ? ` (child of ${esc(P(P(x.personId).parentId).name)})` : ''}</div>
        ${x.message ? `<p class="msg">${esc(x.message)}</p>` : ''}
        <div class="row"><button class="btn small success" data-approve="${esc(x.email)}"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>Verify</button>
          <button class="btn small ghost" data-view="${esc(x.personId)}">View in tree</button>
          <button class="btn small danger" data-reject="${esc(x.email)}">Reject</button></div></div>`).join('') : '<p class="empty-note">No pending requests.</p>'}</div>
      <h2 class="section-title" style="margin-top:1.6rem">Offers to help others</h2><div class="admin-list">${S.helpReqs.length ? S.helpReqs.map(x => `
      <div class="admin-item new"><div class="who">${esc(x.helperName || x.helperEmail)} <span class="what">${esc(x.helperEmail)}${P(x.helperPersonId) ? ' · ' + esc(P(x.helperPersonId).name) : ''}</span></div>
        <div class="what">Wants to help <strong>${esc(x.personName)}</strong> add and edit their children</div>
        ${x.reason ? `<p class="msg">${esc(x.reason)}</p>` : ''}
        <div class="row"><button class="btn small success" data-happrove="${esc(x.id)}"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>Approve</button>
          <button class="btn small ghost" data-view="${esc(x.personId)}">View in tree</button>
          <button class="btn small danger" data-hreject="${esc(x.id)}">Reject</button></div></div>`).join('') : '<p class="empty-note">No pending offers.</p>'}</div>`;
  } else if (S.adminTab === 'news') {
    const sorted = [...S.reports].sort((a, b) => (a.status === 'done') - (b.status === 'done') || (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    h += `<h2 class="section-title">News shared by the family</h2><div class="admin-list">${sorted.length ? sorted.map(r => `
      <div class="admin-item ${r.status === 'done' ? 'done' : 'new'}">
        <div class="who">${esc(REPORT_TYPES.find(t => t[0] === r.type)?.[1] || 'News')}${r.personName ? ' · about ' + esc(r.personName) : ''} <span class="${STATUS[r.status]?.[1] || 'badge'}">${STATUS[r.status]?.[0] || esc(r.status)}</span></div>
        <div class="what">From ${esc(r.createdByName || r.createdByEmail)} (${esc(r.createdByEmail)})${r.createdAt ? ' · ' + esc(new Date(r.createdAt.seconds * 1000).toLocaleString()) : ''}</div>
        <p class="msg">${esc(r.message)}</p>
        <div class="row">
          ${r.status === 'new' ? `<button class="btn small ghost" data-rstatus="${r.id}" data-s="progress">Mark in progress</button>` : ''}
          ${r.status !== 'done' ? `<button class="btn small success" data-rstatus="${r.id}" data-s="done"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>Mark done</button>` : `<button class="btn small ghost" data-rstatus="${r.id}" data-s="new">Reopen</button>`}
          ${r.personId && P(r.personId) ? `<button class="btn small ghost" data-view="${esc(r.personId)}">Open person</button>` : ''}
          <a class="btn small ghost" href="mailto:${esc(r.createdByEmail)}?subject=${encodeURIComponent('Okalyashanu Family Tree: your news')}"><svg class="ico" aria-hidden="true"><use href="#i-mail"/></svg>Reply by email</a>
          <button class="btn small danger" data-rdel="${r.id}">Delete</button></div></div>`).join('') : '<p class="empty-note">No news yet.</p>'}</div>`;
  } else {
    const ms = [...S.members].sort((a, b) => memberLabel(a).localeCompare(memberLabel(b)));
    h += `<h2 class="section-title">Verified family members</h2><p class="lead">To verify someone directly, open their node in the tree and choose “Link Google account”.</p><div class="admin-list">${ms.length ? ms.map(m => `
      <div class="admin-item"><div class="who">${esc(m.displayName || m.email)} <span class="what">${esc(m.email)}</span></div>
        <div class="what">Verified as <strong>${esc(P(m.personId)?.name || m.personName || '(removed person)')}</strong></div>
        ${(m.helps || []).length ? `<div class="what">Helping:</div><div class="chips">${m.helps.map(hp => `<span class="chip">${esc(P(hp)?.name || hp)}<button data-unhelp="${esc(m.email)}" data-pid="${esc(hp)}" aria-label="Stop helping ${esc(P(hp)?.name || '')}">×</button></span>`).join('')}</div>` : ''}
        <div class="row"><button class="btn small ghost" data-view="${esc(m.personId)}">View in tree</button>
          <button class="btn small danger" data-unlink="${esc(m.email)}">Remove access</button></div></div>`).join('') : '<p class="empty-note">No verified members yet.</p>'}</div>`;
  }
  $('#admin-body').innerHTML = h;
}
$('#admin-body').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  const d = t.dataset;
  try {
    if (d.tab) { S.adminTab = d.tab; renderAdmin(); return; }
    if (d.view) { if (S.persons.has(d.view)) reveal(d.view); return; }
    t.disabled = true;
    if (d.approve) {
      const x = S.claims.find(y => y.email === d.approve);
      await setDoc(doc(db, 'owners', x.email), { personId: x.personId, personName: x.personName, displayName: x.displayName || '', email: x.email, assignedAt: serverTimestamp() }, { merge: true });
      await deleteDoc(doc(db, 'claims', x.email)); toast(`${x.displayName || x.email} is now verified`);
    } else if (d.reject) { await deleteDoc(doc(db, 'claims', d.reject)); toast('Request rejected'); }
    else if (d.happrove) {
      const x = S.helpReqs.find(y => y.id === d.happrove);
      await updateDoc(doc(db, 'owners', x.helperEmail), { helps: arrayUnion(x.personId) });
      await deleteDoc(doc(db, 'helpRequests', x.id)); toast(`${x.helperName || x.helperEmail} can now help ${x.personName}`);
    } else if (d.hreject) { await deleteDoc(doc(db, 'helpRequests', d.hreject)); toast('Offer declined'); }
    else if (d.rstatus) { await updateDoc(doc(db, 'reports', d.rstatus), { status: d.s }); }
    else if (d.rdel) { await deleteDoc(doc(db, 'reports', d.rdel)); toast('Deleted'); }
    else if (d.unhelp) { await updateDoc(doc(db, 'owners', d.unhelp), { helps: arrayRemove(d.pid) }); toast('Helper access removed'); }
    else if (d.unlink) { await deleteDoc(doc(db, 'owners', d.unlink)); toast('Access removed'); }
  } catch (err) { toast(friendlyError(err), true); } finally { t.disabled = false; }
});

/* ================= views & badges ================= */
function setView(v) {
  if (v === 'admin' && !S.isAdmin) v = 'tree';
  S.view = v;
  document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.dataset.view === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  ['tree', 'list', 'news', 'admin'].forEach(k => { $('#view-' + k).hidden = k !== v; });
  if (v !== 'tree' && !$('#panel').hidden && v !== 'list') closePanel();
  if (v === 'list') renderList();
  if (v === 'news') { renderNews(); localStorage.setItem('ft-news-seen', String(Date.now())); }
  if (v === 'admin') renderAdmin();
  updateBadges();
}
document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
function updateBadges() {
  const seen = +localStorage.getItem('ft-news-seen') || 0;
  const unseen = [...S.ann.values()].filter(a => a.createdByEmail !== S.email && (a.createdAt?.toMillis?.() || 0) > seen).length;
  const nb = $('#news-badge'); nb.hidden = !unseen || S.view === 'news'; nb.textContent = unseen;
  const pending = S.claims.length + S.helpReqs.length + S.reports.filter(r => r.status === 'new').length;
  const ab = $('#admin-badge'); ab.hidden = !pending; ab.textContent = pending;
  $('#nav-admin').hidden = !S.isAdmin;
}
function rerenderViews() { updateBadges(); if (S.view === 'news') renderNews(); if (S.view === 'admin') renderAdmin(); }

/* ================= onboarding banner ================= */
function renderBanner() {
  const b = $('#onboard-banner');
  let h = '';
  if (!S.user) h = `<span>Are you part of the <strong>Okalyashanu family</strong>? Sign in with Google, then find your own name to add your children and their photos.</span><button class="btn primary small" data-b="signin">Sign in</button>`;
  else if (!S.isAdmin && !S.myPersonId && S.ownerReady) {
    h = S.myClaim ? `<span>Thank you! Your request to be verified as <strong>${esc(S.myClaim.personName)}</strong> is waiting for the admin.</span>`
      : `<span>Welcome, <strong>${esc(S.user.displayName?.split(' ')[0] || 'family member')}</strong>! Please show us who you are: find <strong>your own name</strong> in the tree.</span><button class="btn accent small" data-b="findme">Find myself</button>`;
  }
  b.innerHTML = h; b.hidden = !h; setTopVar();
}
$('#onboard-banner').addEventListener('click', e => { const t = e.target.closest('[data-b]'); if (!t) return; t.dataset.b === 'signin' ? signIn() : findMyself(); });

/* ================= auth & live feeds ================= */
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });
async function signIn() {
  try { await signInWithPopup(auth, provider); }
  catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) await signInWithRedirect(auth, provider);
    else toast(friendlyError(e), true);
  }
}
getRedirectResult(auth).catch(e => toast(friendlyError(e), true));

const unsubs = [], roleUnsubs = [];
const stop = arr => { arr.forEach(u => u()); arr.length = 0; };
let roleKey = '', onboardShown = false;
onAuthStateChanged(auth, async user => {
  stop(unsubs); stop(roleUnsubs); roleKey = '';
  Object.assign(S, { user, email: user?.email?.toLowerCase() || null, isAdmin: false, myPersonId: null, helps: [], myClaim: null, ownerReady: false,
    members: [], annParts: {}, myReports: [], myHelpReqs: [], claims: [], helpReqs: [], reports: [] });
  S.ann = new Map(); S.thumbs = new Map(); S.fullPhotos = new Map(); calToken = null;
  if (S.email) {
    try { S.isAdmin = (await getDoc(doc(db, 'admins', S.email))).exists(); } catch {}
    try { const c = await getDoc(doc(db, 'claims', S.email)); if (c.exists()) S.myClaim = c.data(); } catch {}
    unsubs.push(onSnapshot(doc(db, 'owners', S.email), s => {
      const had = S.myPersonId;
      S.myPersonId = s.exists() ? s.data().personId : null; S.helps = s.exists() ? (s.data().helps || []) : [];
      S.ownerReady = true;
      if (S.myPersonId && !had && !S.isAdmin) { S.myClaim = null; toast('You are verified! You can now add and edit your children'); }
      startRoleFeeds(); refreshAfterAuth();
      if (!S.isAdmin && !S.myPersonId && !S.myClaim && !onboardShown && S.rootId) { onboardShown = true; setTimeout(findMyself, 900); }
    }, () => { S.ownerReady = true; refreshAfterAuth(); }));
    unsubs.push(onSnapshot(query(collection(db, 'reports'), where('createdByEmail', '==', S.email)), s => { S.myReports = s.docs.map(d => ({ id: d.id, ...d.data() })); rerenderViews(); }, () => {}));
    unsubs.push(onSnapshot(query(collection(db, 'helpRequests'), where('helperEmail', '==', S.email)), s => { S.myHelpReqs = s.docs.map(d => ({ id: d.id, ...d.data() })); refreshPanel(); }, () => {}));
    toast(`Welcome, ${user.displayName?.split(' ')[0] || 'there'}${S.isAdmin ? ' (admin)' : ''}`);
    if (S.isAdmin) startRoleFeeds();
  }
  refreshAfterAuth();
});
function startRoleFeeds() {
  const key = `${S.isAdmin}|${!!S.myPersonId}`;
  if (key === roleKey) return;
  roleKey = key; stop(roleUnsubs); S.ann = new Map(); S.annParts = {};
  if (!S.isAdmin && !S.myPersonId) return;
  const err = e => console.warn('feed', e.code || e);
  roleUnsubs.push(onSnapshot(collection(db, 'thumbs'), s => { S.thumbs = new Map(s.docs.map(d => [d.id, d.data().img])); if (S.rootId) update(null, false); refreshPanel(); if (S.view === 'list') renderList(); }, err));
  roleUnsubs.push(onSnapshot(collection(db, 'owners'), s => { S.members = s.docs.map(d => ({ email: d.id, ...d.data() })); rerenderViews(); }, err));
  const annCol = collection(db, 'announcements');
  const mergeAnn = () => { S.ann = new Map(); Object.values(S.annParts).forEach(m => m.forEach((v, k) => S.ann.set(k, v))); rerenderViews(); };
  const feed = (name, q) => roleUnsubs.push(onSnapshot(q, s => { S.annParts[name] = new Map(s.docs.map(d => [d.id, { id: d.id, ...d.data() }])); mergeAnn(); }, err));
  if (S.isAdmin) {
    feed('all', annCol);
    roleUnsubs.push(onSnapshot(collection(db, 'claims'), s => { S.claims = s.docs.map(d => ({ email: d.id, ...d.data() })); rerenderViews(); }, err));
    roleUnsubs.push(onSnapshot(collection(db, 'helpRequests'), s => { S.helpReqs = s.docs.map(d => ({ id: d.id, ...d.data() })); rerenderViews(); }, err));
    roleUnsubs.push(onSnapshot(collection(db, 'reports'), s => { S.reports = s.docs.map(d => ({ id: d.id, ...d.data() })); rerenderViews(); }, err));
  } else {
    feed('everyone', query(annCol, where('audienceAll', '==', true)));
    feed('invited', query(annCol, where('audienceEmails', 'array-contains', S.email)));
    feed('mine', query(annCol, where('createdByEmail', '==', S.email)));
  }
}
function refreshPanel() { const id = $('#panel').dataset.id; if (!$('#panel').hidden && id && S.persons.has(id)) openPanel(id); }
function refreshAfterAuth() { renderAccount(); renderBanner(); updateBadges(); if (S.rootId) update(null, false); refreshPanel(); rerenderViews(); if (S.view === 'admin' && !S.isAdmin) setView('tree'); }

function renderAccount() {
  const el = $('#account');
  if (!S.user) { el.innerHTML = `<button class="btn google" id="signin"><svg class="ico" aria-hidden="true"><use href="#i-google"/></svg><span>Sign in with Google</span></button>`; $('#signin').onclick = signIn; return; }
  const u = S.user;
  el.innerHTML = `<button class="user-chip" id="user-chip" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu for ${esc(u.displayName || u.email)}">
      ${u.photoURL ? `<img class="avatar-img" src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar-img" style="display:grid;place-items:center;background:var(--gold);color:#1D1D1F;font-weight:800">${esc(initials(u.displayName || u.email))}</span>`}
      <span class="uname">${esc(u.displayName?.split(' ')[0] || u.email)}</span></button>`;
  $('#user-chip').onclick = e => { e.stopPropagation(); toggleMenu(); };
}
function toggleMenu() {
  const old = document.querySelector('.menu'); const chip = $('#user-chip');
  if (old) { old.remove(); chip?.setAttribute('aria-expanded', 'false'); return; }
  const u = S.user, m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu');
  const status = S.isAdmin ? '<span class="badge">Admin</span>' : S.myPersonId ? `<span class="badge green">Verified · ${esc(P(S.myPersonId)?.name || '')}</span>` : S.myClaim ? '<span class="badge grey">Waiting for verification</span>' : '<span class="badge grey">Not yet verified</span>';
  m.innerHTML = `<div class="menu-head"><strong>${esc(u.displayName || '')}</strong>${esc(u.email)}<div style="margin-top:.35rem">${status}</div></div>
    ${S.myPersonId ? `<button class="btn" role="menuitem" data-m="me"><svg class="ico" aria-hidden="true"><use href="#i-target"/></svg>Go to my node</button>` : ''}
    ${!S.myPersonId && !S.isAdmin && !S.myClaim ? `<button class="btn" role="menuitem" data-m="findme"><svg class="ico" aria-hidden="true"><use href="#i-me"/></svg>Find myself in the tree</button>` : ''}
    ${S.helps.filter(h => P(h)).map(h => `<button class="btn" role="menuitem" data-m="go" data-id="${h}"><svg class="ico" aria-hidden="true"><use href="#i-help"/></svg>Helping: ${esc(P(h).name)}</button>`).join('')}
    <button class="btn" role="menuitem" data-m="news"><svg class="ico" aria-hidden="true"><use href="#i-news"/></svg>Announcements</button>
    ${S.isAdmin ? `<button class="btn" role="menuitem" data-m="admin"><svg class="ico" aria-hidden="true"><use href="#i-shield"/></svg>Admin desk</button>` : ''}
    <button class="btn" role="menuitem" data-m="out"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg>Sign out</button>`;
  document.querySelector('.masthead').appendChild(m);
  chip.setAttribute('aria-expanded', 'true'); m.querySelector('button')?.focus();
  m.onclick = e => {
    const b = e.target.closest('[data-m]'); if (!b) return; m.remove();
    ({ me: () => reveal(S.myPersonId), go: () => reveal(b.dataset.id), findme: findMyself, news: () => setView('news'), admin: () => setView('admin'),
       out: () => signOut(auth).then(() => { setView('tree'); toast('Signed out'); }) })[b.dataset.m]?.();
  };
}
document.addEventListener('click', e => { if (!e.target.closest('.menu')) document.querySelector('.menu')?.remove(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelector('.menu')?.remove(); });

/* ================= search ================= */
const sInput = $('#search-input'), sList = $('#search-results');
let sIdx = -1, sItems = [];
sInput.addEventListener('input', () => {
  const q = sInput.value.trim().toLowerCase();
  if (q.length < 2) { sList.hidden = true; sInput.setAttribute('aria-expanded', 'false'); return; }
  sItems = [...S.persons.values()].filter(p => p.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.localeCompare(b.name)).slice(0, 15);
  sIdx = -1;
  sList.innerHTML = sItems.length ? sItems.map((p, i) => {
    const par = P(p.parentId), g = S.depth.get(p.id) || 0;
    return `<li role="option" id="sr-${i}" data-id="${p.id}" aria-selected="false">${dotHTML(p.id)}
      <span><span class="r-name">${p.deceased ? '† ' : ''}${esc(p.name)}</span><br><span class="r-sub">${p.deceased ? 'In memory · ' : ''}Gen ${g + 1}${par ? ` · child of ${esc(par.name)}` : ''}</span></span></li>`;
  }).join('') : '<li class="empty" role="option" aria-disabled="true">No matches</li>';
  sList.hidden = false; sInput.setAttribute('aria-expanded', 'true');
});
sInput.addEventListener('keydown', e => {
  if (sList.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); sIdx = Math.max(0, Math.min(sItems.length - 1, sIdx + (e.key === 'ArrowDown' ? 1 : -1)));
    sList.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === sIdx)));
    sInput.setAttribute('aria-activedescendant', `sr-${sIdx}`); sList.querySelector(`#sr-${sIdx}`)?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter' && sItems.length) { e.preventDefault(); pickSearch(sItems[Math.max(0, sIdx)].id); }
  else if (e.key === 'Escape') sList.hidden = true;
});
sList.addEventListener('click', e => { const li = e.target.closest('li[data-id]'); if (li) pickSearch(li.dataset.id); });
document.addEventListener('click', e => { if (!e.target.closest('.search')) sList.hidden = true; });
function pickSearch(id) { sList.hidden = true; sInput.value = ''; sInput.setAttribute('aria-expanded', 'false'); reveal(id); }

/* ================= list view ================= */
function renderList() {
  const build = id => {
    const p = P(id), k = childIds(id), g = S.depth.get(id) || 0, dead = !!p.deceased;
    const head = `${dotHTML(id)}<span class="nm">${dead ? '† ' : ''}${esc(p.name)}</span>
      <span class="ct">${dead ? 'In memory' + (p.deathDate ? ' · ' + year(p.deathDate) : '') + (k.length ? ' · ' : '') : ''}${k.length ? plural(k.length, 'child') : ''}</span>
      <button class="btn ghost small" data-open="${id}" aria-label="Details for ${esc(p.name)}">Details</button>`;
    return k.length ? `<li><details ${g < 1 ? 'open' : ''}><summary class="${dead ? 'is-mem' : ''}">${head}</summary><ul>${k.map(build).join('')}</ul></details></li>`
      : `<li><div class="leaf ${dead ? 'is-mem' : ''}">${head}</div></li>`;
  };
  $('#list-root').innerHTML = S.rootId ? `<ul>${build(S.rootId)}</ul>` : '';
}
$('#list-root').addEventListener('click', e => { const b = e.target.closest('[data-open]'); if (!b) return; e.preventDefault(); openPanel(b.dataset.open); });

/* ================= stats & legend ================= */
function renderLegend(maxGen) {
  $('#legend').innerHTML = Array.from({ length: maxGen + 1 }, (_, g) => `<span style="--c:${genColor(g)}"><i></i>Gen ${g + 1}</span>`).join('') + '<span><i class="mem"></i>† In memory</span>';
}
function countUp(el, to) {
  const from = +el.textContent || 0; if (reduceMotion || from === to) { el.textContent = to; return; }
  d3.select(el).transition().duration(1200).ease(d3.easeCubicOut).tween('text', () => { const i = d3.interpolateRound(from, to); return t => el.textContent = i(t); });
}

/* ================= people feed ================= */
onSnapshot(collection(db, 'persons'), snap => {
  S.persons.clear(); S.kids.clear();
  snap.forEach(d => S.persons.set(d.id, { id: d.id, ...d.data() }));
  let root = null;
  for (const p of S.persons.values()) {
    if (!p.parentId || !S.persons.has(p.parentId)) { if (!root || p.id === 'root') root = p.id; continue; }
    if (!S.kids.has(p.parentId)) S.kids.set(p.parentId, []);
    S.kids.get(p.parentId).push(p.id);
  }
  for (const arr of S.kids.values()) arr.sort((a, b) => (P(a).order ?? 0) - (P(b).order ?? 0) || P(a).name.localeCompare(P(b).name));
  S.rootId = root; S.depth.clear();
  let maxGen = 0, families = 0, memory = 0;
  const st = root ? [[root, 0]] : [];
  while (st.length) { const [id, g] = st.pop(); S.depth.set(id, g); maxGen = Math.max(maxGen, g); if (childIds(id).length) families++; if (P(id).deceased) memory++; childIds(id).forEach(c => st.push([c, g + 1])); }
  countUp($('#stat-people'), S.persons.size); countUp($('#stat-gens'), maxGen + 1);
  countUp($('#stat-families'), families); countUp($('#stat-memory'), memory);
  renderLegend(maxGen);
  if (S.firstRender && root) {
    S.firstRender = false;
    S.expanded = new Set([root, ...childIds(root)]);
    const m = location.hash.match(/p=([\w-]+)/);
    update(root, true); hideSplash();
    setTimeout(() => (m && S.persons.has(m[1])) ? reveal(m[1]) : focusOn(root, { frac: 0.1, k: innerWidth < 700 ? 0.55 : 0.8 }), 300);
  } else {
    for (const id of [...S.expanded]) if (!S.persons.has(id)) S.expanded.delete(id);
    if (S.selected && !S.persons.has(S.selected)) S.selected = null;
    update(null, true); refreshPanel();
    if (S.view === 'list') renderList();
    if (S.view === 'admin') renderAdmin();
  }
}, err => { console.error(err); hideSplash(); toast('Could not load the family tree. Check your connection and refresh.', true); });

applySettings(false);
renderAccount(); renderBanner();

/* ================= PWA ================= */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
let deferredPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; $('#install-btn').hidden = false; });
$('#install-btn').onclick = async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('#install-btn').hidden = true; };
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (isIOS && !standalone && !localStorage.getItem('ft-ios-hint')) setTimeout(() => { toast('Install on iPhone: tap Share, then “Add to Home Screen”'); localStorage.setItem('ft-ios-hint', '1'); }, 6000);
