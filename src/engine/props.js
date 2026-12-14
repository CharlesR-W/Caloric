// Water, steam and air: a small model that is exactly self-consistent.
// Liquid is incompressible with constant heat capacity, vapour and air are
// ideal gases, and the saturation line follows from those assumptions
// (Clausius-Clapeyron with a latent heat linear in T). Constants are fitted
// to the steam table: p_sat within 1 % and h_fg within 3 % from 0 to 150 C.
// Energies are measured from liquid water at T0.

export const RV = 461.52, RA = 287.05;        // J/kg/K
export const CL = 4190, CPV = 2040, CVA = 718; // J/kg/K
export const L0 = 2.504e6, T0 = 273.15, P0 = 610;
export const RHO = 1000;                       // kg/m3, liquid
export const KL = 2e7;                         // Pa, softened bulk modulus of liquid
export const GRAV = 9.81;

const DC = CPV - CL, A1 = (L0 - DC * T0) / RV, A2 = DC / RV;

export const psat = (T) => P0 * Math.exp(A1 * (1 / T0 - 1 / T) + A2 * Math.log(T / T0));
/** d ln(p_sat) / dT */
export const dlnpsat = (T) => A1 / (T * T) + A2 / T;

export function tsat(p) {
  const lp = Math.log(Math.max(p, 20) / P0);
  let T = 373;
  for (let i = 0; i < 40; i++) {
    const f = A1 * (1 / T0 - 1 / T) + A2 * Math.log(T / T0) - lp;
    const dT = f / dlnpsat(T);
    T -= dT;
    if (T < 200) T = 200;
    if (Math.abs(dT) < 1e-9) break;
  }
  return T;
}

export const hl = (T) => CL * (T - T0);
export const hv = (T) => L0 + CPV * (T - T0);
export const uv = (T) => L0 + CPV * (T - T0) - RV * T;
export const ua = (T) => CVA * (T - T0);
export const ha = (T) => CVA * (T - T0) + RA * T;
export const hfg = (T) => L0 + DC * (T - T0);

/**
 * State of a volume V holding water mass mw (liquid and vapour in
 * equilibrium), air ma and, apart from those, a passive pool of liquid mc
 * that only takes up room. Writes T-dependent results into `o` and returns
 * the internal energy of the equilibrium contents.
 */
function at(T, mw, ma, V, mc, o) {
  const ps = psat(T), rvs = ps / (RV * T);
  let mv = 0, Vg = 0, Vl0 = 0, d = 0;
  for (let it = 0; it < 3; it++) {
    Vl0 = (mw - mv + mc) / RHO;
    const b = V - Vl0, c = (Vl0 * ma * RA * T) / KL;
    const s = Math.sqrt(b * b + 4 * c);
    Vg = (b + s) / 2;
    d = b >= 0 ? (s + b > 0 ? (2 * c) / (s + b) : 0) : (s - b) / 2;
    mv = rvs * Vg;
    if (mv >= mw) break;
  }
  let p, pv, ml;
  if (mv < mw) {
    ml = mw - mv;
    p = ps + (KL * d) / Vl0;
    pv = ps;
  } else {
    mv = mw; ml = 0;
    const g = (mw * RV + ma * RA) * T;
    if (mc > 0) {
      Vl0 = mc / RHO;
      const bb = V - Vl0 - (Vl0 * ps) / KL, cc = (Vl0 * g) / KL;
      Vg = (bb + Math.sqrt(bb * bb + 4 * cc)) / 2;
    } else Vg = V;
    if (Vg > 0) { p = g / Vg; pv = (mw * RV * T) / Vg; }
    else { p = ps + (KL * (Vl0 - V)) / Vl0; pv = ps; }   // only pool liquid, no gas at all
  }
  o.T = T; o.p = p; o.pv = pv; o.mv = mv; o.ml = ml; o.Vg = Vg;
  return mv * uv(T) + ml * CL * (T - T0) + ma * CVA * (T - T0);
}

/** Solve for T given the energy U. `guess` speeds it up. Returns { T, p, pv, mv, ml, Vg }. */
export function flash(mw, ma, U, V, mc = 0, guess = 350) {
  const o = { T: guess, p: 0, pv: 0, mv: 0, ml: 0, Vg: V, ok: true };
  if (mw + ma < 1e-12) { at(guess, 0, 0, V, mc, o); return o; }
  const tol = 1e-11 * (Math.abs(U) + (mw + ma) * 1e5);
  let a = Math.min(Math.max(guess, 205), 1495), fa = at(a, mw, ma, V, mc, o) - U;
  if (Math.abs(fa) <= tol) return o;
  // bracket by stepping away from the guess
  let b = a, fb = fa, step = fa < 0 ? 0.5 : -0.5;
  for (let i = 0; i < 60; i++) {
    a = b; fa = fb;
    b = Math.min(Math.max(a + step, 200), 1500);
    fb = at(b, mw, ma, V, mc, o) - U;
    if (fa * fb <= 0 || b === 200 || b === 1500) break;
    step *= 3;
  }
  if (fa * fb > 0) { o.ok = false; return o; } // no temperature in range holds this energy: the caller must not commit it
  // Illinois false position
  let side = 0;
  for (let i = 0; i < 80; i++) {
    let c = (a * fb - b * fa) / (fb - fa);
    if (!(c > Math.min(a, b) && c < Math.max(a, b))) c = 0.5 * (a + b);
    const fc = at(c, mw, ma, V, mc, o) - U;
    if (Math.abs(fc) <= tol || Math.abs(b - a) < 1e-10) break;
    if (fc * fb < 0) { a = b; fa = fb; side = 0; }
    else if (side === 1) fa *= 0.5;
    else side = 1;
    b = c; fb = fc;
  }
  return o;
}
