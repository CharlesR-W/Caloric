// Instruments, drawn where they are fixed: a mercury thermometer and a dial gauge.
import { THEME } from '../theme.js';
import { TAU, clamp } from './util.js';

function broken(R, cx, cy) {
  const { g, lw } = R;
  g.strokeStyle = THEME.fail; g.lineWidth = lw * 1.8; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx - 0.12, cy - 0.12); g.lineTo(cx + 0.12, cy + 0.12); g.moveTo(cx + 0.12, cy - 0.12); g.lineTo(cx - 0.12, cy + 0.12); g.stroke();
  g.lineCap = 'butt';
}

/** 0 to 150 C; the two ticks at the right are the lowest and highest of the last half minute. */
export function drawThermo(R, p, s) {
  const { g, px, lw } = R;
  const cx = p.x + 0.5, cy = p.y + 0.5;
  const y0 = cy + 0.22, y1 = cy - 0.34;              // 0 C and 150 C
  const yOf = (K) => y0 + (y1 - y0) * clamp(((K ?? 273.15) - 273.15) / 150);
  g.fillStyle = THEME.paper; g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.2;
  g.beginPath(); g.roundRect(cx - 0.19, cy - 0.43, 0.38, 0.86, 0.06); g.fill(); g.stroke();
  // scale
  g.strokeStyle = THEME.sepia; g.lineWidth = 1 * px;
  g.beginPath();
  for (let i = 0; i <= 6; i++) { const y = y0 + ((y1 - y0) * i) / 6; g.moveTo(cx - 0.14, y); g.lineTo(cx - (i % 2 ? 0.09 : 0.06), y); }
  g.stroke();
  g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.5;         // boiling point
  g.beginPath(); g.moveTo(cx - 0.15, yOf(373.15)); g.lineTo(cx - 0.055, yOf(373.15)); g.stroke();
  // glass
  g.fillStyle = '#fbf7ec'; g.strokeStyle = THEME.ink; g.lineWidth = lw;
  g.beginPath(); g.roundRect(cx - 0.035, y1 - 0.05, 0.07, y0 - y1 + 0.1, 0.035); g.fill(); g.stroke();
  g.beginPath(); g.arc(cx, y0 + 0.11, 0.075, 0, TAU); g.fill(); g.stroke();
  // mercury
  g.fillStyle = THEME.mercury;
  g.beginPath(); g.arc(cx, y0 + 0.11, 0.055, 0, TAU); g.fill();
  const ym = yOf(s.value);
  g.fillRect(cx - 0.02, ym, 0.04, y0 + 0.08 - ym);
  if (s.min != null && s.max != null) {
    g.fillStyle = THEME.ink;
    for (const K of [s.min, s.max]) {
      const y = yOf(K);
      g.beginPath(); g.moveTo(cx + 0.05, y); g.lineTo(cx + 0.14, y - 0.035); g.lineTo(cx + 0.14, y + 0.035); g.closePath(); g.fill();
    }
  }
  if (s.ok === false) broken(R, cx, cy);
}

/** 0 to 2 atm absolute over three quarters of a turn; the bold tick at the top is 1 atm. */
export function drawGauge(R, p, s) {
  const { g, px, lw } = R;
  const cx = p.x + 0.5, cy = p.y + 0.5, r = 0.36;
  const angOf = (pa) => Math.PI * 0.75 + Math.PI * 1.5 * clamp((pa ?? 101325) / 202650);
  g.fillStyle = THEME.paper; g.strokeStyle = THEME.ink; g.lineWidth = lw * 2;
  g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill(); g.stroke();
  g.fillStyle = '#fbf7ec'; g.lineWidth = lw * 0.8;
  g.beginPath(); g.arc(cx, cy, r - 0.05, 0, TAU); g.fill(); g.stroke();
  g.strokeStyle = THEME.sepia; g.lineWidth = 1 * px;
  g.beginPath();
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * 0.75 + (Math.PI * 1.5 * i) / 8, ri = r - (i % 2 ? 0.1 : 0.13);
    g.moveTo(cx + ri * Math.cos(a), cy + ri * Math.sin(a)); g.lineTo(cx + (r - 0.06) * Math.cos(a), cy + (r - 0.06) * Math.sin(a));
  }
  g.stroke();
  g.fillStyle = THEME.ink;
  g.beginPath(); g.moveTo(cx, cy - r + 0.16); g.lineTo(cx - 0.04, cy - r + 0.055); g.lineTo(cx + 0.04, cy - r + 0.055); g.closePath(); g.fill();
  if (s.min != null && s.max != null) {
    g.strokeStyle = THEME.inkSoft; g.lineWidth = lw * 1.6;
    g.beginPath(); g.arc(cx, cy, r - 0.085, angOf(s.min), angOf(s.max)); g.stroke();
  }
  const a = angOf(s.value);
  g.strokeStyle = THEME.ink; g.lineWidth = lw * 1.7; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx - 0.07 * Math.cos(a), cy - 0.07 * Math.sin(a)); g.lineTo(cx + (r - 0.1) * Math.cos(a), cy + (r - 0.1) * Math.sin(a)); g.stroke();
  g.lineCap = 'butt';
  g.beginPath(); g.arc(cx, cy, 0.04, 0, TAU); g.fill();
  if (s.ok === false) broken(R, cx, cy);
}
