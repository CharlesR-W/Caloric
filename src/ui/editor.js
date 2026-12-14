// Pointer work on the scene: tools, placing, moving, pipe laying, erasing, hand valves.
// All plant changes go through ops.js; the app decides what a change means for the run.
import { SOLID } from '../engine/layout.js';
import * as ops from './ops.js';

/**
 * app: { site, plant, contract, sim, running, finished,
 *        touchLayout(), commit(), changed(), handValve(id) }
 */
export function createEditor(canvas, renderer, app) {
  const st = { tool: null, selected: null, hover: null, ghost: null, pipeDraft: null };
  let drag = null;
  const listeners = [];
  const emit = () => listeners.forEach((f) => f());

  const editable = () => (app.contract.ui.palette || []).length > 0;
  const inSite = (c) => c.x >= 0 && c.y >= 0 && c.x < app.site.w && c.y < app.site.h;
  const same = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
  function cellAt(e) {
    const r = canvas.getBoundingClientRect();
    return renderer.toCell(e.clientX - r.left, e.clientY - r.top);
  }

  function setTool(tool) {
    st.tool = tool && tool !== 'select' ? tool : null;
    st.ghost = null; st.pipeDraft = null; drag = null;
    if (st.tool) st.selected = null;
    emit();
  }
  function select(id) {
    if (st.selected === id) return;
    st.selected = id;
    emit();
  }

  /** Mutate the plant: the first change of a gesture drops any run back to editing. */
  function edit(fn) {
    app.touchLayout();
    const r = fn(app.plant);
    app.changed();
    return r;
  }

  function refreshGhost() {
    st.ghost = null;
    if (!st.hover || !st.tool || drag) return;
    const part = ops.ghostPart(app.plant, st.tool, st.hover);
    if (part) st.ghost = { part, ok: ops.canPlace(app.site, app.plant, part) };
  }

  // --- pipe tool ---------------------------------------------------------
  function pipeTo(target) {
    if (!drag.cur) {
      if (ops.pipeCellKind(app.site, app.plant, target.x, target.y)) { drag.cur = target; st.pipeDraft = [[target.x, target.y]]; }
      return;
    }
    let guard = 64;
    while (!same(drag.cur, target) && guard--) {
      const dx = Math.sign(target.x - drag.cur.x), dy = Math.sign(target.y - drag.cur.y);
      const wide = Math.abs(target.x - drag.cur.x) >= Math.abs(target.y - drag.cur.y);
      const tries = [];
      if (dx && wide) tries.push({ x: drag.cur.x + dx, y: drag.cur.y });
      if (dy) tries.push({ x: drag.cur.x, y: drag.cur.y + dy });
      if (dx && !wide) tries.push({ x: drag.cur.x + dx, y: drag.cur.y });
      let moved = false;
      for (const next of tries) {
        // look before touching the plant, so a blocked step does not end a run
        const probe = ops.linkStep(app.site, ops.clone(app.plant), drag.cur, next);
        if (!probe) continue;
        if (probe.changed) { edit((plant) => ops.linkStep(app.site, plant, drag.cur, next)); drag.dirty = true; }
        drag.cur = next; st.pipeDraft.push([next.x, next.y]);
        moved = true;
        break;
      }
      if (!moved) break;
    }
  }

  // --- erasing -----------------------------------------------------------
  function eraseAt(c, click, pipesOnly) {
    const { plant, site } = app;
    if (plant.pipes[`${c.x},${c.y}`]) {
      if (edit((p) => ops.erasePipe(site, p, c.x, c.y))) drag.dirty = true;
      return;
    }
    if (pipesOnly) return;
    const hit = ops.partAt(plant, c.x, c.y);
    if (!hit || ops.isFixed(plant, hit.id)) return;
    if (SOLID.has(hit.type) && !click) return; // a sweep never takes a boiler with it
    if (edit((p) => ops.removePart(site, p, hit.id))) drag.dirty = true;
  }

  // --- pointer -----------------------------------------------------------
  function down(e) {
    const c = cellAt(e);
    st.hover = inSite(c) ? c : null;
    canvas.setPointerCapture?.(e.pointerId);
    const { plant } = app;
    const hit = ops.partAt(plant, c.x, c.y);
    const hand = app.contract.ui.hand && hit?.type === 'valve' && hit.kind === 'cam';

    if (e.button === 2) {
      if (editable()) { drag = { kind: 'erase', pipesOnly: true, last: c }; eraseAt(c, true, true); }
      return;
    }
    if (e.button !== 0) return;
    if (!editable()) {
      if (hand) app.handValve(hit.id);
      return;
    }
    if (st.tool === 'pipe') {
      drag = { kind: 'pipe', cur: null };
      st.ghost = null; st.pipeDraft = [];
      pipeTo(c);
    } else if (st.tool === 'erase') {
      drag = { kind: 'erase', last: c };
      eraseAt(c, true, false);
    } else if (st.tool) {
      const part = ops.ghostPart(plant, st.tool, c);
      if (part && ops.canPlace(app.site, plant, part)) {
        const tool = st.tool;
        const id = edit((p) => ops.place(app.site, p, part));
        app.commit();
        // big parts are placed once; pipes, valves and instruments keep the tool in hand
        if (SOLID.has(part.type)) { setTool(null); select(id); } else if (tool) refreshGhost();
      } else if (hit?.kind === 'check' && st.tool === 'check' && !ops.isFixed(plant, hit.id)) {
        if (edit((p) => ops.flipCheck(p, hit.id))) app.commit();
      }
    } else if (hit) {
      if (hand && app.running) { app.handValve(hit.id); return; }
      select(hit.id);
      drag = { kind: 'move', id: hit.id, start: c, off: { x: c.x - hit.x, y: c.y - hit.y }, moved: false, fixed: ops.isFixed(plant, hit.id) };
    } else {
      select(null);
    }
    emit();
  }

  function move(e) {
    const c = cellAt(e);
    const hover = inSite(c) ? c : null;
    if (same(hover, st.hover) && (hover || !st.hover)) return;
    st.hover = hover;
    if (drag?.kind === 'pipe') pipeTo(c);
    else if (drag?.kind === 'erase') { if (!same(c, drag.last)) { drag.last = c; eraseAt(c, false, drag.pipesOnly); } }
    else if (drag?.kind === 'move' && !drag.fixed) {
      const part = ops.partById(app.plant, drag.id);
      if (part) {
        if (!same(c, drag.start)) drag.moved = true;
        const g = { ...part, x: c.x - drag.off.x, y: c.y - drag.off.y };
        st.ghost = drag.moved ? { part: g, ok: ops.canPlace(app.site, app.plant, g) } : null;
      }
    } else refreshGhost();
    cursor();
    emit();
  }

  function up() {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind === 'move') {
      const g = st.ghost;
      st.ghost = null;
      if (d.moved && g?.ok) {
        edit((p) => ops.movePart(app.site, p, d.id, g.part.x, g.part.y));
        app.commit();
      } else if (!d.moved && !d.fixed && ops.partById(app.plant, d.id)?.kind === 'check') {
        if (edit((p) => ops.flipCheck(p, d.id))) app.commit();
      }
    } else if (d.dirty) app.commit();
    st.pipeDraft = null;
    refreshGhost();
    emit();
  }

  function cursor() {
    let cur = 'default';
    if (st.tool) cur = 'crosshair';
    else if (st.hover) {
      const hit = ops.partAt(app.plant, st.hover.x, st.hover.y);
      const hand = app.contract.ui.hand && hit?.kind === 'cam';
      if (hit && (hand || editable())) cur = hand || ops.isFixed(app.plant, hit.id) ? 'pointer' : 'grab';
    }
    canvas.style.cursor = cur;
  }

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { if (!drag) { st.hover = null; st.ghost = null; emit(); } });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    state: st,
    onChange(f) { listeners.push(f); },
    setTool,
    select,
    /** Forget everything (a new contract, or the plant was replaced). */
    reset() { drag = null; Object.assign(st, { tool: null, selected: null, ghost: null, pipeDraft: null }); emit(); },
    /** After the plant changed under us: drop a selection that no longer exists. */
    sync() {
      if (st.selected && !ops.partById(app.plant, st.selected)) st.selected = null;
      refreshGhost();
    },
    deleteSelected() {
      const id = st.selected;
      if (!id || !editable() || ops.isFixed(app.plant, id)) return;
      if (edit((p) => ops.removePart(app.site, p, id))) app.commit();
      emit();
    },
  };
}
