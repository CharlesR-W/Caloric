// The timing drum: one painted row per track in use, a period stepper, the sweeping
// cursor, and above the rows a trace of piston height against drum phase.
import { THEME } from './theme.js';
import { tracksInUse } from './ops.js';

const GUTTER = 54, STRIP = 30, GAP = 6, ROWS = 84, PAD = 4;
const PERIOD = [3, 20];

/** app: { plant, snap, drumEdited(final) } */
export function createDrum(root, app) {
  root.innerHTML = `
    <canvas class="drum-grid"></canvas>
    <div class="period">
      <button type="button" data-step="-1" aria-label="shorter turn">−</button>
      <output></output>
      <button type="button" data-step="1" aria-label="longer turn">+</button>
      <small>per turn</small>
    </div>`;
  const canvas = root.querySelector('canvas');
  const out = root.querySelector('output');
  const ctx = canvas.getContext('2d');
  canvas.style.height = `${STRIP + GAP + ROWS + 2 * PAD}px`;
  let W = 0, H = 0;
  let traces = {}; // cylinder id -> [{ t, ph, x }]
  let paint = null;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function geom() {
    const letters = tracksInUse(app.plant);
    const slots = app.plant.drum.slots;
    const n = Math.max(letters.length, 1);
    const rowH = Math.min(24, ROWS / n);
    const x0 = GUTTER, w = W - GUTTER - 1;
    const top = PAD + STRIP + GAP;
    return { letters, slots, rowH, x0, w, sw: w / slots, top };
  }

  /** Centre of a slot in page pixels (for tests and nothing else). */
  function slotPoint(letter, slot) {
    const g = geom(), r = canvas.getBoundingClientRect();
    const row = g.letters.indexOf(letter);
    return { x: r.left + g.x0 + (slot + 0.5) * g.sw, y: r.top + g.top + (row + 0.5) * g.rowH };
  }

  function hit(e) {
    const g = geom(), r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const row = Math.floor((y - g.top) / g.rowH);
    const slot = Math.floor((x - g.x0) / g.sw);
    return { letter: g.letters[row] || null, slot: Math.max(0, Math.min(g.slots - 1, slot)), inside: x >= g.x0 };
  }

  function setSlot(letter, slot, value) {
    const d = app.plant.drum;
    const s = d.tracks[letter] || '0'.repeat(d.slots);
    if (s[slot] === value) return;
    d.tracks[letter] = s.slice(0, slot) + value + s.slice(slot + 1);
    paint.dirty = true;
    app.drumEdited(false);
  }

  canvas.addEventListener('pointerdown', (e) => {
    const h = hit(e);
    if (e.button !== 0 || !h.letter || !h.inside) return;
    canvas.setPointerCapture?.(e.pointerId);
    const cur = (app.plant.drum.tracks[h.letter] || '')[h.slot] === '1';
    paint = { letter: h.letter, value: cur ? '0' : '1', last: h.slot, dirty: false };
    setSlot(h.letter, h.slot, paint.value);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!paint) return;
    const { slot } = hit(e);
    for (let s = Math.min(paint.last, slot); s <= Math.max(paint.last, slot); s++) setSlot(paint.letter, s, paint.value);
    paint.last = slot;
  });
  const end = () => { if (paint?.dirty) app.drumEdited(true); paint = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  root.querySelector('.period').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = app.plant.drum;
    const p = Math.max(PERIOD[0], Math.min(PERIOD[1], d.period + Number(b.dataset.step)));
    if (p === d.period) return;
    d.period = p;
    app.drumEdited(true);
  });

  /** Remember the piston heights of this snapshot for the trace. */
  function record(snap) {
    const period = app.plant.drum.period;
    for (const p of app.plant.parts) {
      if (p.type !== 'cylinder') continue;
      const s = snap.parts?.[p.id];
      if (!s || !s.linked) continue;
      const list = (traces[p.id] ||= []);
      list.push({ t: snap.t, ph: snap.drumPhase, x: s.x });
      while (list.length && list[0].t < snap.t - period) list.shift();
    }
  }

  function draw() {
    if (root.hidden) return;
    if (canvas.clientWidth !== W || canvas.clientHeight !== H) resize();
    const g = geom(), d = app.plant.drum, snap = app.snap;
    out.textContent = `${d.period} s`;
    ctx.clearRect(0, 0, W, H);

    // piston trace
    ctx.fillStyle = THEME.interior;
    ctx.fillRect(g.x0, PAD, g.w, STRIP);
    ctx.strokeStyle = THEME.rule; ctx.lineWidth = 1;
    ctx.strokeRect(g.x0 + 0.5, PAD + 0.5, g.w - 1, STRIP - 1);
    ctx.fillStyle = THEME.inkSoft; ctx.font = `11px ${THEME.sans}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText('piston', g.x0 - 8, PAD + STRIP / 2);
    ctx.strokeStyle = THEME.ink; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    for (const list of Object.values(traces)) {
      ctx.beginPath();
      let prev = null;
      for (const s of list) {
        const px = g.x0 + s.ph * g.w, py = PAD + 3 + (1 - s.x) * (STRIP - 6);
        if (!prev || s.ph < prev.ph) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        prev = s;
      }
      ctx.stroke();
    }

    // rows
    ctx.textAlign = 'center';
    if (!g.letters.length) {
      ctx.strokeStyle = THEME.rule; ctx.setLineDash([3, 4]);
      for (let r = 0; r < 2; r++) ctx.strokeRect(g.x0 + 0.5, g.top + r * 24 + 2.5, g.w - 1, 19);
      ctx.setLineDash([]);
    }
    g.letters.forEach((letter, r) => {
      const y = g.top + r * g.rowH, h = g.rowH - 3, colour = THEME.tracks[letter];
      const s = d.tracks[letter] || '';
      ctx.fillStyle = colour;
      const chip = Math.min(18, h);
      ctx.fillRect(g.x0 - 8 - chip, y + (h - chip) / 2, chip, chip);
      ctx.fillStyle = THEME.paper; ctx.font = `bold ${Math.min(12, chip - 2)}px ${THEME.sans}`;
      ctx.fillText(letter, g.x0 - 8 - chip / 2, y + h / 2 + 0.5);
      for (let i = 0; i < g.slots; i++) {
        const x = g.x0 + i * g.sw;
        if (s[i] === '1') { ctx.fillStyle = colour; ctx.fillRect(x, y, g.sw, h); }
        else { ctx.fillStyle = THEME.paper; ctx.fillRect(x + 0.5, y + 0.5, g.sw - 1, h - 1); }
      }
      ctx.strokeStyle = THEME.rule; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= g.slots; i++) {
        const x = Math.round(g.x0 + i * g.sw) + 0.5;
        ctx.moveTo(x, y + (i % 6 ? h * 0.55 : 0)); ctx.lineTo(x, y + h);
      }
      ctx.rect(g.x0 + 0.5, y + 0.5, g.w - 1, h - 1);
      ctx.stroke();
    });

    // cursor
    if (snap) {
      const x = Math.round(g.x0 + snap.drumPhase * g.w) + 0.5;
      const bottom = g.top + Math.max(g.letters.length, 1) * g.rowH - 3;
      ctx.strokeStyle = THEME.ink; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, PAD); ctx.lineTo(x, bottom + 2); ctx.stroke();
    }
  }

  return { draw, record, slotPoint, clearTrace() { traces = {}; } };
}
