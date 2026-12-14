// Vessels and the furnace, drawn in section. Units are cells; (p.x, p.y) is the top-left of the footprint.
import { THEME } from '../theme.js';
import { footprint } from '../../engine/layout.js';
import { TAU, clamp, frac, rand, sprites, blob, plume, hatch, roundRectPoints, rgba, sat } from './util.js';
import { drawGas, drawWater, drawWet, drawJet } from './contents.js';

function ironHatch(R, x, y, w, h) {
  const { g, px } = R;
  g.strokeStyle = rgba(THEME.paper, 0.2); g.lineWidth = 1 * px;
  hatch(g, x, y, w, h, Math.max(0.055, 3.2 * px));
}

function jets(R, p) {
  for (const [i, q] of (R.model?.ports.get(p.id) || []).entries()) {
    if (q.flow > 0) drawJet(R, p.id + i, q.x, q.y, q.dx, q.dy, q.water ? q.flow : q.flow * q.steam, q.water);
  }
}

function rivets(R, pts) {
  const { g, px } = R;
  g.fillStyle = rgba(THEME.paper, 0.75);
  g.beginPath();
  const r = Math.max(0.9 * px, 0.016);
  for (const [x, y] of pts) { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); }
  g.fill();
}

// ---------------------------------------------------------------- cylinder

export function cylGeom(p) {
  const [w, h] = footprint(p);
  const t = w > 1 ? 0.13 : 0.1;
  const xo = p.x + 0.05, xo2 = p.x + w - 0.05, top = p.y + 0.08, bot = p.y + h - 0.04;
  return { w, h, t, xo, xo2, xl: xo + t, xr: xo2 - t, top, bot, floor: bot - 0.17, stroke: h - 1, clr: 0.26, pt: 0.2, cx: p.x + w / 2 };
}
/** y of the piston's lower face. */
export const pistonY = (q, x) => q.floor - q.clr - clamp(x) * q.stroke;
/** y of the top of the piston rod, where the chain from the beam takes hold. */
export const rodTopY = (p, s) => pistonY(cylGeom(p), s.x) - 0.2 - 0.9;

