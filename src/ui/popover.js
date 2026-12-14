// The small card beside a selected part: coal rate for a furnace, track and opening
// for a cam valve, delete for anything the player placed.
import { THEME } from './theme.js';
import { ICON } from './icons.js';
import { footprint } from '../engine/layout.js';
import { TRACKS, isFixed, partById } from './ops.js';

/**
 * app: { plant, view, setStoker(id, v, final), setOpening(id, v, final), setTrack(id, t), deleteSelected() }
 */
export function createPopover(root, app) {
  let shownFor = null;

  root.addEventListener('pointerdown', (e) => e.stopPropagation());
  root.addEventListener('input', (e) => apply(e.target, false));
  root.addEventListener('change', (e) => apply(e.target, true));
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.track != null) app.setTrack(shownFor, b.dataset.track || null);
    else if (b.dataset.act === 'delete') app.deleteSelected();
    b.blur();
  });

  function apply(input, final) {
    if (input.type !== 'range' || !shownFor) return;
    const v = Number(input.value);
    if (input.name === 'stoker') app.setStoker(shownFor, v, final);
    if (input.name === 'open') app.setOpening(shownFor, v / 100, final);
    if (final) input.blur();
    labels();
  }

  function labels() {
    const part = partById(app.plant, shownFor);
    if (!part) return;
    const s = root.querySelector('[data-out=stoker]');
    if (s) s.textContent = `${Math.round(part.stoker)} kg/h`;
    const o = root.querySelector('[data-out=open]');
    if (o) o.textContent = `${Math.round((part.open ?? 1) * 100)}%`;
    for (const b of root.querySelectorAll('[data-track]')) b.classList.toggle('on', (part.track || '') === b.dataset.track);
  }

  function build(part) {
    const fixed = isFixed(app.plant, part.id);
    let html = '';
    if (part.type === 'furnace') {
      html += `<label class="row"><span>coal</span><input type="range" name="stoker" min="0" max="300" step="10" value="${part.stoker ?? 0}"><output data-out="stoker"></output></label>`;
    }
    if (part.type === 'valve' && part.kind === 'cam') {
      html += `<div class="tracks">${TRACKS.map((t) => `<button type="button" data-track="${t}" style="--c:${THEME.tracks[t]}">${t}</button>`).join('')}<button type="button" data-track="" class="none">none</button></div>`;
      html += `<label class="row"><span>opening</span><input type="range" name="open" min="0" max="100" step="5" value="${Math.round((part.open ?? 1) * 100)}"><output data-out="open"></output></label>`;
    }
    if (!fixed) html += `<button type="button" class="btn del" data-act="delete">${ICON.trash}<span>delete</span></button>`;
    root.innerHTML = html;
    return html !== '';
  }

  /** Show for a part id (or hide with null). Rebuilds only when the part changes. */
  function show(id, { hide = false } = {}) {
    const part = id ? partById(app.plant, id) : null;
    if (!part) { shownFor = null; root.dataset.sig = ''; root.hidden = true; return; }
    const sig = `${part.id}|${part.type}|${part.kind || ''}|${isFixed(app.plant, part.id)}`;
    if (root.dataset.sig !== sig) { root.dataset.sig = sig; build(part); }
    shownFor = part.id;
    if (hide || !root.innerHTML) { root.hidden = true; return; }
    labels();
    root.hidden = false;
    // beside the part, on whichever side has room
    const v = app.view, [w, h] = footprint(part);
    const stage = root.parentElement.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    let left = v.ox + (part.x + w) * v.cell + 10;
    if (left + box.width > stage.width - 6) left = v.ox + part.x * v.cell - box.width - 10;
    let top = v.oy + (part.y + h / 2) * v.cell - box.height / 2;
    top = Math.max(6, Math.min(stage.height - box.height - 6, top));
    root.style.left = `${Math.max(6, left)}px`;
    root.style.top = `${top}px`;
  }

  return { show };
}
