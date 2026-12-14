// Fake snapshots for dev/render.html: a scripted, plausible 8 s cycle. No physics here.
import { N, E, S, W, DIRS, key, unkey, isLeat } from '../src/engine/layout.js';
import { pipesFrom } from '../src/contracts/ch1.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ramp = (t, a, b) => clamp((t - a) / (b - a));
const sm = (t, a, b) => { const u = ramp(t, a, b); return u * u * (3 - 2 * u); };
const gate = (t, a, b, e = 0.15) => Math.min(ramp(t, a, a + e), 1 - ramp(t, b, b + e));
const bump = (t, a, b) => Math.sin(Math.PI * ramp(t, a, b));

/** A second plant that uses everything the reference engine does not. */
export function zooPlant() {
  return {
    parts: [
      { id: 'f1', type: 'furnace', x: 5, y: 10, stoker: 45 },
      { id: 'b1', type: 'boiler', x: 5, y: 8 },
      { id: 'c1', type: 'cylinder', x: 12, y: 5, size: 'S' },
      { id: 'c2', type: 'cylinder', x: 17, y: 6, size: 'P' },
      { id: 'c3', type: 'cylinder', x: 0, y: 5, size: 'L' },
      { id: 't1', type: 'tank', x: 9, y: 9, size: 'M' },
      { id: 't2', type: 'tank', x: 3, y: 9, size: 'S' },
      { id: 'vA', type: 'valve', x: 10, y: 7, kind: 'cam', track: 'A', open: 1 },
      { id: 'vB', type: 'valve', x: 5, y: 3, kind: 'cam', track: 'B', open: 1 },
      { id: 'vC', type: 'valve', x: 11, y: 8, kind: 'cam', track: 'C', open: 1 },
      { id: 'vT', type: 'valve', x: 8, y: 6, kind: 'cam', track: null, open: 0.35 },
      { id: 'k1', type: 'valve', x: 3, y: 6, kind: 'check', dir: 'N' },
      { id: 'k2', type: 'valve', x: 8, y: 8, kind: 'check', dir: 'S' },
      { id: 'k3', type: 'valve', x: 11, y: 10, kind: 'check', dir: 'E' },
      { id: 'k4', type: 'valve', x: 16, y: 9, kind: 'check', dir: 'N' },
      { id: 'k5', type: 'valve', x: 18, y: 9, kind: 'check', dir: 'S' },
      { id: 'i1', type: 'thermo', x: 7, y: 8 },
      { id: 'i2', type: 'gauge', x: 5, y: 8 },
      { id: 'i3', type: 'thermo', x: 10, y: 9 },
      { id: 'i4', type: 'gauge', x: 9, y: 7 },
      { id: 'i5', type: 'thermo', x: 7, y: 3 },
    ],
    pipes: pipesFrom(
      [
        [[6, 7], [11, 7]],                          // steam main, boiler to the small cylinder
        [[8, 5], [8, 9]],                           // vent upward through a throttle; down into the tank: a cross at (8,7)
        [[3, 8], [3, 3], [11, 3], [11, 5]],         // injection from the feed tank
        [[2, 10]],                                  // one cell: a mouth in the leat and a port into the feed tank
        [[12, 8], [11, 8], [11, 9]],                // exhaust to the tank through an elbow valve
        [[11, 10], [12, 10]],                       // tank drain
        [[16, 10], [16, 8], [18, 8], [18, 10]],     // the pump cylinder breathes through two check valves: a tee at (17,8)
      ],
      [[6, 7, S], [11, 7, E], [8, 9, E], [3, 8, S], [11, 5, E], [2, 10, E], [12, 8, N], [11, 9, W], [11, 10, W], [17, 8, N]],
    ),
    drum: { period: 8, slots: 24, tracks: { A: '111111111100000000000000', B: '000000000000111100000000', C: '000000000000000000111100' } },
    fixed: [],
  };
}

function walk(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    let [x, y] = out[out.length - 1];
    const [tx, ty] = pts[i];
    while (x !== tx || y !== ty) { x += Math.sign(tx - x); y += Math.sign(ty - y); out.push([x, y]); }
  }
  return out;
}
const sideTo = (a, b) => DIRS.find((d) => d.dx === b[0] - a[0] && d.dy === b[1] - a[1]).name;

