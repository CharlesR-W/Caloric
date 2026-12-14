// Small shared helpers for the canvas renderer: maths, seeded randoms, soft sprites.
export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const frac = (v) => v - Math.floor(v);
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
/** 0 at v = 0, tends to 1; `k` is the value that gives about 0.63. */
export const sat = (v, k) => 1 - Math.exp(-Math.max(0, v) / k);

export function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const cache = new Map();
/** `n` uniform randoms in [0,1), fixed for a given key: particles keep their places from frame to frame. */
export function rand(key, n) {
  const k = key + '#' + n;
  let a = cache.get(k);
  if (!a) {
    a = new Float32Array(n);
    let s = hashStr(String(key)) || 1;
    for (let i = 0; i < n; i++) {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      a[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    if (cache.size > 4000) cache.clear();
    cache.set(k, a);
  }
  return a;
}

let SPR = null;
/** Soft round sprites: `puff` (steam inside a vessel), `cloud` (steam in the open, with a shaded rim), `smoke`. */
export function sprites() {
  if (SPR) return SPR;
  const mk = (stops) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const x = cv.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    return cv;
  };
  SPR = {
    puff: mk([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,0.8)'], [1, 'rgba(255,255,255,0)']]),
    cloud: mk([[0, 'rgba(255,255,255,1)'], [0.72, 'rgba(255,255,255,0.97)'], [1, 'rgba(255,255,255,0)']]),
    shade: mk([[0, 'rgba(92,80,68,0.7)'], [0.7, 'rgba(92,80,68,0.6)'], [1, 'rgba(92,80,68,0)']]),
    smoke: mk([[0, 'rgba(43,38,34,0.8)'], [0.5, 'rgba(43,38,34,0.38)'], [1, 'rgba(43,38,34,0)']]),
  };
  return SPR;
}

export function blob(g, spr, x, y, r, a) {
  if (a <= 0.012 || r <= 0) return;
  g.globalAlpha = a > 1 ? 1 : a;
  g.drawImage(spr, x - r, y - r, 2 * r, 2 * r);
}

/** A white cloud that reads on cream paper: every blob's shadow first, then the white bodies. items: [x, y, r, alpha]. */
export function plume(g, items) {
  const { cloud, shade } = sprites();
  for (const [x, y, r, a] of items) blob(g, shade, x, y, r * 1.14, a * 0.6);
  for (const [x, y, r, a] of items) blob(g, cloud, x, y, r, a * 1.6);
  g.globalAlpha = 1;
}

/** 45 degree hatching over a rectangle; the caller clips and sets the stroke. */
export function hatch(g, x, y, w, h, gap) {
  g.beginPath();
  for (let d = -h; d < w; d += gap) { g.moveTo(x + d, y + h); g.lineTo(x + d + h, y); }
  g.stroke();
}

/** Points spaced along a rounded rectangle (radii [tl, tr, br, bl]), for rivets. */
export function roundRectPoints(x, y, w, h, rad, gap) {
  const [tl, tr, br, bl] = rad;
  const segs = [
    ['l', x + tl, y, x + w - tr, y], ['a', x + w - tr, y + tr, tr, -Math.PI / 2],
    ['l', x + w, y + tr, x + w, y + h - br], ['a', x + w - br, y + h - br, br, 0],
    ['l', x + w - br, y + h, x + bl, y + h], ['a', x + bl, y + h - bl, bl, Math.PI / 2],
    ['l', x, y + h - bl, x, y + tl], ['a', x + tl, y + tl, tl, Math.PI],
  ];
  const out = [];
  let carry = gap / 2;
  for (const s of segs) {
    const len = s[0] === 'l' ? Math.hypot(s[3] - s[1], s[4] - s[2]) : s[3] * Math.PI / 2;
    let d = carry;
    for (; d < len; d += gap) {
      const t = len ? d / len : 0;
      if (s[0] === 'l') out.push([lerp(s[1], s[3], t), lerp(s[2], s[4], t)]);
      else { const a = s[4] + t * Math.PI / 2; out.push([s[1] + s[3] * Math.cos(a), s[2] + s[3] * Math.sin(a)]); }
    }
    carry = d - len;
  }
  return out;
}

/** Upright text at a point of the scaled scene (sizes in cells). */
export function label(R, txt, x, y, size, color) {
  const { g, c } = R;
  g.save();
  g.translate(x, y); g.scale(1 / c, 1 / c);
  g.font = `700 ${Math.max(6, size * c)}px ${R.font}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(txt, 0, size * c * 0.06);
  g.restore();
}
