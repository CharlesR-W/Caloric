// Pipes from cell masks, what flows in them, valves on them, and what comes out of open mouths.
import { THEME } from '../theme.js';
import { DIR, isLeat } from '../../engine/layout.js';
import { steamFrac } from './model.js';
import { TAU, clamp, frac, rand, sprites, blob, plume, rgba, sat, label } from './util.js';

export const HW = 0.12;      // half the bore, cells
const WALL = 0.028;          // ink wall thickness

function cellPath(path, c) {
  const cx = c.x + 0.5, cy = c.y + 0.5;
  const end = (l) => [cx + l.d.dx * (0.5 + l.depth), cy + l.d.dy * (0.5 + l.depth)];
  const L = c.legs;
  if (L.length === 0) { path.moveTo(cx - 0.12, cy); path.lineTo(cx + 0.12, cy); return; }
  if (L.length === 1) {
    path.moveTo(...end(L[0])); path.lineTo(cx + c.mouth.dx * 0.14, cy + c.mouth.dy * 0.14);
    return;
  }
  if (L.length === 2) { path.moveTo(...end(L[0])); path.lineTo(cx, cy); path.lineTo(...end(L[1])); return; }
  const by = Object.fromEntries(L.map((l) => [l.d.name, l]));
  for (const [a, b] of [['N', 'S'], ['W', 'E']]) {
    if (by[a] && by[b]) { path.moveTo(...end(by[a])); path.lineTo(...end(by[b])); }
    else if (by[a] || by[b]) { path.moveTo(...end(by[a] || by[b])); path.lineTo(cx, cy); }
  }
}

function bar(g, x, y, d, half, thick) {
  // a bar across the pipe axis d, its far face at (x, y), lying back along the pipe
  if (d.dx) g.fillRect(d.dx > 0 ? x - thick : x, y - half, thick, 2 * half);
  else g.fillRect(x - half, d.dy > 0 ? y - thick : y, 2 * half, thick);
}

export function drawPipes(R) {
  const { g, px, model } = R;
  const cells = [...model.cells.values()];
  if (!cells.length) return;
  g.lineJoin = 'round'; g.lineCap = 'butt';
  const all = new Path2D();
  for (const c of cells) { c.path = new Path2D(); cellPath(c.path, c); all.addPath(c.path); }

  g.strokeStyle = THEME.ink; g.lineWidth = 2 * (HW + WALL);
  g.stroke(all);
  g.fillStyle = THEME.ink;
  for (const c of cells) {
    const cx = c.x + 0.5, cy = c.y + 0.5;
    for (const l of c.legs) {
      if (l.kind === 'pipe') continue;
      // a flange against a vessel, or a blank end
      bar(g, cx + l.d.dx * 0.5, cy + l.d.dy * 0.5, l.d, HW + 0.085, l.kind === 'port' ? 0.075 : 0.06);
    }
    if (c.mouth) bar(g, cx + c.mouth.dx * 0.14, cy + c.mouth.dy * 0.14, c.mouth, HW + 0.07, 0.05);
  }
  g.strokeStyle = THEME.interior; g.lineWidth = 2 * HW;
  g.stroke(all);

  // contents at rest: water as a wash, steam as a white veil
  const wash = (path, run) => {
    const level = clamp(run.level || 0), steam = run.steam || 0;
    if (level > 0.02) { g.strokeStyle = rgba(THEME.water, 0.25 + 0.75 * level); g.stroke(path); }
    else if (steam > 0.01) { g.strokeStyle = rgba('#ffffff', 0.6 * sat(steam, 0.4)); g.stroke(path); }
  };
  for (const c of cells) {
    if (c.run) { wash(c.path, c.run); continue; }
    const cx = c.x + 0.5, cy = c.y + 0.5;
    for (const l of c.legs) {
      if (!l.run) continue;
      const p = new Path2D(); p.moveTo(cx, cy); p.lineTo(cx + l.d.dx * 0.5, cy + l.d.dy * 0.5);
      wash(p, l.run);
    }
  }

  // contents in motion
  const spr = sprites().puff;
  g.lineCap = 'round';
  for (const c of cells) {
    const cx = c.x + 0.5, cy = c.y + 0.5;
    for (const l of c.legs) {
      const run = l.run, info = run && model.runInfo.get(run);
      if (!info || !l.flow) continue;
      const level = clamp(run.level || 0), water = level > 0.5;
      const amt = sat(Math.abs(l.flow), water ? 1.5 : 0.06);
      if (amt < 0.03) continue;
      const span = l.s1 - l.s0;
      const sg = -Math.sign(span) * Math.sign(l.flow);
      const P = water ? 0.25 : 0.3, sf = steamFrac(run);
      const off = frac((sg * info.phase) / P);
      const lo = Math.min(l.s0, l.s1), hi = Math.max(l.s0, l.s1);
      const ext = 1 + l.depth / 0.5;
      if (water) { g.strokeStyle = rgba(THEME.paper, 0.9 * amt); g.lineWidth = 1.7 * px; g.beginPath(); }
      for (let k = Math.ceil(lo / P - off); (k + off) * P < hi; k++) {
        const s = (k + off) * P;
        const tt = ((s - l.s0) / span) * ext;
        const x = cx + l.d.dx * 0.5 * tt, y = cy + l.d.dy * 0.5 * tt;
        if (water) {
          const side = (k & 1 ? 1 : -1) * HW * 0.42;
          const ox = l.d.dy * side, oy = l.d.dx * side;
          g.moveTo(x + ox - l.d.dx * 0.05, y + oy - l.d.dy * 0.05);
          g.lineTo(x + ox + l.d.dx * 0.05, y + oy + l.d.dy * 0.05);
        } else {
          if (sf > 0.02) blob(g, spr, x, y, HW * 1.08, amt * (1 - level) * sf);
          if (sf < 0.6) { g.globalAlpha = amt * (1 - sf); g.fillStyle = THEME.inkSoft; const q = (k & 1 ? 1 : -1) * HW * 0.35; g.beginPath(); g.arc(x + l.d.dy * q, y + l.d.dx * q, 1.1 * px, 0, TAU); g.fill(); }
        }
      }
      if (water) g.stroke();
      g.globalAlpha = 1;
    }
  }
  g.lineCap = 'butt'; g.lineJoin = 'miter';
}

