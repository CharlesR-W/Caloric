// Turns a site and a plant into a network: nodes (vessels, pipe runs that
// need their own volume, the atmosphere, the leat) and flow paths (valves
// and direct pipe links). See docs/MVP.md section 2 for the rules.
import { DIRS, DIR, key, unkey, footprint, solidMap, beamLink, isLeat, validate, VESSEL, INSTRUMENT } from './layout.js';

export const A_PIPE = 0.0314; // m2, a 200 mm pipe; each pipe cell is 1 m long

/** Interior geometry. Af: floor area m2, H: height m, Aw: wetted wall m2. */
export const GEOM = {
  boiler: { _: { V: 5, Af: 2.5, H: 2, Aw: 14 } },
  tank: { S: { V: 0.6, Af: 0.3, H: 2, Aw: 5 }, M: { V: 2, Af: 1, H: 2, Aw: 10 } },
  cylinder: {
    L: { A: 0.785, stroke: 2, clear: 0.15, per: 3.14 },
    S: { A: 0.283, stroke: 2, clear: 0.15, per: 1.885 },
    P: { A: 0.196, stroke: 1, clear: 0.04, per: 1.571 },
  },
};
export const geomOf = (part) => { const g = GEOM[part.type]; return g && (g[part.size] || g._ || Object.values(g)[0]); };

const ORDER = ['N', 'W', 'E', 'S']; // a valve's flow is positive from its first side to its second