function drawCylinder(R, p, s) {
  const { g, px, lw } = R;
  const q = cylGeom(p);
  const pb = pistonY(q, s.x), ptop = pb - q.pt, iw = q.xr - q.xl;

  // above the piston: open to the air
  g.fillStyle = THEME.paper;
  g.fillRect(q.xl, q.top, iw, ptop - q.top);
  g.save();
  g.beginPath(); g.rect(q.xl, q.top, iw, ptop - q.top); g.clip();
  drawGas(R, p.id + 'open', q.xl, q.top - 0.1, iw, q.floor - q.top, { air: 1.2 });
  g.restore();

  // under the piston
  g.save();
  g.beginPath(); g.rect(q.xl, pb, iw, q.floor - pb); g.clip();
  g.fillStyle = THEME.interior; g.fillRect(q.xl, pb, iw, q.floor - pb);
  const surf = q.floor - clamp(s.level) * (q.floor - pb);
  drawGas(R, p.id, q.xl, pb, iw, surf - pb, s);
  jets(R, p);
  drawWater(R, p.id, q.xl, surf, iw, q.floor - surf);
  drawWet(R, p.id, q.xl, q.xr, pb, surf, s.wet);
  g.restore();

  // iron: walls, floor, lip
  const wall = new Path2D();
  wall.rect(q.xo, q.top, q.t, q.bot - q.top);
  wall.rect(q.xr, q.top, q.t, q.bot - q.top);
  wall.rect(q.xo, q.floor, q.xo2 - q.xo, q.bot - q.floor);
  wall.rect(q.xo - 0.04, q.top, q.t + 0.04, 0.07);
  wall.rect(q.xr, q.top, q.t + 0.04, 0.07);
  g.fillStyle = THEME.iron; g.fill(wall);
  g.save(); g.clip(wall); ironHatch(R, p.x, p.y, q.w, q.h); g.restore();

  // piston with its packing
  g.fillStyle = THEME.ink;
  g.fillRect(q.xl + 0.012, ptop, iw - 0.024, q.pt);
  g.fillStyle = THEME.sepia;
  g.fillRect(q.xl + 0.012, ptop + 0.055, iw - 0.024, 0.035);
  g.fillRect(q.xl + 0.012, ptop + 0.12, iw - 0.024, 0.03);

  const rw = 0.035;
  if (s.linked !== false) {
    g.fillStyle = THEME.ink;
    g.fillRect(q.cx - rw, ptop - 0.9, rw * 2, 0.9);
    g.fillRect(q.cx - 0.09, ptop - 0.05, 0.18, 0.05);
    g.beginPath(); g.arc(q.cx, ptop - 0.9, 0.055, 0, TAU); g.fill();
  } else {
    // not hanging from the beam: a stub with an empty eye, and a struck-out chain above
    g.fillStyle = THEME.ink;
    g.fillRect(q.cx - rw, ptop - 0.3, rw * 2, 0.3);
    g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.3;
    g.fillStyle = THEME.paper;
    g.beginPath(); g.arc(q.cx, ptop - 0.36, 0.07, 0, TAU); g.fill(); g.stroke();
    const my = Math.min(p.y - 0.28, ptop - 0.75);
    g.strokeStyle = THEME.inkSoft; g.lineWidth = lw * 1.6;
    g.setLineDash([0.07, 0.05]);
    g.beginPath(); g.moveTo(q.cx, my - 0.36); g.lineTo(q.cx, my - 0.08); g.stroke();
    g.setLineDash([]);
    g.strokeStyle = THEME.fail; g.lineWidth = lw * 1.8; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(q.cx - 0.1, my - 0.02); g.lineTo(q.cx + 0.1, my + 0.18);
    g.moveTo(q.cx + 0.1, my - 0.02); g.lineTo(q.cx - 0.1, my + 0.18);
    g.stroke(); g.lineCap = 'butt';
  }
}

// ---------------------------------------------------------------- boiler

function shell(R, p, x, y, w, h, rad, t, drawInside) {
  const { g } = R;
  g.fillStyle = THEME.iron;
  g.beginPath(); g.roundRect(x, y, w, h, rad); g.fill();
  g.save();
  g.beginPath(); g.roundRect(x, y, w, h, rad); g.clip();
  ironHatch(R, x, y, w, h);
  g.restore();
  rivets(R, roundRectPoints(x + t / 2, y + t / 2, w - t, h - t, rad.map((r) => Math.max(0.01, r - t / 2)), 0.17));
  const inner = rad.map((r) => Math.max(0.02, r - t));
  g.save();
  g.beginPath(); g.roundRect(x + t, y + t, w - 2 * t, h - 2 * t, inner); g.clip();
  g.fillStyle = THEME.interior; g.fillRect(x, y, w, h);
  drawInside(x + t, y + t, w - 2 * t, h - 2 * t);
  g.restore();
}

