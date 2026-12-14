// What is inside a vessel: steam, air, fog, water, wall droplets, jets at ports.
// Every function draws in cells and expects the caller to have clipped to the interior.
import { THEME } from '../theme.js';
import { TAU, clamp, frac, rand, sprites, blob, sat, rgba } from './util.js';

const MAXP = 150;

/**
 * Gas space. steam: kg/m3 (0.6 is atmospheric steam) as white puffs, air: kg/m3 (1.2 is
 * atmospheric) as dark specks, fog 0..1 as a grey veil with falling drizzle.
 */
export function drawGas(R, key, x, y, w, h, s) {
  if (w <= 0.01 || h <= 0.01) return;
  const { g, time: t, px } = R;
  const area = w * h;
  const steam = Math.max(0, s.steam || 0), air = Math.max(0, s.air || 0), fog = clamp(s.fog || 0);

  if (steam > 0.004) {
    g.fillStyle = '#fff';
    g.globalAlpha = 0.5 * sat(steam, 0.4);
    g.fillRect(x, y, w, h);
    const r = rand(key + 's', MAXP * 5);
    const want = Math.min(MAXP, (steam / 0.6) * (area * 8 + 2));
    const strength = 0.3 + 0.7 * clamp(steam / 0.5);
    const spr = sprites().puff;
    const rmax = Math.max(0.1, Math.min(0.42, Math.max(w, h) * 0.5));
    for (let i = 0; i < want; i++) {
      const j = i * 5;
      const a = clamp(want - i) * 0.85 * strength;
      const cx = x + w * r[j] + 0.13 * Math.sin(t * (0.5 + r[j + 4]) + TAU * r[j + 2]);
      const cy = y + h * r[j + 1] + 0.1 * Math.cos(t * (0.4 + 0.7 * r[j + 4]) + TAU * r[j + 3]);
      blob(g, spr, cx, cy, rmax * (0.6 + 0.5 * r[j + 3]), a);
    }
    g.globalAlpha = 1;
  }

  if (fog > 0.01) {
    g.fillStyle = '#dfe6e8';
    g.globalAlpha = 0.55 * fog;
    g.fillRect(x, y, w, h);
    const n = Math.min(320, Math.ceil(fog * area * 60));
    const r = rand(key + 'f', 320 * 3);
    g.globalAlpha = 0.5 + 0.4 * fog;
    g.strokeStyle = THEME.waterDeep; g.lineWidth = 1.3 * px; g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const fx = x + w * r[j] + 0.02 * Math.sin(t * 3 + i);
      const fy = y + h * frac(r[j + 1] + t * (0.5 + 0.6 * r[j + 2]) / Math.max(h, 0.4));
      g.moveTo(fx, fy); g.lineTo(fx - 0.008, fy + 0.055);
    }
    g.stroke();
    g.globalAlpha = 1; g.lineCap = 'butt';
  }

  if (air > 0.02) {
    const n = Math.min(260, (air / 1.2) * area * 15);
    const r = rand(key + 'a', 260 * 4);
    g.fillStyle = THEME.inkSoft;
    g.globalAlpha = 0.62;
    g.beginPath();
    const rad = Math.max(1.1 * px, 0.02);
    for (let i = 0; i < n; i++) {
      const j = i * 4;
      const ax = x + w * r[j] + 0.05 * Math.sin(t * (0.9 + r[j + 2]) + TAU * r[j + 3]);
      const ay = y + h * r[j + 1] + 0.05 * Math.cos(t * (0.7 + r[j + 3]) + TAU * r[j + 2]);
      g.moveTo(ax + rad, ay); g.arc(ax, ay, rad, 0, TAU);
    }
    g.fill();
    g.globalAlpha = 1;
  }
}

/** Liquid water filling the rectangle, with a surface line; `boil` 0..1 adds rising bubbles. */
export function drawWater(R, key, x, y, w, h, boil = 0) {
  if (h <= 0.004 || w <= 0) return;
  const { g, time: t, px } = R;
  g.fillStyle = THEME.water;
  g.fillRect(x, y, w, h);
  // engraver's water lines under the surface
  const r = rand(key + 'w', 120);
  g.strokeStyle = THEME.waterDeep; g.lineWidth = 1 * px; g.globalAlpha = 0.55;
  g.beginPath();
  const rows = Math.min(8, Math.floor(h / 0.11));
  for (let i = 0; i < rows; i++) {
    const yy = y + 0.09 + i * 0.11;
    const m = Math.max(1, Math.round(w * 1.6));
    for (let k = 0; k < m; k++) {
      const x0 = x + w * frac(r[(i * 7 + k * 3) % 120] + k / m);
      const len = 0.1 + 0.16 * r[(i * 5 + k) % 120];
      g.moveTo(x0, yy); g.lineTo(Math.min(x + w, x0 + len), yy);
    }
  }
  g.stroke();
  g.globalAlpha = 1;
  if (boil > 0.02) {
    const n = Math.min(60, Math.ceil(boil * w * h * 16) + 2);
    const b = rand(key + 'b', 60 * 3);
    g.strokeStyle = '#fff'; g.fillStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.2 * px;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const a = frac(b[j + 1] + t * (0.5 + 0.7 * b[j + 2]));
      const bx = x + w * b[j] + 0.03 * Math.sin(t * 5 + i);
      const by = y + h * (1 - a);
      const rr = (0.018 + 0.035 * b[j + 2]) * (0.5 + a);
      g.moveTo(bx + rr, by); g.arc(bx, by, rr, 0, TAU);
    }
    g.fill(); g.stroke();
  }
  // surface
  g.strokeStyle = THEME.waterDeep; g.lineWidth = 1.8 * px;
  g.beginPath();
  const amp = 0.008 + 0.02 * clamp(boil);
  for (let i = 0; i <= 12; i++) {
    const xx = x + (w * i) / 12;
    const yy = y + amp * Math.sin(xx * 9 + t * (2 + 6 * boil)) + amp * 0.6 * Math.sin(xx * 23 - t * 3);
    if (i) g.lineTo(xx, yy); else g.moveTo(xx, yy);
  }
  g.stroke();
}

