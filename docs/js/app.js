/* Okalyashanu Family Tree — main app */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut, reauthenticateWithPopup, signInAnonymously, updateProfile
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, addDoc, updateDoc, setDoc, deleteDoc, getDoc, writeBatch, serverTimestamp,
  query, where, orderBy, limitToLast, limit, getDocs, getDocsFromCache, Timestamp, arrayUnion, arrayRemove, deleteField
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getMessaging, getToken, deleteToken, isSupported as messagingSupported } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js';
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

const S = { activity: [],
  persons: new Map(), kids: new Map(), depth: new Map(), rootId: null,
  expanded: new Set(), selected: null, pos: new Map(), tab: 'tree', firstRender: true, view: 'tree',
  user: null, email: null, isAdmin: false, isOverall: false, perms: new Set(), roleReqs: [], staff: [], adminsList: [], myRoleReq: null, myPersonId: null, helps: [], myClaim: null, ownerReady: false,
  thumbs: new Map(), fullPhotos: new Map(),
  members: [], annParts: {}, ann: new Map(), myReports: [], myHelpReqs: [],
  claims: [], helpReqs: [], reports: [], profiles: new Map(), vols: [], stats: {}, isElder: false, elders: new Map(), noms: [], myNoms: [],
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
const isEditor = () => S.isAdmin || S.isElder || can('tree');
// Admin services that the overall admin can give to a member (or full admin access).
function can(k) { return !!S.isAdmin || !!(S.perms && S.perms.has(k)); }
function hasDesk() { return !!S.isAdmin || !!(S.perms && S.perms.size); }        // admin or approved Onkungulu Yezimo
const canAddChild = id => isEditor() || manages(id);
const canEdit = id => isEditor() || manages(id) || manages(P(id)?.parentId);
const canPhoto = id => isEditor() || manages(id) || manages(P(id)?.parentId);
const canSeePhotos = () => S.isAdmin || isMember();

/* ================= toast ================= */
let toastT;
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast'; try { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } catch { /* older browser: plain fixed box */ }
  void t.offsetWidth; t.className = 'toast show' + (err ? ' err' : '');
  if ($('#panel').open) $('#panel-live').textContent = msg;
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = 'toast'; toastT = setTimeout(() => { try { t.hidePopover(); } catch { /* not shown */ } }, 300); }, 4200);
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
function setTopVar() {}
addEventListener('resize', setTopVar);
function applySettings(rerender = true) {
  document.documentElement.style.setProperty('--scale', S.settings.scale);
  document.documentElement.classList.toggle('hc', !!S.settings.hc);
  $('#contrast').setAttribute('aria-pressed', String(!!S.settings.hc));
  document.querySelector('meta[name=theme-color]').content = S.settings.hc ? '#000000' : '#ffffff';
  setTopVar();
  if (rerender && S.rootId) rebuildTree();
}
function bumpScale(d) {
  const i = SCALES.indexOf(+S.settings.scale);
  S.settings.scale = SCALES[Math.max(0, Math.min(SCALES.length - 1, (i < 0 ? 1 : i) + d))];
  saveSettings(); applySettings(); toast(`Text size ${Math.round(S.settings.scale * 100)}%`);
}
$('#text-inc').onclick = () => bumpScale(1);
$('#text-dec').onclick = () => bumpScale(-1);
$('#contrast').onclick = () => { S.settings.hc = !S.settings.hc; saveSettings(); applySettings(); toast(S.settings.hc ? 'High contrast on' : 'High contrast off'); };

/* ================= pearl millet tree (D3, pan + zoom) ================= */
const svg = d3.select('#tree');
svg.append('defs').html(`
  <linearGradient id="mHead" x1="0" x2="1"><stop offset="0" stop-color="#a86b08"/><stop offset=".28" stop-color="#e3a92a"/><stop offset=".55" stop-color="#ffe08a"/><stop offset=".8" stop-color="#e0a521"/><stop offset="1" stop-color="#9a6206"/></linearGradient>
  <linearGradient id="mHeadMem" x1="0" x2="1"><stop offset="0" stop-color="#4d5157"/><stop offset=".5" stop-color="#c3c6cc"/><stop offset="1" stop-color="#555960"/></linearGradient>
  <pattern id="mGrain" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><circle cx="2" cy="2" r="2" fill="#fff6cf" opacity=".6"/><circle cx="5.5" cy="5.5" r="1.8" fill="#6b4000" opacity=".3"/></pattern>
  <radialGradient id="mGlow"><stop offset="0" stop-color="#ffd76a" stop-opacity=".9"/><stop offset=".6" stop-color="#ffd76a" stop-opacity=".35"/><stop offset="1" stop-color="#ffd76a" stop-opacity="0"/></radialGradient>
  <radialGradient id="mSoil" cy=".2" r=".8"><stop offset="0" stop-color="#9a6a35"/><stop offset="1" stop-color="#5a3816"/></radialGradient>
  <linearGradient id="mLeaf" x1="0" x2="1"><stop offset="0" stop-color="#3c7a1e"/><stop offset="1" stop-color="#8cc44a"/></linearGradient>
  <clipPath id="avClip" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath>`);
const gRoot = svg.append('g');
const gSoil = gRoot.append('g').attr('class', 'soil');
const gLinks = gRoot.append('g');
const gLeaves = gRoot.append('g');
const gNodes = gRoot.append('g');
const gFx = gRoot.append('g').attr('pointer-events', 'none');
const zoom = d3.zoom().extent(() => { const { w, h } = visibleBox(); return [[0, 0], [w, h]]; }).scaleExtent([0.12, 2.5]).on('zoom', e => gRoot.attr('transform', e.transform));
svg.call(zoom).on('dblclick.zoom', null);

function dims() {
  const s = +S.settings.scale;
  const HW = 24 * s, HH = 30 * s, ST = 12 * s, LW = 184 * s, LH = 60 * s, LY = 12 * s;
  return { s, HW, HH, ST, LW, LH, LY, gapX: LW + 26 * s, gapY: HH + ST + LH + LY + 58 * s };
}
function splitName(name, max) {
  if (name.length <= max) return [name];
  let a = '';
  for (const w of name.split(' ')) { if ((a + ' ' + w).trim().length > max) break; a = (a + ' ' + w).trim(); }
  if (!a) a = name.slice(0, max);
  let b = name.slice(a.length).trim(); if (b.length > max) b = b.slice(0, max - 1) + '…';
  return [a, b];
}
// stems run from the top of the parent's millet head up to the base of the child's stalk
const headTop = p => { const { ST, HH, s } = dims(); return { x: p.x, y: p.y - ST - HH - 6 * s }; };
function stemPts(a, b) { const t = headTop(a), m = (t.y + b.y) / 2; return [t, { x: t.x, y: m }, { x: b.x, y: m }, b]; }
const stemPath = (a, b) => { const [p0, p1, p2, p3] = stemPts(a, b); return `M${p0.x},${p0.y}C${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y}`; };
function bez(P, t) {
  const u = 1 - t, f = (k) => u * u * u * P[0][k] + 3 * u * u * t * P[1][k] + 3 * u * t * t * P[2][k] + t * t * t * P[3][k];
  const g = (k) => 3 * u * u * (P[1][k] - P[0][k]) + 6 * u * t * (P[2][k] - P[1][k]) + 3 * t * t * (P[3][k] - P[2][k]);
  return { x: f('x'), y: f('y'), a: Math.atan2(g('y'), g('x')) * 180 / Math.PI };
}
function leafTransform(a, b, side) {
  const { s } = dims(), q = bez(stemPts(a, b), 0.3);
  return `translate(${q.x},${q.y}) rotate(${q.a + (side ? 58 : -58)}) scale(${s * .9}${side ? '' : ',' + s * -.9})`;
}
const LEAF_D = 'M0,0 C10,-9 30,-13 52,-7 C34,-3 14,5 0,0Z';
const scrPos = d => ({ x: d.x, y: -d.y });

function update(sourceId, animate = true) { drawTree(sourceId, animate); scheduleTreeSave(); }
function drawTree(sourceId, animate = true) {
  if (!S.rootId) return;
  const { s, HW, HH, ST, LW, LH, LY, gapX, gapY } = dims();
  const dur = animate && !reduceMotion ? 600 : 0;
  const root = d3.hierarchy(S.rootId, id => (S.expanded.has(id) ? childIds(id) : null));
  d3.tree().nodeSize([gapX, gapY]).separation((a, b) => (a.parent === b.parent ? 1 : 1.2))(root);
  const nodes = root.descendants(), links = root.links();
  const newPos = new Map(nodes.map(d => [d.data, scrPos(d)]));
  const src = sourceId && (newPos.get(sourceId) || S.pos.get(sourceId));
  const srcOld = sourceId && (S.pos.get(sourceId) || newPos.get(sourceId));
  const hiSet = new Set(S.selected ? [...ancestors(S.selected), S.selected] : []);
  const from = d => S.pos.get(d.source.data) || srcOld || scrPos(d.source);

  // soil & roots under the family root
  gSoil.selectAll('*').remove();
  gSoil.attr('transform', `translate(0,${LY + LH + 26 * s})`).html(`
    <path class="root-line" d="M0,0 C-20,30 -70,40 -110,80 M0,0 C10,40 -10,70 0,120 M0,0 C25,30 70,45 120,70 M-40,30 C-60,50 -55,75 -75,95 M45,32 C60,55 80,60 95,95" transform="scale(${s})"/>
    <ellipse class="mound" cx="0" cy="0" rx="${300 * s}" ry="${30 * s}" fill="url(#mSoil)"/>
    <ellipse cx="0" cy="${-6 * s}" rx="${200 * s}" ry="${10 * s}" fill="#b8844b" opacity=".5"/>`);

  // stems
  const link = gLinks.selectAll('path.stem').data(links, d => d.target.data);
  const linkEnter = link.enter().append('path').attr('class', 'stem').attr('d', d => { const o = from(d); return stemPath(o, o); });
  link.merge(linkEnter)
    .classed('hi', d => hiSet.has(d.target.data)).classed('mem', d => isDead(d.target.data))
    .attr('stroke-width', d => Math.max(3, 9 - d.target.depth) * s)
    .transition().duration(dur).ease(d3.easeCubicOut).attr('d', d => stemPath(scrPos(d.source), scrPos(d.target)));
  link.exit().transition().duration(dur * .8).ease(d3.easeCubicIn).attr('d', () => { const o = src || { x: 0, y: 0 }; return stemPath(o, o); }).remove();

  // leaves on the stems
  const leaf = gLeaves.selectAll('path.leaf').data(links, d => d.target.data);
  const leafEnter = leaf.enter().append('path').attr('class', 'leaf').attr('d', LEAF_D)
    .attr('transform', d => { const o = from(d); return `translate(${o.x},${o.y - ST - HH}) scale(0)`; });
  leaf.merge(leafEnter).classed('mem', d => isDead(d.target.data))
    .transition().delay(dur * .35).duration(dur).ease(d3.easeBackOut.overshoot(1.4))
    .attr('transform', d => leafTransform(scrPos(d.source), scrPos(d.target), childIds(d.source.data).indexOf(d.target.data) % 2));
  leaf.exit().transition().duration(dur * .5).attr('transform', () => { const o = src || { x: 0, y: 0 }; return `translate(${o.x},${o.y - ST - HH}) scale(0)`; }).remove();

  // millet heads
  hideTip(); const node = gNodes.selectAll('g.node').data(nodes, d => d.data);
  const enter = node.enter().append('g').attr('class', 'node grow').attr('tabindex', 0).attr('role', 'button')
    .attr('transform', d => { const o = (d.parent && S.pos.get(d.parent.data)) || srcOld || scrPos(d); return `translate(${o.x},${o.y}) scale(.3)`; })
    .attr('opacity', 0)
    .on('click', (e, d) => { hideTip(); onNodeActivate(d.data, e); })
    .on('mouseenter', (e, d) => showTip(d.data, e)).on('mousemove', e => moveTip(e)).on('mouseleave', hideTip)
    .on('focus', (e, d) => showTip(d.data, e)).on('blur', hideTip)
    .on('keydown', (e, d) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNodeActivate(d.data, e); } });
  enter.append('ellipse').attr('class', 'glow').attr('fill', 'url(#mGlow)');
  enter.append('path').attr('class', 'stalk');
  const head = enter.append('g').attr('class', 'head');
  head.append('path').attr('class', 'awns');
  head.append('rect').attr('class', 'head-body');
  head.append('rect').attr('class', 'head-grain').attr('fill', 'url(#mGrain)');
  head.append('rect').attr('class', 'head-shine');
  const badge = enter.append('g').attr('class', 'kids-badge'); badge.append('circle'); badge.append('text');
  const lab = enter.append('g').attr('class', 'label');
  lab.append('rect').attr('class', 'card');
  lab.append('circle').attr('class', 'av-bg');
  lab.append('text').attr('class', 'ini');
  lab.append('image').attr('class', 'photo').attr('clip-path', 'url(#avClip)').attr('preserveAspectRatio', 'xMidYMid slice');
  lab.append('text').attr('class', 'name');
  lab.append('text').attr('class', 'sub');
  for (const [cls, txt] of [['tag-mem', '† IN MEMORY'], ['tag-me', 'YOU'], ['tag-help', 'HELPING']]) {
    const t = lab.append('g').attr('class', `tag ${cls}`); t.append('rect'); t.append('text').text(txt);
  }
  enter.append('title');

  const all = node.merge(enter);
  all.each(function (d) {
    const id = d.data, p = P(id), g = d3.select(this);
    const gen = S.depth.get(id) || 0, dead = !!p.deceased, kids = childIds(id).length, open = S.expanded.has(id) && kids > 0;
    const me = S.myPersonId === id, helping = S.helps.includes(id);
    const thumb = canSeePhotos() ? thumbOf(id) : null;
    const lines = splitName((dead ? '† ' : '') + p.name, 17);
    const hw = HW * (kids ? 1 : .84), hh = HH * (kids ? 1 : .84);
    g.attr('style', `--c:${genColor(gen)}`)
      .classed('open', open).classed('leafy', !kids).classed('selected', S.selected === id).classed('me', me).classed('helping', helping).classed('deceased', dead).classed('hi', hiSet.has(id))
      .attr('aria-label', `${p.name}.${dead ? ' Deceased, in loving memory' + (p.deathDate ? ', passed away ' + fmtDate(p.deathDate) : '') + '.' : ''} Generation ${gen + 1}. ${kids ? plural(kids, 'child') + (open ? ', shown' : ', hidden') : 'No children recorded'}.${me ? ' This is you.' : ''}${helping ? ' You are helping this person.' : ''}`)
      .attr('aria-expanded', kids ? String(open) : null);
    g.select('.glow').attr('cx', 0).attr('cy', -ST - hh / 2).attr('rx', hw * 2.4).attr('ry', hh * .95);
    g.select('.stalk').attr('d', `M0,${LY}L0,${-ST}`).attr('stroke-width', 3.5 * s);
    g.select('.head-body').attr('x', -hw / 2).attr('y', -ST - hh).attr('width', hw).attr('height', hh).attr('rx', hw / 2);
    g.select('.head-grain').attr('x', -hw / 2).attr('y', -ST - hh).attr('width', hw).attr('height', hh).attr('rx', hw / 2);
    g.select('.head-shine').attr('x', -hw * .26).attr('y', -ST - hh + hh * .18).attr('width', hw * .18).attr('height', hh * .42).attr('rx', hw * .09);
    let awns = '';
    // short bristles all round a near-circular head
    const cy0 = -ST - hh / 2, rx = hw / 2, ry = hh / 2;
    for (let i = 0; i < 14; i++) {
      const ang = Math.PI * (1.05 + i * 0.9 / 13); const ex = Math.cos(ang) * rx, ey = Math.sin(ang) * ry;
      awns += `M${ex},${cy0 + ey}l${Math.cos(ang) * 3.5 * s},${Math.sin(ang) * 3.5 * s}`; }
    g.select('.awns').attr('d', awns).attr('stroke-width', 1.4 * s);
    const b = g.select('.kids-badge').style('display', kids ? null : 'none').attr('transform', `translate(${hw / 2 + 5 * s},${-ST - hh + 4 * s})`);
    b.select('circle').attr('r', 9.5 * s);
    b.select('text').attr('font-size', (kids > 99 ? 8 : 10) * s).text(open ? '−' : kids);
    // name card tied to the stalk
    const L = g.select('.label').attr('transform', `translate(0,${LY})`);
    L.select('.card').attr('x', -LW / 2).attr('y', 0).attr('width', LW).attr('height', LH).attr('rx', LH / 2);
    const ar = LH / 2 - 7 * s, ax = -LW / 2 + LH / 2 + 1 * s, ay = LH / 2;
    L.select('.av-bg').attr('cx', ax).attr('cy', ay).attr('r', ar);
    L.select('.ini').attr('x', ax).attr('y', ay).attr('font-size', 13 * s).text(initials(p.name)).style('display', thumb ? 'none' : null);
    L.select('.photo').attr('x', ax - ar).attr('y', ay - ar).attr('width', 2 * ar).attr('height', 2 * ar).attr('href', thumb || null).style('display', thumb ? null : 'none');
    const tx = ax + ar + 8 * s, nameT = L.select('.name').attr('font-size', 13.5 * s);
    nameT.selectAll('tspan').remove();
    const y0 = lines.length > 1 ? 17 * s : 23 * s;
    lines.forEach((ln, i) => nameT.append('tspan').attr('x', tx).attr('y', y0 + i * 15 * s).attr('dominant-baseline', 'central').text(ln));
    L.select('.sub').attr('x', tx).attr('y', (lines.length > 1 ? 47 : 41) * s).attr('dominant-baseline', 'central').attr('font-size', 11 * s)
      .text(dead ? `In memory${p.deathDate ? ' · † ' + year(p.deathDate) : ''}` : `Gen ${gen + 1}${kids ? ' · ' + plural(kids, 'child') : ''}`);
    let cx = LW / 2 - 10 * s;
    for (const [cls, on, w] of [['tag-mem', dead, 96], ['tag-me', me, 44], ['tag-help', helping, 74]]) {
      const t = g.select('.' + cls).style('display', on ? null : 'none'); if (!on) continue;
      const ww = w * s; cx -= ww / 2;
      t.attr('transform', `translate(${cx},0)`);
      t.select('rect').attr('x', -ww / 2).attr('y', -10 * s).attr('width', ww).attr('height', 20 * s).attr('rx', 10 * s);
      t.select('text').attr('font-size', 10 * s);
      cx -= ww / 2 + 5 * s;
    }
    g.select('title').text(`${dead ? '† ' : ''}${p.name} — ${kids ? (open ? 'click to fold the branch' : 'click to grow the branch') : 'no children recorded'}`);
  });

  all.transition().duration(dur).ease(d3.easeBackOut.overshoot(.9)).attr('transform', d => { const q = scrPos(d); return `translate(${q.x},${q.y}) scale(1)`; }).attr('opacity', 1);
  if (dur) enter.transition().delay((d, i) => Math.min(i * 30, 360)).duration(dur).ease(d3.easeBackOut.overshoot(1.1))
    .attr('transform', d => { const q = scrPos(d); return `translate(${q.x},${q.y}) scale(1)`; }).attr('opacity', 1);
  setTimeout(() => enter.classed('grow', false), dur + 900);
  node.exit().transition().duration(dur * .8).ease(d3.easeCubicIn)
    .attr('transform', () => { const o = src || { x: 0, y: 0 }; return `translate(${o.x},${o.y}) scale(.2)`; }).attr('opacity', 0).remove();
  gNodes.selectAll('g.node').sort((a, b) => (b.depth - a.depth) || (a.x - b.x));
  S.pos = newPos;
  renderCrumbs();
}
function rebuildTree() { gNodes.selectAll('*').remove(); gLinks.selectAll('*').remove(); gLeaves.selectAll('*').remove(); S.pos.clear(); update(null, false); }

function burst(id) {
  if (reduceMotion) return;
  const p = S.pos.get(id); if (!p) return;
  const { s, ST, HH } = dims(), dead = isDead(id);
  const cx = p.x, cy = p.y - ST - HH / 2;
  gFx.append('ellipse').attr('class', 'ripple').attr('cx', cx).attr('cy', cy).attr('rx', 20 * s).attr('ry', 50 * s).attr('opacity', .9)
    .transition().duration(750).ease(d3.easeCubicOut).attr('rx', 80 * s).attr('ry', 130 * s).attr('opacity', 0).remove();
  const colors = dead ? ['#ffffff', '#c3c6cc', '#8d9199'] : ['#ffe08a', '#e3a92a', '#fff6cf', '#8cc44a'];
  for (let i = 0; i < 18; i++) {
    const a = (Math.PI * 2 * i) / 18 + Math.random() * .3, d = (60 + Math.random() * 60) * s;
    gFx.append('ellipse').attr('class', 'spark').attr('cx', cx).attr('cy', cy).attr('rx', (2.5 + Math.random() * 2) * s).attr('ry', (3.5 + Math.random() * 2) * s)
      .attr('fill', colors[i % colors.length])
      .transition().duration(700 + Math.random() * 300).ease(d3.easeCubicOut)
      .attr('cx', cx + Math.cos(a) * d).attr('cy', cy + Math.sin(a) * d + 20 * s).attr('rx', 0).attr('ry', 0).remove();
  }
}
let treeBox = null;                               // where the tree is heading while its block slides
function visibleBox() { const box = treeBox || svg.node().getBoundingClientRect(); return { box, w: Math.max(120, box.width), h: Math.max(160, box.height) }; }
function focusOn(id, { k, dur = 750, fy = .55 } = {}) {
  const p = S.pos.get(id); if (!p) return;
  const { box, w, h } = visibleBox(); if (!box.width) return;
  const { ST, HH } = dims();
  const cur = d3.zoomTransform(svg.node());
  const scale = k ?? Math.max(cur.k, box.width < 700 ? .6 : .8);
  const tx = w / 2 - p.x * scale, ty = h * fy - (p.y - ST - HH / 2) * scale;
  svg.transition().duration(reduceMotion ? 0 : dur).ease(d3.easeCubicInOut).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
}
// Show a person together with their children, as large as the space beside (or above) their window allows.
function focusBranch(id) {
  const p = S.pos.get(id), { box, w, h } = visibleBox(); if (!p || !box.width) return;
  const { ST, HH, LW, LH, LY } = dims(), small = w < 560;
  const pts = [p, ...(S.expanded.has(id) ? childIds(id) : []).map(c => S.pos.get(c)).filter(Boolean)], xs = pts.map(q => q.x), ys = pts.map(q => q.y);
  const x0 = Math.min(...xs) - LW / 2, x1 = Math.max(...xs) + LW / 2, y0 = Math.min(...ys) - ST - HH, y1 = Math.max(...ys) + LY + LH;
  const top = 60, side = small ? 10 : 24, low = small ? 12 : 24, fw = w - 2 * side, fh = Math.max(90, h - top - low);
  const least = small ? .4 : .34, fit = Math.min(fw / (x1 - x0), fh / (y1 - y0)), k = Math.max(least, Math.min(fit, 1.1, Math.max(d3.zoomTransform(svg.node()).k, .8)));
  const cx = (x1 - x0) * k > fw + 1 ? p.x : (x0 + x1) / 2;                       // a very wide family: keep the parent in the middle
  svg.transition().duration(reduceMotion ? 0 : 750).ease(d3.easeCubicInOut).call(zoom.transform, d3.zoomIdentity.translate(w / 2 - cx * k, top + fh / 2 - (y0 + y1) / 2 * k).scale(k));
}
function fitAll(maxK = 1.1) {
  const b = gRoot.node().getBBox(); if (!b.width) return;
  const { w, h } = visibleBox();
  const k = Math.min(maxK, .92 / Math.max(b.width / w, b.height / h));
  svg.transition().duration(reduceMotion ? 0 : 750).call(zoom.transform, d3.zoomIdentity.translate(w / 2 - (b.x + b.width / 2) * k, h / 2 - (b.y + b.height / 2) * k).scale(k));
}
$('#zoom-in').onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1.3);
$('#zoom-out').onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1 / 1.3);
$('#zoom-fit').onclick = () => fitAll();
function collapseAll() { closePanel(); S.expanded = new Set([S.rootId]); S.selected = null; update(S.rootId); setTimeout(() => fitAll(1), 60); }
$('#collapse-all').onclick = () => { collapseAll(); toast('Folded back to the first generations'); };

/* ----- tree tools: expand all, one branch at a time, full screen ----- */
function expandAll() {
  const n = [...S.persons.keys()].filter(id => childIds(id).length);
  S.expanded = new Set([S.rootId, ...n]); update(S.rootId); setTimeout(() => fitAll(1), 80);
  toast('Every branch is open. Use the zoom buttons or pinch to look closer');
}
$('#expand-all').onclick = expandAll;
// Keep only the chosen person's line open (the rest of the tree folds away).
function keepOnly(id) { S.expanded = new Set([S.rootId, ...ancestors(id), id]); }
S.oneBranch = localStorage.getItem('ft-onebranch') === '1';
function setOneBranch(on, quiet) {
  S.oneBranch = on; try { localStorage.setItem('ft-onebranch', on ? '1' : '0'); } catch {}
  $('#one-branch').setAttribute('aria-pressed', String(on));
  if (quiet) return;
  if (on && S.selected && S.persons.has(S.selected)) { keepOnly(S.selected); update(S.selected); setTimeout(() => focusOn(S.selected), 80); }
  toast(on ? 'One branch at a time: opening a person folds the other branches' : 'Branches now stay open as you explore');
}
setOneBranch(S.oneBranch, true);
$('#one-branch').onclick = () => setOneBranch(!S.oneBranch);
const isTreeFull = () => document.body.classList.contains('tree-full');
function setTreeFull(on) {
  if (on === isTreeFull()) return;
  if (on) { if (S.view !== 'tree') setView('tree'); if (S.tab !== 'tree') { S.tab = 'tree'; setTabs(); } }
  document.body.classList.toggle('tree-full', on);
  const b = $('#tree-full'); b.setAttribute('aria-pressed', String(on));
  b.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#${on ? 'i-exitfull' : 'i-full'}"/></svg><span>${on ? 'Exit full screen' : 'Full screen'}</span>`;
  b.title = on ? 'Back to the normal page' : 'Show the tree on the whole screen';
  if (on) { const el = document.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {}); }
  else if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
  hideTip(); setTimeout(() => (S.selected && S.pos.get(S.selected) ? (docked() ? focusBranch : focusOn)(S.selected) : fitAll(1)), 250);
  if (docked()) { splitTree(docked()); if (!on) alignTree(); }
  if (on) toast(matchMedia('(hover: none)').matches ? 'Drag to move, pinch to zoom. Swipe down from the top edge to leave full screen' : 'Drag to move, scroll to zoom. Press Esc to leave full screen');
}
// Leave full screen by swiping down from the top edge of the screen (touch screens).
let fsSwipe = null;
window.addEventListener('touchstart', e => { if (!isTreeFull() || e.touches.length !== 1) return; const t = e.touches[0];
  if (t.clientY < 56) { fsSwipe = { x: t.clientX, y: t.clientY }; e.stopPropagation(); } else fsSwipe = null; }, { capture: true, passive: true });
window.addEventListener('touchend', e => { if (!fsSwipe || !isTreeFull()) return; const t = e.changedTouches[0];
  if (t.clientY - fsSwipe.y > 80 && Math.abs(t.clientX - fsSwipe.x) < 90) setTreeFull(false); fsSwipe = null; }, { capture: true, passive: true });
{
}
// Map-style moving around: double-click empty space to zoom in there (Shift to zoom out); in full screen, arrow keys pan and + / − zoom.
svg.on('dblclick.mapzoom', e => { if (e.target.closest && e.target.closest('g.node')) return; e.preventDefault();
  svg.transition().duration(reduceMotion ? 0 : 300).call(zoom.scaleBy, e.shiftKey ? 1 / 1.7 : 1.7, d3.pointer(e, svg.node())); });
document.addEventListener('keydown', e => {
  if (!isTreeFull() || e.ctrlKey || e.metaKey || e.altKey || (e.target.closest && e.target.closest('input, textarea, select, dialog, g.node, .panel'))) return;
  const k = d3.zoomTransform(svg.node()).k, step = 90 / k;
  const mv = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
  if (mv) { e.preventDefault(); svg.transition().duration(160).call(zoom.translateBy, mv[0], mv[1]); }
  else if (e.key === '+' || e.key === '=') { e.preventDefault(); svg.transition().duration(250).call(zoom.scaleBy, 1.3); }
  else if (e.key === '-' || e.key === '_') { e.preventDefault(); svg.transition().duration(250).call(zoom.scaleBy, 1 / 1.3); }
});
$('#tree-full').onclick = () => setTreeFull(!isTreeFull());
['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, () => { if (!(document.fullscreenElement || document.webkitFullscreenElement) && isTreeFull()) setTreeFull(false); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && isTreeFull() && !document.querySelector('dialog[open]')) setTreeFull(false); });

function onNodeActivate(id, ev) {
  const has = childIds(id).length > 0, open = has && S.expanded.has(id), again = S.selected === id;
  const fold = open && (again || !!ev?.target?.closest?.('.kids-badge')), shut = fold || (!has && again && panelOpen());   // folding never opens the menu
  if (fold) collapse(id); else if (has) { if (S.oneBranch) keepOnly(id); S.expanded.add(id); }
  S.selected = id; update(id); burst(id);
  if (shut) closePanel(); else openPanel(id);
  setTimeout(() => shut ? focusOn(id) : focusBranch(id), 60);
  if (ev?.type === 'keydown') setTimeout(() => gNodes.selectAll('g.node').filter(d => d.data === id).node()?.focus(), 650);
}
function collapse(id) { const st = [id]; while (st.length) { const c = st.pop(); S.expanded.delete(c); st.push(...childIds(c)); } }
function openBranch(id) {
  if (!S.persons.has(id)) return;
  if (S.oneBranch) keepOnly(id); else { ancestors(id).forEach(a => S.expanded.add(a)); S.expanded.add(id); }
  S.selected = id;
  if (S.view !== 'tree') setView('tree');
  if (S.tab !== 'tree') { S.tab = 'tree'; setTabs(); }
  update(id); setTimeout(() => { focusBranch(id); burst(id); }, 80);
  alignTree();
}
function reveal(id) { openBranch(id); openPanel(id); }

/* ----- remember each signed-in person's unfolded tree (this device + their account) ----- */
let treeSaveT = 0, treeLastSaved = '';
const treeKey = () => 'ft-tree:' + S.email;
function mergeSavedTree() {
  const ids = (S.savedTree?.ids || []).filter(id => S.persons.has(id));
  ids.forEach(id => { S.expanded.add(id); ancestors(id).forEach(a => S.expanded.add(a)); });
  return ids.length > 0;
}
function applySavedTree() {
  if (!S.rootId || S.firstRender || !mergeSavedTree()) return;
  update(S.rootId, false);
}
async function loadTreePrefs() {
  const em = S.email; S.savedTree = null; S.treePrefsReady = false; treeLastSaved = '';
  try { const l = JSON.parse(localStorage.getItem(treeKey()) || 'null'); if (l && Array.isArray(l.ids)) S.savedTree = l; } catch {}
  try {
    const d = await getDoc(doc(db, 'prefs', em));
    if (em !== S.email) return;
    if (d.exists()) { const x = d.data(), at = x.updatedAt?.toMillis?.() || 0;
      if (Array.isArray(x.expanded) && (!S.savedTree || at > (S.savedTree.at || 0))) S.savedTree = { ids: x.expanded, at }; }
  } catch {}
  if (em !== S.email) return;
  if (!/p=/.test(location.hash)) applySavedTree();
  S.treePrefsReady = true;
}
function scheduleTreeSave() {
  if (!S.email || !S.treePrefsReady || S.firstRender) return;
  clearTimeout(treeSaveT); treeSaveT = setTimeout(saveTree, 1500);
}
function saveTree() {
  if (!S.email) return;
  const ids = [...S.expanded].filter(id => id !== S.rootId && S.persons.has(id) && childIds(id).length).sort();
  const key = ids.join(','); if (key === treeLastSaved) return; treeLastSaved = key;
  try { localStorage.setItem(treeKey(), JSON.stringify({ ids, at: Date.now() })); } catch {}
  setDoc(doc(db, 'prefs', S.email), { expanded: ids.slice(0, 800), updatedAt: serverTimestamp() }).catch(e => console.warn('prefs', e.code || e));
}

/* ----- share a person: a link that opens the tree unfolded straight to them ----- */
const personLink = id => `${location.origin}${location.pathname}#p=${encodeURIComponent(id)}`;
async function sharePerson(id) {
  const p = P(id); if (!p) return;
  const url = personLink(id), title = `${p.name} in the family tree`;
  const text = `${isDead(id) ? 'In loving memory: ' : ''}${p.name}, generation ${(S.depth.get(id) || 0) + 1} of our family tree. Tap the link to see where they are in the tree:`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, text, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast(`Link to ${p.name} copied. Paste it in WhatsApp, SMS or email.`); }
  catch {
    formDialog({ title: 'Share this person', ok: 'Done', html: `<p class="lead">Copy this link and send it. It opens the family tree straight at <strong>${esc(p.name)}</strong>.</p>
      <input class="share-url" readonly value="${esc(url)}" onfocus="this.select()" style="width:100%;font-size:16px;padding:10px;border:1px solid var(--line);border-radius:8px">`, onSubmit: async () => {} });
  }
}
// A person link opened while the app is already running (installed app, pasted link, back/forward)
addEventListener('hashchange', () => {
  const v = location.hash.match(/view=(admin|news|chat|people|tree)/); if (v) { setView(v[1]); return; }
  const m = location.hash.match(/p=([\w-]+)/);
  if (m && S.persons.has(decodeURIComponent(m[1]))) { if (S.view !== 'tree') setView('tree'); reveal(decodeURIComponent(m[1])); }
});
function renderBranch() { if (!S.rootId) return; update(null, false); if (S.tab === 'list') renderOutline(); }