function drawBoiler(R, p, s) {
  const { g, px, lw, time: t } = R;
  const x = p.x + 0.05, y = p.y + 0.1, w = 2.9, h = 1.87, th = 0.08;
  const fire = R.model?.fireUnder.get(p.id) || 0;
  const hot = (s.T ?? 373) > 369;
  const boil = hot ? Math.max(clamp(((s.wallT ?? s.T) - s.T) / 6), fire * 0.8) : fire * 0.1;
  shell(R, p, x, y, w, h, [0.5, 0.5, 0.14, 0.14], th, (ix, iy, iw, ih) => {
    const surf = iy + ih * (1 - clamp(s.level));
    drawGas(R, p.id, ix, iy, iw, surf - iy, s);
    jets(R, p);
    drawWater(R, p.id, ix, surf, iw, iy + ih - surf, boil);
  });
  // safety valve: a weighted lever on a seat; it lifts and blows when relief > 0
  const k = sat(s.relief || 0, 0.03);
  const vx = p.x + 1, vy = y;
  if (k > 0.02) {
    const items = [];
    for (let i = 0; i < 10; i++) {
      const a = frac(i / 10 + t * 0.9);
      items.push([vx + 0.02 + 0.35 * a * Math.sin(i * 2.4 + t), vy - 0.1 - a * (0.9 + 0.9 * k), 0.07 + 0.3 * a, Math.pow(1 - a, 1.3) * k]);
    }
    plume(g, items.sort((u, v) => v[2] - u[2]));
  }
  g.fillStyle = THEME.ink;
  g.fillRect(vx - 0.06, vy - 0.035, 0.12, 0.06);
  g.save();
  g.translate(vx - 0.15, vy - 0.075);
  g.rotate(-k * (0.2 + 0.05 * Math.sin(t * 31)));
  g.fillRect(0, -0.014, 0.62, 0.028);
  g.fillRect(0.12, 0, 0.06, 0.03 + 0.0);
  g.beginPath(); g.arc(0.56, 0.05, 0.075, 0, TAU); g.fill();
  g.restore();
  g.fillRect(vx - 0.17, vy - 0.09, 0.035, 0.1);
}

// ---------------------------------------------------------------- tank

function drawTank(R, p, s) {
  const [w, h] = footprint(p);
  shell(R, p, p.x + 0.06, p.y + 0.06, w - 0.12, h - 0.12, [0.16, 0.16, 0.16, 0.16], 0.08, (ix, iy, iw, ih) => {
    const surf = iy + ih * (1 - clamp(s.level));
    drawGas(R, p.id, ix, iy, iw, surf - iy, s);
    jets(R, p);
    drawWater(R, p.id, ix, surf, iw, iy + ih - surf);
    drawWet(R, p.id, ix, ix + iw, iy + 0.06, surf, s.wet);
  });
}

// ---------------------------------------------------------------- furnace

