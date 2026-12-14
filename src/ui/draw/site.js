// The fixed scene: ground, leat, pillar and beam, the mine in section, coal heaps.
import { THEME } from '../theme.js';
import { key } from '../../engine/layout.js';
import { TAU, clamp, frac, rand, rgba, sat, lerp } from './util.js';
import { rodTopY } from './parts.js';

export function drawGrid(R) {
  const { g, site, px } = R;
  g.strokeStyle = rgba(THEME.rule, 0.55); g.lineWidth = 1 * px;
  g.beginPath();
  for (let x = 0; x <= site.w; x++) { g.moveTo(x, 0); g.lineTo(x, site.ground); }
  for (let y = 0; y <= site.ground; y++) { g.moveTo(0, y); g.lineTo(site.w, y); }
  g.stroke();
}

export function drawEarth(R) {
  const { g, site, view: v, px } = R;
  const gy = site.ground;
  const gr = g.createLinearGradient(0, gy, 0, Math.max(v.y1, gy + 1));
  gr.addColorStop(0, rgba(THEME.earth, 0.62)); gr.addColorStop(1, rgba(THEME.earth, 0.38));
  g.fillStyle = gr;
  g.fillRect(v.x0, gy, v.x1 - v.x0, v.y1 - gy);
  // stones and stipple
  const r = rand('earth', 900);
  g.strokeStyle = rgba(THEME.sepia, 0.5); g.lineWidth = 1 * px;
  g.beginPath();
  for (let i = 0; i < 300; i++) {
    const x = lerp(v.x0, v.x1, r[i * 3]), y = gy + 0.1 + (v.y1 - gy) * r[i * 3 + 1], l = 0.03 + 0.07 * r[i * 3 + 2];
    g.moveTo(x, y); g.lineTo(x + l, y - l * 0.4);
  }
  g.stroke();
}

export function drawGroundLine(R) {
  const { g, site, view: v, px, lw } = R;
  const gy = site.ground;
  const gaps = [];
  if (site.mine) { const q = mineGeom(site); gaps.push([q.xl, q.xr]); }
  const open = (x) => !gaps.some(([a, b]) => x > a - 0.02 && x < b + 0.02);
  g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.5;
  g.beginPath();
  let x = v.x0;
  for (const [a, b] of gaps.sort((p, q) => p[0] - q[0])) { g.moveTo(x, gy); g.lineTo(a, gy); x = b; }
  g.moveTo(x, gy); g.lineTo(v.x1, gy);
  g.stroke();
  g.strokeStyle = THEME.inkSoft; g.lineWidth = lw * 0.8;
  g.beginPath();
  for (let tx = Math.floor(v.x0) + 0.1; tx < v.x1; tx += 0.62) {
    if (!open(tx) || !open(tx - 0.3)) continue;
    for (let i = 0; i < 3; i++) { const x0 = tx + i * 0.075; g.moveTo(x0, gy + 0.03); g.lineTo(x0 - 0.15 + i * 0.03, gy + 0.2 - i * 0.04); }
  }
  g.stroke();
}

// ---------------------------------------------------------------- leat

