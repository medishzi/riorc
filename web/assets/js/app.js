(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); }, D = RIORC.data, C = RIORC_CHARTS, esc = C.esc;
  var selected = null, rows = [], timer, inputs = {}, design = null, year = null;
  var controls = Array.prototype.slice.call(document.querySelectorAll("[data-input]"));

  function n(v, d) { return v === null || v === undefined ? "n/a" : v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function read() {
    var p = {}, bad = [];
    controls.forEach(function (el) {
      var k = el.dataset.input, lim = D.limits[k];
      var ok = !!D.options[k] || (el.value !== "" && +el.value >= lim[0] && +el.value <= lim[1]);
      el.setAttribute("aria-invalid", String(!ok));
      if (ok) p[k] = D.options[k] ? el.value : +el.value;
      else bad.push((el.labels[0].childNodes[0].textContent || k).trim() + " must be " + lim[0] + " to " + lim[1]);
      var out = el.type === "range" && document.querySelector('output[for="' + el.id + '"]');
      if (out) out.textContent = el.value + " " + el.dataset.unit;
    });
    return { p: p, bad: bad };
  }

  function show() {
    var r = rows.filter(function (x) { return x.fluid === selected; })[0];
    if (!r || !r.feasible) {
      $("sum-title").textContent = r ? r.name + ": no feasible cycle" : "No feasible cycle";
      ["read", "pfd", "ts", "tq", "sankey", "exergy", "layouts", "detail", "pareto"].forEach(function (id) { $(id).innerHTML = ""; });
      $("warnings").innerHTML = "";
      design = null; clearYear(); uncertainty(); $("expander-out").innerHTML = "";
      return;
    }
    $("sum-title").textContent = r.name + " cycle";
    $("read").innerHTML = [["Net power", n(r.w_net, 1) + " kW"], ["Thermal efficiency", n(r.eta_th, 2) + " %"], ["Investment", "€" + n(r.capex, 0)], ["Simple payback", r.payback === null ? "none" : n(r.payback, 1) + " years"], ["Exergy efficiency", n(r.eta_exergy, 1) + " %"], ["Pinch", n(r.pinch_min, 1) + " K"]]
      .map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + x[1] + "</dd></div>"; }).join("");
    $("ts").innerHTML = C.ts(RIORC.diagram(r.fluid, r), inputs.t_source);
    $("pfd").innerHTML = RIORC_PFD(r, inputs.t_source);
    $("tq").innerHTML = C.tq(r.tq, r.pinch_min);
    $("exergy").innerHTML = C.exergy(r.exergy_kw);
    $("sankey").innerHTML = C.sankey(r.exergy_kw);
    layouts(r.fluid);
    var a = r.area;
    var t = [["Evaporating / condensing temperature, °C", n(r.t_evap, 1) + " / " + n(r.t_cond, 1)], ["Evaporating / condensing pressure, bar", n(r.p_evap, 2) + " / " + n(r.p_cond, 2)],
      ["Working fluid flow, kg/s", n(r.m_wf, 2)], ["Heat input / heat rejected, kW", n(r.q_in, 0) + " / " + n(r.q_cond / 1000, 0)], ["Turbine / pump shaft power, kW", n(r.w_turbine, 1) + " / " + n(r.w_pump, 1)],
      ["Source outlet, °C", n(r.t_source_out, 1)], ["Exergy efficiency, of source exergy / of exergy taken, %", n(r.eta_exergy, 1) + " / " + n(r.eta_exergy_given, 1)], ["Bleed fraction, % / bleed temperature, °C", r.bleed_fraction ? n(100 * r.bleed_fraction, 1) + " / " + n(r.t_bleed, 1) : "none"], ["Evaporator-side / condenser area, m²", n(a.preheater + a.evaporator + a.superheater, 1) + " / " + n(a.condenser, 1)],
      ["Area per net power (APR), m²/kW", n(r.apr, 2)], ["Electricity per year, MWh", n(r.mwh, 0)], ["Net present value, €", n(r.npv, 0)]];
    $("detail").innerHTML = "<tbody>" + t.map(function (x) { return "<tr><td>" + x[0] + "</td><td>" + x[1] + "</td></tr>"; }).join("") + "</tbody>";
    var warns = r.warnings.slice();
    if (r.pfas) warns.push("Fluorinated fluid: check its position under the proposed EU PFAS restriction.");
    $("warnings").innerHTML = warns.map(function (w) { return '<p class="warn">' + esc(w) + "</p>"; }).join("");
    pareto();
    design = r; clearYear(); uncertainty(); expander(r.fluid);
  }

  function expander(key) {
    var x = RIORC_OP.expander(key, inputs);
    var names = { scroll: "Scroll", screw: "Twin screw", radial_turbine: "Radial turbine" };
    var verdict = { fits: "Candidate, one stage", two_stages: "Possible with two stages", outside: "Outside its usual range" };
    $("expander-out").innerHTML = facts([["Volume ratio", n(x.volume_ratio, 1)], ["Inlet flow", n(x.inlet_l_s, 1) + " l/s"], ["Outlet flow", n(x.outlet_l_s, 1) + " l/s"], ["Size parameter", n(1000 * x.size_parameter_m, 0) + " mm"]]) +
      '<div class="scroll"><table><tbody>' + x.machines.map(function (m) { return "<tr><td>" + names[m.type] + "</td><td>" + verdict[m.fit] + "</td></tr>"; }).join("") + "</tbody></table></div>";
  }

  function clearYear() {
    $("year-status").textContent = year ? "Inputs changed. Run the year again." : "";
    year = null; $("year-out").innerHTML = "";
  }
  function facts(list) { return '<dl class="readout">' + list.map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + x[1] + "</dd></div>"; }).join("") + "</dl>"; }
  function years(v) { return v === null ? "never" : n(v, 1) + " years"; }

  function runYear() {
    if (!design) { $("year-status").textContent = "There is no feasible design to operate."; return; }
    $("year-status").textContent = "Calculating…";
    setTimeout(function () {
      try {
        var profile = RIORC_OP.parseProfile($("profile").value, inputs.t_cool_in);
        var y = RIORC_OP.annual(design.fluid, inputs, profile);
        year = y;
        $("year-status").textContent = "";
        $("year-out").innerHTML = facts([["Electricity per year", n(y.mwh, 0) + " MWh"], ["If it always ran at design", n(y.design_mwh, 0) + " MWh"], ["Full-load hours", n(y.full_load_hours, 0)], ["Hours stopped", n(y.stopped_hours, 0)], ["Payback", years(y.payback)]]) +
          '<div class="scroll"><table><thead><tr><th>Hours</th><th>Source °C</th><th>Flow kg/s</th><th>Cooling °C</th><th>Load %</th><th>Net kW</th></tr></thead><tbody>' +
          y.rows.map(function (x) { return "<tr><td>" + n(x.hours, 0) + "</td><td>" + n(x.t_source, 0) + "</td><td>" + n(x.m_source, 1) + "</td><td>" + n(x.t_cool_in, 0) + "</td><td>" + (x.w_net > 0 ? n(100 * x.load, 0) : "stopped") + "</td><td>" + n(x.w_net, 1) + "</td></tr>"; }).join("") + "</tbody></table></div>";
        uncertainty();
      } catch (e) { year = null; $("year-out").innerHTML = ""; $("year-status").textContent = e.message; uncertainty(); }
    }, 20);
  }

  function example() {
    var t = inputs.t_source, m = inputs.m_source, c = inputs.t_cool_in;
    var round = function (v) { return +v.toFixed(2); };
    $("profile").value = ["hours,t_source,m_source,t_cool_in", [3800, t, m, c], [1200, t, m, Math.min(45, c + 10)], [1500, t - 10, round(0.75 * m), c], [1000, t - 25, round(0.55 * m), c]]
      .map(function (x) { return Array.isArray(x) ? x.join(",") : x; }).join("\n");
  }

  function uncertainty() {
    if (!design) { $("unc-out").innerHTML = ""; $("unc-basis").textContent = ""; return; }
    var mwh = year ? year.mwh : design.mwh;
    $("unc-basis").textContent = year ? "Based on the energy from your load profile." : "Based on " + n(inputs.hours, 0) + " hours at the design point. Run a year above to use your own profile.";
    try {
      var u = RIORC_OP.uncertainty({ capex: design.capex, mwh: mwh, price: inputs.price, om: inputs.om, rate: inputs.rate, years: inputs.years,
        spread_price: +$("u-price").value, spread_capex: +$("u-capex").value, spread_energy: +$("u-energy").value });
      var names = { price: "Electricity value", capex: "Investment", energy: "Energy delivered" };
      var lo = Math.min(0, Math.min.apply(null, u.tornado.map(function (x) { return Math.min(x.low, x.high); })));
      var hi = Math.max(0, Math.max.apply(null, u.tornado.map(function (x) { return Math.max(x.low, x.high); })));
      var pos = function (v) { return 100 * (v - lo) / (hi - lo || 1); };
      $("unc-out").innerHTML = facts([["Chance of positive value", n(100 * u.p_positive, 0) + " %"], ["Payback, middle case", years(u.payback[1])], ["Payback, 10th to 90th percentile", years(u.payback[0]) + " to " + years(u.payback[2])]]) +
        '<div class="scroll"><table class="tornado"><caption>Net present value when one assumption moves to its limit. Middle case €' + n(u.base, 0) + '.</caption><tbody>' +
        u.tornado.slice().sort(function (a, b) { return Math.abs(b.high - b.low) - Math.abs(a.high - a.low); }).map(function (x) {
          var a = Math.min(x.low, x.high), b = Math.max(x.low, x.high);
          return '<tr><th scope="row">' + names[x.name] + '</th><td><span class="track"><span class="range" style="left:' + pos(a).toFixed(1) + "%;width:" + (pos(b) - pos(a)).toFixed(1) + '%"></span></span></td><td>€' + n(a, 0) + " to €" + n(b, 0) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    } catch (e) { $("unc-out").innerHTML = '<p class="warn">' + esc(e.message) + "</p>"; }
  }

  function layouts(key) {
    var list = [["Simple", { layout: "simple", recup: 0 }], ["Recuperated", { layout: "simple", recup: 0.75 }], ["Closed feed heater", { layout: "closed_fwh" }], ["Open feed heater", { layout: "open_fwh" }]];
    $("layouts").innerHTML = "<thead><tr><th>Layout</th><th>Net kW</th><th>Thermal eff. %</th><th>Exergy eff. %</th><th>Area m²</th><th>CAPEX €</th><th>Payback y</th></tr></thead><tbody>" + list.map(function (l) {
      var x = RIORC.solve(key, Object.assign({}, inputs, l[1]));
      return "<tr><td>" + l[0] + "</td>" + (x.feasible ? "<td>" + n(x.w_net, 1) + "</td><td>" + n(x.eta_th, 2) + "</td><td>" + n(x.eta_exergy, 1) + "</td><td>" + n(x.area.total, 0) + "</td><td>" + n(x.capex, 0) + "</td><td>" + (x.payback === null ? "none" : n(x.payback, 1)) + "</td>" : '<td colspan="6">no feasible cycle</td>') + "</tr>";
    }).join("") + "</tbody>";
  }

  function table() {
    var ref = rows.filter(function (x) { return x.fluid === "R245fa" && x.feasible; })[0];
    $("compare").innerHTML = "<thead><tr><th>Fluid</th><th>Net kW</th><th>vs R245fa</th><th>Efficiency %</th><th>Safety</th><th>GWP</th><th>PFAS flag</th><th>APR m²/kW</th><th>CAPEX €</th><th>Payback y</th></tr></thead><tbody>" +
      rows.map(function (r) {
        var head = '<tr data-fluid="' + r.fluid + '" aria-selected="' + (r.fluid === selected) + '"><td><button type="button">' + esc(r.name) + "</button></td>";
        if (!r.feasible) return head + '<td colspan="9">no feasible cycle</td></tr>';
        var d = ref ? 100 * (r.w_net / ref.w_net - 1) : null;
        return head + "<td>" + n(r.w_net, 1) + "</td><td>" + (d === null ? "n/a" : (d > 0 ? "+" : "") + n(d, 1) + " %") + "</td><td>" + n(r.eta_th, 2) + '</td><td><span class="tag ' + r.safety + '">' + r.safety + "</span></td><td>" + esc(r.gwp) + "</td><td>" + (r.pfas ? "yes" : "no") + "</td><td>" + n(r.apr, 2) + "</td><td>" + n(r.capex, 0) + "</td><td>" + (r.payback === null ? "none" : n(r.payback, 1)) + "</td></tr>";
      }).join("") + "</tbody>";
  }

  function dpChart() {
    var top = rows.filter(function (r) { return r.feasible; }).slice(0, 4);
    if (!top.length) { $("dp-chart").innerHTML = ""; return; }
    $("dp-chart").innerHTML = C.lines(top.map(function (r) {
      var pts = [];
      for (var d = 0; d <= 5; d++) { var x = RIORC.solve(r.fluid, Object.assign({}, inputs, { dp_h: d, dp_c: d })); if (x.feasible) pts.push([d, x.w_net]); }
      return { name: r.name, points: pts };
    }), "pressure drop, %", "net power, kW");
  }

  function pareto() {
    var pts = [], key = selected;
    [5, 8, 12, 18, 25].forEach(function (h) {
      [3, 5, 8, 12].forEach(function (c) {
        (inputs.layout === "simple" ? [0, 0.7] : [0]).forEach(function (rc) {
          var x = RIORC.solve(key, Object.assign({}, inputs, { pinch_h: h, pinch_c: c, recup: rc }));
          if (x.feasible) pts.push({ capex: x.capex, eta_th: x.eta_th, label: "pinch " + h + "/" + c + " K" + (rc ? ", with recuperator" : "") });
        });
      });
    });
    var best = -Infinity, front = [];
    pts.slice().sort(function (a, b) { return a.capex - b.capex || b.eta_th - a.eta_th; }).forEach(function (p) { if (p.eta_th > best + 1e-9) { front.push(p); best = p.eta_th; } });
    $("pareto").innerHTML = C.pareto(pts, front);
  }

  function run() {
    var v = read();
    if (v.bad.length) { $("warnings").innerHTML = v.bad.map(function (w) { return '<p class="warn">' + esc(w) + ". Results below use the last valid inputs.</p>"; }).join(""); return; }
    try {
      inputs = RIORC.clean(v.p);
      rows = RIORC.compare(inputs);
      if (!rows.some(function (r) { return r.fluid === selected; })) selected = rows[0].fluid;
      table(); show(); dpChart(); map.stale(inputs);
      if (!rows.some(function (r) { return r.feasible; })) $("warnings").innerHTML = '<p class="warn">No fluid gives a feasible cycle. Raise the source temperature or lower the minimum outlet temperature.</p>';
    } catch (e) { $("warnings").innerHTML = '<p class="warn">' + esc(e.message) + "</p>"; }
  }
  function later() { read(); clearTimeout(timer); timer = setTimeout(run, 250); }
  function setInputs(values) { controls.forEach(function (el) { if (values[el.dataset.input] !== undefined) el.value = values[el.dataset.input]; }); }

  $("controls").addEventListener("input", function () { $("answer").hidden = true; later(); });
  $("reset").addEventListener("click", function () { setInputs(D.defaults); selected = null; $("answer").hidden = true; run(); });
  $("controls").addEventListener("submit", function (e) { e.preventDefault(); });
  $("research").addEventListener("click", function () {
    setInputs(D.defaults);
    setInputs({ layout: "closed_fwh", objective: "efficiency", t_source: 160, eta_t: 0.85, eta_p: 0.8, dp_h: 5, dp_c: 5, t_cool_in: 25, dt_cool: 5, pinch_h: 10, pinch_c: 5 });
    selected = "R1233zdE"; $("answer").hidden = true; run();
  });
  $("compare").addEventListener("click", function (e) {
    var tr = e.target.closest("tr[data-fluid]");
    if (!tr) return;
    selected = tr.dataset.fluid; table(); show();
  });

  $("ask").addEventListener("submit", function (e) {
    e.preventDefault();
    var q = $("question").value.trim() || $("question").placeholder;
    $("answer").hidden = false;
    try {
      var out = RIORC_COPILOT.answer(q, read().p);
      setInputs(out.inputs); clearTimeout(timer);
      selected = out.results.length ? out.results[0].fluid : null;
      run();
      var notes = out.intent.notes.length ? "\n" + out.intent.notes.join("\n") : "";
      $("answer").textContent = out.report + notes;
    } catch (err) { $("answer").textContent = err.message; }
  });

  $("print").addEventListener("click", function () {
    var client = $("client").value.trim();
    $("print-title").textContent = "ORC screening report" + (client ? " for " + client : "");
    $("print-meta").textContent = new Date().toISOString().slice(0, 10) + ". Source: " + $("source").selectedOptions[0].text + ", " + $("layout").selectedOptions[0].text + ", " + $("objective").selectedOptions[0].text.toLowerCase() + ", " + inputs.t_source + " °C, " + inputs.m_source + " kg/s, minimum outlet " + inputs.t_source_min + " °C. Cooling water " + inputs.t_cool_in + " °C. Pressure drop " + inputs.dp_h + " % / " + inputs.dp_c + " %. Electricity " + inputs.price + " €/MWh, " + inputs.hours + " h per year. Screening estimate with placeholder costs, not a design.";
    window.print();
  });
  $("logo").addEventListener("change", function (e) {
    var f = e.target.files[0], img = $("print-logo");
    if (img.src) URL.revokeObjectURL(img.src);
    img.hidden = !f;
    if (f) img.src = URL.createObjectURL(f);
  });

  function download(name, text) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv" }));
    a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function cell(v) {
    var s = v === null || v === undefined ? "" : typeof v === "number" ? String(+v.toFixed(3)) : String(v);
    if (typeof v === "string" && /^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  var COLS = ["case", "fluid", "layout", "feasible", "bleed_fraction", "pinch_min", "w_net", "eta_th", "t_evap", "p_evap", "apr", "capex", "payback", "npv", "error"];
  function csvOut(list) { return [COLS.join(",")].concat(list.map(function (r) { return COLS.map(function (c) { return cell(r[c]); }).join(","); })).join("\n"); }
  function parseCsv(text) {
    var delim = text.split("\n")[0].indexOf(";") >= 0 ? ";" : ",", out = [], row = [], s = "", q = false;
    text = text.replace(/^\ufeff/, "");
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { s += '"'; i++; } else q = false; } else s += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(s); s = ""; }
      else if (c === "\n") { row.push(s); out.push(row); row = []; s = ""; }
      else if (c !== "\r") s += c;
    }
    if (s || row.length) { row.push(s); out.push(row); }
    var head = (out.shift() || []).map(function (h) { return h.trim(); });
    return out.filter(function (r) { return r.join("").trim(); }).map(function (r) { var o = {}; head.forEach(function (h, i) { o[h] = (r[i] || "").trim(); }); return o; });
  }
  $("csv").addEventListener("change", function (e) {
    var file = e.target.files[0];
    if (!file) return;
    file.text().then(function (text) {
      var list = parseCsv(text);
      if (!list.length || list.length > 200) { $("csv-status").textContent = "The file needs 1 to 200 data rows under a header row."; return; }
      var res = list.map(function (row, i) {
        var fluid = row.fluid || "R245fa", p = {};
        Object.keys(D.defaults).forEach(function (k) { if (row[k]) p[k] = row[k]; });
        try { var r = RIORC.solve(fluid, p); return Object.assign({}, r, { "case": row["case"] || i + 1, fluid: fluid, error: r.reason || "" }); }
        catch (err) { return { "case": row["case"] || i + 1, fluid: fluid, feasible: false, error: err.message }; }
      });
      download("riorc-results.csv", csvOut(res));
      var failed = res.filter(function (r) { return !r.feasible; }).length;
      $("csv-status").textContent = "Processed " + res.length + " rows; " + failed + " without a result. See the error column in the downloaded file.";
      e.target.value = "";
    });
  });
  $("sample").addEventListener("click", function () { download("riorc-example.csv", "case,fluid,t_source,m_source,dp_h,dp_c\nKiln A,R1233zdE,180,6,2,2\nKiln A,Cyclopentane,180,6,2,2\nDryer B,R1336mzzZ,130,10,3,2"); });
  $("export").addEventListener("click", function () { download("riorc-comparison.csv", csvOut(rows.map(function (r) { return Object.assign({}, r, { "case": "current", error: r.reason || "" }); }))); });

  $("run-year").addEventListener("click", runYear);
  $("example-year").addEventListener("click", example);
  $("profile").addEventListener("input", clearYear);
  $("profile-file").addEventListener("change", function (e) {
    var file = e.target.files[0];
    if (file) file.text().then(function (text) { $("profile").value = text.replace(/^\uFEFF/, ""); e.target.value = ""; runYear(); });
  });
  ["u-price", "u-capex", "u-energy"].forEach(function (id) { $(id).addEventListener("input", uncertainty); });

  /* tabs */
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  function openTab(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) tab.focus();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { openTab(t); });
    t.addEventListener("keydown", function (e) {
      var j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
      if (j === null) return;
      e.preventDefault(); openTab(tabs[(j + tabs.length) % tabs.length], true);
    });
  });

  var map = RIORC_MAP.init({
    esc: esc,
    inputs: function () { map.remember(inputs); return inputs; },
    selected: function () { return selected; },
    open: function (values, fluid) { setInputs(values); selected = fluid; clearTimeout(timer); run(); openTab($("tab-plant")); $("summary").scrollIntoView({ block: "start" }); }
  });

  /* a case travels in the address: only inputs that differ from the defaults, plus the fluid */
  $("share").addEventListener("click", function () {
    var p = { fluid: selected };
    Object.keys(D.defaults).forEach(function (k) { if (inputs[k] !== D.defaults[k]) p[k] = inputs[k]; });
    var url = location.href.split("#")[0] + "#case=" + encodeURIComponent(JSON.stringify(p));
    history.replaceState(null, "", url);
    var say = function (text) { $("share-status").textContent = text; };
    var manual = function () { say("The link to this case is now in the address bar. Copy it from there."); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { say("Link copied."); }, manual); else manual();
  });
  function fromAddress() {
    var hit = /^#case=(.+)$/.exec(location.hash);
    if (!hit) return;
    try {
      var p = JSON.parse(decodeURIComponent(hit[1])), checked = RIORC.clean(p), values = {};
      Object.keys(p).forEach(function (k) { if (k in D.defaults) values[k] = checked[k]; });
      setInputs(values);
      if (Object.prototype.hasOwnProperty.call(D.fluids, p.fluid)) selected = p.fluid;
    } catch (e) { $("share-status").textContent = "The link could not be read, so the default case is shown."; }
  }

  if (window.matchMedia("(max-width: 860px)").matches) $("side").open = false;
  window.addEventListener("beforeprint", function () { $("side").open = true; });

  setInputs(D.defaults);
  fromAddress();
  window.addEventListener("hashchange", function () { setInputs(D.defaults); fromAddress(); run(); });
  run();
  example();
})();
