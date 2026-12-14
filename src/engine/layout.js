// Geometry rules shared by the editor, the renderer and the engine.
// Cells: x right, y down. Pipe masks: bit 1 = N, 2 = E, 4 = S, 8 = W.

export const N = 1, E = 2, S = 4, W = 8;
export const DIRS = [
  { bit: N, name: 'N', dx: 0, dy: -1, opp: S },
  { bit: E, name: 'E', dx: 1, dy: 0, opp: W },
  { bit: S, name: 'S', dx: 0, dy: 1, opp: N },
  { bit: W, name: 'W', dx: -1, dy: 0, opp: E },
];
export const DIR = Object.fromEntries(DIRS.map((d) => [d.name, d]));

export const key = (x, y) => `${x},${y}`;
export const unkey = (k) => k.split(',').map(Number);

/** Footprints, in cells [w, h]. Valves and instruments are 1x1 overlays. */
export const SIZES = {
  boiler: { _: [3, 2] },
  furnace: { _: [3, 1] },
  cylinder: { L: [2, 3], S: [1, 3], P: [1, 2] },
  tank: { S: [1, 2], M: [2, 2] },
  valve: { _: [1, 1] },
  thermo: { _: [1, 1] },
  gauge: { _: [1, 1] },
};

/** Parts that fill their cells (nothing else may share them). */
export const SOLID = new Set(['boiler', 'furnace', 'cylinder', 'tank']);
/** Parts that hold fluid and accept pipe connections. */
export const VESSEL = new Set(['boiler', 'cylinder', 'tank']);
export const INSTRUMENT = new Set(['thermo', 'gauge']);

export function footprint(part) {
  const t = SIZES[part.type];
  if (!t) return [1, 1];
  return t[part.size] || t._ || Object.values(t)[0];
}

export function cellsOf(part) {
  const [w, h] = footprint(part);
  const out = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push([part.x + i, part.y + j]);
  return out;
}

/** Cells the site itself occupies: the beam's pillar. */
export function pillarCells(site) {
  const out = [];
  if (!site.beam) return out;
  for (let y = site.beam.y + 1; y < site.ground; y++) out.push([site.beam.x, y]);
  return out;
}

export function isLeat(site, x, y) {
  return !!site.leat && site.leat.cells.some(([a, b]) => a === x && b === y);
}

/** Map from cell key to the solid part there. */
export function solidMap(plant) {
  const m = new Map();
  for (const p of plant.parts) if (SOLID.has(p.type)) for (const [x, y] of cellsOf(p)) m.set(key(x, y), p);
  return m;
}

/**
 * Beam linkage of a cylinder, or null. `arm` is metres from the pivot
 * (positive), `side` is -1 left of the pivot, +1 right.
 */
export function beamLink(site, plant, cyl) {
  const b = site.beam;
  if (!b || cyl.type !== 'cylinder') return null;
  const [w] = footprint(cyl);
  const cx = cyl.x + w / 2; // centre line, in cell-edge units
  const px = b.x + 0.5;
  const arm = Math.abs(cx - px);
  if (arm < 1 || arm > b.reach + 1e-9) return null;
  if (cyl.y <= b.y) return null;
  // the rod needs clear cells between the cylinder top and the beam
  const solid = solidMap(plant);
  for (let y = b.y + 1; y < cyl.y; y++) {
    for (let i = 0; i < w; i++) {
      const k = key(cyl.x + i, y);
      if (solid.has(k) || plant.pipes?.[k]) return null;
    }
  }
  return { arm, side: cx < px ? -1 : 1 };
}

/** Can `part` stand where it is? Returns null or a reason string. */
export function placementProblem(site, plant, part) {
  const solid = solidMap({ parts: plant.parts.filter((p) => p.id !== part.id) });
  const pillar = new Set(pillarCells(site).map(([x, y]) => key(x, y)));
  if (SOLID.has(part.type)) {
    for (const [x, y] of cellsOf(part)) {
      if (x < 0 || y < 0 || x >= site.w || y >= site.ground) return 'outside';
      const k = key(x, y);
      if (solid.has(k) || pillar.has(k) || plant.pipes?.[k] || isLeat(site, x, y)) return 'occupied';
      if (site.mine && x >= site.mine.x - 1) return 'occupied';
      if (site.beam && y <= site.beam.y) return 'occupied';
    }
    return null;
  }
  const k = key(part.x, part.y);
  if (part.type === 'valve') {
    const m = plant.pipes?.[k] || 0;
    if (bits(m) !== 2) return 'needs-pipe';
    if (plant.parts.some((p) => p.id !== part.id && p.type === 'valve' && p.x === part.x && p.y === part.y)) return 'occupied';
    return null;
  }
  if (INSTRUMENT.has(part.type)) {
    if (!solid.has(k) && !plant.pipes?.[k]) return 'needs-host';
    return null;
  }
  return null;
}

export function bits(m) {
  return (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
}

/** May a pipe occupy this cell? */
export function pipeAllowed(site, plant, x, y) {
  if (x < 0 || y < 0 || x >= site.w || y >= site.ground) return false;
  if (site.beam && y <= site.beam.y) return false;
  if (site.mine && x >= site.mine.x - 1) return false;
  const k = key(x, y);
  if (pillarCells(site).some(([a, b]) => a === x && b === y)) return false;
  return !solidMap(plant).has(k);
}

/** Problems with the whole plant: [{ kind, cells, partId }]. */
export function validate(site, plant) {
  const out = [];
  for (const p of plant.parts) {
    const why = placementProblem(site, plant, p);
    if (why) out.push({ kind: why, cells: cellsOf(p), partId: p.id });
    if (p.type === 'cylinder' && !beamLink(site, plant, p)) {
      out.push({ kind: 'not-under-beam', cells: cellsOf(p), partId: p.id });
    }
  }
  return out;
}