export function drawLeat(R, over = false) {
  const { g, site, view: v, px, lw, time: t, plant } = R;
  if (!site.leat) return;
  const has = new Set(site.leat.cells.map(([x, y]) => key(x, y)));
  for (const [x, y] of site.leat.cells) {
    const top = y + 0.3, bed = y + 0.94;
    const x0 = x === 0 ? v.x0 : x, x1 = x + 1;
    if (over) {
      if (plant.pipes?.[key(x, y)] == null) continue;
      g.fillStyle = rgba(THEME.water, 0.55);
      g.fillRect(x0, top + 0.01, x1 - x0, bed - top - 0.01);
      continue;
    }
    g.fillStyle = THEME.paper; g.fillRect(x0, y + 0.12, x1 - x0, 0.9);
    g.fillStyle = THEME.water; g.fillRect(x0, top, x1 - x0, bed - top);
    // drifting lines: the channel runs
    g.strokeStyle = rgba(THEME.waterDeep, 0.6); g.lineWidth = 1 * px;
    g.beginPath();
    for (let row = 0; row < 4; row++) {
      const yy = top + 0.12 + row * 0.13;
      for (let k = 0; k < 3; k++) {
        const u = frac(k / 3 + row * 0.37 + t * (0.1 + 0.02 * row));
        const xa = x + u, xb = Math.min(x + 1, xa + 0.16);
        g.moveTo(xa, yy); g.lineTo(xb, yy);
      }
    }
    g.stroke();
    g.strokeStyle = THEME.waterDeep; g.lineWidth = 1.8 * px;
    g.beginPath();
    for (let i = 0; i <= 10; i++) {
      const xx = lerp(x0, x1, i / 10), yy = top + 0.012 * Math.sin(xx * 8 - t * 2.2) + 0.006 * Math.sin(xx * 19 - t * 3.7);
      if (i) g.lineTo(xx, yy); else g.moveTo(xx, yy);
    }
    g.stroke();
    // stone bed and end walls
    g.fillStyle = THEME.paperDark; g.strokeStyle = THEME.ink; g.lineWidth = lw;
    g.fillRect(x0, bed, x1 - x0, y + 1 - bed);
    g.beginPath(); g.moveTo(x0, bed); g.lineTo(x1, bed); g.stroke();
    for (const [nx, wx] of [[x - 1, x], [x + 1, x + 0.9]]) {
      if (has.has(key(nx, y)) || (nx < 0)) continue;
      g.fillRect(wx, y + 0.16, 0.1, 0.84); g.strokeRect(wx, y + 0.16, 0.1, 0.84);
      g.beginPath();
      for (let k = 1; k < 4; k++) { g.moveTo(wx, y + 0.16 + k * 0.21); g.lineTo(wx + 0.1, y + 0.16 + k * 0.21); }
      g.stroke();
    }
  }
}

// ---------------------------------------------------------------- pillar and beam

export function drawPillar(R) {
  const { g, site, px, lw } = R;
  const b = site.beam;
  if (!b) return;
  const top = b.y + 0.82, base = site.ground, xa = b.x + 0.16, xb = b.x + 0.84;
  const path = new Path2D();
  path.moveTo(xa, top); path.lineTo(xb, top); path.lineTo(xb + 0.08, base); path.lineTo(xa - 0.08, base); path.closePath();
  g.fillStyle = THEME.paperDark; g.fill(path);
  g.save(); g.clip(path);
  g.strokeStyle = THEME.sepia; g.lineWidth = 0.9 * px;
  g.beginPath();
  let row = 0;
  for (let y = top + 0.3; y < base; y += 0.3, row++) {
    g.moveTo(b.x, y); g.lineTo(b.x + 1, y);
    for (let x = b.x + (row % 2 ? 0.34 : 0.56); x < b.x + 1; x += 0.44) { g.moveTo(x, y - 0.3); g.lineTo(x, y); }
  }
  g.stroke();
  g.restore();
  g.strokeStyle = THEME.ink; g.lineWidth = lw; g.stroke(path);
  g.fillStyle = THEME.paperDark;
  g.fillRect(b.x + 0.08, top - 0.09, 0.84, 0.1); g.strokeRect(b.x + 0.08, top - 0.09, 0.84, 0.1);
  // bearing block
  g.fillStyle = THEME.iron;
  g.beginPath();
  g.moveTo(b.x + 0.3, top - 0.09); g.lineTo(b.x + 0.4, b.y + 0.45); g.lineTo(b.x + 0.6, b.y + 0.45); g.lineTo(b.x + 0.7, top - 0.09);
  g.closePath(); g.fill();
}

