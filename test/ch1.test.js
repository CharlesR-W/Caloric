// The chapter's numbers are held here: every contract has an answer that passes, and the
// lesson of each coal contract survives changes to the uncertain parts of the model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byId, CONTRACTS, referenceEngine, condenserEngine, pipesFrom } from '../src/contracts/ch1.js';
import { validate, S, N, E } from '../src/engine/layout.js';
import { runTrial, withDrum } from './helpers.js';

const tuned = () => withDrum(referenceEngine(), { A: [0, 4], B: [12, 15] });

test('reference plants are valid layouts', () => {
  for (const c of CONTRACTS) assert.deepEqual(validate(c.site, c.start()), [], c.id);
  assert.deepEqual(validate(byId['own-engine'].site, condenserEngine()), []);
});

test('doing nothing fails every contract', () => {
  for (const c of CONTRACTS) {
    if (c.id === 'coal-bill') continue; // starts with a working, wasteful engine: see below
    assert.equal(runTrial(c, c.start()).status, 'fail', c.id);
  }
});

test('first stroke: working the two valves by hand drains the pit', () => {
  const c = byId['first-stroke'];
  const r = runTrial(c, c.start(), { each: (sim, t) => { const k = t % 6; sim.setValve('vB', k === 0); sim.setValve('vA', k >= 2 && k < 5); } });
  assert.equal(r.status, 'pass');
  assert.ok(r.snap.t < 240, `took ${r.snap.t}s`);
});

test('the reference engine holds the easy pits', () => {
  for (const id of ['valve-boy', 'connect', 'drowned-level']) {
    const r = runTrial(byId[id], referenceEngine());
    assert.equal(r.status, 'pass', id);
    assert.ok(r.snap.mine.level < 1.8, `${id}: pit ${r.snap.mine.level}`);
  }
  assert.equal(runTrial(byId.connect, tuned()).status, 'pass');
});

test('coal bill: the wasteful drum runs out, a trimmed one passes with room', () => {
  const c = byId['coal-bill'];
  const waste = runTrial(c, c.start());
  assert.equal(waste.status, 'fail'); assert.equal(waste.fault, 'coal-out');
  const good = runTrial(c, tuned());
  assert.equal(good.status, 'pass');
  assert.ok(good.coal < 0.8 * c.trial.coal, `coal ${good.coal}`);
  assert.equal(runTrial(c, withDrum(referenceEngine(), { A: [0, 5], B: [12, 15] })).status, 'pass');
});

test('cold vessel: the separate condenser passes with room, and over a range of drums', () => {
  for (const id of ['cold-vessel', 'own-engine']) {
    const c = byId[id], r = runTrial(c, condenserEngine());
    assert.equal(r.status, 'pass', id);
    assert.ok(r.coal < 0.8 * c.trial.coal, `coal ${r.coal}`);
  }
  const c = byId['cold-vessel'];
  for (const d of [{ A: [0, 5] }, { A: [0, 4], C: [12, 15] }, { A: [0, 5], B: [12, 18], C: [12, 13] }])
    assert.equal(runTrial(c, withDrum(condenserEngine(), d)).status, 'pass', JSON.stringify(d));
});

// The cheapest atmospheric engines a wide search found on the deep pit (period, steam slots, injection start and length).
const BEST_OLD = [[6, 4, 6, 3], [6, 4, 12, 3], [7, 4, 6, 4], [7, 4, 12, 3], [8, 4, 6, 4], [8, 4, 12, 3]];

test('cold vessel: the old engine cannot do it on that heap', () => {
  const c = byId['cold-vessel'], open = { ...c, trial: { ...c.trial, coal: 100 } };
  for (const [period, a, b0, k] of BEST_OLD) {
    const r = runTrial(open, withDrum(referenceEngine(), { period, A: [0, a], B: [b0, b0 + k] }));
    assert.ok(r.status === 'fail' || r.coal > 1.1 * c.trial.coal, `period ${period} A ${a} B ${b0}+${k}: ${r.status} on ${r.coal} kg`);
  }
});

test('cold vessel: nor with its fire turned down', () => {
  // a smaller fire starves the boiler and saves a little coal, until the pit is lost
  const c = byId['cold-vessel'], open = { ...c, trial: { ...c.trial, coal: 100 } };
  for (const stoker of [70, 90, 110]) for (const [period, a, b0, k] of [BEST_OLD[0], BEST_OLD[1]]) {
    const plant = withDrum(referenceEngine(), { period, A: [0, a], B: [b0, b0 + k] });
    plant.parts.find((p) => p.type === 'furnace').stoker = stoker;
    const r = runTrial(open, plant);
    assert.ok(r.status === 'fail' || r.coal > 1.08 * c.trial.coal, `stoker ${stoker} period ${period} B ${b0}: ${r.status} on ${r.coal} kg`);
  }
});

test('the lesson survives a different guess at the wall physics and a finer time step', () => {
  const c = byId['cold-vessel'], open = { ...c, trial: { ...c.trial, coal: 100 } };
  for (const tune of [{ splash: 0.55 }, { hCond: 9000 }, { hCond: 22000, airCond: 10 }, { dtMax: 0.008 }, { leak: 0.004 }, { skinC: 15e3 }]) {
    const neu = runTrial(open, condenserEngine(), { tune });
    assert.equal(neu.status, 'pass', JSON.stringify(tune));
    let old = Infinity;
    for (const [period, a, b0, k] of [BEST_OLD[0], BEST_OLD[3], BEST_OLD[5]]) {
      const r = runTrial(open, withDrum(referenceEngine(), { period, A: [0, a], B: [b0, b0 + k] }), { tune });
      if (r.status === 'pass') old = Math.min(old, r.coal);
    }
    assert.ok(neu.coal < 0.75 * old, `${JSON.stringify(tune)}: condenser ${neu.coal.toFixed(1)} kg, old ${old.toFixed(1)} kg`);
  }
});

test('a condenser with no pump chokes', () => {
  const c = byId['cold-vessel'], p = condenserEngine();
  p.parts = p.parts.filter((q) => !['p1', 'vS', 'vD'].includes(q.id));
  p.pipes = pipesFrom([[[8, 7], [10, 7]], [[11, 7], [11, 8], [12, 8]], [[12, 10], [12, 8]]], [[8, 7, S], [10, 7, N], [11, 7, N], [12, 8, E]]);
  assert.deepEqual(validate(c.site, p), []);
  assert.equal(runTrial(c, p).status, 'fail');
});
