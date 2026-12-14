// Plant edits. Pure functions on the plant data (no DOM); they mutate the plant given.
// Placement rules come from engine/layout.js; this file only adds what an editor needs.
import {
  DIRS, DIR, key, unkey, bits, solidMap, cellsOf, footprint, pipeAllowed, placementProblem,
  SOLID, VESSEL, INSTRUMENT,
} from '../engine/layout.js';

export const TRACKS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const clone = (o) => JSON.parse(JSON.stringify(o));

const TEMPLATES = {
  cam: { type: 'valve', kind: 'cam', track: null, open: 1 },
  check: { type: 'valve', kind: 'check', dir: 'E' },
  boiler: { type: 'boiler' },
  furnace: { type: 'furnace', stoker: 250 },
  cylinder: { type: 'cylinder', size: 'L' },
  tank: { type: 'tank', size: 'S' },
  thermo: { type: 'thermo' },
  gauge: { type: 'gauge' },
};
const PREFIX = { boiler: 'b', furnace: 'f', cylinder: 'c', tank: 't', valve: 'v', thermo: 'i', gauge: 'i' };

/** The part a palette tool places ('cylinder-S' -> a small cylinder), or null for pipe/erase/select. */
export function templateFor(tool) {
  if (!tool) return null;
  const [name, size] = tool.split('-');
  const t = TEMPLATES[name];
  if (!t) return null;
  return size ? { ...t, size } : { ...t };
}

export const isFixed = (plant, id) => (plant.fixed || []).includes(id);
export const partById = (plant, id) => plant.parts.find((p) => p.id === id) || null;

export function newId(plant, type) {
  const pre = PREFIX[type] || 'p';
  const used = new Set(plant.parts.map((p) => p.id));
  let n = 1;
  while (used.has(pre + n)) n++;
  return pre + n;
}

/** Track letters that cam valves use, in order. */
export function tracksInUse(plant) {
  const used = new Set(plant.parts.filter((p) => p.type === 'valve' && p.kind === 'cam' && p.track).map((p) => p.track));
  return TRACKS.filter((t) => used.has(t));
}

export function firstFreeTrack(plant) {
  const used = new Set(tracksInUse(plant));
  return TRACKS.find((t) => !used.has(t)) || null;
}

/** Names of the directions a pipe cell links toward. */
export function linkDirs(plant, x, y) {
  const m = plant.pipes[key(x, y)] || 0;
  return DIRS.filter((d) => m & d.bit).map((d) => d.name);
}

/** The valve or instrument in a cell, else the vessel/furnace there, else null. */
export function partAt(plant, x, y) {
  const over = plant.parts.filter((p) => !SOLID.has(p.type) && p.x === x && p.y === y);
  return over.find((p) => p.type === 'valve') || over[0] || solidMap(plant).get(key(x, y)) || null;
}

/** A part from a tool, with its footprint centred on the pointer cell. */
export function ghostPart(plant, tool, cell) {
  const t = templateFor(tool);
  if (!t) return null;
  const [w, h] = footprint(t);
  const part = { ...t, id: '__ghost', x: cell.x - ((w - 1) >> 1), y: cell.y - ((h - 1) >> 1) };
  if (part.kind === 'cam') part.track = firstFreeTrack(plant);
  if (part.kind === 'check') part.dir = checkDir(plant, part);
  return part;
}

/** layout.js rules, plus: one valve or instrument per cell. */
export function canPlace(site, plant, part) {
  if (placementProblem(site, plant, part)) return false;
  if (!SOLID.has(part.type)) {
    return !plant.parts.some((p) => p.id !== part.id && !SOLID.has(p.type) && p.x === part.x && p.y === part.y);
  }
  return true;
}

function checkDir(plant, valve) {
  const dirs = linkDirs(plant, valve.x, valve.y);
  if (dirs.includes(valve.dir)) return valve.dir;
  return dirs.find((d) => d === 'E' || d === 'S') || dirs[0] || valve.dir || 'E';
}

function ensureTracks(plant) {
  const d = plant.drum;
  if (!d) return;
  d.tracks = d.tracks || {};
  for (const t of tracksInUse(plant)) {
    const s = d.tracks[t] || '';
    if (s.length !== d.slots) d.tracks[t] = (s + '0'.repeat(d.slots)).slice(0, d.slots);
  }
}

/**
 * Restore the invariants after any edit: every mask bit points at a pipe cell that
 * points back, or at a vessel cell; no empty masks; valves and instruments have a host.
 */
