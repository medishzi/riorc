/* A year at part load, and the uncertainty of the economics. Mirrors backend/riorc/operation.py */
(function (root) {
  "use strict";
  var E = typeof module !== "undefined" ? require("./engine.js") : root.RIORC;
  var MAX_BINS = 200;

  function bins(profile) {
    var out = new Map(), total = 0;
    profile.forEach(function (row) {
      var h = +row.hours, t = +row.t_source, m = +row.m_source, tc = +row.t_cool_in;
      if (![h, t, m, tc].every(isFinite) || h < 0 || m < 0 || tc < -10 || tc > 45 || t < 0 || t > 600) throw new Error("profile values out of range");
      var key = [Math.floor(t / 2 + 0.5), Math.floor(m * 4 + 0.5), Math.floor(tc / 2 + 0.5)].join("|");
      var b = out.get(key) || [0, 0, 0, 0];
      b[0] += h; b[1] += h * t; b[2] += h * m; b[3] += h * tc; total += h;
      out.set(key, b);
    });
    if (total > 8784) throw new Error("the profile has more hours than a year");
    if (out.size > MAX_BINS) throw new Error("the profile has more than " + MAX_BINS + " different operating points");
    return Array.from(out.values()).filter(function (b) { return b[0] > 0; })
      .map(function (b) { return { hours: b[0], t_source: b[1] / b[0], m_source: b[2] / b[0], t_cool_in: b[3] / b[0] }; });
  }

  function operatingPoint(ctx, row, derate, minLoad) {
    var off = { w_net: 0, load: 0 }, p = ctx.p, f = ctx.f, d = ctx.design;
    var q = Object.assign({}, p, { t_source: row.t_source, m_source: row.m_source, t_cool_in: row.t_cool_in });
    var lo = q.t_cool_in + 273.15 + q.dt_cool + q.pinch_c + 8;
    var hi = Math.min(d.Te, q.t_source + 273.15 - q.pinch_h - q.superheat);
    if (q.m_source <= 0 || hi <= lo) return off;
    var bypass = Object.assign({}, q, { layout: "simple", recup: 0 });
    /* a feed heater that cannot work at these conditions is bypassed */
    function setting(Te) { return q.layout !== "simple" && !ctx.states(f, q, Te, d.beta) ? bypass : q; }
    function flows(Te) {
      var s = setting(Te), st = ctx.states(f, s, Te, d.beta);
      if (!st) return null;
      var swallow = d.m * (st.p3 / d.p3) * Math.sqrt(d.T3 / st.T3), scaled = ctx.evaluate(f, s, Te, d.beta);
      return [scaled ? scaled.m : 0, swallow];
    }
    var top = flows(hi), Te, a, b, mid, v, i;
    if (top && top[0] >= top[1]) Te = hi;
    else {
      var bottom = flows(lo);
      if (!bottom || bottom[0] < bottom[1]) return off;
      a = lo; b = hi;
      for (i = 0; i < 24; i++) {
        mid = (a + b) / 2; v = flows(mid);
        if (v && v[0] >= v[1]) a = mid; else b = mid;
      }
      Te = a;
    }
    v = flows(Te);
    var load = Math.min(v[0], v[1], d.m) / d.m;
    if (load < minLoad) return off;
    var st = ctx.evaluate(f, Object.assign({}, setting(Te), { eta_t: p.eta_t * (1 - derate * Math.pow(1 - load, 2)) }), Te, d.beta);
    if (!st) return off;
    var m = Math.min(st.m, v[1], d.m);
    return { w_net: m * (st.wt * p.eta_g - st.wp / 0.95) / 1000, load: m / d.m };
  }

  /* screening windows: power range kW, largest volume ratio per stage */
  var EXPANDERS = { scroll: [0, 20, 4], screw: [20, 1000, 5], radial_turbine: [50, 3000, 9] };

  function expander(key, inputs) {
    var ctx = E.internal(key, inputs), d = ctx.design, f = ctx.f;
    if (!d) return { feasible: false };
    function rho(T, P) { return f.M * P / (f.z(T, P, false)[0] * 8.314462618 * T); }
    var outFlow = d.m * (1 - d.y), vIn = d.m / rho(d.T3, d.p3), vOut = outFlow / rho(d.T4, d.p4);
    var ideal = ctx.expand(f, Object.assign({}, ctx.p, { eta_t: 1 }), d.s3, d.h3, d.p4, d.T3 + 5);
    var ratio = (vOut / outFlow) / (vIn / d.m), power = d.Wnet / 1000;
    return { feasible: true, power: power, volume_ratio: ratio, pressure_ratio: d.p3 / d.p4, inlet_l_s: 1000 * vIn, outlet_l_s: 1000 * vOut,
      size_parameter_m: Math.sqrt(outFlow / rho(ideal.T, d.p4)) / Math.pow(d.h3 - ideal.h, 0.25),
      machines: Object.keys(EXPANDERS).map(function (name) {
        var w = EXPANDERS[name], stages = Math.max(1, Math.ceil(Math.log(ratio) / Math.log(w[2]) - 1e-9));
        var fit = power < w[0] || power > w[1] || stages > 2 ? "outside" : stages === 1 ? "fits" : "two_stages";
        return { type: name, fit: fit, stages: stages };
      }) };
  }

  function annual(key, inputs, profile, derate, minLoad) {
    derate = derate === undefined ? 0.5 : derate;
    minLoad = minLoad === undefined ? 0.3 : minLoad;
    if (!(derate >= 0 && derate <= 1.5 && minLoad >= 0.05 && minLoad <= 0.9)) throw new Error("derate or minimum load out of range");
    var ctx = E.internal(key, inputs);
    if (!ctx.design) return { feasible: false };
    var r = E.solve(key, inputs), p = ctx.p;
    var rows = bins(profile).map(function (row) { return Object.assign({}, row, operatingPoint(ctx, row, derate, minLoad)); });
    var sum = function (fn) { return rows.reduce(function (s, x) { return s + fn(x); }, 0); };
    var hours = sum(function (x) { return x.hours; }), mwh = sum(function (x) { return x.w_net * x.hours; }) / 1000;
    var cash = mwh * p.price - r.capex * p.om / 100, rate = p.rate / 100, n = Math.trunc(p.years);
    var annuity = rate === 0 ? n : (1 - Math.pow(1 + rate, -n)) / rate;
    return { feasible: true, design_kw: r.w_net, capex: r.capex, hours: hours, stopped_hours: sum(function (x) { return x.w_net <= 0 ? x.hours : 0; }),
      mwh: mwh, design_mwh: r.w_net * hours / 1000, full_load_hours: mwh * 1000 / r.w_net, cash: cash,
      payback: cash > 0 ? r.capex / cash : null, npv: cash * annuity - r.capex, rows: rows };
  }

  function random(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), a | 1) >>> 0;
      t = (t ^ (t + Math.imul(t ^ (t >>> 7), t | 61))) >>> 0;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function triangle(u, s) { return 1 + s * (u < 0.5 ? Math.sqrt(2 * u) - 1 : 1 - Math.sqrt(2 * (1 - u))); }

  function uncertainty(o) {
    var spreads = [o.spread_price, o.spread_capex, o.spread_energy].map(function (x) { return x / 100; });
    if (!spreads.every(function (s) { return s >= 0 && s <= 0.9; })) throw new Error("uncertainty ranges must be between 0 and 90 %");
    var r = o.rate / 100, n = Math.trunc(o.years), annuity = r === 0 ? n : (1 - Math.pow(1 + r, -n)) / r, samples = o.samples || 5000;
    function result(fp, fc, fe) {
      var c = o.capex * fc, cash = o.mwh * fe * o.price * fp - c * o.om / 100;
      return [cash * annuity - c, cash > 0 ? c / cash : Infinity];
    }
    var rnd = random(7), npvs = [], paybacks = [], i, v;
    for (i = 0; i < samples; i++) {
      var fp = triangle(rnd(), spreads[0]), fc = triangle(rnd(), spreads[1]), fe = triangle(rnd(), spreads[2]);
      v = result(fp, fc, fe); npvs.push(v[0]); paybacks.push(v[1]);
    }
    var order = function (x, y) { return x === y ? 0 : x - y; };
    npvs.sort(order); paybacks.sort(order);
    var pick = function (xs, q) { return xs[Math.floor(q * (xs.length - 1))]; };
    return { npv: [0.1, 0.5, 0.9].map(function (q) { return pick(npvs, q); }),
      payback: [0.1, 0.5, 0.9].map(function (q) { var x = pick(paybacks, q); return isFinite(x) ? x : null; }),
      p_positive: npvs.filter(function (x) { return x > 0; }).length / samples, base: result(1, 1, 1)[0],
      tornado: ["price", "capex", "energy"].map(function (name, k) {
        var lo = [1, 1, 1], hi = [1, 1, 1];
        lo[k] = 1 - spreads[k]; hi[k] = 1 + spreads[k];
        return { name: name, low: result.apply(null, lo)[0], high: result.apply(null, hi)[0] };
      }) };
  }

  /* CSV with hours, t_source, m_source and optionally t_cool_in; "," or ";" with decimal commas */
  function parseProfile(text, coolDefault) {
    var lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (lines.length < 2) throw new Error("Add a header line and at least one operating point.");
    var sep = lines[0].indexOf(";") >= 0 ? ";" : ",";
    var head = lines[0].split(sep).map(function (h) { return h.trim().toLowerCase(); });
    ["hours", "t_source", "m_source"].forEach(function (k) { if (head.indexOf(k) < 0) throw new Error("The header needs a column called " + k + "."); });
    if (lines.length > 9001) throw new Error("Use at most 9000 rows.");
    return lines.slice(1).map(function (line, i) {
      var cells = line.split(sep), row = { t_cool_in: coolDefault };
      head.forEach(function (name, j) {
        if (["hours", "t_source", "m_source", "t_cool_in"].indexOf(name) < 0) return;
        var raw = (cells[j] || "").trim();
        if (sep === ";") raw = raw.replace(",", ".");
        if (raw === "" && name === "t_cool_in") return;
        if (raw === "" || !isFinite(+raw)) throw new Error("Line " + (i + 2) + ": " + name + " is not a number.");
        row[name] = +raw;
      });
      return row;
    });
  }

  var api = { expander: expander, annual: annual, uncertainty: uncertainty, bins: bins, parseProfile: parseProfile };
  if (typeof module !== "undefined") module.exports = api; else root.RIORC_OP = api;
})(typeof window !== "undefined" ? window : this);
