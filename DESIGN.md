# CALORIC — design

A Zachtronics-style engineering game that makes the player reinvent
thermodynamics, from the mine pump to liquid helium. Static web app, no build
step, no server. First of four physics games built on the pattern of
MACHINE EPSILON (`../MachineEpsilon/DESIGN.md`).

## 1. Pitch

It is 1790. You run an engineering works that takes contracts for heat
machinery. Clients state a duty ("lift this water", "make this ice", "tell us
what this liquid is worth in foot-pounds", "find out why our engine is short").
You lay out plant on a schematic grid from a small catalogue of parts, program
its valves on a timing drum, place instruments, and run trials. The contracts
advance through 1910.

Four ideas carry the game:

1. **The what, never the how.** A contract states a duty, a budget and the
   trial conditions. The machine is the player's. Budgets and trials are chosen
   so that the obvious plant fails in a way an instrument can show: the
   cylinder wall thermometer swings by 60 °C every stroke, the gauge glass on
   the receiver never shows liquid, the throttle's flow falls to zero after five
   hours. The game never names the phenomenon a contract depends on, not on
   the card, in a memo, or in the manual.
2. **You see only what you instrument.** There is no omniscient state view.
   The player places thermometers, gauges, indicators and scales; each has a
   range, a lag, a resolution and a calibration error. Mercury freezes at
   −38.8 °C and then holds that reading. What the player can see directly is
   what an engineer on the floor sees: frost on a pipe, a sweating vessel, a
   steam plume at a leak, a glowing firebox.
3. **The earned view.** After the contract ABSOLUTE (§5.2, no. 7) the works
   gains a T–s view of any control volume and the **entropy overlay**: every
   component glows by the work it destroys, T₀·Ṡ_gen, with a ledger that
   accounts for every watt of the coal's work potential. This is the analogue
   of MACHINE EPSILON's float64 shadow: computed alongside the run, never used by
   the plant, and it shows where the run went wrong.
4. **You build your own standards.** Standardize contracts produce artefacts
   that later contracts use with their real cost and error: your ammonia
   saturation table becomes the conversion inside your ammonia vapour-pressure
   thermometer; your platinum-thermometer calibration is what you certify
   hydrogen's boiling point with; your liquid-air plant is the works' supply of
   liquid air (its rate, its price per kilogram, and the CO₂ snow it lets
   through) when you build the hydrogen liquefier.

The physics is real and the numbers are SI internally. Constants of nature
are fixed at their true values. Per-save hidden truths live in samples,
apparatus and faults (a client's liquid, a platinum wire's purity, the size of
a leak), never in fake constants.

## 2. Physical substrate

### 2.1 Grid and topology

- The site is a rectangular grid (typically 32 × 20 cells). A cell is 1 m of
  plant. Parts occupy footprints; pipes occupy one cell per segment.
- **Pipe tiles**: straight, bend, tee, cross (connected), **crossover** (two
  independent pipes in one cell), and **coil** (10 m of tube packed into one
  cell). Bore classes 6, 12, 25, 50, 100 mm set volume, flow resistance, inner
  area, wall mass and pressure rating.
- **Adjacency rule.** Two cells that share an edge and both hold a wall (pipe,
  vessel, cylinder barrel, regenerator shell) exchange heat through that edge
  with conductance UA_edge (per pair of tile types, §2.5). A crossover cell
  couples its two pipes with UA_cross. A cell next to a sink tile (river, sea,
  ice, hall air) exchanges heat with the sink. Diagonal neighbours do not
  couple. An empty cell between two runs isolates them.
  Consequence: a heat exchanger is two pipe runs laid side by side. Counterflow
  versus parallel flow is the direction the player routes the fluids. A
  cylinder placed against a steam vessel is jacketed. A flue routed along a
  boiler shell is an economiser. None of these is a part.
- **Coverings** are painted onto cells: lagging (felt, then magnesia from 1880)
  and vacuum jacket (from 1892; a closed region). Lagging adds a conduction
  resistance on faces exposed to ambient. A vacuum jacket removes conduction and
  convection from the region's outer faces to ambient and leaves radiation.
  Coverings do not affect contact faces inside the region.

### 2.2 State variables

The network compiles to four kinds of node.

- **Control volume (CV)** k: one per pipe cell, per vessel, per cylinder space,
  per regenerator slice, and one **throat CV** inside every restriction
  (throttle, valve, check valve) with its own small wall. Volume V_k
  (constant, or V(θ) for a cylinder). Contents:
  - m_k, mass of the CV's **principal fluid** (one of air, water, ammonia,
    CO₂, ethylene, hydrogen, helium-4, set by its circuit), liquid and vapour
    together;
  - n_kj, gas-phase mass of each **minor species** j ∈ {H₂O, CO₂, air};
  - d_kj, condensed (deposited) mass of each minor species, on the wall;
  - U_k, total internal energy of all of the above.
  Solver unknowns are (ρ̄_k = m_k/V_k, T_k) and n_kj; m_k and U_k are
  functions of them (§2.4). A CV never empties: below the tables' floor
  (1 Pa) the principal fluid is an ideal gas, so "vacuum" is a low-density
  state, not a missing one.
- **Sample CV**: a vessel filled with a contract's **sample liquid**
  (PADDLE): incompressible, ρ and c(T) = c₀(1 + β(T − 293 K)) with per-save
  c₀ and β, no vapour. Only the sample's own contracts use it.
- **Wall node** w: one per CV that has a wall, plus one per vessel/cylinder
  head. State: wall internal energy E_w, with T_w = E_mat⁻¹(E_w/m_w), where
  E_mat(T) = ∫ c_mat dT is tabulated per material.
- **Shaft**: angle θ and speed ω.

### 2.3 Conservation (per CV, per wall, per shaft)

A flow path i between CVs carries principal mass at rate ṁ_i (positive into
k). What it carries depends on the upstream port (§2.5): a **vapour draw**
carries principal vapour at h_v and minor gases in the ratio n_j/m_vap of the
upstream gas space; a **liquid draw** carries principal liquid at h_l and no
minor gas; a **homogeneous draw** (pipes, cylinders) carries the bulk mixture
at bulk h and minor gases in the ratio n_j/m. Write h_i and w_ij for the
carried specific enthalpy and minor ratio. Then, over a step from t_n to
t_{n+1} (backward Euler, every rate at t_{n+1}):

    m_k⁺  − m_k  = Δt Σ_i ṁ_i
    n_kj⁺ − n_kj = Δt (Σ_i ṁ_i w_ij + Ṡrc_kj − Ḋ_kj)          (Ṡrc: sources, below)
    d_kj⁺ − d_kj = Δt Ḋ_kj
    U_k⁺  − U_k  = Δt (Σ_i ṁ_i (h_i + Σ_j w_ij h_j(T_up)) + Σ Q̇_into_k + Ẇ_stir,k + Ḣ_src,k)  −  p_k⁺ (V_k(θ⁺) − V_k(θ))
    E_w⁺  − E_w  = Δt Σ Q̇_into_w   (films, contact edges, ambient, radiation, axial conduction, friction heat)

Minor-species **sources**: water drawn from a sink (leat, river, sea, feed
tank) carries dissolved air at 2.3 × 10⁻⁵ kg per kg (saturation at 10 °C).
The model has no dissolution (§2.10), so this air enters the gas space of the
first CV it reaches. Open atmosphere ports carry humid air with 300 ppm CO₂.

Shaft (I = flywheel plus attached parts). A discrete momentum equation with
midpoint kinematics, using the cylinder torque that matches the fluid's
discrete work:

    I (ω⁺ − ω)/Δt = Σ_cyl τ_k − τ_load − τ_fric
    θ⁺ − θ        = Δt (ω + ω⁺)/2
    τ_k = (p_k⁺ − p_back⁺) (V_k(θ⁺) − V_k(θ)) / (θ⁺ − θ)
          (→ (p_k⁺ − p_back⁺) A_p dx/dθ at the midpoint angle when |θ⁺ − θ| → 0)

τ_load and τ_fric are evaluated at the midpoint (ω + ω⁺)/2, friction with a
regularised sign (tanh(ω_mid/ω_ε)) so that start-up and stopping are smooth.
Multiplying the first line by θ⁺ − θ gives ½I(ω⁺² − ω²) = Σ τ Δθ exactly, so
the shaft's kinetic energy changes by exactly the piston work the fluid gave
up (its −p⁺ΔV term) less the load and friction work. Friction work τ_fric Δθ
is added to the wall node where it is dissipated. Unlike an energy-only
update, this determines the motion (no spurious ω⁺ = −ω or stuck-at-rest
solutions); §8.1 tests start-up from rest, stopping and reversal.