/* ----- hover card on a node: name, generation, marital status ----- */
const maritalText = p => p.married ? (p.spouse ? `Married to ${p.spouse}` : 'Married') : p.married === false ? 'Not married' : 'Marital status not recorded';
const nodeTip = Object.assign(document.createElement('div'), { className: 'node-tip', hidden: true }); nodeTip.setAttribute('role', 'tooltip'); document.body.appendChild(nodeTip);
function showTip(id, e) {
  const p = P(id); if (!p || (e.type === 'mouseenter' && matchMedia('(hover: none)').matches)) return;
  nodeTip.innerHTML = `<strong>${p.deceased ? '† ' : ''}${esc(p.name)}</strong><span>Generation ${(S.depth.get(id) || 0) + 1}${childIds(id).length ? ' · ' + plural(childIds(id).length, 'child') : ''}</span>
    <span class="nt-mar${p.married ? ' on' : ''}">${p.married ? '💍 ' : ''}${esc(maritalText(p))}</span>`;
  nodeTip.hidden = false; moveTip(e);
}
function moveTip(e) {
  if (nodeTip.hidden) return;
  let x, y; if (e.clientX !== undefined && e.type !== 'focus') { x = e.clientX + 16; y = e.clientY + 18; } else { const r = e.target.getBoundingClientRect(); x = r.right + 8; y = r.top; }
  nodeTip.style.left = Math.max(8, Math.min(x, innerWidth - nodeTip.offsetWidth - 8)) + 'px';
  nodeTip.style.top = Math.max(8, Math.min(y, innerHeight - nodeTip.offsetHeight - 8)) + 'px';
}
function hideTip() { nodeTip.hidden = true; }
/* ----- line of descent: the person, child of their parent, child of … down to generation 1 ----- */
function descentHTML(id) {
  const line = [id, ...ancestors(id).slice().reverse()], g = x => (S.depth.get(x) || 0) + 1;
  if (line.length === 1) return `<section class="p-section"><h3>Line of descent</h3><p class="help">${esc(P(id).name)} is the <strong>first generation</strong> of the family tree.</p></section>`;
  const first = P(id).name.split(' ')[0];
  return `<section class="p-section"><h3>Line of descent</h3>
    <p class="help">${esc(first)} descends through ${line.length - 1} generation${line.length === 2 ? '' : 's'} to the first generation.</p>
    <ol class="descent" aria-label="Line of descent of ${esc(P(id).name)}">${line.map((x, i) => `<li class="${i ? '' : 'self'}${i === line.length - 1 ? ' root' : ''}" style="--c:${genColor(g(x) - 1)}">
      ${i ? '<span class="born">child of</span>' : ''}
      ${i ? `<button data-go="${x}">${isDead(x) ? '† ' : ''}${esc(P(x).name)}</button>` : `<strong>${isDead(x) ? '† ' : ''}${esc(P(x).name)}</strong>`}
      <span class="gchip">Gen ${g(x)}${i === line.length - 1 ? ' · first generation' : ''}</span></li>`).join('')}</ol></section>`;
}
/* ----- lineage crumbs ----- */
function renderCrumbs() {
  const id = S.selected && S.persons.has(S.selected) ? S.selected : S.rootId; if (!id) return;
  $('#crumbs').innerHTML = [...ancestors(id), id].map(x => `<button data-go="${x}"${x === id ? ' aria-current="location"' : ''}>${isDead(x) ? '† ' : ''}${esc(P(x).name)}</button>`).join('');
  const cr = $('#crumbs'); cr.scrollLeft = cr.scrollWidth;
}
$('#crumbs').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) reveal(b.dataset.go); });

/* ----- tabs: tree / outline ----- */
function setTabs() {
  $('#tab-tree').setAttribute('aria-pressed', String(S.tab === 'tree')); $('#tab-list').setAttribute('aria-pressed', String(S.tab === 'list'));
  $('#tree-wrap').hidden = S.tab !== 'tree'; $('#list').hidden = S.tab !== 'list';
}
$('#tab-tree').onclick = () => { S.tab = 'tree'; setTabs(); };
$('#tab-list').onclick = () => { closePanel(); S.tab = 'list'; setTabs(); renderOutline(); };

