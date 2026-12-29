/* Touch and motion layer shared by the four family tree apps: ink ripple, swipe-to-close sheets, tap outside to close. */
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = s => document.querySelector(s);
const TAP = '.btn,.mact,.mround,.mfab,.nav-btn,.t-btn,.z-btn,.tbtn,.toggle,button.kpi,.qa,.kid,.m-x,.tabs button,.seg button,.ptabs button,.user-chip,.menu button';

/* ink spreads from the finger; it sits first inside the button so nothing that reads the label is disturbed */
if (!calm) document.addEventListener('pointerdown', e => {
  const b = e.target.closest?.(TAP); if (!b || b.disabled || e.button) return;
  const r = b.getBoundingClientRect(), d = 2 * Math.hypot(Math.max(e.clientX - r.left, r.right - e.clientX), Math.max(e.clientY - r.top, r.bottom - e.clientY));
  const w = document.createElement('span'); w.className = 'rip'; w.setAttribute('aria-hidden', 'true');
  w.innerHTML = `<i style="width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px"></i>`;
  b.prepend(w); setTimeout(() => w.remove(), 650);
}, { passive: true });

/* a click that both starts and ends outside the window closes it (not the second half of a double tap that opened it) */
function outside(dlg, close) {
  let down = false, since = 0;
  new MutationObserver(() => { if (dlg.open) since = performance.now(); }).observe(dlg, { attributes: true, attributeFilter: ['open'] });
  const out = e => { const r = dlg.getBoundingClientRect(); return e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
  dlg.addEventListener('pointerdown', e => { down = out(e); });
  dlg.addEventListener('click', e => { if (down && out(e) && performance.now() - since > 350) close(); down = false; });
}
/* phones: pull the sheet down to close it; it follows the finger. A half-height sheet beside the tree can also be pulled up */
function swipe(dlg, scroller, close, grow) {
  const half = () => grow && dlg.classList.contains('sheet') && !dlg.classList.contains('tall');
  let y0 = null, x0 = 0, dy = 0, t0 = 0, on = false;
  const reset = () => { dlg.style.transform = ''; dlg.style.transition = ''; y0 = null; dy = 0; on = false; };
  dlg.addEventListener('touchstart', e => { reset(); if ((innerWidth > 700 && !dlg.classList.contains('sheet')) || dlg.classList.contains('side') || e.touches.length > 1 || scroller().scrollTop > 0 || e.target.closest('input,textarea,select')) return; y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = performance.now(); }, { passive: true });
  dlg.addEventListener('touchmove', e => {
    if (y0 === null) return; dy = e.touches[0].clientY - y0;
    if (half() && dy < 0) { if (dy < -8 && Math.abs(e.touches[0].clientX - x0) < -dy && e.cancelable) e.preventDefault(); return; }
    if (!on) { if (dy < 8 || Math.abs(e.touches[0].clientX - x0) > dy) { if (dy < -4 || Math.abs(e.touches[0].clientX - x0) > 12) y0 = null; return; } on = true; }
    if (e.cancelable) e.preventDefault(); dlg.style.transition = 'none'; dlg.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });
  const end = () => { if (y0 === null) return; if (half() && dy < -36) { reset(); grow(true); return; } const go = on && (dy > 120 || (dy > 40 && dy / (performance.now() - t0) > .6)); if (go && dlg.classList.contains('tall')) { reset(); grow(false); } else if (go) { close(); y0 = null; on = false; } else { dlg.style.transition = 'transform .25s cubic-bezier(.2,.9,.3,1)'; dlg.style.transform = ''; y0 = null; on = false; } };
  dlg.addEventListener('touchend', end); dlg.addEventListener('touchcancel', reset); dlg.addEventListener('close', reset);
}
const panel = $('#panel'), dialog = $('#dialog'), form = $('#dialog-form');
const closePerson = () => $('#panel-close').click();
outside(panel, closePerson); const tall = on => { panel.classList.toggle('tall', on); const g = $('#panel-grip'); g.setAttribute('aria-expanded', String(on)); g.setAttribute('aria-label', on ? 'Show less, and more of the tree' : 'Show more of this person'); };
swipe(panel, () => $('#panel-body'), closePerson, tall);
/* a card floating beside the tree can be flicked off to the right on a touch screen */
{
  let x0 = null, y0 = 0, on = false;
  const back = () => { panel.style.transform = ''; panel.style.transition = ''; x0 = null; on = false; };
  panel.addEventListener('touchstart', e => { x0 = null; if (!panel.classList.contains('side') || e.touches.length > 1 || e.target.closest('input,textarea,select')) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; on = false; }, { passive: true });
  panel.addEventListener('touchmove', e => {
    if (x0 === null) return; const dx = e.touches[0].clientX - x0, dy = Math.abs(e.touches[0].clientY - y0);
    if (!on) { if (dy > 12 || dx < -12) { x0 = null; return; } if (dx < 14 || dx < dy * 1.5) return; on = true; panel.style.animation = 'none'; panel.style.transition = 'none'; }
    if (e.cancelable) e.preventDefault(); panel.style.transform = `translateX(${Math.max(0, dx)}px)`; panel.dataset.dx = dx;
  }, { passive: false });
  panel.addEventListener('touchend', () => { if (!on) return; if (+panel.dataset.dx > 90) { panel.style.animation = ''; x0 = null; on = false; closePerson(); } else { panel.style.transition = 'transform .25s cubic-bezier(.2,.9,.3,1)'; panel.style.transform = ''; x0 = null; on = false; } });
  panel.addEventListener('touchcancel', back);
}
$('#panel-grip').onclick = () => { if (panel.classList.contains('sheet')) tall(!panel.classList.contains('tall')); };
panel.addEventListener('close', () => tall(false));

/* forms: the same, but never throw away something already typed */
let dirty = false;
new MutationObserver(() => { if (dialog.open) dirty = false; }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
dialog.addEventListener('input', () => { dirty = true; });
const closeForm = () => {
  if (!dirty) return dialog.close();
  dialog.classList.remove('nudge'); void dialog.offsetWidth; dialog.classList.add('nudge');
};
$('#dialog-x').onclick = () => dialog.close();
outside(dialog, closeForm); swipe(dialog, () => dialog, closeForm);

const q = $('#q'), small = matchMedia('(max-width: 520px)'), hint = q.placeholder, fit = () => { q.placeholder = small.matches ? 'Type a name' : hint; };
small.addEventListener('change', fit); fit();