Each transfer is computed once and subtracted from one node and added to the
other, the piston work term is the same number on both sides, and walls carry
energy, not temperature, as state. Mass, minor-species mass and total energy
(fluid + walls + shaft kinetic + sinks + load output) are therefore conserved
to round-off in every step, including steps with an accelerating flywheel and
strongly temperature-dependent c_mat (tested, §8.1).

Kinetic and potential energy of the fluid are neglected outside the flow laws
(low Mach number in CVs; §2.10). Because a flow carries the upstream
enthalpy into a CV that comes to equilibrium, throttling is isenthalpic and
its temperature change comes from the real-fluid tables. Joule–Thomson
cooling, heating above the inversion temperature, and flash vaporisation all
emerge without a special rule.

### 2.4 Fluid properties

**Source.** Tables generated offline from CoolProp (pinned version, HEOS
backend) by `tools/build_tables.py`: IAPWS-95 water, Tillner-Roth ammonia,
Span–Wagner CO₂, Smukala ethylene, Leachman normal hydrogen, Ortiz-Vega
helium-4, and Lemmon et al. air. Peng–Robinson is not used: it places liquid
densities and the hydrogen and helium inversion curves too far off for
contracts whose margin is the inversion curve.

**One potential per fluid.** The table stores the Helmholtz energy f(ρ, T)
on a (ln ρ, ln T) grid, refined near the critical point, as a piecewise
biquintic Hermite spline built from CoolProp's analytic derivatives at the
nodes (f, f_ρ, f_T, f_ρρ, f_ρT, f_TT, …). The spline is C²; every property
comes from it: p = ρ² f_ρ, s = −f_T, u = f + T s, h = u + p/ρ, c_v, and the
Jacobian entries. Thermodynamic identities (du = T ds − p dv, Maxwell
relations) therefore hold exactly for the spline, whatever its interpolation
error, so the model cannot create work or destroy entropy through
inconsistent tables. This follows the idea of the IAPWS SBTL guideline
(spline-based table look-up) with a single potential in place of separate
property splines.

**Saturation** is computed by `build_tables.py` from the same spline by the
Maxwell construction (equal p and Gibbs energy) and stored as splines in T:
p_sat, ρ_l, ρ_v, and f at both. Between nodes those splines are only
starting values: at run time the endpoints at T are polished by a
safeguarded Newton iteration (bracketed, falling back to bisection) on
p(ρ_l, T) = p(ρ_v, T) and g(ρ_l, T) = g(ρ_v, T), evaluated on the Helmholtz
spline itself, until both relative residuals are below 10⁻¹², and cached
per T. The dome is therefore consistent with the single-phase surface at
every temperature, not only at the nodes. Non-convergence is an engine
fault; §8.1 sweeps every fluid densely in T to show it never occurs.

**Air** is treated as a pure fluid: the Lemmon pseudo-pure Helmholtz function,
with its own Maxwell saturation curve. That curve lies between real air's
bubble and dew lines (78.8 and 81.6 K at 1 atm); the 3 K glide and oxygen
enrichment are not modelled (§2.10). Single-phase accuracy is CoolProp's;
saturation is tested against the bubble/dew bracket, not a single value.
CoolProp's own two-phase routines for pseudo-pure fluids are not used.