const topoCache = new WeakMap();
function topology(plant) {
  let t = topoCache.get(plant.pipes);
  if (t) return t;
  const valves = new Map();
  for (const p of plant.parts) if (p.type === 'valve') valves.set(key(p.x, p.y), p);
  const runOf = new Map(), runs = [], mouths = [];
  for (const k in plant.pipes) {
    const m = plant.pipes[k];
    const links = DIRS.filter((d) => m & d.bit);
    if (links.length === 1) { const [x, y] = unkey(k); mouths.push({ x, y, side: DIRS.find((d) => d.bit === links[0].opp).name }); }
    if (valves.has(k) || runOf.has(k)) continue;
    const run = { cells: [] };
    runs.push(run);
    const stack = [k];
    runOf.set(k, run);
    while (stack.length) {
      const c = stack.pop(), [x, y] = unkey(c);
      run.cells.push([x, y]);
      for (const d of DIRS) {
        const nk = key(x + d.dx, y + d.dy);
        if (!(plant.pipes[c] & d.bit) || plant.pipes[nk] == null || valves.has(nk) || runOf.has(nk)) continue;
        runOf.set(nk, run); stack.push(nk);
      }
    }
  }
  topoCache.set(plant.pipes, (t = { valves, runOf, runs, mouths }));
  return t;
}

/** Turn part states, streams and run fills into a snapshot in the MVP format. */
function assemble(site, plant, t, sc) {
  const topo = topology(plant);
  const runs = new Map(topo.runs.map((r) => [r, { cells: r.cells, level: 0, steam: 0, air: 1.2, T: 285, ends: [] }]));
  const runAt = (c) => runs.get(topo.runOf.get(key(c[0], c[1])));
  for (const [x, y, props] of sc.fills || []) Object.assign(runAt([x, y]) || {}, props);
  const parts = { ...sc.parts };
  for (const v of topo.valves.values()) parts[v.id] = { open: v.track ? 0 : (v.kind === 'check' ? 0 : v.open ?? 1), mdot: 0, water: 0, ...(parts[v.id] || {}) };
  const outlets = topo.mouths.filter((m) => !isLeat(site, m.x, m.y)).map((m) => ({ ...m, mdot: 0, water: 0, T: 373 }));
  const addEnd = (c, side, mdot) => {
    const r = runAt(c);
    const e = r.ends.find((q) => q.x === c[0] && q.y === c[1] && q.side === side);
    if (e) e.mdot += mdot; else r.ends.push({ x: c[0], y: c[1], side, mdot });
  };
  for (const s of sc.streams || []) {
    const cells = walk(s.path), m = s.mdot;
    cells.forEach((c, i) => {
      const prev = cells[i - 1], next = cells[i + 1];
      const v = topo.valves.get(key(c[0], c[1]));
      if (v) {
        const d = next ? [next[0] - c[0], next[1] - c[1]] : [c[0] - prev[0], c[1] - prev[1]];
        parts[v.id].mdot += m * (d[0] + d[1]);
        if (m > 1e-6) parts[v.id].water = s.water ? 1 : 0;
        return;
      }
      if (m > 1e-6) Object.assign(runAt(c), s.water ? { level: 1 } : s.air ? {} : { steam: 0.6, air: 0, T: 373 });
      if (!prev) addEnd(c, s.src, m); else if (topo.valves.has(key(prev[0], prev[1]))) addEnd(c, sideTo(c, prev), m);
      if (!next) addEnd(c, s.dst, -m); else if (topo.valves.has(key(next[0], next[1]))) addEnd(c, sideTo(c, next), -m);
      for (const o of outlets) {
        if (o.x !== c[0] || o.y !== c[1]) continue;
        if (!prev && s.src === o.side) o.mdot -= m;
        if (!next && s.dst === o.side) { o.mdot += m; if (m > 1e-6) o.water = s.water ? 1 : 0; }
      }
    });
  }
  return {
    t, drumPhase: (t / plant.drum.period) % 1, beam: sc.beam, parts, runs: [...runs.values()], outlets,
    mine: sc.mine, meters: sc.meters, status: 'running', faults: [],
  };
}

