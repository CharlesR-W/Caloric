// Players build odd plants. Random damage to the two reference engines must never stall the simulator,
// leave the physical range, or lose mass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../src/engine/core.js';
import * as ch from '../src/contracts/ch1.js';

function variant(rnd) {
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const mask = () => { let s = '', on = rnd() < 0.3; for (let i = 0; i < 24; i++) { if (rnd() < 0.2) on = !on; s += on ? '1' : '0'; } return s; };
  const plant = pick([ch.referenceEngine, ch.condenserEngine])();
  plant.drum.period = pick([3, 5, 8, 8, 12, 20]);
  for (const k of ['A', 'B', 'C']) if (rnd() < 0.7) plant.drum.tracks[k] = mask();
  for (const p of plant.parts) {
    if (p.type === 'valve' && p.kind === 'cam') {
      if (rnd() < 0.3) p.open = pick([0.1, 0.5, 1]);
      if (rnd() < 0.2) p.track = pick(['A', 'B', 'C']);
      if (rnd() < 0.1) delete p.track;
    }
    if (p.type === 'valve' && p.kind === 'check' && rnd() < 0.3) p.dir = pick(['N', 'S', 'E', 'W']);
    if (p.type === 'furnace' && rnd() < 0.3) p.stoker = pick([0, 30, 120, 300]);
    if (p.type === 'cylinder' && p.size === 'L' && rnd() < 0.15) p.size = 'S';
  }
  if (rnd() < 0.3) plant.parts = plant.parts.filter((p) => p.type !== 'valve' || rnd() < 0.7);
  if (rnd() < 0.3) delete plant.pipes[pick(Object.keys(plant.pipes))];
  if (rnd() < 0.2) { const k = pick(Object.keys(plant.pipes)); plant.pipes[k] |= pick([1, 2, 4, 8]); }
  const site = { ...ch.SITE, mine: { ...ch.SITE.mine, depth: pick([50, 80, 120]) } };
  return { site, plant, coal: pick([2, 50]) };
}

test('random broken plants run without stalling, in range, conserving mass', () => {
  let seed = 20261214;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  for (let i = 0; i < 80; i++) {
    const s0 = seed, { site, plant, coal } = variant(rnd);
    const sim = createSim(site, plant, { trial: { duration: 100, goal: 'hold', coal } });
    const m0 = sim.audit().mass;
    for (let t = 0; t < 100; t++) {
      sim.advance(1); // throws if the solver stalls
      for (const [id, p] of Object.entries(sim.snapshot().parts)) {
        if (p.p === undefined) continue;
        assert.ok(p.p > 200 && p.p < 2e6 && p.T > 265 && p.T < 560, `seed ${s0} t=${t} ${id}: p=${p.p.toFixed(0)} T=${p.T.toFixed(1)}`);
      }
    }
    const a = sim.audit(), err = Math.abs(a.mass - m0 - (a.massIn - a.massOut));
    assert.ok(err < 1e-6 * Math.max(1, a.massIn + a.massOut), `seed ${s0}: mass error ${err}`);
  }
});