export function drawBeam(R) {
  const { g, site, plant, snap, px, lw, model } = R;
  const b = site.beam;
  if (!b) return;
  const X = b.x + 0.5, Y = b.y + 0.5;
  const th = snap?.beam?.theta ?? model.restTheta;
  const att = [];
  if (site.mine) att.push({ a: site.mine.x + 0.5 - X, s: 1, mine: true });
  for (const p of plant.parts) {
    const l = model.links.get(p.id);
    if (!l || model.state(p).linked === false) continue;
    att.push({ a: l.arm, s: l.side, y: rodTopY(p, model.state(p)) });
  }
  let La = 0, Lb = 0;
  for (const q of att) { if (q.s < 0) La = Math.max(La, q.a); else Lb = Math.max(Lb, q.a); }
  if (!La) La = b.reach * 0.9;
  if (!Lb) Lb = b.reach * 0.9;
  const UP = 0.27, DN = 0.215, AW = 0.2;

  g.save();
  g.translate(X, Y); g.rotate(th);
  // king post and tie rods
  g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.1;
  g.beginPath();
  g.moveTo(-La + 0.7, -0.13); g.lineTo(0, -0.72); g.lineTo(Lb - 0.7, -0.13);
  g.stroke();
  g.lineWidth = lw * 2.4;
  g.beginPath(); g.moveTo(0, -0.74); g.lineTo(0, -0.15); g.stroke();
  // the timber
  const body = new Path2D();
  body.moveTo(-La + AW - 0.02, -0.13); body.lineTo(0, -0.2); body.lineTo(Lb - AW + 0.02, -0.13);
  body.lineTo(Lb - AW + 0.02, 0.13); body.lineTo(0, 0.2); body.lineTo(-La + AW - 0.02, 0.13); body.closePath();
  g.fillStyle = THEME.paperDark; g.fill(body);
  g.save(); g.clip(body);
  g.strokeStyle = rgba(THEME.sepia, 0.7); g.lineWidth = 0.9 * px;
  const r = rand('grain', 40);
  g.beginPath();
  for (let i = 0; i < 5; i++) {
    const yy = -0.15 + i * 0.075;
    for (let x = -La + r[i] * 0.8; x < Lb; x += 0.9 + r[i + 5]) { g.moveTo(x, yy); g.lineTo(x + 0.5 + 0.5 * r[i + 10], yy + 0.012); }
  }
  g.stroke();
  g.restore();
  g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.2; g.stroke(body);
  g.fillStyle = THEME.ink;
  for (const x of [-La * 0.5, Lb * 0.5, -0.16, 0.1]) g.fillRect(x, -0.2, 0.06, 0.4);
  // arch heads
  for (const q of att) {
    const a0 = q.s > 0 ? -UP : Math.PI - DN, a1 = q.s > 0 ? DN : Math.PI + UP;
    g.beginPath();
    g.arc(0, 0, q.a, a0, a1); g.arc(0, 0, q.a - AW, a1, a0, true); g.closePath();
    g.fillStyle = THEME.paperDark; g.fill();
    g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.2; g.stroke();
    g.lineWidth = lw * 2.6;
    g.beginPath(); g.arc(0, 0, q.a, a0, a1); g.stroke();
  }
  g.restore();

  // chains: fixed at the top of each arch, wrapped down to where they hang plumb
  for (const q of att) {
    const rad = q.a + 0.02;
    const yEnd = q.mine ? Y + 1.25 + q.a * th : Math.max(Y + 0.05, q.y);
    g.strokeStyle = THEME.ink; g.lineWidth = 0.05;
    g.setLineDash([0.075, 0.04]);
    g.beginPath();
    if (q.s > 0) g.arc(X, Y, rad, th - UP, 0); else g.arc(X, Y, rad, Math.PI + UP + th, Math.PI, true);
    g.lineTo(X + q.s * rad, yEnd);
    g.stroke();
    g.setLineDash([]);
    if (q.mine) {
      // the pump rod, with iron straps that show it moving
      const q2 = mineGeom(site), x = X + q.s * rad, y1 = q2.head;
      g.fillStyle = THEME.paperDark; g.strokeStyle = THEME.ink; g.lineWidth = lw;
      g.fillRect(x - 0.05, yEnd, 0.1, y1 - yEnd); g.strokeRect(x - 0.05, yEnd, 0.1, y1 - yEnd);
      g.fillStyle = THEME.ink;
      for (let yy = yEnd + 0.5; yy < y1 - 0.05; yy += 0.9) g.fillRect(x - 0.065, yy, 0.13, 0.06);
      g.beginPath(); g.arc(x, yEnd, 0.06, 0, TAU); g.fill();
    }
  }
  // gudgeon
  g.fillStyle = THEME.paper; g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.6;
  g.beginPath(); g.arc(X, Y, 0.085, 0, TAU); g.fill(); g.stroke();
  g.fillStyle = THEME.ink; g.beginPath(); g.arc(X, Y, 0.028, 0, TAU); g.fill();
}

// ---------------------------------------------------------------- mine

/** The shaft is 60 m deep: it is drawn broken, and the pit at the bottom at a reduced scale `s` (cells per metre). */
export function mineGeom(site) {
  const m = site.mine, mx = m.x + 0.5, gy = site.ground;
  const floor = site.h - 0.22, roof = gy + 0.8;
  const s = (floor - roof) / ((m.flood ?? 3) + 1);
  return {
    mx, gy, floor, roof, s, xl: mx - 0.55, xr: mx + 0.55, by0: gy + 0.4, by1: gy + 0.62,
    gx0: mx - 3.7, ledgeX: mx - 0.24, sx1: mx + 1.5, head: gy - 0.95,
    ledgeY: floor - m.ledge * s, floodY: floor - (m.flood ?? 3) * s,
  };
}

