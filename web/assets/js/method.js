(function () {
  var D = RIORC.data;
  document.getElementById("val").innerHTML = Object.keys(D.fluids).map(function (k) {
    var f = RIORC.fluid(k), d = D.fluids[k], h = (f.satv(101325)[1] - f.satl(101325)[1]) / 1000;
    return "<tr><td>" + d.name + "</td><td>" + (f.tsat(101325) - 273.15).toFixed(1) + "</td><td>" + d.nbp.toFixed(1) + "</td><td>" + h.toFixed(0) + "</td><td>" + d.hfg + "</td></tr>";
  }).join("");
})();
