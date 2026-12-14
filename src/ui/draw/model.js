// Per-frame reading of the plant and snapshot: pipe legs with their flows, ports, part states.
import { DIRS, key, unkey, solidMap, VESSEL, beamLink, cellsOf } from '../../engine/layout.js';
import { clamp, sat } from './util.js';

/** What a part looks like with no simulation running. */
export function restState(site, plant, p) {
  switch (p.type) {
    case 'boiler': return { level: 0.6, steam: 0.6, air: 0, T: 373.15, wallT: 373.15, relief: 0, feed: 0 };
    case 'furnace': return { fire: clamp((p.stoker ?? 40) / 60), coalRate: 0 };
    case 'cylinder': { // the mine rod's weight holds its end of the beam down, so a piston on the other arm waits at the top
      const link = site && plant ? beamLink(site, plant, p) : null;
      return { x: link && link.side < 0 ? 1 : 0, level: 0, steam: 0, air: 1.2, fog: 0, wet: 0, linked: site && plant ? !!link : true };
    }
    case 'tank': return { level: 0, steam: 0, air: 1.2, fog: 0, wet: 0 };
    case 'valve': return { open: p.kind === 'check' ? 0 : p.track ? 0 : (p.open ?? 1), mdot: 0, water: 0 };
    case 'thermo': return { value: site?.ambient?.T ?? 285.15, min: null, max: null, ok: true };
    case 'gauge': return { value: site?.ambient?.p ?? 101325, min: null, max: null, ok: true };
    default: return {};
  }
}

/** How far a pipe's bore reaches into a vessel cell to get through its wall (cells). */
function portDepth(part, d) {
  if (part.type === 'cylinder') return d.name === 'N' ? 0.22 : d.name === 'S' ? 0.09 : 0.19;
  if (part.type === 'boiler') return d.name === 'S' ? 0.18 : 0.13;
  return 0.14;
}

/** How much of a run's gas is steam (0..1): air moving in a pipe is not drawn as white puffs. */
export const steamFrac = (run) => (run ? clamp((run.steam || 0) / ((run.steam || 0) + 0.5 * (run.air || 0) + 1e-6)) : 0);

