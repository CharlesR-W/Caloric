// Saved progress: one plant per contract and the passed flags, in localStorage.
const KEY = 'caloric.v1';

function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const usable = (p) => !!p && Array.isArray(p.parts) && !!p.pipes && !!p.drum;

export function createStore(storage = globalThis.localStorage) {
  let data = { v: 1, current: null, plants: {}, passed: {} };
  try {
    const d = JSON.parse(storage.getItem(KEY) || 'null');
    if (d && d.v === 1) data = { ...data, ...d };
  } catch { /* a damaged save starts fresh */ }
  const write = () => { try { storage.setItem(KEY, JSON.stringify(data)); } catch { /* full or blocked */ } };
  const bases = {};
  const baseOf = (c) => (bases[c.id] ||= hash(JSON.stringify(c.start())));

  return {
    get current() { return data.current; },
    setCurrent(id) { if (data.current !== id) { data.current = id; write(); } },
    passed: (id) => !!data.passed[id],
    setPassed(id) { if (!data.passed[id]) { data.passed[id] = true; write(); } },

    /** The player's plant for a contract, or the contract's start. */
    plantFor(contract) {
      const start = contract.start();
      const saved = data.plants[contract.id];
      if (!saved || !usable(saved.plant)) return start;
      const plant = JSON.parse(JSON.stringify(saved.plant));
      // Nothing given, or the same given parts as when it was saved: the player's plant stands.
      if (saved.base === baseOf(contract) || !(start.fixed || []).length) return plant;
      // The contract's given parts have changed since. Keep the drum if the whole engine is given.
      if (start.fixed.length === start.parts.length) start.drum = plant.drum;
      return start;
    },
    save(contract, plant) {
      data.plants[contract.id] = { base: baseOf(contract), plant };
      write();
    },
    startOver(contract) {
      delete data.plants[contract.id];
      write();
      return contract.start();
    },
  };
}
