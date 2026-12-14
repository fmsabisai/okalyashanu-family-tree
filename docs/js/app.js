/* Okalyashanu Family Tree — main app */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, addDoc, updateDoc, setDoc, deleteDoc, getDoc, writeBatch, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
try {
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
} catch { db = initializeFirestore(app, {}); }

/* ---------------- state ---------------- */
const GEN_COLORS = ['#0B4F6C', '#7A1E48', '#1D6B3A', '#8A3B00', '#4B2E83', '#1F4FB0', '#9B2226', '#3D405B', '#6B4E00', '#2E5E1E'];
const genColor = g => GEN_COLORS[g % GEN_COLORS.length];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const S = {
  persons: new Map(),     // id -> {id,name,note,parentId,order}
  kids: new Map(),        // id -> [childIds sorted]
  depth: new Map(),       // id -> generation index (0 = root)
  rootId: null,
  expanded: new Set(),
  selected: null,
  pos: new Map(),         // id -> {x,y} from previous layout
  user: null, isAdmin: false, myPersonId: null, myClaim: null,
  firstRender: true,
  view: 'tree',
  settings: JSON.parse(localStorage.getItem('ft-settings') || '{}'),
};
S.settings.scale ||= 1;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = n => (n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const childIds = id => S.kids.get(id) || [];
const P = id => S.persons.get(id);
function descendantsCount(id) { let n = 0; const st = [...childIds(id)]; while (st.length) { const c = st.pop(); n++; st.push(...childIds(c)); } return n; }
function ancestors(id) { const a = []; let p = P(id)?.parentId; while (p && S.persons.has(p)) { a.unshift(p); p = P(p).parentId; } return a; }
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : (w === 'child' ? 'ren' : 's')}`;

/* ---------------- permissions (mirrors firestore.rules) ---------------- */
const canAddChild = id => S.isAdmin || (S.myPersonId && S.myPersonId === id);
const canEdit = id => S.isAdmin || (S.myPersonId && (S.myPersonId === id || S.myPersonId === P(id)?.parentId));

/* ---------------- toast ---------------- */
let toastT;
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast', 3800);
}

/* ---------------- settings: text size & contrast ---------------- */
const SCALES = [0.9, 1, 1.2, 1.45, 1.7];
function saveSettings() { localStorage.setItem('ft-settings', JSON.stringify(S.settings)); }
function applySettings(rerender = true) {
  document.documentElement.style.setProperty('--scale', S.settings.scale);
  document.documentElement.classList.toggle('hc', !!S.settings.hc);
  $('#contrast').setAttribute('aria-pressed', String(!!S.settings.hc));
  document.querySelector('meta[name=theme-color]').content = S.settings.hc ? '#000000' : '#0B4F6C';
  if (rerender && S.rootId) { gNodes.selectAll('*').remove(); gLinks.selectAll('*').remove(); S.pos.clear(); update(null, false); }
}
$('#text-inc').onclick = () => { const i = SCALES.indexOf(+S.settings.scale); S.settings.scale = SCALES[Math.min(SCALES.length - 1, (i < 0 ? 1 : i) + 1)]; saveSettings(); applySettings(); toast(`Text size ${Math.round(S.settings.scale * 100)}%`); };
$('#text-dec').onclick = () => { const i = SCALES.indexOf(+S.settings.scale); S.settings.scale = SCALES[Math.max(0, (i < 0 ? 1 : i) - 1)]; saveSettings(); applySettings(); toast(`Text size ${Math.round(S.settings.scale * 100)}%`); };
$('#contrast').onclick = () => { S.settings.hc = !S.settings.hc; saveSettings(); applySettings(); toast(S.settings.hc ? 'High contrast on' : 'High contrast off'); };

/* ---------------- D3 tree setup ---------------- */
const svg = d3.select('#tree');
const gRoot = svg.append('g');
const gLinks = gRoot.append('g');
const gNodes = gRoot.append('g');
const gFx = gRoot.append('g');
const zoom = d3.zoom().scaleExtent([0.15, 2.5]).on('zoom', e => gRoot.attr('transform', e.transform));
svg.call(zoom).on('dblclick.zoom', null);

function dims() {
  const s = +S.settings.scale;
  const W = 290 * s, H = 78 * s;
  return { s, W, H, gapY: H + 22 * s, gapX: W + 110 * s, R: 25 * s };
}

function splitName(name, max) {
  if (name.length <= max) return [name];
  const words = name.split(' '); let a = '';
  for (const w of words) { if ((a + ' ' + w).trim().length > max) break; a = (a + ' ' + w).trim(); }
  if (!a) a = name.slice(0, max);
  let b = name.slice(a.length).trim();
  if (b.length > max) b = b.slice(0, max - 1) + '…';
  return [a, b];
}

function linkPath(sx, sy, tx, ty) {
  const mx = (sx + tx) / 2;
  return `M${sx},${sy}C${mx},${sy} ${mx},${ty} ${tx},${ty}`;
}

function update(sourceId, animate = true) {
  if (!S.rootId) return;
  const { s, W, H, gapY, gapX, R } = dims();
  const dur = animate && !reduceMotion ? 550 : 0;
  const root = d3.hierarchy(S.rootId, id => (S.expanded.has(id) ? childIds(id) : null));
  d3.tree().nodeSize([gapY, gapX]).separation((a, b) => (a.parent === b.parent ? 1 : 1.25))(root);
  const nodes = root.descendants();
  const links = root.links();
  const newPos = new Map(nodes.map(d => [d.data, { x: d.x, y: d.y }]));
  const src = sourceId && (newPos.get(sourceId) || S.pos.get(sourceId));
  const srcOld = sourceId && (S.pos.get(sourceId) || newPos.get(sourceId));
  const hiSet = new Set(S.selected ? [...ancestors(S.selected), S.selected] : []);

  // ---- links
  const link = gLinks.selectAll('path.link').data(links, d => d.target.data);
  const linkEnter = link.enter().append('path').attr('class', 'link')
    .attr('d', d => { const o = S.pos.get(d.source.data) || srcOld || { x: d.source.x, y: d.source.y }; return linkPath(o.y + W, o.x, o.y + W, o.x); });
  link.merge(linkEnter).classed('hi', d => hiSet.has(d.target.data))
    .transition().duration(dur).ease(d3.easeCubicOut)
    .attr('d', d => linkPath(d.source.y + W + R * 0.9, d.source.x, d.target.y, d.target.x));
  link.exit().transition().duration(dur).ease(d3.easeCubicIn)
    .attr('d', () => { const o = src || { x: 0, y: 0 }; return linkPath(o.y + W, o.x, o.y + W, o.x); }).remove();

  // ---- nodes
  const node = gNodes.selectAll('g.node').data(nodes, d => d.data);
  const enter = node.enter().append('g').attr('class', 'node')
    .attr('tabindex', 0).attr('role', 'button')
    .attr('transform', d => { const o = (d.parent && S.pos.get(d.parent.data)) || srcOld || { x: d.x, y: d.y }; return `translate(${o.y},${o.x}) scale(.3)`; })
    .attr('opacity', 0)
    .on('click', (e, d) => onNodeActivate(d.data, e))
    .on('keydown', (e, d) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNodeActivate(d.data, e); } });

  enter.append('rect').attr('class', 'sel-glow');
  enter.append('rect').attr('class', 'focus-halo');
  enter.append('rect').attr('class', 'card');
  enter.append('rect').attr('class', 'band');
  enter.append('circle').attr('class', 'avatar-ring');
  enter.append('circle').attr('class', 'avatar');
  enter.append('text').attr('class', 'initials');
  enter.append('text').attr('class', 'name');
  enter.append('text').attr('class', 'sub');
  const meTag = enter.append('g').attr('class', 'me-tag');
  meTag.append('rect'); meTag.append('text').text('YOU');
  const badge = enter.append('g').attr('class', 'kids-badge');
  badge.append('circle'); badge.append('text');
  enter.append('title');

  const all = node.merge(enter);
  all.each(function (d) {
    const id = d.data, p = P(id), g = d3.select(this);
    const gen = S.depth.get(id) || 0, c = genColor(gen);
    const kids = childIds(id).length, open = S.expanded.has(id) && kids > 0;
    const lines = splitName(p.name, Math.max(10, Math.floor(17 / 1)));
    g.attr('style', `--c:${c}`)
      .classed('open', open).classed('selected', S.selected === id).classed('me', S.myPersonId === id)
      .attr('aria-label', `${p.name}. Generation ${gen + 1}. ${kids ? plural(kids, 'child') + (open ? ', shown' : ', hidden') : 'No children recorded'}.${S.myPersonId === id ? ' This is you.' : ''}`)
      .attr('aria-expanded', kids ? String(open) : null);
    g.select('.card').attr('x', 0).attr('y', -H / 2).attr('width', W).attr('height', H).attr('rx', 18 * s);
    g.select('.sel-glow').attr('x', -6 * s).attr('y', -H / 2 - 6 * s).attr('width', W + 12 * s).attr('height', H + 12 * s).attr('rx', 22 * s);
    g.select('.focus-halo').attr('x', -8 * s).attr('y', -H / 2 - 8 * s).attr('width', W + 16 * s).attr('height', H + 16 * s).attr('rx', 24 * s);
    g.select('.band').attr('x', 0).attr('y', -H / 2).attr('width', 8 * s).attr('height', H).attr('rx', 4 * s);
    g.select('.avatar-ring').attr('cx', 44 * s).attr('cy', 0).attr('r', R + 6 * s);
    g.select('.avatar').attr('cx', 44 * s).attr('cy', 0).attr('r', R);
    g.select('.initials').attr('x', 44 * s).attr('y', 0).attr('font-size', 16 * s).text(initials(p.name));
    const nameT = g.select('.name').attr('x', 82 * s).attr('font-size', 16 * s);
    nameT.selectAll('tspan').remove();
    const baseY = lines.length > 1 ? -17 * s : -7 * s;
    lines.forEach((ln, i) => nameT.append('tspan').attr('x', 82 * s).attr('y', baseY + i * 19 * s).attr('dominant-baseline', 'central').text(ln));
    g.select('.sub').attr('x', 82 * s).attr('y', (lines.length > 1 ? 22 : 15) * s).attr('dominant-baseline', 'central').attr('font-size', 12.5 * s)
      .text(`Gen ${gen + 1}${kids ? ' · ' + plural(kids, 'child') : ''}`);
    g.select('.me-tag').attr('transform', `translate(${W - 50 * s},${-H / 2})`);
    g.select('.me-tag rect').attr('x', -24 * s).attr('y', -11 * s).attr('width', 48 * s).attr('height', 22 * s).attr('rx', 11 * s);
    g.select('.me-tag text').attr('font-size', 11 * s);
    const b = g.select('.kids-badge').style('display', kids ? null : 'none').attr('transform', `translate(${W},0)`);
    b.select('circle').attr('r', R * 0.9);
    b.select('text').attr('font-size', (kids > 99 ? 12 : 15) * s).text(open ? '−' : kids);
    g.select('title').text(`${p.name} — ${kids ? (open ? 'click to hide children' : 'click to show children') : 'no children recorded'}`);
  });

  all.transition().duration(dur).ease(d3.easeBackOut.overshoot(0.9))
    .attr('transform', d => `translate(${d.y},${d.x}) scale(1)`).attr('opacity', 1);
  if (dur) enter.transition().delay((d, i) => Math.min(i * 25, 300)).duration(dur).ease(d3.easeBackOut.overshoot(1.1))
    .attr('transform', d => `translate(${d.y},${d.x}) scale(1)`).attr('opacity', 1);

  node.exit().transition().duration(dur * 0.8).ease(d3.easeCubicIn)
    .attr('transform', () => { const o = src || { x: 0, y: 0 }; return `translate(${o.y},${o.x}) scale(.2)`; })
    .attr('opacity', 0).remove();

  // keep DOM order = tab order (top to bottom)
  gNodes.selectAll('g.node').sort((a, b) => (a.x - b.x) || (a.depth - b.depth));
  S.pos = newPos;
}

/* ---------------- graphics: ripple + sparks ---------------- */
function burst(id) {
  if (reduceMotion) return;
  const p = S.pos.get(id); if (!p) return;
  const { s, R } = dims();
  const c = S.settings.hc ? '#FFD400' : genColor(S.depth.get(id) || 0);
  const cx = p.y + 44 * s, cy = p.x;
  for (let k = 0; k < 2; k++) {
    gFx.append('circle').attr('class', 'ripple').attr('cx', cx).attr('cy', cy).attr('r', R).attr('stroke', c).attr('opacity', .8)
      .transition().delay(k * 140).duration(700).ease(d3.easeCubicOut).attr('r', R * 3.4).attr('opacity', 0).remove();
  }
  const colors = [c, '#FFC83D', '#FFFFFF'];
  for (let i = 0; i < 14; i++) {
    const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.3, d = (60 + Math.random() * 50) * s;
    gFx.append('circle').attr('class', 'spark').attr('cx', cx).attr('cy', cy).attr('r', (3 + Math.random() * 3) * s)
      .attr('fill', colors[i % 3]).attr('stroke', S.settings.hc ? 'none' : 'rgba(0,0,0,.15)')
      .transition().duration(650 + Math.random() * 250).ease(d3.easeCubicOut)
      .attr('cx', cx + Math.cos(a) * d).attr('cy', cy + Math.sin(a) * d).attr('r', 0).remove();
  }
}

/* ---------------- camera ---------------- */
function focusOn(id, { k, dur = 750, frac = 0.28 } = {}) {
  const p = S.pos.get(id); if (!p) return;
  const box = svg.node().getBoundingClientRect();
  const cur = d3.zoomTransform(svg.node());
  const scale = k ?? Math.max(cur.k, box.width < 700 ? 0.55 : 0.75);
  const panelOpen = !$('#panel').hidden && box.width > 760;
  const visibleW = box.width - (panelOpen ? Math.min(420, box.width) : 0);
  const tx = visibleW * frac - p.y * scale;
  const ty = (box.width < 760 && !$('#panel').hidden ? box.height * 0.33 : box.height / 2) - p.x * scale;
  svg.transition().duration(reduceMotion ? 0 : dur).ease(d3.easeCubicInOut).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
}
function fitAll() {
  const b = gRoot.node().getBBox(); const box = svg.node().getBoundingClientRect();
  if (!b.width) return;
  const k = Math.min(1.2, 0.9 / Math.max(b.width / box.width, b.height / box.height));
  svg.transition().duration(reduceMotion ? 0 : 750).call(zoom.transform,
    d3.zoomIdentity.translate(box.width / 2 - (b.x + b.width / 2) * k, box.height / 2 - (b.y + b.height / 2) * k).scale(k));
}
$('#zoom-in').onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1.3);
$('#zoom-out').onclick = () => svg.transition().duration(300).call(zoom.scaleBy, 1 / 1.3);
$('#zoom-fit').onclick = fitAll;
$('#collapse-all').onclick = () => { S.expanded = new Set([S.rootId]); update(S.rootId); setTimeout(() => focusOn(S.rootId, { frac: 0.15 }), 50); };

/* ---------------- interaction ---------------- */
function onNodeActivate(id, ev) {
  const hasKids = childIds(id).length > 0;
  const wasSelected = S.selected === id;
  if (hasKids) {
    if (S.expanded.has(id) && wasSelected) collapse(id); else S.expanded.add(id);
  }
  S.selected = id;
  update(id);
  burst(id);
  openPanel(id);
  setTimeout(() => focusOn(id), 60);
  if (ev?.type === 'keydown') setTimeout(() => gNodes.selectAll('g.node').filter(d => d.data === id).node()?.focus(), 600);
}
function collapse(id) { const st = [id]; while (st.length) { const c = st.pop(); S.expanded.delete(c); st.push(...childIds(c)); } }

function reveal(id, { open = true } = {}) {
  ancestors(id).forEach(a => S.expanded.add(a));
  if (open && childIds(id).length) S.expanded.add(id);
  S.selected = id;
  if (S.view !== 'tree') setView('tree');
  update(id);
  openPanel(id);
  setTimeout(() => { focusOn(id); burst(id); }, 80);
}

/* ---------------- side panel ---------------- */
function openPanel(id) {
  const p = P(id); if (!p) return;
  const gen = S.depth.get(id) || 0, c = genColor(gen);
  const kids = childIds(id), desc = descendantsCount(id), anc = ancestors(id);
  const panel = $('#panel');
  panel.style.setProperty('--c', c);
  const isMe = S.myPersonId === id;
  const editable = canEdit(id), addable = canAddChild(id);

  let html = `
    <div class="p-hero">
      <div class="p-avatar" aria-hidden="true">${esc(initials(p.name))}</div>
      <h2 id="panel-name">${esc(p.name)}</h2>
      <p class="p-meta">Generation ${gen + 1} · ${plural(kids.length, 'child')} · ${desc} descendant${desc === 1 ? '' : 's'}</p>
      <div class="p-tags">
        ${isMe ? '<span class="p-tag gold">This is you</span>' : ''}
        ${S.myPersonId && S.myPersonId === p.parentId ? '<span class="p-tag gold">Your child</span>' : ''}
        ${id === S.rootId ? '<span class="p-tag">Family root</span>' : ''}
      </div>
    </div>`;

  if (anc.length) {
    html += `<section class="p-section"><h3>Lineage</h3><nav class="lineage" aria-label="Lineage">` +
      anc.map(a => `<button data-go="${a}">${esc(P(a).name)}</button><span class="sep" aria-hidden="true">›</span>`).join('') +
      `<strong>${esc(p.name)}</strong></nav></section>`;
  }
  if (p.note) html += `<section class="p-section"><h3>About</h3><p class="p-note">${esc(p.note)}</p></section>`;

  html += `<section class="p-section"><h3>Children (${kids.length})</h3>`;
  if (kids.length) {
    html += '<div class="kids">' + kids.map((k, i) => {
      const kp = P(k), kc = childIds(k).length;
      return `<div class="kid-row" style="animation-delay:${Math.min(i * 40, 400)}ms">
        <button class="kid" data-go="${k}" style="--c:${genColor(gen + 1)}">
          <span class="dot" aria-hidden="true">${esc(initials(kp.name))}</span>
          <span class="nm">${esc(kp.name)}</span>
          <span class="ct">${kc ? plural(kc, 'child') : ''}</span>
        </button>
        ${canEdit(k) ? `<button class="kid-edit" data-edit="${k}" aria-label="Edit ${esc(kp.name)}" title="Edit"><svg class="ico" aria-hidden="true"><use href="#i-edit"/></svg></button>` : ''}
      </div>`;
    }).join('') + '</div>';
  } else html += '<p class="empty-note">No children recorded yet.</p>';
  html += '</section>';

  html += '<section class="p-section"><h3>Actions</h3><div class="actions">';
  if (addable) html += `<button class="btn primary" data-act="add"><svg class="ico" aria-hidden="true"><use href="#i-add"/></svg>Add child</button>`;
  if (editable) html += `<button class="btn ghost" data-act="edit"><svg class="ico" aria-hidden="true"><use href="#i-edit"/></svg>Edit details</button>`;
  html += `<button class="btn ghost" data-act="center"><svg class="ico" aria-hidden="true"><use href="#i-target"/></svg>Centre in tree</button>`;
  if (S.user && !S.isAdmin && !S.myPersonId) html += `<button class="btn accent" data-act="claim"><svg class="ico" aria-hidden="true"><use href="#i-me"/></svg>This is me</button>`;
  if (S.isAdmin) {
    html += `<button class="btn ghost" data-act="link"><svg class="ico" aria-hidden="true"><use href="#i-link"/></svg>Link Google account</button>`;
    if (id !== S.rootId) html += `<button class="btn danger" data-act="delete"><svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg>Delete</button>`;
  }
  html += '</div>';
  if (!S.user) html += `<p class="perm-note" style="margin-top:.9rem">Sign in with Google to add or edit your own family branch.</p>`;
  else if (!editable && !addable && !S.isAdmin) {
    html += `<p class="perm-note" style="margin-top:.9rem">${S.myPersonId ? 'You can edit your own node and your children.' :
      S.myClaim ? `Your request to be linked to <strong>${esc(S.myClaim.personName)}</strong> is waiting for the admin.` :
      'Find yourself in the tree and press “This is me”. Once the admin approves, you can add and edit your children.'}</p>`;
  }
  html += '</section>';

  $('#panel-body').innerHTML = html;
  $('#panel-body').scrollTop = 0; panel.scrollTop = 0;
  const wasHidden = panel.hidden;
  panel.hidden = false;
  requestAnimationFrame(() => panel.classList.add('show'));
  if (wasHidden && innerWidth > 760) setTimeout(() => focusOn(id), 100);
  panel.dataset.id = id;
}
function closePanel() {
  const panel = $('#panel'); panel.classList.remove('show');
  setTimeout(() => { panel.hidden = true; }, 380);
  S.selected = null; update(null, false);
}
$('#panel-close').onclick = closePanel;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#panel').hidden && !$('#dialog').open) closePanel(); });
$('#panel').addEventListener('click', e => {
  const go = e.target.closest('[data-go]'); const ed = e.target.closest('[data-edit]'); const act = e.target.closest('[data-act]');
  const id = $('#panel').dataset.id;
  if (ed) return editPerson(ed.dataset.edit);
  if (go) return reveal(go.dataset.go);
  if (!act) return;
  ({ add: () => addChild(id), edit: () => editPerson(id), center: () => { focusOn(id); burst(id); },
     claim: () => claimPerson(id), link: () => linkAccount(id), delete: () => deletePerson(id) })[act.dataset.act]?.();
});
// swipe-down to close on mobile
(() => { let y0 = null; const p = $('#panel');
  p.addEventListener('touchstart', e => { y0 = p.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  p.addEventListener('touchend', e => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 90 && innerWidth <= 760) closePanel(); y0 = null; });
})();

/* ---------------- dialog / forms ---------------- */
function formDialog({ title, fields = [], html = '', ok = 'Save', okClass = 'primary', onSubmit, hideOk = false }) {
  const dlg = $('#dialog');
  $('#dialog-title').textContent = title;
  $('#dialog-body').innerHTML = html + fields.map(f => `
    <div class="field">
      <label for="f-${f.name}">${esc(f.label)}</label>
      ${f.type === 'textarea'
        ? `<textarea id="f-${f.name}" name="${f.name}" rows="3" maxlength="${f.max || 300}">${esc(f.value || '')}</textarea>`
        : `<input id="f-${f.name}" name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" maxlength="${f.max || 80}" ${f.required ? 'required' : ''} autocomplete="off">`}
      ${f.help ? `<span class="help">${esc(f.help)}</span>` : ''}
    </div>`).join('');
  const okBtn = $('#dialog-ok'); okBtn.textContent = ok; okBtn.className = 'btn ' + okClass; okBtn.hidden = hideOk;
  $('#dialog-cancel').textContent = hideOk ? 'Close' : 'Cancel';
  const form = $('#dialog-form');
  form.onsubmit = async e => {
    e.preventDefault();
    const vals = Object.fromEntries(new FormData(form).entries());
    okBtn.disabled = true;
    try { const r = await onSubmit?.(vals); if (r !== false) dlg.close(); }
    catch (err) { console.error(err); toast(friendlyError(err), true); }
    finally { okBtn.disabled = false; }
  };
  $('#dialog-cancel').onclick = () => dlg.close();
  if (!dlg.open) dlg.showModal();
  setTimeout(() => dlg.querySelector('input,textarea')?.focus(), 50);
  return dlg;
}
function friendlyError(e) {
  if (e?.code === 'permission-denied') return 'You do not have permission to do that.';
  if (e?.code === 'auth/popup-closed-by-user') return 'Sign-in was cancelled.';
  if (e?.code === 'auth/unauthorized-domain') return 'This website is not yet authorised for Google sign-in.';
  return e?.message || 'Something went wrong.';
}
const clean = s => String(s || '').trim().replace(/\s+/g, ' ');

function addChild(parentId) {
  formDialog({
    title: `Add a child to ${P(parentId).name}`, ok: 'Add child',
    fields: [{ name: 'name', label: 'Full name', required: true },
             { name: 'note', label: 'Notes (optional)', type: 'textarea', help: 'e.g. year of birth, where they live' }],
    onSubmit: async v => {
      const name = clean(v.name); if (!name) return false;
      const order = Math.max(-1, ...childIds(parentId).map(k => P(k).order ?? 0)) + 1;
      const data = { name, parentId, order, createdAt: serverTimestamp(), createdBy: S.user.uid, updatedAt: serverTimestamp(), updatedBy: S.user.uid };
      if (clean(v.note)) data.note = v.note.trim();
      const ref = await addDoc(collection(db, 'persons'), data);
      S.expanded.add(parentId);
      toast(`${name} added to the family`);
      setTimeout(() => { if (S.persons.has(ref.id)) { S.selected = parentId; update(parentId); openPanel(parentId); burst(ref.id); } }, 400);
    }
  });
}
function editPerson(id) {
  const p = P(id);
  formDialog({
    title: `Edit ${p.name}`,
    fields: [{ name: 'name', label: 'Full name', value: p.name, required: true },
             { name: 'note', label: 'Notes (optional)', type: 'textarea', value: p.note || '' }],
    onSubmit: async v => {
      const name = clean(v.name); if (!name) return false;
      await updateDoc(doc(db, 'persons', id), { name, note: (v.note || '').trim(), updatedAt: serverTimestamp(), updatedBy: S.user.uid });
      toast('Saved');
    }
  });
}
function deletePerson(id) {
  const p = P(id), n = descendantsCount(id);
  formDialog({
    title: `Delete ${p.name}?`, ok: n ? `Delete ${n + 1} people` : 'Delete', okClass: 'danger',
    html: `<p>${n ? `This also deletes <strong>${n}</strong> descendant${n === 1 ? '' : 's'} of ${esc(p.name)}.` : `${esc(p.name)} will be removed from the tree.`} This cannot be undone.</p>`,
    onSubmit: async () => {
      const ids = [id]; const st = [...childIds(id)]; while (st.length) { const c = st.pop(); ids.push(c); st.push(...childIds(c)); }
      for (let i = 0; i < ids.length; i += 450) {
        const b = writeBatch(db); ids.slice(i, i + 450).forEach(x => b.delete(doc(db, 'persons', x))); await b.commit();
      }
      const parent = p.parentId; closePanel(); toast(`Deleted ${ids.length} ${ids.length === 1 ? 'person' : 'people'}`);
      if (parent) setTimeout(() => reveal(parent), 300);
    }
  });
}
function claimPerson(id) {
  const p = P(id);
  formDialog({
    title: `Are you ${p.name}?`, ok: 'Send request', okClass: 'accent',
    html: `<p>The family admin will check and link your Google account (<strong>${esc(S.user.email)}</strong>) to <strong>${esc(p.name)}</strong>. After that you can add and edit your children.</p>`,
    fields: [{ name: 'message', label: 'Message to the admin (optional)', type: 'textarea', help: 'e.g. your parents’ names, to help the admin confirm' }],
    onSubmit: async v => {
      await setDoc(doc(db, 'claims', S.user.email.toLowerCase()), {
        personId: id, personName: p.name, displayName: S.user.displayName || '', message: (v.message || '').trim().slice(0, 300), createdAt: serverTimestamp() });
      S.myClaim = { personId: id, personName: p.name };
      toast('Request sent to the admin'); openPanel(id);
    }
  });
}
function linkAccount(id) {
  const p = P(id);
  formDialog({
    title: `Link a Google account to ${p.name}`, ok: 'Link account',
    fields: [{ name: 'email', label: 'Google email address', type: 'email', required: true, help: 'That person can then edit their own node and add/edit their children.' }],
    onSubmit: async v => {
      const e = clean(v.email).toLowerCase(); if (!e.includes('@')) return false;
      await setDoc(doc(db, 'owners', e), { personId: id, personName: p.name, assignedAt: serverTimestamp() });
      await deleteDoc(doc(db, 'claims', e)).catch(() => {});
      toast(`${e} can now manage ${p.name}`);
    }
  });
}

/* ---------------- admin panel ---------------- */
let adminUnsubs = [], adminData = { claims: [], owners: [] };
function startAdminFeeds() {
  stopAdminFeeds();
  adminUnsubs.push(onSnapshot(collection(db, 'claims'), s => { adminData.claims = s.docs.map(d => ({ email: d.id, ...d.data() })); renderAccount(); if ($('#dialog').open && $('#dialog').dataset.admin) openAdmin(); }));
  adminUnsubs.push(onSnapshot(collection(db, 'owners'), s => { adminData.owners = s.docs.map(d => ({ email: d.id, ...d.data() })); if ($('#dialog').open && $('#dialog').dataset.admin) openAdmin(); }));
}
function stopAdminFeeds() { adminUnsubs.forEach(u => u()); adminUnsubs = []; }
function openAdmin() {
  const c = adminData.claims, o = adminData.owners;
  const dlg = formDialog({
    title: 'Admin — family access', hideOk: true,
    html: `<h3 class="admin-h">Pending “This is me” requests (${c.length})</h3>
      <div class="admin-list">${c.length ? c.map(x => `
        <div class="admin-item">
          <div class="who">${esc(x.displayName || x.email)} <span class="what">${esc(x.email)}</span></div>
          <div class="what">Says they are <strong>${esc(x.personName)}</strong>${x.message ? ` — “${esc(x.message)}”` : ''}</div>
          <div class="row">
            <button type="button" class="btn primary" data-approve="${esc(x.email)}">Approve</button>
            <button type="button" class="btn ghost" data-view="${esc(x.personId)}">View person</button>
            <button type="button" class="btn danger" data-reject="${esc(x.email)}">Reject</button>
          </div></div>`).join('') : '<p class="empty-note">No pending requests.</p>'}</div>
      <h3 class="admin-h">Linked accounts (${o.length})</h3>
      <div class="admin-list">${o.length ? o.map(x => `
        <div class="admin-item">
          <div class="who">${esc(x.email)}</div>
          <div class="what">Manages <strong>${esc(P(x.personId)?.name || x.personName || '(deleted person)')}</strong></div>
          <div class="row">
            <button type="button" class="btn ghost" data-view="${esc(x.personId)}">View person</button>
            <button type="button" class="btn danger" data-unlink="${esc(x.email)}">Remove access</button>
          </div></div>`).join('') : '<p class="empty-note">No accounts linked yet. Open a person and choose “Link Google account”.</p>'}</div>`
  });
  dlg.dataset.admin = '1';
  dlg.addEventListener('close', () => delete dlg.dataset.admin, { once: true });
  $('#dialog-body').onclick = async e => {
    const t = e.target.closest('button'); if (!t) return;
    try {
      if (t.dataset.approve) {
        const x = c.find(y => y.email === t.dataset.approve);
        await setDoc(doc(db, 'owners', x.email), { personId: x.personId, personName: x.personName, assignedAt: serverTimestamp() });
        await deleteDoc(doc(db, 'claims', x.email)); toast(`Approved ${x.email}`);
      } else if (t.dataset.reject) { await deleteDoc(doc(db, 'claims', t.dataset.reject)); toast('Request rejected'); }
      else if (t.dataset.unlink) { await deleteDoc(doc(db, 'owners', t.dataset.unlink)); toast('Access removed'); }
      else if (t.dataset.view) { $('#dialog').close(); if (S.persons.has(t.dataset.view)) reveal(t.dataset.view); }
    } catch (err) { toast(friendlyError(err), true); }
  };
}

/* ---------------- auth ---------------- */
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

let ownerUnsub = null;
onAuthStateChanged(auth, async user => {
  S.user = user; S.isAdmin = false; S.myPersonId = null; S.myClaim = null;
  ownerUnsub?.(); ownerUnsub = null; stopAdminFeeds();
  if (user?.email) {
    const e = user.email.toLowerCase();
    try { S.isAdmin = (await getDoc(doc(db, 'admins', e))).exists(); } catch {}
    try { const c = await getDoc(doc(db, 'claims', e)); if (c.exists()) S.myClaim = c.data(); } catch {}
    ownerUnsub = onSnapshot(doc(db, 'owners', e), s => {
      const had = S.myPersonId; S.myPersonId = s.exists() ? s.data().personId : null;
      if (S.myPersonId && !had) { S.myClaim = null; toast('Your account is linked — you can now edit your branch'); }
      refreshAfterAuth();
    }, () => {});
    if (S.isAdmin) startAdminFeeds();
    toast(`Welcome, ${user.displayName?.split(' ')[0] || 'there'}${S.isAdmin ? ' (admin)' : ''}`);
  }
  refreshAfterAuth();
});
function refreshAfterAuth() {
  renderAccount();
  if (S.rootId) update(null, false);
  const id = $('#panel').dataset.id; if (!$('#panel').hidden && id && S.persons.has(id)) openPanel(id);
}

function renderAccount() {
  const el = $('#account');
  if (!S.user) {
    el.innerHTML = `<button class="btn google" id="signin"><svg class="ico" aria-hidden="true"><use href="#i-google"/></svg><span>Sign in</span></button>`;
    $('#signin').onclick = signIn; return;
  }
  const u = S.user, pending = S.isAdmin ? adminData.claims.length : 0;
  el.innerHTML = `<button class="user-chip" id="user-chip" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu for ${esc(u.displayName || u.email)}${pending ? `, ${pending} pending requests` : ''}">
      ${u.photoURL ? `<img class="avatar-img" src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar-img" style="display:grid;place-items:center;background:#FFC83D;color:#13171F;font-weight:800">${esc(initials(u.displayName || u.email))}</span>`}
      <span class="uname">${esc(u.displayName?.split(' ')[0] || u.email)}</span>
      ${pending ? `<span class="badge" aria-hidden="true">${pending}</span>` : ''}
    </button>`;
  $('#user-chip').onclick = e => { e.stopPropagation(); toggleMenu(); };
}
function toggleMenu() {
  const old = document.querySelector('.menu'); const chip = $('#user-chip');
  if (old) { old.remove(); chip?.setAttribute('aria-expanded', 'false'); return; }
  const u = S.user, m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu');
  m.innerHTML = `<div class="menu-head"><strong>${esc(u.displayName || '')}</strong>${esc(u.email)}
      ${S.isAdmin ? '<div style="margin-top:.3rem"><span class="badge">Admin</span></div>' : ''}</div>
    ${S.myPersonId ? `<button class="btn" role="menuitem" data-m="me"><svg class="ico" aria-hidden="true"><use href="#i-target"/></svg>Go to my node</button>` : ''}
    ${S.isAdmin ? `<button class="btn" role="menuitem" data-m="admin"><svg class="ico" aria-hidden="true"><use href="#i-shield"/></svg>Admin panel${adminData.claims.length ? ` (${adminData.claims.length} new)` : ''}</button>` : ''}
    ${!S.myPersonId && !S.isAdmin ? `<p class="perm-note" style="margin:.4rem">${S.myClaim ? `Waiting for approval as <strong>${esc(S.myClaim.personName)}</strong>.` : 'Find yourself in the tree and press “This is me”.'}</p>` : ''}
    <button class="btn" role="menuitem" data-m="out"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg>Sign out</button>`;
  document.querySelector('.topbar').appendChild(m);
  chip.setAttribute('aria-expanded', 'true');
  m.querySelector('button')?.focus();
  m.onclick = e => {
    const b = e.target.closest('[data-m]'); if (!b) return; m.remove();
    if (b.dataset.m === 'me') reveal(S.myPersonId);
    if (b.dataset.m === 'admin') openAdmin();
    if (b.dataset.m === 'out') signOut(auth).then(() => toast('Signed out'));
  };
}
document.addEventListener('click', e => { if (!e.target.closest('.menu')) document.querySelector('.menu')?.remove(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelector('.menu')?.remove(); });

/* ---------------- search ---------------- */
const sInput = $('#search-input'), sList = $('#search-results');
let sIdx = -1, sItems = [];
sInput.addEventListener('input', () => {
  const q = sInput.value.trim().toLowerCase();
  if (q.length < 2) { sList.hidden = true; sInput.setAttribute('aria-expanded', 'false'); return; }
  sItems = [...S.persons.values()].filter(p => p.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.localeCompare(b.name)).slice(0, 15);
  sIdx = -1;
  sList.innerHTML = sItems.length ? sItems.map((p, i) => {
    const par = P(p.parentId); const g = S.depth.get(p.id) || 0;
    return `<li role="option" id="sr-${i}" data-id="${p.id}" aria-selected="false" style="--c:${genColor(g)}">
      <span class="dot" aria-hidden="true" style="width:2.2rem;height:2.2rem;border-radius:50%;display:grid;place-items:center;background:var(--c);color:#fff;font-weight:800;font-size:.8rem;flex:none">${esc(initials(p.name))}</span>
      <span><span class="r-name">${esc(p.name)}</span><br><span class="r-sub">Gen ${g + 1}${par ? ` · child of ${esc(par.name)}` : ''}</span></span></li>`;
  }).join('') : '<li class="empty" role="option" aria-disabled="true">No matches</li>';
  sList.hidden = false; sInput.setAttribute('aria-expanded', 'true');
});
sInput.addEventListener('keydown', e => {
  if (sList.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); sIdx = Math.max(0, Math.min(sItems.length - 1, sIdx + (e.key === 'ArrowDown' ? 1 : -1)));
    sList.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === sIdx)));
    sInput.setAttribute('aria-activedescendant', `sr-${sIdx}`);
    sList.querySelector(`#sr-${sIdx}`)?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter' && sItems.length) { e.preventDefault(); pickSearch(sItems[Math.max(0, sIdx)].id); }
  else if (e.key === 'Escape') { sList.hidden = true; }
});
sList.addEventListener('click', e => { const li = e.target.closest('li[data-id]'); if (li) pickSearch(li.dataset.id); });
document.addEventListener('click', e => { if (!e.target.closest('.search')) sList.hidden = true; });
function pickSearch(id) { sList.hidden = true; sInput.value = ''; sInput.setAttribute('aria-expanded', 'false'); reveal(id); }

