// App shell: boot, contract switching, the edit/run modes and the frame loop.
import { CONTRACTS } from '../contracts/ch1.js';
import { validate } from '../engine/layout.js';
import { THEME } from './theme.js';
import { createRenderer } from './draw/index.js';
import { loadCreateSim } from './sim-adapter.js';
import { createStore } from './store.js';
import { createEditor } from './editor.js';
import { createPalette } from './palette.js';
import { createPopover } from './popover.js';
import { createDrum } from './drum.js';
import { createTransport, SPEEDS } from './transport.js';
import * as ops from './ops.js';

const $ = (s) => document.querySelector(s);

// theme.js is the one palette; CSS reads it through variables
for (const [k, v] of Object.entries(THEME)) {
  if (typeof v === 'string') document.documentElement.style.setProperty(`--${k}`, v);
}
for (const [k, v] of Object.entries(THEME.tracks)) document.documentElement.style.setProperty(`--track-${k}`, v);

const canvas = $('#scene');
const renderer = createRenderer(canvas);
const store = createStore();
const createSim = await loadCreateSim();

const app = {
  index: 0, contract: null, site: null, plant: null,
  sim: null, snap: null, paused: false, speed: 1,
  view: { cell: 40, ox: 0, oy: 0 },
  hand: {}, hinted: false, simProblems: [], problems: [],
  get running() { return !!this.sim; },
  get finished() { return !!this.snap && this.snap.status !== 'running'; },

  // --- run ---------------------------------------------------------------
  play() {
    if (!app.sim || app.finished) compile();
    else app.paused = !app.paused;
  },
  reset() {
    app.sim = null; app.snap = null; app.paused = false; app.hand = {};
    drum.clearTrace();
  },
  setSpeed(n) { app.speed = n; },
  next() { if (app.index < CONTRACTS.length - 1) loadContract(app.index + 1); },
  /** A cam valve was clicked in a hand-worked contract: the first click starts the run. */
  handValve(id) {
    if (app.finished) return;
    if (!app.sim) compile();
    if (!app.sim) return;
    app.hinted = true; app.paused = false;
    app.hand[id] = app.hand[id] ? 0 : 1;
    app.sim.setValve(id, app.hand[id]);
  },

  // --- edits -------------------------------------------------------------
  /** Called before anything that changes how the plant compiles. */
  touchLayout() {
    if (app.sim) app.reset();
    app.simProblems = [];
  },
  /** The plant object was mutated. */
  changed() {
    app.problems = validate(app.site, app.plant);
    editor.sync();
    refresh();
  },
  /** End of a gesture: one undo step, saved. */
  commit() {
    const s = JSON.stringify(app.plant);
    if (s === hist.at) return;
    hist.past.push(hist.at);
    if (hist.past.length > 300) hist.past.shift();
    hist.future = [];
    hist.at = s;
    store.save(app.contract, JSON.parse(s));
    refresh();
  },
  undo() { if (hist.past.length) { hist.future.push(hist.at); restore(hist.past.pop()); } },
  redo() { if (hist.future.length) { hist.past.push(hist.at); restore(hist.future.pop()); } },
  drumEdited(final) {
    app.sim?.setDrum(ops.clone(app.plant.drum));
    if (final) app.commit();
  },
  setStoker(id, v, final) {
    const f = ops.partById(app.plant, id);
    if (!f) return;
    f.stoker = v;
    app.sim?.setStoker(id, v);
    if (final) app.commit();
  },
  setOpening(id, v, final) {
    const p = ops.partById(app.plant, id);
    if (!p) return;
    app.touchLayout();
    p.open = v;
    if (final) app.commit();
  },
  setTrack(id, track) {
    app.touchLayout();
    if (ops.setTrack(app.plant, id, track)) { app.changed(); app.commit(); }
  },
  setTool(tool) { editor.setTool(tool); },
  deleteSelected() { editor.deleteSelected(); },
  startOver() {
    app.touchLayout();
    app.plant = app.contract.start();
    editor.reset();
    app.changed();
    app.commit();
  },
};

const hist = { past: [], future: [], at: '' };

function restore(s) {
  const before = ops.layoutKey(app.plant);
  app.plant = JSON.parse(s);
  hist.at = s;
  store.save(app.contract, JSON.parse(s));
  if (ops.layoutKey(app.plant) !== before) app.touchLayout();
  else if (app.sim) {
    app.sim.setDrum(ops.clone(app.plant.drum));
    for (const p of app.plant.parts) if (p.type === 'furnace') app.sim.setStoker(p.id, p.stoker);
  }
  app.changed();
}

function compile() {
  try {
    const sim = createSim(app.site, ops.clone(app.plant), { trial: app.contract.trial || null });
    app.snap = sim.snapshot();
    app.sim = sim;
    app.simProblems = sim.problems || [];
    app.paused = false; app.hand = {};
    drum.clearTrace();
  } catch (err) {
    console.error('simulator failed to start', err);
    app.reset();
  }
}

const editor = createEditor(canvas, renderer, app);
const palette = createPalette($('#palette'), renderer, app);
const popover = createPopover($('#popover'), app);
const drum = createDrum($('#drum'), app);
const transport = createTransport($('#bar'), app);
editor.onChange(refresh);

// --- top strip -------------------------------------------------------------
const tabs = $('#tabs'), brief = $('#brief'), over = $('#over');
tabs.innerHTML = CONTRACTS.map((c, i) =>
  `<button type="button" class="tab" data-i="${i}"><b>${i + 1}</b><span>${c.title}</span><i>✓</i></button>`).join('');
