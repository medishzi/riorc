/* Small dependency-free SVG charts */
(function (root) {
  "use strict";
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function ticks(lo, hi, n) {
    var span = (hi - lo) || 1, step = Math.pow(10, Math.floor(Math.log10(span / n)));
    [2, 2.5, 2].forEach(function (m) { if (span / step > n) step *= m; });
    var out = [], v = Math.ceil(lo / step) * step;
    for (; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }
  function frame(W, H, x0, x1, y0, y1, xl, yl) {
    var L = 52, R = 14, T = 12, B = 40;
    var X = function (v) { return L + (v - x0) / (x1 - x0 || 1) * (W - L - R); };
    var Y = function (v) { return H - B - (v - y0) / (y1 - y0 || 1) * (H - T - B); };
    var s = "";
    ticks(y0, y1, 5).forEach(function (v) { s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#e4e8f2"/><text x="' + (L - 7) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v + "</text>"; });
    ticks(x0, x1, 6).forEach(function (v) { s += '<text x="' + X(v) + '" y="' + (H - B + 17) + '" text-anchor="middle">' + v + "</text>"; });
    s += '<text x="' + (W - R) + '" y="' + (H - 6) + '" text-anchor="end">' + esc(xl) + '</text><text transform="translate(13 ' + T + ') rotate(-90)" text-anchor="end">' + esc(yl) + "</text>";
    return { X: X, Y: Y, grid: s };
  }
  function svg(W, H, body, label) { return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label) + '" font-size="12" fill="#56607f" font-family="Inter,system-ui,sans-serif">' + body + "</svg>"; }
  function path(pts, X, Y) { return pts.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(""); }

  function ts(d, source) {
    var all = d.dome.l.concat(d.dome.v, d.cycle), xs = all.map(function (p) { return p[0]; }), ys = all.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs) - 0.05, x1 = Math.max.apply(null, xs) + 0.08;
    var y0 = Math.min.apply(null, ys) - 10, y1 = Math.max(Math.max.apply(null, ys), source) + 12;
    var f = frame(560, 380, x0, x1, y0, y1, "entropy s, kJ/(kg·K)", "temperature T, °C");
    var dome = d.dome.l.concat(d.dome.v.slice().reverse());
    var body = f.grid + '<path d="' + path(dome, f.X, f.Y) + '" fill="#eef1f8" stroke="#97a2c0"/>';
    body += '<line x1="52" x2="546" y1="' + f.Y(source) + '" y2="' + f.Y(source) + '" stroke="#c8402a" stroke-dasharray="5 4"/><text x="546" y="' + (f.Y(source) - 5) + '" text-anchor="end" fill="#c8402a">heat source ' + Math.round(source) + " °C</text>";
    /* heating 2-3 in hot colour, condensing 4-1 in cold colour */
    var c = d.cycle, L = d.labels;
    function near(p) { var best = 0; c.forEach(function (q, i) { if (Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(c[best][0] - p[0], c[best][1] - p[1])) best = i; }); return best; }
    var i3 = near(L["3"]), i4 = near(L["4"]);
    body += '<path d="' + path(c.slice(0, i3 + 1), f.X, f.Y) + '" fill="none" stroke="#c8402a" stroke-width="2.6"/>';
    body += '<path d="' + path(c.slice(i3, i4 + 1), f.X, f.Y) + '" fill="none" stroke="#151e4a" stroke-width="2.6"/>';
    body += '<path d="' + path(c.slice(i4), f.X, f.Y) + '" fill="none" stroke="#1d68ad" stroke-width="2.6"/>';
    if (d.bleed) body += '<path d="' + path(d.bleed, f.X, f.Y) + '" fill="none" stroke="#9a6a00" stroke-width="2" stroke-dasharray="5 3"/>';
    [["1", -12, 14], ["2", -12, -5], ["3", 9, -5], ["4", 10, 4]].concat(d.bleed ? [["b", 11, 4]] : []).forEach(function (k) {
      var p = L[k[0]];
      body += '<circle cx="' + f.X(p[0]) + '" cy="' + f.Y(p[1]) + '" r="4" fill="#151e4a"/><text x="' + (f.X(p[0]) + k[1]) + '" y="' + (f.Y(p[1]) + k[2]) + '" fill="#151e4a" font-weight="600" text-anchor="middle">' + k[0] + "</text>";
    });
    return svg(560, 380, body, "Temperature-entropy diagram of the cycle");
  }

  var COLORS = ["#151e4a", "#c8402a", "#1d68ad", "#9a6a00"], DASH = ["", "7 4", "2 3", "10 3 2 3"];
  function lines(series, xl, yl) {
    var pts = [].concat.apply([], series.map(function (s) { return s.points; }));
    if (!pts.length) return "<p>No feasible points.</p>";
    var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
    var lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys), pad = (hi - lo) * 0.08 || 1;
    var f = frame(560, 300, Math.min.apply(null, xs), Math.max.apply(null, xs), lo - pad, hi + pad, xl, yl), body = f.grid;
    series.forEach(function (s, i) { body += '<path d="' + path(s.points, f.X, f.Y) + '" fill="none" stroke="' + COLORS[i] + '" stroke-width="2.2" stroke-dasharray="' + DASH[i] + '"/>'; });
    var legend = series.map(function (s, i) { return '<span style="margin-right:16px;white-space:nowrap"><svg width="28" height="8" style="display:inline;width:28px;height:8px"><line x1="0" x2="28" y1="4" y2="4" stroke="' + COLORS[i] + '" stroke-width="2.5" stroke-dasharray="' + DASH[i] + '"/></svg> ' + esc(s.name) + "</span>"; }).join("");
    return svg(560, 300, body, yl + " against " + xl) + '<div class="note">' + legend + "</div>";
  }

  function pareto(points, front) {
    if (!points.length) return "<p>No feasible designs.</p>";
    var xs = points.map(function (p) { return p.capex / 1000; }), ys = points.map(function (p) { return p.eta_th; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var f = frame(560, 300, x0 - (x1 - x0) * 0.04, x1 + (x1 - x0) * 0.04, y0 - 0.3, y1 + 0.3, "investment, thousand €", "thermal efficiency, %"), body = f.grid;
    points.forEach(function (p) { body += '<circle cx="' + f.X(p.capex / 1000) + '" cy="' + f.Y(p.eta_th) + '" r="3" fill="#aab3ca"><title>' + esc(p.label) + "</title></circle>"; });
    body += '<path d="' + path(front.map(function (p) { return [p.capex / 1000, p.eta_th]; }), f.X, f.Y) + '" fill="none" stroke="#c8402a" stroke-width="2"/>';
    front.forEach(function (p) { body += '<circle cx="' + f.X(p.capex / 1000) + '" cy="' + f.Y(p.eta_th) + '" r="4.5" fill="#c8402a"><title>' + esc(p.label + ": " + p.eta_th.toFixed(2) + " %, €" + Math.round(p.capex)) + "</title></circle>"; });
    return svg(560, 300, body, "Pareto front of efficiency against investment");
  }
  function tq(rows, pinch) {
    var xs = rows.map(function (r) { return r[0]; }), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, rows.map(function (r) { return r[2]; })) - 10, y1 = Math.max.apply(null, rows.map(function (r) { return r[1]; })) + 10;
    var f = frame(560, 380, 0, x1, y0, y1, "heat transferred, kW", "temperature T, °C"), body = f.grid;
    body += '<path d="' + path(rows.map(function (r) { return [r[0], r[1]]; }), f.X, f.Y) + '" fill="none" stroke="#c8402a" stroke-width="2.6"/>';
    body += '<path d="' + path(rows.map(function (r) { return [r[0], r[2]]; }), f.X, f.Y) + '" fill="none" stroke="#151e4a" stroke-width="2.6"/>';
    var m = rows.reduce(function (a, b) { return b[1] - b[2] < a[1] - a[2] ? b : a; });
    body += '<line x1="' + f.X(m[0]) + '" x2="' + f.X(m[0]) + '" y1="' + f.Y(m[1]) + '" y2="' + f.Y(m[2]) + '" stroke="#8a5a00" stroke-width="2" stroke-dasharray="3 3"/>';
    body += '<text x="' + (f.X(m[0]) + 7) + '" y="' + (f.Y((m[1] + m[2]) / 2) + 4) + '" fill="#8a5a00">pinch ' + pinch.toFixed(1) + " K</text>";
    body += '<text x="60" y="24" fill="#c8402a">heat source</text><text x="60" y="42" fill="#151e4a">working fluid</text>';
    return svg(560, 380, body, "Temperature against heat transferred, minimum difference " + pinch.toFixed(1) + " kelvin");
  }

  var PARTS = [["net_power", "Net electric power"], ["exhaust", "Left in the leaving source"], ["evaporator", "Evaporator"], ["condenser", "Condenser and cooling water"],
    ["turbine", "Turbine"], ["feed_heater", "Feed heater"], ["valve", "Drain valve"], ["recuperator", "Recuperator"], ["pumps", "Pumps"], ["generator_motor", "Generator and motors"]];
  function exergy(x) {
    var rows = PARTS.filter(function (p) { return x[p[0]] > 0.05; }).map(function (p) {
      var share = 100 * x[p[0]] / x.source_total;
      return '<tr><th scope="row">' + p[1] + '</th><td><span class="bar ' + (p[0] === "net_power" ? "good" : "") + '" style="width:' + share.toFixed(1) + '%"></span></td><td>' + x[p[0]].toFixed(1) + " kW</td><td>" + share.toFixed(1) + " %</td></tr>";
    }).join("");
    return '<table class="exergy"><caption>Source exergy: ' + x.source_total.toFixed(0) + " kW</caption><tbody>" + rows + "</tbody></table>";
  }
  /* energy-quality flow: where the source exergy ends up */
  function sankey(x) {
    var total = x.source_total;
    var all = PARTS.map(function (p) { return { key: p[0], name: p[1], v: x[p[0]] }; }).filter(function (p) { return p.v > 0.05; });
    var main = all.filter(function (p) { return p.key === "net_power" || p.v >= 0.025 * total; }).sort(function (a, b) { return (b.key === "net_power") - (a.key === "net_power") || b.v - a.v; });
    var rest = all.filter(function (p) { return main.indexOf(p) < 0; }).reduce(function (s, p) { return s + p.v; }, 0);
    if (rest > 0.05) main.push({ key: "other", name: "Other losses", v: rest });
    var W = 720, H = 360, gap = 16, scale = (H - 20 - gap * (main.length - 1)) / total, yl = 10 + gap * (main.length - 1) / 2, y = 10, body = "";
    main.forEach(function (p) {
      var h = p.v * scale, color = p.key === "net_power" ? "#1c6b47" : p.key === "exhaust" ? "#c8402a" : "#8a93b3";
      var y0 = yl, y1 = y, x0 = 130, x1 = 430, mx = (x0 + x1) / 2;
      body += '<path d="M' + x0 + " " + y0 + "C" + mx + " " + y0 + " " + mx + " " + y1 + " " + x1 + " " + y1 + "L" + x1 + " " + (y1 + h) + "C" + mx + " " + (y1 + h) + " " + mx + " " + (y0 + h) + " " + x0 + " " + (y0 + h) + 'Z" fill="' + color + '" opacity=".42"/>';
      body += '<rect x="' + x1 + '" y="' + y1 + '" width="10" height="' + Math.max(h, 1.5) + '" fill="' + color + '"/>';
      body += '<text x="' + (x1 + 18) + '" y="' + (y1 + h / 2 + 4) + '" fill="#151e4a">' + p.name + ", " + p.v.toFixed(0) + " kW (" + (100 * p.v / total).toFixed(0) + " %)</text>";
      yl += h; y += h + gap;
    });
    body += '<rect x="120" y="' + (10 + gap * (main.length - 1) / 2) + '" width="10" height="' + total * scale + '" fill="#151e4a"/>';
    body += '<text x="112" y="' + (H / 2 - 4) + '" text-anchor="end" fill="#151e4a" font-weight="600">Heat source</text><text x="112" y="' + (H / 2 + 13) + '" text-anchor="end">' + total.toFixed(0) + " kW exergy</text>";
    return svg(W, H, body, "Flow of source exergy: " + main.map(function (p) { return p.name + " " + p.v.toFixed(0) + " kW"; }).join(", "));
  }
  root.RIORC_CHARTS = { ts: ts, lines: lines, pareto: pareto, tq: tq, exergy: exergy, sankey: sankey, esc: esc };
})(window);
