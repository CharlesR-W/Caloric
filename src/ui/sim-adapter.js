// The shell's one door to a simulator: the real engine when it loads, else the mock.
// `?mock` in the address forces the mock.

/** Resolves to createSim(site, plant, { trial }); `.mock` is true on the stand-in. */
export async function loadCreateSim() {
  if (!new URLSearchParams(location.search).has('mock')) {
    try {
      const m = await import('../engine/sim.js');
      if (typeof m.createSim === 'function') return m.createSim;
      console.warn('engine/sim.js has no createSim; using the mock simulator');
    } catch (e) {
      console.warn('engine/sim.js did not load; using the mock simulator.', e?.message || e);
    }
  }
  const { createSim } = await import('./mocksim.js');
  const wrapped = (...args) => createSim(...args);
  wrapped.mock = true;
  return wrapped;
}