/* ----- outline ----- */
let outlineIds = [];
function renderOutline() {
  const raw = $('#q').value.trim().toLowerCase(), q = raw.length >= 2 ? raw : '';
  const hit = s => q ? esc(s).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`) : esc(s);
  const memo = new Map();
  const keep = id => { if (!q) return true; if (memo.has(id)) return memo.get(id); const r = P(id).name.toLowerCase().includes(q) || childIds(id).some(keep); memo.set(id, r); return r; };
  outlineIds = [];
  const li = (id, depth) => {
    const k = outlineIds.push(id) - 1, all = childIds(id), kids = all.filter(keep), o = depth < 1 || !!q, dead = isDead(id);
    return `<li class="${o ? '' : 'c'}"><div>${all.length ? `<button class="tg" data-tg aria-expanded="${o}" aria-label="Show or hide children of ${esc(P(id).name)}">${o ? '−' : '+'}</button>` : '<span class="dotx" aria-hidden="true">•</span>'}<button class="n${dead ? ' mem' : ''}${id === S.selected ? ' on' : ''}" data-n="${k}">${dotHTML(id)}<span>${dead ? '† ' : ''}${hit(P(id).name)}</span><span class="ct">${dead ? 'In memory' : all.length ? plural(all.length, 'child') : ''}</span></button></div>${kids.length ? '<ul>' + kids.map(c => li(c, depth + 1)).join('') + '</ul>' : ''}</li>`;
  };
  $('#list').innerHTML = S.rootId && keep(S.rootId) ? '<ul>' + li(S.rootId, 0) + '</ul>' : `<p class="empty">No one matches “${esc(q)}”.</p>`;
}
$('#list').addEventListener('click', e => {
  const t = e.target.closest('[data-tg]');
  if (t) { const l = t.closest('li'); l.classList.toggle('c'); const o = !l.classList.contains('c'); t.textContent = o ? '−' : '+'; t.setAttribute('aria-expanded', String(o)); return; }
  const b = e.target.closest('[data-n]'); if (b) openPanel(outlineIds[+b.dataset.n]);
});

/* ----- search ----- */
const sInput = $('#q'), sList = $('#search-results');
let sIdx = -1, sItems = [];
sInput.addEventListener('input', () => {
  if (S.tab === 'list') { renderOutline(); sList.hidden = true; return; }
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

/* ----- stats & legend ----- */
function countUp(el, to) {
  const from = +el.textContent || 0; if (reduceMotion || from === to) { el.textContent = to; return; }
  d3.select(el).transition().duration(1200).ease(d3.easeCubicOut).tween('text', () => { const i = d3.interpolateRound(from, to); return t => el.textContent = i(t); });
}
function renderLegend(maxGen) {
  $('#legend').innerHTML = `<span><i class="lg-head"></i>Family branch: tap to grow</span><span><i class="lg-head mem"></i>† In memory</span>` +
    Array.from({ length: maxGen + 1 }, (_, g) => `<span style="--c:${genColor(g)}"><i class="lg-dot"></i>Gen ${g + 1}</span>`).join('');
}

/* ================= panel ================= */
const CANDLE = `<svg class="candle" viewBox="0 0 44 92" aria-hidden="true"><path class="flame" d="M22 3c6 8 7 13 7 16a7 7 0 0 1-14 0c0-3 1-8 7-16z" fill="#FEC017"/><path class="flame" d="M22 11c3 4 3.5 6.5 3.5 8a3.5 3.5 0 0 1-7 0c0-1.5.5-4 3.5-8z" fill="#fff" opacity=".85"/><rect x="20.5" y="26" width="3" height="7" fill="#1D1D1F"/><rect x="10" y="33" width="24" height="56" rx="4" fill="#FFFFFF" stroke="#1D1D1F" stroke-width="2.5"/></svg>`;
function btn(act, cls, ico, label) { return BTN(act, cls, ico, label); }
const BTN = (act, cls, ico, label) => `<button class="btn ${cls}" data-act="${act}"><svg class="ico" aria-hidden="true"><use href="#${ico}"/></svg>${label}</button>`;

let panelTrail = [], panelTimer;                 // people looked at before this one, for the Back button
/* Where the person's window goes. While the tree is on screen it is a floating card of its own next to the tree block: the block slides
   to the left edge and the card takes the right (computers, tablets and phones held sideways), or the card floats below the tree
   (upright phones). Elsewhere it is a pop-up. */
const sideFits = matchMedia('(min-width: 900px), (min-width: 560px) and (orientation: landscape)');
const docked = () => { const c = $('#panel').classList; return panelOpen() && c.contains('docked') ? (c.contains('side') ? 'side' : 'sheet') : ''; };
function splitTree(mode) {
  const w = $('#tree-wrap'), body = document.body;
  body.classList.toggle('split', !!mode); w.classList.toggle('split-side', mode === 'side'); w.classList.toggle('split-sheet', mode === 'sheet');
  body.classList.toggle('split-beside', mode === 'side');
  if (!mode) return;
  const block = $('#tree-block'), stage = $('#tree-stage'), main = $('#main');
  if (mode === 'side') { const pad = parseFloat(getComputedStyle(main).paddingLeft) || 16; stage.style.setProperty('--out', Math.max(0, stage.parentElement.getBoundingClientRect().left - pad) + 'px'); }
  const nav = $('.mainnav'), ns = getComputedStyle(nav), bottom = mode === 'side' && ns.position === 'fixed' && ns.visibility !== 'hidden' ? nav.offsetHeight : 0;
  const used = mode === 'sheet' ? $('#panel').offsetHeight + 16 : bottom + 2 * edgeGap() + (isTreeFull() ? 0 : block.offsetHeight - w.offsetHeight);
  w.style.setProperty('--vis', Math.max(mode === 'side' ? 220 : 160, innerHeight - barHeight() - used) + 'px');
}
const edgeGap = () => innerHeight < 500 ? 8 : 14;
// Slide the tree block from where it was to its new place, so the eye can follow it.
let slideAnims = [];
const treePlace = () => { const b = $('#tree-block').getBoundingClientRect(); return { x: b.left, w: b.width, h: $('#tree-wrap').offsetHeight }; };
function slideTree(from) {
  slideAnims.forEach(a => a.cancel()); slideAnims = []; treeBox = null;
  const to = treePlace(); if (reduceMotion || isTreeFull() || !from.w || !to.w || (Math.abs(from.w - to.w) < 2 && Math.abs(from.h - to.h) < 2)) return;
  treeBox = svg.node().getBoundingClientRect();
  const o = { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' };
  slideAnims = [$('#tree-block').animate([{ width: from.w + 'px', marginLeft: from.x - to.x + 'px' }, { width: to.w + 'px', marginLeft: '0px' }], o), $('#tree-wrap').animate([{ height: from.h + 'px', maxHeight: 'none' }, { height: to.h + 'px', maxHeight: 'none' }], o)];
  const mine = slideAnims; mine[0].onfinish = () => { if (mine === slideAnims) treeBox = null; };
}
const barHeight = () => { const b = $('.appbar'); return getComputedStyle(b).position === 'sticky' ? b.offsetHeight : 0; };
// Bring the tree into view under the top bar, only when part of it is out of sight.
function alignTree() {
  if (isTreeFull()) return;
  const r = $(docked() === 'side' ? '#tree-block' : '#tree-wrap').getBoundingClientRect(), bar = barHeight(), gap = docked() === 'sheet' ? 0 : edgeGap(), room = innerHeight - (docked() === 'sheet' ? $('#panel').offsetHeight : 0);
  if (r.top < bar - 1 || (r.bottom > room + 1 && r.top > bar + gap + 1)) scrollTo({ top: scrollY + r.top - bar - gap, behavior: reduceMotion ? 'auto' : 'smooth' });
}
function placePanel() {
  const panel = $('#panel'), mode = S.view === 'tree' && S.tab === 'tree' ? (sideFits.matches ? 'side' : 'sheet') : '', now = !panel.classList.contains('docked') ? '' : panel.classList.contains('side') ? 'side' : 'sheet';
  const from = treePlace(); panel.removeAttribute('style');
  if (panel.open && mode === now) { if (mode && !document.body.classList.contains('split')) { splitTree(mode); slideTree(from); } return false; }
  if (panel.open) panel.close();
  panel.classList.toggle('docked', !!mode); panel.classList.toggle('side', mode === 'side'); panel.classList.toggle('sheet', mode === 'sheet'); panel.classList.remove('tall');
  const host = mode === 'side' ? $('#tree-stage') : document.body; if (panel.parentNode !== host) host.append(panel);
  const grip = $('#panel-grip'); grip.tabIndex = mode === 'sheet' ? 0 : -1; grip.toggleAttribute('aria-hidden', mode !== 'sheet'); if (mode !== 'sheet') grip.setAttribute('aria-hidden', 'true');
  if (mode) panel.show(); else panel.showModal();
  splitTree(mode); if (mode) { alignTree(); slideTree(from); }
  return true;
}
// Turning the phone or resizing the window moves the person's window to the better side, still open.
let dockW = innerWidth, dockT;
addEventListener('resize', () => { if (innerWidth === dockW) return; dockW = innerWidth; clearTimeout(dockT); dockT = setTimeout(() => {
  if (!docked()) return;
  if (!placePanel()) { splitTree(docked()); alignTree(); }
  if (S.selected) focusBranch(S.selected);
}, 160); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && docked() && !document.querySelector('dialog[open]:not(.docked)') && !e.target.closest?.('input, select, textarea, [role=dialog]')) closePanel(); });
// Clicking anywhere outside the floating card closes it. Another person, the tree's own buttons and the text-size buttons keep it open; dragging does not count.
let openings = 0, outsideAt = -1;
document.addEventListener('pointerdown', e => { outsideAt = docked() && e.isPrimary && !e.button && !e.target.closest('#panel, g.node, .tree-tools, .zoom-ctrls, #crumbs, dialog, [popover], .tbtn') ? openings : -1; }, true);
document.addEventListener('click', () => { if (docked() && outsideAt === openings) closePanel(); outsideAt = -1; });
const panelOpen = () => $('#panel').open && !$('#panel').classList.contains('closing');
function openPanel(id, back = false) {
  const p = P(id); if (!p) return;
  const gen = S.depth.get(id) || 0, c = genColor(gen), dead = !!p.deceased;
  const kids = childIds(id), desc = descendantsCount(id), anc = ancestors(id);
  const panel = $('#panel'), was = panelOpen() ? panel.dataset.id : null, same = was === id;
  if (!was) panelTrail = []; else if (!same && !back) panelTrail.push(was);
  panel.style.setProperty('--c', c); panel.dataset.id = id;
  const me = S.myPersonId === id, helping = S.helps.includes(id);
  const myHelpReq = S.myHelpReqs.find(r => r.personId === id);
  const thumb = canSeePhotos() ? thumbOf(id) : null;
  const full = canSeePhotos() ? S.fullPhotos.get(id) : null;

  const tags = `<div class="p-tags">
        ${dead ? '<span class="p-tag mem">† In loving memory</span>' : ''}
        ${p.married ? `<span class="p-tag">💍 ${esc(maritalText(p))}</span>` : ''}
        ${me ? '<span class="p-tag gold">This is you</span>' : ''}
        ${S.myPersonId && S.myPersonId === p.parentId ? '<span class="p-tag gold">Your child</span>' : ''}
        ${helping ? '<span class="p-tag gold">You are helping</span>' : ''}
        ${id === S.rootId ? '<span class="p-tag">Family root</span>' : ''}
        ${isElderPerson(id) ? '<span class="p-tag gold">Onkungulu Yezimo</span>' : ''}
      </div>`;
  let h = '';
  if (dead) {
    h += `<section class="p-section"><h3>In loving memory</h3><div class="memorial-box">${CANDLE}<dl>
      <div><dt>Passed away</dt><dd>${p.deathDate ? esc(fmtDate(p.deathDate)) : 'Date not recorded'}</dd></div>
      <div><dt>Laid to rest</dt><dd>${p.burialDate ? esc(fmtDate(p.burialDate)) : 'Date not recorded'}</dd></div>
      <div><dt>Resting place</dt><dd>${p.burialPlace ? esc(p.burialPlace) : 'Not recorded'}</dd></div>
      </dl></div></section>`;
  }
  h += descentHTML(id);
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

  if (!dead) h += profileSectionHTML(id);
  const groups = { family: ['i-tree', 'Family members', []], details: ['i-edit', 'Details and photo', []], support: ['i-help', 'Support and news', []], admin: ['i-shield', 'Admin tools', []], danger: ['i-trash', 'Remove from the tree', []] };
  const act = (g, ...a) => groups[g][2].push(a);
  let main = null;                              // the one thing this visitor most likely came to do
  if (canAddChild(id)) main = ['add', 'i-add', 'Add child'];
  if (canAddChild(id) && kids.length > 1) act('family', 'arrange', 'i-list', 'Arrange children by birth order');
  if (isEditor() && kids.length > 1) act('family', 'movekids', 'i-branch', 'Move some children');
  if (isEditor() && id !== S.rootId) act('family', 'move', 'i-up', 'Move to another parent');
  if (canEdit(id)) act('details', 'edit', 'i-edit', isEditor() ? 'Edit details' : 'Edit name');
  if (canPhoto(id)) act('details', 'photo', 'i-camera', thumbOf(id) ? 'Change photo' : 'Add photo');
  if (canPhoto(id) && thumbOf(id)) act('details', 'rmphoto', 'i-trash', 'Remove photo');
  if (S.user && !S.isAdmin && !S.myPersonId && !S.myClaim && !dead) { if (main) act('support', 'claim', 'i-me', 'This is me'); else main = ['claim', 'i-me', 'This is me']; }
  if (isMember() && !manages(id) && !dead && !myHelpReq) { if (main) act('support', 'help', 'i-help', 'Help this person'); else main = ['help', 'i-help', 'Help this person']; }
  if (S.user) act('support', 'report', 'i-news', 'Share news about this person');
  if (isMember() && !dead && !isElderPerson(id) && !myNomination(id) && id !== S.myPersonId) act('support', 'elder', 'i-people', `Recommend as Onkungulu Yezimo`);
  if (can('requests') || can('members')) act('admin', 'link', 'i-link', 'Link Google account');
  if (can('activity')) act('admin', 'actlog', 'i-clock', 'Activity log');
  if (can('roles') && !dead && !isElderPerson(id)) act('admin', 'makeelder', 'i-people', `Make Onkungulu Yezimo`);
  if (can('roles') && isElderPerson(id)) act('admin', 'unelder', 'i-people', `Remove Onkungulu Yezimo role`);
  if (S.isAdmin && id !== S.rootId) act('danger', 'delete', 'i-trash', 'Delete');
  if (!S.user) main = ['signin', 'i-me', 'Sign in to take part'];
  let note = '';
  if (!S.user) note = `Sign in (with or without a Google account) and find your own name to add and edit your children.`;
  else if (myNomination(id) && !isElderPerson(id)) note = `You recommended <strong>${esc(p.name)}</strong> as Onkungulu Yezimo. The admin will decide.`;
  else if (myHelpReq) note = `Your offer to help <strong>${esc(p.name)}</strong> is waiting for the admin's approval.`;
  else if (!S.isAdmin && !canAddChild(id) && !canEdit(id)) {
    note = `${S.myPersonId ? 'You can add and edit your own children. Use “Help this person” to assist someone who is not comfortable with computers.' :
      S.myClaim ? `Your request to be verified as <strong>${esc(S.myClaim.personName)}</strong> is waiting for the admin.` :
      'Find yourself in the tree and press “This is me” on your card. Once the admin verifies you, you can add and edit your children.'}`;
  }
  const UI = i => `<svg class="ico" aria-hidden="true"><use href="#${i}"/></svg>`;
  const round = (a, ico, label, i) => `<button class="mround" data-act="${a}" style="--i:${i}"><span class="mact-ic">${UI(ico)}</span>${label}</button>`;
  const shown = Object.entries(groups).filter(([, g]) => g[2].length), hasActs = shown.length > 0;
  const actsHTML = shown.map(([k, [ico, title, list]], i) => `<section class="mg g-${k}" style="--i:${i}" aria-labelledby="mg-${k}"><h3 id="mg-${k}">${UI(ico)}${title}</h3><div class="mg-list">${list.map(([a, ic, label]) =>
    `<button class="mact" data-act="${a}"><i class="mact-fx" aria-hidden="true"></i><span class="mact-ic">${UI(ic)}</span><span class="mact-tx">${label}</span><svg class="mact-go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`).join('')}</div></section>`).join('');
  const callout = note ? `<div class="p-callout">${UI('i-info')}<p>${note}</p></div>` : '';      // members: beside the actions it explains
  const prev = P(panelTrail[panelTrail.length - 1]);
  const html = `${prev ? `<button class="m-x p-back" data-back aria-label="Back to ${esc(prev.name)}" title="Back to ${esc(prev.name)}"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : ''}
    <header class="ph${dead ? ' memorial' : ''}"><div class="ph-art" aria-hidden="true"></div>
      <div class="ph-av" id="p-avatar" aria-hidden="true">${(full || thumb) ? `<img src="${full || thumb}" alt="">` : esc(initials(p.name))}</div>
      <div class="ph-txt"><h2 id="panel-name" tabindex="-1">${dead ? '† ' : ''}${esc(p.name)}</h2>
        <p class="ph-meta">Generation ${gen + 1} · ${plural(kids.length, 'child')} · ${desc} descendant${desc === 1 ? '' : 's'}</p>${tags}</div>
      <div class="ph-dock">${main ? `<button class="mfab" data-act="${main[0]}">${UI(main[1])}${main[2]}</button>` : ''}${round('center', 'i-target', 'Show in tree', 1)}${round('sharelink', 'i-send', 'Share link', 2)}${round('print', 'i-print', 'Print branch', 3)}</div>
    </header>
    ${S.myPersonId ? '' : callout}
    ${hasActs ? `<div class="ptabs" role="group" aria-label="Show"><button data-ptab="info" aria-pressed="false">Family</button><button data-ptab="acts" aria-pressed="false">Actions</button></div>` : ''}
    <div class="pc${hasActs ? '' : ' solo'}"><div class="pc-info">${h}</div>${hasActs ? `<div class="pc-acts">${actsHTML}${S.myPersonId ? callout : ''}</div>` : ''}</div>`;

  const body = $('#panel-body'), top = same ? body.scrollTop : 0;
  const el = document.activeElement, key = same && panel.contains(el) ? ['act', 'go', 'edit', 'photo', 'ptab'].map(k => el.dataset[k] && `[data-${k}="${el.dataset[k]}"]`).find(Boolean) : null;
  body.innerHTML = html; body.scrollTop = top;
  panel.classList.toggle('has-back', !!prev);
  if (!same) { panel.classList.remove('enter'); void panel.offsetWidth; panel.classList.add('enter'); clearTimeout(openPanel.t); openPanel.t = setTimeout(() => panel.classList.remove('enter'), 1100); }
  panelTab(same ? panel.dataset.tab : 'info');
  clearTimeout(panelTimer); panel.classList.remove('closing'); hideTip();
  placePanel();
  if (!same) { openings++; $('#panel-name').focus({ preventScroll: true }); } else if (key) body.querySelector(key)?.focus({ preventScroll: true });
  if (thumb && !full) loadFullPhoto(id);
}
function panelTab(t) {
  const panel = $('#panel'); panel.dataset.tab = t;
  panel.querySelectorAll('[data-ptab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ptab === t)));
}
function closePanel() {
  const panel = $('#panel'); if (!panelOpen()) return;
  if (docked()) {                                  // give the tree its space back and keep the same spot in the middle
    const r = panel.getBoundingClientRect(), from = treePlace(); if (docked() === 'side') Object.assign(panel.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', right: 'auto', bottom: 'auto', width: r.width + 'px', height: r.height + 'px' });   // it floats away from where it was
    const a = visibleBox(), y = $('#tree-wrap').getBoundingClientRect().top; splitTree('');
    if (!isTreeFull()) scrollBy({ top: $('#tree-wrap').getBoundingClientRect().top - y, behavior: 'instant' });     // small screens: the headings return above the tree, so hold it still
    slideTree(from); const b = visibleBox(), k = d3.zoomTransform(svg.node()).k;
    if (b.box.width) svg.transition().duration(reduceMotion ? 0 : 260).call(zoom.translateBy, (b.w - a.w) / 2 / k, (b.h - a.h) / 2 / k);
  }
  panel.classList.add('closing'); clearTimeout(panelTimer);
  panelTimer = setTimeout(() => panel.close(), reduceMotion ? 0 : 200);
}
$('#panel').addEventListener('close', () => { $('#panel').removeAttribute('style'); $('#panel').classList.remove('closing', 'enter'); $('#panel-live').textContent = ''; });
$('#panel').addEventListener('cancel', e => { if (e.target === e.currentTarget) { e.preventDefault(); closePanel(); } });   // Escape, or Back on Android
$('#panel-close').onclick = closePanel;
$('#panel').addEventListener('click', e => {
  const go = e.target.closest('[data-go]'), ed = e.target.closest('[data-edit]'), ph = e.target.closest('[data-photo]'), act = e.target.closest('[data-act]');
  const id = $('#panel').dataset.id;
  if (ed) return editPerson(ed.dataset.edit);
  if (ph) return pickPhoto(ph.dataset.photo);
  if (e.target.closest('[data-back]')) { const b = panelTrail.pop(); if (!P(b)) return; if (S.view === 'tree') openBranch(b); return openPanel(b, true); }
  const tab = e.target.closest('[data-ptab]');
  if (tab) { panelTab(tab.dataset.ptab); const tb = tab.parentElement, bd = $('#panel-body'); bd.scrollTop = Math.min(bd.scrollTop, tb.previousElementSibling.offsetTop + tb.previousElementSibling.offsetHeight); return; }
  if (go) return S.view === 'tree' ? reveal(go.dataset.go) : openPanel(go.dataset.go);
  if (!act) return;
  ({ add: () => addChild(id), edit: () => editPerson(id), move: () => moveDialog(id, false), movekids: () => moveDialog(id, true), arrange: () => arrangeChildren(id), center: () => { if (docked()) { $('#panel').classList.remove('tall'); return openBranch(id); } closePanel(); setTimeout(() => openBranch(id), 220); }, signin: () => { closePanel(); setTimeout(signIn, 220); }, sharelink: () => sharePerson(id), print: () => printDialog(id),
     claim: () => claimPerson(id), link: () => linkAccount(id), delete: () => deletePerson(id),
     help: () => offerHelp(id), actlog: () => showPersonActivity(id), report: () => shareNews(id), photo: () => pickPhoto(id), rmphoto: () => removePhoto(id), profile: () => editProfile(id), elder: () => recommendElder(id),
     makeelder: () => approveElder(id).catch(e => toast(friendlyError(e), true)),
     unelder: () => { const em = [...S.elders.entries()].find(([, e]) => e.personId === id)?.[0]; if (em) deleteDoc(doc(db, 'elders', em)).then(() => { toast('Role removed'); logAct('elder.remove', id); }, e => toast(friendlyError(e), true)); } })[act.dataset.act]?.();
});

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
      const nref = await addDoc(collection(db, 'persons'), data);
      logAct('person.add', nref.id, `Added as a child of ${P(parentId).name}${data.note ? '. Notes: ' + data.note : ''}`, name);
      toast(`${name} has been added to the family`);
      S.expanded.add(parentId);
    }
  });
}
function editPerson(id) {
  const p = P(id);
  const fields = [{ name: 'name', label: 'Full name', value: p.name, required: true, max: 80 },
                  { name: 'note', label: 'Notes (optional)', type: 'textarea', value: p.note || '' }];
  let after = `<div class="field switch"><input id="f-married" name="married" type="checkbox" role="switch" ${p.married ? 'checked' : ''}><label for="f-married">Married</label></div>
      <div id="sp-wrap" ${p.married ? '' : 'hidden'}>${field({ name: 'spouse', label: 'Husband’s or wife’s full name', value: p.spouse || '', max: 80 })}</div>`;
  if (isEditor()) {
    after += `<div class="field check"><input id="f-deceased" name="deceased" type="checkbox" ${p.deceased ? 'checked' : ''}>
        <label for="f-deceased">† This person has passed away</label></div>
      <div class="memorial-fields" id="mem-fields" ${p.deceased ? '' : 'hidden'}>
        <div class="field-row">${field({ name: 'deathDate', label: 'Date passed away', type: 'date', value: p.deathDate || '' })}
          ${field({ name: 'burialDate', label: 'Date of burial', type: 'date', value: p.burialDate || '' })}</div>
        ${field({ name: 'burialPlace', label: 'Place of burial', value: p.burialPlace || '', help: 'e.g. cemetery, village and region' })}
      </div>`;
  }
  formDialog({
    title: `Edit ${p.name}`, fields, after,
    onOpen: () => { const cb = $('#f-deceased'); if (cb) cb.onchange = () => { $('#mem-fields').hidden = !cb.checked; }; const mc = $('#f-married'); mc.onchange = () => { $('#sp-wrap').hidden = !mc.checked; if (mc.checked) $('#f-spouse').focus(); }; },
    onSubmit: async v => {
      const name = clean(v.name); if (!name) return false;
      const data = { name, note: (v.note || '').trim(), updatedAt: serverTimestamp(), updatedBy: S.user.uid };
      const spouse = v.married ? clean(v.spouse || '').slice(0, 80) : '';
      const marChanged = !!v.married !== !!p.married || spouse !== (p.spouse || '');
      if (marChanged) Object.assign(data, { married: !!v.married, spouse });
      if (isEditor()) {
        if (v.deceased) Object.assign(data, { deceased: true, deathDate: v.deathDate || '', burialDate: v.burialDate || '', burialPlace: clean(v.burialPlace) });
        else if (p.deceased) Object.assign(data, { deceased: deleteField(), deathDate: deleteField(), burialDate: deleteField(), burialPlace: deleteField() });
      }
      await updateDoc(doc(db, 'persons', id), data);
      const ch = [];
      if (name !== p.name) ch.push(`Name: "${p.name}" → "${name}"`);
      if (data.note !== (p.note || '')) ch.push(data.note ? `Notes: "${data.note.slice(0, 160)}"` : 'Notes removed');
      if (marChanged) ch.push(v.married ? `Married${spouse ? ' to ' + spouse : ''}` : 'Marked as not married');
      if (v.deceased && !p.deceased) ch.push(`Marked as passed away${v.deathDate ? ' on ' + v.deathDate : ''}${v.burialPlace ? ', buried at ' + clean(v.burialPlace) : ''}`);
      else if (v.deceased && (v.deathDate !== (p.deathDate || '') || v.burialDate !== (p.burialDate || '') || clean(v.burialPlace) !== (p.burialPlace || ''))) ch.push('Memorial details updated');
      else if (isEditor() && !v.deceased && p.deceased) ch.push('Memorial removed (no longer marked as passed away)');
      if (ch.length) logAct(v.deceased && !p.deceased ? 'person.deceased' : 'person.edit', id, ch.join('; '), name);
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
      for (let i = 0; i < ids.length; i += 450) { const b = writeBatch(db); ids.slice(i, i + 450).forEach(x => b.update(doc(db, 'persons', x), { deleted: true, updatedAt: serverTimestamp(), updatedBy: S.user.uid })); await b.commit(); }
      logAct('person.delete', id, ids.length > 1 ? `Deleted together with ${ids.length - 1} descendant${ids.length === 2 ? '' : 's'}` : 'Deleted', p.name);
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
      toast(`${e} is now verified as ${p.name}`); logAct('account.link', id, `Linked ${idLabel(e)}`);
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
    toast(`Photo saved for ${P(id).name}`); logAct('photo.upload', id); burst(id); refreshPanel();
  } catch (e) { console.error(e); toast(friendlyError(e), true); }
}
function removePhoto(id) {
  formDialog({
    title: `Remove photo of ${P(id).name}?`, ok: 'Remove photo', okClass: 'danger',
    html: '<p>The photo moves to the Google Drive bin, where the admin can still restore it for 30 days.</p>',
    onSubmit: async () => {
      if (PHOTO_API) await photoApi({ action: 'delete', personId: id });
      await deleteDoc(doc(db, 'thumbs', id)); S.fullPhotos.delete(id); toast('Photo removed'); logAct('photo.remove', id);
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

/* ----- activity log: read only when the admin opens it (200 entries, more on request) ----- */
async function loadActivity(force) {
  if (!can('activity') || (!force && Date.now() - (S.actAt || 0) < 120000)) return;
  S.actAt = Date.now(); S.actLim ||= 200;
  try {
    const snap = await getDocs(query(collection(db, 'activity'), orderBy('at', 'desc'), limit(S.actLim)));
    S.activity = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    if (S.view === 'admin' && S.adminTab === 'activity' && document.activeElement?.id !== 'act-q') renderAdmin();
  } catch (e) { console.warn('activity', e.code || e); }
}

/* ================= admin roles: full admin access or selected services ================= */
const SERVICES = [['requests', 'Verify new members and join requests'], ['members', 'Manage verified members'], ['tree', 'Edit the whole family tree'],
  ['news', 'Handle family news'], ['roles', ''], ['events', 'Manage all events'], ['broadcast', 'Send announcements to everyone'],
  ['settings', 'Change app settings (name, icon and more)'], ['activity', 'See the activity log']];
const svcName = k => k === 'roles' ? `Approve ${ELDER}` : (SERVICES.find(x => x[0] === k) || [k, k])[1];
function svcChecks(pre, on = [], full = false) {
  return `<div class="field check"><input type="checkbox" id="${pre}-full" ${full ? 'checked' : ''}><label for="${pre}-full"><strong>Full admin access</strong> (everything)</label></div>
    <div id="${pre}-svcs" class="svc-list" ${full ? 'hidden' : ''}><p class="help">Or only these services:</p>${SERVICES.map(([k]) => `<div class="field check"><input type="checkbox" id="${pre}-${k}" data-svc="${k}" ${on.includes(k) ? 'checked' : ''}><label for="${pre}-${k}">${esc(svcName(k))}</label></div>`).join('')}</div>`;
}
const bindSvc = pre => { const f = $(`#${pre}-full`); f.onchange = () => { $(`#${pre}-svcs`).hidden = f.checked; }; };
const readSvc = pre => ({ full: $(`#${pre}-full`).checked, perms: [...document.querySelectorAll(`#${pre}-svcs [data-svc]:checked`)].map(i => i.dataset.svc) });
function requestRole() {
  if (!S.myPersonId) { toast('Only verified family members can ask for an admin role', true); return; }
  const r = S.myRoleReq;
  formDialog({ title: 'Ask for an admin role', ok: r ? 'Update my request' : 'Send request', okClass: 'accent',
    html: `<p class="lead">Choose what you would like to help with. The family admin decides what to give you.</p>
      ${S.perms.size ? `<p class="help">You already help with: ${[...S.perms].map(svcName).map(esc).join(', ')}.</p>` : ''}${svcChecks('rq', r?.perms || [...S.perms], !!r?.full)}`,
    fields: [{ name: 'reason', label: 'Why? (optional)', type: 'textarea', value: r?.reason || '', max: 500, help: 'e.g. I keep track of births and weddings in our branch' }],
    after: r ? '<p class="help">Your earlier request is still waiting; sending again replaces it.</p>' : '',
    onOpen: () => bindSvc('rq'),
    onSubmit: async v => {
      const sel = readSvc('rq'); if (!sel.full && !sel.perms.length) { toast('Please tick at least one thing', true); return false; }
      const data = { full: sel.full, perms: sel.perms, reason: (v.reason || '').trim().slice(0, 500), displayName: S.user.displayName || '', personId: S.myPersonId, personName: P(S.myPersonId)?.name || '', createdAt: serverTimestamp() };
      await setDoc(doc(db, 'roleRequests', S.email), data); S.myRoleReq = data; notifyServer('rolereq', S.email);
      logAct('role.request', S.myPersonId, sel.full ? 'Asked for full admin access' : 'Asked for: ' + sel.perms.map(svcName).join(', '));
      toast('Request sent to the family admin');
    } });
}
function grantRole(email, req = {}) {
  const who = S.members.find(m => m.email === email), adm = S.adminsList.find(a => a.email === email), cur = S.staff.find(x => x.email === email);
  const name = req.displayName || who?.displayName || P(who?.personId)?.name || adm?.name || cur?.name || idLabel(email);
  formDialog({ title: `Admin role for ${name}`, ok: 'Give this role', okClass: 'success',
    html: `${req.reason ? `<p class="msg">${esc(req.reason)}</p>` : ''}<p class="lead">Give full admin access, or only the services ${esc(name.split(' ')[0])} should help with.</p>
      ${svcChecks('gr', req.perms || cur?.perms || [], req.full ?? !!adm)}`,
    onOpen: () => bindSvc('gr'),
    onSubmit: async () => {
      const sel = readSvc('gr'); if (!sel.full && !sel.perms.length) { toast('Please tick at least one service', true); return false; }
      const b = writeBatch(db), meta = { name: name.slice(0, 120), grantedBy: S.email, grantedAt: serverTimestamp() };
      if (sel.full) { b.set(doc(db, 'admins', email), meta); if (cur) b.delete(doc(db, 'staff', email)); }
      else { b.set(doc(db, 'staff', email), { perms: sel.perms, ...meta }); if (adm) b.delete(doc(db, 'admins', email)); }
      if (S.roleReqs.some(r => r.email === email)) b.delete(doc(db, 'roleRequests', email));
      await b.commit(); notifyServer('granted', email);
      logAct('role.grant', who?.personId || '', `${name}: ${sel.full ? 'full admin access' : sel.perms.map(svcName).join(', ')}`, name);
      toast(`${name} now has ${sel.full ? 'full admin access' : sel.perms.length + ' admin service' + (sel.perms.length === 1 ? '' : 's')}`);
    } });
}
function teamHTML() {
  const nm = em => S.members.find(m => m.email === em)?.displayName || P(S.members.find(m => m.email === em)?.personId)?.name || '';
  const reqs = S.roleReqs.map(r => `<div class="admin-item new"><div class="who">${esc(r.displayName || idLabel(r.email))} <span class="what">${esc(P(r.personId)?.name || r.personName || '')}</span></div>
      <div class="what">Asks for: <strong>${r.full ? 'full admin access' : (r.perms || []).map(svcName).map(esc).join(', ')}</strong></div>
      ${r.reason ? `<p class="msg">${esc(r.reason)}</p>` : ''}
      <div class="row"><button class="btn small success" data-rrok="${esc(r.email)}"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>Choose what to give</button>
        <button class="btn small danger" data-rrno="${esc(r.email)}">Decline</button></div></div>`).join('') || '<p class="empty-note">No requests.</p>';
  const admins = S.adminsList.map(a => `<div class="admin-item"><div class="who">${esc(a.name || nm(a.email) || idLabel(a.email))} <span class="what">${esc(idLabel(a.email))}</span></div>
      <div class="what">${a.grantedBy ? 'Full admin access' : '<strong>Overall admin</strong> (can give and remove roles)'}</div>
      ${a.grantedBy && a.email !== S.email ? `<div class="row"><button class="btn small ghost" data-giverole="${esc(a.email)}">Change to selected services</button><button class="btn small danger" data-rmadmin="${esc(a.email)}">Remove admin access</button></div>` : ''}</div>`).join('');
  const staff = S.staff.map(x => `<div class="admin-item"><div class="who">${esc(x.name || nm(x.email) || idLabel(x.email))} <span class="what">${esc(idLabel(x.email))}</span></div>
      <div class="jpills">${(x.perms || []).map(k => `<span class="jpill">${esc(svcName(k))}</span>`).join('')}</div>
      <div class="row"><button class="btn small ghost" data-giverole="${esc(x.email)}">Change</button><button class="btn small danger" data-rmstaff="${esc(x.email)}">Remove</button></div></div>`).join('') || '<p class="empty-note">Nobody has selected services yet.</p>';
  const cands = S.members.filter(m => !S.adminsList.some(a => a.email === m.email) && !S.staff.some(x => x.email === m.email))
    .sort((a, b) => memberLabel(a).localeCompare(memberLabel(b)));
  return `<h2 class="section-title">Requests for an admin role</h2><div class="admin-list">${reqs}</div>
    <h2 class="section-title" style="margin-top:1.4rem">Give someone a role</h2>
    <div class="admin-item"><div class="jrow"><select id="give-who" aria-label="Verified member"><option value="">Choose a verified member…</option>${cands.map(m => `<option value="${esc(m.email)}">${esc(memberLabel(m))}</option>`).join('')}</select>
      <button class="btn small primary" data-givesel="1"><svg class="ico" aria-hidden="true"><use href="#i-shield"/></svg>Give a role</button></div>
      <p class="help">Full admin access lets them do everything except give or remove roles; only overall admins can do that.</p></div>
    <h2 class="section-title" style="margin-top:1.4rem">Admins</h2><div class="admin-list">${admins}</div>
    <h2 class="section-title" style="margin-top:1.4rem">Helpers with selected services</h2><div class="admin-list">${staff}</div>`;
}

/* ================= birth order of children ================= */
// Whoever may add children under a person (their own node, a node they help, editors, admins) may also put those children in birth order.
function arrangeChildren(id) {
  const p = P(id); let order = [...childIds(id)];
  const draw = () => {
    $('#ar-list').innerHTML = order.map((k, i) => `<li class="ar-row"><span class="ar-n">${i + 1}</span>
      <span class="ar-nm">${isDead(k) ? '† ' : ''}${esc(P(k).name)}${i === 0 ? ' <span class="help">first born</span>' : i === order.length - 1 ? ' <span class="help">last born</span>' : ''}</span>
      <button type="button" class="icon-act" data-ar-up="${i}" ${i ? '' : 'disabled'} aria-label="Move ${esc(P(k).name)} earlier" title="Earlier">▲</button>
      <button type="button" class="icon-act" data-ar-dn="${i}" ${i < order.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(P(k).name)} later" title="Later">▼</button></li>`).join('');
  };
  formDialog({ title: `Birth order: children of ${p.name}`, ok: 'Save order',
    html: `<p class="help">Put the first born at the top and the last born at the bottom. Use ▲ and ▼ to move a name.</p><ol class="ar-list" id="ar-list"></ol>`,
    onOpen: () => {
      draw();
      $('#ar-list').onclick = e => {
        const up = e.target.closest('[data-ar-up]'), dn = e.target.closest('[data-ar-dn]'); if (!up && !dn) return;
        const i = +(up ? up.dataset.arUp : dn.dataset.arDn), j = up ? i - 1 : i + 1;
        if (j < 0 || j >= order.length) return;
        [order[i], order[j]] = [order[j], order[i]]; draw();
        $('#ar-list').querySelector(`[data-ar-${up ? 'up' : 'dn'}="${j}"]:not([disabled])`)?.focus();
      };
    },
    onSubmit: async () => {
      const changed = order.filter((k, i) => P(k)?.order !== i);
      if (!changed.length) { toast('The order is unchanged'); return; }
      const b = writeBatch(db);
      order.forEach((k, i) => { if (P(k)?.order !== i) b.update(doc(db, 'persons', k), { order: i, updatedAt: serverTimestamp(), updatedBy: S.user.uid }); });
      await b.commit();
      logAct('person.order', id, `Birth order of the children: ${order.map(k => P(k).name).join(', ')}`, p.name);
      toast(`Birth order saved for the children of ${p.name}`);
    } });
}

/* ================= move people to the right parent ================= */
function moveDialog(id, many) {
  const p = P(id), kids = childIds(id), pp = personPicker('mv', '', '');
  formDialog({ title: many ? `Move children of ${p.name}` : `Move ${p.name}`, ok: 'Move', okClass: 'accent',
    html: many ? `<div class="field"><label>Which children were placed under the wrong parent?</label>${kids.map(k => `<div class="field check"><input type="checkbox" id="mv-k-${k}" data-mk="${k}"><label for="mv-k-${k}">${esc(P(k).name)}${childIds(k).length ? ` <span class="help">(with ${descendantsCount(k)} descendant${descendantsCount(k) === 1 ? '' : 's'})</span>` : ''}</label></div>`).join('')}</div>`
      : `<p>Now: <strong>child of ${esc(P(p.parentId)?.name || '—')}</strong>.${descendantsCount(id) ? ` Their ${descendantsCount(id)} descendant${descendantsCount(id) === 1 ? '' : 's'} move with them.` : ''}</p>`,
    after: `${pp.html.replace('Your mother or father', 'The right mother or father').replace('Choose them from the list. If they are not in the tree, type their full name.', 'Choose the right parent from the list.')}`,
    onOpen: () => pp.bind(),
    onSubmit: async () => {
      const ids = many ? [...document.querySelectorAll('[data-mk]:checked')].map(i => i.dataset.mk) : [id];
      if (!ids.length) { toast('Tick at least one child', true); return false; }
      const np = pp.get().id; if (!np) { toast('Choose the right mother or father from the list', true); return false; }
      for (const x of ids) if (np === x || ancestors(np).includes(x)) { toast(`${P(np).name} is ${np === x ? 'the same person' : 'a descendant of ' + P(x).name}. Choose someone else.`, true); return false; }
      const moving = ids.filter(x => P(x).parentId !== np); if (!moving.length) { toast('They are already under that person'); return false; }
      const old = new Map(moving.map(x => [x, P(P(x).parentId)?.name || '?']));
      let order = Math.max(-1, ...childIds(np).map(c => P(c).order ?? 0)) + 1;
      const b = writeBatch(db); moving.forEach(x => b.update(doc(db, 'persons', x), { parentId: np, order: order++, updatedAt: serverTimestamp(), updatedBy: S.user.uid }));
      await b.commit();
      moving.forEach(x => logAct('person.move', x, `Moved from under ${old.get(x)} to under ${P(np).name}`, P(x).name));
      toast(`${moving.length === 1 ? P(moving[0]).name + ' is' : moving.length + ' people are'} now under ${P(np).name}`);
      setTimeout(() => reveal(moving[0]), 800);
    } });
}

/* ================= claims / help / news ================= */
// Lineage of a person in the tree: "Root › … › Name".
function lineageOf(id) { const out = []; for (let p = P(id), n = 0; p && n < 40; p = P(p.parentId), n++) out.unshift(p.name); return out.join(' › '); }
// A search box that picks one person from the tree (a mother or father). Returns helpers.
function personPicker(pre, initId = '', initText = '') {
  let chosen = P(initId) ? initId : '';
  const html = `<div class="field"><label for="${pre}-q">Your mother or father</label>
      <input id="${pre}-q" type="search" autocomplete="off" placeholder="Start typing their name" value="${esc(chosen ? '' : initText)}" ${chosen ? 'hidden' : ''}>
      <div class="pick-results" id="${pre}-res"></div><div id="${pre}-sel"></div>
      <p class="help" id="${pre}-help">Choose them from the list. If they are not in the tree, type their full name.</p></div>`;
  const sel = () => {
    const box = $(`#${pre}-sel`), q = $(`#${pre}-q`);
    if (!chosen) { box.innerHTML = ''; q.hidden = false; return; }
    box.innerHTML = `<div class="jpick"><span><strong>${esc(P(chosen).name)}</strong><br><span class="help">${esc(lineageOf(chosen))}</span></span>
      <button type="button" class="jx" aria-label="Choose someone else">×</button></div>`;
    q.hidden = true; $(`#${pre}-res`).innerHTML = '';
    box.querySelector('.jx').onclick = () => { chosen = ''; sel(); q.value = ''; q.focus(); };
  };
  const bind = () => {
    const q = $(`#${pre}-q`), res = $(`#${pre}-res`);
    q.oninput = () => {
      const words = q.value.trim().toLowerCase().split(/\s+/).filter(w => w.length > 1); if (!words.length) { res.innerHTML = ''; return; }
      const hits = [...S.persons.values()].map(p => [p, words.filter(w => p.name.toLowerCase().includes(w)).length]).filter(a => a[1])
        .sort((a, b) => b[1] - a[1]).slice(0, 10).map(a => a[0]);
      res.innerHTML = hits.map(p => `<button type="button" data-pick="${p.id}">${dotHTML(p.id)}<span><strong>${p.deceased ? '† ' : ''}${esc(p.name)}</strong><br>
        <span class="help">${P(p.parentId) ? 'Child of ' + esc(P(p.parentId).name) : 'Family root'}</span></span></button>`).join('')
        || '<p class="empty-note">Not in the tree. Keep typing their full name; the admin will place them.</p>';
    };
    q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); res.querySelector('[data-pick]')?.click(); } };
    res.onclick = e => { const b = e.target.closest('[data-pick]'); if (b) { chosen = b.dataset.pick; sel(); } };
    sel();
  };
  return { html, bind, get: () => ({ id: chosen, text: chosen ? P(chosen).name : clean($(`#${pre}-q`).value).slice(0, 80) }) };
}
// A list of names typed one at a time; each becomes a pill with ×. Enter, Tab or "Next child" adds one.
function namePills(pre, init = []) {
  const list = [...init];
  const html = `<div class="field"><label for="${pre}-in">Your children</label>
      <div class="jpills" id="${pre}-pills"></div>
      <div class="jrow"><input id="${pre}-in" autocomplete="off" maxlength="80" placeholder="A child’s full name"><button type="button" class="btn small" id="${pre}-next"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg>Next child</button></div>
      <p class="help">After each name press Enter, Tab or “Next child”. Tap × to remove a name. Leave empty if you have no children.</p></div>`;
  const draw = () => { $(`#${pre}-pills`).innerHTML = list.map((n, i) => `<span class="jpill">${esc(n)}<button type="button" class="jx" data-rm="${i}" aria-label="Remove ${esc(n)}">×</button></span>`).join(''); };
  const add = () => { const inp = $(`#${pre}-in`), n = clean(inp.value).slice(0, 80); if (n && list.length < 30 && !list.includes(n)) list.push(n); inp.value = ''; draw(); inp.focus(); };
  const bind = () => {
    const inp = $(`#${pre}-in`);
    inp.onkeydown = e => { if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey && inp.value.trim())) { e.preventDefault(); add(); } };
    $(`#${pre}-next`).onclick = add;
    $(`#${pre}-pills`).onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { list.splice(+b.dataset.rm, 1); draw(); } };
    draw();
  };
  return { html, bind, get: () => { add(); return [...list]; } };
}
// ---- matching typed names against the tree (for suggestions) ----
const normName = v => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(w => w.length > 1);
function nameScore(a, b) {
  const A = normName(a), B = normName(b); if (!A.length || !B.length) return 0;
  const common = A.filter(w => B.includes(w)).length;
  if (!common || (common < 2 && A[0] !== B[0])) return 0;   // a shared surname alone is not enough
  return common / Math.max(A.length, B.length);
}
const relName = k => k === 0 ? 'mother or father' : k === 1 ? 'grandparent' : 'great-'.repeat(k - 1) + 'grandparent';
// chain[0] = mother or father, chain[1] = grandparent, … Each item {name, id?}. Suggest where the person belongs:
// a person in the tree matching chain[k], whose own ancestors match chain[k+1], chain[k+2], …
function suggestPlaces(chain) {
  const n = chain.length, out = [];
  if (!n || !chain[0].name) return out;
  const sc = (c, pid) => c.id ? (c.id === pid ? 1.5 : 0) : nameScore(c.name, P(pid).name);
  for (const p of S.persons.values()) for (let k = 0; k < n; k++) {
    const s0 = sc(chain[k], p.id); if (!s0) continue;
    let score = s0, hits = 1, checked = 1; const marks = [true];
    for (let j = k + 1, a = P(p.parentId); j < n && a; j++, a = P(a.parentId)) { const v = sc(chain[j], a.id); score += v; marks.push(v > 0); checked++; if (v > 0) hits++; }
    out.push({ id: p.id, k, score: score - k * .35, hits, checked, marks });
  }
  out.sort((a, b) => b.score - a.score || a.k - b.k);
  const seen = new Set();
  return out.filter(r => r.score > .45 && !seen.has(r.id) && seen.add(r.id)).slice(0, 4);
}
function recHTML(r, chain) {
  const g = (S.depth.get(r.id) || 0) + 1;
  return `<strong>${esc(P(r.id).name)}</strong> <span class="gchip">Gen ${g}</span><br>
    <span class="help">${r.k === 0 ? 'as the mother or father' : `as the ${relName(r.k)}; ${chain.slice(0, r.k).map(c => '“' + esc(c.name) + '”').join(', ')} would be added in between`}
    · ${r.hits} of ${r.checked} name${r.checked === 1 ? '' : 's'} match</span>
    <span class="marks" aria-hidden="true">${r.marks.map(m => m ? '✓' : '·').join('')}</span>`;
}
// The line of names a relative enters, from their parent back towards generation 1.
function chainEditor(pre, init = [], onChange = () => {}) {
  let rows = init.length ? init.map(r => ({ name: r.name || '', id: r.id && P(r.id) ? r.id : '' })) : [{ name: '', id: '' }];
  const label = i => i === 0 ? 'Your mother or father' : i === 1 ? 'Their mother or father (your grandparent)' : `Next generation up (your ${relName(i)})`;
  const html = `<div class="field"><label>Your line, from your mother or father back towards the first generation</label>
      <p class="help">Start with your mother or father, then their mother or father, and so on as far back as you know. When a name pops up from the tree, choose it: the tree then knows the rest of the line.</p>
      <ol class="chain" id="${pre}-rows"></ol>
      <button type="button" class="btn small ghost" id="${pre}-more"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg>Add an earlier generation</button></div>
    <div id="${pre}-sug" class="sugbox" aria-live="polite"></div>`;
  let t;
  const sug = () => { clearTimeout(t); t = setTimeout(() => {
    const ch = get(), recs = suggestPlaces(ch), box = $(`#${pre}-sug`); if (!box) return;
    box.innerHTML = !ch.length ? '' : recs.length ? `<div class="sug-h">Where you may belong in the tree</div>${recs.map(r => `<div class="sug"><span>${recHTML(r, ch)}</span>
        ${ch[r.k].id === r.id ? '<span class="badge green">Chosen</span>' : `<button type="button" class="btn small" data-userec="${r.id}" data-k="${r.k}">That is my family</button>`}</div>`).join('')}`
      : '<p class="help">No match in the tree yet. That is fine: the admin will place you.</p>';
    onChange(ch);
  }, 250); };
  const draw = () => {
    const ol = $(`#${pre}-rows`); if (!ol) return;
    ol.innerHTML = rows.map((r, i) => `<li><span class="cnum">${i + 1}</span><div class="cin"><label for="${pre}-r${i}">${label(i)}</label>
      ${r.id ? `<div class="jpick"><span><strong>${esc(P(r.id).name)}</strong> <span class="gchip">in the tree</span><br><span class="help">The tree knows the rest: ${esc(lineageOf(P(r.id).parentId) || 'first generation')}</span></span>
          <button type="button" class="jx" data-unpick="${i}" aria-label="Type a different name">×</button></div>`
        : `<div class="jrow"><input id="${pre}-r${i}" data-i="${i}" autocomplete="off" maxlength="80" placeholder="Full name" value="${esc(r.name)}">
          ${i > 0 && i === rows.length - 1 ? `<button type="button" class="jx" data-rmrow="${i}" aria-label="Remove this generation">×</button>` : ''}</div>
          <div class="pick-results" id="${pre}-res${i}"></div>`}</div></li>`).join('');
    const last = rows[rows.length - 1]; $(`#${pre}-more`).hidden = !!last.id || rows.length >= 15;
    sug();
  };
  const get = () => { const out = []; for (const r of rows) { const n = r.id ? P(r.id).name : clean(r.name).slice(0, 80); if (!n) break; out.push({ name: n, id: r.id || '' }); } return out; };
  const bind = () => {
    const ol = $(`#${pre}-rows`);
    ol.oninput = e => {
      const i = +e.target.dataset.i; if (isNaN(i)) return; rows[i].name = e.target.value;
      const words = normName(e.target.value), res = $(`#${pre}-res${i}`);
      const hits = words.length ? [...S.persons.values()].map(p => [p, nameScore(e.target.value, p.name) || (words.some(w => p.name.toLowerCase().includes(w)) ? .1 : 0)]).filter(a => a[1])
        .sort((a, b) => b[1] - a[1]).slice(0, 6).map(a => a[0]) : [];
      res.innerHTML = hits.map(p => `<button type="button" data-pick="${p.id}" data-row="${i}">${dotHTML(p.id)}<span><strong>${p.deceased ? '† ' : ''}${esc(p.name)}</strong><br>
        <span class="help">${P(p.parentId) ? 'Child of ' + esc(P(p.parentId).name) : 'First generation'} · Gen ${(S.depth.get(p.id) || 0) + 1}</span></span></button>`).join('');
      sug();
    };
    ol.onkeydown = e => { if (e.key === 'Enter' && e.target.dataset.i) { e.preventDefault(); } };
    ol.onclick = e => {
      const pk = e.target.closest('[data-pick]'); if (pk) { const i = +pk.dataset.row; rows[i] = { name: P(pk.dataset.pick).name, id: pk.dataset.pick }; rows.length = i + 1; draw(); return; }
      const up = e.target.closest('[data-unpick]'); if (up) { rows[+up.dataset.unpick].id = ''; draw(); $(`#${pre}-r${up.dataset.unpick}`)?.focus(); return; }
      const rm = e.target.closest('[data-rmrow]'); if (rm) { rows.splice(+rm.dataset.rmrow, 1); draw(); }
    };
    $(`#${pre}-more`).onclick = () => { if (!clean(rows[rows.length - 1].name)) { $(`#${pre}-r${rows.length - 1}`)?.focus(); toast('Please fill in this generation first', true); return; } rows.push({ name: '', id: '' }); draw(); $(`#${pre}-r${rows.length - 1}`)?.focus(); };
    $(`#${pre}-sug`).onclick = e => { const b = e.target.closest('[data-userec]'); if (!b) return; const k = +b.dataset.k; rows[k] = { name: P(b.dataset.userec).name, id: b.dataset.userec }; rows.length = k + 1; draw(); };
    draw();
  };
  return { html, bind, get };
}
// "Child of … child of …" for a person who is not in the tree yet.
function chainLineHTML(name, chain) {
  const items = [`<li class="self"><strong>${esc(name)}</strong><span class="gchip">new</span></li>`];
  chain.forEach(c => items.push(`<li><span class="born">child of</span>${esc(c.name)} <span class="gchip">${c.id ? 'in the tree' : 'new'}</span></li>`));
  const top = chain[chain.length - 1];
  if (top && top.id) ancestors(top.id).slice().reverse().forEach(a => items.push(`<li class="known"><span class="born">child of</span>${esc(P(a).name)} <span class="gchip">Gen ${(S.depth.get(a) || 0) + 1}${P(a).parentId ? '' : ' · first generation'}</span></li>`));
  return `<ol class="descent">${items.join('')}</ol>`;
}
// "I am not in the tree yet": full name, the line back towards generation 1, notes, children; review, then send.
function joinTree(st = {}) {
  if (!S.user) return signIn();
  const ch = chainEditor('jc', st.chain || (st.parentName ? [{ name: st.parentName, id: st.parentId }] : [])), kids = namePills('jk', st.children || []), vr = voiceRecorder('jv', st.voice);
  formDialog({ title: 'Ask to be added to the family tree', ok: 'Review and send', okClass: 'accent',
    html: `<p class="lead">Tell the admin who you are and where you come from. The admin adds you (and your children) to the tree and accepts you.</p>
      ${vr.html}
      <div class="field"><label for="jt-name">Your full name</label><input id="jt-name" maxlength="80" autocomplete="name" value="${esc(st.name || '')}"></div>
      ${ch.html}
      <div class="field"><label for="jt-lin">Anything else that helps (optional)</label><textarea id="jt-lin" rows="2" maxlength="1000" placeholder="e.g. village, clan, other relatives in the tree">${esc(st.lineage || '')}</textarea></div>
      ${kids.html}`,
    onOpen: () => { ch.bind(); kids.bind(); vr.bind(); },
    onSubmit: async () => {
      if (vr.busy()) { toast('Tap STOP to finish your voice note first', true); return false; }
      const name = clean($('#jt-name').value).slice(0, 80), chain = ch.get(), children = kids.get(), lineage = String($('#jt-lin').value || '').trim().slice(0, 1000);
      if (!name) { toast('Please type your full name', true); return false; }
      if (!chain.length) { toast('Please give at least your mother or father', true); return false; }
      setTimeout(() => joinReview({ name, chain, lineage, children, voice: vr.get() }), 0); return false;
    } });
}
function joinReview(st) {
  const best = suggestPlaces(st.chain)[0];
  formDialog({ title: 'Please check before sending', ok: 'Confirm and send', okClass: 'success',
    html: `<div class="admin-item"><div class="who">Your line of descent</div>${chainLineHTML(st.name, st.chain)}
        ${best ? `<div class="sug" style="margin-top:.6rem"><span><span class="help">The app suggests placing you under</span><br>${recHTML(best, st.chain)}</span></div>` : ''}
        ${st.lineage ? `<p class="msg"><strong>Also:</strong> ${esc(st.lineage)}</p>` : ''}
        <div class="what" style="margin-top:.4rem">${st.children.length ? `Your children (${st.children.length}):` : 'No children listed'}</div>
        <div class="jpills">${st.children.map(c => `<span class="jpill">${esc(c)}</span>`).join('')}</div>
        ${st.voice ? `<div class="what" style="margin-top:.6rem">🎙 Your voice note (${fmtSecs(st.voice.secs)}). Only the admin hears it; it is deleted after 24 hours.</div><audio controls preload="metadata" id="jr-audio" style="width:100%;margin-top:.3rem"></audio>` : ''}</div>
      <button type="button" class="btn ghost small" id="jr-edit"><svg class="ico" aria-hidden="true"><use href="#i-edit"/></svg>Change something</button>`,
    onOpen: () => { $('#jr-edit').onclick = () => joinTree(st); if (st.voice) $('#jr-audio').src = st.voice.audio; },
    onSubmit: async () => {
      const c0 = st.chain[0];
      const data = { personId: '', personName: '', displayName: st.name, joinNew: true, parentId: c0.id || '', parentName: c0.name, chain: st.chain, lineage: st.lineage, children: st.children, message: '', ...(await saveVoice(st)), createdAt: serverTimestamp() };
      await setDoc(doc(db, 'claims', S.email), data);
      S.myClaim = data; notifyServer('claim', S.email);
      logAct('claim.request', c0.id || '', `Asked to be added: ${[st.name, ...st.chain.map(c => c.name)].join(' ← ')}${st.children.length ? ` (with ${st.children.length} child${st.children.length === 1 ? '' : 'ren'})` : ''}`, st.name);
      renderBanner(); setTimeout(() => accessRequested(st.name), 300);
    } });
}
const claimChain = x => (x.chain && x.chain.length) ? x.chain.map(c => ({ name: c.name, id: c.id && P(c.id) ? c.id : '' })) : (x.parentName ? [{ name: x.parentName, id: x.parentId && P(x.parentId) ? x.parentId : '' }] : []);
// Admin: confirm one of the app's suggestions (or choose another parent), then create the missing ancestors,
// the person and their children in one go, link the account and verify.
function addJoin(x) {
  const chain = claimChain(x), recs = suggestPlaces(chain), pp = personPicker('aj', '', chain[0]?.name || '');
  const opt = (v, inner, on) => `<label class="sug opt"><input type="radio" name="ajplace" value="${v}" ${on ? 'checked' : ''}><span>${inner}</span></label>`;
  formDialog({ title: `Add ${x.displayName || 'this relative'} to the tree`, ok: 'Add and verify', okClass: 'success',
    html: `<div class="admin-item"><div class="who">Line they gave</div>${chainLineHTML(x.displayName || '', chain)}${x.lineage ? `<p class="msg"><strong>Also:</strong> ${esc(x.lineage)}</p>` : ''}</div>
      <div class="field"><label for="aj-name">Full name</label><input id="aj-name" maxlength="80" value="${esc(x.displayName || '')}"></div>
      <div class="field"><label>Where to place them (suggested by the app; please confirm)</label>
        ${recs.map((r, i) => opt(`${r.id}|${r.k}`, recHTML(r, chain), i === 0)).join('')}
        ${opt('other', '<strong>Somewhere else</strong><br><span class="help">Choose their mother or father yourself</span>', !recs.length)}
        <div id="aj-other" hidden>${pp.html.replace('Your mother or father', 'Their mother or father')}</div>
        <div id="aj-mid"></div></div>
      ${(x.children || []).length ? `<div class="field"><label>Their children (added under them)</label>${x.children.map((c, i) => `<div class="jrow"><input type="checkbox" id="aj-c${i}" checked aria-label="Add this child"><input class="aj-cn" data-i="${i}" maxlength="80" value="${esc(c)}" aria-label="Child ${i + 1} name"></div>`).join('')}
        <p class="help">Untick a child who is already in the tree or should not be added.</p></div>` : ''}`,
    onOpen: () => {
      pp.bind();
      const upd = () => {
        const v = document.querySelector('input[name=ajplace]:checked')?.value || 'other';
        $('#aj-other').hidden = v !== 'other';
        const k = v === 'other' ? 0 : +v.split('|')[1];
        $('#aj-mid').innerHTML = k ? `<p class="help" style="margin-top:.6rem">These ancestors are not in the tree yet and will be added, each under the one above:</p>` +
          chain.slice(0, k).reverse().map((c, i) => `<div class="jrow"><span class="gchip">${relName(k - 1 - i)}</span><input class="aj-mid" data-k="${k - 1 - i}" maxlength="80" value="${esc(c.name)}" aria-label="Name of their ${relName(k - 1 - i)}"></div>`).join('') : '';
      };
      document.querySelectorAll('input[name=ajplace]').forEach(r => r.onchange = upd); upd();
    },
    onSubmit: async () => {
      const name = clean($('#aj-name').value).slice(0, 80); if (!name) { toast('Please type the name', true); return false; }
      const v = document.querySelector('input[name=ajplace]:checked')?.value || 'other';
      let baseId, k = 0;
      if (v === 'other') { baseId = pp.get().id; if (!baseId) { toast('Please choose the mother or father from the tree. If they are missing, add them first.', true); return false; } }
      else { [baseId, k] = [v.split('|')[0], +v.split('|')[1]]; }
      const mids = [...document.querySelectorAll('.aj-mid')].map(i => clean(i.value).slice(0, 80));   // from the oldest down to the parent
      if (mids.some(m => !m)) { toast('Please fill in every ancestor name', true); return false; }
      const kids = [...document.querySelectorAll('.aj-cn')].filter(i => $(`#aj-c${i.dataset.i}`).checked).map(i => clean(i.value).slice(0, 80)).filter(Boolean);
      const b = writeBatch(db), stamp = { createdAt: serverTimestamp(), createdBy: S.user.uid, updatedAt: serverTimestamp(), updatedBy: S.user.uid };
      let parent = baseId, order = Math.max(-1, ...childIds(baseId).map(c => P(c).order ?? 0)) + 1; const made = [];
      for (const m of mids) { const r = doc(collection(db, 'persons')); b.set(r, { name: m, parentId: parent, order, ...stamp }); made.push([r.id, m, parent]); parent = r.id; order = 0; }
      const me = doc(collection(db, 'persons')); b.set(me, { name, parentId: parent, order, ...stamp });
      const kidRefs = kids.map((c, i) => { const r = doc(collection(db, 'persons')); b.set(r, { name: c, parentId: me.id, order: i, ...stamp }); return r; });
      b.set(doc(db, 'owners', x.email), { personId: me.id, personName: name, displayName: x.displayName || name, email: x.email, assignedAt: serverTimestamp() }, { merge: true });
      b.delete(doc(db, 'claims', x.email));
      await b.commit();
      notifyServer('approved', x.email);
      const nm = id => P(id)?.name || made.find(m => m[0] === id)?.[1] || '';
      made.forEach(([id, m, par]) => logAct('person.add', id, `Added as a child of ${nm(par)} (ancestor of a new member)`, m));
      logAct('person.add', me.id, `Added as a child of ${nm(parent)} (joined the tree${kids.length ? ` with ${kids.length} child${kids.length === 1 ? '' : 'ren'}` : ''})`, name);
      kidRefs.forEach((r, i) => logAct('person.add', r.id, `Added as a child of ${name}`, kids[i]));
      logAct('claim.approve', me.id, `Verified ${x.displayName || ''} (${idLabel(x.email)})`, name);
      toast(`${name} was added${mids.length ? ` with ${mids.length} new ancestor${mids.length === 1 ? '' : 's'}` : ''}${kids.length ? ` and ${kids.length} child${kids.length === 1 ? '' : 'ren'}` : ''}, and verified`);
      setTimeout(() => reveal(me.id), 900);
    } });
}
// Admin: a request without a picked name (no-Google sign-up). Search the tree, pick the person, verify.
function matchClaim(x) {
  let chosen = null;
  formDialog({ title: `Verify ${x.displayName || 'this relative'}`, ok: 'Verify', okClass: 'success',
    html: `<p>${esc(x.displayName || '')}${x.motherName ? `, mother <strong>${esc(x.motherName)}</strong>` : ''}.${x.descendants ? ` Children / grandchildren: ${esc(x.descendants)}.` : ''}</p>
      <p class="help">Find this person in the tree. If they are not in it yet, close this, add them under their mother or father first, then verify.</p>
      <div class="field"><label for="mc-q">Name in the tree</label><input id="mc-q" type="search" autocomplete="off" value="${esc(x.displayName || '')}"></div>
      <div class="pick-results" id="mc-res"></div>`,
    onOpen: () => {
      const q = $('#mc-q'), res = $('#mc-res');
      q.oninput = () => {
        const words = q.value.trim().toLowerCase().split(/\s+/).filter(w => w.length > 1);
        const hits = [...S.persons.values()].filter(p => !p.deceased && words.some(w => p.name.toLowerCase().includes(w)))
          .map(p => [p, words.filter(w => p.name.toLowerCase().includes(w)).length]).sort((a, b) => b[1] - a[1]).slice(0, 12).map(a => a[0]);
        res.innerHTML = hits.length ? hits.map(p => `<button type="button" data-pick="${p.id}" aria-pressed="${chosen === p.id}">${dotHTML(p.id)}
          <span><strong>${esc(p.name)}</strong><br><span class="help">${P(p.parentId) ? 'Child of ' + esc(P(p.parentId).name) : 'Family root'}</span></span></button>`).join('')
          : '<p class="empty-note">No match.</p>';
      };
      res.onclick = e => { const b = e.target.closest('[data-pick]'); if (!b) return; chosen = b.dataset.pick;
        res.querySelectorAll('[data-pick]').forEach(y => y.setAttribute('aria-pressed', String(y === b))); };
      q.oninput();
    },
    onSubmit: async () => {
      if (!chosen) { toast('Please pick the person in the tree', true); return false; }
      const p = P(chosen);
      await setDoc(doc(db, 'owners', x.email), { personId: chosen, personName: p.name, displayName: x.displayName || '', email: x.email, assignedAt: serverTimestamp() }, { merge: true });
      await deleteDoc(doc(db, 'claims', x.email)); notifyServer('approved', x.email);
      toast(`${x.displayName || 'The relative'} is now verified as ${p.name}`); logAct('claim.approve', chosen, `Verified ${x.displayName || ''} (${idLabel(x.email)})`, p.name);
    } });
}
function claimPerson(id) {
  const p = P(id), vr = voiceRecorder('cv');
  formDialog({
    title: `Are you ${p.name}?`, ok: 'Send to admin', okClass: 'accent',
    html: `<p>The family admin will verify that your Google account (<strong>${esc(S.user.email)}</strong>) belongs to <strong>${esc(p.name)}</strong>. After that you can add and edit your children and their photos.</p>`,
    fields: [{ name: 'message', label: 'Message to the admin (optional)', type: 'textarea', help: 'e.g. your parents’ names, to help the admin confirm' }],
    after: vr.html, onOpen: () => vr.bind(),
    onSubmit: async v => {
      if (vr.busy()) { toast('Tap STOP to finish your voice note first', true); return false; }
      await setDoc(doc(db, 'claims', S.email), { personId: id, personName: p.name, displayName: S.user.displayName || '', message: (v.message || '').trim().slice(0, 500), ...(await saveVoice({ name: S.user.displayName || p.name, voice: vr.get() })), createdAt: serverTimestamp() }, { merge: true }); notifyServer('claim', S.email);
      S.myClaim = { personId: id, personName: p.name }; logAct('claim.request', id, 'Said: this is me');
      toast('Thank you! Your request was sent to the admin'); renderBanner(); openPanel(id);
    }
  });
}
function findMyself() {
  if (!S.user) return signIn();
  let chosen = null; const vr = voiceRecorder('fv');
  formDialog({
    title: 'Find yourself in the family tree', ok: 'Send to admin', okClass: 'accent',
    html: `<p>Search for <strong>your own name</strong>. The admin will verify you, then you can add and edit your children.</p>
      <div class="field"><label for="me-q">Your name</label><input id="me-q" type="search" autocomplete="off" placeholder="Type at least 2 letters"></div>
      <div class="pick-results" id="me-res"></div>
      <button type="button" class="btn ghost" id="me-join" style="width:100%;min-height:46px;margin:4px 0 10px"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg>I am not in the tree yet</button>`,
    fields: [{ name: 'message', label: 'Message to the admin (optional)', type: 'textarea', help: 'e.g. your parents’ names, to help the admin confirm' }],
    after: vr.html,
    onOpen: () => {
      vr.bind();
      const q = $('#me-q'), res = $('#me-res');
      $('#me-join').onclick = () => joinTree({ name: S.user?.displayName || '' });
      q.oninput = () => {
        const t = q.value.trim().toLowerCase(); if (t.length < 2) { res.innerHTML = ''; return; }
        const hits = [...S.persons.values()].filter(p => !p.deceased && p.name.toLowerCase().includes(t)).slice(0, 12);
        res.innerHTML = hits.length ? hits.map(p => `<button type="button" data-pick="${p.id}" aria-pressed="${chosen === p.id}">${dotHTML(p.id)}
          <span><strong>${esc(p.name)}</strong><br><span class="help">${P(p.parentId) ? 'Child of ' + esc(P(p.parentId).name) : 'Family root'}</span></span></button>`).join('')
          : '<p class="empty-note">No match. If you are not in the tree yet, tap “I am not in the tree yet” below.</p>';
      };
      res.onclick = e => { const b = e.target.closest('[data-pick]'); if (!b) return; chosen = b.dataset.pick;
        res.querySelectorAll('[data-pick]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); };
    },
    onSubmit: async v => {
      if (!chosen) { toast('Please select your name from the list', true); return false; }
      if (vr.busy()) { toast('Tap STOP to finish your voice note first', true); return false; }
      await setDoc(doc(db, 'claims', S.email), { personId: chosen, personName: P(chosen).name, displayName: S.user.displayName || '', message: (v.message || '').trim().slice(0, 500), ...(await saveVoice({ name: S.user.displayName || P(chosen).name, voice: vr.get() })), createdAt: serverTimestamp() }, { merge: true }); notifyServer('claim', S.email);
      S.myClaim = { personId: chosen, personName: P(chosen).name }; logAct('claim.request', chosen, 'Said: this is me');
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
        personId: id, personName: p.name, reason: (v.reason || '').trim().slice(0, 500), createdAt: serverTimestamp() }); notifyServer('help', `${S.email}__${id}`);
      toast('Request sent. The admin will review it'); logAct('help.request', id, (v.reason || '').trim());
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
      const rRef = await addDoc(collection(db, 'reports'), { type: v.type, personId: personId || '', personName: p?.name || '', message,
        createdByEmail: S.email, createdByName: S.user.displayName || '', status: 'new', createdAt: serverTimestamp() }); notifyServer('report', rRef.id);
      toast('Thank you! Your news was sent to the admin'); logAct('news.share', personId, `${REPORT_TYPES.find(t => t[0] === v.type)?.[1] || 'News'}: ${message}`);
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
  const emails = [...new Set((a.audienceAll ? S.members.map(m => m.email) : a.audienceEmails).filter(e => e && e !== S.email && !e.startsWith('device:')))];
  if (!emails.length) { toast('There are no other members with Google accounts to invite by calendar. Everyone still sees the event in the app.', true); return; }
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
  toast(`Calendar invitations sent to ${emails.length} family member${emails.length === 1 ? '' : 's'}`); logAct('event.invites', '', `${a.title}: ${emails.length} invitation${emails.length === 1 ? '' : 's'}`);
}
const memberLabel = m => `${m.displayName || m.personName || m.email}${m.personName && m.displayName ? ` (${m.personName})` : ''}`;
function newAnnouncement({ preselect = [] } = {}) {
  const others = S.members.filter(m => m.email !== S.email).sort((a, b) => memberLabel(a).localeCompare(memberLabel(b)));
  formDialog({
    title: 'New family announcement', ok: 'Publish announcement',
    fields: [
      { name: 'type', label: 'Type of event', type: 'select', value: 'wedding', options: Object.entries(ANN_TYPES).map(([k, v]) => [k, v.label]) },
      { name: 'title', label: 'Title', required: true, max: 140, help: 'e.g. Wedding of Maria and Johannes' },
      { raw: `<div class="field-row">${field({ name: 'date', label: 'Date', type: 'date', required: true, value: todayStr() })}${field({ name: 'location', label: 'Place', max: 200 })}</div>` },
      { raw: `<div class="field-row">${field({ name: 'time', label: 'Start time (optional)', type: 'time' })}${field({ name: 'endTime', label: 'End time (optional)', type: 'time' })}</div>` },
      { raw: `<div class="field"><label for="f-mapUrl">Map location (optional)</label><div style="display:flex;gap:6px"><input id="f-mapUrl" name="mapUrl" maxlength="300" placeholder="Google Maps link or coordinates" autocomplete="off" style="flex:1"><button type="button" class="btn small" id="geo-btn"><svg class="ico" aria-hidden="true"><use href="#i-target"/></svg>Use my location</button></div><span class="help">Paste a Google Maps link, or press “Use my location” while you are at the place.</span></div>` },
      { name: 'details', label: 'Details', type: 'textarea', rows: 4, max: 3000 },
      { name: 'tasks', label: 'Tasks where you need helpers (optional)', type: 'textarea', rows: 3, max: 1500, help: 'One per line, with how many people, e.g. “Cooking – 6” or “Setting up tents – 4”. Relatives can volunteer.' },
    ],
    after: `<div class="field"><span class="lbl">Who should see it?</span>
        <div class="radio-row"><label><input type="radio" name="aud" value="all" ${preselect.length ? '' : 'checked'}> Whole family</label>
        <label><input type="radio" name="aud" value="some" ${preselect.length ? 'checked' : ''}> Selected members</label></div></div>
      <div class="field" id="pick-wrap" ${preselect.length ? '' : 'hidden'}><label for="pick-filter">Choose family members (${others.length})</label>
        <div class="filter-row" style="margin-bottom:6px"><input id="pick-filter" type="search" placeholder="Filter names…" autocomplete="off" style="flex:1;height:38px;border:1px solid #cfd2d8;border-radius:8px;padding:0 10px">
          <select id="pick-skill" aria-label="Select by skill or availability" style="height:38px;border:1px solid #cfd2d8;border-radius:8px"><option value="">Select by…</option><option value="@help">Available to help</option><option value="@all">Everyone</option><option value="@none">Nobody</option>${[...new Set([...S.profiles.values()].flatMap(d => d.skills || []))].sort().map(k => `<option value="${esc(k)}">Skill: ${esc(k)}</option>`).join('')}</select></div>
        <div class="member-pick" id="member-pick">${others.length ? others.map(m => `<label data-n="${esc(memberLabel(m).toLowerCase())}" data-pid="${esc(m.personId || '')}"><input type="checkbox" name="who[]" value="${esc(m.email)}" ${preselect.includes(m.email) ? 'checked' : ''}> ${esc(memberLabel(m))}</label>`).join('') : '<p class="empty-note">No other verified members yet.</p>'}</div></div>
      <div class="field check" ${S.isDevice ? 'hidden' : ''}><input id="f-invite" name="invite" type="checkbox" ${S.isDevice ? '' : 'checked'}><label for="f-invite">Also email Google Calendar invitations (sent from your own Google Calendar)</label></div>`,
    onOpen: () => {
      document.querySelectorAll('input[name=aud]').forEach(r => r.onchange = () => { $('#pick-wrap').hidden = document.querySelector('input[name=aud]:checked').value !== 'some'; });
      $('#pick-skill').onchange = e => { const v = e.target.value; if (!v) return;
        document.querySelectorAll('#member-pick label').forEach(l => { const d = S.profiles.get(l.dataset.pid) || {}, cb = l.querySelector('input');
          if (v === '@all') cb.checked = true; else if (v === '@none') cb.checked = false; else if (v === '@help' ? d.availableToHelp : (d.skills || []).includes(v)) cb.checked = true; });
        e.target.value = ''; };
      $('#geo-btn').onclick = () => { if (!navigator.geolocation) return toast('Location is not available on this device', true);
        toast('Finding your location…'); navigator.geolocation.getCurrentPosition(p => { $('#f-mapUrl').value = p.coords.latitude.toFixed(6) + ',' + p.coords.longitude.toFixed(6); toast('Location added'); }, () => toast('Could not get your location. Allow location access and try again.', true), { enableHighAccuracy: true, timeout: 15000 }); };
      $('#pick-filter').oninput = e => { const t = e.target.value.toLowerCase(); document.querySelectorAll('#member-pick label').forEach(l => l.hidden = !l.dataset.n.includes(t)); };
    },
    onSubmit: async v => {
      const title = clean(v.title); if (!title || !v.date) return false;
      const all = v.aud !== 'some';
      const picked = [].concat(v['who[]'] || []);
      if (!all && !picked.length) { toast('Please choose at least one family member', true); return false; }
      const data = { type: v.type, title, date: v.date, time: v.time || '', endTime: v.endTime || '', location: clean(v.location), details: (v.details || '').trim(), mapUrl: clean(v.mapUrl).slice(0, 300), tasks: parseTasks(v.tasks),
        audienceAll: all, audienceEmails: all ? [] : picked, createdByEmail: S.email, createdByName: S.user.displayName || '', createdAt: serverTimestamp() };
      const ref = await addDoc(collection(db, 'announcements'), data); notifyServer('announcement', ref.id);
      toast('Announcement published'); logAct('event.create', '', `${title} (${v.date}${data.location ? ', ' + data.location : ''})`);
      if (v.invite) { try { await sendInvites({ id: ref.id, ...data }); } catch (e) { toast(friendlyError(e), true); } }
    }
  });
}
const emptyCard = (ico, text, actions = '') => `<div class="empty-card"><svg class="ico" aria-hidden="true"><use href="#${ico}"/></svg><p>${text}</p>${actions}</div>`;
function renderNews() {
  const body = $('#news-body');
  if (!S.user) { body.innerHTML = emptyCard('i-news', 'Family announcements are for verified family members.', `<button class="btn primary" data-n="signin">Sign in</button>`); return; }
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
  const canManage = a.createdByEmail === S.email || can('events');
  const month = new Date(+y, +m - 1, 1).toLocaleDateString(undefined, { month: 'short' });
  return `<article class="ann${a.date < today ? ' past' : ''}" style="--t:${t.color};animation-delay:${Math.min(i * 60, 400)}ms">
    <div class="ann-date" aria-hidden="true"><span class="d">${+d}</span><span class="m">${esc(month)}</span><span class="y">${y}</span></div>
    <div class="ann-body">
      <span class="ann-type"><svg class="ico" aria-hidden="true"><use href="#${t.icon}"/></svg>${t.label}</span>
      <h3>${esc(a.title)}</h3>
      <div class="meta"><span><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg>${esc(fmtDate(a.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</span>
        ${a.time ? `<span><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg>${esc(a.time)}${a.endTime ? '–' + esc(a.endTime) : ''}</span>` : ''}
        ${a.location || a.mapUrl ? `<span><svg class="ico" aria-hidden="true"><use href="#i-pin"/></svg>${esc(a.location || 'Location')}</span>` : ''}</div>
      ${a.details ? `<p class="details">${esc(a.details)}</p>` : ''}
      ${tasksHTML(a)}
      <p class="foot">Shared by ${esc(a.createdByName || a.createdByEmail)} · ${a.audienceAll ? 'Whole family' : `${a.audienceEmails.length} invited`}${a.invitesSentAt ? ` · <span class="badge green">Invitations sent</span>` : ''}</p>
      <div class="row">
        ${mapsLink(a) ? `<a class="btn small" href="${esc(mapsLink(a))}" target="_blank" rel="noopener"><svg class="ico" aria-hidden="true"><use href="#i-pin"/></svg>Map &amp; directions</a>` : ''}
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
    else if (t.dataset.vol) { t.disabled = true; await volunteer(t.dataset.vol, t.dataset.task); }
    else if (t.dataset.unvol) { t.disabled = true; await unvolunteer(t.dataset.unvol); }
    else if (t.dataset.ics) downloadIcs(S.ann.get(t.dataset.ics));
    else if (t.dataset.invite) { t.disabled = true; await sendInvites(S.ann.get(t.dataset.invite)); }
    else if (t.dataset.delann) {
      const a = S.ann.get(t.dataset.delann);
      formDialog({ title: `Delete “${a.title}”?`, ok: 'Delete', okClass: 'danger', html: '<p>The announcement will be removed for everyone. Calendar invitations already sent are not cancelled.</p>',
        onSubmit: async () => { await deleteDoc(doc(db, 'announcements', a.id)); toast('Announcement deleted'); logAct('event.delete', '', `${a.title} (${a.date})`); } });
    }
  } catch (err) { toast(friendlyError(err), true); } finally { t.disabled = false; }
});

/* ================= ITUMBULA: voice notes from people asking to join ================= */
// A new relative can tell their story in their own voice (up to 1 minute). The note is kept in Firestore
// (no paid storage needed) and lives 24 hours: the rules stop anyone opening it after that, chats hide it,
// and the admin's app deletes it together with the chat messages it was sent in.
const VOICE_MAX = 60, VOICE_TTL = 24 * 3600 * 1000, VOICE_CHARS = 900000;
const fmtSecs = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const leftText = t => t >= 3600000 ? `in ${Math.floor(t / 3600000)} h` : `in ${Math.max(1, Math.ceil(t / 60000))} min`;
function voiceRecorder(pre, init) {
  let note = init || null, rec = null, stream = null, timer = null, t0 = 0;
  const html = `<div class="itumbula" id="${pre}-vr"></div>`;
  const draw = () => {
    const box = $(`#${pre}-vr`); if (!box) return;
    if (rec) box.innerHTML = `<button type="button" class="itu-btn rec" data-vr="stop"><span class="itu-big">■ STOP</span><span class="itu-time" id="${pre}-vt">0:00 / 1:00</span></button>
      <p class="itu-sub">Recording… tap to stop when you have finished.</p>`;
    else if (note) {
      box.innerHTML = `<div class="itu-done"><strong>🎙 Your voice note (${fmtSecs(note.secs)})</strong><audio controls preload="metadata"></audio>
        <div class="row"><button type="button" class="btn small ghost" data-vr="again">Record again</button><button type="button" class="btn small danger" data-vr="remove">Remove</button></div>
        <p class="help">Only the admin hears it, and it is deleted after 24 hours.</p></div>`;
      box.querySelector('audio').src = note.audio;
    } else box.innerHTML = `<button type="button" class="itu-btn" data-vr="start" aria-describedby="${pre}-vs"><span class="itu-big">ITUMBULA</span></button>
      <p class="itu-sub" id="${pre}-vs">Popya kutya ongweye lye, owa valwa kulye</p>
      <p class="help itu-help">Tap and tell your story in your own voice (up to 1 minute). It is deleted after 24 hours.</p>`;
  };
  const halt = () => { clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('This phone or browser cannot record sound. Please write your story instead.', true);
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { return toast('Please allow the microphone so you can record your voice note', true); }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    const chunks = [];
    try { rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 24000 }); }
    catch { rec = new MediaRecorder(stream); }
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      halt(); const secs = Math.min(VOICE_MAX, Math.round((Date.now() - t0) / 1000)); rec = null;
      const blob = new Blob(chunks, { type: (chunks[0]?.type || type || 'audio/webm').split(';')[0] });
      const audio = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.onerror = () => r(''); fr.readAsDataURL(blob); });
      if (!audio.startsWith('data:audio/') || secs < 1) { note = null; toast('Nothing was recorded. Please try again.', true); }
      else if (audio.length > VOICE_CHARS) { note = null; toast('The voice note is too big. Please record a shorter one.', true); }
      else note = { audio, secs };
      draw();
    };
    rec.start(1000); t0 = Date.now(); draw();
    timer = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000), el = $(`#${pre}-vt`);
      if (el) el.textContent = `${fmtSecs(Math.min(s, VOICE_MAX))} / 1:00`;
      if (s >= VOICE_MAX && rec?.state === 'recording') rec.stop();
    }, 250);
  };
  const bind = () => {
    draw();
    $(`#${pre}-vr`).onclick = e => {
      const a = e.target.closest('[data-vr]')?.dataset.vr;
      if (a === 'start' || a === 'again') start();
      else if (a === 'stop' && rec?.state === 'recording') rec.stop();
      else if (a === 'remove') { note = null; draw(); }
    };
    // Closing the window while recording throws the recording away and frees the microphone.
    $('#dialog').addEventListener('close', () => { if (rec) { rec.onstop = null; if (rec.state === 'recording') rec.stop(); rec = null; halt(); } }, { once: true });
  };
  return { html, bind, get: () => note, busy: () => !!rec };
}
// Saves the recorded note (if any) and returns the fields to keep on the request.
async function saveVoice(st) {
  if (!st.voice) return {};
  const exp = Timestamp.fromMillis(Date.now() + VOICE_TTL);
  const ref = await addDoc(collection(db, 'voiceNotes'), { by: S.email, byName: st.name, audio: st.voice.audio, secs: st.voice.secs, shared: [], msgs: [], createdAt: serverTimestamp(), expiresAt: exp });
  return { voiceId: ref.id, voiceExp: exp, voiceSecs: st.voice.secs };
}
const voiceCache = new Map();
let voiceAudio = null;
const voicePlaying = id => !!voiceAudio && voiceAudio.dataset.id === id && !voiceAudio.paused;
const vpBtn = (id, secs) => `<button type="button" class="btn small vplay" data-vplay="${esc(id)}">${voicePlaying(id) ? '⏸ Pause' : '▶ Play'} voice note${secs ? ` (${fmtSecs(secs)})` : ''}</button>`;
function updateVpButtons() { document.querySelectorAll('[data-vplay]').forEach(b => { b.textContent = b.textContent.replace(/^(▶ Play|⏸ Pause)/, voicePlaying(b.dataset.vplay) ? '⏸ Pause' : '▶ Play'); }); }
async function playVoice(id, btn) {
  if (voicePlaying(id)) { voiceAudio.pause(); return; }
  if (voiceAudio && voiceAudio.dataset.id === id && voiceAudio.currentTime > 0 && !voiceAudio.ended) { voiceAudio.play(); return; }
  voiceAudio?.pause();
  if (btn) btn.disabled = true;
  try {
    let v = voiceCache.get(id);
    if (!v) {
      const s = await getDoc(doc(db, 'voiceNotes', id)).catch(e => { if (e.code === 'permission-denied') return null; throw e; });
      v = s?.exists() ? s.data() : null;
      if (v) voiceCache.set(id, v);
    }
    if (!v || ms(v.expiresAt) <= Date.now() || !String(v.audio || '').startsWith('data:audio/')) return toast('This voice note has expired (voice notes last 24 hours)', true);
    voiceAudio = new Audio(); voiceAudio.dataset.id = id; voiceAudio.src = v.audio;
    voiceAudio.onplay = voiceAudio.onpause = voiceAudio.onended = updateVpButtons;
    await voiceAudio.play();
  } catch (e) { toast(friendlyError(e), true); }
  finally { if (btn) btn.disabled = false; updateVpButtons(); }
}
function voiceAdminHTML(x) {
  if (!x.voiceId) return '';
  const left = ms(x.voiceExp) - Date.now();
  if (left <= 0) return '<div class="what">🎙 Their voice note has expired (voice notes last 24 hours).</div>';
  return `<div class="voice-box"><span class="what">🎙 <strong>ITUMBULA</strong>: they told their story in a voice note.</span>
    <div class="row">${vpBtn(x.voiceId, x.voiceSecs)}<button type="button" class="btn small ghost" data-vshare="${esc(x.email)}"><svg class="ico" aria-hidden="true"><use href="#i-send"/></svg>Send to members' chats</button></div>
    <span class="what">Deleted ${leftText(left)}, also from the chats it was sent to.</span></div>`;
}
// Admin: send the voice note into the chats of chosen members.
function shareVoice(x) {
  if (!x?.voiceId) return;
  const left = ms(x.voiceExp) - Date.now(); if (left <= 0) return toast('This voice note has expired', true);
  const list = S.members.filter(m => m.email && m.email !== S.email && m.email !== x.email).sort((a, b) => personName(a.email).localeCompare(personName(b.email)));
  const who = x.displayName || 'a relative';
  formDialog({ title: `Send ${who}'s voice note`, ok: 'Send', okClass: 'accent',
    html: `<p class="help">It goes to the chats of the members you tick, and disappears for everyone ${leftText(left)}.</p>
      <input type="search" id="vs-q" class="chat-find" placeholder="Search family members…" aria-label="Search family members">
      <div class="vs-list">${list.map((m, i) => `<div class="field check" data-vsn="${esc(personName(m.email).toLowerCase())}"><input type="checkbox" id="vs-${i}" data-vs="${esc(m.email)}"><label for="vs-${i}">${esc(personName(m.email))}</label></div>`).join('') || '<p class="empty-note">No verified members yet.</p>'}</div>`,
    onOpen: () => { $('#vs-q').oninput = e => { const q = e.target.value.trim().toLowerCase(); document.querySelectorAll('[data-vsn]').forEach(r => { r.hidden = !!q && !r.dataset.vsn.includes(q); }); }; },
    onSubmit: async () => {
      const to = [...document.querySelectorAll('[data-vs]:checked')].map(i => i.dataset.vs);
      if (!to.length) { toast('Tick at least one member', true); return false; }
      await updateDoc(doc(db, 'voiceNotes', x.voiceId), { shared: arrayUnion(...to) });
      const text = `🎙 Voice note from ${who}, ${x.joinNew ? 'who asked to be added to the family tree' : `who says they are ${x.personName || 'in the family tree'}`}.`, refs = [];
      const myName = (S.myPersonId && P(S.myPersonId)?.name) || S.user.displayName || '';
      for (const em of to) {
        const cid = chatIdFor(em);
        await setDoc(doc(db, 'chats', cid), { members: [S.email, em].sort(), names: { [S.email]: myName, [em]: personName(em) } }, { merge: true });
        const r = await addDoc(collection(db, 'chats', cid, 'messages'), { from: S.email, text, voiceId: x.voiceId, voiceExp: x.voiceExp, at: serverTimestamp() });
        refs.push(`${cid}/${r.id}`);
        await setDoc(doc(db, 'chats', cid), { lastText: '🎙 Voice note', lastAt: serverTimestamp(), lastFrom: S.email, seen: { [S.email]: serverTimestamp() } }, { merge: true });
      }
      await updateDoc(doc(db, 'voiceNotes', x.voiceId), { msgs: arrayUnion(...refs) });
      logAct('voice.share', '', `Sent ${who}'s voice note to ${to.map(personName).join(', ')}`, who);
      toast(`Voice note sent to ${to.length === 1 ? personName(to[0]) : to.length + ' members'}`);
    } });
}
// Admin's app: delete voice notes older than 24 hours, and the chat messages they were sent in.
async function cleanupVoiceNotes() {
  if (!can('requests')) return;
  let s; try { s = await getDocs(query(collection(db, 'voiceNotes'), where('expiresAt', '<=', Timestamp.now()), limit(40))); }
  catch (e) { return console.warn('voice cleanup', e.code || e); }
  for (const d of s.docs) {
    for (const ref of d.data().msgs || []) {
      const [cid, mid] = String(ref).split('/'); if (!cid || !mid) continue;
      await deleteDoc(doc(db, 'chats', cid, 'messages', mid)).catch(() => {});
      if (String(S.chats.get(cid)?.lastText || '').startsWith('🎙')) await setDoc(doc(db, 'chats', cid), { lastText: '' }, { merge: true }).catch(() => {});
    }
    voiceCache.delete(d.id);
    await deleteDoc(d.ref).catch(e => console.warn('voice delete', e.code || e));
  }
}
let voiceTimer = null;
function startVoiceCleanup() { clearInterval(voiceTimer); setTimeout(cleanupVoiceNotes, 8000); voiceTimer = setInterval(cleanupVoiceNotes, 3600000); }
// An open chat hides a voice note the minute it expires.
setInterval(() => { if (S.view === 'chat' && S.chatMsgs?.some(m => m.voiceId && ms(m.voiceExp) <= Date.now())) renderChatMain(); }, 60000);

