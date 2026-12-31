/* Live process flow diagram: the plant schematic, labelled with the solved state points */
(function (root) {
  "use strict";
  function f(v, d) { return v === null || v === undefined ? "" : v.toFixed(d || 0); }
  function draw(r, sourceT) {
    var lay = r.layout, t = r.temps, s = "";
    var it = typeof document !== "undefined" && document.documentElement.lang === "it";
    var W = it ? { pump: "pompa", cond_pump: "pompa condensato", feed_pump: "pompa alimento", heater: "rigeneratore", valve: "valvola di scarico", bleed: "spillamento ",
      evap: "evaporatore", turbine: "turbina", condenser: "condensatore", source: "sorgente", out: "al camino / ritorno", net: "elettrici netti", water: "acqua di raffreddamento", alt: "Schema di processo, potenza netta " }
      : { pump: "pump", cond_pump: "condensate pump", feed_pump: "feed pump", heater: "feed heater", valve: "drain valve", bleed: "bleed ",
      evap: "evaporator", turbine: "turbine", condenser: "condenser", source: "heat source", out: "to stack / return", net: "net electric", water: "cooling water", alt: "Process diagram, net power " };
    function line(d, cls) { s += '<path class="pipe ' + cls + '" d="' + d + '"/><path class="flow" d="' + d + '"/>'; }
    function box(x, y, w, h, name) { s += '<rect class="unit" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="4"/><text class="name" x="' + (x + w / 2) + '" y="' + (y + h / 2 + 4) + '" text-anchor="middle">' + name + "</text>"; }
    function pump(x, y, name) { s += '<circle class="unit" cx="' + x + '" cy="' + y + '" r="17"/><path class="mark" d="M' + (x - 17) + " " + y + "L" + (x + 8) + " " + (y - 14) + "M" + (x - 17) + " " + y + "L" + (x + 8) + " " + (y + 14) + '"/><text class="name" x="' + x + '" y="' + (y + 34) + '" text-anchor="middle">' + name + "</text>"; }
    function tag(x, y, a, b, anchor) { s += '<g text-anchor="' + (anchor || "start") + '"><text class="val" x="' + x + '" y="' + y + '">' + a + "</text>" + (b ? '<text class="sub" x="' + x + '" y="' + (y + 16) + '">' + b + "</text>" : "") + "</g>"; }

    /* working-fluid loop: evaporator (left), turbine (top right), condenser (right), pumps (bottom) */
    line("M150 120V56H410", "hot");                                   /* 3: vapour to turbine */
    line("M500 112V190H640V232", "cold");                             /* 4: turbine exhaust to condenser */
    if (lay === "simple") {
      line("M640 292V340H437", "cold"); line("M403 340H150V250", "warm");
      pump(420, 340, W.pump);
    } else {
      line("M640 292V340H567", "cold");
      line("M533 340H" + (lay === "open_fwh" ? "400" : "357"), "warm");
      pump(550, 340, lay === "open_fwh" ? W.cond_pump : W.pump);
      box(290, 312, 110, 56, W.heater);
      line("M455 84V272H345V312", "bleed");
      if (lay === "open_fwh") { line("M290 340H237", "warm"); line("M203 340H150V250", "warm"); pump(220, 340, W.feed_pump); }
      else { line("M290 340H150V250", "warm"); line("M345 368V398H640V292", "drain"); s += '<path class="unit" d="M486 388l12 10-12 10zM510 388l-12 10 12 10z"/><text class="sub" x="498" y="424" text-anchor="middle">' + W.valve + '</text>'; }
      tag(it ? 325 : 355, 246, W.bleed + f(100 * r.bleed_fraction, 1) + " %", f(r.t_bleed) + " °C, " + f(r.p_bleed, 1) + " bar");
    }
    box(100, 120, 100, 130, W.evap);
    s += '<path class="unit turbine" d="M410 40L500 22V112L410 94Z"/><text class="name" x="455" y="72" text-anchor="middle">' + W.turbine + '</text>';
    s += '<path class="shaft" d="M500 67H548"/><circle class="unit" cx="574" cy="67" r="26"/><text class="name" x="574" y="72" text-anchor="middle">G</text>';
    box(590, 232, 100, 60, W.condenser);
    /* heat source and cooling water */
    line("M24 144H100", "source"); line("M100 226H24", "source");
    line("M754 278H690", "cool"); line("M690 246H754", "cool");

    tag(24, 112, f(sourceT) + " °C", W.source); tag(24, 250, f(r.t_source_out) + " °C", W.out);
    tag(160, 30, f(t.T3) + " °C, " + f(r.p_evap, 1) + " bar", f(r.m_wf, 2) + " kg/s " + r.name);
    tag(610, 62, f(r.w_net, 0) + " kW", W.net);
    tag(652, 182, f(t.T4) + " °C", f(r.p_cond, 1) + " bar");
    tag(754, 316, it ? "acqua di" : W.water, it ? "raffreddamento" : "", "end");
    tag(208, 292, f(t.T2r) + " °C", "");
    return '<svg class="pfd" viewBox="0 0 780 430" role="img" aria-label="' + W.alt + f(r.w_net) + ' kW">' + s + "</svg>";
  }
  root.RIORC_PFD = draw;
})(window);
