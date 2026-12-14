# Caloric MVP: scope and interfaces

Working contract between the engine (`src/engine`), the renderer
(`src/ui/draw`) and the app shell (`src/ui`). DESIGN.md stays the long-term
design; this file says what the first playable build is and where it departs.

## 1. What the MVP is

Chapter I only, as five small contracts that open one mechanic at a time.
Nothing is locked; the order is a suggestion.

| # | id | the player does | new on screen |
|---|----|-----------------|---------------|
| 1 | `first-stroke` | works a finished engine by clicking its two valves | the scene only |
| 2 | `valve-boy` | paints the timing drum so the same engine runs alone | drum |
| 3 | `connect` | boiler, cylinder and mine are placed; lays pipes and valves | palette (pipe, valves) |
| 4 | `drowned-level` | builds the whole engine on an empty site | all parts, coal pile matters |
| 5 | `coal-bill` | same duty, under half the coal | tank, small pump cylinder, thermometer, gauge |

The engine is a beam engine: an open-topped cylinder hangs from one end of
a rocking beam, the mine's pump rod from the other. The rod's weight pulls
the piston up while steam fills the cylinder; condensing the steam lets the
atmosphere push the piston down, which lifts water. No crank or flywheel in
the MVP.

**The goal is in the scene, not on a card.** The mine is drawn in section
at the right. Water runs into the pit all the time; miners stand on a
ledge. The trial passes if the water is below the ledge when the clock runs
out and the coal heap has not run out. A contract card is one or two plain
sentences.

**What the player sees.** Every vessel is drawn in section with its
contents: water as a wash with a surface line, steam as pale puffs whose
density follows the vapour density, air as sparse specks, fog when steam is
condensing, droplets on a wall that steam is condensing on, fire by firing
rate, a plume where steam escapes, water gushing from an open pipe end.
Pressure and temperature are not drawn: they need a gauge or a thermometer,
which are cheap and are drawn where they are attached (a needle, a mercury
column). No numbers are needed to play; hovering an instrument gives one.

Text rules: plain words, name things by their ordinary names (boiler,
condenser, vacuum), no riddling. Buttons carry icons and a one- or two-word
label. No manual.

### Departures from DESIGN.md (MVP only)

- Engine is simplified (§4): lumped vessels, pipes as flow paths, a simple
  consistent steam model instead of CoolProp tables, semi-implicit stepping
  instead of full Newton. Good for water below about 5 atm.
- Free-piston beam engine and clock-driven drum instead of crank and
  shaft-geared drum.
- Contents are visible in section (DESIGN §1.2 hides all state).
- Trials are 10 to 20 simulated minutes from a warm boiler, not 8 hours
  from cold. No histograms, no Measure/Diagnose contracts yet.

## 2. Site and plant (data, JSON-serialisable)

Grid cells, `x` right, `y` down, 1 cell = 1 m. A side elevation: up is up.

```js
site = {
  w: 24, h: 14,
  ground: 11,                         // rows >= ground are earth (not buildable)
  beam:  { x: 15, y: 2, reach: 5 },   // pivot cell; pillar fills column x from y+1 down to ground
  mine:  { x: 20, depth: 60, bore: 0.3, stroke: 2, inflow: 30,   // m, m, m, m3/h
           pitArea: 4, level0: 1.0, ledge: 2.0, flood: 3.0 },    // m2, m of water in the pit
  leat:  { cells: [[0,10],[1,10],[2,10]], T: 283.15 },           // open cold-water channel
  ambient: { T: 285.15, p: 101325 },
};

plant = {
  parts: [
    { id: 'b1', type: 'boiler',   x, y },                    // 3 wide x 2 tall
    { id: 'f1', type: 'furnace',  x, y, stoker: 40 },        // 3 x 1; coal kg/h
    { id: 'c1', type: 'cylinder', x, y, size: 'L' },         // L: 2x3, S: 1x3, P (pump): 1x2
    { id: 't1', type: 'tank',     x, y, size: 'S' },         // S: 1x2, M: 2x2
    { id: 'v1', type: 'valve', x, y, kind: 'cam',   track: 'A', open: 1 },
    { id: 'v2', type: 'valve', x, y, kind: 'cam',   track: null, open: 0.3 },  // no track: a fixed throttle
    { id: 'v3', type: 'valve', x, y, kind: 'check', dir: 'E' },                // passes flow toward dir (N/E/S/W)
    { id: 'i1', type: 'thermo', x, y },                      // reads the part or pipe in that cell
    { id: 'i2', type: 'gauge',  x, y },
  ],
  pipes: { '4,7': 10, ... },          // cell -> mask, bit 1=N 2=E 4=S 8=W (a link sets a bit in both cells)
  drum: { period: 8, slots: 24, tracks: { A: '111111000000000000000000', B: '...' } },
  fixed: ['b1', 'f1'],                // ids the player cannot move or delete (set by the contract)
};
```