/* ================= admin desk ================= */
function renderAdmin() {
  if (!hasDesk()) { $('#admin-body').innerHTML = emptyCard('i-shield', 'Only the family admin can open this page.'); return; }
  const openReports = S.reports.filter(r => r.status !== 'done');
  const TAB_OK = { requests: can('requests'), news: can('news'), elders: can('roles'), members: can('members') || can('requests'), activity: can('activity'), settings: can('settings') || can('broadcast'), team: S.isOverall };
  const tabs = [['requests', `Requests (${S.claims.length + S.helpReqs.length})`], ['news', `Family news (${openReports.length})`], ['elders', `Onkungulu Yezimo (${nominationsByPerson().length})`], ['members', `Members (${S.members.length})`], ['activity', 'Activity log'], ['settings', 'Settings']].concat([['team', `Admins & roles${S.roleReqs.length ? ` (${S.roleReqs.length})` : ''}`]]).filter(([k]) => TAB_OK[k]);
  if (!tabs.some(([k]) => k === S.adminTab)) S.adminTab = tabs[0][0];
  let h = `<div class="news-toolbar"><div class="tabs" role="group" aria-label="Admin sections">${tabs.map(([k, l]) => `<button data-tab="${k}" aria-pressed="${S.adminTab === k}">${l}</button>`).join('')}</div></div>`;
  if (S.adminTab === 'requests') {
    h += `<h2 class="section-title">“This is me” requests</h2><div class="admin-list">${S.claims.length ? S.claims.map(x => `
      <div class="admin-item new"><div class="who">${esc(x.displayName || x.email)} <span class="what">${esc(idLabel(x.email))}</span></div>
        ${x.joinNew ? `<div class="what"><strong>Not in the tree yet</strong>: asks to be added. Their line:</div>
        ${chainLineHTML(x.displayName || '', claimChain(x))}
        ${(r => r ? `<div class="what">App suggestion: under <strong>${esc(P(r.id).name)}</strong> (${r.hits} of ${r.checked} names match)</div>` : '<div class="what">No match found by the app: choose the place yourself.</div>')(suggestPlaces(claimChain(x))[0])}
        ${x.lineage ? `<p class="msg"><strong>Also:</strong> ${esc(x.lineage)}</p>` : ''}
        ${voiceAdminHTML(x)}
        ${(x.children || []).length ? `<div class="what">Children:</div><div class="jpills">${x.children.map(c => `<span class="jpill">${esc(c)}</span>`).join('')}</div>` : ''}
        <div class="row"><button class="btn small success" data-addjoin="${esc(x.email)}"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg>Review suggestion and add</button>
          <button class="btn small ghost" data-matchjoin="${esc(x.email)}">Already in the tree</button>
          ${x.parentId && P(x.parentId) ? `<button class="btn small ghost" data-view="${esc(x.parentId)}">View parent</button>` : ''}
          <button class="btn small danger" data-reject="${esc(x.email)}">Reject</button></div></div>` : `
        <div class="what">${x.personId ? `Says they are <strong>${esc(x.personName)}</strong>${P(x.personId) && P(P(x.personId).parentId) ? ` (child of ${esc(P(P(x.personId).parentId).name)})` : ''}` : '<strong>Not matched to the tree yet</strong>: pick the right person when you verify'}</div>
        ${x.motherName ? `<div class="what">Mother: <strong>${esc(x.motherName)}</strong></div>` : ''}
        ${x.descendants ? `<p class="msg"><strong>Children / grandchildren:</strong> ${esc(x.descendants)}</p>` : ''}
        ${x.message ? `<p class="msg">${esc(x.message)}</p>` : ''}
        ${voiceAdminHTML(x)}
        <div class="row"><button class="btn small success" data-approve="${esc(x.email)}"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>Verify</button>
          ${x.personId ? `<button class="btn small ghost" data-view="${esc(x.personId)}">View in tree</button>` : ''}
          <button class="btn small danger" data-reject="${esc(x.email)}">Reject</button></div></div>`}`).join('') : '<p class="empty-note">No pending requests.</p>'}</div>
      <h2 class="section-title" style="margin-top:1.6rem">Offers to help others</h2><div class="admin-list">${S.helpReqs.length ? S.helpReqs.map(x => `
      <div class="admin-item new"><div class="who">${esc(x.helperName || x.helperEmail)} <span class="what">${esc(idLabel(x.helperEmail))}${P(x.helperPersonId) ? ' · ' + esc(P(x.helperPersonId).name) : ''}</span></div>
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
        <div class="what">From ${esc(r.createdByName || r.createdByEmail)} (${esc(idLabel(r.createdByEmail))})${r.createdAt ? ' · ' + esc(new Date(r.createdAt.seconds * 1000).toLocaleString()) : ''}</div>
        <p class="msg">${esc(r.message)}</p>
        <div class="row">
          ${r.status === 'new' ? `<button class="btn small ghost" data-rstatus="${r.id}" data-s="progress">Mark in progress</button>` : ''}
          ${r.status !== 'done' ? `<button class="btn small success" data-rstatus="${r.id}" data-s="done"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>Mark done</button>` : `<button class="btn small ghost" data-rstatus="${r.id}" data-s="new">Reopen</button>`}
          ${r.personId && P(r.personId) ? `<button class="btn small ghost" data-view="${esc(r.personId)}">Open person</button>` : ''}
          ${r.createdByEmail?.startsWith('device:') ? '' : `<a class="btn small ghost" href="mailto:${esc(r.createdByEmail)}?subject=${encodeURIComponent('Okalyashanu Family Tree: your news')}"><svg class="ico" aria-hidden="true"><use href="#i-mail"/></svg>Reply by email</a>`}
          <button class="btn small danger" data-rdel="${r.id}">Delete</button></div></div>`).join('') : '<p class="empty-note">No news yet.</p>'}</div>`;
  } else if (S.adminTab === 'settings') {
    h += settingsHTML();
  } else if (S.adminTab === 'team') {
    h += teamHTML();
  } else if (S.adminTab === 'activity') {
    h += adminActivityHTML() + (S.activity.length >= (S.actLim || 200) ? `<div class="row" style="justify-content:center;margin-top:12px"><button class="btn ghost small" data-actmore="1">Load older entries</button></div>` : '');
    loadActivity();
  } else if (S.adminTab === 'elders') {
    h += eldersAdminHTML();
  } else {
    const ms = [...S.members].sort((a, b) => memberLabel(a).localeCompare(memberLabel(b)));
    h += `<h2 class="section-title">Verified family members</h2><p class="lead">To verify someone directly, open their node in the tree and choose “Link Google account”.</p><div class="admin-list">${ms.length ? ms.map(m => `
      <div class="admin-item"><div class="who">${esc(m.displayName || m.email)} <span class="what">${esc(idLabel(m.email))}</span></div>
        <div class="what">Verified as <strong>${esc(P(m.personId)?.name || m.personName || '(removed person)')}</strong></div>
        ${(m.helps || []).length ? `<div class="what">Helping:</div><div class="chips">${m.helps.map(hp => `<span class="chip">${esc(P(hp)?.name || hp)}<button data-unhelp="${esc(m.email)}" data-pid="${esc(hp)}" aria-label="Stop helping ${esc(P(hp)?.name || '')}">×</button></span>`).join('')}</div>` : ''}
        <div class="row"><button class="btn small ghost" data-view="${esc(m.personId)}">View in tree</button>
          <button class="btn small ghost" data-actof="${esc(m.email)}"><svg class="ico" aria-hidden="true"><use href="#i-list"/></svg>Activity</button>
          <button class="btn small danger" data-unlink="${esc(m.email)}">Remove access</button></div></div>`).join('') : '<p class="empty-note">No verified members yet.</p>'}</div>`;
  }
  $('#admin-body').innerHTML = h;
}
$('#admin-body').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  const d = t.dataset;
  try {
    if (d.tab) { S.adminTab = d.tab; renderAdmin(); return; }
    if (d.actmore) { S.actLim = (S.actLim || 200) + 200; loadActivity(true); return; }
    if (d.view) { if (S.persons.has(d.view)) reveal(d.view); return; }
    if (d.vplay) { playVoice(d.vplay, t); return; }
    if (d.vshare) { shareVoice(S.claims.find(y => y.email === d.vshare)); return; }
    if (d.actof) { showAccountActivity(d.actof); return; }
    if (d.rrok) { grantRole(d.rrok, S.roleReqs.find(y => y.email === d.rrok) || {}); return; }
    if (d.giverole) { grantRole(d.giverole); return; }
    if (d.givesel) { const em = $('#give-who').value; if (!em) { toast('Choose a member first', true); return; } grantRole(em); return; }
    if (d.addjoin) { addJoin(S.claims.find(y => y.email === d.addjoin)); return; }
    if (d.matchjoin) { matchClaim(S.claims.find(y => y.email === d.matchjoin)); return; }
    if (d.iconpick) { $('#set-icon-file').click(); return; }
    t.disabled = true;
    if (d.setname) { await saveAppName(); return; }
    if (d.seticon) { await saveAppIcon(false); return; }
    if (d.reseticon) { await saveAppIcon(true); return; }
    if (d.bcast) { sendBroadcast(); return; }
    if (d.bcdel) { await deleteDoc(doc(db, 'broadcasts', d.bcdel)); toast('Announcement removed from the app'); logAct('broadcast.delete', '', ''); return; }
    if (d.rrno) { await deleteDoc(doc(db, 'roleRequests', d.rrno)); toast('Request declined'); logAct('role.decline', '', idLabel(d.rrno)); return; }
    if (d.rmstaff) { const x = S.staff.find(y => y.email === d.rmstaff); await deleteDoc(doc(db, 'staff', d.rmstaff)); toast('Admin services removed'); logAct('role.remove', '', `${x?.name || idLabel(d.rmstaff)}: admin services removed`); return; }
    if (d.rmadmin) { const x = S.adminsList.find(y => y.email === d.rmadmin); await deleteDoc(doc(db, 'admins', d.rmadmin)); toast('Admin access removed'); logAct('role.remove', '', `${x?.name || idLabel(d.rmadmin)}: full admin access removed`); return; }
    if (d.approve) {
      const x = S.claims.find(y => y.email === d.approve);
      if (!x.personId || !P(x.personId)) { t.disabled = false; matchClaim(x); return; }
      await setDoc(doc(db, 'owners', x.email), { personId: x.personId, personName: x.personName, displayName: x.displayName || '', email: x.email, assignedAt: serverTimestamp() }, { merge: true });
      await deleteDoc(doc(db, 'claims', x.email)); notifyServer('approved', x.email); toast(`${x.displayName || x.email} is now verified`); logAct('claim.approve', x.personId, `Verified ${x.displayName || ''} (${idLabel(x.email)})`, x.personName);
    } else if (d.reject) { const x = S.claims.find(y => y.email === d.reject); await deleteDoc(doc(db, 'claims', d.reject)); toast('Request rejected'); logAct('claim.reject', x?.personId, `Rejected ${x?.displayName || ''} (${idLabel(d.reject)})`, x?.personName); }
    else if (d.happrove) {
      const x = S.helpReqs.find(y => y.id === d.happrove);
      await updateDoc(doc(db, 'owners', x.helperEmail), { helps: arrayUnion(x.personId) });
      await deleteDoc(doc(db, 'helpRequests', x.id)); toast(`${x.helperName || x.helperEmail} can now help ${x.personName}`); logAct('help.approve', x.personId, `${x.helperName || idLabel(x.helperEmail)} can now help`, x.personName);
    } else if (d.hreject) { const x = S.helpReqs.find(y => y.id === d.hreject); await deleteDoc(doc(db, 'helpRequests', d.hreject)); toast('Offer declined'); logAct('help.reject', x?.personId, `Declined ${x?.helperName || idLabel(x?.helperEmail)}`, x?.personName); }
    else if (d.rstatus) { const r = S.reports.find(y => y.id === d.rstatus); await updateDoc(doc(db, 'reports', d.rstatus), { status: d.s }); logAct('news.status', r?.personId, `Marked as ${STATUS[d.s]?.[0] || d.s}: ${(r?.message || '').slice(0, 120)}`, r?.personName); }
    else if (d.rdel) { const r = S.reports.find(y => y.id === d.rdel); await deleteDoc(doc(db, 'reports', d.rdel)); toast('Deleted'); logAct('news.delete', r?.personId, `From ${r?.createdByName || ''}: ${(r?.message || '').slice(0, 120)}`, r?.personName); }
    else if (d.unhelp) { await updateDoc(doc(db, 'owners', d.unhelp), { helps: arrayRemove(d.pid) }); toast('Helper access removed'); logAct('help.revoke', d.pid, `${personName(d.unhelp)} can no longer help`); }
    else if (d.eapprove) await approveElder(d.eapprove);
    else if (d.edecline) await declineElder(d.edecline);
    else if (d.eremove) { const x = S.elders.get(d.eremove); await deleteDoc(doc(db, 'elders', d.eremove)); toast('Role removed'); logAct('elder.remove', x?.personId, '', x?.personName); }
    else if (d.unlink) { const x = S.members.find(m => m.email === d.unlink); await deleteDoc(doc(db, 'owners', d.unlink)); toast('Access removed'); logAct('account.unlink', x?.personId, `Removed access for ${idLabel(d.unlink)}`, x?.personName); }
    else if (d.actof) showAccountActivity(d.actof);
    else if (d.actcsv) actCSV(adminActFiltered(), `okalyashanu-activity-${ymd(new Date())}.csv`);
  } catch (err) { toast(friendlyError(err), true); } finally { t.disabled = false; }
});