function miner(g, x, y, h, pose, t, face = -1, swing = 0) {
  // a small figure in ink; (x, y) is between the feet
  const lw = h * 0.085;
  g.strokeStyle = THEME.ink; g.fillStyle = THEME.ink; g.lineCap = 'round'; g.lineJoin = 'round';
  const hip = [x, y - h * 0.46], sh = [x + face * h * (pose === 'pick' ? 0.06 : 0), y - h * 0.78];
  const step = pose === 'climb' ? Math.sin(t) * 0.1 * h : pose === 'walk' ? Math.sin(t) * 0.13 * h : 0;
  g.lineWidth = lw;
  g.beginPath();
  if (pose === 'climb') {
    g.moveTo(hip[0], hip[1]); g.lineTo(x + face * h * 0.12, y - h * 0.2 - step); g.lineTo(x + face * h * 0.16, y - step * 0.5);
    g.moveTo(hip[0], hip[1]); g.lineTo(x + face * h * 0.1, y - h * 0.16 + step); g.lineTo(x + face * h * 0.16, y - h * 0.02 + step);
  } else {
    g.moveTo(hip[0], hip[1]); g.lineTo(x - h * 0.1 - step, y);
    g.moveTo(hip[0], hip[1]); g.lineTo(x + h * 0.1 + step, y);
  }
  g.stroke();
  g.lineWidth = lw * 1.7;
  g.beginPath(); g.moveTo(hip[0], hip[1]); g.lineTo(sh[0], sh[1]); g.stroke();
  g.beginPath(); g.arc(sh[0] + face * h * 0.02, y - h * 0.91, h * 0.085, 0, TAU); g.fill();
  g.lineWidth = lw * 0.7;
  g.beginPath(); g.moveTo(sh[0] - h * 0.13, y - h * 0.955); g.lineTo(sh[0] + h * 0.15, y - h * 0.955); g.stroke();   // hat brim
  g.lineWidth = lw;
  if (pose === 'pick') {
    const a = -2.2 + 1.9 * swing;                       // from over the shoulder to the face of the rock
    const hand = [sh[0] + face * h * 0.3 * Math.cos(a * 0.45), sh[1] + h * 0.3 * Math.sin(a * 0.45) + h * 0.05];
    g.beginPath(); g.moveTo(sh[0], sh[1]); g.lineTo(hand[0], hand[1]); g.stroke();
    const tip = [hand[0] + face * h * 0.38 * Math.cos(a), hand[1] + h * 0.38 * Math.sin(a)];
    g.lineWidth = lw * 0.6;
    g.beginPath(); g.moveTo(hand[0] - face * h * 0.1 * Math.cos(a), hand[1] - h * 0.1 * Math.sin(a)); g.lineTo(tip[0], tip[1]); g.stroke();
    const nx = -Math.sin(a) * face, ny = Math.cos(a);
    g.beginPath(); g.moveTo(tip[0] - nx * h * 0.14, tip[1] - ny * h * 0.14);
    g.quadraticCurveTo(tip[0] + face * h * 0.05 * Math.cos(a), tip[1] + h * 0.05 * Math.sin(a), tip[0] + nx * h * 0.14, tip[1] + ny * h * 0.14); g.stroke();
  } else if (pose === 'shovel') {
    const d = 0.08 * h * Math.sin(t * 2.2);
    const hand = [sh[0] + face * h * 0.24, sh[1] + h * 0.3 + d];
    g.beginPath(); g.moveTo(sh[0], sh[1]); g.lineTo(hand[0], hand[1]); g.stroke();
    g.lineWidth = lw * 0.6;
    g.beginPath(); g.moveTo(hand[0] - face * h * 0.12, hand[1] - h * 0.22); g.lineTo(hand[0] + face * h * 0.22, hand[1] + h * 0.34); g.stroke();
    g.lineWidth = lw * 1.5;
    g.beginPath(); g.moveTo(hand[0] + face * h * 0.2, hand[1] + h * 0.31); g.lineTo(hand[0] + face * h * 0.27, hand[1] + h * 0.42); g.stroke();
  } else if (pose === 'climb') {
    g.beginPath();
    g.moveTo(sh[0], sh[1]); g.lineTo(x + face * h * 0.17, sh[1] - h * 0.18 + step);
    g.moveTo(sh[0], sh[1]); g.lineTo(x + face * h * 0.17, sh[1] - h * 0.02 - step);
    g.stroke();
  } else {
    g.beginPath();
    g.moveTo(sh[0], sh[1]); g.lineTo(x - h * 0.12, sh[1] + h * 0.3 + step * 0.5);
    g.moveTo(sh[0], sh[1]); g.lineTo(x + h * 0.12, sh[1] + h * 0.3 - step * 0.5);
    g.stroke();
  }
  g.lineCap = 'butt'; g.lineJoin = 'miter';
}