// ---------------------------------------------------------------- valves

export function drawValve(R, c, p, s) {
  const { g, px, lw, time: t, ui } = R;
  const cx = c.x + 0.5, cy = c.y + 0.5, L = c.legs;
  let ax = 1, ay = 0;
  if (L.length >= 2) { ax = L[1].d.dx - L[0].d.dx; ay = L[1].d.dy - L[0].d.dy; } else if (L.length === 1) { ax = L[0].d.dx; ay = L[0].d.dy; }
  const ang = Math.atan2(ay, ax);
  const open = clamp(s.open ?? 0);
  const color = p.track ? THEME.tracks[p.track] || THEME.sepia : null;
  const hand = !!ui.hand && p.kind === 'cam' && !!p.track;

  if (hand) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
    g.fillStyle = rgba(color, 0.1 + 0.06 * pulse);
    g.beginPath(); g.arc(cx, cy, 0.56, 0, TAU); g.fill();
    g.strokeStyle = rgba(color, 0.35 + 0.3 * pulse); g.lineWidth = lw * 1.5;
    g.setLineDash([0.09, 0.07]); g.lineDashOffset = -t * 0.12;
    g.beginPath(); g.arc(cx, cy, 0.56, 0, TAU); g.stroke();
    g.setLineDash([]);
  }

  g.fillStyle = THEME.ink;
  for (const l of L) bar(g, cx + l.d.dx * 0.37, cy + l.d.dy * 0.37, l.d, HW + 0.075, 0.06);
  g.fillStyle = THEME.paper; g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.5;
  g.beginPath(); g.arc(cx, cy, 0.28, 0, TAU); g.fill(); g.stroke();
  g.fillStyle = THEME.interior; g.lineWidth = lw;
  g.beginPath(); g.arc(cx, cy, 0.205, 0, TAU); g.fill(); g.stroke();

  if (p.kind === 'check') {
    const d = DIR[p.dir] || (L[1] || L[0] || { d: DIR.E }).d;
    g.save();
    g.translate(cx, cy); g.rotate(Math.atan2(d.dy, d.dx));
    g.strokeStyle = THEME.ink; g.lineWidth = 0.05;
    g.beginPath();
    g.moveTo(-0.075, -0.2); g.lineTo(-0.075, -0.12); g.moveTo(-0.075, 0.12); g.lineTo(-0.075, 0.2);
    g.stroke();
    const phi = open * 1.2;
    g.lineCap = 'round'; g.lineWidth = 0.055;
    g.beginPath(); g.moveTo(-0.04, -0.13); g.lineTo(-0.04 + 0.27 * Math.sin(phi), -0.13 + 0.27 * Math.cos(phi)); g.stroke();
    g.fillStyle = THEME.ink;
    g.beginPath(); g.arc(-0.04, -0.13, 0.04, 0, TAU); g.fill();
    // the way it passes
    g.lineWidth = lw * 1.6; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(-0.17, -0.41); g.lineTo(0.08, -0.41); g.stroke();
    g.beginPath(); g.moveTo(0.2, -0.41); g.lineTo(0.06, -0.49); g.lineTo(0.06, -0.33); g.closePath(); g.fill();
    g.restore();
    return;
  }

  // plug with a bore through it: in line with the pipe when open, across it when shut
  const turn = ang - (1 - open) * Math.PI / 2;
  g.save();
  g.translate(cx, cy); g.rotate(turn);
  g.beginPath(); g.arc(0, 0, 0.19, 0, TAU); g.clip();
  g.fillStyle = THEME.iron; g.fillRect(-0.2, -0.2, 0.4, 0.4);
  g.fillStyle = open > 0.5 ? THEME.interior : THEME.paperDark; g.fillRect(-0.2, -0.075, 0.4, 0.15);
  g.restore();

  if (hand) {
    const kx = cx + Math.cos(turn) * 0.47, ky = cy + Math.sin(turn) * 0.47;
    g.strokeStyle = THEME.ink; g.lineWidth = 0.07; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(kx, ky); g.stroke(); g.lineCap = 'butt';
    g.fillStyle = THEME.ink; g.beginPath(); g.arc(cx, cy, 0.05, 0, TAU); g.fill();
    g.fillStyle = color; g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.3;
    g.beginPath(); g.arc(kx, ky, 0.17, 0, TAU); g.fill(); g.stroke();
    label(R, p.track, kx, ky, 0.23, '#fff');
    return;
  }
  const tx = cx + 0.33, ty = cy - 0.33;
  g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.8;
  g.beginPath(); g.moveTo(cx + 0.19, cy - 0.19); g.lineTo(tx, ty); g.stroke();
  if (color) {
    // a cam with its lobe on the tappet, carrying the letter of its drum track
    // lit and haloed while it holds the valve open, pale while shut
    if (open > 0.05) { g.fillStyle = rgba(color, 0.28 * open); g.beginPath(); g.arc(cx, cy, 0.5, 0, TAU); g.fill(); }
    g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.2;
    g.beginPath();
    g.arc(tx, ty, 0.165, Math.PI * 0.75 + 0.45, Math.PI * 0.75 - 0.45 + TAU);
    g.lineTo(tx - 0.16, ty + 0.16);
    g.closePath();
    g.fillStyle = THEME.paper; g.fill();
    g.fillStyle = rgba(color, 0.3 + 0.7 * open); g.fill(); g.stroke();
    label(R, p.track, tx, ty, 0.23, open > 0.5 ? '#fff' : THEME.ink);
  } else {
    // a fixed throttle: a hand wheel
    g.fillStyle = THEME.paper; g.strokeStyle = THEME.ink; g.lineWidth = lw * 2.2;
    g.beginPath(); g.arc(tx, ty, 0.15, 0, TAU); g.fill(); g.stroke();
    g.lineWidth = lw * 1.3;
    g.beginPath();
    for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3 + 0.3; g.moveTo(tx - 0.15 * Math.cos(a), ty - 0.15 * Math.sin(a)); g.lineTo(tx + 0.15 * Math.cos(a), ty + 0.15 * Math.sin(a)); }
    g.stroke();
    g.fillStyle = THEME.ink; g.beginPath(); g.arc(tx, ty, 0.04, 0, TAU); g.fill();
  }
}