/* ================= activity log ================= */
const ACT = {
  'person.add': ['Added a person', 'i-plus', 'tree'], 'person.edit': ['Edited a person', 'i-edit', 'tree'], 'person.deceased': ['Recorded a passing', 'i-candle', 'tree'],
  'person.delete': ['Deleted from the tree', 'i-trash', 'tree'], 'photo.upload': ['Uploaded a photo', 'i-camera', 'tree'], 'photo.remove': ['Removed a photo', 'i-trash', 'tree'],
  'profile.save': ['Updated a profile', 'i-user', 'profile'], 'person.move': ['Moved a person to another parent', 'i-up', 'tree'], 'person.order': ['Arranged children by birth order', 'i-list', 'tree'], 'role.request': ['Asked for an admin role', 'i-shield', 'roles'], 'role.grant': ['Gave an admin role', 'i-shield', 'roles'], 'role.remove': ['Removed an admin role', 'i-shield', 'roles'], 'role.decline': ['Declined an admin role request', 'i-close', 'roles'], 'settings.save': ['Changed app settings', 'i-tool', 'admin'], 'broadcast.send': ['Sent an announcement to everyone', 'i-ring', 'admin'], 'broadcast.delete': ['Removed an announcement', 'i-trash', 'admin'], 'push.on': ['Turned on notifications', 'i-ring', 'profile'], 'push.off': ['Turned off notifications', 'i-ring', 'profile'],
  'claim.request': ['Asked to be verified', 'i-me', 'access'], 'voice.share': ['Sent a voice note to members', 'i-send', 'access'], 'claim.approve': ['Verified a member', 'i-check', 'access'], 'claim.reject': ['Rejected a verification', 'i-close', 'access'],
  'account.link': ['Linked an account', 'i-link', 'access'], 'account.unlink': ['Removed member access', 'i-close', 'access'],
  'help.request': ['Offered to help', 'i-help', 'access'], 'help.approve': ['Approved a helper', 'i-check', 'access'], 'help.reject': ['Declined a helper', 'i-close', 'access'], 'help.revoke': ['Removed helper access', 'i-close', 'access'],
  'elder.recommend': ['Recommended Onkungulu Yezimo', 'i-people', 'roles'], 'elder.approve': ['Approved Onkungulu Yezimo', 'i-check', 'roles'],
  'elder.decline': ['Declined a recommendation', 'i-close', 'roles'], 'elder.remove': ['Removed Onkungulu Yezimo role', 'i-close', 'roles'],
  'news.share': ['Shared family news', 'i-share', 'news'], 'news.status': ['Updated a news item', 'i-edit', 'news'], 'news.delete': ['Deleted a news item', 'i-trash', 'news'],
  'event.create': ['Published an event', 'i-news', 'events'], 'event.delete': ['Deleted an event', 'i-trash', 'events'], 'event.invites': ['Sent calendar invites', 'i-news', 'events'],
  'event.volunteer': ['Volunteered for a task', 'i-hand', 'events'], 'event.withdraw': ['Withdrew from a task', 'i-close', 'events'],
};
const ACT_GROUPS = [['', 'All activity'], ['tree', 'Family tree & photos'], ['access', 'Verification & access'], ['roles', 'Onkungulu Yezimo'], ['profile', 'Profiles'], ['news', 'Family news'], ['events', 'Events']];
const ROLE_LABEL = { admin: 'Admin', elder: 'Onkungulu Yezimo', member: 'Member', guest: 'Not yet verified' };
function logAct(action, pid = '', details = '', name) {
  if (!S.user) return;
  const role = S.isAdmin ? 'admin' : S.isElder ? 'elder' : isMember() ? 'member' : 'guest';
  addDoc(collection(db, 'activity'), {
    by: S.email, byName: String((S.myPersonId && P(S.myPersonId)?.name) || S.user.displayName || '').slice(0, 120), byPersonId: S.myPersonId || '', role, action,
    personId: pid || '', personName: String(name ?? (pid && P(pid)?.name) ?? '').slice(0, 120), details: String(details || '').slice(0, 500), at: serverTimestamp()
  }).catch(e => console.warn('activity log', e.code || e));
}
async function fetchActivity(cons, max = 300) {
  const s = await getDocs(query(collection(db, 'activity'), ...cons, orderBy('at', 'desc'), limit(max)));
  return s.docs.map(d => ({ id: d.id, ...d.data() }));
}
const actTime = a => a.at?.toDate ? a.at.toDate() : new Date();
function actRowsHTML(list, { showBy = true, empty = 'No activity recorded yet.' } = {}) {
  if (!list.length) return `<p class="empty-note">${empty}</p>`;
  let day = '';
  return `<ol class="act-list">${list.map(a => {
    const t = actTime(a), d = t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const [label, icon] = ACT[a.action] || [a.action, 'i-edit'];
    const head = d !== day ? (day = d, `<li class="act-day">${d}</li>`) : '';
    return `${head}<li class="act"><span class="act-ic"><svg class="ico" aria-hidden="true"><use href="#${icon}"/></svg></span><div>
      <div><b>${esc(label)}</b>${a.personName ? ` · ${S.persons.has(a.personId) ? `<button class="linkish" data-view="${esc(a.personId)}">${esc(a.personName)}</button>` : esc(a.personName)}` : ''}</div>
      ${a.details ? `<div class="act-d">${esc(a.details)}</div>` : ''}
      <div class="act-m">${t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}${showBy ? ` · by <strong>${esc(a.byName || idLabel(a.by))}</strong> <span class="badge">${ROLE_LABEL[a.role] || esc(a.role)}</span>` : ''}</div></div></li>`;
  }).join('')}</ol>`;
}
function actCSV(list, fname) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Date', 'Time', 'Action', 'Person', 'Details', 'Done by', 'Account', 'Role']].concat(list.map(a => { const t = actTime(a);
    return [ymd(t), t.toLocaleTimeString('en-GB'), ACT[a.action]?.[0] || a.action, a.personName, a.details, a.byName, idLabel(a.by), ROLE_LABEL[a.role] || a.role]; }));
  const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' });
  const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = fname; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 2000);
}
function activityDialog(title, intro, loader, opts = {}) {
  formDialog({ title, hideOk: true, html: `<p class="muted small" style="margin-top:0">${intro}</p><div id="act-dlg"><p class="muted">Loading…</p></div>` });
  loader().then(list => {
    const box = $('#act-dlg'); if (!box) return;
    box.innerHTML = (list.length ? `<div class="row" style="margin-bottom:8px"><button type="button" class="btn small ghost" id="act-dlg-csv"><svg class="ico" aria-hidden="true"><use href="#i-download"/></svg>Download as spreadsheet (CSV)</button></div>` : '') + actRowsHTML(list, opts);
    $('#act-dlg-csv')?.addEventListener('click', () => actCSV(list, `okalyashanu-activity-${ymd(new Date())}.csv`));
    box.addEventListener('click', e => { const v = e.target.closest('[data-view]'); if (v) { $('#dialog').close(); reveal(v.dataset.view); } });
  }).catch(e => { console.error(e); const box = $('#act-dlg'); if (box) box.innerHTML = `<p class="empty-note">${esc(friendlyError(e))}</p>`; });
}
function showMyActivity() {
  activityDialog('My activity', 'Everything you have added, changed, requested or approved in the app. Only you and the admin can see this.',
    () => fetchActivity([where('by', '==', S.email)], 500), { showBy: false, empty: 'Nothing yet. Your additions and changes will appear here.' });
}
function showPersonActivity(pid) {
  const p = P(pid), emails = S.members.filter(m => m.personId === pid).map(m => m.email);
  activityDialog(`Activity: ${p.name}`, `What ${esc(p.name)} has done in the app${emails.length ? '' : ' (no account is linked to this person yet)'}, and every change made to ${esc(p.name)} by anyone.`, async () => {
    const [by, about] = await Promise.all([emails.length ? fetchActivity([where('by', 'in', emails.slice(0, 10))], 500) : [], fetchActivity([where('personId', '==', pid)], 300)]);
    const seen = new Set(); return [...by, ...about].filter(a => !seen.has(a.id) && seen.add(a.id)).sort((a, b) => actTime(b) - actTime(a));
  });
}
function showAccountActivity(email) {
  activityDialog(`Activity: ${personName(email)}`, `Everything done in the app by ${esc(idLabel(email))}.`, () => fetchActivity([where('by', '==', email)], 500), { showBy: false });
}
S.actF = { g: '', who: '', q: '' };
function adminActivityHTML() {
  const people = [...new Map(S.activity.map(a => [a.by, a.byName || idLabel(a.by)])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  return `<h2 class="section-title">Activity log</h2><p class="lead">Every addition, change, verification and approval in the app, newest first (the latest ${S.activity.length}). Entries cannot be edited or deleted.</p>
    <div class="act-filters"><select id="act-g" aria-label="Kind of activity">${ACT_GROUPS.map(([k, l]) => `<option value="${k}" ${S.actF.g === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select id="act-who" aria-label="Done by"><option value="">Everyone</option><option value="${esc(S.email)}" ${S.actF.who === S.email ? 'selected' : ''}>Me (admin)</option>${people.filter(([e]) => e !== S.email).map(([e, n]) => `<option value="${esc(e)}" ${S.actF.who === e ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <input id="act-q" type="search" placeholder="Search names or details" value="${esc(S.actF.q)}" aria-label="Search activity">
      <button class="btn small ghost" data-actcsv="1"><svg class="ico" aria-hidden="true"><use href="#i-download"/></svg>CSV</button></div>
    <div id="act-list">${actRowsHTML(adminActFiltered())}</div>`;
}
function adminActFiltered() {
  const { g, who, q } = S.actF, s = q.toLowerCase();
  return S.activity.filter(a => (!g || ACT[a.action]?.[2] === g) && (!who || a.by === who) && (!s || [a.personName, a.details, a.byName, ACT[a.action]?.[0]].join(' ').toLowerCase().includes(s)));
}
$('#admin-body').addEventListener('input', e => {
  if (!['act-g', 'act-who', 'act-q'].includes(e.target.id)) return;
  S.actF = { g: $('#act-g').value, who: $('#act-who').value, q: $('#act-q').value };
  $('#act-list').innerHTML = actRowsHTML(adminActFiltered());
});

/* ================= Onkungulu Yezimo (family-knowledge keepers) ================= */
const ELDER = 'Onkungulu Yezimo';
const isElderPerson = pid => [...S.elders.values()].some(e => e.personId === pid);
const myNomination = pid => S.myNoms.find(n => n.personId === pid);
function nominationsByPerson() {
  const g = new Map();
  for (const n of S.noms) { if (!g.has(n.personId)) g.set(n.personId, []); g.get(n.personId).push(n); }
  return [...g.entries()].filter(([pid]) => !isElderPerson(pid)).sort((a, b) => b[1].length - a[1].length);
}
function recommendElder(id) {
  const p = P(id);
  formDialog({
    title: `Recommend ${p.name} as ${ELDER}`, ok: 'Send recommendation',
    html: `<p class="lead"><strong>${ELDER}</strong> are relatives who know the family very well. Once the admin approves them, they can add and correct names, children, deaths and profiles for the whole family, with young relatives helping them on the phone or computer if needed.</p>`,
    fields: [{ name: 'reason', label: `Why should ${p.name.split(' ')[0]} be ${ELDER}?`, type: 'textarea', rows: 4, max: 1000, required: true, help: 'e.g. knows all the branches and elders, keeps track of births and funerals' }],
    onSubmit: async v => {
      const reason = String(v.reason || '').trim(); if (!reason) return false;
      await setDoc(doc(db, 'elderNominations', `${S.email}__${id}`), { personId: id, personName: p.name, reason, byEmail: S.email, byName: S.user.displayName || '', byPersonId: S.myPersonId || '', createdAt: serverTimestamp() }); notifyServer('nomination', `${S.email}__${id}`);
      toast(`Thank you! Your recommendation of ${p.name} was sent to the admin`); logAct('elder.recommend', id, reason);
    }
  });
}
async function approveElder(pid) {
  const em = ownerEmailOf(pid), p = P(pid);
  if (!em) return toast(`${p?.name || 'This person'} must sign in and be verified first (or link their Google account).`, true);
  await setDoc(doc(db, 'elders', em), { personId: pid, personName: p?.name || '', approvedAt: serverTimestamp() });
  await Promise.all(S.noms.filter(n => n.personId === pid).map(n => deleteDoc(doc(db, 'elderNominations', n.id))));
  toast(`${p?.name || em} is now ${ELDER}`); logAct('elder.approve', pid);
}
async function declineElder(pid) {
  await Promise.all(S.noms.filter(n => n.personId === pid).map(n => deleteDoc(doc(db, 'elderNominations', n.id))));
  toast('Recommendation declined'); logAct('elder.decline', pid);
}
function eldersAdminHTML() {
  const groups = nominationsByPerson();
  const list = [...S.elders.entries()].sort((a, b) => (a[1].personName || '').localeCompare(b[1].personName || ''));
  return `<p class="lead">${ELDER} can add and edit any person (names, children, deaths and burials), profiles and photos. Only you can delete people, verify members and approve ${ELDER}.</p>
    <h2 class="section-title">Recommendations</h2><div class="admin-list">${groups.length ? groups.map(([pid, ns]) => {
      const em = ownerEmailOf(pid);
      return `<div class="admin-item new"><div class="who">${esc(P(pid)?.name || ns[0].personName)} <span class="badge">${ns.length} recommendation${ns.length === 1 ? '' : 's'}</span></div>
        <div class="what">${em ? `Verified account: ${esc(idLabel(em))}` : '<strong>Not verified yet</strong>: they need to sign in and be verified (or use “Link Google account” on their node) before you can approve.'}</div>
        ${ns.map(n => `<p class="msg"><strong>${esc(n.byName || n.byEmail)}</strong>${P(n.byPersonId) ? ` (${esc(P(n.byPersonId).name)})` : ''}: ${esc(n.reason)}</p>`).join('')}
        <div class="row"><button class="btn small success" data-eapprove="${esc(pid)}" ${em ? '' : 'disabled'}><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>Approve as ${ELDER}</button>
          <button class="btn small ghost" data-view="${esc(pid)}">View in tree</button>
          <button class="btn small danger" data-edecline="${esc(pid)}">Decline</button></div></div>`;
    }).join('') : '<p class="empty-note">No recommendations waiting.</p>'}</div>
    <h2 class="section-title" style="margin-top:1.6rem">Current ${ELDER} (${list.length})</h2><div class="admin-list">${list.length ? list.map(([em, e]) => `
      <div class="admin-item"><div class="who">${esc(P(e.personId)?.name || e.personName)} <span class="what">${esc(idLabel(em))}</span></div>
        <div class="row"><button class="btn small ghost" data-view="${esc(e.personId)}">View in tree</button>
          <button class="btn small danger" data-eremove="${esc(em)}">Remove role</button></div></div>`).join('') : '<p class="empty-note">Nobody yet.</p>'}</div>`;
}
function eldersCardHTML() {
  const list = [...S.elders.values()].filter(e => S.persons.has(e.personId));
  return `<div class="chart"><h3>${ELDER}</h3><p class="cap">Relatives who know the family well and keep the tree accurate</p>
    ${list.length ? `<div class="kids">${list.map(e => `<button class="kid" data-elder-open="${esc(e.personId)}">${dotHTML(e.personId)}<span class="nm">${esc(P(e.personId).name)}</span></button>`).join('')}</div>`
      : '<p class="empty-chart">Nobody yet. Know someone who knows the family very well? Open their name in the tree and choose “Recommend as Onkungulu Yezimo”.</p>'}</div>`;
}

/* ================= views & badges ================= */
/* ================= profiles (self-shared, members only) ================= */
const THIS_YEAR = new Date().getFullYear();
const EMPLOYMENT = [['', 'Not shared'], ['employed', 'Employed'], ['self', 'Self-employed / business'], ['unemployed', 'Unemployed'], ['student', 'Student / learner'], ['retired', 'Retired / pensioner'], ['home', 'Home-maker / carer'], ['other', 'Other']];
const PROFESSIONS = ['Engineer', 'Doctor', 'Nurse', 'Pharmacist', 'Teacher / lecturer', 'Lawyer', 'Accountant / finance', 'IT / software', 'Police / military', 'Pastor / church', 'Farmer', 'Artisan / trades', 'Business owner', 'Civil servant', 'Driver', 'Other'];
const EDUCATION = [['', 'Not shared'], ['primary', 'Primary school'], ['secondary', 'Secondary school'], ['certificate', 'Certificate / diploma'], ['degree', 'Degree'], ['postgrad', 'Postgraduate']];
const SKILLS = ['Plumbing', 'Building / bricklaying', 'Welding', 'Electrical', 'Carpentry', 'Mechanic', 'Painting', 'Tiling', 'Roofing', 'Tailoring / sewing', 'Hairdressing', 'Cooking / catering', 'Baking', 'Driving', 'Photography', 'Music / DJ', 'Computers / IT', 'Phone repair', 'Bookkeeping', 'Tutoring', 'First aid / nursing', 'Crop farming', 'Livestock', 'Sales', 'Event planning', 'Cleaning', 'Gardening', 'Security'];
const HELP = ['Household chores', 'Childcare', 'Elder care', 'Cooking for events', 'Transport / lifts', 'Building & repairs', 'Event set-up', 'Farming / cattle', 'Homework help', 'Errands', 'Prayer & counselling'];
const BUSINESS = ['Pharmacy', 'Shop / retail', 'Salon / barber', 'Restaurant / bar', 'Transport / taxi', 'Construction', 'Farm', 'Clinic / health', 'Accommodation', 'Services', 'Other'];
const AGE_GROUPS = [['child', 'Children', '0–14', a => a < 15, '#5b8def'], ['youth', 'Youth', '15–35', a => a >= 15 && a <= 35, '#1d6b45'], ['adult', 'Adults', '36–59', a => a >= 36 && a <= 59, '#e0a521'], ['elder', 'Elders', '60+', a => a >= 60, '#b5245f']];
const prof = id => S.profiles.get(id) || null;
// A profession for the dashboard: the chosen/typed profession, or else the job title ("what you do").
const titleCase = v => v.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
function normProf(v) {
  v = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (!v) return '';
  return PROFESSIONS.find(x => x.toLowerCase() === v.toLowerCase()) || (v === v.toLowerCase() || v === v.toUpperCase() ? titleCase(v) : v);
}
const jobTitle = d => normProf(String(d?.occupation || '').split(/\s+(?:at|@|for|with|in)\s+|,|;|\(/i)[0].slice(0, 40));
const profOf = d => (d?.profession && d.profession !== 'Other') ? normProf(d.profession) : (jobTitle(d) || (d?.profession ? normProf(d.profession) : ''));
const allProfessions = () => [...new Set([...PROFESSIONS.filter(x => x !== 'Other'), ...[...S.profiles.values()].map(profOf).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
const ageOf = id => { const y = prof(id)?.birthYear; return y ? THIS_YEAR - y : null; };
const ageGroup = id => { const a = ageOf(id); if (a == null) return null; return AGE_GROUPS.find(g => g[3](a))?.[0] || null; };
const empLabel = v => EMPLOYMENT.find(e => e[0] === v)?.[1] || '';
const eduLabel = v => EDUCATION.find(e => e[0] === v)?.[1] || '';
const telHref = n => 'tel:' + String(n).replace(/[^\d+]/g, '');
const waHref = n => { let d = String(n).replace(/\D/g, ''); if (d.startsWith('0')) d = '264' + d.slice(1); return 'https://wa.me/' + d; };
const ownerEmailOf = pid => S.members.find(m => m.personId === pid)?.email || null;

function checkGrid(name, options, selected = []) {
  return `<div class="check-grid">${options.map(o => `<label><input type="checkbox" name="${name}[]" value="${esc(o)}" ${selected.includes(o) ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div>`;
}
function editProfile(id) {
  const p = P(id), d = prof(id) || {};
  const extraSkills = (d.skills || []).filter(s => !SKILLS.includes(s)).join(', ');
  const self = S.myPersonId === id;
  formDialog({
    title: self ? 'Your profile' : `Profile of ${p.name}`, ok: 'Save profile',
    html: `<p class="lead">Shared only with verified Okalyashanu family members, so relatives can find help, skills and opportunities. Fill in only what you are comfortable sharing.</p>`,
    after: `
      <fieldset class="fs"><legend>About</legend>
        <div class="field-row">${field({ name: 'birthYear', label: 'Year of birth', type: 'number', value: d.birthYear || '' })}
          ${field({ name: 'gender', label: 'Gender', type: 'select', value: d.gender || '', options: [['', 'Not shared'], ['female', 'Female'], ['male', 'Male']] })}</div>
        ${field({ name: 'location', label: 'Where do you live?', value: d.location || '', help: 'Town or village, region, e.g. Oshakati, Oshana' })}
        ${field({ name: 'about', label: 'A few words about yourself', type: 'textarea', value: d.about || '', max: 1000 })}
      </fieldset>
      <fieldset class="fs"><legend>Contact (members only)</legend>
        <div class="field-row">${field({ name: 'phone', label: 'Phone', type: 'tel', value: d.phone || '' })}${field({ name: 'whatsapp', label: 'WhatsApp', type: 'tel', value: d.whatsapp || '' })}</div>
        ${field({ name: 'email', label: 'Email', type: 'email', value: d.email || '' })}
      </fieldset>
      <fieldset class="fs"><legend>Work &amp; education</legend>
        <div class="field-row">${field({ name: 'employment', label: 'Work status', type: 'select', value: d.employment || '', options: EMPLOYMENT })}
          <div class="field"><label for="f-profession">Profession</label><input id="f-profession" name="profession" list="dl-prof" maxlength="60" autocomplete="off" value="${esc(d.profession || '')}" placeholder="Choose or type yours">
            <datalist id="dl-prof">${allProfessions().map(x => `<option value="${esc(x)}">`).join('')}</datalist><p class="help">Choose one, or type your own: it is added to the family’s list.</p></div></div>
        <div class="field-row">${field({ name: 'occupation', label: 'Job title / what you do', value: d.occupation || '', help: 'e.g. Civil engineer at NamWater' })}
          ${field({ name: 'education', label: 'Highest education', type: 'select', value: d.education || '', options: EDUCATION })}</div>
        <div class="field check"><input id="f-seek" name="seekingJob" type="checkbox" ${d.seekingJob ? 'checked' : ''}><label for="f-seek">I am looking for a job or work opportunities</label></div>
        ${field({ name: 'jobInterests', label: 'What kind of work?', value: d.jobInterests || '', max: 500 })}
      </fieldset>
      <fieldset class="fs"><legend>Skills</legend>
        ${checkGrid('skills', SKILLS, d.skills || [])}
        ${field({ name: 'otherSkills', label: 'Other skills', value: extraSkills, help: 'Separate with commas' })}
      </fieldset>
      <fieldset class="fs"><legend>Helping the family</legend>
        <div class="field check"><input id="f-help" name="availableToHelp" type="checkbox" ${d.availableToHelp ? 'checked' : ''}><label for="f-help">I am available to help family members</label></div>
        ${checkGrid('helpWith', HELP, d.helpWith || [])}
      </fieldset>
      <fieldset class="fs"><legend>Business</legend>
        <div class="field-row">${field({ name: 'businessName', label: 'Business name', value: d.businessName || '' })}
          ${field({ name: 'businessType', label: 'Type', type: 'select', value: d.businessType || '', options: [['', 'None'], ...BUSINESS.map(x => [x, x])] })}</div>
        ${field({ name: 'businessLocation', label: 'Business location', value: d.businessLocation || '' })}
        ${field({ name: 'businessInfo', label: 'What do you offer?', type: 'textarea', value: d.businessInfo || '', max: 500 })}
      </fieldset>`,
    onSubmit: async v => {
      const list = k => [].concat(v[k + '[]'] || []);
      const skills = [...new Set([...list('skills'), ...String(v.otherSkills || '').split(',').map(clean).filter(Boolean)])].slice(0, 30);
      const by = parseInt(v.birthYear, 10);
      const data = { updatedAt: serverTimestamp(), updatedBy: S.user.uid, skills, helpWith: list('helpWith').slice(0, 20), seekingJob: !!v.seekingJob, availableToHelp: !!v.availableToHelp };
      if (by > 1900 && by <= THIS_YEAR) data.birthYear = by;
      for (const k of ['gender', 'location', 'phone', 'whatsapp', 'email', 'occupation', 'profession', 'employment', 'education', 'jobInterests', 'businessName', 'businessType', 'businessLocation']) { const x = clean(v[k]).slice(0, 200); if (x) data[k] = x; }
      for (const k of ['about', 'businessInfo']) { const x = String(v[k] || '').trim().slice(0, k === 'about' ? 1000 : 500); if (x) data[k] = x; }
      await setDoc(doc(db, 'profiles', id), data);
      toast('Profile saved. Thank you for sharing!'); logAct('profile.save', id, id === S.myPersonId ? 'Own profile' : `Profile of ${P(id).name}`);
    }
  });
}
function profileSectionHTML(id) {
  const d = prof(id);
  if (!canSeePhotos()) return '';
  const rows = [];
  const add = (k, v) => { if (v) rows.push(`<dt>${k}</dt><dd>${v}</dd>`); };
  if (d) {
    const a = ageOf(id);
    add('Age', a != null && !isDead(id) ? `${a} (born ${d.birthYear})` : d.birthYear ? `Born ${d.birthYear}` : '');
    add('Lives in', esc(d.location || ''));
    add('Work', esc([empLabel(d.employment), d.occupation].filter(Boolean).join(' · ')));
    add('Profession', esc(d.profession || ''));
    add('Education', esc(eduLabel(d.education)));
    if (d.seekingJob) add('Looking for', `<span class="chip pink">Looking for work</span> ${esc(d.jobInterests || '')}`);
    if ((d.skills || []).length) add('Skills', `<span class="chips">${d.skills.map(s => `<span class="chip">${esc(s)}</span>`).join('')}</span>`);
    if (d.availableToHelp) add('Can help with', `<span class="chips"><span class="chip green">Available to help</span>${(d.helpWith || []).map(s => `<span class="chip">${esc(s)}</span>`).join('')}</span>`);
    if (d.businessName || d.businessType) add('Business', esc([d.businessName, d.businessType, d.businessLocation].filter(Boolean).join(' · ')) + (d.businessInfo ? `<br><span class="muted">${esc(d.businessInfo)}</span>` : ''));
    add('About', d.about ? `<span style="white-space:pre-wrap">${esc(d.about)}</span>` : '');
  }
  const contacts = chatButton(id) + (d ? contactButtons(d) : '');
  return `<section class="p-section"><h3>Profile</h3>${rows.length ? `<dl class="facts">${rows.join('')}</dl>` : `<p class="empty-note">${canPhoto(id) ? 'No profile shared yet. Add skills, work and contact details so relatives can find each other.' : 'No profile shared yet.'}</p>`}
    ${contacts ? `<div class="actions" style="margin-top:10px">${contacts}</div>` : ''}
    ${canPhoto(id) ? `<div class="actions" style="margin-top:10px">${btn('profile', 'primary small', 'i-user', d ? 'Edit profile' : 'Add profile')}</div>` : ''}</section>`;
}
function contactButtons(d) {
  let h = '';
  if (d.phone) h += `<a class="btn small" href="${telHref(d.phone)}"><svg class="ico" aria-hidden="true"><use href="#i-phone"/></svg>Call</a>`;
  if (d.whatsapp) h += `<a class="btn small" href="${waHref(d.whatsapp)}" target="_blank" rel="noopener"><svg class="ico" aria-hidden="true"><use href="#i-chat"/></svg>WhatsApp</a>`;
  if (d.email) h += `<a class="btn small" href="mailto:${esc(d.email)}"><svg class="ico" aria-hidden="true"><use href="#i-mail"/></svg>Email</a>`;
  return h;
}

/* ================= dashboard ================= */
function living() { return [...S.persons.values()].filter(p => !p.deceased); }
function tally(ids, fn) { const m = new Map(); for (const id of ids) for (const k of [].concat(fn(id) || [])) if (k) m.set(k, (m.get(k) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); }
function barsHTML(rows, { filter, max = 8, color } = {}) {
  if (!rows.length) return '<p class="empty-chart">Nothing shared yet.</p>';
  const top = Math.max(...rows.map(r => r[1]));
  return `<div class="bars">${rows.slice(0, max).map(([k, n, label]) => {
    const inner = `<span class="bl">${esc(label || k)}</span><span class="track"><span class="fill" data-w="${Math.round(n / top * 100)}" style="--c:${color || 'var(--accent)'}"></span></span><span class="n">${n}</span>`;
    return filter ? `<button class="bar" data-f="${esc(filter)}" data-v="${esc(k)}" title="Show these people">${inner}</button>` : `<div class="bar">${inner}</div>`;
  }).join('')}</div>`;
}
function colsHTML(rows, filter) {
  const top = Math.max(1, ...rows.map(r => r[1]));
  return `<div class="cols">${rows.map(([k, n, label, sub, c]) => `<${filter ? `button data-f="${filter}" data-v="${k}"` : 'div'} class="col"><span class="cn">${n}</span><span class="cfill" data-h="${Math.round(n / top * 100)}" style="--c:${c || 'var(--accent)'}"></span><span class="cl">${esc(label)}${sub ? `<br>${esc(sub)}` : ''}</span></${filter ? 'button' : 'div'}>`).join('')}</div>`;
}
function kpi(icon, v, l, s = '', cls = '', filter = '') {
  return `<${filter ? `button data-f="${filter}" data-v="1"` : 'div'} class="kpi ${cls}"><svg class="ico" aria-hidden="true"><use href="#${icon}"/></svg><span class="v" data-n="${v}">0</span><span class="l">${l}</span>${s ? `<span class="s">${s}</span>` : ''}</${filter ? 'button' : 'div'}>`;
}
function renderDashboard() {
  if (!S.rootId) return;
  const st = S.stats || {}, live = living(), liveIds = live.map(p => p.id);
  const members = canSeePhotos();
  const withProf = liveIds.filter(id => prof(id));
  const known = liveIds.filter(id => ageOf(id) != null);
  const ag = Object.fromEntries(AGE_GROUPS.map(g => [g[0], known.filter(id => ageGroup(id) === g[0]).length]));
  const count = f => withProf.filter(id => f(prof(id))).length;
  let k = kpi('i-people', S.persons.size, 'People in the tree') + kpi('i-layers', (st.maxGen ?? 0) + 1, 'Generations') + kpi('i-candle', st.memory || 0, 'In loving memory', '', 'mem');
  if (members) {
    k += kpi('i-user', withProf.length, 'Profiles shared', `${live.length ? Math.round(withProf.length / live.length * 100) : 0}% of living relatives`, '', 'all')
      + kpi('i-chart', ag.youth, 'Young people', 'aged 15–35', 'gold', 'age:youth')
      + kpi('i-briefcase', count(d => d.employment === 'unemployed'), 'Unemployed', '', 'warn', 'emp:unemployed')
      + kpi('i-search', count(d => d.seekingJob), 'Looking for work', '', 'warn', 'flag:seeking')
      + kpi('i-hand', count(d => d.availableToHelp), 'Available to help', '', '', 'flag:help')
      + kpi('i-tool', count(d => (d.skills || []).length), 'With skills listed', '', '', 'flag:skills')
      + kpi('i-store', count(d => d.businessName || d.businessType), 'Businesses', '', 'gold', 'flag:business');
  }
  $('#share-glance').hidden = !members;
  $('#kpis').innerHTML = k;
  const gens = Array.from({ length: (st.maxGen ?? 0) + 1 }, (_, g) => [String(g), 0, `Gen ${g + 1}`, '', genColor(g)]);
  for (const [id, g] of S.depth) gens[g] && gens[g][1]++;
  let c = `<div class="chart"><h3>People per generation</h3><p class="cap">Tap a bar to see everyone in that generation</p>${colsHTML(gens, 'gen')}</div>`;
  if (members) {
    c += `<div class="chart"><h3>Age groups</h3><p class="cap">${known.length} of ${live.length} living relatives shared their year of birth</p>${colsHTML(AGE_GROUPS.map(g => [g[0], ag[g[0]], g[1], g[2], g[4]]), 'age')}</div>`;
    c += `<div class="chart"><h3>Work status</h3><p class="cap">Tap a bar to see who</p>${barsHTML(tally(withProf, id => prof(id).employment).map(([kk, n]) => [kk, n, empLabel(kk)]), { filter: 'emp' })}</div>`;
    c += `<div class="chart"><h3>Skills in the family</h3><p class="cap">Who to call for a plumber, builder, welder…</p>${barsHTML(tally(withProf, id => prof(id).skills), { filter: 'skill', max: 10, color: '#e0a521' })}</div>`;
    c += `<div class="chart"><h3>Professions</h3><p class="cap">Engineers, doctors, teachers and more</p>${barsHTML(tally(withProf, id => profOf(prof(id))), { filter: 'profession', max: 40, color: '#5b8def' })}</div>`;
    c += `<div class="chart"><h3>Help on offer</h3><p class="cap">Relatives available to help with…</p>${barsHTML(tally(withProf.filter(id => prof(id).availableToHelp), id => prof(id).helpWith), { filter: 'help', max: 8, color: '#1d6b45' })}</div>`;
    c += `<div class="chart"><h3>Businesses</h3><p class="cap">Family-owned businesses by type</p>${barsHTML(tally(withProf, id => prof(id).businessType), { filter: 'btype', max: 8, color: '#b5245f' })}</div>`;
    c += eldersCardHTML();
    c += `<div class="chart"><h3>Where the family lives</h3><p class="cap">Top places</p>${barsHTML(tally(withProf, id => clean(prof(id).location).split(',')[0]), { filter: 'loc', max: 8, color: '#3d405b' })}</div>`;
    $('#dash-note').textContent = withProf.length < 20 ? 'The more relatives share their profile, the more useful these numbers become.' : '';
  } else {
    c += `<div class="chart"><h3>Family statistics</h3><p class="cap">Ages, work, skills, professions and businesses</p><p class="empty-chart">Sign in and get verified as a family member to see who can help, who is looking for work, and the skills in the family.</p>${S.user ? '' : '<button class="btn primary small" data-b="signin">Sign in</button>'}</div>`;
    $('#dash-note').textContent = '';
  }
  $('#charts').innerHTML = c;
  renderOnline();
  // visual effects: count up, grow bars
  document.querySelectorAll('#kpis .v').forEach(el => countUp(el, +el.dataset.n));
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.querySelectorAll('#charts .fill').forEach((el, i) => setTimeout(() => el.style.width = el.dataset.w + '%', i * 30));
    document.querySelectorAll('#charts .cfill').forEach((el, i) => setTimeout(() => el.style.height = Math.max(2, el.dataset.h) + '%', i * 60));
  }));
}
function applyDashFilter(f, v) {
  S.pf = { q: '', skill: '', profession: '', emp: '', age: '', help: '', btype: '', loc: '', flags: new Set() };
  const [kind, val] = f.includes(':') ? f.split(':') : [f, v];
  if (kind === 'flag') S.pf.flags.add(val);
  else if (kind !== 'all') S.pf[kind] = val;
  setView('people');
}
$('#view-tree').addEventListener('click', e => {
  const b = e.target.closest('[data-f]'); if (b?.dataset.f === 'gen') return openGeneration(b.dataset.v); if (b) return applyDashFilter(b.dataset.f, b.dataset.v);
  const eo = e.target.closest('[data-elder-open]'); if (eo) return reveal(eo.dataset.elderOpen);
  if (e.target.closest('#charts [data-b=signin]')) signIn();
});

/* ================= "Family at a glance" picture (PNG for WhatsApp groups) ================= */
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
function rrect(x, ctx, X, Y, W, H, r) { ctx.beginPath(); ctx.roundRect(X, Y, W, H, r); x && (ctx.fillStyle = x, ctx.fill()); }
async function glanceCanvas() {
  await Promise.all(['400', '500', '700', '800'].map(w => document.fonts.load(`${w} 40px Inter`).catch(() => {})));
  const [logo, qr] = await Promise.all([loadImg('icons/icon-192.png'), loadImg('guide/okalyashanu-qr.png').catch(() => null)]);
  const W = 1080, H = 1350, M = 70, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), F = (w, s) => `${w} ${s}px Inter, system-ui, sans-serif`, GREEN = '#1d6b45', INK = '#16181d', GREY = '#5b6070';
  const live = living().map(p => p.id), withProf = live.filter(id => prof(id)), count = f => withProf.filter(id => f(prof(id))).length;
  const st = S.stats || {}, today = todayStr();
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  // header
  c.drawImage(logo, M, 52, 84, 84);
  c.fillStyle = INK; c.font = F(800, 25); c.letterSpacing = '5px'; c.fillText('OKALYASHANU', M + 104, 88); c.letterSpacing = '0px';
  c.fillStyle = GREY; c.font = F(500, 22); c.fillText('Family Tree · Family Network', M + 104, 120);
  c.fillStyle = INK; c.font = F(800, 72); c.fillText('Family at a glance', M, 236);
  c.fillStyle = GREEN; c.font = F(600, 30);
  c.fillText(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), M, 284);
  // KPI tiles
  const tiles = [[S.persons.size, 'People in the tree', '#f1f8f3', GREEN], [(st.maxGen ?? 0) + 1, 'Generations', '#f1f8f3', GREEN],
    [withProf.length, 'Profiles shared', '#f1f8f3', GREEN], [count(d => d.seekingJob), 'Looking for work', '#fdf1e7', '#b4561b'],
    [count(d => d.availableToHelp), 'Available to help', '#eef3fd', '#3157b5'], [count(d => d.businessName || d.businessType), 'Businesses', '#fbf6e9', '#a07510']];
  const tw = (W - 2 * M - 40) / 3, th = 150;
  tiles.forEach(([v, l, bg, fg], i) => {
    const x = M + (i % 3) * (tw + 20), y = 320 + Math.floor(i / 3) * (th + 20);
    rrect(bg, c, x, y, tw, th, 24);
    c.fillStyle = fg; c.font = F(800, 62); c.fillText(String(v), x + 26, y + 82);
    c.fillStyle = INK; c.font = F(600, 24); c.fillText(l, x + 26, y + 124);
  });
  let y = 320 + 2 * th + 20 + 62;
  // chip rows
  const chips = (title, items, color, empty) => {
    c.fillStyle = INK; c.font = F(700, 32); c.fillText(title, M, y); y += 22;
    if (!items.length) { c.fillStyle = GREY; c.font = F(400, 25); c.fillText(empty, M, y + 34); y += 104; return; }
    let x = M, rowY = y; c.font = F(600, 25);
    for (const [k, n] of items) {
      const label = `${k}  ·  ${n}`, w = c.measureText(label).width + 40;
      if (x + w > W - M) { x = M; rowY += 62; if (rowY > y + 62) break; }
      rrect(color + '1f', c, x, rowY, w, 50, 25); c.fillStyle = color; c.fillText(label, x + 20, rowY + 34); x += w + 12;
    }
    y = rowY + 50 + 54;
  };
  chips('Skills in the family', tally(withProf, id => prof(id).skills).slice(0, 10), GREEN, 'Add your skills in the app, so relatives know who to call.');
  chips('Help on offer', tally(withProf.filter(id => prof(id).availableToHelp), id => prof(id).helpWith).slice(0, 8), '#3157b5', 'Offer help in your profile: childcare, transport, repairs…');
  // coming up
  const ev = [...S.ann.values()].filter(a => a.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 2);
  c.fillStyle = INK; c.font = F(700, 32); c.fillText('Coming up', M, y); y += 20;
  if (!ev.length) { c.fillStyle = GREY; c.font = F(400, 25); c.fillText('No upcoming family events yet.', M, y + 34); y += 60; }
  for (const a of ev) {
    const d = new Date(a.date + 'T12:00:00');
    rrect('#f4f5f7', c, M, y, W - 2 * M, 76, 18);
    c.fillStyle = GREEN; c.font = F(800, 24); c.fillText(d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toUpperCase(), M + 22, y + 47);
    c.fillStyle = INK; c.font = F(600, 27);
    let t = a.title || 'Family event'; while (c.measureText(t).width > W - 2 * M - 170 && t.length > 4) t = t.slice(0, -2);
    c.fillText(t === (a.title || 'Family event') ? t : t + '…', M + 140, y + 48); y += 88;
  }
  // tip (fills the space while few profiles are shared)
  const fy = H - 210;
  if (y < fy - 150) {
    const by = fy - 140; rrect('#fbf6e9', c, M, by, W - 2 * M, 104, 20);
    c.fillStyle = '#7a5a0c'; c.font = F(600, 25);
    c.fillText('Add your skills, work and business to your profile:', M + 28, by + 44);
    c.fillText('the more of us who share, the more we can help each other.', M + 28, by + 80);
  }
  // footer
  c.fillStyle = GREEN; c.fillRect(0, fy, W, 210);
  if (qr) { rrect('#fff', c, M, fy + 30, 150, 150, 14); c.drawImage(qr, M + 8, fy + 38, 134, 134); }
  const tx = qr ? M + 180 : M;
  c.fillStyle = '#fff'; c.font = F(800, 33); c.fillText('Need help? Looking for work?', tx, fy + 82);
  c.font = F(500, 25); c.fillText('Open People in the app and find a relative.', tx, fy + 122);
  c.fillStyle = '#ffe08a'; c.font = F(700, 26); c.fillText(location.host.endsWith('github.io') ? 'okalyashanu-family-tree.web.app' : location.host, tx, fy + 160);
  return cv;
}
async function shareGlance() {
  const btn = $('#share-glance'); btn.disabled = true;
  try {
    const cv = await glanceCanvas(), url = cv.toDataURL('image/png');
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    const fname = `okalyashanu-family-at-a-glance-${todayStr()}.png`, file = new File([blob], fname, { type: 'image/png' });
    const canShare = !!navigator.canShare?.({ files: [file] });
    formDialog({
      title: 'Family at a glance', hideOk: true,
      html: `<img src="${url}" alt="Family at a glance picture" style="width:100%;border-radius:12px;border:1px solid var(--line,#e3e4e8)">
        <p class="muted small" style="margin:10px 0">Only totals are shown: no names, ages or contact details. Share it on the family WhatsApp group.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${canShare ? '<button type="button" class="btn primary" id="glance-share">Share…</button>' : ''}
        <a class="btn ${canShare ? '' : 'primary'}" id="glance-dl" href="${url}" download="${fname}">Download PNG</a></div>`,
      onOpen: () => $('#glance-share')?.addEventListener('click', () =>
        navigator.share({ files: [file], title: 'Okalyashanu: family at a glance' }).catch(e => e.name !== 'AbortError' && toast('Could not share; use Download instead', true)))
    });
  } catch (e) { console.error(e); toast('Could not create the picture', true); }
  finally { btn.disabled = false; }
}
$('#share-glance').addEventListener('click', shareGlance);

/* ================= print: a PDF of the whole tree, or of one person and their children =================
   The PDF itself is drawn by js/print.js (jsPDF, loaded on first use) in this app's own brand style. */
const PRINT_THEME = { style: 'millet', ink: '#16181d', accent: '#1d6b45', gold: '#e0a521', grain: '#ffe08a', kicker: '#ffe08a', gradient: ['#4F7FE6', '#7A5BE0', '#C2367F'], muted: '#5b6070', line: '#e3e4e8', soft: '#f1f2f4', genColors: GEN_COLORS, site: 'okalyashanu-family-tree.web.app', slug: 'okalyashanu' };
const printBrand = () => ({ family: APP.name || APPNAME_DEFAULT, slogan: '', kicker: appTitle(APP.name || APPNAME_DEFAULT), app: APP.name || APPNAME_DEFAULT });
async function printLogo() {
  const img = await loadImg(APP.icon || 'icons/icon-512.png'), c = document.createElement('canvas'); c.width = c.height = 320;
  c.getContext('2d').drawImage(img, 0, 0, 320, 320); return c.toDataURL('image/png');
}
async function createPdf({ kind, size, personId = '', gen = 0 }) {
  const [{ buildFamilyPdf }, logo] = await Promise.all([import('./print.js?v=2'), printLogo().catch(() => null)]);
  const r = await buildFamilyPdf({ kind, size, personId, gen, logo, theme: PRINT_THEME, brand: printBrand(), fmtDate,
    data: { persons: S.persons, kids: childIds, depth: S.depth, rootId: S.rootId } });
  pdfReady(r, kind === 'tree' ? 'The whole family tree' : kind === 'generation' ? `Everyone in generation ${gen + 1}` : `${P(personId).name} and their children`, size, kind === 'branch' ? personId : '');
}
function printDialog(preId = '') {
  if (!S.rootId) { toast('The family tree is still loading. Please try again in a moment.', true); return; }
  let kind = preId ? 'branch' : 'tree', chosen = P(preId) ? preId : (S.myPersonId && P(S.myPersonId) ? S.myPersonId : '');
  const size = localStorage.getItem('ft-print-size') === 'a3' ? 'a3' : 'a4';
  const fams = [...S.kids.values()].filter(a => a.length).length;
  const html = `<div class="pr-kinds" role="radiogroup" aria-label="What to print">
      <label class="pr-kind"><input type="radio" name="pkind" value="tree" ${kind === 'tree' ? 'checked' : ''}>
        <span><strong><svg class="ico" aria-hidden="true"><use href="#i-list"/></svg>The whole family tree</strong>
        <small>Every family listed: each parent with their children, generation by generation, and an index of all names. ${S.persons.size} people in ${fams} families, on as many pages as needed.</small></span></label>
      <label class="pr-kind"><input type="radio" name="pkind" value="branch" ${kind === 'branch' ? 'checked' : ''}>
        <span><strong><svg class="ico" aria-hidden="true"><use href="#i-me"/></svg>One person and their children</strong>
        <small>Search for a relative, or yourself. They go on top of the page with their children listed underneath.</small></span></label>
      <label class="pr-kind"><input type="radio" name="pkind" value="generation">
        <span><strong><svg class="ico" aria-hidden="true"><use href="#i-layers"/></svg>Everyone in one generation</strong>
        <small>All the people of the same generation in one place, under their parents, on A4 paper.</small></span></label>
    </div>
    <div id="pr-gen" class="field" hidden><label for="pr-gen-sel">Which generation?</label><select id="pr-gen-sel">${genOptions(S.depth.get(S.selected) ?? S.depth.get(S.myPersonId) ?? 0)}</select></div>
    <div id="pr-branch" ${kind === 'branch' ? '' : 'hidden'}>
      <div class="field"><label for="pr-q">Search for the relative’s name (or your own)</label>
        <input id="pr-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Type a name, e.g. a first name or surname"></div>
      <div class="pick-results" id="pr-res"></div><div id="pr-sel"></div>
    </div>
    <fieldset class="pr-size"><legend>Paper size</legend>
      <label><input type="radio" name="psize" value="a4" ${size === 'a4' ? 'checked' : ''}><span><strong>A4</strong><small>210 × 297 mm, normal paper</small></span></label>
      <label><input type="radio" name="psize" value="a3" ${size === 'a3' ? 'checked' : ''}><span><strong>A3</strong><small>297 × 420 mm, larger print</small></span></label>
    </fieldset>`;
  const sel = () => {
    const box = $('#pr-sel'), q = $('#pr-q');
    if (!chosen) { box.innerHTML = ''; q.hidden = false; return; }
    const n = childIds(chosen).length;
    box.innerHTML = `<div class="jpick"><span>${dotHTML(chosen)}</span><span style="flex:1"><strong>${isDead(chosen) ? '† ' : ''}${esc(P(chosen).name)}</strong>${chosen === S.myPersonId ? ' <span class="help">(you)</span>' : ''}<br>
      <span class="help">Generation ${(S.depth.get(chosen) || 0) + 1} · ${plural(n, 'child')} · ${esc(lineageOf(chosen))}</span></span>
      <button type="button" class="jx" aria-label="Choose someone else">×</button></div>`;
    q.hidden = true; $('#pr-res').innerHTML = '';
    box.querySelector('.jx').onclick = () => { chosen = ''; sel(); q.value = ''; q.focus(); };
  };
  formDialog({
    title: 'Print the family tree (PDF)', ok: 'Create the PDF', html,
    onOpen: dlg => {
      const q = $('#pr-q'), res = $('#pr-res');
      dlg.querySelectorAll('input[name=pkind]').forEach(r => r.onchange = () => { kind = r.value; $('#pr-branch').hidden = kind !== 'branch'; $('#pr-gen').hidden = kind !== 'generation'; dlg.querySelector('.pr-size').hidden = kind === 'generation'; if (kind === 'branch' && !chosen) q.focus(); });
      q.oninput = () => {
        const words = q.value.trim().toLowerCase().split(/\s+/).filter(w => w.length > 1); if (!words.length) { res.innerHTML = ''; return; }
        const hits = [...S.persons.values()].map(p => [p, words.filter(w => p.name.toLowerCase().includes(w)).length]).filter(a => a[1])
          .sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name)).slice(0, 12).map(a => a[0]);
        res.innerHTML = hits.map(p => `<button type="button" data-pick="${p.id}">${dotHTML(p.id)}<span><strong>${p.deceased ? '† ' : ''}${esc(p.name)}</strong><br>
          <span class="help">Gen ${(S.depth.get(p.id) || 0) + 1} · ${P(p.parentId) ? 'child of ' + esc(P(p.parentId).name) : 'family root'} · ${plural(childIds(p.id).length, 'child')}</span></span></button>`).join('')
          || '<p class="empty-note">No one with that name in the tree. Check the spelling, or try only the first name.</p>';
      };
      q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); res.querySelector('[data-pick]')?.click(); } };
      res.onclick = e => { const b = e.target.closest('[data-pick]'); if (b) { chosen = b.dataset.pick; sel(); } };
      sel();
      if (kind === 'branch' && !chosen) setTimeout(() => q.focus(), 80);
    },
    onSubmit: async (v, form) => {
      const sz = form.querySelector('input[name=psize]:checked')?.value === 'a3' ? 'a3' : 'a4';
      if (kind === 'branch' && !chosen) { toast('Search for the person first and tap their name', true); $('#pr-q').focus(); return false; }
      localStorage.setItem('ft-print-size', sz);
      const ok = $('#dialog-ok'), label = ok.textContent; ok.textContent = 'Making the PDF…';
      try {
        await createPdf({ kind, size: kind === 'generation' ? 'a4' : sz, personId: chosen, gen: +form.querySelector('#pr-gen-sel').value });
      } catch (e) { console.error(e); toast(e.message || 'Could not make the PDF', true); ok.textContent = label; }
      return false;
    }
  });
}
let pdfUrl = null;
function pdfReady(r, what, size, pid) {
  if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  pdfUrl = URL.createObjectURL(r.blob);
  const file = new File([r.blob], r.filename, { type: 'application/pdf' }), canShare = !!navigator.canShare?.({ files: [file] });
  formDialog({
    title: 'Your PDF is ready', hideOk: true,
    html: `<div class="pr-done"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg><div><strong>${esc(what)}</strong><br>
        <span class="help">${r.pages} page${r.pages === 1 ? '' : 's'} · ${size.toUpperCase()} · ${Math.max(1, Math.round(r.blob.size / 1024))} KB</span></div></div>
      <div class="pr-actions"><a class="btn primary" href="${pdfUrl}" download="${esc(r.filename)}"><svg class="ico" aria-hidden="true"><use href="#i-download"/></svg>Download PDF</a>
        <a class="btn" href="${pdfUrl}" target="_blank" rel="noopener"><svg class="ico" aria-hidden="true"><use href="#i-print"/></svg>Open to print</a>
        ${canShare ? '<button type="button" class="btn" id="pdf-share"><svg class="ico" aria-hidden="true"><use href="#i-share"/></svg>Share…</button>' : ''}</div>
      <p class="help">To print on paper, open the PDF and choose <strong>Print</strong>, with <strong>${size.toUpperCase()}</strong> paper in the printer settings.</p>
      <button type="button" class="btn ghost small" id="pdf-again">Make another PDF</button>`,
    onOpen: () => {
      $('#pdf-share')?.addEventListener('click', () => navigator.share({ files: [file], title: what }).catch(e => e.name !== 'AbortError' && toast('Could not share; use Download instead', true)));
      $('#pdf-again').addEventListener('click', () => printDialog(pid));
    }
  });
}
$('#print-tree')?.addEventListener('click', () => printDialog());
$('#foot-print')?.addEventListener('click', () => printDialog());

/* ================= everyone in one generation: a list, and an A4 PDF ================= */
// in tree order, so brothers and sisters stay together
function generationIds(g) { let ids = S.rootId ? [S.rootId] : []; for (let i = 0; i < g; i++) ids = ids.flatMap(childIds); return ids; }
function descentText(id) { const out = []; for (let p = P(P(id)?.parentId), n = 0; p && n < 40; p = P(p.parentId), n++) out.push('child of ' + p.name); return out.join(', '); }
const genOptions = g => Array.from({ length: (S.stats?.maxGen ?? 0) + 1 }, (_, i) => `<option value="${i}" ${i === g ? 'selected' : ''}>Generation ${i + 1} (${generationIds(i).length})</option>`).join('');
function openGeneration(g) {
  if (!S.rootId) { toast('The family tree is still loading. Please try again in a moment.', true); return; }
  g = Math.max(0, Math.min(S.stats?.maxGen ?? 0, +g || 0));
  formDialog({
    title: 'People of one generation', ok: 'Print as PDF (A4)',
    html: `<div class="gen-tools"><div class="field"><label for="gen-sel">Generation</label><select id="gen-sel">${genOptions(g)}</select></div>
        <div class="field"><label for="gen-q">Find a name in this list</label><input id="gen-q" type="search" autocomplete="off" placeholder="Type a name"></div></div>
      <p class="help" id="gen-sum" aria-live="polite"></p><div class="gen-list" id="gen-list"></div>`,
    onOpen: () => {
      const draw = () => {
        const ids = generationIds(g), words = $('#gen-q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const show = ids.filter(id => words.every(w => P(id).name.toLowerCase().includes(w))), groups = new Map();
        show.forEach(id => { const k = P(id).parentId || ''; groups.has(k) ? groups.get(k).push(id) : groups.set(k, [id]); });
        $('#gen-sum').textContent = (words.length ? `${show.length} of ${ids.length}` : ids.length) + (ids.length === 1 ? ' person' : ' people') + (g ? `, children of ${new Set(ids.map(id => P(id).parentId)).size} ${new Set(ids.map(id => P(id).parentId)).size === 1 ? 'parent' : 'parents'}` : ', the first known ancestor') + '. Tap a name to open it in the tree.';
        $('#gen-list').innerHTML = [...groups].map(([pid, kids]) => `<section style="--c:${genColor(g)}">${P(pid) ? `<h3>Children of ${isDead(pid) ? '† ' : ''}${esc(P(pid).name)}</h3>${descentText(pid) ? `<p class="help">${esc(P(pid).name)} is a ${esc(descentText(pid))}</p>` : ''}` : ''}
          <div class="gen-people">${kids.map(id => { const p = P(id), n = childIds(id).length; return `<button type="button" data-gen-open="${id}">${dotHTML(id)}<span><strong>${isDead(id) ? '† ' : ''}${esc(p.name)}</strong>${id === S.myPersonId ? ' <span class="help">(you)</span>' : ''}<br><span class="help">${n ? plural(n, 'child') : 'No children recorded'}${p.married ? ` · married${p.spouse ? ' to ' + esc(p.spouse) : ''}` : ''}</span></span></button>`; }).join('')}</div></section>`).join('')
          || '<p class="empty-note">No one with that name in this generation.</p>';
      };
      $('#gen-sel').onchange = e => { g = +e.target.value; $('#gen-q').value = ''; draw(); $('#gen-list').scrollTop = 0; };
      $('#gen-q').oninput = draw; $('#gen-q').onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
      $('#gen-list').onclick = e => { const b = e.target.closest('[data-gen-open]'); if (b) { $('#dialog').close(); setView('tree'); reveal(b.dataset.genOpen); } };
      draw();
    },
    onSubmit: async () => {
      const ok = $('#dialog-ok'), label = ok.textContent; ok.textContent = 'Making the PDF…';
      try { await createPdf({ kind: 'generation', size: 'a4', gen: g }); } catch (e) { console.error(e); toast(e.message || 'Could not make the PDF', true); ok.textContent = label; }
      return false;
    }
  });
}
$('#foot-gen')?.addEventListener('click', () => openGeneration(S.depth.get(S.selected) ?? S.depth.get(S.myPersonId) ?? 0));

/* ================= people & skills directory ================= */
S.pf = { q: '', skill: '', profession: '', emp: '', age: '', help: '', btype: '', loc: '', flags: new Set() };
function peopleMatches() {
  const f = S.pf, q = f.q.toLowerCase();
  return [...S.profiles.keys()].filter(id => S.persons.has(id) && !isDead(id)).filter(id => {
    const d = prof(id), p = P(id);
    if (q && ![p.name, d.occupation, d.profession, d.location, d.businessName, d.businessType, d.jobInterests, d.about, ...(d.skills || []), ...(d.helpWith || [])].join(' ').toLowerCase().includes(q)) return false;
    if (f.skill && !(d.skills || []).includes(f.skill)) return false;
    if (f.profession && profOf(d) !== f.profession) return false;
    if (f.emp && d.employment !== f.emp) return false;
    if (f.age && ageGroup(id) !== f.age) return false;
    if (f.help && !(d.availableToHelp && (d.helpWith || []).includes(f.help))) return false;
    if (f.btype && d.businessType !== f.btype) return false;
    if (f.loc && clean(d.location).split(',')[0] !== f.loc) return false;
    if (f.flags.has('seeking') && !d.seekingJob) return false;
    if (f.flags.has('help') && !d.availableToHelp) return false;
    if (f.flags.has('business') && !(d.businessName || d.businessType)) return false;
    if (f.flags.has('skills') && !(d.skills || []).length) return false;
    return true;
  }).sort((a, b) => P(a).name.localeCompare(P(b).name));
}
function opt(list, cur, all) { return `<option value="">${all}</option>` + list.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join(''); }
function renderPeople() {
  const body = $('#people-body');
  if (!S.user) { body.innerHTML = emptyCard('i-people', 'The family directory is for verified family members.', `<button class="btn primary" data-p="signin">Sign in</button>`); return; }
  if (!canSeePhotos()) { body.innerHTML = emptyCard('i-me', S.myClaim ? `Once the admin verifies you as <strong>${esc(S.myClaim.personName)}</strong>, you can see and share profiles here.` : 'First show us who you are in the tree, then the admin will verify you.', S.myClaim ? '' : `<button class="btn primary" data-p="findme">Find myself</button>`); return; }
  const f = S.pf, ids = [...S.profiles.keys()].filter(id => S.persons.has(id));
  const allSkills = [...new Set([...SKILLS, ...ids.flatMap(id => prof(id).skills || [])])].sort();
  const locs = tally(ids, id => clean(prof(id).location).split(',')[0]).map(r => r[0]);
  const res = peopleMatches();
  const keepFocus = document.activeElement?.id === 'pf-q', nf = ['skill', 'profession', 'emp', 'age', 'help', 'btype', 'loc'].filter(k => f[k]).length;
  body.innerHTML = `<div class="filters">
      <div class="filter-row">
        <input type="search" id="pf-q" placeholder="Search name, skill, job, place or business" value="${esc(f.q)}" aria-label="Search profiles">
        ${S.myPersonId ? btn('myprofile', 'primary small', 'i-user', 'My profile') : ''}
      </div>
      <details class="fmore" ${S.pfOpen || innerWidth > 700 ? 'open' : ''}><summary><svg class="ico" aria-hidden="true"><use href="#i-list"/></svg>Filters${nf ? ` (${nf} on)` : ''}</summary><div class="filter-row">
        <select data-k="skill" aria-label="Skill">${opt(allSkills.map(s => [s, s]), f.skill, 'Any skill')}</select>
        <select data-k="profession" aria-label="Profession">${opt(allProfessions().map(s => [s, s]), f.profession, 'Any profession')}</select>
        <select data-k="emp" aria-label="Work status">${opt(EMPLOYMENT.slice(1), f.emp, 'Any work status')}</select>
        <select data-k="age" aria-label="Age group">${opt(AGE_GROUPS.map(g => [g[0], `${g[1]} (${g[2]})`]), f.age, 'Any age')}</select>
        <select data-k="help" aria-label="Help with">${opt(HELP.map(s => [s, s]), f.help, 'Any help')}</select>
        <select data-k="btype" aria-label="Business type">${opt(BUSINESS.map(s => [s, s]), f.btype, 'Any business')}</select>
        <select data-k="loc" aria-label="Place">${opt(locs.map(s => [s, s]), f.loc, 'Anywhere')}</select>
      </div></details>
      <div class="filter-row flags">${[['seeking', 'Looking for work'], ['help', 'Available to help'], ['business', 'Has a business'], ['skills', 'Has skills']].map(([k, l]) => `<button class="toggle" data-flag="${k}" aria-pressed="${f.flags.has(k)}">${l}</button>`).join('')}
        <button class="btn ghost small" data-p="clear">Clear filters</button></div>
    </div>
    <div class="result-bar"><span><strong>${res.length}</strong> ${res.length === 1 ? 'person' : 'people'} found · ${S.profiles.size} profiles shared</span>
      ${res.length ? `<button class="btn small" data-p="event"><svg class="ico" aria-hidden="true"><use href="#i-calendar"/></svg>Invite these people to an event</button>` : ''}</div>
    ${res.length ? `<div class="cards">${res.slice(0, 120).map((id, i) => personCard(id, i)).join('')}</div>` : emptyCard('i-search', ids.length ? 'No one matches these filters.' : 'No profiles shared yet. Be the first!', S.myPersonId ? btn('myprofile', 'primary', 'i-user', 'Share my profile') : '')}`;
  if (keepFocus) { const q = $('#pf-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}
function personCard(id, i) {
  const p = P(id), d = prof(id), a = ageOf(id);
  const flags = [d.seekingJob ? '<span class="chip pink">Looking for work</span>' : '', d.availableToHelp ? '<span class="chip green">Available to help</span>' : '', d.employment === 'unemployed' ? '<span class="chip">Unemployed</span>' : '', S.myPersonId === id ? '<span class="chip gold">You</span>' : '', isElderPerson(id) ? '<span class="chip gold">Onkungulu Yezimo</span>' : '', ownerEmailOf(id) && isOnline(ownerEmailOf(id)) ? '<span class="chip green">● Online</span>' : ''].join('');
  return `<article class="pcard" style="animation-delay:${Math.min(i * 25, 400)}ms">
    <div class="pcard-h">${dotHTML(id)}<div><b>${esc(p.name)}</b><small>${[a != null ? a + ' yrs' : '', d.location].filter(Boolean).map(esc).join(' · ') || 'Generation ' + ((S.depth.get(id) || 0) + 1)}</small></div></div>
    ${flags ? `<div class="chips">${flags}</div>` : ''}
    ${d.occupation || d.profession || d.employment ? `<div class="line"><svg class="ico" aria-hidden="true"><use href="#i-briefcase"/></svg><span>${esc([d.occupation, d.profession, empLabel(d.employment)].filter(Boolean).join(' · '))}</span></div>` : ''}
    ${(d.skills || []).length ? `<div class="line"><svg class="ico" aria-hidden="true"><use href="#i-tool"/></svg><span class="chips">${d.skills.slice(0, 8).map(s => `<span class="chip">${esc(s)}</span>`).join('')}</span></div>` : ''}
    ${d.availableToHelp && (d.helpWith || []).length ? `<div class="line"><svg class="ico" aria-hidden="true"><use href="#i-hand"/></svg><span>${esc(d.helpWith.join(', '))}</span></div>` : ''}
    ${d.businessName || d.businessType ? `<div class="line"><svg class="ico" aria-hidden="true"><use href="#i-store"/></svg><span>${esc([d.businessName, d.businessType, d.businessLocation].filter(Boolean).join(' · '))}</span></div>` : ''}
    ${d.seekingJob && d.jobInterests ? `<div class="line"><svg class="ico" aria-hidden="true"><use href="#i-search"/></svg><span>Looking for: ${esc(d.jobInterests)}</span></div>` : ''}
    <div class="acts">${chatButton(id)}${contactButtons(d)}<button class="btn small ghost" data-open="${id}">Details</button>${canPhoto(id) ? `<button class="btn small ghost" data-edit-prof="${id}">Edit</button>` : ''}</div>
  </article>`;
}
let pfTimer;
$('#people-body').addEventListener('input', e => {
  if (e.target.id === 'pf-q') { clearTimeout(pfTimer); pfTimer = setTimeout(() => { S.pf.q = e.target.value.trim(); renderPeople(); }, 200); }
});
$('#people-body').addEventListener('change', e => { const k = e.target.dataset.k; if (k) { S.pf[k] = e.target.value; renderPeople(); } });
$('#people-body').addEventListener('click', e => {
  if (e.target.closest('summary')) S.pfOpen = !e.target.closest('details').open;
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.flag) { S.pf.flags.has(t.dataset.flag) ? S.pf.flags.delete(t.dataset.flag) : S.pf.flags.add(t.dataset.flag); renderPeople(); }
  else if (t.dataset.open) openPanel(t.dataset.open);
  else if (t.dataset.editProf) editProfile(t.dataset.editProf);
  else if (t.dataset.act === 'myprofile') editProfile(S.myPersonId);
  else if (t.dataset.p === 'clear') { S.pf = { q: '', skill: '', profession: '', emp: '', age: '', help: '', btype: '', loc: '', flags: new Set() }; renderPeople(); }
  else if (t.dataset.p === 'signin') signIn();
  else if (t.dataset.p === 'findme') findMyself();
  else if (t.dataset.p === 'event') {
    const emails = peopleMatches().map(ownerEmailOf).filter(Boolean);
    if (!emails.length) return toast('None of these people have a verified account yet, so they cannot get invitations.', true);
    newAnnouncement({ preselect: emails });
  }
});

/* ================= event tasks & volunteers ================= */
function parseTasks(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 20).map((l, i) => {
    const m = l.match(/^(.*?)(?:\s*[-–:x×]\s*(\d{1,3}))?\s*(?:people|persons|ppl)?$/i);
    return { id: 't' + (i + 1), title: clean(m?.[1] || l).slice(0, 100), needed: Math.min(200, +(m?.[2] || 0)) };
  });
}
function mapsLink(a) {
  const m = String(a.mapUrl || '').trim();
  if (/^https?:\/\//i.test(m)) return m;
  if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(m)) return 'https://www.google.com/maps?q=' + encodeURIComponent(m.replace(/\s/g, ''));
  return a.location ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a.location) : '';
}
function tasksHTML(a) {
  if (!(a.tasks || []).length) return '';
  return `<div class="tasks"><strong style="font-size:.86rem">Help needed</strong>${a.tasks.map(t => {
    const vs = S.vols.filter(v => v.annId === a.id && v.taskId === t.id), mine = vs.some(v => v.email === S.email);
    const pct = t.needed ? Math.min(100, Math.round(vs.length / t.needed * 100)) : 0;
    return `<div class="task"><b>${esc(t.title)}</b><span class="muted" style="font-size:.8rem">${vs.length}${t.needed ? ' / ' + t.needed : ''} volunteer${vs.length === 1 ? '' : 's'}</span>
      ${t.needed ? `<span class="prog" aria-hidden="true"><i style="width:${pct}%"></i></span>` : ''}
      ${isMember() ? (mine ? `<button class="btn small" data-unvol="${a.id}__${t.id}">Withdraw</button>` : `<button class="btn small primary" data-vol="${a.id}" data-task="${t.id}"><svg class="ico" aria-hidden="true"><use href="#i-hand"/></svg>I'll help</button>`) : ''}
      ${vs.length ? `<span class="who">${vs.map(v => esc(v.name || v.email)).join(', ')}</span>` : ''}</div>`;
  }).join('')}</div>`;
}
async function volunteer(annId, taskId) {
  await setDoc(doc(db, 'volunteers', `${annId}__${taskId}__${S.email}`), { annId, taskId, email: S.email, name: S.user.displayName || '', personId: S.myPersonId || '', createdAt: serverTimestamp() });
  toast('Thank you for helping!'); const va = S.ann.get(annId); logAct('event.volunteer', '', `${va?.tasks?.find(t => t.id === taskId)?.title || 'Task'} at ${va?.title || 'an event'}`);
}
async function unvolunteer(key) { await deleteDoc(doc(db, 'volunteers', `${key}__${S.email}`)); toast('You withdrew from this task'); const [aid, tid] = key.split('__'), va = S.ann.get(aid); logAct('event.withdraw', '', `${va?.tasks?.find(t => t.id === tid)?.title || 'Task'} at ${va?.title || 'an event'}`); }


/* ================= presence: who is online ================= */
const ONLINE_MS = 150000;           // seen in the last 2.5 minutes = online
let presenceTimer = null, presenceTick = null;
S.presence = new Map(); S.chats = new Map(); S.chatOpen = null; S.chatMsgs = []; S.chatFirst = true;
let chatMsgUnsub = null;
const isOnline = em => { const p = S.presence.get(em); return !!(p && p.online && Date.now() - (p.lastSeen?.toMillis?.() || 0) < ONLINE_MS); };
const onlineList = () => [...S.presence.entries()].filter(([em]) => em !== S.email && isOnline(em)).map(([em, p]) => ({ email: em, ...p })).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
function lastSeenText(em) {
  if (isOnline(em)) return 'Online now';
  const t = S.presence.get(em)?.lastSeen?.toMillis?.(); if (!t) return 'Not seen yet';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 60) return `Active ${Math.max(1, m)} min ago`;
  if (m < 1440) return `Active ${Math.round(m / 60)} h ago`;
  return 'Last seen ' + new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function personName(em) {
  const m = S.members.find(x => x.email === em), pr = S.presence.get(em), c = S.chats.get(S.chatOpen);
  return (m?.personId && P(m.personId)?.name) || pr?.name || m?.displayName || m?.personName || c?.names?.[em] || em.split('@')[0];
}
const personIdOf = em => S.members.find(x => x.email === em)?.personId || S.presence.get(em)?.personId || null;
function avatarFor(em) {
  const pid = personIdOf(em);
  const dot = pid && S.persons.has(pid) ? dotHTML(pid) : `<span class="dot" aria-hidden="true">${esc(initials(personName(em)))}</span>`;
  return `<span class="av-wrap">${dot}${isOnline(em) ? '<i class="online-dot" title="Online"></i>' : ''}</span>`;
}
async function setPresence(online) {
  if (!S.email || !(S.isAdmin || S.myPersonId)) return;
  try { await setDoc(doc(db, 'presence', S.email), { name: (S.myPersonId && P(S.myPersonId)?.name) || S.user?.displayName || '', personId: S.myPersonId || '', online, lastSeen: serverTimestamp() }); } catch (e) { console.warn('presence', e.code || e); }
}
function startPresence() {
  stopPresence();
  setPresence(!document.hidden);
  presenceTimer = setInterval(() => { if (!document.hidden) setPresence(true); }, 60000);
  presenceTick = setInterval(() => { renderOnline(); if (S.view === 'chat') renderChatSide(); }, 30000);
}
function stopPresence() { clearInterval(presenceTimer); clearInterval(presenceTick); presenceTimer = presenceTick = null; }
document.addEventListener('visibilitychange', () => { if (presenceTimer) setPresence(!document.hidden); });
addEventListener('pagehide', () => { if (presenceTimer) setPresence(false); });

function renderOnline() {
  const el = $('#online-now'); if (!el) return;
  if (!(S.isAdmin || S.myPersonId)) { el.innerHTML = ''; el.hidden = true; return; }
  const on = onlineList();
  el.hidden = false;
  el.innerHTML = `<div class="online-head"><span class="live-dot" aria-hidden="true"></span><strong>Online now</strong><span class="muted" style="margin:0">${on.length ? `${on.length} ${on.length === 1 ? 'relative' : 'relatives'}` : 'Nobody else right now'}</span>
      <button class="btn small ghost" data-goto-chat style="margin-left:auto"><svg class="ico" aria-hidden="true"><use href="#i-chat"/></svg>Open chat</button></div>
    ${on.length ? `<div class="online-list">${on.slice(0, 40).map(p => `<button class="online-person" data-chat="${esc(p.email)}" title="Chat with ${esc(personName(p.email))}">${avatarFor(p.email)}<span>${esc(personName(p.email).split(' ').slice(0, 2).join(' '))}</span></button>`).join('')}</div>` : ''}`;
}

/* ================= one-to-one chat ================= */
const chatIdFor = em => [S.email, em].sort().join('__');
const otherOf = c => c.members.find(m => m !== S.email) || S.email;
const ms = t => t?.toMillis?.() || 0;
const unreadOf = c => c.lastFrom && c.lastFrom !== S.email && ms(c.lastAt) > ms(c.seen?.[S.email]);
function chatUnreadCount() { return [...S.chats.values()].filter(unreadOf).length; }
function onChats(snap) {
  const first = S.chatFirst; S.chatFirst = false;
  snap.docChanges().forEach(ch => {
    const c = { id: ch.doc.id, ...ch.doc.data({ serverTimestamps: 'estimate' }) };
    if (ch.type === 'removed') { S.chats.delete(c.id); return; }
    S.chats.set(c.id, c);
    if (!first && unreadOf(c) && !(S.view === 'chat' && S.chatOpen === c.id && !document.hidden))
      toast(`💬 ${personName(c.lastFrom)}: ${String(c.lastText || '').slice(0, 60)}`);
  });
  const open = S.chats.get(S.chatOpen);
  if (open && S.view === 'chat' && !document.hidden && unreadOf(open)) markSeen(open.id);
  updateChatBadge();
  if (S.view === 'chat') renderChatSide();
}
function updateChatBadge() { const b = $('#chat-badge'); if (!b) return; const n = chatUnreadCount(); b.hidden = !n; b.textContent = n; }
function markSeen(id) { setDoc(doc(db, 'chats', id), { seen: { [S.email]: serverTimestamp() } }, { merge: true }).catch(() => {}); }

async function openChat(em) {
  if (!S.user) return signIn();
  if (!(S.isAdmin || S.myPersonId)) return toast('Chat is for verified family members. Find yourself in the tree first.', true);
  if (!em || em === S.email) return;
  const id = chatIdFor(em);
  if (!S.chats.has(id)) {
    try {
      await setDoc(doc(db, 'chats', id), { members: [S.email, em].sort(), names: { [S.email]: (S.myPersonId && P(S.myPersonId)?.name) || S.user.displayName || '', [em]: personName(em) } }, { merge: true });
    } catch (e) { return toast(friendlyError(e), true); }
  }
  S.chatOpen = id;
  if (S.view !== 'chat') setView('chat'); else renderChat();
  listenMessages(id);
}
function listenMessages(id) {
  chatMsgUnsub?.(); S.chatMsgs = []; renderChatMain();
  chatMsgUnsub = onSnapshot(query(collection(db, 'chats', id, 'messages'), orderBy('at'), limitToLast(300)), s => {
    if (S.chatOpen !== id) return;
    S.chatMsgs = s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
    renderChatMain();
    const c = S.chats.get(id); if (c && unreadOf(c) && !document.hidden) markSeen(id);
  }, e => { console.warn('messages', e.code || e); });
}
function closeChatFeed() { chatMsgUnsub?.(); chatMsgUnsub = null; }
async function sendMessage(text) {
  text = String(text || '').trim().slice(0, 2000); if (!text || !S.chatOpen) return;
  const id = S.chatOpen;
  await addDoc(collection(db, 'chats', id, 'messages'), { from: S.email, text, at: serverTimestamp() });
  await setDoc(doc(db, 'chats', id), { lastText: text.slice(0, 200), lastAt: serverTimestamp(), lastFrom: S.email, seen: { [S.email]: serverTimestamp() } }, { merge: true });
}

function renderChat() {
  const body = $('#chat-body');
  if (!S.user) { body.innerHTML = emptyCard('i-chat', 'Chat is for verified family members.', `<button class="btn primary" data-c="signin">Sign in</button>`); return; }
  if (!(S.isAdmin || S.myPersonId)) { body.innerHTML = emptyCard('i-me', S.myClaim ? `Once the admin verifies you as <strong>${esc(S.myClaim.personName)}</strong>, you can chat with relatives here.` : 'First show us who you are in the tree, then the admin will verify you.', S.myClaim ? '' : `<button class="btn primary" data-c="findme">Find myself</button>`); return; }
  if (!$('#chat-ui')) body.innerHTML = `<div class="chat" id="chat-ui"><aside class="chat-side" id="chat-side"></aside><section class="chat-main" id="chat-main"></section></div>`;
  renderChatSide(); renderChatMain();
}
function renderChatSide() {
  const side = $('#chat-side'); if (!side) return;
  const q = (side.querySelector('#chat-find')?.value || '').toLowerCase();
  const focused = document.activeElement?.id === 'chat-find';
  const on = onlineList();
  const convs = [...S.chats.values()].filter(c => c.lastAt || c.id === S.chatOpen).sort((a, b) => ms(b.lastAt) - ms(a.lastAt));
  const others = S.members.filter(m => m.email !== S.email && (!q || personName(m.email).toLowerCase().includes(q))).sort((a, b) => personName(a.email).localeCompare(personName(b.email)));
  side.innerHTML = `
    <div class="chat-sec"><h3><span class="live-dot" aria-hidden="true"></span>Online now (${on.length})</h3>
      ${on.length ? on.map(p => convRow(p.email, 'Online now')).join('') : '<p class="empty-note">Nobody else is online right now.</p>'}</div>
    <div class="chat-sec"><h3>Conversations</h3>
      ${convs.length ? convs.map(c => convRow(otherOf(c), (c.lastFrom === S.email ? 'You: ' : '') + (c.lastText || 'New conversation'), c)).join('') : '<p class="empty-note">No conversations yet.</p>'}</div>
    <div class="chat-sec"><h3>Start a chat</h3>
      <input id="chat-find" type="search" class="chat-find" placeholder="Search family members…" value="${esc(q)}" aria-label="Search family members">
      ${q ? others.slice(0, 30).map(m => convRow(m.email, lastSeenText(m.email))).join('') || '<p class="empty-note">No verified member with that name.</p>' : `<p class="empty-note">${others.length} verified members can chat.</p>`}</div>`;
  if (focused) { const f = $('#chat-find'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  $('#chat-ui')?.classList.toggle('has-open', !!S.chatOpen);
}
function convRow(em, sub, c) {
  const id = chatIdFor(em), un = c && unreadOf(c);
  return `<button class="conv${S.chatOpen === id ? ' on' : ''}${un ? ' unread' : ''}" data-chat="${esc(em)}">${avatarFor(em)}
    <span class="conv-t"><b>${esc(personName(em))}</b><small>${esc(sub)}</small></span>${un ? '<i class="nbadge">•</i>' : ''}</button>`;
}
function renderChatMain() {
  const main = $('#chat-main'); if (!main) return;
  const c = S.chats.get(S.chatOpen);
  if (!S.chatOpen) { main.innerHTML = `<div class="chat-empty">${emptyCard('i-chat', 'Choose someone who is online, or search for a family member to start chatting.')}</div>`; return; }
  const em = c ? otherOf(c) : S.chatOpen.split('__').find(x => x !== S.email);
  const pid = personIdOf(em);
  const box = main.querySelector('.msgs'), atBottom = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const draft = main.querySelector('#chat-text')?.value || '';
  const hadFocus = document.activeElement?.id === 'chat-text';
  let lastDay = '';
  const msgs = S.chatMsgs.filter(m => !m.voiceId || ms(m.voiceExp) > Date.now()).map(m => {
    const t = m.at?.toDate?.() || new Date(), day = t.toDateString();
    const sep = day !== lastDay ? `<div class="day-sep">${esc(t.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</div>` : '';
    lastDay = day;
    return `${sep}<div class="msg ${m.from === S.email ? 'me' : 'them'}"><p>${esc(m.text)}</p>${m.voiceId ? `<div class="msg-voice">${vpBtn(m.voiceId)}<small>Disappears ${leftText(ms(m.voiceExp) - Date.now())}</small></div>` : ''}<time>${t.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time></div>`;
  }).join('');
  main.innerHTML = `<header class="chat-h"><button class="icon-act chat-back" data-c="back" aria-label="Back to conversations"><svg class="ico" aria-hidden="true"><use href="#i-up"/></svg></button>
      ${avatarFor(em)}<div class="conv-t"><b>${esc(personName(em))}</b><small class="${isOnline(em) ? 'is-on' : ''}">${esc(lastSeenText(em))}</small></div>
      ${pid && S.persons.has(pid) ? `<button class="btn small ghost" data-open="${pid}" style="margin-left:auto">Profile</button>` : ''}</header>
    <div class="msgs" role="log" aria-live="polite">${msgs || `<p class="empty-note" style="text-align:center;margin:auto">Say hello to ${esc(personName(em).split(' ')[0])} 👋</p>`}</div>
    <form class="composer" id="chat-form"><textarea id="chat-text" rows="1" maxlength="2000" placeholder="Write a message…" aria-label="Message">${esc(draft)}</textarea>
      <button class="btn primary" type="submit" aria-label="Send"><svg class="ico" aria-hidden="true"><use href="#i-send"/></svg><span class="send-l">Send</span></button></form>`;
  const nb = main.querySelector('.msgs'); if (atBottom) nb.scrollTop = nb.scrollHeight;
  if (hadFocus || innerWidth > 860) { const ta = $('#chat-text'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
}
$('#chat-body').addEventListener('submit', async e => {
  if (e.target.id !== 'chat-form') return; e.preventDefault();
  const ta = $('#chat-text'), text = ta.value; if (!text.trim()) return;
  ta.value = '';
  try { await sendMessage(text); } catch (err) { ta.value = text; toast(friendlyError(err), true); }
});
$('#chat-body').addEventListener('keydown', e => {
  if (e.target.id === 'chat-text' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#chat-form').requestSubmit(); }
});
$('#chat-body').addEventListener('input', e => { if (e.target.id === 'chat-find') renderChatSide(); });
$('#chat-body').addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.c === 'back') { S.chatOpen = null; closeChatFeed(); renderChat(); }
  else if (t.dataset.c === 'signin') signIn();
  else if (t.dataset.c === 'findme') findMyself();
  else if (t.dataset.vplay) playVoice(t.dataset.vplay, t);
  else if (t.dataset.open) openPanel(t.dataset.open);
});
document.addEventListener('click', e => {
  const c = e.target.closest('[data-chat]'); if (c) { e.preventDefault(); closePanel(); openChat(c.dataset.chat); return; }
  if (e.target.closest('[data-goto-chat]')) setView('chat');
});
function chatButton(pid, cls = 'small') {
  const em = ownerEmailOf(pid);
  if (!em || em === S.email || !(S.isAdmin || S.myPersonId)) return '';
  return `<button class="btn ${cls}${isOnline(em) ? ' primary' : ''}" data-chat="${esc(em)}"><svg class="ico" aria-hidden="true"><use href="#i-chat"/></svg>${isOnline(em) ? 'Chat · online' : 'Chat'}</button>`;
}


function setView(v) {
  if (v === 'admin' && !hasDesk()) v = 'tree';
  if (v !== 'tree' && isTreeFull()) setTreeFull(false);
  S.view = v; document.body.dataset.view = v;
  document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.dataset.view === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  ['tree', 'people', 'chat', 'news', 'admin'].forEach(k => { $('#view-' + k).hidden = k !== v; });
  scrollTo(0, 0);
  if (v !== 'tree') closePanel();

  if (v === 'news') { renderNews(); localStorage.setItem('ft-news-seen', String(Date.now())); }
  if (v === 'admin') renderAdmin();
  if (v === 'people') renderPeople();
  if (v === 'chat') { renderChat(); if (S.chatOpen && !chatMsgUnsub) listenMessages(S.chatOpen); const c = S.chats.get(S.chatOpen); if (c && unreadOf(c)) markSeen(c.id); }
  else closeChatFeed();
  if (v === 'tree') renderDashboard();
  updateBadges();
}
document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
function updateBadges() {
  const seen = +localStorage.getItem('ft-news-seen') || 0;
  const unseen = [...S.ann.values()].filter(a => a.createdByEmail !== S.email && (a.createdAt?.toMillis?.() || 0) > seen).length;
  const nb = $('#news-badge'); nb.hidden = !unseen || S.view === 'news'; nb.textContent = unseen;
  const pending = S.claims.length + S.helpReqs.length + S.reports.filter(r => r.status === 'new').length + nominationsByPerson().length;
  const ab = $('#admin-badge'); ab.hidden = !pending; ab.textContent = pending;
  $('#nav-admin').hidden = !hasDesk();
  updateChatBadge();
}
function rerenderViews() { updateBadges(); if (S.view === 'news') renderNews(); if (S.view === 'admin') renderAdmin(); if (S.view === 'people') renderPeople(); }
let dashT; function rerenderData() { clearTimeout(dashT); dashT = setTimeout(() => { if (S.view === 'tree') renderDashboard(); if (S.view === 'people') renderPeople(); refreshPanel(); renderBanner(); }, 150); }

/* ================= onboarding banner ================= */
function renderBanner() {
  const b = $('#onboard-banner');
  let h = '';
  if (!S.user) h = `<span>Are you part of the <strong>Okalyashanu family</strong>? Sign in (with Google, or without if you have no Google account), then find your own name to add your children and their photos.</span><button class="btn primary small" data-b="signin">Sign in</button>`;
  else if (!S.isAdmin && !S.myPersonId && S.ownerReady) {
    h = S.myClaim ? `<span>Thank you! Your request${S.myClaim.personName ? ` to be verified as <strong>${esc(S.myClaim.personName)}</strong>` : S.myClaim.joinNew ? ' to be added to the family tree' : ' for access'} is waiting for the admin.${pushOn() ? ' You will get a notification when you are accepted.' : ''}</span>${pushOn() ? '' : '<button class="btn accent small" data-b="pushme">Notify me</button>'}${S.myClaim.personId || S.myClaim.joinNew ? '' : '<button class="btn ghost small" data-b="findme">Find my name</button>'}`
      : `<span>Welcome, <strong>${esc(S.user.displayName?.split(' ')[0] || 'family member')}</strong>! Please show us who you are: find <strong>your own name</strong> in the tree.</span><button class="btn accent small" data-b="findme">Find myself</button>`;
  }
  else if (S.myPersonId && S.ownerReady && roleKey && !S.profiles.has(S.myPersonId) && !sessionStorage.getItem('ft-prof-later'))
    h = `<span><strong>Share your profile</strong>: your skills, work, business and whether you can help. It helps the family find a plumber, a teacher, or someone looking for work.</span><span class="row" style="margin:0"><button class="btn primary small" data-b="profile">Share my profile</button><button class="btn ghost small" data-b="later">Later</button></span>`;
  b.innerHTML = h; b.hidden = !h; setTopVar();
}
$('#onboard-banner').addEventListener('click', e => { const t = e.target.closest('[data-b]'); if (!t) return;
  ({ signin: signIn, findme: findMyself, pushme: () => enablePush().then(renderBanner), profile: () => editProfile(S.myPersonId), later: () => { sessionStorage.setItem('ft-prof-later', '1'); renderBanner(); } })[t.dataset.b]?.(); });

/* ================= auth & live feeds ================= */
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });
const idLabel = e => String(e || '').startsWith('device:') ? 'No Google account (signs in on their device)' : e;
function signIn() {
  formDialog({
    title: 'Sign in', ok: 'Request access', hideOk: true,
    html: `<p class="lead">Family members sign in to add children, share their profile, chat and see events.</p>
      <button type="button" class="btn google" id="dlg-google" style="width:100%;min-height:48px;margin:12px 0"><svg class="ico" aria-hidden="true"><use href="#i-google"/></svg>Sign in with Google</button>
      <div class="field check" style="margin-top:16px"><input id="f-nogoogle" name="nogoogle" type="checkbox"><label for="f-nogoogle">I do not have a Google account</label></div>
      <div id="nog-wrap" hidden>
        ${field({ name: 'devname', label: 'Your full name', max: 80, help: 'As it appears (or should appear) in the family tree' })}
        <p class="lead" style="font-size:.85rem">Next you find your name in the tree, or, if you are not in it yet, tell us who your mother or father is and list your children. The admin checks it and accepts you, and you get a notification. After that, this phone or computer opens the app straight away, with no password. On another device you simply request access again.</p>
      </div>`,
    onOpen: () => {
      $('#dlg-google').onclick = () => { $('#dialog').close(); signInGoogle(); };
      const cb = $('#f-nogoogle'); cb.onchange = () => { $('#nog-wrap').hidden = !cb.checked; $('#dialog-ok').hidden = !cb.checked; if (cb.checked) $('#f-devname').focus(); };
    },
    onSubmit: async v => {
      const name = clean(v.devname).slice(0, 80);
      if (!name) { toast('Please type your full name', true); return false; }
      try {
        onboardShown = true;
        const cred = await signInAnonymously(auth);
        await updateProfile(cred.user, { displayName: name });
        renderAccount(); renderBanner();
        setTimeout(findMyself, 400);
      } catch (e) {
        if (e.code === 'auth/operation-not-allowed' || e.code === 'auth/admin-restricted-operation') { toast('Sign-in without Google is not switched on yet. Please ask the family admin.', true); return false; }
        throw e;
      }
    }
  });
}
function accessRequested(name) {
  formDialog({ title: 'Request sent to the admin', hideOk: true,
    html: `<p>Thank you, <strong>${esc(name.split(' ')[0])}</strong>! The admin will check your details and accept you.</p>
      <p>Turn on notifications so this phone tells you as soon as you are accepted.</p>
      <button type="button" class="btn accent" id="dlg-push" style="width:100%;min-height:46px;margin:6px 0"><svg class="ico" aria-hidden="true"><use href="#i-ring"/></svg>Notify me when I am accepted</button>
`,
    onOpen: () => {
      $('#dlg-push').onclick = async () => { await enablePush(); if (pushOn()) { $('#dlg-push').disabled = true; $('#dlg-push').lastChild.textContent = 'Notifications are on'; } };
    }, onSubmit: async () => {} });
}
async function signInGoogle() {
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
  stop(unsubs); stop(roleUnsubs); roleKey = ''; stopPresence(); closeChatFeed(); S.chats = new Map(); S.presence = new Map(); S.chatOpen = null;
  Object.assign(S, { user, isDevice: !!user?.isAnonymous, email: user ? (user.email?.toLowerCase() || 'device:' + user.uid) : null, isAdmin: false, isOverall: false, perms: new Set(), roleReqs: [], staff: [], adminsList: [], myRoleReq: null, isElder: false, myPersonId: null, helps: [], myClaim: null, ownerReady: false,
    members: [], annParts: {}, myReports: [], myHelpReqs: [], claims: [], helpReqs: [], reports: [] });
  S.ann = new Map(); S.thumbs = new Map(); S.fullPhotos = new Map(); calToken = null;
  S.savedTree = null; S.treePrefsReady = false; clearTimeout(treeSaveT);
  if (S.email) {
    loadTreePrefs(); refreshPush();
    unsubs.push(onSnapshot(query(collection(db, 'broadcasts'), orderBy('createdAt', 'desc'), limit(5)), s => {
      S.broadcasts = s.docs.map(d => ({ id: d.id, ...d.data() })); renderNotice(); if (S.view === 'admin' && S.adminTab === 'settings') renderAdmin(); }, () => {}));
    try { const ad = await getDoc(doc(db, 'admins', S.email)); S.isAdmin = ad.exists(); S.isOverall = S.isAdmin && !ad.data().grantedBy; } catch {}
    try { const rr = await getDoc(doc(db, 'roleRequests', S.email)); S.myRoleReq = rr.exists() ? rr.data() : null; } catch {}
    unsubs.push(onSnapshot(doc(db, 'staff', S.email), st => {
      const before = [...S.perms].sort().join(); S.perms = new Set(st.exists() ? (st.data().perms || []) : []);
      if ([...S.perms].sort().join() !== before) { if (S.perms.size && S.ownerReady) toast('You now have an admin role: open the Admin desk'); S.myRoleReq = null; startRoleFeeds(); refreshAfterAuth(); }
    }, () => {}));
    try { const c = await getDoc(doc(db, 'claims', S.email)); if (c.exists()) S.myClaim = c.data(); } catch {}
    unsubs.push(onSnapshot(doc(db, 'owners', S.email), s => {
      const had = S.myPersonId;
      S.myPersonId = s.exists() ? s.data().personId : null; S.helps = s.exists() ? (s.data().helps || []) : [];
      S.ownerReady = true;
      if (S.myPersonId && !had && !S.isAdmin) { S.myClaim = null; toast('You are verified! You can now add and edit your children'); }
      startRoleFeeds(); refreshAfterAuth();
      if (!S.isAdmin && !S.myPersonId && !S.myClaim && !onboardShown && S.rootId) { onboardShown = true; setTimeout(findMyself, 900); }
    }, () => { S.ownerReady = true; refreshAfterAuth(); }));
    unsubs.push(onSnapshot(doc(db, 'elders', S.email), s => {
      const was = S.isElder; S.isElder = s.exists();
      if (S.isElder && !was && S.ownerReady) toast('You are now Onkungulu Yezimo: you can add and edit details for the whole family');
      if (was !== S.isElder) { renderAccount(); refreshPanel(); }
    }, () => {}));
    unsubs.push(onSnapshot(query(collection(db, 'reports'), where('createdByEmail', '==', S.email)), s => { S.myReports = s.docs.map(d => ({ id: d.id, ...d.data() })); rerenderViews(); }, () => {}));
    unsubs.push(onSnapshot(query(collection(db, 'helpRequests'), where('helperEmail', '==', S.email)), s => { S.myHelpReqs = s.docs.map(d => ({ id: d.id, ...d.data() })); refreshPanel(); }, () => {}));
    toast(`Welcome, ${user.displayName?.split(' ')[0] || 'there'}${S.isAdmin ? ' (admin)' : ''}`);
    if (S.isAdmin) startRoleFeeds();
  }
  refreshAfterAuth();
});
function startRoleFeeds() {
  const key = `${S.isAdmin}|${S.isOverall}|${!!S.myPersonId}|${[...S.perms].sort()}`;
  if (key === roleKey) return;
  roleKey = key; stop(roleUnsubs); S.elders = new Map(); S.noms = []; S.myNoms = []; S.ann = new Map(); S.annParts = {}; S.profiles = new Map(); S.vols = []; S.activity = [];
  stopPresence(); closeChatFeed(); S.presence = new Map(); S.chats = new Map(); S.chatFirst = true; S.chatOpen = null; updateChatBadge();
  rerenderData();
  if (!S.isAdmin && !S.myPersonId) { renderOnline(); return; }
  const err = e => console.warn('feed', e.code || e);
  roleUnsubs.push(onSnapshot(collection(db, 'thumbs'), s => { S.thumbs = new Map(s.docs.map(d => [d.id, d.data().img])); renderBranch(); refreshPanel(); }, err));
  roleUnsubs.push(onSnapshot(collection(db, 'presence'), s => { S.presence = new Map(s.docs.map(d => [d.id, d.data({ serverTimestamps: 'estimate' })])); renderOnline(); if (S.view === 'chat') { renderChatSide(); const h = $('#chat-main .chat-h small'); if (h && S.chatOpen) { const em = S.chatOpen.split('__').find(x => x !== S.email); h.textContent = lastSeenText(em); h.classList.toggle('is-on', isOnline(em)); } } if (S.view === 'people') renderPeople(); }, err));
  roleUnsubs.push(onSnapshot(query(collection(db, 'chats'), where('members', 'array-contains', S.email)), onChats, err));
  startPresence();
  roleUnsubs.push(onSnapshot(collection(db, 'elders'), s => { S.elders = new Map(s.docs.map(d => [d.id, d.data()])); rerenderData(); rerenderViews(); }, err));
  if (can('roles')) roleUnsubs.push(onSnapshot(collection(db, 'elderNominations'), s => { S.noms = s.docs.map(d => ({ id: d.id, ...d.data() })); rerenderViews(); }, err));
  else roleUnsubs.push(onSnapshot(query(collection(db, 'elderNominations'), where('byEmail', '==', S.email)), s => { S.myNoms = s.docs.map(d => ({ id: d.id, ...d.data() })); refreshPanel(); }, err));
  roleUnsubs.push(onSnapshot(collection(db, 'profiles'), s => { S.profiles = new Map(s.docs.map(d => [d.id, d.data()])); rerenderData(); }, err));
  roleUnsubs.push(onSnapshot(collection(db, 'volunteers'), s => { S.vols = s.docs.map(d => ({ id: d.id, ...d.data() })); if (S.view === 'news') renderNews(); }, err));
  roleUnsubs.push(onSnapshot(collection(db, 'owners'), s => { S.members = s.docs.map(d => ({ email: d.id, ...d.data() })); rerenderViews(); }, err));
  const annCol = collection(db, 'announcements');
  const mergeAnn = () => { S.ann = new Map(); Object.values(S.annParts).forEach(m => m.forEach((v, k) => S.ann.set(k, v))); rerenderViews(); };
  const feed = (name, q) => roleUnsubs.push(onSnapshot(q, s => { S.annParts[name] = new Map(s.docs.map(d => [d.id, { id: d.id, ...d.data() }])); mergeAnn(); }, err));
  if (can('events')) feed('all', annCol);
  else {
    feed('everyone', query(annCol, where('audienceAll', '==', true)));
    feed('invited', query(annCol, where('audienceEmails', 'array-contains', S.email)));
    feed('mine', query(annCol, where('createdByEmail', '==', S.email)));
  }
  if (can('requests')) {
    startVoiceCleanup();
    roleUnsubs.push(onSnapshot(collection(db, 'claims'), s => { S.claims = s.docs.map(d => ({ email: d.id, ...d.data() })); rerenderViews(); }, err));
    roleUnsubs.push(onSnapshot(collection(db, 'helpRequests'), s => { S.helpReqs = s.docs.map(d => ({ id: d.id, ...d.data() })); rerenderViews(); }, err));
  }
  if (can('news')) {
    roleUnsubs.push(onSnapshot(collection(db, 'reports'), s => { S.reports = s.docs.map(d => ({ id: d.id, ...d.data() })); rerenderViews(); }, err));
  }
  if (can('activity')) {
    S.actAt = 0;   // the activity log is loaded when its tab is opened (see loadActivity)
  }
  if (S.isOverall) {
    roleUnsubs.push(onSnapshot(collection(db, 'roleRequests'), s => { S.roleReqs = s.docs.map(d => ({ email: d.id, ...d.data() })); rerenderViews(); updateBadges(); }, err));
    roleUnsubs.push(onSnapshot(collection(db, 'staff'), s => { S.staff = s.docs.map(d => ({ email: d.id, ...d.data() })); rerenderViews(); }, err));
    roleUnsubs.push(onSnapshot(collection(db, 'admins'), s => { S.adminsList = s.docs.map(d => ({ email: d.id, ...d.data() })); rerenderViews(); }, err));
  }
}
function refreshPanel() { const id = $('#panel').dataset.id; if (panelOpen() && id && S.persons.has(id)) openPanel(id); }
function refreshAfterAuth() { renderAccount(); renderBanner(); updateBadges(); renderBranch(); refreshPanel(); rerenderViews(); if (S.view === 'admin' && !hasDesk()) setView('tree'); }

/* shortcuts at the top of the overview */
function renderQuick() {
  const b = $('#qa-me'); if (b) b.querySelector('b').textContent = S.myPersonId ? 'My place in the tree' : S.user ? 'Find my name' : 'Sign in';
}
$('#quick').addEventListener('click', e => {
  const k = e.target.closest('[data-q]')?.dataset.q;
  if (k === 'tree') $('#tree-wrap').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
  else if (k === 'events') setView('news');
  else if (k === 'print') $('#print-tree').click();
  else if (k === 'me') { if (S.myPersonId && P(S.myPersonId)) reveal(S.myPersonId); else if (S.user) { $('#q').scrollIntoView({ block: 'center' }); $('#q').focus(); } else signIn(); }
});
function renderAccount() {
  renderQuick();
  const el = $('#account');
  if (!S.user) { el.innerHTML = `<button class="btn google" id="signin"><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg><span>Sign in</span></button>`; $('#signin').onclick = signIn; return; }
  const u = S.user;
  el.innerHTML = `<button class="user-chip" id="user-chip" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu for ${esc(u.displayName || u.email || 'family member')}">
      ${u.photoURL ? `<img class="avatar-img" src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar-img" style="display:grid;place-items:center;background:var(--gold);color:#1D1D1F;font-weight:800">${esc(initials(u.displayName || u.email || 'F M'))}</span>`}
      <span class="uname">${esc(u.displayName?.split(' ')[0] || u.email || 'Me')}</span></button>`;
  $('#user-chip').onclick = e => { e.stopPropagation(); toggleMenu(); };
}
/* ================= push notifications ================= */
// Each phone/computer that turns notifications on stores its FCM token in pushTokens/{token} (with the
// person's id). The photo gateway (Apps Script, running as the admin) sends the notifications: to the
// admin when a request comes in, and to the family when someone posts an announcement.
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let messaging = null, pushOK = null;
async function pushSupported() {
  if (pushOK !== null) return pushOK;
  pushOK = 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window && await messagingSupported().catch(() => false);
  return pushOK;
}
const pushOn = () => !!localStorage.getItem('ft-push') && 'Notification' in window && Notification.permission === 'granted';
async function pushToken() {
  messaging ||= getMessaging(app);
  const reg = await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  return getToken(messaging, { serviceWorkerRegistration: reg });
}
async function savePushToken(t) {
  const old = localStorage.getItem('ft-push');
  if (old && old !== t) { try { await deleteDoc(doc(db, 'pushTokens', old)); } catch {} }
  await setDoc(doc(db, 'pushTokens', t), { email: S.email, ua: navigator.userAgent.slice(0, 200), updatedAt: serverTimestamp() });
  localStorage.setItem('ft-push', t);
}
async function enablePush() {
  if (!S.email) { toast('Please sign in first', true); return; }
  if (IS_IOS && !IS_STANDALONE) {
    formDialog({ title: 'Notifications on iPhone and iPad', ok: 'OK', html: `<p>Apple only allows notifications for apps on the Home Screen.</p>
      <ol><li>Tap <strong>Share</strong> <span aria-hidden="true">⬆️</span> at the bottom of Safari.</li><li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
      <li>Open the app from the new icon, sign in, and turn on notifications from your name at the top.</li></ol>`, onSubmit: async () => {} });
    return;
  }
  if (!await pushSupported()) { toast('This browser cannot show notifications. Try Chrome, Edge, Firefox or Safari.', true); return; }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast('Notifications are blocked. Allow them for this app in the phone or browser settings.', true); renderPushPrompts(); return; }
    await savePushToken(await pushToken());
    toast('Notifications are on for this device'); logAct('push.on', '', navigator.userAgent.slice(0, 80));
  } catch (e) { console.warn('push', e); toast('Could not turn on notifications: ' + (e.message || e), true); }
  renderPushPrompts();
}
async function disablePush(say = true) {
  const t = localStorage.getItem('ft-push');
  if (t) { try { await deleteDoc(doc(db, 'pushTokens', t)); } catch {} try { await deleteToken(messaging ||= getMessaging(app)); } catch {} }
  localStorage.removeItem('ft-push');
  if (say) { toast('Notifications are off for this device'); logAct('push.off', '', ''); }
  renderPushPrompts();
}
// After sign-in: keep this device's token current (tokens change now and then).
async function refreshPush() {
  if (!S.email || !pushOn() || !await pushSupported()) { renderPushPrompts(); return; }
  try { await savePushToken(await pushToken()); } catch (e) { console.warn('push refresh', e); }
  renderPushPrompts();
}
// Ask the gateway to notify the right people about something this person just created.
function notifyServer(kind, id) {
  if (!PHOTO_API || !auth.currentUser) return;
  auth.currentUser.getIdToken().then(idToken => fetch(PHOTO_API, { method: 'POST', body: JSON.stringify({ action: 'notify', kind, id, idToken }) }))
    .then(r => r && r.json()).then(j => { if (j && j.error) console.warn('notify', j.error); }).catch(e => console.warn('notify', e));
}
async function renderPushPrompts() {
  const ok = S.email && await pushSupported() || (IS_IOS && !IS_STANDALONE && S.email);
  const blocked = 'Notification' in window && Notification.permission === 'denied';
  document.querySelectorAll('[data-push-prompt]').forEach(el => {
    const forAdmin = el.dataset.pushPrompt === 'admin';
    el.hidden = !ok || pushOn() || (forAdmin && !hasDesk());
    el.innerHTML = blocked ? `<span>Notifications are blocked for this app. Allow them in the phone or browser settings to hear about ${forAdmin ? 'new requests' : 'new announcements'}.</span>`
      : `<span>${forAdmin ? 'Get a notification on this device when someone sends a request.' : 'Get a notification on this device when someone posts an announcement.'}</span>
         <button class="btn accent small" data-pushon="1"><svg class="ico" aria-hidden="true"><use href="#i-ring"/></svg>Turn on notifications</button>`;
  });
}
document.addEventListener('click', e => { if (e.target.closest('[data-pushon]')) enablePush(); });

function confirmSignOut() {
  const go = () => setPresence(false).then(() => disablePush(false)).finally(() => signOut(auth)).then(() => { setView('tree'); toast('Signed out'); });
  if (!S.isDevice) return go();
  formDialog({ title: 'Sign out of this device?', ok: 'Sign out', okClass: 'danger',
    html: '<p>You signed in without a Google account, so this device is your key. If you sign out, you will need to <strong>request access again</strong> and wait for the admin to accept you.</p>',
    onSubmit: go });
}
function toggleMenu() {
  const old = document.querySelector('.menu'); const chip = $('#user-chip');
  if (old) { old.remove(); chip?.setAttribute('aria-expanded', 'false'); return; }
  const u = S.user, m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu');
  const status = S.isAdmin ? '<span class="badge">Admin</span>' : S.isElder ? `<span class="badge green">Onkungulu Yezimo · ${esc(P(S.myPersonId)?.name || '')}</span>` : S.myPersonId ? `<span class="badge green">Verified · ${esc(P(S.myPersonId)?.name || '')}</span>` : S.myClaim ? '<span class="badge grey">Waiting for verification</span>' : '<span class="badge grey">Not yet verified</span>';
  m.innerHTML = `<div class="menu-head"><strong>${esc(u.displayName || '')}</strong>${S.isDevice ? 'Signed in on this device (no Google account)' : esc(u.email)}<div style="margin-top:.35rem">${status}</div></div>
    ${S.myPersonId ? `<button class="btn" role="menuitem" data-m="me"><svg class="ico" aria-hidden="true"><use href="#i-target"/></svg>Go to my node</button>` : ''}
    ${!S.myPersonId && !S.isAdmin && !S.myClaim ? `<button class="btn" role="menuitem" data-m="findme"><svg class="ico" aria-hidden="true"><use href="#i-me"/></svg>Find myself in the tree</button>` : ''}
    ${S.helps.filter(h => P(h)).map(h => `<button class="btn" role="menuitem" data-m="go" data-id="${h}"><svg class="ico" aria-hidden="true"><use href="#i-help"/></svg>Helping: ${esc(P(h).name)}</button>`).join('')}
    <button class="btn" role="menuitem" data-m="news"><svg class="ico" aria-hidden="true"><use href="#i-news"/></svg>Events</button>
    ${S.isAdmin || S.myPersonId ? `<button class="btn" role="menuitem" data-m="chat"><svg class="ico" aria-hidden="true"><use href="#i-chat"/></svg>Chat</button>` : ''}
    ${S.myPersonId ? `<button class="btn" role="menuitem" data-m="profile"><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg>My profile &amp; skills</button>` : ''}
    ${hasDesk() ? `<button class="btn" role="menuitem" data-m="admin"><svg class="ico" aria-hidden="true"><use href="#i-shield"/></svg>Admin desk</button>` : ''}
    <a class="btn" role="menuitem" href="guide/"><svg class="ico" aria-hidden="true"><use href="#i-help"/></svg>Help &amp; guides</a>
    ${S.myPersonId && !S.isAdmin ? `<button class="btn" role="menuitem" data-m="rolereq"><svg class="ico" aria-hidden="true"><use href="#i-shield"/></svg>${S.perms.size ? 'Ask for more admin services' : S.myRoleReq ? 'Admin role: request sent' : 'Ask for an admin role'}</button>` : ''}
    ${pushOn() ? `<button class="btn" role="menuitem" data-m="pushoff"><svg class="ico" aria-hidden="true"><use href="#i-ring"/></svg>Turn off notifications</button>` : `<button class="btn" role="menuitem" data-m="pushon"><svg class="ico" aria-hidden="true"><use href="#i-ring"/></svg>Turn on notifications</button>`}
    <button class="btn" role="menuitem" data-m="activity"><svg class="ico" aria-hidden="true"><use href="#i-list"/></svg>My activity</button>
    <button class="btn" role="menuitem" data-m="out"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg>Sign out</button>`;
  document.body.appendChild(m);
  const cr = chip.getBoundingClientRect(); m.style.top = (cr.bottom + 8) + 'px'; m.style.right = Math.max(12, innerWidth - cr.right) + 'px';
  chip.setAttribute('aria-expanded', 'true'); m.querySelector('button')?.focus();
  m.onclick = e => {
    const b = e.target.closest('[data-m]'); if (!b) return; m.remove();
    ({ me: () => reveal(S.myPersonId), go: () => reveal(b.dataset.id), findme: findMyself, news: () => setView('news'), chat: () => setView('chat'), profile: () => editProfile(S.myPersonId), admin: () => setView('admin'), activity: showMyActivity, rolereq: requestRole, pushon: enablePush, pushoff: () => disablePush(true),
       out: confirmSignOut })[b.dataset.m]?.();
  };
}
document.addEventListener('click', e => { if (!e.target.closest('.menu')) document.querySelector('.menu')?.remove(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelector('.menu')?.remove(); });

/* ================= admin settings: app name, icon, announcement to everyone ================= */
const APPNAME_DEFAULT = 'Okalyashanu';
const APP = { name: localStorage.getItem('ft-appname') || APPNAME_DEFAULT, icon: localStorage.getItem('ft-appicon') || '' };
const appTitle = n => /family|tree/i.test(n) ? n : n + ' Family Tree';
function applyAppName() {
  const n = APP.name || APPNAME_DEFAULT, span = document.querySelector('.brand span');
  if (span && span.firstChild && span.firstChild.nodeType === 3) span.firstChild.nodeValue = n;
  document.querySelector('.brand')?.setAttribute('aria-label', n + ' home');
  document.title = appTitle(n);
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', n);
  $('#splash')?.setAttribute('aria-label', appTitle(n) + ' is loading');
  const sw = document.querySelector('#splash .splash-word'), word = n.trim().split(/\s+/)[0].toUpperCase().slice(0, 16);
  if (sw && sw.textContent !== word) sw.innerHTML = [...word].map((ch, i) => `<span style="animation-delay:${(1.55 + i * .05).toFixed(2)}s">${esc(ch)}</span>`).join('');
}
function applyAppIcon() {
  const ic = APP.icon, brand = document.querySelector('.brand img');
  if (brand) { brand.dataset.orig ||= brand.getAttribute('src'); brand.src = ic || brand.dataset.orig; brand.style.borderRadius = ic ? '9px' : ''; brand.style.objectFit = 'cover'; }
  document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach(l => {
    if (!l.dataset.orig) { l.dataset.orig = l.getAttribute('href'); l.dataset.otype = l.getAttribute('type') || ''; }
    l.href = ic || l.dataset.orig; if (ic) l.type = ic.slice(5, ic.indexOf(';')); else if (l.dataset.otype) l.type = l.dataset.otype; else l.removeAttribute('type');
  });
  const sp = document.querySelector('#splash .splash-logo');
  if (sp && ic) { const im = document.createElement('img'); im.className = 'splash-logo splash-custom'; im.src = ic; im.alt = ''; im.style.cssText = 'width:132px;height:132px;border-radius:28px;object-fit:cover'; sp.replaceWith(im); }
}
applyAppName(); applyAppIcon();
onSnapshot(doc(db, 'settings', 'app'), snap => {
  const n = (snap.exists() && snap.data().appName) || APPNAME_DEFAULT;
  if (n !== APP.name) { APP.name = n; localStorage.setItem('ft-appname', n); applyAppName(); }
}, () => {});
onSnapshot(doc(db, 'settings', 'icon'), snap => {
  const ic = (snap.exists() && snap.data().data) || '';
  if (ic !== APP.icon) { APP.icon = ic; ic ? localStorage.setItem('ft-appicon', ic) : localStorage.removeItem('ft-appicon'); applyAppIcon(); if (S.view === 'admin' && S.adminTab === 'settings') renderAdmin(); }
}, () => {});

// A picture -> square PNG (or JPEG if large), 256 px, as a data: URL.
function iconFromFile(file) {
  return new Promise((ok, bad) => {
    if (!/^image\//.test(file.type)) return bad(new Error('Please choose a picture file'));
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight), N = 256, c = document.createElement('canvas'); c.width = c.height = N;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, N, N);
      URL.revokeObjectURL(url);
      let out = c.toDataURL('image/png'); if (out.length > 300000) out = c.toDataURL('image/jpeg', 0.9);
      ok(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('That picture could not be read')); };
    img.src = url;
  });
}
$('#admin-body').addEventListener('change', async e => {
  if (e.target.id !== 'set-icon-file' || !e.target.files[0]) return;
  try { S.pendingIcon = await iconFromFile(e.target.files[0]); $('#set-icon-prev').src = S.pendingIcon; $('#set-icon-save').disabled = false; }
  catch (err) { toast(err.message, true); }
});
async function saveAppName() {
  const n = clean($('#set-appname').value).slice(0, 40);
  if (!n) { toast('Please type a name for the app', true); return; }
  if (n === APP.name) { toast('That is already the name'); return; }
  const before = APP.name;
  await setDoc(doc(db, 'settings', 'app'), { appName: n, updatedAt: serverTimestamp(), updatedBy: S.email }, { merge: true });
  toast(`The app is now called “${n}”`); logAct('settings.save', '', `App renamed from “${before}” to “${n}”`);
}
async function saveAppIcon(reset) {
  if (!reset && !S.pendingIcon) { toast('Please choose a picture first', true); return; }
  await setDoc(doc(db, 'settings', 'icon'), { data: reset ? '' : S.pendingIcon, updatedAt: serverTimestamp(), updatedBy: S.email });
  S.pendingIcon = null; toast(reset ? 'The original icon is back' : 'New app icon saved for everyone');
  logAct('settings.save', '', reset ? 'App icon reset to the original' : 'App icon changed');
}
function sendBroadcast() {
  const title = clean($('#bc-title').value).slice(0, 60), body = String($('#bc-body').value || '').trim().slice(0, 300);
  if (!body) { toast('Please write the announcement', true); return; }
  formDialog({ title: 'Send to everyone?', ok: 'Send now', okClass: 'accent',
    html: `<p>This goes as a <strong>notification to every phone and computer</strong> that turned notifications on, and shows at the top of the app for everyone for 14 days.</p>
      <div class="admin-item"><strong>${esc(title || appTitle(APP.name))}</strong><p class="msg" style="margin:.3rem 0 0">${esc(body)}</p></div>`,
    onSubmit: async () => {
      const ref = await addDoc(collection(db, 'broadcasts'), { title, body, createdByEmail: S.email, createdByName: S.user.displayName || '', createdAt: serverTimestamp() });
      notifyServer('broadcast', ref.id); logAct('broadcast.send', '', `${title ? title + ': ' : ''}${body}`);
      $('#bc-title').value = ''; $('#bc-body').value = ''; toast('Sent to everyone');
    } });
}
function settingsHTML() {
  const ic = S.pendingIcon || APP.icon || 'icons/icon-192.png';
  const list = (S.broadcasts || []).map(b => `<div class="admin-item"><div class="who">${esc(b.title || 'Announcement')} <span class="what">${b.createdAt?.toDate ? esc(b.createdAt.toDate().toLocaleString()) : 'just now'}</span></div>
      <p class="msg">${esc(b.body)}</p><div class="row"><button class="btn small danger" data-bcdel="${esc(b.id)}"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg>Remove from the app</button></div></div>`).join('');
  return `<h2 class="section-title">App settings</h2>
    <div class="settings-grid">
    ${can('settings') ? `<div class="admin-item"><h3 class="set-h">App name</h3>
      <div class="field"><label for="set-appname">Name shown at the top of the app</label><input id="set-appname" maxlength="40" value="${esc(APP.name)}" autocomplete="off"></div>
      <p class="help">Changes the name in the top bar and the browser tab for everyone, straight away. The original is “${APPNAME_DEFAULT}”.</p>
      <div class="row"><button class="btn primary small" data-setname="1"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>Save name</button></div></div>
    <div class="admin-item"><h3 class="set-h">App icon</h3>
      <div class="row" style="align-items:center;gap:14px"><img id="set-icon-prev" src="${esc(ic)}" alt="Current app icon" width="72" height="72" style="border-radius:16px;object-fit:cover;background:#fff;border:1px solid var(--line)">
        <input id="set-icon-file" type="file" accept="image/*" hidden><button class="btn small" data-iconpick="1"><svg class="ico" aria-hidden="true"><use href="#i-camera"/></svg>Choose a picture</button></div>
      <p class="help">A square picture works best; it is cropped to a square. It replaces the logo in the app, the browser tab icon and the icon for new “Add to Home Screen” installs. Apps already installed keep their old home-screen icon.</p>
      <div class="row"><button class="btn primary small" id="set-icon-save" data-seticon="1" ${S.pendingIcon ? '' : 'disabled'}><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>Save icon</button>
        ${APP.icon ? '<button class="btn ghost small" data-reseticon="1">Use the original icon</button>' : ''}</div></div>` : ''}
    ${can('broadcast') ? `<div class="admin-item"><h3 class="set-h">Announcement to everyone</h3>
      <div class="field"><label for="bc-title">Title (optional)</label><input id="bc-title" maxlength="60" autocomplete="off" placeholder="${esc(appTitle(APP.name))}"></div>
      <div class="field"><label for="bc-body">Message</label><textarea id="bc-body" rows="3" maxlength="300" placeholder="e.g. The family meeting moves to Saturday 10:00 at the homestead."></textarea></div>
      <p class="help">Sent as a notification to every phone and computer that turned notifications on, and shown at the top of the app for everyone for 14 days.</p>
      <div class="row"><button class="btn accent small" data-bcast="1"><svg class="ico" aria-hidden="true"><use href="#i-send"/></svg>Send to everyone</button></div></div>` : ''}
    </div>
    ${list && can('broadcast') ? `<h2 class="section-title" style="margin-top:1.4rem">Recent announcements</h2><div class="admin-list">${list}</div>` : ''}`;
}
// The newest announcement (under 14 days old) shows at the top of the app until dismissed.
function renderNotice() {
  const el = $('#global-notice'), b = (S.broadcasts || [])[0];
  const fresh = b && (!b.createdAt?.toMillis || Date.now() - b.createdAt.toMillis() < 14 * 864e5);
  if (!fresh || localStorage.getItem('ft-notice-seen') === b.id) { el.hidden = true; el.innerHTML = ''; setTopVar(); return; }
  el.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#i-ring"/></svg><span><strong>${esc(b.title || 'Announcement')}</strong> ${esc(b.body)}</span>
    <button class="btn ghost small" data-nclose="${esc(b.id)}" aria-label="Dismiss announcement"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg></button>`;
  el.hidden = false; setTopVar();
}
$('#global-notice').addEventListener('click', e => { const b = e.target.closest('[data-nclose]'); if (!b) return; localStorage.setItem('ft-notice-seen', b.dataset.nclose); renderNotice(); });

/* ================= people feed ================= */
/* ----- family members: read everyone once (and again every few days), then only what changed -----
   Reading all people on every visit used up the free daily database allowance. Each device now keeps its
   copy and asks only for people added or changed since (every change sets updatedAt). Removing a person
   marks them deleted:true instead of erasing the record, so other devices learn about it as a change too. */
const PSYNC_KEY = 'ft-psync-v1', PSYNC_FULL_EVERY = 4 * 864e5;
const pdocs = new Map();
let psyncUnsub = null;
const tsMs = v => (v && v.toMillis) ? v.toMillis() : (v && v.seconds ? v.seconds * 1000 : 0);
function applyPersons() { const live = new Map(); for (const [id, d] of pdocs) if (!d.deleted) live.set(id, d); personsChanged(live); }
function savePsync(full) {
  let st = {}; try { st = JSON.parse(localStorage.getItem(PSYNC_KEY) || '{}'); } catch {}
  try { localStorage.setItem(PSYNC_KEY, JSON.stringify({ full: full ? Date.now() : (st.full || 0), count: pdocs.size })); } catch {}
}
// "removed" only means the record left the list of recent changes. Firestore reports it for a moment on every save, between
// "saved here" and "confirmed by the server", so the person stays. If they do not come back, look the record up once.
const leaving = new Map();
function leftWindow(ref) {
  clearTimeout(leaving.get(ref.id));
  leaving.set(ref.id, setTimeout(async () => {
    try { const d = await getDoc(ref); if (d.exists()) pdocs.set(ref.id, d.data()); else pdocs.delete(ref.id); applyPersons(); savePsync(false); }
    catch (e) { console.warn('person check', e.code || e); }   // offline: keep what we have
  }, 1500));
}
function listenPersonChanges() {
  let since = 0; for (const d of pdocs.values()) since = Math.max(since, tsMs(d.updatedAt), tsMs(d.createdAt));
  if (psyncUnsub) psyncUnsub();
  psyncUnsub = onSnapshot(query(collection(db, 'persons'), where('updatedAt', '>', Timestamp.fromMillis(Math.max(0, since - 10 * 60000)))), snap => {
    let changed = false;
    snap.docChanges().forEach(c => { if (c.type === 'removed') { leftWindow(c.doc.ref); return; } changed = true; clearTimeout(leaving.get(c.doc.id)); pdocs.set(c.doc.id, c.doc.data({ serverTimestamps: 'estimate' })); });
    if (changed || S.firstRender) { applyPersons(); savePsync(false); }
  }, e => console.warn('persons changes', e.code || e));
}
async function fullPersonsRead() {
  const snap = await getDocs(collection(db, 'persons'));
  pdocs.clear(); snap.forEach(d => pdocs.set(d.id, d.data())); applyPersons(); savePsync(true);
}
async function syncPersons() {
  let st = {}; try { st = JSON.parse(localStorage.getItem(PSYNC_KEY) || '{}'); } catch {}
  let cached = null; try { cached = await getDocsFromCache(collection(db, 'persons')); } catch {}
  const usable = cached && cached.size && st.count && cached.size >= st.count && Date.now() - (st.full || 0) < PSYNC_FULL_EVERY;
  try {
    if (usable) { cached.forEach(d => pdocs.set(d.id, d.data())); applyPersons(); }
    else await fullPersonsRead();
  } catch (err) {
    if (cached && cached.size) { cached.forEach(d => pdocs.set(d.id, d.data())); applyPersons(); }   // offline: show the saved copy
    else { console.error(err); hideSplash(); toast('Could not load the family tree. Check your connection and refresh.', true); return; }
  }
  listenPersonChanges();
}
syncPersons();
function personsChanged(live) {
  S.persons.clear(); S.kids.clear();
  live.forEach((d, id) => S.persons.set(id, { id, ...d }));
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
  $('#count-top').textContent = `${S.persons.size} members · ${maxGen + 1} generations`;
  S.stats = { maxGen, families, memory }; renderDashboard();
  renderLegend(maxGen);
  if (S.firstRender && root) {
    S.firstRender = false;
    S.expanded = new Set([root, ...childIds(root)]);
    if (!/p=/.test(location.hash)) mergeSavedTree();
    const m = location.hash.match(/p=([\w-]+)/);
    update(root, true); hideSplash();
    if (/view=/.test(location.hash)) setTimeout(() => dispatchEvent(new HashChangeEvent('hashchange')), 600);
    setTimeout(() => (m && S.persons.has(m[1])) ? reveal(m[1]) : focusOn(root, { k: innerWidth < 700 ? .72 : .95, fy: .8 }), 350);
  } else {
    for (const id of [...S.expanded]) if (!S.persons.has(id)) S.expanded.delete(id);
    if (S.selected && !S.persons.has(S.selected)) S.selected = null;
    update(null, true); refreshPanel();
    if (S.tab === 'list') renderOutline();
    if (S.view === 'admin') renderAdmin();
  }
}

applySettings(false);
renderAccount(); renderBanner();

/* ================= PWA ================= */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
let deferredPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; $('#install-btn').hidden = false; });
$('#install-btn').onclick = async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('#install-btn').hidden = true; };
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (isIOS && !standalone && !localStorage.getItem('ft-ios-hint')) setTimeout(() => { toast('Install on iPhone: tap Share, then “Add to Home Screen”'); localStorage.setItem('ft-ios-hint', '1'); }, 6000);
