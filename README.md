# Caloric

**Play Chapter I in the browser: <https://charlesr-w.github.io/Caloric/>** (seven
contracts, from working a mine engine's valves by hand to building one with a
separate condenser). It is a static page: `index.html` runs from any web
server with no build step. `npm test` runs the engine and contract tests;
`node scripts/ui-check.mjs` drives the page in headless Chromium.

The rest of this file describes the whole planned game, most of which is not
built yet; `docs/MVP.md` describes what is.

An engineering puzzle game about heat machinery, 1790–1910. Clients send
contracts: lift water from a mine, make ice at sea, measure what a liquid is
worth in foot-pounds, find out why an engine is short, liquefy air, then
hydrogen. You lay out plant on a schematic grid, program its valves on a
timing drum, place instruments, and run trials.

- Pipes laid side by side exchange heat, so a heat exchanger (counterflow or
  parallel) is a routing decision.
- Real-fluid properties from precomputed CoolProp tables: phase change,
  critical points and Joule–Thomson inversion are not scripted.
- You see only what you instrument. Thermometers lag, gauges drift, mercury
  freezes at −38.8 °C.
- Four contract types: Build, Measure (value ± σ against a hidden per-save
  truth), Diagnose (a sealed plant, instrument ports only), Standardize
  (tables and plants that later contracts use with their real cost and
  error).
- An earned entropy view, after the contract ABSOLUTE, shows where each
  plant destroys work.

Static web app, plain ES modules, no build step, no server. The engine is
DOM-free and runs under node for tests.

Status: design. Read [`DESIGN.md`](DESIGN.md). The first build is the
vertical slice in DESIGN.md §10.1: contracts DROWNED LEVEL, COAL BILL and
SHORT OF VACUUM, plus a headless liquid-air engine spike.

Sibling project and model: [`../MachineEpsilon`](../MachineEpsilon/DESIGN.md).
