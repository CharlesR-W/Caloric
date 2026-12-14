import { createSim } from '../src/engine/core.js';

export const span = (a, b, n = 24) => Array.from({ length: n }, (_, i) => (i >= a && i < b ? '1' : '0')).join('');

/** Run a plant through a contract's trial; returns the last snapshot plus the audit. */
export function runTrial(contract, plant, { tune, each } = {}) {
  const sim = createSim(contract.site, plant, { trial: contract.trial, tune });
  const T = contract.trial.duration;
  for (let t = 0; t < T && sim.status === 'running'; t++) { if (each) each(sim, t); sim.advance(1); }
  const snap = sim.snapshot();
  return { sim, snap, status: snap.status, fault: snap.faults[0]?.kind ?? null, coal: snap.meters.coal, lifted: snap.meters.lifted, audit: sim.audit() };
}

export function withDrum(plant, { period, A, B, C } = {}) {
  if (period) plant.drum.period = period;
  if (A) plant.drum.tracks.A = span(...A);
  if (B) plant.drum.tracks.B = span(...B);
  if (C) plant.drum.tracks.C = span(...C);
  return plant;
}
