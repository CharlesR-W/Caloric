// The simulator. Model and stepping are described in docs/MVP.md section 4.
import * as P from './props.js';
import { compile, geomOf, A_PIPE } from './network.js';

const { RHO, CL, T0, GRAV } = P;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const TUNE = {
  cd: 0.7,              // discharge coefficient of valves and pipe links
  checkArea: 0.35,      // check valve area, as a fraction of the pipe
  leatArea: 0.0022,     // m2, the strainer on a pipe mouth in the leat
  leatHead: 30e3,       // Pa, head of the leat above atmosphere
  dpReg: 200,           // Pa, below this the orifice law is linear
  dpCheck: 300,         // Pa, pressure difference that opens a check valve fully
  valveTime: 0.08,      // s, a cam valve's travel
  hCond: 15000, hEvap: 3000, hDry: 30,  // W/m2/K, wall to gas space: condensing, film evaporating, dry
  hLiq: 800, hBoil: 400, hLiqMax: 12000, // wall to liquid; hBoil per K of wall superheat
  hPool: 1500,          // pool surface to the steam above it
  airCond: 5,           // air hinders condensation: h / (1 + airCond * air mole fraction)
  filmFull: 0.1,        // kg/m2, a film that wets the whole wall
  filmMax: 0.3,         // kg/m2, more than this runs off at once
  tRun: 3, tRain: 0.5,  // s, film run-off; fog falling into the pool
  splash: 0.8,          // fraction of water entering an engine cylinder that lands on its wall
  skinC: 25e3, coreC: { boiler: 25e3, cylinder: 65e3, tank: 25e3 }, // J/m2/K
  gSkinCore: 8000, hAmb: 10,            // W/m2/K
  gAdj: 200, gLeat: 1500,               // W/K per shared cell edge
  leak: 0.002,          // kg/s of air past a 1 m piston at full vacuum
  dissolved: 3e-5,      // kg of air per kg of leat water
  coalLHV: 30e6, furnaceEff: 0.7, fireTau: 15, tFlame: 1500, stokerMax: 300,
  relief: 1.2 * 101325, reliefK: 2e-4,  // boiler safety valve: Pa, kg/s per Pa over
  boilerFill: 0.6, boilerP0: 1.06 * 101325, damperP: 1.07 * 101325, damperBand: 2500, feedTau: 10, feedMax: 3,
  warmWall: 368,        // K, engine cylinders start warm
  beamI: 150e3,         // kg m2
  rodWeight: 8e3,       // N, the mine rod's excess weight
  beamFric: 20e3,       // N m s
  omegaEps: 0.003,      // rad/s, width of the pump's holding band
  swing: 0.2,           // rad
  dtMax: 0.02, dtMin: 2e-6,
};

function gauss(M, r, n) {
  for (let c = 0; c < n; c++) {
    let best = c, bv = Math.abs(M[c][c]);
    for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > bv) { bv = Math.abs(M[i][c]); best = i; }
    if (bv < 1e-300) return false;
    if (best !== c) { const t = M[c]; M[c] = M[best]; M[best] = t; const u = r[c]; r[c] = r[best]; r[best] = u; }
    const piv = M[c][c];
    for (let i = c + 1; i < n; i++) {
      const f = M[i][c] / piv;
      if (f === 0) continue;
      for (let j = c; j < n; j++) M[i][j] -= f * M[c][j];
      r[i] -= f * r[c];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = r[i];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * r[j];
    r[i] = s / M[i][i];
  }
  return true;
}