tabs.addEventListener('click', (e) => {
  const b = e.target.closest('.tab');
  if (b) { loadContract(Number(b.dataset.i)); b.blur(); }
});
over.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act === 'yes') app.startOver();
  over.classList.toggle('ask', b.dataset.act === 'ask');
  b.blur();
});

function refresh() {
  const st = editor.state;
  palette.update({ tool: st.tool, canUndo: hist.past.length > 0, canRedo: hist.future.length > 0 });
  popover.show(st.selected, { hide: !!st.ghost });
  tabs.querySelectorAll('.tab').forEach((b, i) => {
    b.classList.toggle('on', i === app.index);
    b.classList.toggle('passed', store.passed(CONTRACTS[i].id));
  });
}

function fit() {
  const v = renderer.fit(app.site);
  if (v && Number.isFinite(v.cell)) app.view = v;
  else {
    // a renderer that keeps its view to itself: recover it from toCell
    const edge = (axis) => {
      const at = (p) => (axis === 'x' ? renderer.toCell(p, 0).x : renderer.toCell(0, p).y);
      const size = axis === 'x' ? canvas.clientWidth : canvas.clientHeight;
      let first = null, last = null;
      for (let p = 1; p < size; p++) if (at(p) !== at(p - 1)) { first ??= [p, at(p)]; last = [p, at(p)]; }
      const cell = first && last[1] !== first[1] ? (last[0] - first[0]) / (last[1] - first[1]) : 40;
      return [cell, first ? first[0] - first[1] * cell : 0];
    };
    const [cell, ox] = edge('x'), [, oy] = edge('y');
    app.view = { cell, ox, oy };
  }
  refresh();
}

function loadContract(i) {
  app.reset();
  app.index = i;
  app.contract = CONTRACTS[i];
  app.site = app.contract.site;
  app.plant = store.plantFor(app.contract);
  app.hinted = false; app.simProblems = [];
  hist.past = []; hist.future = []; hist.at = JSON.stringify(app.plant);
  store.setCurrent(app.contract.id);
  const ui = app.contract.ui;
  brief.textContent = app.contract.brief;
  document.title = `Caloric: ${app.contract.title.toLowerCase()}`;
  palette.build(ui.palette || []);
  $('#drum').hidden = !ui.drum;
  over.hidden = !(ui.drum || (ui.palette || []).length);
  over.classList.remove('ask');
  editor.reset();
  fit();
  app.changed();
}

// --- keys ------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); app.redo(); return; }
  if (mod || e.altKey) return;
  if (k === ' ') { e.preventDefault(); app.play(); }
  else if (k >= '1' && k <= '4') app.setSpeed(SPEEDS[Number(k) - 1]);
  else if (k === 'Escape') { editor.setTool(null); editor.select(null); over.classList.remove('ask'); }
  else if (k === 'Delete' || k === 'Backspace') { if (e.target.tagName !== 'INPUT') app.deleteSelected(); }
});

new ResizeObserver(fit).observe($('#stage'));

// --- frame loop ------------------------------------------------------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (app.sim && !app.paused && !app.finished) {
    try {
      let left = dt * app.speed;
      const t0 = performance.now();
      while (left > 1e-6) {
        const h = Math.min(left, 0.05);
        app.sim.advance(h);
        left -= h;
        if (performance.now() - t0 > 10) break;
      }
      app.snap = app.sim.snapshot();
      drum.record(app.snap);
      if (app.snap.status === 'pass' && !store.passed(app.contract.id)) { store.setPassed(app.contract.id); refresh(); }
    } catch (err) {
      console.error('simulator failed', err);
      app.reset();
    }
  }
  const st = editor.state;
  renderer.draw({
    site: app.site, plant: app.plant, snap: app.snap, time: now / 1000,
    ui: {
      hover: st.hover, selected: st.selected, ghost: st.ghost, pipeDraft: st.pipeDraft,
      problems: app.simProblems.length ? [...app.problems, ...app.simProblems] : app.problems,
      hint: !app.hinted ? app.contract.hint || null : null,
      trial: app.contract.trial || null, tool: st.tool, running: app.running,
    },
  });
  drum.draw();
  const trial = app.contract.trial;
  transport.update({
    running: app.running, paused: app.paused, finished: app.finished, speed: app.speed,
    progress: app.snap && trial ? app.snap.t / trial.duration : 0,
    status: app.snap?.status, fault: app.snap?.faults?.[0]?.kind,
    canNext: app.index < CONTRACTS.length - 1, mock: !!createSim.mock,
  });
}

const fromHash = Number(location.hash.slice(1)) - 1;
const saved = CONTRACTS.findIndex((c) => c.id === store.current);
loadContract(CONTRACTS[fromHash] ? fromHash : Math.max(0, saved));
requestAnimationFrame(frame);

// for scripts/ui-check.mjs and the console
window.caloric = {
  app, editor, store, ops,
  /** Centre of a cell in page pixels. */
  cellPoint(x, y) {
    const r = canvas.getBoundingClientRect(), v = app.view;
    return { x: r.left + v.ox + (x + 0.5) * v.cell, y: r.top + v.oy + (y + 0.5) * v.cell };
  },
  slotPoint: (letter, slot) => drum.slotPoint(letter, slot),
};
