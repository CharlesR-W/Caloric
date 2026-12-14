// Chapter I: fire engines. Numbers are set by test/ch1.test.js.
import { N, E, S, W } from '../engine/layout.js';

export const SITE = {
  w: 24, h: 14, ground: 11,
  beam: { x: 15, y: 2, reach: 5 },
  mine: { x: 20, depth: 50, bore: 0.24, stroke: 2, inflow: 30, pitArea: 4, level0: 1.0, ledge: 2.0, flood: 3.0 },
  leat: { cells: [[12, 10], [13, 10], [14, 10]], T: 283.15 },
  ambient: { T: 285.15, p: 101325 },
};

/** Build a pipes map from paths: each path is a list of cells; consecutive cells are linked. */
export function pipesFrom(paths, ports = []) {
  const pipes = {};
  const add = (x, y, bit) => { pipes[`${x},${y}`] = (pipes[`${x},${y}`] || 0) | bit; };
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      const [x, y] = path[i];
      add(x, y, 0);
      if (i === 0) continue;
      const [px, py] = path[i - 1];
      const sx = Math.sign(x - px), sy = Math.sign(y - py);
      let cx = px, cy = py;
      while (cx !== x || cy !== y) {
        const nx = cx + sx, ny = cy + sy;
        add(cx, cy, sx > 0 ? E : sx < 0 ? W : sy > 0 ? S : N);
        add(nx, ny, sx > 0 ? W : sx < 0 ? E : sy > 0 ? N : S);
        cx = nx; cy = ny;
      }
    }
  }
  for (const [x, y, bit] of ports) add(x, y, bit);
  return pipes;
}

const ENGINE_PARTS = [
  { id: 'f1', type: 'furnace', x: 6, y: 10, stoker: 250 },
  { id: 'b1', type: 'boiler', x: 6, y: 8 },
  { id: 'c1', type: 'cylinder', x: 10, y: 4, size: 'L' },
];

/** The reference atmospheric engine: steam valve A, injection valve B, drain through a check valve. */
export function referenceEngine() {
  return {
    parts: [
      ...ENGINE_PARTS.map((p) => ({ ...p })),
      { id: 'vA', type: 'valve', x: 9, y: 7, kind: 'cam', track: 'A', open: 1 },
      { id: 'vB', type: 'valve', x: 13, y: 8, kind: 'cam', track: 'B', open: 1 },
      { id: 'vC', type: 'valve', x: 11, y: 8, kind: 'check', dir: 'S' },
    ],
    pipes: pipesFrom(
      [
        [[8, 7], [10, 7]],                 // steam: boiler top to cylinder floor
        [[13, 10], [13, 6], [12, 6]],      // injection: cistern to the foot of the cylinder
        [[11, 7], [11, 9]],                // drain: cylinder floor to an open mouth
      ],
      [[8, 7, S], [10, 7, N], [12, 6, W], [11, 7, N]],   // ports into the boiler and the cylinder
    ),
    drum: { period: 8, slots: 24, tracks: { A: '111111111100000000000000', B: '000000000000111100000000' } },
    fixed: [],
  };
}

/** A reference answer to the coal bill: the steam is condensed in a separate tank, emptied by a pump on the beam. */
export function condenserEngine() {
  return {
    parts: [
      ...ENGINE_PARTS.map((p) => ({ ...p })),
      { id: 't1', type: 'tank', x: 13, y: 7, size: 'S' },
      { id: 'p1', type: 'cylinder', x: 13, y: 4, size: 'P' },
      { id: 'vA', type: 'valve', x: 9, y: 7, kind: 'cam', track: 'A', open: 1 },
      { id: 'vE', type: 'valve', x: 11, y: 8, kind: 'cam', track: 'B', open: 1 },
      { id: 'vI', type: 'valve', x: 12, y: 9, kind: 'cam', track: 'C', open: 1 },
      { id: 'vS', type: 'valve', x: 14, y: 6, kind: 'check', dir: 'W' },
      { id: 'vD', type: 'valve', x: 12, y: 6, kind: 'check', dir: 'S' },
    ],
    pipes: pipesFrom(
      [
        [[8, 7], [10, 7]],                              // steam
        [[11, 7], [11, 8], [12, 8]],                    // exhaust: cylinder floor to the tank
        [[12, 10], [12, 8]],                            // cold jet from the cistern, joining the exhaust
        [[13, 9], [14, 9], [14, 6], [12, 6], [12, 7]],  // tank floor, up to the pump, out to an open mouth
      ],
      [[8, 7, S], [10, 7, N], [11, 7, N], [12, 8, E], [13, 9, N], [13, 6, N]],
    ),
    drum: { period: 8, slots: 24, tracks: { A: '111100000000000000000000', B: '000000000000111111110000', C: '000000000000110000000000' } },
    fixed: [],
  };
}