export function buildModel(R) {
  const { site, plant, snap, st: store, dt } = R;
  const solid = solidMap(plant);
  const pipes = plant.pipes || {};
  const valveAt = new Map();
  for (const p of plant.parts) if (p.type === 'valve') valveAt.set(key(p.x, p.y), p);

  const cells = new Map();
  for (const k in pipes) {
    const [x, y] = unkey(k);
    const mask = pipes[k];
    const legs = [];
    for (const d of DIRS) {
      if (!(mask & d.bit)) continue;
      const nk = key(x + d.dx, y + d.dy);
      const part = solid.get(nk);
      const kind = pipes[nk] != null ? 'pipe' : part && VESSEL.has(part.type) ? 'port' : 'dead';
      legs.push({ d, kind, part: kind === 'port' ? part : null, depth: kind === 'port' ? portDepth(part, d) : 0, flow: 0, run: null, s0: 0, s1: 0.5 });
    }
    const mouth = legs.length === 1 ? DIRS.find((q) => q.bit === legs[0].d.opp) : null;
    cells.set(k, { k, x, y, mask, legs, valve: valveAt.get(k) || null, run: null, mouth });
  }

  // Flows: each run is treated as a tree; the flow through a link is the net inflow of the side beyond it.
  const runInfo = new Map();
  for (const run of snap?.runs || []) {
    const set = new Map();
    for (const [x, y] of run.cells || []) { const c = cells.get(key(x, y)); if (c) { set.set(c.k, c); c.run = run; } }
    if (!set.size) continue;
    const inj = new Map();
    let peak = 0;
    for (const e of run.ends || []) {
      const c = set.get(key(e.x, e.y));
      if (!c) continue;
      inj.set(c.k, (inj.get(c.k) || 0) + e.mdot);
      peak = Math.max(peak, Math.abs(e.mdot));
      const leg = c.legs.find((l) => l.d.name === e.side);
      if (leg) leg.flow = e.mdot;
    }
    const inRun = (c, l) => l.kind === 'pipe' && set.has(key(c.x + l.d.dx, c.y + l.d.dy));
    let root = null;
    for (const c of set.values()) { if (c.legs.filter((l) => inRun(c, l)).length <= 1) { root = c; break; } }
    root = root || set.values().next().value;
    const order = [], parent = new Map([[root.k, null]]), dist = new Map([[root.k, 0]]);
    const stack = [root];
    while (stack.length) {
      const c = stack.pop();
      order.push(c);
      for (const l of c.legs) {
        if (!inRun(c, l)) continue;
        const nk = key(c.x + l.d.dx, c.y + l.d.dy);
        if (parent.has(nk)) continue;
        parent.set(nk, { c, l });
        dist.set(nk, dist.get(c.k) + 1);
        stack.push(set.get(nk));
      }
    }
    const sum = new Map();
    for (let i = order.length - 1; i >= 0; i--) {
      const c = order[i];
      const s = (sum.get(c.k) || 0) + (inj.get(c.k) || 0);
      sum.set(c.k, s);
      const d0 = dist.get(c.k);
      for (const l of c.legs) { l.run = run; l.s0 = d0; l.s1 = d0 + 0.5; }
      const up = parent.get(c.k);
      if (up) {
        sum.set(up.c.k, (sum.get(up.c.k) || 0) + s);
        up.l.flow = s;                                   // into the parent through its side toward us
        const mine = c.legs.find((l) => l.d.bit === up.l.d.opp);
        if (mine) { mine.flow = -s; mine.s1 = d0 - 0.5; }
      }
    }
    const info = { peak, water: (run.level || 0) > 0.5, id: run.cells[0].join(',') };
    const speed = 3.2 * sat(peak, info.water ? 6 : 0.25);
    info.phase = (store.phases.get(info.id) || 0) + speed * dt;
    store.phases.set(info.id, info.phase);
    runInfo.set(run, info);
  }
  // Cells that belong to no run (valves) borrow contents and flow from the neighbours on each side.
  for (const c of cells.values()) {
    if (c.run) continue;
    for (const l of c.legs) {
      if (l.kind !== 'pipe') continue;
      const n = cells.get(key(c.x + l.d.dx, c.y + l.d.dy));
      const nl = n && n.run && n.legs.find((q) => q.d.bit === l.d.opp);
      if (!nl) continue;
      l.run = n.run; l.flow = -nl.flow; l.s1 = nl.s1; l.s0 = nl.s1 + (nl.s1 - nl.s0);
    }
  }

  const ports = new Map(); // part id -> [{ x, y, dx, dy, flow (into the vessel), water }]
  for (const c of cells.values()) for (const l of c.legs) {
    if (l.kind !== 'port') continue;
    const list = ports.get(l.part.id) || [];
    list.push({ x: c.x + 0.5 + l.d.dx * (0.5 + l.depth), y: c.y + 0.5 + l.d.dy * (0.5 + l.depth), dx: l.d.dx, dy: l.d.dy, flow: -l.flow, water: !!l.run && (l.run.level || 0) > 0.5, steam: steamFrac(l.run) });
    ports.set(l.part.id, list);
  }

  // the heap is gone: the grate shows embers only, whatever the engine's fire was doing when the trial stopped
  const coalOut = !!(snap?.meters && R.ui.trial?.coal && snap.meters.coalLeft <= 0);
  const state = (p) => {
    const st = { ...restState(site, plant, p), ...(snap?.parts?.[p.id] || {}) };
    if (coalOut && p.type === 'furnace') st.fire = Math.min(st.fire || 0, 0.06);
    return st;
  };

  // furnaces that touch a boiler make it boil
  const fireUnder = new Map();
  for (const f of plant.parts) {
    if (f.type !== 'furnace') continue;
    const fire = state(f).fire;
    for (const [x, y] of cellsOf(f)) for (const d of DIRS) {
      const o = solid.get(key(x + d.dx, y + d.dy));
      if (o && o.type === 'boiler') fireUnder.set(o.id, Math.max(fireUnder.get(o.id) || 0, fire));
    }
  }

  const links = new Map();
  for (const p of plant.parts) if (p.type === 'cylinder') { const l = beamLink(site, plant, p); if (l) links.set(p.id, l); }
  const restTheta = 0.2; // as the simulation starts: the pump end down

  const coalFrac = snap?.meters && R.ui.trial?.coal ? clamp(snap.meters.coalLeft / R.ui.trial.coal) : 1;
  const outlets = new Map();
  for (const o of snap?.outlets || []) outlets.set(key(o.x, o.y), o);

  return { solid, cells, runInfo, ports, state, fireUnder, links, restTheta, coalFrac, outlets, valveAt };
}
