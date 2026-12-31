/* computes the viability map away from the page, one cell at a time */
importScripts("data.js", "engine.js");
self.onmessage = function (e) {
  var m = e.data;
  m.temps.forEach(function (t) {
    m.flows.forEach(function (flow) {
      var best = null;
      m.fluids.forEach(function (key) {
        var r = RIORC.solve(key, Object.assign({}, m.inputs, { t_source: t, m_source: flow }));
        if (r.feasible && (!best || r.npv > best.npv)) best = { fluid: key, name: r.name, w_net: r.w_net, payback: r.payback, npv: r.npv };
      });
      self.postMessage({ t: t, flow: flow, best: best });
    });
  });
};
