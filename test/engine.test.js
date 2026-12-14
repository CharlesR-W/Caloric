import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../src/engine/core.js';
import { SITE, referenceEngine, condenserEngine } from '../src/contracts/ch1.js';

for (const [name, make] of [['atmospheric engine', referenceEngine], ['separate condenser', condenserEngine]]) {
  test(`${name}: mass and energy are conserved over two minutes`, () => {
    const sim = createSim(SITE, make(), {});
    const a0 = sim.audit();
    sim.advance(120);
    const a1 = sim.audit(), d = (k) => a1[k] - a0[k];
    const through = d('massIn') + d('massOut');
    const massErr = d('mass') - (d('massIn') - d('massOut'));
    assert.ok(through > 100, 'water went through the plant');
    assert.ok(Math.abs(massErr) < 1e-6 * through + 1e-6, `mass error ${massErr} kg of ${through} kg through`);
    const heat = d('heatFire');
    const eErr = d('energy') - (d('energyIn') - d('energyOut') + d('heatFire') - d('heatLoss') - d('work'));
    assert.ok(heat > 1e7, 'the fire gave heat');
    assert.ok(Math.abs(eErr) < 2e-3 * heat, `energy error ${eErr} J of ${heat} J fired`);
  });
}

test('an empty yard runs and the pit floods', () => {
  const sim = createSim(SITE, { parts: [], pipes: {}, drum: { period: 8, slots: 24, tracks: {} }, fixed: [] }, { trial: { duration: 600, goal: 'hold' } });
  sim.advance(600);
  assert.equal(sim.status, 'fail');
});

test('ten minutes of both plants compute in a few seconds, with states in range', () => {
  for (const make of [referenceEngine, condenserEngine]) {
    const sim = createSim(SITE, make(), {});
    const t0 = Date.now();
    for (let i = 0; i < 600; i++) {
      sim.advance(1);
      for (const [id, p] of Object.entries(sim.snapshot().parts)) {
        if (p.p === undefined) continue;
        assert.ok(p.p > 300 && p.p < 4e5, `${id} pressure ${p.p} at ${i}s`);
        assert.ok(p.T > 274 && p.T < 480, `${id} temperature ${p.T} at ${i}s`);
      }
    }
    assert.ok(Date.now() - t0 < 6000, `took ${Date.now() - t0} ms`);
  }
});
