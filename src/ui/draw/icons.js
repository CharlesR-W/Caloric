// Palette icons: the same drawings as the scene, at button size.
import { THEME } from '../theme.js';
import { E, S, W, footprint } from '../../engine/layout.js';
import { buildModel, restState } from './model.js';
import { drawPart } from './parts.js';
import { drawPipes, drawValve } from './pipes.js';
import { drawThermo, drawGauge } from './instruments.js';

const PARTS = {
  boiler: { type: 'boiler' }, furnace: { type: 'furnace' },
  'cylinder-L': { type: 'cylinder', size: 'L' }, 'cylinder-S': { type: 'cylinder', size: 'S' }, 'cylinder-P': { type: 'cylinder', size: 'P' },
  'tank-S': { type: 'tank', size: 'S' }, 'tank-M': { type: 'tank', size: 'M' },
  thermo: { type: 'thermo' }, gauge: { type: 'gauge' },
  cam: { type: 'valve', kind: 'cam', track: 'A' }, check: { type: 'valve', kind: 'check', dir: 'E' },
};
const SHOW = {
  boiler: { level: 0.55, steam: 0.6 }, furnace: { fire: 0.8 },
  cylinder: { x: 0.45, steam: 0.6, air: 0, linked: true }, tank: { level: 0.4, air: 0.6 },
  thermo: { value: 345 }, gauge: { value: 135000 },
};

export function drawIcon(target, tool) {
  const dpr = window.devicePixelRatio || 1;
  if (target.clientWidth && target.clientHeight) { target.width = Math.round(target.clientWidth * dpr); target.height = Math.round(target.clientHeight * dpr); }
  const Wd = target.width, Hd = target.height;
  const g = target.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, Wd, Hd);
  const def = PARTS[tool];
  const part = def ? { id: 'icon-' + tool, x: 0, y: 0, ...def } : null;
  const [w, h] = part ? footprint(part) : [1, 1];
  const pad = part && part.type === 'valve' ? 0.16 : 0.12;
  const c = Math.min(Wd / (w + 2 * pad), Hd / (h + 2 * pad));
  g.translate((Wd - w * c) / 2, (Hd - h * c) / 2); g.scale(c, c);
  const R = {
    g, c, px: 1 / c, lw: Math.max(1.1 * dpr, c / 34) / c, font: THEME.sans, time: 0.6, dt: 0, ui: {}, snap: null,
    site: { w, h, ground: h + 1 }, st: { phases: new Map() },
    plant: { parts: part ? [part] : [], pipes: tool === 'pipe' ? { '0,0': E | W | S } : part?.type === 'valve' ? { '0,0': E | W } : {} },
  };
  R.model = buildModel(R);
  g.lineCap = 'butt';
  if (tool === 'pipe' || part?.type === 'valve') drawPipes(R);
  if (!part) {
    g.strokeStyle = THEME.ink; g.fillStyle = THEME.ink; g.lineJoin = 'round';
    if (tool === 'select') {
      g.lineWidth = R.lw;
      g.beginPath();
      g.moveTo(0.28, 0.1); g.lineTo(0.28, 0.8); g.lineTo(0.45, 0.63); g.lineTo(0.57, 0.9); g.lineTo(0.67, 0.85); g.lineTo(0.55, 0.59); g.lineTo(0.78, 0.59); g.closePath();
      g.fill();
    } else if (tool === 'erase') {
      // india rubber, and the line it has taken out
      g.lineWidth = R.lw * 1.4;
      g.setLineDash([0.07, 0.07]); g.beginPath(); g.moveTo(0.06, 0.86); g.lineTo(0.5, 0.86); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.moveTo(0.56, 0.86); g.lineTo(0.94, 0.86); g.stroke();
      g.save(); g.translate(0.48, 0.47); g.rotate(-0.75);
      g.fillStyle = THEME.paper; g.beginPath(); g.roundRect(-0.36, -0.17, 0.72, 0.34, 0.05); g.fill(); g.stroke();
      g.fillStyle = THEME.sepia; g.beginPath(); g.roundRect(-0.36, -0.17, 0.28, 0.34, 0.05); g.fill(); g.stroke();
      g.restore();
    }
    return;
  }
  const s = { ...restState(null, null, part), ...(SHOW[part.type] || {}) };
  if (part.type === 'valve') drawValve(R, R.model.cells.get('0,0'), part, { open: part.kind === 'check' ? 0.5 : 1 });
  else if (part.type === 'thermo') drawThermo(R, part, s);
  else if (part.type === 'gauge') drawGauge(R, part, s);
  else drawPart(R, part, s);
}
