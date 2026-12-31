/* Viability map: for which heat sources does a plant pay back? */
(function (root) {
  "use strict";
  var TEMPS = [100, 120, 140, 160, 180, 200, 220, 240, 260, 280], FLOWS = [30, 20, 12, 8, 6, 4, 2, 1];

  function init(api) {
    var $ = function (id) { return document.getElementById(id); }, D = RIORC.data, worker = null, cells = {}, done = 0;
    function num(v, d) { return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }
    function value(c, metric) { return metric === "payback" ? c.payback : metric === "npv" ? c.npv / 1000 : c.w_net; }

    function draw() {
      var metric = $("map-metric").value, target = +$("map-target").value;
      var list = Object.keys(cells).map(function (k) { return cells[k]; }).filter(function (c) { return c.best; });
      var vals = list.map(function (c) { return value(c.best, metric); }).filter(function (v) { return v !== null; });
      var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
      var html = '<table class="heat"><caption>Flow of heat source, kg/s (rows), against its temperature, °C (columns)</caption><thead><tr><th scope="col">kg/s</th>' + TEMPS.map(function (t) { return '<th scope="col">' + t + "</th>"; }).join("") + "</tr></thead><tbody>";
      FLOWS.forEach(function (flow) {
        html += '<tr><th scope="row">' + flow + "</th>" + TEMPS.map(function (t) {
          var c = cells[t + "|" + flow];
          if (!c) return "<td></td>";
          var b = c.best;
          if (!b) return '<td class="none" title="no feasible design">none</td>';
          var v = value(b, metric);
          /* darker is better: short payback, high power, high value */
          var share = v === null ? 0 : (v - lo) / (hi - lo || 1);
          if (metric === "payback" && v !== null) share = 1 - share;
          var ok = b.payback !== null && b.payback <= target;
          var label = t + " °C, " + flow + " kg/s: " + b.name + ", " + num(b.w_net, 0) + " kW, " + (b.payback === null ? "never pays back" : "payback " + num(b.payback, 1) + " years");
          return '<td><button type="button" class="' + (ok ? "ok " : "") + (share > 0.45 ? "dark" : "") + '" style="background:rgba(21,30,74,' + (0.06 + 0.9 * share).toFixed(2) + ')" data-t="' + t + '" data-flow="' + flow + '" data-fluid="' + b.fluid + '" title="' + api.esc(label) + '" aria-label="' + api.esc(label) + '">' + (v === null ? "never" : num(v, metric === "payback" ? 1 : 0)) + "</button></td>";
        }).join("") + "</tr>";
      });
      $("map-out").innerHTML = vals.length || done ? html + "</tbody></table>" : "";
      var good = list.filter(function (c) { return c.best.payback !== null && c.best.payback <= target; }).sort(function (a, b) { return a.best.w_net - b.best.w_net; });
      if (done < TEMPS.length * FLOWS.length) { $("map-summary").textContent = ""; return; }
      $("map-summary").textContent = good.length
        ? good.length + " of " + done + " conditions pay back within " + target + " years. The smallest plant that does is " + num(good[0].best.w_net, 0) + " kW: " + good[0].t + " °C at " + good[0].flow + " kg/s with " + good[0].best.name + "."
        : "None of the " + done + " conditions pays back within " + target + " years at these cost and price assumptions.";
    }

    function stop(message) {
      if (worker) worker.terminate();
      worker = null;
      $("map-stop").hidden = true; $("map-run").disabled = false;
      if (message !== undefined) $("map-status").textContent = message;
    }

    function start() {
      stop("");
      var mode = $("map-fluids").value, inputs = api.inputs();
      var fluids = mode === "current" ? [api.selected()] : Object.keys(D.fluids).filter(function (k) { return mode === "all" || /^[AB]1$/.test(D.fluids[k].safety); });
      cells = {}; done = 0;
      var total = TEMPS.length * FLOWS.length;
      try { worker = new Worker("assets/js/map-worker.js"); } catch (e) { stop("The map needs the site to be served over http, not opened as a file."); return; }
      $("map-stop").hidden = false; $("map-run").disabled = true;
      worker.onmessage = function (e) {
        cells[e.data.t + "|" + e.data.flow] = e.data; done++;
        $("map-status").textContent = "Designed " + done + " of " + total + " cases.";
        if (done % 8 === 0 || done === total) draw();
        if (done === total) stop(mode === "current" ? "Fluid: " + D.fluids[fluids[0]].name + "." : "Each cell shows the fluid with the highest net present value.");
      };
      worker.onerror = function () { stop("The map could not be calculated in this browser."); };
      worker.postMessage({ inputs: inputs, fluids: fluids, temps: TEMPS, flows: FLOWS });
    }

    $("map-run").addEventListener("click", start);
    $("map-stop").addEventListener("click", function () { stop("Stopped."); });
    $("map-metric").addEventListener("change", draw);
    $("map-target").addEventListener("input", draw);
    $("map-out").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-t]");
      if (b) api.open({ t_source: +b.dataset.t, m_source: +b.dataset.flow }, b.dataset.fluid);
    });
    return {
      /* inputs other than temperature and flow changed: the map no longer applies */
      stale: function (inputs) {
        if (!done && !worker) return;
        var strip = function (p) { var q = Object.assign({}, p); delete q.t_source; delete q.m_source; return JSON.stringify(q); };
        if (this.key === strip(inputs)) return;
        if (this.key !== undefined) { stop("Inputs changed. Draw the map again."); cells = {}; done = 0; $("map-out").innerHTML = $("map-summary").textContent = ""; }
      },
      remember: function (inputs) { var q = Object.assign({}, inputs); delete q.t_source; delete q.m_source; this.key = JSON.stringify(q); }
    };
  }
  root.RIORC_MAP = { init: init };
})(window);