Also shipped: sublimation and vapour-pressure curves for the minor species
(H₂O, CO₂; air as minor uses nitrogen's curves, triple point 63 K), and
transport properties μ, k, Pr on a coarser grid for film coefficients.
Float32 storage of node data, Float64 evaluation, ≤ 1 MB per fluid, loaded
on first use.

**Evaluation at (ρ̄, T), principal fluid alone.** If ρ_v(T) < ρ̄ < ρ_l(T) the
state is two-phase: liquid volume V_l = V (ρ̄ − ρ_v)/(ρ_l − ρ_v), quality
x = (1/ρ̄ − 1/ρ_l)/(1/ρ_v − 1/ρ_l), p = p_sat(T), u, s, h by the lever rule.
Otherwise the single-phase surface.

**With minor gases** (n_j > 0, ideal, constant c_p, occupying the gas space
V_g together with principal vapour, Dalton):
- principal vapour only: V_g = V; p = p_f(ρ̄, T) + Σ_j n_j R_j T / V;
- principal liquid present (two-phase or compressed): one branch covers both,
  so the pressure stays finite and continuous as the gas space shrinks. The
  gas space of volume V_g holds principal vapour at ρ_v(T) and the minor
  gases; the liquid may be compressed above p_sat; V_g solves p_f(m_l/(V − V_g), T) = p_sat(T) + Σ_j n_j R_j T / V_g with
  m_l = m − ρ_v(T) V_g (1-D Newton). Liquid and bubble vapour both count in m
  and U;
- U = m_l u_l + m_v u_v (or m u_f in single phase) + Σ_j (n_j u_j(T) + d_j u_j,cond(T)).

**Freezing of the principal fluid** is not modelled as a phase. The fault
"frozen" occurs when a CV holds condensed principal fluid (liquid fraction > 0)
below its triple-point temperature, or principal vapour denser than its
sublimation curve allows. Dilute principal vapour below the triple point is
legal. Trials are set so that no intended plant approaches the fault in
Chapter I (§5.2); it is reachable on purpose for ammonia, CO₂ and water in
later contracts.

### 2.5 Flow paths

Every connection between two CVs is a flow path with a law ṁ(p_up, p_dn,
state_up, opening). All laws are regularised near Δp = 0 so that Newton sees a
smooth function:

    every law of the form ṁ = K sqrt(|Δp|) sign(Δp) is used as ṁ = K Δp / sqrt(|Δp| + Δp_lam)
    (linear for |Δp| ≪ Δp_lam, square-root above; Δp_lam = 10⁻⁴ p_up)

- **Orifice / valve** (throttle, cam valve, check valve, ring leak, leaks):
  gas upstream:
  ṁ = C_d A p_up · sqrt( 2γ/((γ−1) Z R T_up) · (r^{2/γ} − r^{(γ+1)/γ}) ),
  r = max(p_dn/p_up, r*), r* = (2/(γ+1))^{γ/(γ−1)} (choked below r*), with
  γ and Z taken from the tables at the upstream state. Liquid or two-phase
  upstream: ṁ = C_d A sqrt(2 ρ_up Δp) (homogeneous, no flashing choke).
  The opening a ∈ [0, 1] scales A. Which form applies, and the ρ, γ, Z used,
  are those of the phase the port draws (§2.3): vapour properties for a
  vapour draw, saturated-liquid density for a liquid draw, bulk for a
  homogeneous draw.
- **Pipe friction** between consecutive pipe cells:
  Δp = f (L/D) ṁ²/(2 ρ A²), f = max(64/Re, 0.316 Re^{−1/4}) (Blasius,
  hydraulically smooth; declared).
- **Check valve**: a = clamp((Δp − p_crack)/Δp_full, 0, 1), smooth-step.
- **Cam valve**: a = drum track value at the current drum angle, with a
  linear ramp of 5° at each slot edge (§3).
- **Pump** (liquid, positive displacement, shaft- or line-driven): a
  displacement flow ṁ_d = ρ_draw V_d N from suction to discharge, plus a
  separate slip path from discharge back to suction (an orifice whose area is
  set so that net delivery reaches zero at the head rating). Slip lives only
  in that path. A pump whose inlet draws vapour displaces vapour and delivers
  almost nothing (vapour lock), which matters for a feed pump drawing
  near-saturated water. Shaft work per step W_p = V_d N Δt Δp / η_m. Energy:
  the displacement flow carries ṁ_d h_up, and the discharge CV also receives
  η_m W_p as a direct work term (so no division by ṁ, and at zero delivery the
  work still lands somewhere); (1 − η_m) W_p is friction heat to the pump
  casing's wall node.
- **Vessel ports** are phase-selective. A port at height h_port ∈ [0, 1] of a
  vertical vessel is a liquid draw when the liquid fraction φ_l > h_port, else a
  vapour draw, blended over a band of 0.02 for smoothness (§2.3 defines what
  each draw carries). Pipes and cylinders are homogeneous draws.

### 2.6 Heat transfer

- **Fluid ↔ own wall**: Q̇ = h A_w (T_w − T_f).
  - single-phase forced convection, Dittus–Boelter scaling
    h = h_ref (Re/Re_ref)^0.8 (Pr/Pr_ref)^0.4, floored by natural convection;
  - condensing (vapour present, T_w < T_sat): h = h_cond (Nusselt film order,
    5–15 kW/m²K for steam; scaled per fluid);
  - boiling (liquid present, T_w > T_sat): h = h_boil(ΔT) (Rohsenow form,
    capped below the critical heat flux; over the cap the wall dries and h
    drops to the vapour value, so an overfired boiler burns its plates);
  - in a vessel, the wetted fraction of A_w is φ_l (vertical vessel).
- **Contact edges** (§2.1): Q̇ = UA_edge (T_a − T_b). UA_edge per tile pair
  is tabulated in `data/contact.json` (lapped tubes, tube against shell,
  anything against a sink).
- **Axial conduction** along consecutive wall nodes of a pipe, regenerator
  shell or vessel: k_mat(T) A_metal / L.
- **To ambient** from exposed faces: natural convection h_amb(ΔT) in series
  with the lagging resistance t/(k A), plus radiation
  Q̇ = ε_eff σ A (T_amb⁴ − T_w⁴), always evaluated in T⁴ form (not
  linearised). Vacuum jacket: radiation only, ε_eff = 1/(1/ε₁ + 1/ε₂ − 1);
  bare glass ε = 0.9, silvered 0.02.
- **Materials** (`data/materials.json`, NIST cryogenic property fits):
  cast iron, wrought iron, steel (1860+), copper, brass, glass, with c(T) and
  k(T) from 1.5 K to 1000 K (the lowest
  temperature any contract reaches is the pumped helium of HELIUM, ≈ 3 K). The fall of c(T) at low temperature is real, so the
  last stage of a cooldown goes faster than the first.
- **Furnace**: coal at feed rate ṁ_c (the stoker setting) burns completely
  with LHV = 31 MJ/kg and a fixed air ratio; the product gas stream ṁ_g has
  constant c_pg and enters the furnace cell at the adiabatic flame temperature
  T_ad = T_amb + ṁ_c LHV/(ṁ_g c_pg). The gas then flows through flue tiles the
  player routes. Gas → adjacent wall: h_g A (T_g − T_w) + ε_g σ A (T_g⁴ − T_w⁴)
  in the firebox, convection only in the flue. Whatever leaves the chimney is
  stack loss. Draught is not modelled; the gas flow is set by the firing rate.
- **Sinks**: river/leat and sea (water at the trial temperature, infinite),
  ice bath (0 °C until its stock is melted; stock and price on the card), hall
  air (contract WARMING MACHINE), atmosphere (everywhere, through exposed faces;
  plus open ports at p_amb, T_amb, relative humidity and 300 ppm CO₂ per trial).

### 2.7 Impurities, deposits and lubricant

- **Deposition.** In each CV, a minor species j with gas partial pressure
  p_j > p_sat,j(T) (or p_sub,j(T) below its triple point) deposits the excess
  onto the CV wall (n_kj → d_kj). The latent heat appears through U_k, which
  includes deposits (§2.4). A deposit sublimes or evaporates back when
  p_j < p_sat,j(T). Deposition is a stiff relaxation (rate ∝ the excess, time
  constant 0.1 s) rather than an algebraic switch, so Newton sees a smooth
  function. Liquid deposits in a cell with a bottom drain port leave by it.
- **Plugging.** Each CV has an open fraction o_k = (1 − V_dep,k/V_clog,k)₊,
  V_clog,k = 0.3 V_k. Every flow path between CVs a and b has
  A_eff = A · min(o_a, o_b), whichever way the fluid flows. A restriction's
  throat CV (§2.2) has a tiny volume and is where an isenthalpic expansion
  arrives cold, so throttles plug first, and a reversed flow meets the same
  plug. Warming the throat sublimes the deposit and reopens it.
- **Air as a minor species** (trace air in hydrogen) condenses and freezes on
  nitrogen's vapour-pressure and sublimation curves (§2.4).
- **Purifier part** removes H₂O and CO₂ from the stream with effectiveness 0.99
  until its charge (kg) is spent; consumable cost per kg; adds Δp.
- **Lubricant.** Ring friction opposes the shaft's motion with torque
  τ_ring = F_ring f_lub(T_wall) |dx/dθ| sign(ω); its work over a step,
  τ_ring Δθ, is heat into the barrel wall node. f_lub = 1 above the oil's pour
  point and exp((T_pour − T)/8 K) below it; above a cap the cylinder seizes
  (fault). Above its smoke point the oil chars and F_ring doubles
  for the rest of the trial. Oils (tallow, mineral, petroleum ether from
  1900) have different pour points, prices and ring leakage.

### 2.8 Mechanics

- **Cylinder**: bore D, stroke 2r, rod L, clearance V_c, crank-pin angle φ on
  its shaft. x(θ) = r(1 − cos θ′) + L − sqrt(L² − r² sin² θ′), θ′ = θ + φ.
  V = V_c + A_p x. Single- or double-acting. Ring leak: an orifice from the
  cylinder space to the back side (other CV or crankcase at ambient) with
  area by ring grade. The barrel wall is a wall node with contact edges like
  any other tile.
- **Shaft**: flywheel inertia I, bearing friction τ_b = (τ₀ + b|ω|) sign(ω)
  (bearing heat goes to the frame, which loses it to the room). Faults: stall (ω below the card's minimum for 10 s after
  start-up), overspeed (flywheel bursts above its rating).
- **Loads**: mine pump (lifts ρ g H × displaced volume on its up-stroke, with
  volumetric efficiency); Prony brake (set torque; dissipates into its cooling
  water; it is also an instrument); falling weight on a drum (PADDLE; drop
  height, mass and the impact speed at the floor are physical); paddle stirrer
  inside a vessel (its shaft work goes into U_k); line-shaft drive (supplies
  whatever torque holds its speed, billed per kWh in coal equivalent).
- **Ice-can tank** (Chapter III): a brine CV (incompressible, c_p and
  freezing point of 22 % NaCl brine) holding cans of fresh water (from the ship's
  tanks, at the sea temperature). The cans are one lumped water mass with frozen fraction
  z: heat leaves them to the brine through UA_can; they cool to 0 °C, freeze
  (latent 334 kJ/kg) and are credited as ice when z = 1 and are refilled.
  Evaporator coils exchange heat with the brine by the adjacency rule. The
  product meter is tonnes of ice credited.

### 2.9 Instruments

Each instrument is placed on a port, a wall, a shaft or a vessel. It reads
the local true value through its own model and writes to the logbook at the
player's sampling interval. Calibration errors are per-save hidden draws.

| instrument | range | lag / dynamics | resolution | error model |
|---|---|---|---|---|
| mercury thermometer | −38.8 … 356 °C | first order, τ = C_bulb/(h A_bulb) (≈ 15 s in liquid, ≈ 3 min in still gas) | 0.1 °C | zero ±0.3 °C, gain ±0.5 %; below −38.8 °C the column freezes and holds its last reading; above 356 °C it bursts |
| alcohol thermometer | −110 … 78 °C | as mercury | 0.5 °C | scale made linear between 0 and 50 °C; real ethanol expansion makes it read wrong outside that, by a smooth per-save curve |
| gas thermometer (const. volume; H₂ from 1880, He from 1905) | 15 (He: 3) … 1000 K | minutes | manometer's | dead space at room temperature and bulb contraction are physical; reads a pressure, which the player converts |
| platinum resistance (1887) | 15 … 1300 K (bridge) | seconds | 0.001 Ω | true R(T) is a per-save wire: residual resistance + Bloch–Grüneisen term; ships uncalibrated |
| vapour-pressure thermometer (fluid X) | where X is two-phase in the bulb | seconds | gauge's | converts p → T through the player's own Standardize table |
| mercury resistance wire | – | seconds | 10⁻⁵ Ω | true R(T) falls to zero below 4.15 K (epilogue only) |
| Bourdon gauge | vacuum, 0–2, 0–10, 0–100, 0–300 atm | line volume | 1 % FS | zero offset, hysteresis; over-range sets it with a permanent zero shift |
| mercury manometer | 0–1.2 atm absolute | line volume | 0.5 mmHg | absolute; the low-pressure standard |
| Watt indicator | one cylinder | second-order spring, f_n ≈ 25 Hz, ζ = 0.1 | – | rings after sharp admission at speed |
| Prony brake | torque × ω | – | 0.5 % | is also the load |
| coal scale | coal fed | – | 0.1 kg | – |
| calorimeters (water, ice) | heat | physical vessel | – | water equivalent of the vessel is per-save |
| gauge glass | liquid level in a vessel | – | 2 % | lowers the vessel's pressure rating |
| clock | – | – | 1 s | always present |

The Watt indicator draws p against piston position for one revolution; its
enclosed area is indicated work. It is available from the first contract.

### 2.10 Declared simplifications

Shown on a manual page titled "What the works' calculations leave out".

1. Lumped CVs in phase equilibrium. No stratification except phase-selective
   vessel ports; no slip in two-phase pipe flow; no metastable states.
2. No fluid kinetic or potential energy outside flow laws; hydrostatic head
   only in the mine pump load.
3. Air is a pure fluid (the Lemmon pseudo-pure Helmholtz function with its
   own saturation curve): it liquefies at one temperature for a given
   pressure, between real air's bubble and dew points, and there is no oxygen
   enrichment as liquid air boils.
4. Hydrogen is normal hydrogen (3:1 ortho:para); ortho–para conversion and its
   heat are not modelled.
5. Minor species are ideal and do not dissolve in liquids. Dissolved air in
   sink water is a source that releases at once (§2.3). No mixtures of
   principal fluids: no absorption machines (ammonia–water), no
   vapour-pressure depression by a dissolved impurity.
6. The principal fluid has no solid phase; freezing it is a fault (§2.4).
   Ice production is a dedicated load (ice-can tank, §2.8).
7. Furnace combustion is complete, at a fixed air ratio, with constant-c_p
   products; no draught model.
8. Friction and film coefficients are correlations with stated ranges; there
   are no turbulence or flow-separation models.
9. Rigid parts: no thermal stress or creep; bursting is a pressure threshold.

## 3. The timing drum

The program layer. One drum per plant, either geared 1:1 to a chosen shaft
(drum angle = crank angle) or driven by a clock with a period from 1 s to 6 h.
The drum has one track per cam valve and 36 slots of 10°. Each slot is open or
closed; a valve's opening ramps linearly over 5° at a slot edge. The player
paints tracks on a grid under the site view. Cycles are visible: the drum
cursor sweeps the grid while the plant runs.

Clock-driven drums handle slow sequences: blow-down of a condenser, switching
a pair of exchangers to thaw one while the other runs, the cycle of a
quasi-static engine in ABSOLUTE.

There are no other logic elements. Check valves and the physics do the rest.

## 4. Screen

One screen, desktop. Cream drafting linen, ink line drawing, sepia rules.
Temperatures are never colour-coded on the schematic (§1, idea 2). The
entropy overlay, once earned, is an ember glow drawn over the ink. Original
look; no borrowed assets.

```
+--------------------+----------------------------------------------+------------------------+
| CONTRACT           | SITE                                         | INSTRUMENTS            |
| client, year       |  part palette (era-gated)                    |  dials of placed       |
| duty / question    |  grid: parts, pipes, sinks, coverings        |  instruments, live     |
| budgets            |  frost, sweat, plume, glow, ice (cues)       +------------------------+
| trials ● ● ○ ✗     |  inspector: part parameters, £               | LOGBOOK                |
| memos (2, closed)  |  view: SITE | INDICATOR | T–s* | Ṡgen*       |  strip plot, 2 cursors |
| report form        |   (* after ABSOLUTE)                         |  Δt Δy slope ∫ mean    |
|  (value ± σ)       |                                              |  table, CSV export     |
+--------------------+----------------------------------------------+------------------------+
| TIMING DRUM  tracks × 36 slots                                    drum: shaft 1 ▾ / clock   |
+---------------------------------------------------------------------------------------------+
| ⏮ ▶ ⏩ ⏭   04:17:33  ×600 (projective)   trial: FROST ▾   | COST £  COAL  SPACE |  Verify   |
+---------------------------------------------------------------------------------------------+
```

- **Run / Fast / Skip-to-steady** on one trial; the clock shows simulated time
  and the current compression (§6). **Verify** runs every trial headless and
  produces the score card.
- A failed trial is selected automatically and the run stops at the fault,
  with the fault located on the site.
- **Logbook** tools are deliberately plain: two cursors giving Δt, Δy, slope,
  mean and ∫y dt between them. No fitting. CSV export for players who fit
  elsewhere.
- **Bench**: Measure, Diagnose and Standardize sites include a bench area
  where the player can build any rig from the catalogue to test instruments
  or samples. Bench time counts in HOURS.
- **Manual**: part data sheets (dimensions, prices, ratings, materials tables),
  instrument data sheets, the works' steam table (water only; ammonia is a
  contract), coal and price list, the simplifications page. It states
  properties and never explains phenomena.