export function createSim(site, plant, opts = {}) {
  const C = { ...TUNE, ...(opts.tune || {}) };
  const trial = opts.trial || null;
  const net = compile(site, plant);
  const amb = site.ambient || { T: 285.15, p: 101325 };
  const PATM = amb.p, TAMB = amb.T, TLEAT = site.leat?.T ?? 283.15;
  const nodes = net.nodes, paths = net.paths;
  const cvs = nodes.filter((n) => n.kind === 'vessel' || n.kind === 'run');
  const byId = {};
  const hasBoiler = plant.parts.some((p) => p.type === 'boiler');
  let drum = plant.drum || { period: 8, slots: 24, tracks: {} };

  // ---- initial state ----
  const flashNode = (n) => {
    const f = P.flash(n.mw, n.ma, n.U, n.V, n.mc, n.T || 350);
    n.T = f.T; n.p = f.p; n.pv = f.pv; n.mv = f.mv; n.ml = f.ml; n.Vg = f.Vg;
    derive(n); n.fresh = false;
  };
  function derive(n) {
    const mliq = n.ml + n.mc;
    n.Tc = n.mc > 1e-9 ? T0 + n.Uc / (n.mc * CL) : n.T;
    n.phic = mliq > 1e-12 ? n.mc / mliq : 0;
    n.Vliq = mliq / RHO;
    n.Hc = n.cyl ? n.V / n.Af : n.H;
    n.z = n.Af ? Math.min(n.Vliq / n.Af, n.Hc) : 0;
    const mg = n.mv + n.ma;
    n.rhog = n.Vg > 1e-9 ? mg / n.Vg : 0;
    n.yv = mg > 1e-15 ? n.mv / mg : 0;
  }
  nodes.forEach((n, i) => {
    n.i = i; n.fixed = n.kind === 'atm' || n.kind === 'leat';
    if (n.kind === 'atm') { n.p = PATM; n.T = TAMB; return; }
    if (n.kind === 'leat') { n.p = PATM + C.leatHead; n.T = TLEAT; return; }
    Object.assign(n, { mw: 0, ma: 0, U: 0, mc: 0, Uc: 0, mf: 0, Ts: TAMB, Tk: TAMB, Aw: 0, Cs: 1, Ck: 1, Aout: 0, rain: false, splash: 0, Af: 0, H: 1 });
    let Tgas = TAMB;
    if (n.kind === 'run') { n.V = n.volume; n.mixed = true; }
    else {
      const part = n.part, g = geomOf(part);
      n.id = part.id; n.type = part.type; byId[part.id] = n;
      if (part.type === 'cylinder') {
        n.cyl = { A: g.A, stroke: g.stroke, clear: g.clear, per: g.per, gx: 0, x: g.stroke / 2 };
        n.Af = g.A; n.Aw = 2 * g.A + g.per * (g.stroke + g.clear);
        n.rain = true;
        if (part.size !== 'P') { n.splash = C.splash; if (hasBoiler) n.Ts = n.Tk = C.warmWall; }
      } else {
        n.V = g.V + n.dead; n.Af = g.Af; n.H = g.H; n.Aw = g.Aw; n.rain = part.type === 'tank';
      }
      n.Cs = C.skinC * n.Aw; n.Ck = (C.coreC[part.type] || C.skinC) * n.Aw; n.Aout = n.Aw * 1.2;
    }
    n.Tgas0 = Tgas;
  });

  // beam
  const beam = { th: 0, om: 0, max: C.swing, locked: false, region: 'free' };
  const mine = site.mine ? {
    ...site.mine,
    arm: site.mine.x - (site.beam?.x ?? 0),
    Ap: (Math.PI / 4) * site.mine.bore ** 2,
    level: site.mine.level0, lifted: 0, spout: 0,
  } : null;
  for (const c of net.cylinders) {
    const n = nodes[c.node];
    if (c.link) { n.cyl.gx = -c.link.side * c.link.arm; beam.max = Math.min(beam.max, n.cyl.stroke / (2 * c.link.arm)); }
    n.linked = !!c.link;
  }
  beam.th = beam.max; // at rest the rod's weight holds the mine end down
  const setCylVolume = (n, th) => { n.cyl.x = n.cyl.stroke / 2 + n.cyl.gx * th; n.V = n.cyl.A * (n.cyl.clear + n.cyl.x) + n.dead; };
  for (const n of cvs) {
    if (n.cyl) setCylVolume(n, beam.th);
    if (n.type === 'boiler') {
      const T = P.tsat(C.boilerP0), ml = C.boilerFill * n.V * RHO, mv = (P.psat(T) * (n.V - ml / RHO)) / (P.RV * T);
      n.mw = ml + mv; n.U = mv * P.uv(T) + ml * CL * (T - T0); n.Ts = n.Tk = T; n.T = T;
      n.target = ml;
    } else {
      n.ma = (PATM * n.V) / (P.RA * TAMB); n.U = n.ma * P.ua(TAMB); n.T = TAMB;
      if (hasBoiler) { // the engine has been blown through: steam everywhere, with a little air left
        const T = 372, pa = 0.04 * PATM;
        n.ma = (pa * n.V) / (P.RA * T); n.mw = ((PATM - pa) * n.V) / (P.RV * T);
        n.U = n.ma * P.ua(T) + n.mw * P.uv(T); n.T = T;
      }
    }
    flashNode(n);
  }

  // furnaces and heat links
  const furnaces = plant.parts.filter((p) => p.type === 'furnace').map((p) => ({ id: p.id, part: p, stoker: p.stoker ?? 60, fire: 0, heats: [] }));
  const furnaceById = Object.fromEntries(furnaces.map((f) => [f.id, f]));
  const heatLinks = [];
  for (const a of net.adj) {
    const fa = furnaceById[a.a], fb = furnaceById[a.b], na = byId[a.a], nb = byId[a.b];
    if (fa && nb) fa.heats.push({ n: nb, edges: a.edges });
    else if (fb && na) fb.heats.push({ n: na, edges: a.edges });
    else if (na && a.b === 'leat') heatLinks.push({ a: na, b: null, g: C.gLeat * a.edges });
    else if (na && nb) heatLinks.push({ a: na, b: nb, g: C.gAdj * a.edges });
  }
  for (const f of furnaces) f.fire = f.stoker; // the fire is already lit

  // valves
  const hand = {};
  for (const pa of paths) {
    pa.open = 0; pa.mdot = 0; pa.wl = 0; pa.G = 0; pa.sa = {}; pa.sb = {};
    if (pa.kind === 'link') pa.open = 1;
    if (pa.kind === 'cam' && pa.part.hand != null) hand[pa.id] = pa.part.hand;
    pa.mouth = pa.a.mouth === 'leat' || pa.b.mouth === 'leat' ? C.leatArea : 0;
  }
  const camTarget = (pa, t) => {
    const v = pa.part, full = v.open ?? 1;
    if (hand[pa.id] != null) return hand[pa.id] ? full : 0;
    if (!v.track) return full;
    const tr = drum.tracks?.[v.track];
    if (!tr) return 0;
    const slot = Math.floor(((t / drum.period) % 1) * drum.slots + 1e-9) % drum.slots;
    return tr[slot] === '1' ? full : 0;
  };
  for (const pa of paths) if (pa.kind === 'cam') pa.open = camTarget(pa, 0);

  // ---- bookkeeping ----
  let t = 0, dtCur = 1e-3, status = 'running', steps = 0, rejects = 0;
  const meters = { coal: 0, coalLeft: trial?.coal ?? Infinity, lifted: 0, strokes: 0 };
  const acct = { massIn: 0, massOut: 0, energyIn: 0, energyOut: 0, heatFire: 0, heatLoss: 0, work: 0, steamUsed: 0 };
  const faults = [];
  let wasAbove = mine ? mine.level >= mine.ledge : false;

  const stream = (n, end, s) => {
    s.head = 0; s.phic = 0;
    if (n.kind === 'atm') { s.wl = 0; s.wv = 0; s.wa = 1; s.hliq = 0; s.hgas = P.ha(TAMB); s.rho = PATM / (P.RA * TAMB); s.T = TAMB; s.steam = 0; s.air = s.rho; s.f = 0; return; }
    if (n.kind === 'leat') { s.wl = 1 - C.dissolved; s.wv = 0; s.wa = C.dissolved; s.hliq = P.hl(TLEAT); s.hgas = P.ha(TLEAT); s.rho = RHO; s.T = TLEAT; s.steam = 0; s.air = 0; s.f = 1; return; }
    let f;
    if (end.h == null) f = clamp(n.Vliq / n.V, 0, 1);
    else {
      const he = Math.max(0, Math.min(end.h, n.Hc - 0.05));
      f = clamp((n.z - he) / 0.05, 0, 1);
      s.head = RHO * GRAV * Math.max(0, n.z - he);
    }
    if (n.Vg < 1e-6 * n.V || n.rhog <= 0) f = 1;
    else if (n.Vliq <= 1e-10) f = 0;
    const rho = f * RHO + (1 - f) * n.rhog;
    s.f = f; s.rho = rho; s.wl = (f * RHO) / rho;
    const wg = 1 - s.wl;
    s.wv = wg * n.yv; s.wa = wg * (1 - n.yv);
    s.phic = n.phic;
    s.hliq = n.phic * CL * (n.Tc - T0) + (1 - n.phic) * CL * (n.T - T0);
    s.hgas = n.yv * P.hv(n.T) + (1 - n.yv) * P.ha(n.T);
    s.T = s.wl > 0.5 ? n.phic * n.Tc + (1 - n.phic) * n.T : n.T;
    s.steam = n.Vg > 1e-9 ? n.mv / n.Vg : 0; s.air = n.Vg > 1e-9 ? n.ma / n.Vg : 0;
  };

  function partials(n) {
    if (n.fresh) return;
    const mg = n.mw + n.ma, g = n.T;
    const dm = 1e-5 * mg + 1e-8, dU = 1e-5 * Math.max(Math.abs(n.U), mg * 1e5) + 1e-3, dV = 1e-5 * n.V;
    n.pm = (P.flash(n.mw + dm, n.ma, n.U, n.V, n.mc, g).p - n.p) / dm;
    n.pa = (P.flash(n.mw, n.ma + dm, n.U, n.V, n.mc, g).p - n.p) / dm;
    n.pU = (P.flash(n.mw, n.ma, n.U + dU, n.V, n.mc, g).p - n.p) / dU;
    n.pV = (P.flash(n.mw, n.ma, n.U, n.V + dV, n.mc, g).p - n.p) / dV;
    n.fresh = true;
  }

  // explicit sources over dt, and the implicit wall term
  function sources(n, dt) {
    n.dmw = n.dma = n.dU = n.dmc = n.dUc = n.dmf = n.qs = n.qk = n.S = n.Dc = 0;
    n.r0 = n.rdp = n.rh = 0; n.rel0 = 0; n.relK = 0; n.feed = 0;
    const eq = (dmw, dma, dU) => { n.dmw += dmw; n.dma += dma; n.dU += dU; n.S += n.pm * dmw + n.pa * dma + n.pU * dU; };
    const pool = (dm, dUc) => { n.dmc += dm; n.dUc += dUc; n.S -= (n.pV / RHO) * dm; };
    const mliq = n.ml + n.mc;
    if (n.Aw > 0) {
      const sideH = n.cyl ? n.Hc : n.H, per = n.cyl ? n.cyl.per : (n.Aw - 2 * n.Af) / n.H;
      const Atot = n.cyl ? 2 * n.Af + per * sideH : n.Aw;
      const Awet = mliq > 1e-6 ? clamp(n.z / 0.01, 0, 1) * Math.min(Atot, n.Af + per * n.z) : 0;
      const Agas = n.Vg > 1e-6 * n.V ? Math.max(0, Atot - Awet) : 0;
      if (Agas > 0) {
        const Tsv = P.tsat(Math.max(n.pv, 30));
        const fa = 1 / (1 + C.airCond * clamp(1 - n.pv / n.p, 0, 1));
        const dTdp = 1 / (n.p * P.dlnpsat(Tsv)); // dTsat/dp at a fixed vapour fraction
        if (Tsv > n.Ts) {
          const k = (C.hCond * fa * Agas) / P.hfg(Tsv);
          n.r0 = -Math.min(k * (Tsv - n.Ts), (0.5 * n.mv) / dt); n.rdp = -k * dTdp; n.rh = P.hv(n.T);
        } else if (n.mf > 1e-9) {
          const w = Math.min(1, n.mf / (C.filmFull * n.Aw));
          const k = (C.hEvap * fa * Agas * w) / P.hfg(n.Ts);
          n.r0 = Math.min(k * (n.Ts - Tsv), (0.6 * n.mf) / dt); n.rdp = -k * dTdp; n.rh = P.hv(n.Ts);
        }
        const a = n.pm + n.rh * n.pU;
        if (a <= 0) n.rdp = 0;
        n.S += a * n.r0 * dt; n.Dc += a * n.rdp * dt;
        // dry convection
        const Cg = n.mv * P.CPV + n.ma * P.CVA + n.ml * CL + 1e-9;
        const Q = (n.Ts - n.T) * Cg * (1 - Math.exp((-C.hDry * Agas * dt) / Cg));
        eq(0, 0, Q); n.qs -= Q;
      }
      if (Awet > 0) {
        const h = Math.min(C.hLiqMax, C.hLiq + C.hBoil * Math.max(0, n.Ts - P.tsat(n.p)));
        if (n.mc > 1e-9) {
          const Cp = n.mc * CL, Q = (n.Ts - n.Tc) * Cp * (1 - Math.exp((-h * Awet * n.phic * dt) / Cp));
          n.dUc += Q; n.qs -= Q;
        }
        const Qe = h * Awet * (1 - n.phic) * (n.Ts - n.T) * dt;
        eq(0, 0, Qe); n.qs -= Qe;
      }
      // film run-off into the pool
      if (n.mf > 0) {
        const dmr = n.mf * (1 - Math.exp(-dt / C.tRun));
        n.dmf -= dmr; n.qs -= dmr * CL * (n.Ts - T0); pool(dmr, dmr * CL * (n.Ts - T0));
      }
      const Qsc = C.gSkinCore * n.Aw * (n.Ts - n.Tk) * dt;
      n.qs -= Qsc; n.qk += Qsc;
      const Qa = C.hAmb * n.Aout * (n.Tk - TAMB) * dt;
      n.qk -= Qa; acct.pendLoss += Qa;
    }
    // pool surface warms toward the steam above it
    if (n.mc > 1e-9 && n.Tc < n.T) {
      const Cp = n.mc * CL, hA = n.mixed ? Cp / 0.2 : C.hPool * n.Af;
      const Q = (n.T - n.Tc) * Cp * (1 - Math.exp((-hA * dt) / Cp));
      eq(0, 0, -Q); n.dUc += Q;
    } else if (n.mc > 1e-9 && n.Tc > n.T + 0.01 && n.Vg > 1e-4 * n.V) {
      // pool warmer than the vapour above it: it gives off vapour, boiling if it is above the boiling point
      const hv = P.hv(n.Tc), lat = Math.max(hv - CL * (n.Tc - T0), 1e5), Cp = n.mc * CL;
      const boil = n.Tc - P.tsat(n.p);
      let dm = (C.hPool * n.Af * (n.Tc - n.T) * dt) / lat;
      if (boil > 0) dm += (Cp * boil * (1 - Math.exp(-dt / 0.2))) / lat;
      dm = Math.min(dm, (Cp * (n.Tc - n.T)) / lat, 0.5 * n.mc);
      eq(dm, 0, dm * hv); pool(-dm, -dm * hv);
    }
    if (n.cyl && n.p < PATM) {
      const ma = C.leak * (n.cyl.A / 0.785) * ((PATM - n.p) / PATM) * dt;
      eq(0, ma, ma * P.ha(TAMB)); acct.pendIn += ma; acct.pendEin += ma * P.ha(TAMB);
    }
    if (n.type === 'boiler') {
      const mf = clamp((n.target - mliq) / C.feedTau, 0, C.feedMax) * dt;
      if (mf > 0) {
        const h = (1 - C.dissolved) * P.hl(TLEAT) + C.dissolved * P.ha(TLEAT);
        eq(mf * (1 - C.dissolved), mf * C.dissolved, mf * h); n.feed = mf / dt;
        acct.pendIn += mf; acct.pendEin += mf * h;
      }
      if (n.p > C.relief) {
        n.relH = n.yv * P.hv(n.T) + (1 - n.yv) * P.ha(n.T);
        const a = n.yv * n.pm + (1 - n.yv) * n.pa + n.relH * n.pU;
        n.rel0 = C.reliefK * (n.p - C.relief); n.relK = a > 0 ? C.reliefK : 0;
        n.S -= a * n.rel0 * dt; n.Dc -= a * n.relK * dt;
      }
    }
  }

  const bOut = (n, s) => (s.wl * (1 - s.phic) + s.wv) * n.pm + s.wa * n.pa
    + (s.wl * (1 - s.phic) * CL * (n.T - T0) + (1 - s.wl) * s.hgas) * n.pU - (n.pV / RHO) * s.wl * s.phic;
  const splashOf = (n) => (n.splash && n.Vg > 0.05 * n.V ? n.splash : 0);
  const bIn = (n, s) => { const k = 1 - splashOf(n); return (k * s.wl + s.wv) * n.pm + s.wa * n.pa + (k * s.wl * s.hliq + (1 - s.wl) * s.hgas) * n.pU; };

  function conductance(pa, donorIsA, dP) {
    const s = donorIsA ? pa.sa : pa.sb, up = donorIsA ? nodes[pa.a.node] : nodes[pa.b.node];
    let A = pa.area * pa.eff * (pa.kind === 'check' ? C.checkArea : 1);
    if (A <= 0) return 0;
    if (pa.mouth) A = 1 / Math.sqrt(1 / (A * A) + 1 / (pa.mouth * pa.mouth));
    let G = C.cd * A * Math.sqrt((2 * s.rho) / (dP + C.dpReg));
    if (s.wl < 0.5) {
      const mmax = C.cd * A * 0.6 * Math.sqrt(1.3 * up.p * s.rho);
      if (G * dP > mmax) G = mmax / dP;
    }
    return G;
  }

  const idx = new Map(); cvs.forEach((n, i) => idx.set(n.i, i));
  const NV = cvs.length, NU = NV + 1;
  const M = Array.from({ length: NU }, () => new Float64Array(NU)), rhs = new Float64Array(NU);
  const scratchPos = new Float64Array(NV), scratchNeg = new Float64Array(NV), scratchSoft = new Float64Array(NV);

  let lastWhy = '';
  const why = (w, n) => { lastWhy = n ? `${w} ${n.id || n.kind + n.i} p=${n.p.toFixed(0)} pN=${(n.pN ?? 0).toFixed(0)} pc=${n.c ? n.c.p.toFixed(0) : '-'} T=${n.T.toFixed(1)} Vg=${n.Vg.toExponential(2)} V=${n.V.toFixed(3)} mc=${n.mc.toFixed(3)} ml=${n.ml.toFixed(4)} mv=${n.mv.toFixed(4)} ma=${n.ma.toFixed(4)}` : w; return false; };
  function tryStep(dt) {
    acct.pendIn = acct.pendEin = acct.pendLoss = 0;
    for (const n of cvs) { partials(n); sources(n, dt); }
    for (const l of heatLinks) {
      const Q = l.g * (l.a.Tk - (l.b ? l.b.Tk : TLEAT)) * dt;
      l.a.qk -= Q; if (l.b) l.b.qk += Q; else acct.pendLoss += Q;
    }
    let fireHeat = 0;
    for (const f of furnaces) {
      const tot = Math.min(1, f.heats.reduce((s, h) => s + h.edges, 0) / 3);
      const sum = f.heats.reduce((s, h) => s + h.edges, 0) || 1;
      for (const h of f.heats) {
        const Q = (f.fire / 3600) * C.coalLHV * C.furnaceEff * tot * (h.edges / sum) * clamp((C.tFlame - h.n.Tk) / (C.tFlame - 373), 0, 1.2) * dt;
        h.n.qk += Q; fireHeat += Q;
      }
    }
    // paths
    for (const pa of paths) {
      const a = nodes[pa.a.node], b = nodes[pa.b.node];
      stream(a, pa.a, pa.sa); stream(b, pa.b, pa.sb);
      pa.H = pa.sa.head - pa.sb.head;
      const dP = a.p - b.p + pa.H;
      if (pa.kind === 'cam') {
        const tg = camTarget(pa, t), rate = dt / C.valveTime;
        pa.openNew = pa.open + clamp(tg - pa.open, -rate, rate);
        pa.eff = (pa.open + pa.openNew) / 2;
      } else if (pa.kind === 'check') pa.eff = pa.open = clamp((dP * pa.passes) / C.dpCheck, 0, 1);
      else pa.eff = 1;
      pa.donA = dP >= 0;
      pa.G = conductance(pa, pa.donA, Math.abs(dP));
      pa.dead = false;
    }
    // linear solve, repeated while a donor, a check valve or the beam's state turns out wrong
    const sol = rhs;
    const posD = scratchPos, negD = scratchNeg, soft = scratchSoft;
    let omN = 0, region = beam.region, locked = false, lift = mine && mine.level > 0.02 ? RHO * GRAV * mine.depth * mine.Ap : 0;
    const rodT = mine ? mine.arm * (mine.rodWeight ?? C.rodWeight) : 0, liftT = mine ? mine.arm * lift : 0;
    for (let iter = 0; iter < 6; iter++) {
      for (let i = 0; i < NU; i++) M[i].fill(0);
      for (let i = 0; i < NV; i++) {
        const n = cvs[i];
        M[i][i] = 1 - n.Dc; rhs[i] = n.p * (1 - n.Dc) + n.S;
        if (n.cyl && n.cyl.gx) M[i][NV] = -n.pV * n.cyl.A * n.cyl.gx * dt;
      }
      posD.fill(0); negD.fill(0);
      for (let pass = 0; pass < 2; pass++) {
      for (const pa of paths) {
        if (pa.G <= 0) continue;
        const a = nodes[pa.a.node], b = nodes[pa.b.node], s = pa.donA ? pa.sa : pa.sb, G = pa.G * dt;
        const ia = idx.get(a.i), ib = idx.get(b.i);
        // d(own pressure)/d(flow) is normally the stabilising sign. It is not when the stream chills its
        // receiver (cold water into steam, or into a dry pipe): `soft` holds the factor that keeps the row solvable.
        if (ia != null) {
          let ca = pa.donA ? -bOut(a, s) : -bIn(a, s);
          if (pass === 0) { if (ca > 0) negD[ia] += ca * G; else posD[ia] -= ca * G; }
          else {
            if (ca > 0) ca *= soft[ia];
            M[ia][ia] -= ca * G; rhs[ia] += ca * G * pa.H;
            if (ib != null) M[ia][ib] += ca * G; else rhs[ia] -= ca * G * b.p;
          }
        }
        if (ib != null) {
          let cb = pa.donA ? bIn(b, s) : bOut(b, s);
          if (pass === 0) { if (cb < 0) negD[ib] -= cb * G; else posD[ib] += cb * G; }
          else {
            if (cb < 0) cb *= soft[ib];
            M[ib][ib] += cb * G; rhs[ib] += cb * G * pa.H;
            if (ia != null) M[ib][ia] -= cb * G; else rhs[ib] += cb * G * a.p;
          }
        }
      }
      if (pass === 0) for (let i = 0; i < NV; i++) { const keep = 0.5 * (M[i][i] + posD[i]); soft[i] = negD[i] > keep ? keep / negD[i] : 1; }
      }
      for (let i = 0; i < NV; i++) if (!(M[i][i] > 0.3)) return why('stiff', cvs[i]); // too stiff for this step
      // beam row, divided by its inertia
      const I = C.beamI;
      if (locked) { M[NV][NV] = 1; rhs[NV] = 0; }
      else {
        let tau = rodT + (region === 'lift' ? liftT : 0), diag = 1 + (dt * C.beamFric) / I;
        if (region === 'stick') diag += (dt * liftT) / (C.omegaEps * I);
        for (let i = 0; i < NV; i++) {
          const n = cvs[i];
          if (n.cyl && n.cyl.gx) { M[NV][i] = (-dt * n.cyl.A * n.cyl.gx) / I; tau -= n.cyl.A * n.cyl.gx * PATM; }
        }
        M[NV][NV] = diag; rhs[NV] = beam.om + (dt * tau) / I;
      }
      if (!gauss(M, rhs, NU)) return why('singular');
      omN = sol[NV];
      let redo = false;
      if (!locked) {
        if ((beam.th >= beam.max - 1e-9 && omN > 0) || (beam.th <= -beam.max + 1e-9 && omN < 0)) { locked = true; redo = true; }
        else if (liftT > 0) {
          const r = omN >= 0 ? 'free' : omN > -C.omegaEps ? 'stick' : 'lift';
          if (r !== region && iter < 4) { region = r; redo = true; }
        } else region = 'free';
      }
      for (const pa of paths) {
        if (pa.G <= 0) continue;
        const a = nodes[pa.a.node], b = nodes[pa.b.node];
        const pa2 = a.fixed ? a.p : sol[idx.get(a.i)], pb2 = b.fixed ? b.p : sol[idx.get(b.i)];
        const dP = pa2 - pb2 + pa.H;
        pa.mdot = pa.G * dP;
        if (dP >= 0 !== pa.donA && Math.abs(pa.mdot) > 1e-9) {
          if (pa.kind === 'check' || iter >= 4) { pa.G = 0; pa.mdot = 0; }
          else { pa.donA = !pa.donA; pa.G = conductance(pa, pa.donA, Math.abs(dP)); }
          redo = true;
        }
      }
      if (!redo) break;
      if (iter === 5) return why('unsettled');
    }
    for (const pa of paths) if (pa.G <= 0) pa.mdot = 0;

    // candidate state
    let thN = beam.th + omN * dt, hit = false;
    if (thN > beam.max) { thN = beam.max; hit = true; } else if (thN < -beam.max) { thN = -beam.max; hit = true; }
    for (let i = 0; i < NV; i++) {
      const n = cvs[i], pN = sol[i], dp = pN - n.p;
      n.pN = pN;
      // wall vapour exchange and relief at the new pressure
      let r = n.r0 + n.rdp * dp;
      if (n.r0 > 0) r = clamp(r, 0, (0.6 * n.mf) / dt); else if (n.r0 < 0) r = clamp(r, (-0.5 * n.mv) / dt, 0); else r = 0;
      if (r !== 0) { n.dmw += r * dt; n.dU += r * dt * n.rh; n.dmf -= r * dt; n.qs -= r * dt * n.rh; }
      n.rate = r;
      n.relief = n.rel0 > 0 ? Math.max(0, n.rel0 + n.relK * dp) : 0;
      if (n.relief > 0) { const m = n.relief * dt; n.dmw -= m * n.yv; n.dma -= m * (1 - n.yv); n.dU -= m * n.relH; }
      n.dV = 0;
      if (n.cyl && n.cyl.gx) { n.dV = n.cyl.A * n.cyl.gx * (thN - beam.th); n.dU -= pN * n.dV; }
    }
    let bIn_ = 0, bOutM = 0, eIn = 0, eOut = 0;
    for (const pa of paths) {
      if (pa.mdot === 0) continue;
      const fwd = pa.mdot > 0, s = fwd ? pa.sa : pa.sb, m = Math.abs(pa.mdot) * dt;
      const dn = fwd ? nodes[pa.a.node] : nodes[pa.b.node], rc = fwd ? nodes[pa.b.node] : nodes[pa.a.node];
      const h = s.wl * s.hliq + (1 - s.wl) * s.hgas;
      pa.wl = s.wl; pa.sT = s.T; pa.ssteam = s.steam; pa.sair = s.air; pa.sf = s.f;
      pa.moved = m; // totals are added at commit, so a rejected attempt leaves no trace
      if (dn.fixed) { bIn_ += m; eIn += m * h; }
      else {
        dn.dmw -= m * (s.wl * (1 - s.phic) + s.wv); dn.dma -= m * s.wa;
        dn.dU -= m * (s.wl * (1 - s.phic) * CL * (dn.T - T0) + (1 - s.wl) * s.hgas);
        dn.dmc -= m * s.wl * s.phic; dn.dUc -= m * s.wl * s.phic * CL * (dn.Tc - T0);
      }
      if (rc.fixed) { bOutM += m; eOut += m * h; }
      else {
        const sp = splashOf(rc), ml = m * s.wl;
        rc.dmf += sp * ml; rc.qs += sp * ml * s.hliq;
        rc.dmw += (1 - sp) * ml + m * s.wv; rc.dma += m * s.wa;
        rc.dU += (1 - sp) * ml * s.hliq + m * (1 - s.wl) * s.hgas;
      }
    }
    // check the candidate
    const small = dt <= C.dtMin * 4;
    for (const n of cvs) {
      const mw = n.mw + n.dmw, ma = n.ma + n.dma, mc = n.mc + n.dmc;
      if (mc > 0) { // a pool that has nearly drained keeps a sane temperature: the rest of the heat stays with the steam
        const had = n.mc > 1e-9, hi = Math.max(n.T, n.Ts, had ? n.Tc : 0), lo = Math.max(T0, Math.min(n.T, n.Ts, had ? n.Tc : 1e9, TLEAT));
        const Tn = T0 + (n.Uc + n.dUc) / (mc * CL);
        if (Tn > hi || Tn < lo) { const x = mc * CL * (Tn - clamp(Tn, lo, hi)); n.dUc -= x; n.dU += x; }
      }
      const tolm = 1e-7 * (n.mw + n.ma + n.mc) + 1e-9;
      // validity is checked at every step size; only the accuracy checks below are waived for a tiny step
      if (mw < -tolm || ma < -tolm || mc < -tolm) return why(mw < -tolm ? 'water<0' : ma < -tolm ? 'air<0' : 'pool<0', n);
      n.c = P.flash(Math.max(mw, 0), Math.max(ma, 0), n.U + n.dU, n.V + n.dV, Math.max(mc, 0), n.T);
      if (!Number.isFinite(n.c.p) || !Number.isFinite(n.c.T)) return why('flash', n);
      if (small) continue; // a water-locked vessel can leave no better answer at any step size: take the clamped state
      if (!n.c.ok) return why('flash', n);
      const scale = Math.max(n.p, 5000);
      if (Math.abs(n.c.p - n.p) > 0.3 * scale) {
        if (opts.dump) opts.dump({ dt, omN, region, node: n.id, paths: paths.map((q) => [q.id, q.G, q.mdot, q.donA, q.sa.wl, q.sb.wl, q.sa.rho, q.sb.rho, q.H]), cvs: cvs.map((m) => ({ id: m.id, p: m.p, pN: m.pN, S: m.S, Dc: m.Dc, dmw: m.dmw, dma: m.dma, dU: m.dU, dmc: m.dmc, dUc: m.dUc, dV: m.dV, r: m.rate, pm: m.pm, pU: m.pU, pV: m.pV, mw: m.mw, U: m.U, mc: m.mc, Tc: m.Tc, T: m.T })) });
        return why('jump', n);
      }
      if (Math.abs(n.c.p - n.pN) > 0.12 * scale + 0.3 * Math.abs(n.pN - n.p)) return why('mismatch', n);
    }

    // ---- commit ----
    for (const pa of paths) {
      if (!pa.mdot) continue;
      const s = pa.mdot > 0 ? pa.sa : pa.sb, m = pa.moved, tot = pa.tot || (pa.tot = { liquid: 0, steam: 0, air: 0, back: 0 });
      tot.liquid += m * s.wl; tot.steam += m * s.wv; tot.air += m * s.wa; if (pa.mdot < 0) tot.back += m;
    }
    for (const n of cvs) {
      n.mw = Math.max(n.mw + n.dmw, 0); n.ma = Math.max(n.ma + n.dma, 0); n.U += n.dU;
      n.mc = Math.max(n.mc + n.dmc, 0); n.Uc = n.mc > 0 ? n.Uc + n.dUc : 0;
      if (n.cyl) { if (n.cyl.gx) setCylVolume(n, thN); }
      const f = n.c;
      n.T = f.T; n.p = f.p; n.pv = f.pv; n.mv = f.mv; n.ml = f.ml; n.Vg = f.Vg;
      if (n.Aw > 0) {
        // skin and its film share one temperature
        const E = n.Cs * n.Ts + n.mf * CL * (n.Ts - T0) + n.qs;
        n.mf = Math.max(0, n.mf + n.dmf);
        n.Ts = (E + n.mf * CL * T0) / (n.Cs + n.mf * CL);
        n.Tk += n.qk / n.Ck;
        const over = n.mf - C.filmMax * n.Aw;
        if (over > 0) { n.mf -= over; n.mc += over; n.Uc += over * CL * (n.Ts - T0); n.dirty = true; }
      }
      if (n.rate < 0) n.condTot = (n.condTot || 0) - n.rate * dt; else if (n.rate > 0) n.evapTot = (n.evapTot || 0) + n.rate * dt;
      n.fog = n.Vg > 1e-6 ? n.ml / n.Vg : 0;
      if (n.mc > 1e-9 && n.Vg <= 1e-4 * n.V && T0 + n.Uc / (n.mc * CL) > n.T + 0.01) { // no vapour space: the liquid mixes
        n.mw += n.mc; n.U += n.Uc; n.mc = 0; n.Uc = 0; n.dirty = true;
      }
      if (n.dirty) { n.dirty = false; flashNode(n); }
      if (n.rain && n.ml > 0 && n.Vg > 1e-6 * n.V) { // fog falls out
        const dm = n.ml * (1 - Math.exp(-dt / C.tRain)), u = dm * CL * (n.T - T0);
        n.mw -= dm; n.U -= u; n.mc += dm; n.Uc += u; n.ml -= dm;
      }
      derive(n); n.fresh = false;
    }
    for (const pa of paths) if (pa.kind === 'cam') pa.open = pa.openNew;
    // beam, mine, meters
    const dth = thN - beam.th;
    if (mine) {
      let dVl = 0;
      if (dth < 0 && lift > 0) {
        const s = region === 'lift' ? 1 : region === 'stick' ? clamp(-omN / C.omegaEps, 0, 1) : 0;
        dVl = Math.min(mine.Ap * mine.arm * -dth * s, mine.level * mine.pitArea);
      }
      mine.spout = dVl / dt; mine.lifted += dVl; meters.lifted = mine.lifted;
      mine.level = Math.max(0, mine.level + ((mine.inflow / 3600) * dt - dVl) / mine.pitArea);
    }
    if (beam.th > 0 && thN <= 0) meters.strokes++;
    beam.th = thN; beam.om = hit || locked ? 0 : omN; beam.region = region;
    for (const f of furnaces) {
      const burn = Math.min((f.fire / 3600) * dt, meters.coalLeft);
      meters.coal += burn; meters.coalLeft -= burn;
      // the damper shuts as the hottest boiler it heats nears its working pressure
      let pb = 0; for (const h of f.heats) if (h.n.type === 'boiler') pb = Math.max(pb, h.n.p);
      const damper = pb ? clamp((C.damperP - pb) / C.damperBand, 0, 1) : 1;
      f.damper = damper;
      const want = meters.coalLeft > 1e-9 ? clamp(f.stoker, 0, C.stokerMax) * damper : 0;
      f.fire += (want - f.fire) * (1 - Math.exp(-dt / C.fireTau));
    }
    acct.massIn += bIn_ + acct.pendIn; acct.massOut += bOutM; acct.energyIn += eIn + acct.pendEin; acct.energyOut += eOut;
    acct.heatFire += fireHeat; acct.heatLoss += acct.pendLoss;
    for (const n of cvs) {
      if (n.relief > 0) { acct.massOut += n.relief * dt; acct.energyOut += n.relief * dt * n.relH; }
      if (n.dV) acct.work += n.pN * n.dV;
    }
    t += dt; steps++;
    visuals(dt); sample(); judge();
    return true;
  }

  // ---- what the pipes show ----
  for (const run of net.runs) run.vis = { level: 0, steam: 0, air: 1.2, T: TAMB };
  const hostLook = (run, o) => {
    const n = nodes[run.node];
    if (n.kind === 'leat') { o.level = 1; o.steam = 0; o.air = 0; o.T = TLEAT; }
    else if (n.kind === 'atm') { o.level = 0; o.steam = 0; o.air = PATM / (P.RA * TAMB); o.T = TAMB; }
    else {
      const s = {}; stream(n, run.host, s);
      o.level = s.f; o.steam = s.steam; o.air = s.air; o.T = s.T;
    }
  };
  const look = {};
  function visuals(dt) {
    for (const run of net.runs) {
      const v = run.vis, vol = Math.max(run.cells.length, 1) * A_PIPE;
      hostLook(run, look);
      if (run.own) { Object.assign(v, look); continue; }
      let k = 1 - Math.exp(-dt / 1.5);
      v.level += (look.level - v.level) * k; v.steam += (look.steam - v.steam) * k; v.air += (look.air - v.air) * k; v.T += (look.T - v.T) * k;
      for (const e of run.ends) {
        if (e.path < 0) continue;
        const pa = paths[e.path];
        if (!pa.mdot) continue;
        const rho = pa.sf * RHO + (1 - pa.sf) * (pa.ssteam + pa.sair) + 1e-6;
        k = 1 - Math.exp((-Math.abs(pa.mdot) / rho / vol) * dt);
        v.level += (pa.sf - v.level) * k; v.steam += (pa.ssteam - v.steam) * k; v.air += (pa.sair - v.air) * k; v.T += (pa.sT - v.T) * k;
      }
    }
  }

  // ---- instruments ----
  const inst = net.instruments.map((i) => ({ ...i, buf: [], next: 0, value: NaN }));
  const readInst = (i) => {
    const tg = i.target;
    if (!tg) return NaN;
    if (tg.furnace) return i.part.type === 'thermo' ? TAMB + (C.tFlame - TAMB) * clamp(furnaceById[tg.furnace].fire / 150, 0, 1) : PATM;
    const n = nodes[tg.node];
    if (i.part.type === 'gauge') return n.p;
    if (n.fixed) return n.T;
    if (tg.run && !tg.run.own) return tg.run.vis.T;
    return n.Aw > 0 ? n.Ts : n.T;
  };
  function sample() {
    for (const i of inst) {
      i.value = readInst(i);
      if (t >= i.next) { i.next = t + 0.25; i.buf.push(i.value); if (i.buf.length > 120) i.buf.shift(); }
    }
  }

  // ---- the trial ----
  function judge() {
    if (!mine || status !== 'running') return;
    if (mine.level >= mine.flood) { status = 'fail'; faults.push({ kind: 'drowned', x: mine.x, y: site.ground }); return; }
    if (!trial) return;
    if (meters.coalLeft <= 1e-9) { status = 'fail'; return; } // the heap is gone; snapshot() reports it as 'coal-out'
    if (trial.goal === 'drain') {
      if (mine.level >= mine.ledge) wasAbove = true;
      else if (wasAbove) { status = 'pass'; return; }
    }
    if (t >= trial.duration - 1e-9) {
      status = mine.level < mine.ledge ? 'pass' : 'fail';
      if (status === 'fail') faults.push({ kind: 'flooded', x: mine.x, y: site.ground });
    }
  }

  function advance(dt) {
    let left = dt, guard = 0;
    while (left > 1e-9 && status === 'running') { // a judged trial stops the clock
      const slot = drum.period / drum.slots, edge = (Math.floor(t / slot + 1e-7) + 1) * slot - t;
      let h = Math.min(dtCur, left, Math.max(edge, 1e-6), C.dtMax);
      if (tryStep(h)) { left -= h; if (h >= dtCur * 0.999) dtCur = Math.min(C.dtMax, dtCur * 1.3); }
      else { rejects++; if (opts.debug) opts.debug(t, h, lastWhy); dtCur = Math.max(C.dtMin, h / 2); if (h <= C.dtMin * 1.01 && ++guard > 50) throw new Error('simulation stalled at t=' + t.toFixed(3) + ': ' + lastWhy); }
    }
  }

  const SIDE = { N: 'N', E: 'E', S: 'S', W: 'W' };
  function snapshot() {
    const parts = {};
    for (const n of cvs) {
      if (!n.id) continue;
      const o = { p: n.p, T: n.T, level: clamp(n.Vliq / n.V, 0, 1), steam: n.Vg > 1e-9 ? n.mv / n.Vg : 0, air: n.Vg > 1e-9 ? n.ma / n.Vg : 0, wallT: n.Ts, poolT: n.Tc };
      if (n.type === 'boiler') { o.relief = n.relief || 0; o.feed = n.feed || 0; }
      else { o.fog = clamp((n.fog || 0) / 0.3, 0, 1); o.wet = clamp(n.mf / (C.filmFull * n.Aw), 0, 1); }
      if (n.cyl) { o.x = n.cyl.x / n.cyl.stroke; o.linked = n.linked; }
      parts[n.id] = o;
    }
    for (const f of furnaces) parts[f.id] = { fire: clamp(f.fire / 150, 0, 1), coalRate: f.fire, stoker: f.stoker };
    for (const id in net.valves) {
      const v = net.valves[id], pa = v.path >= 0 ? paths[v.path] : null;
      parts[id] = pa ? { open: pa.open, mdot: pa.mdot, water: pa.mdot ? pa.wl : 0 } : { open: 0, mdot: 0, water: 0 };
    }
    for (const i of inst) {
      let min = i.value, max = i.value;
      for (const v of i.buf) { if (v < min) min = v; if (v > max) max = v; }
      parts[i.part.id] = { value: i.value, min, max, ok: !!i.target };
    }
    const runs = [], outlets = [];
    for (const run of net.runs) {
      let through = 0;
      const ends = run.ends.map((e) => {
        const m = e.path >= 0 ? e.sign * paths[e.path].mdot : 0;
        if (!e.through) through += m;
        return { x: e.x, y: e.y, side: SIDE[e.side], mdot: m, e };
      });
      const nThrough = ends.filter((e) => e.e.through).length;
      for (const e of ends) {
        if (e.e.through) e.mdot = -through / nThrough;
        if (e.e.mouth) {
          const out = -e.mdot, leat = e.e.mouth.leat;
          outlets.push({ x: e.x, y: e.y, side: e.side, mdot: out, water: out > 0 ? run.vis.level : leat ? 1 : 0, T: run.vis.T, leat });
        }
        delete e.e;
      }
      runs.push({ cells: run.cells, level: run.vis.level, steam: run.vis.steam, air: run.vis.air, T: run.vis.T, ends });
    }
    return {
      t, drumPhase: (t / drum.period) % 1,
      beam: { theta: beam.th, omega: beam.om },
      parts, runs, outlets,
      mine: mine ? { level: mine.level, bucket: 0.5 - beam.th / (2 * C.swing), lifted: mine.lifted, spout: mine.spout } : null,
      meters: { ...meters, coalLeft: Number.isFinite(meters.coalLeft) ? meters.coalLeft : null },
      status, faults: [...faults, ...(trial && meters.coalLeft <= 1e-9 ? furnaces.map((f) => ({ kind: 'coal-out', x: f.part.x, y: f.part.y })) : [])],
    };
  }

  /** Totals for tests: what is inside, and what has crossed the boundary. */
  function audit() {
    let mass = 0, energy = 0;
    for (const n of cvs) {
      mass += n.mw + n.ma + n.mc + n.mf;
      energy += n.U + n.Uc + (n.Aw > 0 ? n.Cs * n.Ts + n.mf * CL * (n.Ts - T0) + n.Ck * n.Tk : 0);
    }
    const flows = {}, walls = {};
    for (const pa of paths) if (pa.tot) flows[pa.id ?? `${pa.kind}${pa.a.node}-${pa.b.node}`] = { ...pa.tot };
    for (const n of cvs) if (n.id) walls[n.id] = { condensed: n.condTot || 0, evaporated: n.evapTot || 0 };
    return { mass, energy, ...acct, steps, rejects, dt: dtCur, flows, walls };
  }

  sample();
  return {
    problems: net.problems,
    advance, snapshot, audit,
    setValve(id, open) { if (open == null) delete hand[id]; else hand[id] = open ? 1 : 0; },
    setStoker(id, kgPerHour) { if (furnaceById[id]) furnaceById[id].stoker = clamp(kgPerHour, 0, C.stokerMax); },
    setDrum(d) { drum = d; },
    get status() { return status; },
    _net: net, _nodes: nodes,
  };
}
