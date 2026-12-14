// MOCK simulator: same API as docs/MVP.md §3, no physics at all. The piston rises
// while a cam valve on track A is open and falls while one on track B is open; the
// falling stroke lifts water. It exists so the shell can run before engine/sim.js does.
import { DIRS, key, unkey, bits, cellsOf, solidMap, beamLink, isLeat, VESSEL } from '../engine/layout.js';

const ATM = 101325;
const clone = (o) => JSON.parse(JSON.stringify(o));

export function createSim(site, plantIn, opts = {}) {
  const plant = clone(plantIn);
  const trial = opts.trial || null;
  const goal = trial?.goal || 'hold';
  const mine = site.mine;
  const hand = {};
  const cyls = plant.parts.filter((p) => p.type === 'cylinder').map((p) => ({ p, link: beamLink(site, plant, p) }));
  const engine = cyls.some((c) => c.link);
  const sweep = (Math.PI / 4) * mine.bore * mine.bore * mine.stroke; // m3 per full stroke
  const solid = solidMap(plant);

  let t = 0, x = 0, dir = 0, burned = 0, lifted = 0, strokes = 0, travel = 0, spout = 0;
  let level = mine.level0, status = 'running', wasAbove = false;
  const limited = trial?.coal != null; // no heap in the trial means coal without limit, as in the engine
  const faults = [];
  const history = {}; // instrument id -> [[t, value]]

  const problems = [];
  for (const p of plant.parts) {
    if (!VESSEL.has(p.type)) continue;
    const mineCells = new Set(cellsOf(p).map(([a, b]) => key(a, b)));
    const ported = Object.entries(plant.pipes).some(([k, m]) => {
      const [cx, cy] = unkey(k);
      return DIRS.some((d) => m & d.bit && mineCells.has(key(cx + d.dx, cy + d.dy)));
    });
    if (!ported) problems.push({ kind: 'unconnected', cells: cellsOf(p), partId: p.id });
  }

  const phase = () => (t / plant.drum.period) % 1;
  function opening(v) {
    if (v.kind !== 'cam') return 0;
    if (hand[v.id] != null) return hand[v.id] ? 1 : 0;
    if (!v.track) return v.open ?? 1;
    const s = plant.drum.tracks?.[v.track] || '';
    return s[Math.floor(phase() * plant.drum.slots)] === '1' ? (v.open ?? 1) : 0;
  }
  const trackOpen = (letter) => plant.parts.some((v) => v.type === 'valve' && v.track === letter && opening(v) > 0);
  const coalLeft = () => (limited ? Math.max(0, trial.coal - burned) : Infinity);
  const firing = () => (coalLeft() > 0 ? plant.parts.filter((p) => p.type === 'furnace').reduce((s, f) => s + (f.stoker || 0), 0) : 0);

  function fail(kind) {
    status = 'fail';
    faults.push({ kind, x: mine.x, y: site.ground });
  }

  function step(dt) {
    const fire = firing();
    burned += (fire / 3600) * dt;
    const up = engine && trackOpen('A') ? Math.min(1, fire / 40) / 3 : 0;
    const down = engine && trackOpen('B') ? 1 / 1.5 : 0;
    const x1 = Math.min(1, Math.max(0, x + (up - down) * dt));
    const dx = x1 - x;
    if (dx < 0) {
      const v = -dx * sweep;
      lifted += v; level -= v / mine.pitArea; travel -= dx;
      spout = v / dt;
    } else {
      spout = 0;
      if (dx > 0 && dir < 0 && travel > 0.2) { strokes++; travel = 0; }
    }
    if (dx) dir = Math.sign(dx);
    x = x1;
    level = Math.max(0, level + (mine.inflow / 3600 / mine.pitArea) * dt);
    t += dt;
    // the same order and fault names as engine/core.js judge()
    if (level >= mine.flood) { fail('drowned'); return; }
    if (!trial) return;
    if (limited && coalLeft() <= 0) { fail('coal-out'); return; }
    if (goal === 'drain') {
      if (level >= mine.ledge) wasAbove = true;
      else if (wasAbove) { status = 'pass'; return; }
    }
    if (t >= trial.duration) { if (level < mine.ledge) status = 'pass'; else fail('flooded'); }
  }

  function runs() {
    const valveCells = new Set(plant.parts.filter((p) => p.type === 'valve').map((p) => key(p.x, p.y)));
    const seen = new Set(), out = [];
    for (const k0 of Object.keys(plant.pipes)) {
      if (seen.has(k0)) continue;
      const cells = [], ends = [], queue = [k0];
      seen.add(k0);
      while (queue.length) {
        const k = queue.pop(); const [cx, cy] = unkey(k); const m = plant.pipes[k];
        cells.push([cx, cy]);
        let first = true;
        for (const d of DIRS) {
          if (!(m & d.bit)) continue;
          const nk = key(cx + d.dx, cy + d.dy);
          // a valve cell passes its first link and ends the run at its second
          const cut = valveCells.has(k) && !first;
          first = false;
          if (cut || !plant.pipes[nk]) { ends.push({ x: cx, y: cy, side: d.name, mdot: 0 }); continue; }
          if (valveCells.has(nk) && seen.has(nk)) continue;
          if (!seen.has(nk)) { seen.add(nk); queue.push(nk); }
        }
      }
      out.push({ cells, level: 0, steam: 0.4, air: 0.1, T: 340, ends });
    }
    return out;
  }

  function hostValues(px, py) {
    const s = solid.get(key(px, py));
    const rising = dir > 0;
    if (s?.type === 'boiler') return { T: 378 + firing() / 20, p: ATM * (1.05 + firing() / 400) };
    if (s?.type === 'cylinder') return { T: rising ? 373 : 325, p: rising ? ATM : 0.35 * ATM };
    if (s?.type === 'furnace') return { T: 600 + firing() * 5, p: ATM };
    return { T: site.ambient.T + 20, p: ATM };
  }

  function snapshot() {
    const fire = firing();
    const rising = dir > 0 && trackOpen('A'), falling = trackOpen('B');
    const parts = {};
    for (const p of plant.parts) {
      if (p.type === 'boiler') {
        parts[p.id] = { p: ATM * (1.05 + fire / 400), T: 378 + fire / 20, level: 0.6, steam: 0.65, air: 0, wallT: 380, relief: 0, feed: 0 };
      } else if (p.type === 'tank') {
        parts[p.id] = { p: ATM, T: site.ambient.T, level: 0.5, steam: 0.01, air: 1.2, wallT: site.ambient.T, fog: 0, wet: 0 };
      } else if (p.type === 'cylinder') {
        const c = cyls.find((q) => q.p === p);
        const linked = !!c.link;
        const px = !linked ? 0 : c.link.side < 0 ? x : 1 - x;
        parts[p.id] = {
          p: falling ? 0.35 * ATM : ATM, T: falling ? 325 : 373, x: px, level: falling ? 0.08 : 0.02,
          steam: falling ? 0.15 : 0.6 * Math.max(0.2, x), air: 0.05, wallT: 360, fog: falling ? 0.8 : 0, wet: rising ? 0.6 : 0.1, linked,
        };
      } else if (p.type === 'furnace') {
        parts[p.id] = { fire: coalLeft() > 0 ? Math.min(1, (p.stoker || 0) / 80) : 0, coalRate: coalLeft() > 0 ? p.stoker || 0 : 0 };
      } else if (p.type === 'valve') {
        const open = p.kind === 'cam' ? opening(p) : (rising && x < 0.25 ? 1 : 0);
        parts[p.id] = { open, mdot: 0.2 * open, water: p.track === 'B' || p.kind === 'check' ? 1 : 0 };
      } else if (p.type === 'thermo' || p.type === 'gauge') {
        const h = hostValues(p.x, p.y);
        const value = p.type === 'thermo' ? h.T : h.p;
        const log = (history[p.id] = (history[p.id] || []).filter(([ht]) => ht > t - 30));
        log.push([t, value]);
        const vals = log.map((q) => q[1]);
        parts[p.id] = { value, min: Math.min(...vals), max: Math.max(...vals), ok: true };
      }
    }
    const outlets = [];
    for (const [k, m] of Object.entries(plant.pipes)) {
      if (bits(m) !== 1) continue;
      const [cx, cy] = unkey(k);
      if (isLeat(site, cx, cy)) continue;
      const d = DIRS.find((q) => q.bit === m);
      const side = DIRS.find((q) => q.bit === d.opp).name;
      outlets.push({ x: cx, y: cy, side, mdot: rising && x < 0.25 ? 0.05 : 0, water: 0.5, T: 360 });
    }
    return {
      t, drumPhase: phase(),
      beam: { theta: engine ? 0.4 * (x - 0.5) : 0 },
      parts, runs: runs(), outlets,
      mine: { level, bucket: 1 - x, lifted, spout },
      meters: { coal: burned, coalLeft: limited ? coalLeft() : null, lifted, strokes },
      status, faults: faults.map((f) => ({ ...f })),
    };
  }

  return {
    mock: true,
    problems,
    advance(dt) {
      let left = dt;
      while (left > 1e-9 && status === 'running') { const h = Math.min(0.05, left); step(h); left -= h; }
    },
    snapshot,
    setValve(id, open) { if (open == null) delete hand[id]; else hand[id] = open ? 1 : 0; },
    setStoker(id, kgPerHour) { const f = plant.parts.find((p) => p.id === id); if (f) f.stoker = kgPerHour; },
    setDrum(drum) { plant.drum = clone(drum); },
  };
}
