// Editing overlays: hover, selection, ghost, pipe draft, problems, hint.
import { THEME } from '../theme.js';
import { footprint, cellsOf } from '../../engine/layout.js';
import { TAU, frac, rgba, hatch } from './util.js';

function box(part) { const [w, h] = footprint(part); return [part.x, part.y, w, h]; }

export function drawHint(R, part) {
  const { g, lw, time: t } = R;
  const [x, y, w, h] = box(part);
  const cx = x + w / 2, cy = y + h / 2, r0 = Math.hypot(w, h) / 2 + 0.12;
  const col = (part.track && THEME.tracks[part.track]) || THEME.fire;
  for (let i = 0; i < 2; i++) {
    const a = frac(t * 0.55 + i * 0.5);
    g.strokeStyle = rgba(col, 0.75 * (1 - a) * Math.min(1, a * 6)); g.lineWidth = lw * (3.2 - 1.8 * a);
    g.beginPath(); g.arc(cx, cy, r0 + 0.5 * a, 0, TAU); g.stroke();
  }
}

export function drawOverlays(R, drawGhost) {
  const { g, ui, plant, site, lw, px, time: t } = R;
  for (const pr of ui.problems || []) {
    const cells = pr.cells || [];
    if (!cells.length) continue;
    const path = new Path2D();
    for (const [x, y] of cells) path.rect(x, y, 1, 1);
    g.save(); g.clip(path);
    g.fillStyle = rgba(THEME.fail, 0.1); g.fill(path);
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs) + 1, y1 = Math.max(...ys) + 1;
    g.strokeStyle = rgba(THEME.fail, 0.55); g.lineWidth = lw * 1.2;
    hatch(g, x0, y0, x1 - x0, y1 - y0, 0.2);
    g.restore();
    g.strokeStyle = THEME.fail; g.lineWidth = lw * 1.6;
    g.strokeRect(x0 + 0.02, y0 + 0.02, x1 - x0 - 0.04, y1 - y0 - 0.04);
    if (pr.kind === 'not-under-beam' && site.beam) {
      // point at the beam it should hang from
      const cx = (x0 + x1) / 2, by = site.beam.y + 0.9, bx = site.beam.x + 0.5 + Math.sign(cx - site.beam.x - 0.5 || -1) * Math.min(site.beam.reach, 3);
      g.setLineDash([0.12, 0.1]); g.lineDashOffset = -t * 0.3;
      g.beginPath(); g.moveTo(cx, y0 - 0.1); g.quadraticCurveTo(cx, by, bx, by); g.stroke();
      g.setLineDash([]);
    }
  }
  if (ui.hover) {
    g.fillStyle = rgba(THEME.sepia, 0.14); g.strokeStyle = rgba(THEME.sepia, 0.9); g.lineWidth = lw;
    g.fillRect(ui.hover.x, ui.hover.y, 1, 1); g.strokeRect(ui.hover.x, ui.hover.y, 1, 1);
  }
  if (ui.pipeDraft?.length) {
    const d = ui.pipeDraft;
    g.lineJoin = 'round'; g.lineCap = 'round';
    const path = new Path2D();
    d.forEach(([x, y], i) => (i ? path.lineTo(x + 0.5, y + 0.5) : path.moveTo(x + 0.5, y + 0.5)));
    if (d.length === 1) path.lineTo(d[0][0] + 0.5, d[0][1] + 0.5);
    g.strokeStyle = rgba(THEME.ink, 0.6); g.lineWidth = 0.3; g.stroke(path);
    g.strokeStyle = rgba(THEME.paper, 0.9); g.lineWidth = 0.22; g.stroke(path);
    g.strokeStyle = rgba(THEME.sepia, 0.9); g.lineWidth = lw; g.setLineDash([0.1, 0.1]); g.lineDashOffset = -t * 0.4; g.stroke(path);
    g.setLineDash([]); g.lineJoin = 'miter'; g.lineCap = 'butt';
  }
  if (ui.ghost?.part) {
    const gp = ui.ghost.part, [x, y, w, h] = box(gp);
    g.save(); g.globalAlpha = 0.6; drawGhost(gp); g.restore();
    g.globalAlpha = 1;
    const col = ui.ghost.ok === false ? THEME.fail : THEME.ok;
    if (ui.ghost.ok === false) { g.fillStyle = rgba(THEME.fail, 0.3); g.fillRect(x, y, w, h); }
    g.strokeStyle = col; g.lineWidth = lw * 1.6; g.setLineDash([0.14, 0.09]);
    g.strokeRect(x + 0.02, y + 0.02, w - 0.04, h - 0.04); g.setLineDash([]);
  }
  const sel = ui.selected && plant.parts.find((p) => p.id === ui.selected);
  if (sel) {
    const [x, y, w, h] = box(sel), m = 0.07;
    g.strokeStyle = THEME.paper; g.lineWidth = lw * 3.2;
    g.beginPath(); g.roundRect(x - m, y - m, w + 2 * m, h + 2 * m, 0.1); g.stroke();
    g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.6; g.setLineDash([0.14, 0.1]); g.lineDashOffset = -t * 0.35;
    g.stroke(); g.setLineDash([]);
    g.fillStyle = THEME.ink;
    for (const [hx, hy] of [[x - m, y - m], [x + w + m, y - m], [x - m, y + h + m], [x + w + m, y + h + m]]) g.fillRect(hx - 0.045, hy - 0.045, 0.09, 0.09);
  }
  const hint = ui.hint && plant.parts.find((p) => p.id === ui.hint);
  if (hint) drawHint(R, hint);
}