/* ---------------- list view ---------------- */
function renderList() {
  const build = id => {
    const p = P(id), k = childIds(id), g = S.depth.get(id) || 0;
    const head = `<span class="dot" style="--c:${genColor(g)}" aria-hidden="true">${esc(initials(p.name))}</span>
      <span class="nm">${esc(p.name)}</span>${k.length ? `<span class="ct">${plural(k.length, 'child')}</span>` : ''}
      <button class="btn ghost open-btn" data-open="${id}" aria-label="Details for ${esc(p.name)}">Details</button>`;
    return k.length
      ? `<li><details ${g < 1 ? 'open' : ''}><summary>${head}</summary><ul>${k.map(build).join('')}</ul></details></li>`
      : `<li><div class="leaf">${head}</div></li>`;
  };
  $('#list-root').innerHTML = S.rootId ? `<ul>${build(S.rootId)}</ul>` : '';
}
$('#list-root').addEventListener('click', e => {
  const b = e.target.closest('[data-open]'); if (!b) return;
  e.preventDefault(); openPanel(b.dataset.open);
});
function setView(v) {
  S.view = v;
  $('#view-tree').setAttribute('aria-pressed', String(v === 'tree'));
  $('#view-list').setAttribute('aria-pressed', String(v === 'list'));
  $('#tree-wrap').hidden = v !== 'tree'; $('#list-view').hidden = v !== 'list';
  if (v === 'list') renderList();
}
$('#view-tree').onclick = () => setView('tree');
$('#view-list').onclick = () => setView('list');