/** The shared engine cycle on an 8 s drum: what one atmospheric cylinder does. */
function cycle(tt) {
  const X = (u) => sm(u, 0.3, 2.8) * (1 - sm(u, 4.25, 6.0));
  const x = X(tt), dx = (X(tt + 0.01) - X(tt - 0.01)) / 0.02;
  const A = gate(tt, 0, 3.33), B = gate(tt, 4, 5.33);
  const steam = tt < 4.05 ? 0.05 + 0.55 * ramp(tt, 0.05, 0.5) : 0.05 + 0.55 * Math.exp(-(tt - 4.05) / 0.3);
  const air = tt < 4 ? 0.09 * (1 - ramp(tt, 0.15, 1.1)) + 0.005 : 0.005 + 0.085 * ramp(tt, 4, 8);
  const fog = Math.max(0.4 * bump(tt, 0.1, 0.9), Math.pow(bump(tt, 4.0, 5.7), 0.7));
  const wet = tt < 0.9 ? 0.5 + 0.45 * ramp(tt, 0.2, 0.9) : tt < 4 ? 0.95 - 0.8 * ramp(tt, 0.9, 3.8) : tt < 5.4 ? 0.15 + 0.85 * ramp(tt, 4, 4.4) : 1 - 0.5 * ramp(tt, 5.4, 8);
  const wv = tt < 4 ? 0.055 * (1 - ramp(tt, 0.15, 0.85)) : 0.055 * ramp(tt, 4, 5.33);
  return {
    x, dx, A, B, steam, air, fog, wet, level: clamp(wv / (0.11 + x), 0, 0.9),
    steamIn: A * (0.05 + 0.35 * Math.max(0, dx) / 0.6 + 0.25 * Math.exp(-tt / 0.4)),
    spray: B * 3,
    drainW: gate(tt, 0.15, 0.85, 0.1) * 4, drainS: gate(tt, 0.85, 1.25, 0.1) * 0.14,
    relief: gate(tt, 6, 7.6, 0.3) * 0.05,
  };
}

function common(site, t, c, o) {
  const tt = ((t % 8) + 8) % 8;
  const base = o.mine ?? site.mine.level0;
  const coal = o.trialCoal ?? 60;
  return {
    beam: { theta: -0.2 + 0.4 * c.x },
    mine: { level: base + 0.035 * (tt / 8 - sm(tt, 4.25, 6)), bucket: 1 - c.x, lifted: 0.14 * Math.floor(t / 8), spout: 0.14 * Math.max(0, -c.dx) },
    meters: { coal: coal * (1 - (o.coal ?? clamp(1 - t / 400))), coalLeft: coal * (o.coal ?? clamp(1 - t / 400)), lifted: 0.14 * Math.floor(t / 8), strokes: Math.floor(t / 8) },
  };
}
const boiler = (c, t) => ({ p: 108000, T: 374.5, level: 0.58 + 0.01 * Math.sin(t * 0.7), steam: 0.62, air: 0, wallT: 385, relief: c.relief, feed: 0 });

function refScript(site, plant, t, o) {
  const tt = ((t % 8) + 8) % 8, c = cycle(tt);
  return {
    ...common(site, t, c, o),
    parts: {
      b1: boiler(c, t),
      f1: { fire: o.fire ?? 0.72 + 0.06 * Math.sin(t * 1.3), coalRate: 0.004 },
      c1: { p: 101325 * (c.steam / 0.6), T: 373, x: c.x, level: c.level, steam: c.steam, air: c.air, wallT: 360, fog: c.fog, wet: c.wet, linked: true },
      vA: { open: c.A }, vB: { open: c.B }, vC: { open: Math.max(gate(tt, 0.15, 0.85, 0.1), gate(tt, 0.85, 1.25, 0.1)) },
    },
    fills: [[8, 7, { steam: 0.6, air: 0, T: 373 }], [10, 7, { steam: c.steam, air: c.air }], [2, 10, { level: 1 }], [8, 5, { level: c.B > 0.05 ? 1 : 0, air: 0.3 }], [11, 7, { steam: c.steam, level: c.level > 0.3 ? 1 : 0 }]],
    streams: [
      { path: [[8, 7], [10, 7]], src: 'S', dst: 'N', mdot: c.steamIn },
      { path: [[2, 10], [4, 10], [4, 5], [9, 5]], src: 'W', dst: 'E', mdot: c.spray, water: true },
      { path: [[11, 7], [13, 7], [13, 10]], src: 'N', dst: 'S', mdot: c.drainW, water: true },
      { path: [[11, 7], [13, 7], [13, 10]], src: 'N', dst: 'S', mdot: c.drainS },
    ],
  };
}