Rules the editor and the engine share (`src/engine/layout.js` exports them:
`footprint(part)`, `cellsOf(part)`, `validate(site, plant)`):

- (x, y) is the top-left cell of a part's footprint. `x`, `y` on a part
  give its top-left; footprints may not overlap each other, pipes, the
  pillar or the ground.
- A valve sits on a pipe cell that has exactly two links. Instruments sit
  on any part or pipe cell and do not block.
- **Ports.** A pipe cell with a link pointing into a boiler, tank or
  cylinder cell connects there. Height matters: the port is at the height
  of that pipe cell, and it draws water if the water surface is above it,
  otherwise steam and air. A link into the furnace does nothing.
- **Open ends.** A pipe link that points at an empty cell is an open
  mouth: it breathes the atmosphere. If the pipe's last cell is a leat
  cell, the end is under water and draws (or returns) leat water.
- **Heat by adjacency.** Parts whose footprints share an edge exchange
  heat through it. A furnace heats what touches it (put it under the
  boiler). A tank touching leat cells is cooled by the leat.
- **Beam.** A cylinder is linked to the beam if its top-centre is directly
  under the beam (same side, within `reach`), with clear cells above it.
  Its arm is the horizontal distance from the pivot. Beam swing is ±0.25
  rad, less if a cylinder's stroke is too short for its arm (stroke <
  0.5 x arm).

## 3. Engine API

```js
import { createSim } from '../engine/sim.js';

const sim = createSim(site, plant, { trial });  // trial: { duration: s, coal: kg } or null (free run)
sim.problems        // [{ kind, cells: [[x,y]], partId }] found at compile; sim still runs
sim.advance(dt)     // integrate dt simulated seconds (caller budgets wall time)
sim.snapshot()      // plain object, below; cheap; fresh each call
sim.setValve(id, open)      // hand operation of a cam valve (0 or 1); null returns it to the drum
sim.setStoker(id, kgPerHour)
sim.setDrum(drum)           // live edit while running
```

```js
snapshot = {
  t,                            // s
  drumPhase,                    // 0..1
  beam: { theta },              // rad, + = left end up
  parts: {                      // by id
    b1: { p, T, level, steam, air, wallT, relief, feed },
      // level: liquid volume fraction 0..1; steam, air: kg/m3 in the gas space;
      // relief: kg/s leaving by the safety valve; feed: kg/s of feed water
    t1: { p, T, level, steam, air, wallT, fog, wet },
    c1: { p, T, x, level, steam, air, wallT, fog, wet, linked },
      // x: piston height 0..1 of the stroke; level: water depth as a fraction of the
      // space under the piston; fog 0..1: condensing in the bulk; wet 0..1: film on the wall
    f1: { fire, coalRate },     // fire 0..1
    v1: { open, mdot, water },  // open 0..1; mdot kg/s, + toward E or S; water: fraction of the flow that is liquid
    i1: { value, ok },          // thermo: K (lagged); gauge: Pa absolute
  },
  runs: [                       // pipe runs: connected pipe cells between valves
    { cells: [[x,y], ...], level, steam, air, T,
      ends: [{ x, y, side, mdot }] }   // side N/E/S/W of that cell; mdot + = into the run
  ],
  outlets: [{ x, y, side, mdot, water, T }],  // open mouths; mdot + = blowing out
  mine: { level, bucket, lifted, spout },     // m of water; bucket 0..1; m3 lifted; m3/s now
  meters: { coal, coalLeft, lifted, strokes },
  status: 'running' | 'pass' | 'fail',
  faults: [{ kind, x, y }],     // e.g. 'flooded', 'coal-out', 'drowned'
};
```

## 4. Engine model (short)

- **Nodes.** Each boiler, tank and cylinder is one control volume holding
  water (liquid + vapour in equilibrium), air, and energy, with a two-layer
  iron wall (skin and core). Atmosphere and leat are boundary nodes. A
  pipe run that touches exactly one part or boundary is part of it (dead
  volume); other runs are small control volumes of their own.
- **Fluid.** Incompressible liquid, ideal-gas vapour, saturation line from
  Clausius–Clapeyron with those assumptions (fitted to the steam table,
  within about 1 % from 0 to 150 °C). Air is an ideal gas that does not
  dissolve; leat water releases its dissolved air where it first arrives.
- **Flow paths.** Valves and pipe links: orifice laws for gas and liquid,
  with the opening from the drum, a hand, or a check valve's pressure
  difference.
- **Heat.** Film between contents and wall skin (condensing, boiling,
  re-evaporation of the film, dry gas), skin to core, core to ambient,
  shared edges between parts, furnace gas to touching walls.
- **Beam.** One degree of freedom with inertia, the rod's weight, the
  pump's water load on its lifting stroke, friction and end stops.
- **Stepping.** Pressures of all nodes and the beam speed are solved
  together each step (linearised, implicit); mass and energy move by the
  resulting flows, so both are conserved exactly. The step adapts.