export function drawMine(R) {
  const { g, site, snap, view: v, px, lw, time: t, st } = R;
  const m = site.mine;
  if (!m) return;
  const q = mineGeom(site);
  const level = snap?.mine?.level ?? m.level0;
  const ly = Math.max(q.roof + 0.03, q.floor - level * q.s);
  const bucket = clamp(snap?.mine?.bucket ?? 0);
  const spout = Math.max(0, snap?.mine?.spout ?? 0);

  // the hole: shaft and the workings at its foot
  const hole = new Path2D();
  hole.rect(q.xl, q.gy - 0.001, q.xr - q.xl, q.by0 - q.gy + 0.12);
  const pit = new Path2D();
  pit.moveTo(q.xl, q.by1 - 0.12); pit.lineTo(q.xl, q.roof); pit.lineTo(q.gx0, q.roof); pit.lineTo(q.gx0 - 0.1, q.ledgeY);
  pit.lineTo(q.ledgeX, q.ledgeY); pit.lineTo(q.ledgeX, q.floor); pit.lineTo(q.sx1, q.floor); pit.lineTo(q.sx1 + 0.06, q.roof);
  pit.lineTo(q.xr, q.roof); pit.lineTo(q.xr, q.by1 - 0.12); pit.closePath();
  g.fillStyle = THEME.paperDark; g.fill(hole); g.fill(pit);

  // a spring in the wall keeps feeding the pit
  g.strokeStyle = THEME.water; g.lineWidth = 0.035; g.lineCap = 'round';
  g.beginPath();
  const sx = q.sx1 + 0.03, sy = q.roof + 0.42;
  g.moveTo(sx, sy); g.quadraticCurveTo(sx - 0.22, sy + 0.02, sx - 0.25 + 0.01 * Math.sin(t * 9), Math.max(sy, ly));
  g.stroke();
  g.strokeStyle = rgba(THEME.paper, 0.8); g.lineWidth = 1.2 * px; g.setLineDash([0.05, 0.08]); g.lineDashOffset = -t * 0.9;
  g.stroke(); g.setLineDash([]); g.lineCap = 'butt';

  // miners: at work while the ledge is dry, up the ladder as the water comes over it
  const lx = q.mx - 0.4, hgt = Math.min(1.7 * q.s, (q.ledgeY - q.roof) * 0.9);
  const e = clamp((level - (m.ledge - 0.25)) / ((m.flood ?? 3) - m.ledge + 0.25));
  const homes = [lx - 0.75, lx - 1.75, lx - 2.8];
  const poses = ['stand', 'shovel', 'pick'];
  const ladderTop = q.by0 - 0.1;

  // ladder up the shaft
  g.strokeStyle = THEME.inkSoft; g.lineWidth = lw * 0.9;
  g.beginPath();
  for (const [ya, yb] of [[q.gy - 0.15, q.by0 + 0.1], [q.by1 - 0.1, q.ledgeY]]) {
    g.moveTo(lx - 0.08, ya); g.lineTo(lx - 0.08, yb); g.moveTo(lx + 0.08, ya); g.lineTo(lx + 0.08, yb);
    for (let y = yb - 0.07; y > ya; y -= 0.13) { g.moveTo(lx - 0.08, y); g.lineTo(lx + 0.08, y); }
  }
  g.stroke();

  g.save(); g.clip(pit);
  for (let i = 0; i < 3; i++) {
    const p = clamp(e * 2.6 - i * 0.5);
    if (p >= 1) continue;
    if (p <= 0) {
      const sw = poses[i] === 'pick' ? Math.pow(0.5 + 0.5 * Math.sin(t * 4.2), 2) : 0;
      miner(g, homes[i], q.ledgeY, hgt, e > 0.02 ? 'stand' : poses[i], t, i === 0 && e <= 0.02 ? 1 : -1, sw);
    } else if (p < 0.4) {
      miner(g, lerp(homes[i], lx - 0.12, p / 0.4), q.ledgeY, hgt, 'walk', t * 9, 1);
    } else {
      const u = (p - 0.4) / 0.6;
      miner(g, lx - 0.12, lerp(q.ledgeY, ladderTop - 0.2, u), hgt, 'climb', u * 40, 1);
    }
  }
  // water in the pit
  if (ly < q.floor) {
    g.fillStyle = rgba(THEME.water, 0.88);
    g.fillRect(q.gx0 - 0.2, ly, q.sx1 - q.gx0 + 0.4, q.floor - ly);
    g.strokeStyle = rgba(THEME.waterDeep, 0.55); g.lineWidth = 1 * px;
    const r = rand('pit', 60);
    g.beginPath();
    for (let row = 0; row * 0.12 + 0.1 < q.floor - ly; row++) {
      for (let k = 0; k < 7; k++) { const x = q.gx0 + (q.sx1 - q.gx0) * frac(r[(row * 7 + k) % 60] + k / 7); g.moveTo(x, ly + 0.1 + row * 0.12); g.lineTo(x + 0.2, ly + 0.1 + row * 0.12); }
    }
    g.stroke();
    g.strokeStyle = THEME.waterDeep; g.lineWidth = 1.8 * px;
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const x = lerp(q.gx0 - 0.15, q.sx1 + 0.1, i / 40), y = ly + 0.01 * Math.sin(x * 7 + t * 1.6) + 0.006 * Math.sin(x * 17 - t * 2.3);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  }
  g.restore();

  // rising main with the bucket working in it, and the rod down to the bucket
  const mainTop = q.head, mainBot = q.floor - 0.16, hw = 0.14;
  const by = q.floor - 0.42 - bucket * 0.75;
  for (const [ya, yb] of [[mainTop, q.by0 + 0.1], [q.by1 - 0.1, mainBot]]) {
    g.fillStyle = THEME.interior; g.fillRect(q.mx - hw, ya, 2 * hw, yb - ya);
    g.fillStyle = rgba(THEME.water, 0.85); const yw = yb === mainBot ? ya : mainTop + 0.2;   // the main stands full to just under the spout
    g.fillRect(q.mx - hw, yw, 2 * hw, yb - yw);
    g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.3;
    g.beginPath(); g.moveTo(q.mx - hw, ya); g.lineTo(q.mx - hw, yb); g.moveTo(q.mx + hw, ya); g.lineTo(q.mx + hw, yb); g.stroke();
  }
  g.fillStyle = THEME.ink;
  g.fillRect(q.mx - 0.018, mainTop, 0.036, q.by0 + 0.1 - mainTop);
  g.fillRect(q.mx - 0.018, q.by1 - 0.1, 0.036, by - q.by1 + 0.1);
  g.fillRect(q.mx - hw + 0.015, by, 2 * hw - 0.03, 0.1);
  g.fillRect(q.mx - hw - 0.04, mainBot - 0.03, 0.07, 0.03); g.fillRect(q.mx + hw - 0.03, mainBot - 0.03, 0.07, 0.03);

  // outline of the workings, with rock hatching on the solid side
  g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.2;
  g.beginPath();
  g.moveTo(q.xl, q.gy); g.lineTo(q.xl, q.by0 + 0.1); g.moveTo(q.xr, q.gy); g.lineTo(q.xr, q.by0 + 0.1);
  g.stroke();
  g.stroke(pit);
  g.strokeStyle = rgba(THEME.inkSoft, 0.8); g.lineWidth = lw * 0.7;
  g.beginPath();
  for (let x = q.gx0 + 0.1; x < q.sx1; x += 0.19) {
    if (x < q.xl - 0.1 || x > q.xr + 0.25) { g.moveTo(x, q.roof - 0.02); g.lineTo(x + 0.09, q.roof - 0.13); }
    const fy = x < q.ledgeX ? q.ledgeY : q.floor;
    g.moveTo(x, fy + 0.02); g.lineTo(x - 0.09, fy + 0.13);
  }
  for (let y = q.roof + 0.1; y < q.floor; y += 0.19) {
    g.moveTo(q.sx1 + 0.06, y); g.lineTo(q.sx1 + 0.17, y - 0.09);
    if (y < q.ledgeY) { g.moveTo(q.gx0 - 0.08, y); g.lineTo(q.gx0 - 0.19, y - 0.09); } else { g.moveTo(q.ledgeX - 0.02, y + 0.05); g.lineTo(q.ledgeX - 0.13, y - 0.04); }
  }
  for (let y = q.gy + 0.1; y < q.by0; y += 0.15) {
    g.moveTo(q.xl - 0.02, y); g.lineTo(q.xl - 0.12, y - 0.08); g.moveTo(q.xr + 0.02, y); g.lineTo(q.xr + 0.12, y - 0.08);
  }
  g.stroke();

  // the break: most of the shaft's depth is left out
  const wave = (y, x) => y + 0.035 * Math.sin(x * 5.2) + 0.015 * Math.sin(x * 13.1);
  const bx0 = v.x0 - 0.1, bx1 = v.x1 + 0.1;
  g.beginPath();
  for (let x = bx0; x <= bx1; x += 0.1) g.lineTo(x, wave(q.by0, x));
  for (let x = bx1; x >= bx0; x -= 0.1) g.lineTo(x, wave(q.by1, x + 0.7));
  g.closePath();
  g.fillStyle = THEME.paper; g.fill();
  g.strokeStyle = THEME.inkSoft; g.lineWidth = lw;
  g.beginPath();
  for (let x = bx0; x <= bx1; x += 0.1) g.lineTo(x, wave(q.by0, x));
  g.stroke();
  g.beginPath();
  for (let x = bx0; x <= bx1; x += 0.1) g.lineTo(x, wave(q.by1, x + 0.7));
  g.stroke();

  // at the surface: collar, pump head, spout and launder
  g.fillStyle = THEME.paperDark; g.strokeStyle = THEME.ink; g.lineWidth = lw;
  for (const x of [q.xl - 0.14, q.xr - 0.02]) { g.fillRect(x, q.gy - 0.1, 0.16, 0.14); g.strokeRect(x, q.gy - 0.1, 0.16, 0.14); }
  const spY = q.gy - 0.74, spX = q.mx + 0.62;
  const flow = sat(spout, 0.05);
  st.launder = Math.max(flow, (st.launder || 0) * Math.exp(-R.dt / 0.9));
  const la = st.launder;
  // launder: a wooden trough on trestles, running off to the right
  const lx0 = q.mx + 0.42, ltop = q.gy - 0.46, lbot = q.gy - 0.28, slope = 0.012;
  g.strokeStyle = THEME.ink; g.lineWidth = lw;
  g.beginPath();
  for (let x = lx0 + 0.5; x < v.x1; x += 1.3) {
    const yy = lbot + (x - lx0) * slope;
    g.moveTo(x - 0.12, q.gy); g.lineTo(x, yy); g.lineTo(x + 0.12, q.gy);
  }
  g.stroke();
  const lau = new Path2D();
  lau.moveTo(lx0, ltop); lau.lineTo(lx0, lbot); lau.lineTo(v.x1 + 0.1, lbot + (v.x1 - lx0) * slope); lau.lineTo(v.x1 + 0.1, ltop + (v.x1 - lx0) * slope);
  g.fillStyle = THEME.paper; g.fill(lau);
  if (la > 0.02) {
    const d = 0.03 + 0.11 * la;
    g.fillStyle = THEME.water;
    g.beginPath();
    g.moveTo(lx0, lbot - d); g.lineTo(lx0, lbot); g.lineTo(v.x1 + 0.1, lbot + (v.x1 - lx0) * slope); g.lineTo(v.x1 + 0.1, lbot + (v.x1 - lx0) * slope - d * 0.8);
    g.closePath(); g.fill();
    g.strokeStyle = rgba(THEME.paper, 0.85); g.lineWidth = 1.4 * px;
    g.setLineDash([0.1, 0.16]); g.lineDashOffset = -t * 1.5;
    g.beginPath(); g.moveTo(lx0 + 0.05, lbot - d * 0.5); g.lineTo(v.x1, lbot + (v.x1 - lx0) * slope - d * 0.45); g.stroke();
    g.setLineDash([]);
  }
  g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.3;
  g.beginPath(); g.moveTo(lx0, ltop - 0.02); g.lineTo(lx0, lbot); g.lineTo(v.x1 + 0.1, lbot + (v.x1 - lx0) * slope); g.stroke();
  // pump head and spout
  g.fillStyle = THEME.interior;
  g.beginPath(); g.moveTo(q.mx + hw - 0.01, spY - 0.09); g.lineTo(spX, spY - 0.05); g.lineTo(spX, spY + 0.1); g.lineTo(q.mx + hw - 0.01, spY + 0.09); g.closePath(); g.fill();
  if (flow > 0.02) { g.fillStyle = rgba(THEME.water, 0.9); g.fill(); }
  g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.3;
  g.beginPath(); g.moveTo(q.mx + hw, spY - 0.09); g.lineTo(spX, spY - 0.05); g.moveTo(spX, spY + 0.1); g.lineTo(q.mx + hw, spY + 0.09); g.stroke();
  g.fillStyle = THEME.ink;
  g.fillRect(q.mx - hw - 0.05, mainTop - 0.03, 2 * hw + 0.1, 0.06);
  if (flow > 0.02) {
    // the gush
    const wd = 0.04 + 0.15 * flow, reach = 0.1 + 0.45 * flow;
    g.strokeStyle = THEME.water; g.lineWidth = wd; g.lineCap = 'round';
    g.beginPath(); g.moveTo(spX - 0.02, spY + 0.03); g.quadraticCurveTo(spX + reach, spY + 0.03, spX + reach + 0.08, lbot - 0.05); g.stroke();
    g.strokeStyle = rgba(THEME.paper, 0.85); g.lineWidth = 1.4 * px;
    g.setLineDash([0.05, 0.08]); g.lineDashOffset = -t * 1.4;
    g.stroke(); g.setLineDash([]);
    g.strokeStyle = THEME.waterDeep; g.lineWidth = 1.4 * px;
    const r = rand('gush', 20);
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = frac(r[i] + t * 2.3), dir = (r[i + 6] - 0.4) * 2;
      const x = spX + reach + 0.08 + dir * a * 0.3, y = lbot - 0.08 - Math.sin(a * Math.PI) * 0.16 * flow;
      g.moveTo(x, y); g.lineTo(x + dir * 0.02, y + 0.03);
    }
    g.stroke(); g.lineCap = 'butt';
  }
}