function drawFurnace(R, p, s) {
  const { g, px, lw, time: t } = R;
  const fire = clamp(s.fire || 0);
  const x0 = p.x + 0.03, y0 = p.y + 0.02, x1 = p.x + 2.97, y1 = p.y + 0.98;
  const fx0 = p.x + 0.36, fx1 = p.x + 2.64, grate = p.y + 0.64, ash = p.y + 0.9;
  // brick setting
  g.fillStyle = THEME.paperDark;
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.strokeStyle = THEME.sepia; g.lineWidth = 0.9 * px;
  g.beginPath();
  for (let i = 1; i < 6; i++) {
    const yy = y0 + (i * (y1 - y0)) / 6;
    g.moveTo(x0, yy); g.lineTo(x1, yy);
  }
  for (let i = 0; i < 6; i++) {
    const ya = y0 + (i * (y1 - y0)) / 6, yb = ya + (y1 - y0) / 6;
    for (let xx = x0 + (i % 2 ? 0.12 : 0.26); xx < x1; xx += 0.28) { g.moveTo(xx, ya); g.lineTo(xx, yb); }
  }
  g.stroke();
  // firebox, open above to whatever stands on the furnace
  g.fillStyle = '#2c2723';
  g.fillRect(fx0, p.y, fx1 - fx0, ash - p.y);
  g.save();
  g.beginPath(); g.rect(fx0, p.y, fx1 - fx0, ash - p.y); g.clip();
  if (fire > 0.01) {
    const gr = g.createLinearGradient(0, grate, 0, p.y);
    gr.addColorStop(0, rgba(THEME.ember, 0.75 * fire)); gr.addColorStop(1, rgba(THEME.fire, 0.12 * fire));
    g.fillStyle = gr; g.fillRect(fx0, p.y, fx1 - fx0, grate - p.y);
    // flames
    const r = rand(p.id + 'fl', 60);
    for (let pass = 0; pass < 2; pass++) {
      g.fillStyle = pass ? THEME.ember : THEME.fire;
      g.beginPath();
      const n = 11;
      for (let i = 0; i < n; i++) {
        const cx = fx0 + ((i + 0.5) / n) * (fx1 - fx0) + 0.03 * Math.sin(t * 7 + i * 1.7);
        const fl = 0.55 + 0.45 * Math.sin(t * (9 + 5 * r[i]) + TAU * r[i + 20]) * Math.sin(t * 3.1 + i);
        const hgt = (0.12 + 0.62 * fire) * (0.55 + 0.45 * fl) * (0.75 + 0.5 * r[i + 40]) * (pass ? 0.55 : 1);
        const wd = (0.09 + 0.05 * fire) * (pass ? 0.6 : 1);
        const lean = 0.06 * Math.sin(t * 5 + i * 2.1);
        g.moveTo(cx - wd, grate);
        g.quadraticCurveTo(cx - wd * 1.1, grate - hgt * 0.5, cx + lean, grate - hgt);
        g.quadraticCurveTo(cx + wd * 1.1, grate - hgt * 0.5, cx + wd, grate);
        g.closePath();
      }
      g.fill();
    }
    g.fillStyle = rgba(THEME.fire, 0.3 * fire);
    g.fillRect(fx0, grate, fx1 - fx0, ash - grate);
  }
  // coals on the grate
  const c = rand(p.id + 'co', 80);
  for (let i = 0; i < 22; i++) {
    const cx = fx0 + 0.05 + ((i + c[i]) / 22) * (fx1 - fx0 - 0.1), rr = 0.035 + 0.03 * c[i + 22];
    g.fillStyle = THEME.coal;
    g.beginPath(); g.arc(cx, grate - rr * 0.7, rr, 0, TAU); g.fill();
    if (fire > 0.05) {
      g.fillStyle = rgba(i % 3 ? THEME.fire : THEME.ember, clamp(fire * (0.5 + 0.5 * Math.sin(t * 3 + i * 1.3))));
      g.beginPath(); g.arc(cx + rr * 0.2, grate - rr * 0.5, rr * 0.5, 0, TAU); g.fill();
    }
  }
  g.restore();
  // grate bars
  g.fillStyle = THEME.ink;
  for (let xx = fx0 + 0.03; xx < fx1 - 0.04; xx += 0.11) g.fillRect(xx, grate, 0.055, 0.05);
  g.strokeStyle = THEME.ink; g.lineWidth = lw;
  g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  g.beginPath(); g.moveTo(fx0, p.y); g.lineTo(fx0, ash); g.lineTo(fx1, ash); g.lineTo(fx1, p.y); g.stroke();
}

/** Smoke from a furnace; drawn late so it passes in front of its neighbours. */
export function drawSmoke(R, p, s, side) {
  const fire = clamp(s.fire || 0);
  if (fire < 0.03) return;
  const { g, time: t } = R;
  const spr = sprites().smoke;
  const r = rand(p.id + 'sm', 40);
  const ox = side > 0 ? p.x + 3.02 : p.x - 0.02, oy = p.y + 0.08;
  g.fillStyle = THEME.ink;
  g.fillRect(side > 0 ? p.x + 2.97 : p.x - 0.09, p.y + 0.02, 0.12, 0.14);
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = frac(i / n + t * 0.22);
    const sway = 0.25 * Math.sin(a * 5 + i * 1.9 + t * 0.6) * a;
    blob(g, spr, ox + side * (0.08 + 0.35 * a) + sway, oy - a * 3.4, 0.08 + 0.42 * a + 0.05 * r[i], (1 - a) * (0.25 + 0.55 * fire) * Math.min(1, a * 8));
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- dispatch

export function drawPart(R, p, s) {
  if (p.type === 'cylinder') drawCylinder(R, p, s);
  else if (p.type === 'boiler') drawBoiler(R, p, s);
  else if (p.type === 'tank') drawTank(R, p, s);
  else if (p.type === 'furnace') drawFurnace(R, p, s);
}
