// Canvas renderer: a side elevation of the site, drawn like a sectional engraving that is alive.
// API (docs/MVP.md §5): createRenderer(canvas) -> { fit(site), toCell(px, py), draw({ site, plant, snap, time, ui }), icon(canvas, tool) }.
// `ui` may also carry `hand: true` (cam valves are worked by clicking) and `grid: bool` (default: shown while snap is null).
import { THEME } from '../theme.js';
import { key, DIRS } from '../../engine/layout.js';
import { clamp, frac, rgba, TAU } from './util.js';
import { buildModel, restState } from './model.js';
import { drawEarth, drawGrid, drawGroundLine, drawLeat, drawMine, drawPillar, drawBeam, drawCoal, coalSide } from './site.js';
import { drawPart, drawSmoke } from './parts.js';
import { drawPipes, drawValve, drawOutlets } from './pipes.js';
import { drawThermo, drawGauge } from './instruments.js';
import { drawOverlays } from './overlays.js';
import { drawIcon } from './icons.js';

const ORDER = { furnace: 0, boiler: 1, tank: 2, cylinder: 3 };

export function createRenderer(canvas) {
  const g = canvas.getContext('2d');
  let v = { cell: 40, ox: 0, oy: 0 }, W = canvas.clientWidth || canvas.width, H = canvas.clientHeight || canvas.height, dpr = 1;
  const store = { last: null, phases: new Map(), launder: 0 };

  function context(site, plant, snap, time, ui) {
    const c = v.cell;
    const dt = store.last == null ? 0 : clamp(time - store.last, 0, 0.1);
    store.last = time;
    return {
      g, c, px: 1 / c, lw: Math.max(1.1, c / 42) / c, font: THEME.sans, time, dt, site, plant, snap, ui, st: store,
      view: { x0: -v.ox / c, y0: -v.oy / c, x1: (W - v.ox) / c, y1: (H - v.oy) / c },
    };
  }

  return {
    /** Fit the site into the canvas; returns { cell, ox, oy } in CSS px. */
    fit(site) {
      W = canvas.clientWidth; H = canvas.clientHeight; dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      const cell = Math.max(8, Math.floor(Math.min(W / site.w, H / site.h)));
      v = { cell, ox: Math.round((W - cell * site.w) / 2), oy: Math.round((H - cell * site.h) / 2) };
      return v;
    },

    /** CSS px -> cell {x, y} (may be outside the site). */
    toCell(px, py) { return { x: Math.floor((px - v.ox) / v.cell), y: Math.floor((py - v.oy) / v.cell) }; },

    /** Draw one frame. snap may be null (editing: the plant at rest). time is wall seconds. */
    draw({ site, plant, snap = null, time = 0, ui }) {
      ui = ui || {};
      plant = plant || { parts: [], pipes: {} };
      const R = context(site, plant, snap, time, ui);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalAlpha = 1; g.setLineDash([]);
      g.fillStyle = THEME.paper; g.fillRect(0, 0, W, H);
      g.translate(v.ox, v.oy); g.scale(v.cell, v.cell);
      const M = (R.model = buildModel(R));

      drawEarth(R);
      if (ui.grid ?? !snap) drawGrid(R);
      drawLeat(R);
      drawMine(R);
      drawGroundLine(R);
      const furnaces = plant.parts.filter((p) => p.type === 'furnace').map((p) => [p, coalSide(R, p)]);
      for (const [f, side] of furnaces) drawCoal(R, f, side);
      drawPillar(R);

      const solids = plant.parts.filter((p) => p.type in ORDER).sort((a, b) => ORDER[a.type] - ORDER[b.type]);
      for (const p of solids) drawPart(R, p, M.state(p));
      drawPipes(R);
      drawLeat(R, true);
      for (const p of plant.parts) {
        if (p.type !== 'valve') continue;
        const cell = M.cells.get(key(p.x, p.y));
        if (cell) drawValve(R, cell, p, M.state(p));
      }
      drawOutlets(R);
      for (const [f, side] of furnaces) drawSmoke(R, f, M.state(f), -side);
      drawBeam(R);
      for (const p of plant.parts) {
        if (p.type === 'thermo') drawThermo(R, p, M.state(p));
        else if (p.type === 'gauge') drawGauge(R, p, M.state(p));
      }
      for (const f of snap?.faults || []) {
        if (f.x == null) continue;
        const a = frac(time * 0.8);
        g.strokeStyle = rgba(THEME.fail, 0.9 * (1 - a)); g.lineWidth = R.lw * 2.5;
        g.beginPath(); g.arc(f.x + 0.5, f.y + 0.5, 0.5 + 0.5 * a, 0, TAU); g.stroke();
      }
      drawOverlays(R, (gp) => {
        const s = restState(site, plant, gp);
        if (gp.type in ORDER) drawPart(R, gp, s);
        else if (gp.type === 'thermo') drawThermo(R, gp, s);
        else if (gp.type === 'gauge') drawGauge(R, gp, s);
        else if (gp.type === 'valve') {
          const cell = M.cells.get(key(gp.x, gp.y)) || { x: gp.x, y: gp.y, legs: [{ d: DIRS[3], depth: 0 }, { d: DIRS[1], depth: 0 }] };
          drawValve(R, cell, gp, { ...s, open: gp.kind === 'check' ? 0.4 : 1 });
        }
      });
    },

    /** Draw a palette icon for a tool name into a small canvas. */
    icon(target, tool) { drawIcon(target, tool); },
  };
}