// ---------------------------------------------------------------- coal

/** Which side of a furnace its coal heap lies on (-1 left, +1 right): the side with more free room. */
export function coalSide(R, f) {
  const free = (x, y) => !R.model.solid.has(key(x, y)) && R.plant.pipes?.[key(x, y)] == null && x >= 0 && x < R.site.w;
  const y = R.site.ground - 1;
  const l = (free(f.x - 1, y) ? 1 : 0) + (free(f.x - 2, y) ? 1 : 0), r = (free(f.x + 3, y) ? 1 : 0) + (free(f.x + 4, y) ? 1 : 0);
  return r > l ? 1 : -1;
}

export function drawCoal(R, f, side) {
  const { g, site, px, lw } = R;
  const frac0 = R.model.coalFrac;
  const gy = site.ground, cx = side > 0 ? f.x + 3.85 : f.x - 0.85, half = 0.78, H = 0.8;
  // where the full heap stood
  g.strokeStyle = rgba(THEME.sepia, 0.7); g.lineWidth = lw * 0.8; g.setLineDash([0.06, 0.06]);
  g.beginPath(); g.moveTo(cx - half, gy); g.quadraticCurveTo(cx - half * 0.3, gy - H * 1.25, cx, gy - H * 1.02); g.quadraticCurveTo(cx + half * 0.3, gy - H * 1.25, cx + half, gy); g.stroke();
  g.setLineDash([]);
  const N = 110, r = rand(f.id + 'heap', N * 4);
  const k = Math.sqrt(frac0);
  g.fillStyle = THEME.coal; g.strokeStyle = rgba(THEME.inkSoft, 0.9); g.lineWidth = 0.8 * px;
  const lumps = [];
  for (let i = 0; i < N; i++) {
    let u = r[i * 4] * 2 - 1, w = r[i * 4 + 1];
    if (w > 1 - Math.abs(u)) { u = Math.sign(u) * (1 - Math.abs(u)); w = 1 - w; }
    if (w + Math.abs(u) > k) continue;
    lumps.push([cx + u * half, gy - w * H, 0.055 + 0.04 * r[i * 4 + 2], r[i * 4 + 3]]);
  }
  lumps.sort((a, b) => a[1] - b[1]);
  for (const [x, y, rr, s] of lumps) {
    g.beginPath();
    for (let j = 0; j < 5; j++) {
      const a = s * TAU + (j * TAU) / 5, q = rr * (0.75 + 0.45 * frac(s * 7.3 + j * 0.37));
      const X = x + q * Math.cos(a), Y = Math.min(gy, y - rr * 0.5 + q * Math.sin(a));
      if (j) g.lineTo(X, Y); else g.moveTo(X, Y);
    }
    g.closePath(); g.fill(); g.stroke();
  }
}