function zooScript(site, plant, t, o) {
  const tt = ((t % 8) + 8) % 8, c = cycle(tt);
  const C = gate(tt, 6, 7.33), x2 = 1 - c.x;
  const inst = (value, lo, hi, ok = true) => ({ value, min: lo, max: hi, ok });
  return {
    ...common(site, t, c, o),
    parts: {
      b1: boiler(c, t),
      f1: { fire: o.fire ?? 0.8 + 0.06 * Math.sin(t * 1.3), coalRate: 0.005 },
      c1: { p: 101325 * (c.steam / 0.6), T: 373, x: c.x, level: c.level * (1 - 0.8 * C), steam: c.steam, air: c.air, wallT: 360, fog: c.fog, wet: c.wet, linked: true },
      c2: { p: 101325, T: 290, x: x2, level: 0, steam: 0, air: 1.2 + 0.5 * Math.max(0, c.dx), wallT: 290, fog: 0, wet: 0, linked: true },
      c3: { p: 101325, T: 285, x: 0, level: 0.25, steam: 0, air: 1.2, wallT: 285, fog: 0, wet: 0, linked: false },
      t1: { p: 30000, T: 325, level: 0.38 + 0.04 * Math.sin(t * 0.8), steam: 0.18, air: 0.15, wallT: 320, fog: 0.25 + 0.5 * C, wet: 0.7 },
      t2: { p: 101325, T: 284, level: 0.7, steam: 0, air: 1.2, wallT: 284, fog: 0, wet: 0 },
      vA: { open: c.A }, vB: { open: c.B }, vC: { open: C }, vT: { open: 0.35 },
      k1: { open: c.B }, k2: { open: 0.5 * gate(tt, 2, 3.2, 0.3) }, k3: { open: gate(tt, 7, 7.8, 0.1) },
      k4: { open: c.dx < -0.02 ? 1 : 0 }, k5: { open: c.dx > 0.02 ? 1 : 0 },
      i1: inst(374.5, 371, 376), i2: inst(108000, 101325, 112000), i3: inst(325, 318, 331),
      i4: inst(101325 * (0.2 + 0.85 * ramp(c.steam, 0.05, 0.6)), 12000, 104000), i5: inst(284, 284, 285),
    },
    fills: [
      [6, 7, { steam: 0.6, air: 0, T: 373 }], [8, 5, { steam: 0.6, air: 0 }], [11, 7, { steam: c.steam, air: c.air }],
      [3, 8, { level: 1 }], [3, 5, { level: 1 }], [6, 3, { level: c.B > 0.05 ? 1 : 0 }], [2, 10, { level: 1 }], [8, 9, { steam: 0.18 }],
    ],
    streams: [
      { path: [[6, 7], [11, 7]], src: 'S', dst: 'E', mdot: c.steamIn * 0.6 },
      { path: [[6, 7], [8, 7], [8, 5]], src: 'S', dst: 'N', mdot: 0.07 },
      { path: [[6, 7], [8, 7], [8, 9]], src: 'S', dst: 'E', mdot: 0.12 * gate(tt, 2, 3.2, 0.3) },
      { path: [[3, 8], [3, 3], [11, 3], [11, 5]], src: 'S', dst: 'E', mdot: c.spray * 0.7, water: true },
      { path: [[2, 10]], src: 'W', dst: 'E', mdot: c.spray * 0.7, water: true },
      { path: [[12, 8], [11, 8], [11, 9]], src: 'N', dst: 'W', mdot: C * 2.5, water: true },
      { path: [[11, 10], [12, 10]], src: 'W', dst: 'E', mdot: gate(tt, 7, 7.8, 0.1) * 3, water: true },
      { path: [[16, 10], [16, 8], [17, 8]], src: 'S', dst: 'N', mdot: 0.4 * Math.max(0, -c.dx), air: true },
      { path: [[17, 8], [18, 8], [18, 10]], src: 'N', dst: 'S', mdot: 0.4 * Math.max(0, c.dx), air: true },
    ],
  };
}

/** A snapshot for time t. `o`: { script: 'ref'|'zoo', mine, coal (fraction left), fire, trialCoal, set: { 'c1.steam': 0.05 } }. */
export function fakeSnap(site, plant, t, o = {}) {
  if (!plant.parts.length) {
    return { t, drumPhase: 0, beam: { theta: 0.2 }, parts: {}, runs: [], outlets: [], mine: { level: o.mine ?? site.mine.level0 + 0.02 * t, bucket: 0, lifted: 0, spout: 0 }, meters: { coal: 0, coalLeft: o.trialCoal ?? 60, lifted: 0, strokes: 0 }, status: 'running', faults: [] };
  }
  const snap = assemble(site, plant, t, (o.script === 'zoo' ? zooScript : refScript)(site, plant, t, o));
  for (const k in o.set || {}) {
    const [id, prop] = k.split('.');
    if (id === 'beam' || id === 'mine') snap[id][prop] = o.set[k];
    else if (snap.parts[id]) snap.parts[id][prop] = o.set[k];
  }
  return snap;
}