- Three plant slots per contract; localStorage; export/import of the whole
  save as JSON. WebAudio (off by default): valve clack, hiss, fault bell.
- Units: SI with °C and atm for display, plus period units on Chapter I cards
  (duty in millions of foot-pounds per 94-lb bushel). Toggle in settings.

## 5. Contracts

### 5.1 Verbs and scoring

Every contract has trials (the analogue of decks): fixed, hand-designed
conditions that carry the lesson, plus random draws that stop special-casing.
Each card states the initial state of a trial. The default: metal at the
air temperature, water-side parts filled from the trial's water source at its
temperature, gas circuits charged at ambient, fires unlit. Every input
(coal, line-shaft kWh, air from a main, consumables) is metered from the
first second of the trial, so warm-up is paid for and a plant cannot store
energy before a metering window and coast through it.

| verb | the player delivers | pass | scored on (histograms) |
|---|---|---|---|
| **Build** | a plant | every trial meets the duty within budget, no fault | COST (£ of parts), the contract's resource metric (COAL per duty, kWh per kg, …), SPACE (cells) or HOURS to first product |
| **Measure** | value ± σ for a hidden per-save quantity | \|x − μ\| ≤ 3σ and σ ≤ σ_req | LOG SCORE S = ln(σ/σ_req) + (x − μ)²/(2σ²), HOURS, COST |
| **Diagnose** | the fault class, and its magnitude ± σ, for a sealed plant | right class (one free retry, then a revisit costs HOURS) and the Measure rule on magnitude | LOG SCORE, HOURS of access, COST of instruments |
| **Standardize** | a table or a plant the works will use | each check point passes the Measure rule (tables) or the plant passes its Build trials | LOG SCORE or COST/resource, and what it costs downstream |

S is the Gaussian negative log-likelihood less a constant, a proper scoring
rule: the best expected score comes from reporting your honest estimate and
your honest σ. Multi-point reports sum S. σ has a floor σ_min (per report,
set from the best instruments the contract allows, typically σ_req/20), so S
is bounded below.

**Submission.** Experiments are free and unlimited; they never touch the
score. Scoring happens in **batches**: the player opens a scored batch, the
client sends three fresh samples (another liquid, another sealed plant
or another sample bulb, drawn from the same distribution with new seeds), and the
player submits a report for each. Nothing about a sample's truth is shown
until all three are submitted; then the verdicts, S and μ are revealed. The
batch passes if every report passes; its score is the mean S, and its HOURS
are the batch's total. A batch cannot be abandoned once opened: it is
scored with whatever has been submitted, and a missing report scores as a
fail. The contract passes once any batch passes. Its LOG SCORE on the score
card and histogram is the mean over every committed batch, and HOURS is
cumulative over all batches, so retrying has a visible cost and lucky
retries are averaged away. With σ ≥ σ_min, guessing
three unknown values to within a few σ_min is not a viable strategy.

Where the truth does not vary between samples, either because it is a
property of nature (AMMONIA TABLE's saturation curve, a boiling point at a
given barometer) or because it belongs to the works' persistent apparatus
(COLD STANDARD calibrates the one works platinum wire that HYDROGEN later
reads),
a new sample cannot hide it. For those reports a batch is a single
report, only the first batch is scored, and its verdict shows pass or fail per point and the total S, never
μ. Later versions of the artefact are accepted and used downstream, but not
scored. (A player who copies published data passes; the game does not try to
prevent that.)

**Histograms.** No server. `tools/register.mjs` builds a population per
contract offline: the curriculum solutions plus a random search over their
parameters (sizes, timing, routing variants), keeping passing plants. The
bins are frozen into `data/register/*.json` and the card labels them "designs
on the works' register". A player can export a score slip (a short string)
and import friends' slips, which are drawn as markers on the same histograms.

**Per-save truth.** A save has a seed. Hidden quantities belong to physical
things, and each thing's draw is `hash(seed, thing id, sample no.)`: a
client's sample, a sealed plant, and each piece of the works' own apparatus
(`works-pt-thermometer`, `works-mercury-1`, …). The works' apparatus keeps its
identity across contracts, so the platinum wire calibrated in COLD STANDARD is
the wire read in HYDROGEN. Re-running a trial never redraws anything.