/** Film and beads of water running down the inside of the walls at xl and xr, between y0 and y1. */
export function drawWet(R, key, xl, xr, y0, y1, wet) {
  wet = clamp(wet || 0);
  const H = y1 - y0;
  if (wet < 0.02 || H < 0.03) return;
  const { g, time: t, px } = R;
  const r = rand(key + 'd', 48 * 4);
  g.fillStyle = THEME.waterDeep; g.strokeStyle = THEME.waterDeep;
  // film
  g.globalAlpha = 0.35 + 0.65 * wet;
  const fw = 0.015 + 0.035 * wet, band = Math.min(0.2, (xr - xl) * 0.3);
  for (const [x0, x1] of [[xl, xl + band], [xr, xr - band]]) {
    const gr = g.createLinearGradient(x0, 0, x1, 0);
    gr.addColorStop(0, rgba(THEME.water, 0.55 * wet)); gr.addColorStop(1, rgba(THEME.water, 0));
    g.fillStyle = gr; g.globalAlpha = 1; g.fillRect(Math.min(x0, x1), y0, band, H);
  }
  g.fillStyle = THEME.waterDeep; g.globalAlpha = 0.35 + 0.65 * wet;
  g.fillRect(xl, y0, fw, H); g.fillRect(xr - fw, y0, fw, H);
  // beads and the trails they leave
  const want = Math.min(24, wet * (H * 7 + 2));
  for (let side = 0; side < 2; side++) {
    const wx = side ? xr : xl, dir = side ? -1 : 1;
    for (let i = 0; i < want; i++) {
      const j = (side * 24 + i) * 4;
      const a = clamp(want - i);
      const v = frac(r[j] + t * (0.1 + 0.22 * r[j + 1]) / Math.max(H, 0.5));
      const by = y0 + v * H;
      const rr = 0.036 + 0.03 * r[j + 2];
      const bx = wx + dir * (rr * 0.75 + fw * 0.5);
      g.globalAlpha = a * (0.55 + 0.45 * wet);
      g.beginPath();
      g.moveTo(bx - rr * 0.5, by - rr * 0.3);
      g.quadraticCurveTo(wx + dir * fw, by - rr * 3.6, wx + dir * fw * 0.6, by - rr * 4.6);
      g.quadraticCurveTo(bx + dir * rr * 0.2, by - rr * 2.2, bx + rr * 0.5, by - rr * 0.3);
      g.arc(bx, by, rr, -0.3, Math.PI + 0.3);
      g.fill();
      g.globalAlpha *= 0.9;
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(bx - rr * 0.3, by - rr * 0.1, Math.max(0.6 * px, rr * 0.28), 0, TAU); g.fill();
      g.fillStyle = THEME.waterDeep;
    }
  }
  g.globalAlpha = 1;
}

/** A jet entering a vessel through a port at (ox, oy) heading (dx, dy): water as spray, steam as a burst of puffs. */
export function drawJet(R, key, ox, oy, dx, dy, flow, isWater) {
  if (flow <= 0) return;
  const { g, time: t, px } = R;
  if (isWater) {
    // a fan of cold spray: a pale wedge with streaks flying out and drooping
    const k = sat(flow, 1.5);
    const N = 70, n = Math.ceil(N * k);
    const r = rand(key + 'j', N * 3);
    const path = (i, tau) => {
      const j = i * 3;
      const ang = (r[j + 1] - 0.5) * 1.25, sp = 2.6 + 2.4 * r[j + 2];
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const vx = (dx * ca - dy * sa) * sp, vy = (dx * sa + dy * ca) * sp;
      return [ox + vx * tau, oy + vy * tau + 2.6 * tau * tau, vx, vy + 5.2 * tau];
    };
    const grad = g.createRadialGradient(ox, oy, 0, ox, oy, 1.5);
    grad.addColorStop(0, rgba(THEME.water, 0.75 * k)); grad.addColorStop(1, rgba(THEME.water, 0));
    g.fillStyle = grad;
    const a0 = Math.atan2(dy, dx);
    g.beginPath(); g.moveTo(ox, oy); g.arc(ox, oy, 1.5, a0 - 0.55, a0 + 0.75); g.closePath(); g.fill();
    g.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      g.strokeStyle = pass ? THEME.paper : THEME.waterDeep; g.lineWidth = (pass ? 1.2 : 2.1) * px;
      g.globalAlpha = pass ? 0.9 : 0.65 + 0.35 * k;
      g.beginPath();
      for (let i = pass; i < n; i += 2) {
        const tau = frac(r[i * 3] + t * 2.3) * 0.5;
        const [X, Y, vx, vy] = path(i, tau), m = (0.06 + 0.05 * r[i * 3 + 2]) / Math.hypot(vx, vy);
        g.moveTo(X, Y); g.lineTo(X - vx * m, Y - vy * m);
      }
      g.stroke();
    }
    g.globalAlpha = 1; g.lineCap = 'butt';
  } else {
    const k = sat(flow, 0.15);
    const spr = sprites().puff;
    for (let i = 0; i < 5; i++) {
      const age = frac(i / 5 + t * 1.6);
      blob(g, spr, ox + dx * age * 0.8, oy + dy * age * 0.8, 0.1 + 0.22 * age, (1 - age) * 0.8 * k);
    }
    g.globalAlpha = 1;
  }
}