/* ---------------- legend & stats ---------------- */
function renderLegend(maxGen) {
  $('#legend').innerHTML = Array.from({ length: maxGen + 1 }, (_, g) => `<span style="--c:${genColor(g)}"><i></i>Gen ${g + 1}</span>`).join('');
}
function countUp(el, to) {
  const from = +el.textContent || 0; if (reduceMotion || from === to) { el.textContent = to; return; }
  d3.select(el).transition().duration(1200).ease(d3.easeCubicOut).tween('text', () => { const i = d3.interpolateRound(from, to); return t => el.textContent = i(t); });
}

/* ---------------- data feed ---------------- */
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
  S.rootId = root;
  S.depth.clear();
  let maxGen = 0, families = 0;
  const st = root ? [[root, 0]] : [];
  while (st.length) { const [id, g] = st.pop(); S.depth.set(id, g); maxGen = Math.max(maxGen, g); if (childIds(id).length) families++; childIds(id).forEach(c => st.push([c, g + 1])); }

  countUp($('#stat-people'), S.persons.size);
  countUp($('#stat-gens'), maxGen + 1);
  countUp($('#stat-families'), families);
  renderLegend(maxGen);

  if (S.firstRender && root) {
    S.firstRender = false;
    S.expanded = new Set([root, ...childIds(root)]);
    // deep link: #p=<id>
    const m = location.hash.match(/p=([\w-]+)/);
    update(root, true);
    $('#loading').classList.add('done');
    setTimeout(() => (m && S.persons.has(m[1])) ? reveal(m[1]) : focusOn(root, { frac: 0.1, k: innerWidth < 700 ? 0.55 : 0.8 }), 120);
  } else {
    for (const id of [...S.expanded]) if (!S.persons.has(id)) S.expanded.delete(id);
    if (S.selected && !S.persons.has(S.selected)) S.selected = null;
    update(null, true);
    const id = $('#panel').dataset.id;
    if (!$('#panel').hidden && id && S.persons.has(id)) openPanel(id);
    if (S.view === 'list') renderList();
  }
}, err => { console.error(err); $('#loading p').textContent = 'Could not load the family tree. Check your connection and refresh.'; });

applySettings(false);
renderAccount();
function setTopVar() { document.documentElement.style.setProperty('--top', document.querySelector('.topbar').offsetHeight + 'px'); }
setTopVar(); addEventListener('resize', setTopVar);

/* ---------------- PWA: service worker + install ---------------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
let deferredPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; $('#install-btn').hidden = false; });
$('#install-btn').onclick = async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('#install-btn').hidden = true; };
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (isIOS && !standalone && !localStorage.getItem('ft-ios-hint')) {
  setTimeout(() => { toast('Install on iPhone: tap Share, then “Add to Home Screen”'); localStorage.setItem('ft-ios-hint', '1'); }, 4000);
}
