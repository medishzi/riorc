(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var keys = Object.keys(RIORC.data.fluids).filter(function (k) { return RIORC.data.fluids[k].safety === "A1"; });
  function draw() {
    var t = +$("hero-t").value;
    $("hero-t-out").textContent = t + " °C";
    var best = RIORC.compare({ t_source: t }, keys)[0];
    if (!best.feasible) { $("hero-ts").textContent = best.reason; $("hero-read").innerHTML = ""; return; }
    $("hero-ts").innerHTML = RIORC_CHARTS.ts(RIORC.diagram(best.fluid, best), t);
    $("hero-read").innerHTML = [["Fluid", best.name], ["Net power", best.w_net.toFixed(0) + " kW"], ["Thermal efficiency", best.eta_th.toFixed(1) + " %"]]
      .map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("");
  }
  var timer;
  $("hero-t").addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(draw, 60); });
  draw();
  $("pilot-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target.elements, text = "Company: " + f.company.value + "\nEmail: " + f.email.value + "\nHeat source: " + f.source.value;
    var to = RIORC_CONFIG.contactEmail;
    if (to) {
      location.href = "mailto:" + to + "?subject=" + encodeURIComponent("riORC pilot audit") + "&body=" + encodeURIComponent(text);
      $("pilot-status").textContent = "Your email program should open. Send the message there to complete the request.";
    } else {
      var done = function (ok) { $("pilot-status").textContent = ok ? "Nothing was sent. The request text is copied; paste it into an email to us." : "Nothing was sent. Copy your details into an email to us."; };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); }); else done(false);
    }
  });
})();
