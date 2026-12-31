/* Browser port of backend/riorc (Peng-Robinson + ORC cycle). Kept in step by backend/tests/test_parity.py */
(function (root) {
  "use strict";
  var D = typeof module !== "undefined" ? require("./data.js") : root.RIORC_DATA;
  var R = 8.314462618, T0 = 273.15, P0 = 101325, SQ2 = Math.SQRT2;

  function PR(key) {
    var d = D.fluids[key], w = d.w, self = this;
    this.Tc = d.Tc; this.Pc = d.Pc; this.M = d.M / 1000;
    this.k = 0.37464 + 1.54226 * w - 0.26992 * w * w;
    this.ac = 0.45724 * Math.pow(R * d.Tc, 2) / d.Pc;
    this.b = 0.07780 * R * d.Tc / d.Pc;
    this.cpb = (d.cp400 - d.cp300) / 100; this.cpa = d.cp300 - this.cpb * 300;
    this.zra = 0.29056 - 0.08775 * w;
    this.cache = new Map();
    self.liq = function (P, T) { return self.hs(T, P, true); };
    self.vap = function (P, T) { return self.hs(T, P, false); };
  }
  PR.prototype.a = function (T) {
    var sq = 1 + this.k * (1 - Math.sqrt(T / this.Tc));
    return [this.ac * sq * sq, -this.ac * this.k * sq / Math.sqrt(T * this.Tc)];
  };
  function roots(A, B) {
    var c2 = -(1 - B), c1 = A - 3 * B * B - 2 * B, c0 = -(A * B - B * B - B * B * B);
    var p = c1 - c2 * c2 / 3, q = 2 * c2 * c2 * c2 / 27 - c2 * c1 / 3 + c0;
    var disc = q * q / 4 + p * p * p / 27;
    if (disc > 0) {
      var s = Math.sqrt(disc);
      return [Math.cbrt(-q / 2 + s) + Math.cbrt(-q / 2 - s) - c2 / 3];
    }
    var r = 2 * Math.sqrt(-p / 3), phi = Math.acos(Math.max(-1, Math.min(1, 3 * q / (p * r))));
    return [0, 1, 2].map(function (i) { return r * Math.cos((phi - 2 * Math.PI * i) / 3) - c2 / 3; })
      .sort(function (x, y) { return x - y; }).filter(function (z) { return z > B; });
  }
  PR.prototype.z = function (T, P, liquid) {
    var a = this.a(T)[0], A = a * P / Math.pow(R * T, 2), B = this.b * P / (R * T), zs = roots(A, B);
    return [liquid ? zs[0] : zs[zs.length - 1], A, B];
  };
  PR.prototype.lnphi = function (T, P, liquid) {
    var v = this.z(T, P, liquid), Z = v[0], A = v[1], B = v[2];
    return Z - 1 - Math.log(Z - B) - A / (2 * SQ2 * B) * Math.log((Z + (1 + SQ2) * B) / (Z + (1 - SQ2) * B));
  };
  PR.prototype.psat = function (T) {
    if (T >= this.Tc) throw new Error("temperature above critical point");
    var hit = this.cache.get(T);
    if (hit !== undefined) return hit;
    var w = (this.k - 0.37464) / 1.54226, P = this.Pc * Math.exp(5.373 * (1 + w) * (1 - this.Tc / T));
    for (var i = 0; i < 200; i++) {
      var a = this.a(T)[0], A = a * P / Math.pow(R * T, 2), B = this.b * P / (R * T), zs = roots(A, B);
      if (zs.length < 2 || zs[zs.length - 1] - zs[0] < 1e-7) { P *= zs[0] < 0.3 ? 0.9 : 1.1; continue; }
      var f = Math.exp(this.lnphi(T, P, true) - this.lnphi(T, P, false));
      P *= f;
      if (Math.abs(f - 1) < 1e-9) {
        if (this.cache.size > 4000) this.cache.clear();
        this.cache.set(T, P);
        return P;
      }
    }
    throw new Error("saturation pressure did not converge");
  };
  PR.prototype.tsat = function (P) {
    var lo = 0.45 * this.Tc, hi = 0.999 * this.Tc;
    if (!(this.psat(lo) < P && P < this.psat(hi))) throw new Error("pressure outside saturation range");
    for (var i = 0; i < 48; i++) { var mid = (lo + hi) / 2; if (this.psat(mid) > P) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  };
  PR.prototype.hs = function (T, P, liquid) {
    var v = this.z(T, P, liquid), Z = v[0], B = v[2], a = this.a(T);
    var L = Math.log((Z + (1 + SQ2) * B) / (Z + (1 - SQ2) * B));
    var hdep = R * T * (Z - 1) + (T * a[1] - a[0]) / (2 * SQ2 * this.b) * L;
    var sdep = R * Math.log(Z - B) + a[1] / (2 * SQ2 * this.b) * L;
    var hig = this.cpa * (T - T0) + this.cpb * (T * T - T0 * T0) / 2;
    var sig = this.cpa * Math.log(T / T0) + this.cpb * (T - T0) - R * Math.log(P / P0);
    return [(hig + hdep) / this.M, (sig + sdep) / this.M];
  };
  PR.prototype.satl = function (P) { var T = this.tsat(P), x = this.hs(T, P, true); return [T, x[0], x[1]]; };
  PR.prototype.satv = function (P) { var T = this.tsat(P), x = this.hs(T, P, false); return [T, x[0], x[1]]; };
  PR.prototype.rhoL = function (T) {
    var v = R * this.Tc / this.Pc * Math.pow(this.zra, 1 + Math.pow(Math.max(0, 1 - T / this.Tc), 2 / 7));
    return this.M / v;
  };

  var cache = {};
  function fluid(key) {
    if (!D.fluids[key]) throw new Error("unknown fluid: " + key);
    return cache[key] || (cache[key] = new PR(key));
  }

  function clean(inputs) {
    var p = Object.assign({}, D.defaults);
    Object.keys(inputs || {}).forEach(function (k) {
      var v = inputs[k];
      if (!(k in D.defaults) || v === null || v === undefined) return;
      if (D.options[k]) { if (D.options[k].indexOf(v) < 0) throw new Error("unknown " + k + ": " + v); p[k] = v; return; }
      v = Number(v);
      var lim = D.limits[k];
      if (!(isFinite(v) && v >= lim[0] && v <= lim[1])) throw new Error(k + " must be between " + lim[0] + " and " + lim[1]);
      p[k] = v;
    });
    return p;
  }

  function Tat(fn, P, target, idx, lo, hi) {
    for (var i = 0; i < 40; i++) { var mid = (lo + hi) / 2; if (fn(P, mid)[idx] > target) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  }
  function lmtd(a, b) { a = Math.max(a, 0.5); b = Math.max(b, 0.5); return Math.abs(a - b) < 1e-6 ? a : (a - b) / Math.log(a / b); }

  function expand(f, p, sIn, hIn, pOut, tMax) {
    var g = f.satv(pOut), Tg = g[0], hg = g[1], sg = g[2], hs, l;
    if (sIn >= sg) hs = f.vap(pOut, Tat(f.vap, pOut, sIn, 1, Tg, tMax))[0];
    else { l = f.satl(pOut); hs = l[1] + (sIn - l[2]) / (sg - l[2]) * (hg - l[1]); }
    var h = hIn - p.eta_t * (hIn - hs);
    if (h < hg) { l = f.satl(pOut); return { h: h, s: l[2] + (h - l[1]) / (hg - l[1]) * (sg - l[2]), T: Tg, wet: true }; }
    var T = Tat(f.vap, pOut, h, 0, Tg, tMax);
    return { h: h, s: f.vap(pOut, T)[1], T: T, wet: false };
  }

  function states(f, p, Te, beta) {
    var layout = p.layout, Tc = p.t_cool_in + 273.15 + p.dt_cool + p.pinch_c, p1 = f.psat(Tc), p4 = p1 / (1 - p.dp_c / 100);
    var p3 = f.psat(Te), p2 = p3 / (1 - p.dp_h / 100), recup = layout === "simple" && p.recup > 0;
    if (recup) { p4 /= 1 - p.dp_r / 100; p2 /= 1 - p.dp_r / 100; }
    if (p3 <= p4 * 1.15 || p2 >= 0.92 * f.Pc) return null;
    var T1 = Tc - p.subcool, l1 = f.liq(p1, T1), h1 = l1[0], s1 = l1[1], rho1 = f.rhoL(T1);
    var T3 = Te + p.superheat, v3 = f.vap(p3, T3), h3 = v3[0], s3 = v3[1];
    var r = { Tc: Tc, Te: Te, p1: p1, p2: p2, p3: p3, p4: p4, T1: T1, h1: h1, s1: s1, T3: T3, h3: h3, s3: s3, y: 0, q_rec: 0 };
    var wp, h2, T2, s2, h2r, T2r, s2r, h4, T4, s4, h4r, T4r, s4r, wet;
    if (layout === "simple") {
      wp = (p2 - p1) / rho1 / p.eta_p; h2 = h1 + wp;
      T2 = Tat(f.liq, p2, h2, 0, T1 - 2, T1 + 25); s2 = f.liq(p2, T2)[1];
      var e = expand(f, p, s3, h3, p4, T3 + 5); h4 = e.h; s4 = e.s; T4 = e.T; wet = e.wet;
      h2r = h2; T2r = T2; s2r = s2; h4r = h4; T4r = T4; s4r = s4;
      if (recup && !wet && T4 - T2 > 5) {
        var pv = p4 * (1 - p.dp_r / 100), hCold = f.vap(pv, Math.max(T2, f.tsat(pv) + 0.01))[0];
        var p2o = p2 * (1 - p.dp_r / 100), hl2 = f.satl(p2o)[1];
        var hHot = T4 < f.tsat(p2o) ? f.liq(p2o, T4)[0] : hl2;
        var qrec = p.recup * Math.max(0, Math.min(h4 - hCold, hHot - h2));
        h2r = h2 + qrec; h4r = h4 - qrec;
        T2r = Tat(f.liq, p2, h2r, 0, T2 - 2, Math.min(T4, f.tsat(p2) + 0.01));
        T4r = Tat(f.vap, pv, h4r, 0, f.tsat(pv), T4 + 2);
        s2r = f.liq(p2, T2r)[1]; s4r = f.vap(pv, T4r)[1]; r.q_rec = qrec;
      }
      r.wt = h3 - h4;
    } else {
      var Tx = Tc + beta * (Te - Tc), pb = f.psat(Tx);
      if (!(p4 * 1.05 < pb && pb < p3 * 0.97)) return null;
      var a = expand(f, p, s3, h3, pb, T3 + 5), c = expand(f, p, a.s, a.h, p4, T3 + 5), x = f.liq(pb, Tx), hx = x[0], sx = x[1], y;
      h4 = c.h; s4 = c.s; T4 = c.T; wet = a.wet || c.wet;
      if (layout === "open_fwh") {
        var hp1 = h1 + (pb - p1) / rho1 / p.eta_p, Tp1 = Tat(f.liq, pb, hp1, 0, T1 - 2, T1 + 25), sp1 = f.liq(pb, Tp1)[1];
        y = (hx - hp1) / (a.h - hp1);
        h2 = hx + (p2 - pb) / f.rhoL(Tx) / p.eta_p;
        T2 = Tat(f.liq, p2, h2, 0, Tx - 2, Tx + 25); s2 = f.liq(p2, T2)[1];
        wp = (1 - y) * (hp1 - h1) + (h2 - hx);
        h2r = h2; T2r = T2; s2r = s2;
        r.sp1 = sp1; r.hp1 = hp1; r.Tp1 = Tp1;
      } else {
        wp = (p2 - p1) / rho1 / p.eta_p; h2 = h1 + wp;
        T2 = Tat(f.liq, p2, h2, 0, T1 - 2, T1 + 25); s2 = f.liq(p2, T2)[1];
        T2r = Tx - p.ttd_fwh;
        if (T2r < T2 + 2) return null;
        var lf = f.liq(p2, T2r); h2r = lf[0]; s2r = lf[1];
        y = (h2r - h2) / (a.h - hx);
      }
      if (!(y > 0 && y < 0.6)) return null;
      h4r = h4; T4r = T4; s4r = s4;
      Object.assign(r, { y: y, Tx: Tx, pbleed: pb, hb: a.h, sb: a.s, Tbleed: a.T, hx: hx, sx: sx, wt: (h3 - a.h) + (1 - y) * (a.h - h4) });
    }
    var pm = (p2 + p3) / 2, b = f.satl(pm), hbv = f.satv(pm)[1];
    return Object.assign(r, { Tb: b[0], pm: pm, hbl: b[1], hbv: hbv, wp: wp, wet: wet, h2: h2, T2: T2, s2: s2, h2r: h2r, T2r: T2r, s2r: s2r,
      h4: h4, T4: T4, s4: s4, h4r: h4r, T4r: T4r, s4r: s4r });
  }

  function evaluate(f, p, Te, beta) {
    var st = states(f, p, Te, beta === undefined ? 0.5 : beta);
    if (!st) return null;
    var C = p.m_source * D.sources[p.source].cp, Ts = p.t_source + 273.15, pinch = p.pinch_h;
    if (st.T3 > Ts - pinch || st.h2r >= st.hbl) return null;
    var total = st.h3 - st.h2r, floor = Math.max(p.t_source_min + 273.15, st.T2r + pinch);
    st.liquid = preheatPoints(f, st);
    var m = st.liquid.reduce(function (min, pt) { return Math.min(min, C * (Ts - pt[1] - pinch) / (st.h3 - pt[0])); }, C * (Ts - floor) / total);
    if (m <= 0) return null;
    var wnet = m * (st.wt * p.eta_g - st.wp / 0.95), qin = m * total;
    if (wnet <= 0) return null;
    return Object.assign(st, { m: m, Qin: qin, Wnet: wnet, Tso: Ts - qin / C, C: C });
  }

  function optimise(f, p) {
    var lo = p.t_cool_in + 273.15 + p.dt_cool + p.pinch_c + 15;
    var hi = Math.min(0.965 * f.Tc, p.t_source + 273.15 - p.pinch_h - p.superheat);
    if (hi <= lo) return null;
    var regen = p.layout !== "simple", betas = regen ? [0.2, 0.35, 0.5, 0.65, 0.8] : [0.5], n = regen ? 13 : 25, best = null;
    function attempt(Te, beta) {
      var r = evaluate(f, p, Te, beta);
      if (r) {
        r.score = p.objective === "efficiency" ? r.Wnet / r.Qin : r.Wnet;
        if (!best || r.score > best.score) { r.beta = beta; best = r; }
      }
    }
    var step = (hi - lo) / (n - 1);
    betas.forEach(function (beta) { for (var i = 0; i < n; i++) attempt(lo + i * step, beta); });
    if (!best) return null;
    var stepB = 0.15;
    for (var k = 0; k < 4; k++) {
      var c = best.Te; step /= 3;
      [c - 2 * step, c - step, c + step, c + 2 * step].forEach(function (Te) { if (Te >= lo && Te <= hi) attempt(Te, best.beta); });
      if (regen) {
        stepB /= 2;
        var Tb = best.Te, b = best.beta;
        [b - stepB, b + stepB].forEach(function (beta) { if (beta >= 0.05 && beta <= 0.95) attempt(Tb, beta); });
      }
    }
    return best;
  }

  function exergyBalance(f, p, st) {
    var T0 = p.t_cool_in + 273.15, m = st.m, C = st.C, y = st.y, Ts = p.t_source + 273.15, Tso = st.Tso, layout = p.layout;
    function ex(T) { return C * ((T - T0) - T0 * Math.log(T / T0)); }
    var cond = (1 - y) * ((st.h4r - st.h1) - T0 * (st.s4r - st.s1));
    var pumps = st.s2 - st.s1, heater = 0, valve = 0, recup = 0, turbine;
    var evap = T0 * (m * (st.s3 - st.s2r) + C * Math.log(Tso / Ts));
    if (layout === "simple") {
      turbine = st.s4 - st.s3; recup = (st.s2r - st.s2) + (st.s4r - st.s4);
    } else {
      turbine = (st.sb - st.s3) + (1 - y) * (st.s4 - st.sb);
      if (layout === "open_fwh") {
        pumps = (1 - y) * (st.sp1 - st.s1) + (st.s2 - st.sx);
        heater = st.sx - y * st.sb - (1 - y) * st.sp1;
      } else {
        var l = f.liq(st.p1, st.Tc), v = f.vap(st.p1, st.Tc), sv = l[1] + (st.hx - l[0]) / (v[0] - l[0]) * (v[1] - l[1]);
        heater = (st.s2r - st.s2) + y * (st.sx - st.sb);
        valve = y * (sv - st.sx);
        cond += y * ((st.hx - st.h1) - T0 * (sv - st.s1));
      }
    }
    var d = { evaporator: evap, turbine: T0 * m * turbine, pumps: T0 * m * pumps, feed_heater: T0 * m * heater, valve: T0 * m * valve,
      recuperator: T0 * m * recup, condenser: m * cond, generator_motor: m * (st.wt * (1 - p.eta_g) + st.wp * (1 / 0.95 - 1)), exhaust: ex(Tso) };
    Object.keys(d).forEach(function (k) { d[k] /= 1000; });
    d.net_power = st.Wnet / 1000; d.source_total = ex(Ts) / 1000;
    return d;
  }

  function preheatPoints(f, st) {
    var pts = [[st.h2r, st.T2r]], i, T;
    for (i = 1; i < 12; i++) { T = st.T2r + (st.Tb - st.T2r) * i / 12; pts.push([f.liq(st.pm, T)[0], T]); }
    pts.push([st.hbl, st.Tb]);
    return pts;
  }

  function heatingProfile(f, p, st) {
    var pts = st.liquid.slice();
    if (st.h3 > st.hbv) pts.push([st.hbv, st.Tb]);
    pts.push([st.h3, st.T3]);
    return pts.map(function (x) { var q = st.m * (x[0] - st.h2r); return [q / 1000, st.Tso + q / st.C - 273.15, x[1] - 273.15]; });
  }

  function sizeAndCost(key, p, st) {
    var U = D.sources[p.source].U, m = st.m, C = st.C, Ts = p.t_source + 273.15;
    var qsh = m * Math.max(0, st.h3 - st.hbv), qev = m * (Math.min(st.h3, st.hbv) - st.hbl), qpre = m * (st.hbl - st.h2r);
    var Ta = Ts - qsh / C, Tb = Ta - qev / C;
    var Ash = qsh / (U[2] * lmtd(Ts - st.T3, Ta - st.Tb));
    var Aev = qev / (U[1] * lmtd(Ta - st.Tb, Tb - st.Tb));
    var Apre = qpre / (U[0] * lmtd(Tb - st.Tb, st.Tso - st.T2r));
    var qc = m * ((st.h3 - st.h2r) + st.wp - st.wt), Afwh = 0;
    if (p.layout === "closed_fwh") Afwh = m * (st.h2r - st.h2) / (800 * lmtd(st.Tx - st.T2, p.ttd_fwh));
    else if (p.layout === "open_fwh") Afwh = m * (1 - st.y) * (st.hx - st.hp1) / (800 * lmtd(st.Tx - st.Tp1, p.ttd_fwh));
    var Tci = p.t_cool_in + 273.15, Tco = Tci + p.dt_cool;
    var Aco = qc / (600 * lmtd(st.Tc - Tci, st.Tc - Tco));
    var Arec = st.q_rec > 0 ? m * st.q_rec / (120 * lmtd(st.T4 - st.T2r, st.T4r - st.T2)) : 0;
    var area = Ash + Aev + Apre + Aco + Arec + Afwh, kw = st.Wnet / 1000;
    /* machines cost more per kW when small: exp_cost applies at 100 kW */
    var capex = (area * p.hx_cost + kw * p.exp_cost * Math.pow(kw / 100, -p.cost_exp)) * p.bop * (D.fluids[key].safety === "A3" ? 1 + p.atex / 100 : 1) + p.fixed_cost;
    var mwh = kw * p.hours / 1000, cash = mwh * p.price - capex * p.om / 100;
    var r = p.rate / 100, n = Math.trunc(p.years), ann = r === 0 ? n : (1 - Math.pow(1 + r, -n)) / r;
    return { area: { preheater: Apre, evaporator: Aev, superheater: Ash, condenser: Aco, recuperator: Arec, feedheater: Afwh, total: area },
      apr: area / kw, capex: capex, capex_per_kw: capex / kw, mwh: mwh, cash: cash,
      payback: cash > 0 ? capex / cash : null, npv: cash * ann - capex, q_cond: qc };
  }

  function solve(key, inputs) {
    var p = clean(inputs), f = fluid(key), d = D.fluids[key], st = null;
    st = optimise(f, p);
    if (!st) return { fluid: key, name: d.name, feasible: false, reason: "No feasible subcritical cycle for this source, sink and pinch." };
    var Ts = p.t_source + 273.15, Tamb = p.t_cool_in + 273.15;
    var avail = st.C * (Ts - Tamb), ex = st.C * ((Ts - Tamb) - Tamb * Math.log(Ts / Tamb));
    var warnings = [];
    if (p.source === "flue_gas" && st.Tso < 393.15) warnings.push("Flue gas leaves below 120 °C: check the acid dew point of this gas before recovering that much heat.");
    if (st.wet) warnings.push("Turbine outlet is wet: increase superheat or choose another fluid.");
    if (st.Te > 0.93 * f.Tc) warnings.push("Close to the critical point: property uncertainty is higher.");
    if (st.p1 < 101325) warnings.push("Condenser runs below atmospheric pressure: air ingress must be managed.");
    if (d.safety === "A3") warnings.push("Highly flammable: ATEX design applies (cost uplift included).");
    var balance = exergyBalance(f, p, st), tq = heatingProfile(f, p, st), temps = {};
    ["T1", "T2", "T2r", "Tb", "T3", "T4", "T4r"].forEach(function (k) { temps[k] = st[k] - 273.15; });
    return Object.assign({ fluid: key, name: d.name, feasible: true, backend: "Peng-Robinson",
      gwp: d.gwp, safety: d.safety, pfas: d.pfas, t_evap: st.Te - 273.15, t_cond: st.Tc - 273.15,
      p_evap: st.p3 / 1e5, p_cond: st.p1 / 1e5, p_pump_out: st.p2 / 1e5, m_wf: st.m, q_in: st.Qin / 1000,
      w_turbine: st.m * st.wt / 1000, w_pump: st.m * st.wp / 1000, w_net: st.Wnet / 1000,
      eta_th: 100 * st.Wnet / st.Qin, eta_recovery: 100 * st.Wnet / avail, eta_exergy: 100 * st.Wnet / ex,
      t_source_out: st.Tso - 273.15, temps: temps, layout: p.layout, bleed_fraction: st.y,
      t_bleed: st.y ? st.Tx - 273.15 : null, p_bleed: st.y ? st.pbleed / 1e5 : null,
      eta_exergy_given: 100 * balance.net_power / (balance.source_total - balance.exhaust), exergy_kw: balance,
      tq: tq, pinch_min: Math.min.apply(null, tq.map(function (r) { return r[1] - r[2]; })) }, sizeAndCost(key, p, st), { warnings: warnings, st: st });
  }

  function compare(inputs, keys) {
    return (keys || Object.keys(D.fluids)).map(function (k) { return solve(k, inputs); })
      .sort(function (a, b) { return (a.feasible ? -a.w_net : 1) - (b.feasible ? -b.w_net : 1); });
  }

  /* T-s points for the diagram (kJ/kgK, degC) */
  function diagram(key, result) {
    var f = fluid(key), st = result.st, i, dome = { l: [], v: [] };
    for (i = 0; i <= 40; i++) {
      /* points crowd towards the critical temperature so the dome closes smoothly */
      var lo = Math.max(0.5 * f.Tc, st.T1 - 25), top = 0.9995 * f.Tc, T = top - (top - lo) * Math.pow(1 - i / 40, 2), P;
      try { P = f.psat(T); } catch (e) { continue; }
      dome.l.push([f.liq(P, T)[1] / 1000, T - 273.15]); dome.v.push([f.vap(P, T)[1] / 1000, T - 273.15]);
    }
    var pts = [], lab = {}, bleed = null;
    function add(s, T) { pts.push([s / 1000, T - 273.15]); }
    function mark(n, s, T) { lab[n] = [s / 1000, T - 273.15]; }
    mark("1", st.s1, st.T1); add(st.s1, st.T1);
    for (i = 0; i <= 12; i++) { var t = st.T1 + (st.Tb - st.T1) * i / 12; add(f.liq(st.pm, Math.min(t, st.Tb - 0.001))[1], t); }
    add(f.vap(st.pm, st.Tb)[1], st.Tb);
    for (i = 1; i <= 8; i++) { var tv = st.Te + (st.T3 - st.Te) * i / 8; add(f.vap(st.p3, tv + 0.001)[1], tv); }
    mark("2", st.s2r, st.T2r); mark("3", st.s3, st.T3);
    if (st.y) { mark("b", st.sb, st.Tbleed); add(st.sb, st.Tbleed); bleed = [lab.b, [st.sx / 1000, st.Tx - 273.15]]; }
    mark("4", st.s4, st.T4); add(st.s4, st.T4);
    var g = f.satv(st.p4);
    if (!st.wet) for (i = 1; i <= 8; i++) { var td = st.T4 + (g[0] - st.T4) * i / 8; add(f.vap(st.p4, td + 0.001)[1], td); }
    var c = f.satl(st.p1); add(c[2], c[0]); add(st.s1, st.T1);
    return { dome: dome, cycle: pts, labels: lab, bleed: bleed };
  }

  var api = { solve: solve, compare: compare, fluid: fluid, clean: clean, diagram: diagram, data: D };
  /* the fixed design and its internals, used by operation.js */
  api.internal = function (key, inputs) {
    var p = clean(inputs), f = fluid(key);
    return { p: p, f: f, design: optimise(f, p), states: states, evaluate: evaluate, expand: expand };
  };
  if (typeof module !== "undefined") module.exports = api; else root.RIORC = api;
})(typeof window !== "undefined" ? window : this);