// ---------------------------------------------------------------- open mouths

export function drawOutlets(R) {
  const { g, px, site, model, time: t } = R;
  const gy = site.ground;
  for (const c of model.cells.values()) {
    if (!c.mouth) continue;
    const o = model.outlets.get(c.k);
    if (!o || !o.mdot || isLeat(site, c.x, c.y)) continue;
    const m = c.mouth;
    const mx = c.x + 0.5 + m.dx * 0.14, my = c.y + 0.5 + m.dy * 0.14;
    const r = rand(c.k + 'o', 60);
    if (o.mdot < 0) {
      // air drawn in
      const k = sat(-o.mdot, 0.05);
      g.fillStyle = rgba(THEME.inkSoft, 0.7 * k);
      g.beginPath();
      for (let i = 0; i < 9; i++) {
        const a = 1 - frac(r[i] + t * 1.1), w = (r[i + 10] - 0.5) * 0.7 * a;
        const x = mx + m.dx * a * 0.7 + m.dy * w, y = my + m.dy * a * 0.7 + m.dx * w;
        g.moveTo(x + 0.022, y); g.arc(x, y, 0.022, 0, TAU);
      }
      g.fill();
      continue;
    }
    const wf = clamp(o.water ?? 0);
    const run = c.run || c.legs[0]?.run;
    const kw = sat(o.mdot * wf, 2.5), ks = sat(o.mdot * (1 - wf) * (run ? steamFrac(run) : 1), 0.06);
    if (ks > 0.03) {
      const n = 12, items = [];
      for (let i = 0; i < n; i++) {
        const a = frac(i / n + t * 0.75);
        const far = 0.08 + a * (0.9 + 1.2 * ks);
        let x = mx + m.dx * far + m.dy * (r[i] - 0.5) * 0.5 * a + (r[i + 20] - 0.5) * 0.3 * a;
        let y = my + m.dy * far + m.dx * (r[i] - 0.5) * 0.5 * a - 1.1 * a * a;
        const rad = 0.08 + 0.36 * a;
        const lim = gy - rad * 0.55;
        if (y > lim) { x += (r[i + 30] < 0.5 ? -1 : 1) * (y - lim) * 1.6; y = lim - (y - lim) * 0.3; }
        items.push([x, y, rad, ks * Math.pow(1 - a, 1.3)]);
      }
      plume(g, items.sort((u, v) => v[2] - u[2]));
    }
    if (kw > 0.03) {
      const v0 = 0.9 + 1.6 * kw, vx = m.dx * v0, vy = m.dy * v0;
      const pts = [];
      for (let i = 0; i <= 14; i++) {
        const tau = i * 0.05, y = my + vy * tau + 4.9 * tau * tau;
        pts.push([mx + vx * tau, Math.min(y, gy)]);
        if (y >= gy) break;
      }
      const [ex, ey] = pts[pts.length - 1];
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.strokeStyle = THEME.water; g.lineWidth = 0.05 + 0.15 * kw;
      g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      g.strokeStyle = rgba(THEME.paper, 0.8); g.lineWidth = 1.4 * px;
      g.setLineDash([0.06, 0.1]); g.lineDashOffset = -t * 1.6;
      g.stroke(); g.setLineDash([]);
      if (ey >= gy - 0.01) {
        // puddle and splash
        g.fillStyle = THEME.water;
        g.beginPath(); g.ellipse(ex, gy, 0.25 + 0.5 * kw, 0.035, 0, 0, TAU); g.fill();
        g.strokeStyle = THEME.waterDeep; g.lineWidth = 1.5 * px;
        g.beginPath();
        for (let i = 0; i < 7; i++) {
          const a = frac(r[i + 40] + t * 2.4), dir = (r[i + 47] - 0.5) * 2;
          const x = ex + dir * a * 0.4, y = gy - 0.03 - Math.sin(a * Math.PI) * (0.1 + 0.14 * r[i + 53]) * kw;
          g.moveTo(x, y); g.lineTo(x + dir * 0.02, y + 0.03);
        }
        g.stroke();
      }
      g.lineCap = 'butt'; g.lineJoin = 'miter';
    }
  }
}