export function tidy(site, plant) {
  const solid = solidMap(plant);
  const pipes = plant.pipes;
  for (const k of Object.keys(pipes)) if (solid.has(k)) delete pipes[k];
  let again = true;
  while (again) {
    again = false;
    for (const k of Object.keys(pipes)) {
      const [x, y] = unkey(k);
      let m = pipes[k];
      for (const d of DIRS) {
        if (!(m & d.bit)) continue;
        const nk = key(x + d.dx, y + d.dy);
        const vessel = solid.has(nk) && VESSEL.has(solid.get(nk).type);
        const back = (pipes[nk] || 0) & d.opp;
        if (!vessel && !back) m &= ~d.bit;
      }
      if (m !== pipes[k] || !m) {
        again = true;
        if (m) pipes[k] = m; else delete pipes[k];
      }
    }
  }
  const fixed = new Set(plant.fixed || []);
  plant.parts = plant.parts.filter((p) => {
    if (fixed.has(p.id)) return true;
    const k = key(p.x, p.y);
    if (p.type === 'valve') return bits(pipes[k] || 0) === 2;
    if (INSTRUMENT.has(p.type)) return solid.has(k) || !!pipes[k];
    return true;
  });
  for (const p of plant.parts) if (p.type === 'valve' && p.kind === 'check') p.dir = checkDir(plant, p);
  ensureTracks(plant);
  return plant;
}

/** Add a part made by ghostPart(); returns its id. */
export function place(site, plant, ghost) {
  const part = { ...ghost, id: newId(plant, ghost.type) };
  if (part.kind === 'cam') part.track = firstFreeTrack(plant);
  plant.parts.push(part);
  tidy(site, plant);
  return part.id;
}

export function removePart(site, plant, id) {
  if (isFixed(plant, id) || !partById(plant, id)) return false;
  plant.parts = plant.parts.filter((p) => p.id !== id);
  tidy(site, plant);
  return true;
}

/** Move a part; instruments standing on a vessel go with it, pipes stay. */
export function movePart(site, plant, id, x, y) {
  const part = partById(plant, id);
  if (!part || isFixed(plant, id)) return false;
  const dx = x - part.x, dy = y - part.y;
  if (!dx && !dy) return false;
  if (SOLID.has(part.type)) {
    const mine = new Set(cellsOf(part).map(([a, b]) => key(a, b)));
    for (const p of plant.parts) {
      if (INSTRUMENT.has(p.type) && mine.has(key(p.x, p.y))) { p.x += dx; p.y += dy; }
    }
  }
  part.x = x; part.y = y;
  tidy(site, plant);
  return true;
}

export function flipCheck(plant, id) {
  const v = partById(plant, id);
  if (!v || v.kind !== 'check') return false;
  const dirs = linkDirs(plant, v.x, v.y);
  const other = dirs.find((d) => d !== v.dir);
  if (!other) return false;
  v.dir = other;
  return true;
}

export function setTrack(plant, id, track) {
  const v = partById(plant, id);
  if (!v || v.kind !== 'cam' || isFixed(plant, id)) return false;
  v.track = track || null;
  ensureTracks(plant);
  return true;
}

const valveAt = (plant, x, y) => plant.parts.some((p) => p.type === 'valve' && p.x === x && p.y === y);

/** What the pipe tool may do with a cell: 'pipe' (lay there), 'vessel' (connect to it), or null. */
export function pipeCellKind(site, plant, x, y) {
  const s = solidMap(plant).get(key(x, y));
  if (s) return VESSEL.has(s.type) ? 'vessel' : null;
  return pipeAllowed(site, plant, x, y) ? 'pipe' : null;
}

/**
 * One step of a pipe drag from cell a to the adjacent cell b. Returns null if the
 * pointer may not go there, else { changed } after linking the two cells.
 */
export function linkStep(site, plant, a, b) {
  const d = DIRS.find((q) => q.dx === b.x - a.x && q.dy === b.y - a.y);
  if (!d) return null;
  const ka = pipeCellKind(site, plant, a.x, a.y), kb = pipeCellKind(site, plant, b.x, b.y);
  if (!ka || !kb) return null;
  if (ka === 'vessel' && kb === 'vessel') return { changed: false };
  const sets = [];
  if (ka === 'pipe') sets.push([key(a.x, a.y), d.bit, a]);
  if (kb === 'pipe') sets.push([key(b.x, b.y), d.opp, b]);
  // a valve's cell keeps exactly two links
  for (const [k, bit, c] of sets) {
    if (!((plant.pipes[k] || 0) & bit) && valveAt(plant, c.x, c.y)) return null;
  }
  let changed = false;
  for (const [k, bit] of sets) {
    const m = plant.pipes[k] || 0;
    if (!(m & bit)) { plant.pipes[k] = m | bit; changed = true; }
  }
  return { changed };
}

/** Remove a pipe cell (with whatever sat on it). */
export function erasePipe(site, plant, x, y) {
  const k = key(x, y);
  if (!plant.pipes[k]) return false;
  if (plant.parts.some((p) => isFixed(plant, p.id) && !SOLID.has(p.type) && p.x === x && p.y === y)) return false;
  delete plant.pipes[k];
  tidy(site, plant);
  return true;
}

/** Everything that decides how the plant compiles, apart from the drum and the stoker rates. */
export function layoutKey(plant) {
  return JSON.stringify([plant.parts.map((p) => ({ ...p, stoker: 0 })), plant.pipes]);
}

export { DIR };