export function compile(site, plant) {
  const problems = validate(site, plant);
  const pipes = plant.pipes || {};
  const solid = solidMap(plant);
  const valveAt = new Map();
  for (const p of plant.parts) if (p.type === 'valve') valveAt.set(key(p.x, p.y), p);

  const nodes = [];       // { kind: 'vessel'|'run'|'atm'|'leat', part, volume }
  const ATM = 0, LEAT = 1;
  nodes.push({ kind: 'atm' }, { kind: 'leat' });
  const vesselNode = new Map();
  for (const p of plant.parts) if (VESSEL.has(p.type)) { vesselNode.set(p.id, nodes.length); nodes.push({ kind: 'vessel', part: p, dead: 0 }); }

  // what a mask bit at a pipe cell leads to
  const linkOf = (x, y, d) => {
    const nx = x + d.dx, ny = y + d.dy, nk = key(nx, ny);
    if ((pipes[nk] || 0) & d.opp && !solid.has(nk)) return { type: 'pipe', x: nx, y: ny, k: nk };
    const s = solid.get(nk);
    if (s && VESSEL.has(s.type)) {
      const [, h] = footprint(s), g = geomOf(s);
      const top = s.type === 'cylinder' ? h : g.H;
      // a pump churns what it holds: its ports take water and air together, wherever they sit
      const height = s.type === 'cylinder' && s.size === 'P' ? null : d.name === 'N' ? 0 : d.name === 'S' ? top : s.y + h - (y + 0.5);
      return { type: 'port', vessel: s.id, height };
    }
    return null;
  };
  const links = new Map(); // cell key -> [{ dir, ...link }]
  for (const k of Object.keys(pipes)) {
    if (solid.has(k)) continue;
    const [x, y] = unkey(k), out = [];
    for (const d of DIRS) if (pipes[k] & d.bit) { const l = linkOf(x, y, d); if (l) out.push({ dir: d.name, ...l }); }
    links.set(k, out);
  }

  // runs: connected pipe cells, cut at valve cells
  const runOf = new Map(), runs = [];
  for (const k of links.keys()) {
    if (runOf.has(k) || valveAt.has(k)) continue;
    const run = { cells: [], ports: [], mouths: [], sides: [], node: -1, host: null };
    const stack = [k]; runOf.set(k, run);
    while (stack.length) {
      const c = stack.pop(), [x, y] = unkey(c), ls = links.get(c);
      run.cells.push([x, y]);
      for (const l of ls) {
        if (l.type === 'port') run.ports.push({ x, y, side: l.dir, vessel: l.vessel, height: l.height });
        else if (valveAt.has(l.k)) run.sides.push({ x, y, side: l.dir, valve: valveAt.get(l.k).id });
        else if (!runOf.has(l.k)) { runOf.set(l.k, run); stack.push(l.k); }
      }
      if (ls.length === 1) run.mouths.push({ x, y, side: DIRS.find((d) => d.bit === DIR[ls[0].dir].opp).name, leat: isLeat(site, x, y) });
    }
    runs.push(run);
  }

  const paths = [];  // { kind, id, a, b, area, part, passes }; an end is { node, h, mouth }
  for (const run of runs) {
    const real = new Set([...run.ports.map((p) => 'v:' + p.vessel), ...run.mouths.map((m) => (m.leat ? 'leat' : 'atm'))]);
    if (real.size === 1 && run.ports.length === 1) { // a dead leg; a loop between two ports keeps its own volume and both heights
      const pt = run.ports[0];
      run.node = vesselNode.get(pt.vessel); run.host = { node: run.node, h: pt.height };
      nodes[run.node].dead += run.cells.length * A_PIPE;
    } else if (real.size === 1 && !run.ports.length) {
      const leat = run.mouths[0].leat;
      run.node = leat ? LEAT : ATM; run.host = { node: run.node, h: null, mouth: leat ? 'leat' : 'atm' };
    } else {
      run.node = nodes.length; run.own = true;
      nodes.push({ kind: 'run', run, volume: Math.max(run.cells.length, 0.5) * A_PIPE });
      run.host = { node: run.node, h: null };
      for (const pt of run.ports) {
        pt.path = paths.length;
        paths.push({ kind: 'link', a: { node: run.node, h: null }, b: { node: vesselNode.get(pt.vessel), h: pt.height }, area: A_PIPE });
      }
      for (const m of run.mouths) {
        m.path = paths.length;
        paths.push({ kind: 'link', a: { node: run.node, h: null }, b: { node: m.leat ? LEAT : ATM, h: null, mouth: m.leat ? 'leat' : 'atm' }, area: A_PIPE });
      }
    }
  }

  // valves
  const valves = {};
  for (const v of valveAt.values()) {
    const k = key(v.x, v.y), ls = (links.get(k) || []).slice().sort((p, q) => ORDER.indexOf(p.dir) - ORDER.indexOf(q.dir));
    if (ls.length !== 2) { valves[v.id] = { part: v, path: -1 }; continue; }
    const ends = ls.map((l) => {
      if (l.type === 'port') return { node: vesselNode.get(l.vessel), h: l.height };
      const run = runOf.get(l.k);
      if (run) return { ...run.host };
      // valve next to valve: a little joint volume between them
      const other = valveAt.get(l.k), jk = [v.id, other.id].sort().join('|');
      let j = nodes.findIndex((n) => n.joint === jk);
      if (j < 0) { j = nodes.length; nodes.push({ kind: 'run', joint: jk, run: { cells: [], ports: [], mouths: [], sides: [] }, volume: 0.5 * A_PIPE }); }
      return { node: j, h: null };
    });
    let passes = 0; // check valve: +1 passes a to b, -1 b to a
    if (v.kind === 'check') {
      passes = v.dir === ls[1].dir ? 1 : v.dir === ls[0].dir ? -1 : 0;
      if (!passes) problems.push({ kind: 'bad-valve', cells: [[v.x, v.y]], partId: v.id });
    }
    valves[v.id] = { part: v, path: paths.length, sides: ls.map((l) => l.dir) };
    paths.push({ kind: v.kind === 'check' ? 'check' : 'cam', id: v.id, part: v, a: ends[0], b: ends[1], area: A_PIPE, passes });
  }
  // ends of runs, for drawing flow: which path feeds each end, and with what sign into the run
  for (const run of runs) {
    run.ends = [];
    for (const s of run.sides) {
      const vv = valves[s.valve];
      if (vv.path < 0) continue;
      // the run lies on the valve's side opposite to `s.side` as seen from the run cell
      const facing = DIRS.find((d) => d.bit === DIR[s.side].opp).name;
      const isA = vv.sides[0] === facing;
      run.ends.push({ x: s.x, y: s.y, side: s.side, path: vv.path, sign: isA ? -1 : 1 });
    }
    for (const pt of run.ports) run.ends.push({ x: pt.x, y: pt.y, side: pt.side, path: pt.path ?? -1, sign: -1, through: pt.path == null });
    for (const m of run.mouths) run.ends.push({ x: m.x, y: m.y, side: m.side, path: m.path ?? -1, sign: -1, through: m.path == null, mouth: m });
  }

  // beam
  const cylinders = [];
  for (const p of plant.parts) {
    if (p.type !== 'cylinder') continue;
    const link = beamLink(site, plant, p);
    cylinders.push({ part: p, node: vesselNode.get(p.id), link });
  }

  // heat by adjacency: shared cell edges between solid parts, and with leat cells
  const adj = []; // { a: id, b: id | 'leat', edges }
  const count = new Map();
  for (const [k, p] of solid) {
    const [x, y] = unkey(k);
    for (const d of [DIR.E, DIR.S, DIR.W, DIR.N]) {
      const nx = x + d.dx, ny = y + d.dy, q = solid.get(key(nx, ny));
      if (q && q.id !== p.id && (d.name === 'E' || d.name === 'S')) {
        const id = p.id + '|' + q.id; count.set(id, (count.get(id) || 0) + 1);
      } else if (!q && isLeat(site, nx, ny)) {
        const id = p.id + '|leat'; count.set(id, (count.get(id) || 0) + 1);
      }
    }
  }
  for (const [id, edges] of count) { const [a, b] = id.split('|'); adj.push({ a, b, edges }); }

  // instruments
  const instruments = [];
  for (const p of plant.parts) {
    if (!INSTRUMENT.has(p.type)) continue;
    const k = key(p.x, p.y), s = solid.get(k);
    let target = null;
    if (s) target = VESSEL.has(s.type) ? { node: vesselNode.get(s.id) } : { furnace: s.id };
    else if (runOf.has(k)) target = { node: runOf.get(k).node, run: runOf.get(k) };
    else if (valveAt.has(k) && valves[valveAt.get(k).id].path >= 0) target = { node: paths[valves[valveAt.get(k).id].path].a.node };
    instruments.push({ part: p, target });
  }

  return { nodes, paths, valves, runs, cylinders, adj, instruments, problems, vesselNode, ATM, LEAT };
}