const blankDrum = () => ({ period: 8, slots: 24, tracks: {} });
const fixedAll = (plant) => ({ ...plant, fixed: plant.parts.map((p) => p.id) });
const mineSite = (mine) => ({ ...SITE, mine: { ...SITE.mine, ...mine } });

// Two duties. The easy one leaves room for a clumsy engine; the hard one needs nearly every stroke.
const EASY = mineSite({ inflow: 30, level0: 1.9 });
const HARD = mineSite({ inflow: 36, level0: 1.9 });
// Deeper workings: a heavier rod, so the cylinder must pull a harder vacuum.
const DEEP = mineSite({ inflow: 36, level0: 1.9, depth: 80 });
const BUILD = ['pipe', 'cam', 'check', 'boiler', 'furnace', 'cylinder-L', 'cylinder-S', 'thermo', 'gauge'];

export const CONTRACTS = [
  {
    id: 'first-stroke', title: 'FIRST STROKE', year: 1712, place: 'Coneygree coalworks',
    brief: 'The pit is filling. Work the two valves by hand.',
    site: mineSite({ inflow: 10, level0: 2.08 }),
    start: () => fixedAll({ ...referenceEngine(), drum: blankDrum() }),
    ui: { palette: [], drum: false, hand: true },
    trial: { duration: 600, goal: 'drain' },
    hint: 'vB',
  },
  {
    id: 'valve-boy', title: 'THE VALVE BOY', year: 1713, place: 'Coneygree coalworks',
    brief: 'The boy who worked the valves has gone. Make the drum do his job.',
    site: EASY,
    start: () => fixedAll({ ...referenceEngine(), drum: blankDrum() }),
    ui: { palette: [], drum: true, hand: false },
    trial: { duration: 300, goal: 'hold' },
  },
  {
    id: 'connect', title: 'PIPEWORK', year: 1720, place: 'Wheal Fortune',
    brief: 'Boiler and cylinder are set, and the drum is cut. Pipe them up.',
    site: EASY,
    start: () => ({ parts: ENGINE_PARTS.map((p) => ({ ...p })), pipes: {}, drum: referenceEngine().drum, fixed: ['f1', 'b1', 'c1'] }),
    ui: { palette: ['pipe', 'cam', 'check'], drum: true, hand: false },
    trial: { duration: 300, goal: 'hold' },
  },
  {
    id: 'drowned-level', title: 'DROWNED LEVEL', year: 1765, place: 'Wheal Prosper',
    brief: 'A poor mine with a wet bottom level. Build an engine to keep it dry.',
    site: EASY,
    start: () => ({ parts: [], pipes: {}, drum: blankDrum(), fixed: [] }),
    ui: { palette: BUILD, drum: true, hand: false },
    trial: { duration: 300, goal: 'hold' },
  },
  {
    id: 'coal-bill', title: 'COAL BILL', year: 1766, place: 'Wheal Prosper',
    brief: 'The engine works, and eats the profit. Keep the pit dry on this heap.',
    site: HARD,
    start: () => fixedAll(referenceEngine()),
    ui: { palette: [], drum: true, hand: false },
    trial: { duration: 600, goal: 'hold', coal: 20 },
  },
  {
    id: 'cold-vessel', title: 'A COLD VESSEL', year: 1769, place: 'Kinneil',
    brief: 'Deeper workings and a smaller heap. This engine condenses its steam in a separate vessel. Cut its drum.',
    site: DEEP,
    start: () => fixedAll({ ...condenserEngine(), drum: blankDrum() }),
    ui: { palette: [], drum: true, hand: false },
    trial: { duration: 600, goal: 'hold', coal: 10 },
  },
  {
    id: 'own-engine', title: 'YOUR OWN ENGINE', year: 1776, place: 'Bloomfield colliery',
    brief: 'The same deep pit, the same small heap, and an empty yard.',
    site: DEEP,
    start: () => ({ parts: [], pipes: {}, drum: blankDrum(), fixed: [] }),
    ui: { palette: [...BUILD.slice(0, 7), 'cylinder-P', 'tank-S', 'tank-M', 'thermo', 'gauge'], drum: true, hand: false },
    trial: { duration: 600, goal: 'hold', coal: 10 },
  },
];

export const byId = Object.fromEntries(CONTRACTS.map((c) => [c.id, c]));