**Requisition** (no dead ends): any contract may be subcontracted. The works'
reference plant or table is issued and the next contract opens. For
Standardize contracts the reference artefact is deliberately mediocre (a slow
air plant at a high price; a table with σ three times the target).

**Artefacts.** A Standardize result is an immutable, versioned artefact.
- A **table** artefact is the player's submitted points ± σ, the conversion law
  between them (piecewise linear in the variables the card names, e.g.
  ln p against 1/T), and an extrapolation law the player chooses.
- A **supply** artefact is a plant's record measured on its own trials at the
  conditions its card states: delivery temperature and pressure, sustained
  rate (kg/h), cooldown time, price per kg (line-shaft energy, consumables,
  wear), and contamination (CO₂, H₂O, air in kg per kg of product). A
  downstream site shows it as a source tile with that rate cap, price and
  contamination.
Downstream contracts pin one version. Accepting a new version marks
downstream results stale until they are re-verified; the contract chart shows
it. The curriculum suite runs downstream contracts with both the reference
(requisitioned) artefact and the intended player artefact.

### 5.2 Campaign

Each line: contract — year — verb — what is asked — what the trials force.
(★ = optional, never gates.)

**Chapter I · Fire engines (1790–1815)** — water and steam; air as minor.

1. DROWNED LEVEL — 1791 — Build. Lift 30 m³/h from 60 m at a poor mine.
   Boilers of the available class are rated 1.1 atm absolute; the largest
   cylinder in the catalogue is 1.5 m bore. Coal budget generous (duty ≥ 5 M,
   about 1.4 × the intended plant's coal). Forces, by rating, size and coal
   together: steam at 1.1 atm exhausting to air gives 0.1 atm on the piston,
   so a non-condensing engine needs the largest cylinder, barely moves the
   pump rod, and burns about twice the budget; condensing the steam under the
   piston and letting the atmosphere push gives about 0.6 atm. The suite
   carries an oversized non-condensing engine as an adversarial alternative
   that must fail. Trials SPRING, AUGUST (warm leat), FROST (leat 3 °C, air
   1 °C), FLOOD (+40 % inflow for 2 h).
2. COAL BILL — 1793 — Build. Same duty; coal ≤ 0.45 × contract 1's par
   (duty ≥ 18 M), all coal metered from first firing. Forces: a cylinder cooled every stroke condenses the next
   charge on its own wall; condense elsewhere, keep the cylinder hot. Air
   released from the feed water collects in a separate condenser until a pump
   removes it (dissolved air in the leat water, §2.3), so the plant also needs
   an air pump (cylinder plus check valves). Jacketing the cylinder against
   the boiler is an accepted extra. Adversarial alternative that must fail:
   fire hard early to store heat, then coast.
3. CUT-OFF — 1812 — Build. Duty ≥ 45 M; wrought-iron boilers rated 4 atm.
   Forces: admit steam for a fraction of the stroke and let it expand;
   lagging; read the indicator card. Full-stroke admission at 4 atm fails on
   coal.
4. SHORT OF VACUUM — 1814 — Diagnose. A client's sealed engine is 30 % short
   of its rated duty. Ports: boiler, cylinder indicator cock, condenser, hot
   well, cooling water in and out. Hidden per save: one fault from {air leak
   into the condenser (area), short cooling water (fraction), worn rings
   (area), late exhaust timing (degrees), scaled boiler (UA fraction)}, plus
   nuisance conditions. Forces: compare the condenser's pressure with the
   steam table at its measured temperature; read the shape of the indicator
   card; each fault has a distinct signature and the trials check that the
   intended procedure separates all five.

**Chapter II · Heat and work (1840–1855)** — air engines; T–s earned.

5. PADDLE — 1845 — Measure. Report the work, in joules, that warms 1 kg of
   the client's liquid from 15 °C to 25 °C, divided by 10 (in J/kg·K). Apparatus: falling weights, drum, paddle
   vessel (copper), thermometers. Hidden: the liquid's c (1800–3500 J/kg·K),
   the vessel's water equivalent, thermometer calibration, room drift.
   σ_req = 1.5 %. Forces: the vessel absorbs heat; the room leaks heat in or
   out (start below ambient and end above, or correct); the weights hit the
   floor with kinetic energy; the bearings take work that never reaches the
   liquid (measure them with the vessel empty).
6. NO BOILERS — 1843 — Build. A brewery that will not have a boiler: 2 kW
   shaft power from a furnace with air as the working fluid, coal ≤ budget.
   Forces: a closed air engine with two pistons in phase quadrature works but
   misses the coal budget by ×2 unless the gas passes through a wire-mesh
   regenerator between the hot and cold spaces.
7. ABSOLUTE — 1848 — Measure (with a built engine). The client defines a
   scale: melting ice is 273.15; for any two baths, the ratio of their degrees
   is the ratio of heat taken to heat given up by an engine working between
   them that cannot be bettered. Report the degrees of the client's baths B and
   C (hidden per save, 300–450 K, both above the ice point) ± σ. The baths are
   sealed: they accept only engine heads and have no ports. Catalogue:
   cylinders, regenerator, pipes, shaft and flywheel, Prony brake, Watt
   indicator, ice calorimeter (heat given up at the ice bath = melt × 334 kJ/kg,
   a works datum), clock. The engine's frame, bearings and the ring zone of
   each barrel stand in the room, so mechanical friction heat goes to the room.
   The catalogue regenerator for this contract has a matrix heat capacity
   ≥ 200 × the gas's per pass, so the loss from its finite capacity (which
   slowing the engine does not remove) is below σ_req/5; the suite checks that
   residual bias on the intended procedure.
   Forces: the ratio (indicated work + heat to ice)/(heat to ice) is biased low
   by finite temperature differences at the heads, the regenerator's finite
   transfer rate and flow friction, which all shrink as the engine runs slower, and biased by
   conduction from the hot head to the ice through the engine, which does not;
   measure that leak with the engine stopped, subtract it, and extrapolate the
   ratio to zero speed. Listed alternative that passes: a stopped cylinder used
   as a constant-volume gas thermometer, read with the indicator, with its
   dead-space and non-ideality handled; it reaches the same scale by a
   different route. Completion unlocks the T–s view and the entropy overlay
   (§7).
8. FULL STEAM — 1852 — Build. Heads fixed by the client: furnace link UA_h
   and river link UA_c, sealed. Deliver mean shaft power ≥ 0.85 × the best the
   works' reference achieves with these heads. Forces: the slow, efficient
   engine delivers too little power; the fast one spends its temperature
   difference across the heads and its work in flow friction; mean power has
   an interior maximum in speed and cut-off that the player has to find. The
   overlay shows how the losses shift as speed changes. (No claim about the
   efficiency at maximum power is made in the game; the endoreversible limit
   appears only as an engine test, §8.1.)

**Chapter III · Cold (1852–1895)** — refrigerating fluids; air as process gas.

9. WARMING MACHINE — 1852 — Build. Heat a hall to 18 °C on winter days; the
   heat delivered must exceed 1.15 × the heating value of the coal burned.
   River 2 °C. Forces: a furnace alone cannot pass; drive a machine that pumps
   river heat into the hall with an engine whose own rejected heat, and the
   flue, also go into the hall.
10. ICE AT SEA — 1882 — Build. 2 t of ice per day from an ice-can tank
    (§2.8) aboard ship, cans of fresh water, condenser cooled by sea water,
    coal ≤ budget per tonne. No ammonia below decks: air or CO₂. Trials sweep
    the sea temperature 18 → 32 °C. Forces: a CO₂ machine with a condenser works in
    the cool trials; above 31 °C the receiver's gauge glass shows no liquid,
    the throttle passes gas and the capacity collapses. Pass with a CO₂
    plant that cools the gas in counterflow and runs at a higher pressure, or
    with an expander in place of the throttle, or with an air cycle and a
    regenerative exchanger. The trials are calibrated so that all three pass
    with care.
11. STALLING MOTORS — 1889 — Build around a sealed plant. Paris compressed-air
    main, 6 atm, saturated with water at 20 °C. Drive the client's sealed
    expansive motor at 3 kW for 8 h; air is billed per m³, coal per kg. You may
    add anything upstream of its inlet flange. Forces: the expansion takes the
    exhaust far below 0 °C; ice from the air's water closes the exhaust port in
    under an hour and the lubricant stiffens. Reheating the air before the motor
    (which also raises the work per m³) or drying it both pass; reheating is
    cheaper.
