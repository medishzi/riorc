(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); }, D = RIORC.data, C = RIORC_CHARTS, esc = C.esc;
  var selected = null, rows = [], timer, inputs = {};
  var controls = Array.prototype.slice.call(document.querySelectorAll("[data-input]"));

  function n(v, d) { return v === null || v === undefined ? "n/a" : v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function read() {
    var p = {}, bad = [];
    controls.forEach(function (el) {
      var k = el.dataset.input, lim = D.limits[k];
      var ok = k === "source" || (el.value !== "" && +el.value >= lim[0] && +el.value <= lim[1]);
      el.setAttribute("aria-invalid", String(!ok));
      if (ok) p[k] = k === "source" ? el.value : +el.value;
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
      $("read").innerHTML = $("ts").innerHTML = $("detail").innerHTML = $("pareto").innerHTML = "";
      return;
    }
    $("sum-title").textContent = r.name + " cycle";
    $("read").innerHTML = [["Net power", n(r.w_net, 1) + " kW"], ["Thermal efficiency", n(r.eta_th, 2) + " %"], ["Investment", "€" + n(r.capex, 0)], ["Simple payback", r.payback === null ? "none" : n(r.payback, 1) + " years"]]
      .map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + x[1] + "</dd></div>"; }).join("");
    $("ts").innerHTML = C.ts(RIORC.diagram(r.fluid, r), inputs.t_source);
    var a = r.area;
    var t = [["Evaporating / condensing temperature, °C", n(r.t_evap, 1) + " / " + n(r.t_cond, 1)], ["Evaporating / condensing pressure, bar", n(r.p_evap, 2) + " / " + n(r.p_cond, 2)],
      ["Working fluid flow, kg/s", n(r.m_wf, 2)], ["Heat input / heat rejected, kW", n(r.q_in, 0) + " / " + n(r.q_cond / 1000, 0)], ["Turbine / pump shaft power, kW", n(r.w_turbine, 1) + " / " + n(r.w_pump, 1)],
      ["Source outlet, °C", n(r.t_source_out, 1)], ["Exergy efficiency, %", n(r.eta_exergy, 1)], ["Evaporator-side / condenser area, m²", n(a.preheater + a.evaporator + a.superheater, 1) + " / " + n(a.condenser, 1)],
      ["Area per net power (APR), m²/kW", n(r.apr, 2)], ["Electricity per year, MWh", n(r.mwh, 0)], ["Net present value, €", n(r.npv, 0)]];
    $("detail").innerHTML = "<tbody>" + t.map(function (x) { return "<tr><td>" + x[0] + "</td><td>" + x[1] + "</td></tr>"; }).join("") + "</tbody>";
    var warns = r.warnings.slice();
    if (r.pfas) warns.push("Fluorinated fluid: check its position under the proposed EU PFAS restriction.");
    $("warnings").innerHTML = warns.map(function (w) { return '<p class="warn">' + esc(w) + "</p>"; }).join("");
    pareto();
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
        [0, 0.7].forEach(function (rc) {
          var x = RIORC.solve(key, Object.assign({}, inputs, { pinch_h: h, pinch_c: c, recup: rc }));
          if (x.feasible) pts.push({ capex: x.capex, eta_th: x.eta_th, label: "pinch " + h + "/" + c + " K, " + (rc ? "with" : "no") + " recuperator" });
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
      table(); show(); dpChart();
      if (!rows.some(function (r) { return r.feasible; })) $("warnings").innerHTML = '<p class="warn">No fluid gives a feasible cycle. Raise the source temperature or lower the minimum outlet temperature.</p>';
    } catch (e) { $("warnings").innerHTML = '<p class="warn">' + esc(e.message) + "</p>"; }
  }
  function later() { read(); clearTimeout(timer); timer = setTimeout(run, 250); }
  function setInputs(values) { controls.forEach(function (el) { if (values[el.dataset.input] !== undefined) el.value = values[el.dataset.input]; }); }

  $("controls").addEventListener("input", function () { $("answer").hidden = true; later(); });
  $("reset").addEventListener("click", function () { setInputs(D.defaults); selected = null; $("answer").hidden = true; run(); });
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
    $("print-meta").textContent = new Date().toISOString().slice(0, 10) + ". Source: " + $("source").selectedOptions[0].text + ", " + inputs.t_source + " °C, " + inputs.m_source + " kg/s, minimum outlet " + inputs.t_source_min + " °C. Cooling water " + inputs.t_cool_in + " °C. Pressure drop " + inputs.dp_h + " % / " + inputs.dp_c + " %. Electricity " + inputs.price + " €/MWh, " + inputs.hours + " h per year. Screening estimate with placeholder costs, not a design.";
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
  var COLS = ["case", "fluid", "feasible", "w_net", "eta_th", "t_evap", "p_evap", "apr", "capex", "payback", "npv", "error"];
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

  setInputs(D.defaults);
  run();
})();