12. AMMONIA TABLE — 1890 — Standardize. Produce p_sat(T) for ammonia at
    −70, −60, …, +40 °C, each ± σ. Sample bulb charged with per-save air;
    instruments with per-save calibration; the gauge line runs through the
    room (18 °C). Forces: mercury is useless below −38.8 °C (alcohol or a gas
    thermometer, each with its own errors); air in the sample adds its partial
    pressure (purge it, the SHORT OF VACUUM lesson again); above room
    temperature the ammonia condenses in the cooler gauge line and the gauge
    reads the line's saturation pressure, not the bath's (heat the line);
    thermometer lag in a cooling bath. The table becomes the ammonia
    vapour-pressure thermometer's conversion.

**Chapter IV · Permanent gases (1895–1910)** — air, hydrogen, helium.

13. LIQUID AIR — 1895 — Build + Standardize. ≥ 3 kg/h of liquid air sustained
    for 4 h, first liquid within 6 h of a warm start; line-shaft energy ≤
    budget. Humid summer and long-run (16 h) trials. Forces: throttling air at
    room temperature cools it by tens of kelvin, not enough; the throttle's
    cold must be returned to the incoming gas through a long counterflow
    exchanger (parallel routing never liquefies); water and CO₂ freeze in the
    exchanger and the throttle and plug them by hour 5 unless removed (purifier,
    or a switched pair of exchangers on a clock drum). Alternative that
    passes: a cascade of ammonia, then ethylene boiling under a pump's vacuum,
    condensing air at > 40 atm. The passing plant is recorded as the works'
    liquid-air supply: rate, price per kg, CO₂/H₂O carried over.
14. COLD STANDARD — 1897 — Standardize. Calibrate the works' platinum
    thermometer from 100 °C down to the temperature of liquid air: report R → T
    at the card's check resistances ± σ. Reference: the constant-volume
    hydrogen gas thermometer (dead-space correction is the player's job),
    fixed points the player makes (ice, boiling ammonia read through the
    player's own table, CO₂ snow, boiling liquid air from the player's own
    plant). Hidden: the wire's R(T). The calibration becomes the platinum
    thermometer's conversion, including the extrapolation law the player
    chooses for readings below the calibrated range.
15. HYDROGEN — 1898 — Build + Standardize + Measure. Collect 0.5 L of liquid hydrogen in a
    Dewar vessel and hold it 10 min; hydrogen from cylinders (per-save trace
    air), liquid air drawn from the player's own supply (contract 13) at its
    recorded rate, price and contamination. Then report the product's boiling
    temperature at the works' barometer ± σ. Forces: a copy of the air plant
    run on hydrogen warms on throttling; precool the hydrogen in liquid air
    (pumped below 1 atm to go colder) first. Air in the hydrogen freezes in
    the throttle unless trapped upstream in a coil that runs colder than the
    air's freezing point. The platinum thermometer extrapolated below its
    calibration reads tens of kelvin wrong; the gas thermometer reads right.
    The passing plant is recorded as the works' liquid-hydrogen supply.
16. ★ HELIUM — 1908 — Build + Measure (epilogue). 200 L (STP) of helium,
    priced per litre lost to leaks. Liquefy any quantity visible in a glass
    Dewar, using liquid hydrogen from contract 15's supply and liquid air from
    13. Then hold the product's vapour pressure at or below 0.5 atm (about
    3.6 K) for 10 minutes and report the resistance of the client's mercury
    wire immersed in it. Below 4.15 K the reading is zero. Plausible
    incomplete solution, listed in the suite: liquid at 1 atm (4.2 K), which
    fails the pressure condition and shows a small, finite resistance.

Contracts within a chapter are open once the previous non-★ contract is solved
or requisitioned; chapters open the same way. ★ never gates.

### 5.3 Card example

```
COAL BILL                                         1793 · Wheal Prosper, Gwennap
The adventurers have your No. 1 engine and the coal merchant's bill.
Lift 30 m³ of water per hour from the 60 m level, as before.
Coal: not more than 35 kg per hour, from first firing to the end of hour 8.
Boilers of this class: not above 1.1 atm absolute.
Cooling water: the leat, any quantity, 0.2 m lift.
At the start: metal at air temperature, boiler and cistern filled from the
leat, fire unlit.
Trials: SPRING (leat 10 °C, air 12 °C) · AUGUST (19 °C, 24 °C) ·
        FROST (3 °C, 1 °C) · three drawn at random.
```

Numbers in §5.2–5.3 are provisional; the curriculum suite (§8.2) sets them.

### 5.4 Memos

Two per contract, closed by default, from the works' foreman. They report an
observation or point at a place to put an instrument ("No. 1's cylinder is
cold to the hand after the injection"; "Put the indicator on her and look at
the bottom of the card"). They never name the phenomenon or the remedy.
Opening one is recorded on the score card (no penalty). Text follows
MACHINE EPSILON's `docs/rework/STYLE.md`.

### 5.5 Definition format

```js
export default {
  id: 'coal-bill', chapter: 1, order: 2, year: 1793, title: 'COAL BILL',
  verb: 'build',                       // build | measure | diagnose | standardize
  card: `…html…`, memos: ['…', '…'],
  site: { size: [32, 20], fixed: [/* sealed parts, sinks, ports */], bench: null },
  catalogue: ['vessel', 'cylinder', 'cam', 'check', 'pump', 'furnace', 'shaft', 'lagging'],
  instruments: ['mercury', 'bourdon', 'manometer', 'indicator', 'coalScale'],
  fluids: { principal: ['water'], minor: ['air'] },
  hidden(rng) { return { /* per-save truths, instrument calibrations */ }; },
  trials(rng) { return [{ name: 'FROST', ambient: 274, leat: 276, hours: 8, … }, …]; },
  check(trial, record) { return verdict(…); },   // record: logged meters + fault log
  report: null,                        // or [{ name, unit, sigmaReq }] for measured values
  score: ['cost', 'coalPerDuty', 'space'],
  limits: { simHoursPerTrial: 8, wallSecondsPerTrial: 20 },
  par: { cost, coalPerDuty, space },   // from the intended solution
  produces: null,                      // or { kind: 'table'|'supply', id }
  uses: [],                            // artefacts from earlier contracts
  solutions: {
    intended: { plant: 'solutions/coal-bill/intended.json', expect: 'pass' },
    naive:    { plant: 'solutions/coal-bill/naive.json', expect: 'fail', failsOn: 'SPRING', reason: 'coal' },
    jacket:   { plant: '…', expect: 'pass' },
  },
};
```

## 6. Time: multi-rate integration

Cooldowns take hours; a crank turns in a second; a throttle's throat CV has a
time constant of milliseconds.

### 6.1 Base integrator

Implicit (backward) Euler on all nodes, Newton iteration with an analytic
Jacobian (flow-law derivatives, spline derivatives of the property tables).
The Jacobian is sparse with the network's structure: symbolic factorisation
with a fill-reducing ordering computed once per plant topology, numeric LU
per Newton step. Step size:
- shaft present: Δθ ≤ 2° of crank, and step boundaries aligned to drum slot
  edges (valve events);
- no shaft: adaptive, by Newton iteration count and a local error estimate
  from the difference with a half-step pair; grows to minutes when only walls
  move.
Newton failure: halve the step up to 10 times, then the fault "the works'
calculator cannot follow this plant" (an engine bug; the suite requires zero
occurrences on all listed solutions and register plants).

Backward Euler is first order and dissipative. Accepted: the error budget is
dominated by the correlations, and its L-stability is what keeps tiny CVs with
large valves stable. Conservation does not depend on the order (§2.3).

### 6.2 Projective cycle integration

For plants with a shaft, slow states are advanced by coarse projective
integration (Gear & Kevrekidis 2003), the cycle-level form of envelope
following (Petzold 1981). Slow states are conserved inventories, never
temperatures: wall energies E_w, the masses, minor-species masses and
energies of large CVs, regenerator matrix energies, deposit masses d_kj, ice
stock, and the internal states of instruments slower than a cycle. A state is
slow when its time constant exceeds 50 cycles; the split is recomputed at
every jump.

1. Integrate cycle by cycle (one cycle = one revolution of the drum's shaft).
2. When the fast states are periodic (scaled cycle-to-cycle change < ε_F for
   3 cycles), take the drift per cycle g_n = S_n − S_{n−1} and its change
   c_n = g_n − g_{n−1}. g is taken for every conserved inventory, fast and
   slow, and for every meter.
3. Choose the jump length k (cycles) as the smallest of:
   - k_max (initially 1000);
   - the trust bound: no slow state moves more than 0.5 K-equivalent of wall
     energy, 2 % of its CV's clog volume in deposit, or 1 % of a vessel's
     inventory;
   - the error bound: ½ k² |c_n| ≤ tol_S for every slow state (the
     projection is linear in k, so this is its local error);
   - event localisation: for each event function e (fault margins, open
     fraction of every CV, instrument range limits, mercury freezing, freeze
     margin of every liquid, scheduled times), the predicted crossing
     k* = e_min/|Δe_min per cycle|, where e_min is e's minimum over the last
     full cycle (not its end-of-cycle value, so an event that a state reaches
     only mid-stroke is caught); k ≤ 0.8 k*. Events are then resolved in full
     integration, never inside a jump.
4. Jump: every inventory X ← X + k g_n(X), fast ones included (their drift
   is small but not zero, and dropping it would break conservation). Meters (coal, kWh, water lifted, product, ∫Ṡ_gen,
   exergy terms) advance by k × the last cycle's totals; simulated time by
   k × the mean cycle period. The per-cycle drifts of all inventories and
   meters sum to zero for each conserved quantity (they come from one
   conservative cycle), so k times them does too: the conservation audit holds
   across jumps.
   Before any property evaluation the projected state is checked: every mass
   and deposit ≥ 0, every CV's (ρ̄, T) inside its table's domain, every wall
   energy inside its material's range. An inadmissible jump is rejected and
   k halved.
5. Run 2 cycles in full to re-settle the fast states; compare the new g′ with
   g_n. If |g′ − g_n| > 0.3|g_n| (scaled), roll back the jump and halve k_max;
   if < 0.05|g_n|, double it.

Plants without a shaft use the adaptive base step, which grows on its own
when only slow states move.

### 6.3 Steady hold

When the scaled rates of all fast states are below tolerance, the run holds:
it jumps forward by Δt_hold, chosen by the same trust, error and
event-localisation bounds as a projective jump applied to every remaining
rate (a deposit that grows slowly still limits the hold and is still
advanced). Meters advance at their steady rates.

### 6.4 What the player sees

The clock shows simulated time and the current mode (full, ×k projective,
hold). Animation shows representative full cycles. Logbook samples taken
during a jump are drawn from the bracketing full cycles and marked. The
indicator card always comes from a fully integrated cycle.

### 6.5 Acceptance of the acceleration

On the six reference plants of §8.1 and on every listed solution, a run with
acceleration and a brute-force run must give the same verdict, the same
faults in the same order at times within 2 % of the trial length, meters
within 1 %, wall temperatures within 0.5 K, and instrument traces within the
instrument's resolution plus its lag × the local rate of change.

## 7. The earned view

Available after ABSOLUTE, and only on sites whose contract has no report
(pure Build contracts). On any contract with a report (Measure, Diagnose,
Standardize tables, and the Build + Measure contracts) the views are
switched off, because they show true states that the report is about.
Build sites could still leak truth into later reports through persistent
apparatus (read the works' platinum thermometer beside a T–s view), so the
works' persistent apparatus (§5.1) can be placed only on report sites.
Build sites use site instruments, drawn fresh per site and never carried
over.

### 7.1 T–s

Select any CV: its state over the last cycle (or the last hour) is drawn on
T–s axes over its principal fluid's saturation dome. Several CVs at once draw
the circuit's loop.

### 7.2 Entropy overlay and the work ledger

**Control surface**: the site boundary. **Dead state**: T₀ = the trial's
ambient, p₀ = its barometer. Work potential (exergy) of a stream:
ex = h − T₀ s − μ₀ per kg, with μ₀ = h₀ − T₀ s₀ of that species at (T₀, p₀),
summed over the principal fluid and minor species (no chemical exergy beyond
coal's); of heat Q exchanged with a sink at T_s: Q(1 − T₀/T_s). Stored work
potential of a CV's contents: Φ = U + p₀V − T₀S − Σ_species m μ₀, which stays
consistent as inventories change by flow and as a piston changes V; of a
wall: E_w − E_w0 − T₀(S_w − S_w0); of a shaft: ½Iω². Shaft work delivered by
a piston against atmosphere on its back side counts net of p₀ΔV, matching
the p₀V term in Φ.

Entropy generation by component, cycle- or window-averaged:

| source | Ṡ_gen |
|---|---|
| flow path (valve, leak, pipe friction) | ṁ (s(p_dn, h_carried) − s_carried): the isenthalpic expansion to the downstream pressure |
| heat across a film, contact edge or radiation path | Q̇ (1/T_cold − 1/T_hot) |
| friction (rings, bearings, pump casing, paddle) | Ẇ_f / T of the node that receives the heat |
| inside a CV (mixing, deposition, phase change) | the CV's entropy residual: dS_k/dt − Σ ṁ_i s_i − Σ Q̇/T_k − (terms attributed above) |
| combustion | (LHV ṁ_c − Ex_gas(T_ad)) / T₀, with Ex_gas(T) = ṁ_g c_pg [(T − T₀) − T₀ ln(T/T₀)] |

Each component glows by log₁₀(T₀ Ṡ_gen / 1 W). The ledger, over any window:

    in:     coal (LHV, declared equal to its work potential) + line-shaft work
            + heat from sinks × (1 − T₀/T_s) + work potential of streams entering
    out:    work delivered to loads (mine pump lift, brake, falling weight's rise)
            + heat to sinks × (1 − T₀/T_s) (the hall in WARMING MACHINE)
            + work potential of streams leaving (flue, product, exhaust)
    stored: Δ(work potential of CVs, walls, deposits, ice stock, flywheels)
    in − out − stored = T₀ Σ_components S_gen + numerical residual

The numerical residual is shown as its own line. The suite requires
|residual| ≤ 10⁻⁴ × (in + out) over every trial of every listed solution, and
each component's Ṡ_gen ≥ −10⁻⁶ × the sum of |entropy transfers| at that
component (a second-law audit that catches modelling bugs). Because the
fluid properties come from one potential (§2.4), interpolation error cannot
appear as entropy destruction.

## 8. Verification

### 8.1 Engine tests (`node --test`)

- Tables against 10⁴ CoolProp reference points per fluid
  (`test/fixtures/<fluid>-ref.json`, made by `tools/reference_points.py`):
  relative error ≤ 10⁻³ in p, u, s, h in single phase away from the critical
  point, ≤ 10⁻² within 2 % of T_c, ≤ 10⁻⁴ on the saturation curves (air:
  saturation pressure between the bubble and dew lines); derivatives c_v,
  c_p, speed of sound within 1 % away from the critical point; continuity of
  p, u, s across the dome boundary.
- Joule–Thomson: isenthalpic throttling through one orifice into a large CV
  reproduces CoolProp's μ_JT at 50 states per fluid, and the inversion curves
  of air, hydrogen and helium within 2 %.
- Conservation: mass, energy and minor species per step to 10⁻¹⁰ relative
  over 10⁵ steps of random plants, including an accelerating and
  decelerating flywheel, walls crossing the steep part of c_mat(T), and
  projective jumps.
- Shaft: start-up from rest against a load, coasting to a stop, and
  reversal give the motion of the continuous equation as Δt → 0 (no stuck or
  sign-flipped solutions); pump at zero delivery puts all its work into the
  discharge CV and casing.
- Ports and mixtures: saturated-liquid and saturated-vapour draws from one
  vessel; a steam–air condenser evacuated by an air pump (its pressure falls
  to p_sat(T) + the residual air's partial pressure); dissolved-air release
  from leat water; a compressed-liquid CV with a minor-gas bubble.
- Deposits: a throttle plugging in forward flow, the same plug seen in
  reversed flow, and thawing on warm-up.
- Analytic limits: adiabatic ideal-gas compression (pV^γ); free expansion;
  lumped cooldown vs exp(−t/τ); counterflow and parallel-flow exchangers built
  from n cell pairs converge to the ε–NTU results as n grows; radiation between
  two plates; an ideal Stirling cycle with a perfect regenerator reaches Carnot
  efficiency in the limit; a reversible Carnot cycle on CoolProp states closes
  its T–s loop.
- Second law and ledger (§7.2) on: line-powered start-up, a cooldown that
  stores work potential in cold walls, an isolated spinning flywheel run down
  by its bearings, and an endoreversible engine between two sinks through
  fixed conductances, whose maximum power must match the Curzon–Ahlborn
  closed form (a test of the engine, not a claim made in the game).
- Projective integration: six reference plants (Newcomen warm-up, Stirling
  start, Linde cooldown, hydrogen precool, ice-stock melt, plug growth to
  blockage) meet §6.5 against brute-force runs.
- Determinism: engine maths uses `dmath.js` (fdlibm ports of exp, log, pow,
  sin, cos) so the same plant gives bit-identical records in every browser
  and in node. Golden-record tests.
- Performance: each listed solution verifies in under the contract's
  `wallSecondsPerTrial` in node on a laptop.

### 8.2 Curriculum suite

For every contract, every listed solution passes or fails as declared, on
the declared trial and for the declared reason. A contract does not ship
unless:
- **Build**: the intended plant passes every trial with its metrics at ≤ 70 %
  of each budget; the naive plant fails on its named trial by ≥ 30 % on the
  named metric or by the named fault; listed alternatives behave as declared.
- **Measure / Standardize tables**: the intended procedure (a script that
  places instruments, runs the trials, reads only the logbook, and computes
  x ± σ) passes on ≥ 98 % of 200 seeds with mean |z| ≤ 1.2; the naive
  procedure fails on ≥ 90 % of seeds. The procedures are code in
  `solutions/<id>/procedure.mjs` and run against the same API the UI uses
  (place, run, read logbook, submit), so the suite exercises the player's
  view and never reads hidden truth. Two more procedures per contract must
  fail: a zero-instrument procedure that tries to read state any other way
  (the API must refuse), and a score-probing procedure that submits
  repeatedly (§5.1: each submission closes its sample).
- **Diagnose**: the intended procedure names the right fault class on
  ≥ 99 % of 200 seeds spread across all classes (identifiability), and
  passes the magnitude rule on ≥ 95 %; a naive procedure that only reads
  output power fails.
- **History bands**: intended plants land in period bands (warning, not
  failure): atmospheric engine duty 5–12 M, separate condenser 18–30 M,
  expansive working 40–100 M; liquid-air specific energy and cooldown within
  a factor of 2 of the 1895 figures.
- **Adversarial plants** listed on the contract (oversized non-condensing
  engine, store-then-coast, unpumped helium, …) fail as declared.
- **Chained artefacts**: contracts that use an artefact pass with the
  intended player artefact and with the requisitioned reference artefact.
- `par` equals the intended solution's figures.

### 8.3 Playtests

Discovery quality can only be judged by people. Each slice build is played by
the two target players, separately, with no help: one trained physicist
(watching for any number or behaviour that is wrong) and one algebra-level
player (watching for walls they cannot climb). Record: time to first pass,
memos opened, the first wrong theory, and whether the naive failure showed
them what was wrong.

## 9. Code layout

```
index.html
src/engine/dmath.js        deterministic exp/log/pow/trig
src/engine/props/          table loader, (ρ,T) evaluation, saturation, minor species, materials
src/engine/compile.js      site grid → CVs, walls, flow paths, contact edges, shafts
src/engine/flows.js        flow laws and derivatives
src/engine/heat.js         films, contacts, radiation, coverings, furnace
src/engine/mech.js         crank kinematics, shafts, loads, friction, lubricant
src/engine/deposit.js      minor-species equilibrium, deposits, plugging
src/engine/solve.js        backward Euler, Newton, sparse LU
src/engine/multirate.js    cycle detection, projective jumps, steady hold
src/engine/entropy.js      Ṡ_gen attribution, work ledger
src/engine/instruments.js  instrument models, logbook
src/engine/runner.js       trials, faults, meters, check, scoring, artefacts
src/contracts/chN-*.js     contract definitions; index.js
src/ui/*.js                site editor, drum, dials, logbook, views, storage
src/worker.js              engine in a Web Worker; UI talks by messages
data/fluids/*.bin|json     property tables (generated, committed)
data/materials.json, data/contact.json, data/register/*.json
solutions/<id>/            intended/naive/alternative plants and procedures
tools/build_tables.py      CoolProp → tables (pinned CoolProp; offline only)
tools/reference_points.py  CoolProp reference fixtures
tools/register.mjs         histogram populations
test/*.test.js             engine tests and curriculum suite (node --test)
```

Plain ES modules, no build step. The engine has no DOM dependency and runs
under node and in the worker. The only offline dependency is Python with
CoolProp for regenerating tables; the game needs none.

## 10. Build order

### 10.1 Vertical slice (build and playtest first)

Contracts 1 DROWNED LEVEL, 2 COAL BILL, 4 SHORT OF VACUUM.

Why these three: one fluid (water, with air as minor species), and together
they exercise the whole core. They use real two-phase tables, wall heat
capacity, condensation films, the cylinder and crank, the drum, check valves,
phase-selective ports, air accumulation, the furnace and flue, sinks,
instruments with lag and calibration, the indicator card, projective
integration of warm-up, Build scoring with histograms, and the Measure scoring
rule inside Diagnose. Contract 2 is the test of the design: its naive plant
is contract 1's passing plant, and its failure has to be visible on a
thermometer the player chose to place.

Order inside the slice: first the engine and the three contracts' intended,
naive and adversarial plants, run headless until §8.1–8.2 pass for them;
only then the UI. A contract whose lesson does not survive headless
validation is redesigned before anyone plays it.

Slice scope:
- engine: everything in §2 except deposits of CO₂, regenerators, Dewar,
  vacuum jacket and the entropy view (§7); water and air tables only;
- parts: pipe, vessel, cylinder, cam valve and drum, check valve, throttle,
  furnace, river, pump, shaft with flywheel and mine-pump load, lagging;
- instruments: mercury thermometer, Bourdon gauge, manometer, Watt indicator,
  coal scale, gauge glass;
- full UI shell, saves, score card, submission and new-sample flow,
  register histograms for the three;
- curriculum and engine tests for everything in scope.

Alongside the slice, a headless **engine spike** (not playable): the LIQUID
AIR exchanger, throttle and receiver driven by a reciprocating compressor,
run from warm to first liquid with projective integration, with H₂O/CO₂
plugging. It de-risks the air tables, the cold end of the materials data, the
plug model and the solver's speed on a 200-node plant before Chapters II–IV
are written.

### 10.2 After the slice

1. Revise this document from the playtests.
2. Chapter II and the earned view (§7), ammonia/CO₂ tables.
3. Chapter III.
4. Chapter IV; tune with the history bands; epilogue.

## 11. Open questions for the owner

1. Is ABSOLUTE's card (which states the client's definition of a scale in
   terms of "an engine that cannot be bettered") within the rule of never
   naming the phenomenon? The alternative is a pure Build card with a
   heat-ratio target, which teaches less.
2. Should Build contracts allow a free "bench peek" at true temperatures on
   your own plant (cheaper on patience, weaker on idea 2)? Current answer: no;
   instruments on your own plant are free of charge but obey their ranges.
3. Period units on every card, or only in Chapter I?

## 12. Technical risks

1. **Solver speed in JavaScript.** A reciprocating plant at Δθ ≤ 2° with
   sparse LU per Newton step must reach ≥ 20 cycles/s for a 60-node slice
   plant and keep a 200-node liquefier's cooldown under a minute of wall time
   with projective jumps. Measured in the engine spike; fallback is a
   WebAssembly build of the sparse factorisation.
2. **Newton across phase boundaries.** The dome edge is a kink in c_v; small
   CVs that flash or condense fully each stroke (Newcomen's cylinder,
   throttle throats) may need damping, step rejection or a smoothing band
   near the boundary. Watched by the zero-failure rule in §6.1.
3. **Table accuracy near critical points**: CO₂ in ICE AT SEA runs at 31 °C,
   helium's critical point is 5.2 K. Grid refinement there sets table size;
   the biquintic Hermite build is more work than plain bicubic tables.
4. **Air as a pure fluid** puts the liquefaction temperature at a single value
   between the bubble and dew points. Acceptable for yields within the
   history bands; a physicist will notice that liquid air does not change
   composition as it boils (declared).
5. **Equilibrium CVs and discretisation.** Instant condensation, instant
   deposition and one CV per metre make plug times and condensing losses
   depend on cell size. Contracts are calibrated on the shipped grid, and the
   suite should check that the lesson (not the exact numbers) survives a
   halved cell size on the reference plants.
6. **Calibration against history.** Film coefficients, contact
   conductances and friction need tuning so that the intended plants land in
   the history bands (§8.2) while the naive plants still fail by ≥ 30 %. If
   both cannot hold, the bands give way.
7. **Curriculum suite run time.** Measure and Diagnose acceptance needs 200
   seeds × hours of simulated time; it needs projective integration and
   parallel workers, and may move to a nightly tier.
8. **Measure contracts' pace** for the algebra-level player: long simulated
   experiments, logbook arithmetic. Watched in playtests (§8.3); the
   logbook tools (§4) are the lever.
9. **Determinism** relies on `dmath.js` for every transcendental call in the
   engine; one stray `Math.exp` breaks bit-identical records across
   browsers. A lint test forbids `Math.*` transcendental calls under
   `src/engine/`.
