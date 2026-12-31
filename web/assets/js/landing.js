(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); }, layout = "open_fwh", objective = "power", timer;
  var IT = document.documentElement.lang === "it";
  function tr(en, it) { return IT ? it : en; }
  var locale = IT ? "it-IT" : "en-US";
  function cards(id, rows) { $(id).innerHTML = rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join(""); }
  function draw() {
    var t = +$("hero-t").value;
    $("hero-t-out").textContent = t + " °C";
    var r = RIORC.solve("R1233zdE", { t_source: t, layout: layout, objective: objective });
    if (!r.feasible) { $("hero-pfd").textContent = tr(r.reason, "Nessun ciclo fattibile a questa temperatura."); $("hero-read").innerHTML = ""; return; }
    $("hero-pfd").innerHTML = RIORC_PFD(r, t);
    cards("hero-read", [[tr("Net power", "Potenza netta"), r.w_net.toFixed(0) + " kW"], [tr("Thermal efficiency", "Rendimento termico"), r.eta_th.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " %"], ["Pinch", r.pinch_min.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " K"], [tr("Condensing", "Condensazione"), r.t_cond.toFixed(0) + " °C"]]);
  }
  function impact() {
    var f = +$("i-f").value;
    try {
      var p = { t_source: $("i-t").value, m_source: $("i-m").value, hours: $("i-h").value };
      if (!(f >= 0 && f <= 1.2)) throw new Error("emission factor must be between 0 and 1.2");
      var r = RIORC.compare(p, ["R1233zdE", "R1336mzzZ", "R1224ydZ"])[0];
      if (!r.feasible) throw new Error(r.reason);
      cards("impact-out", [[tr("Electricity per year", "Elettricità all'anno"), Math.round(r.mwh).toLocaleString(locale) + " MWh"], [tr("CO₂ avoided per year", "CO₂ evitata all'anno"), Math.round(r.mwh * f).toLocaleString(locale) + " t"], [tr("Net power", "Potenza netta"), r.w_net.toFixed(0) + " kW"], [tr("Best A1 fluid", "Miglior fluido A1"), r.name]]);
    } catch (e) { $("impact-out").innerHTML = "<div><dt>" + tr("Check the inputs", "Controlla i dati") + "</dt><dd style=\"font-size:1rem\">" + String(tr(e.message, "Valori fuori intervallo o nessun ciclo fattibile.")).replace(/</g, "&lt;") + "</dd></div>"; }
  }
  function later(fn) { return function () { clearTimeout(timer); timer = setTimeout(fn, 120); }; }
  $("hero-t").addEventListener("input", later(draw));
  $("hero-layout").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    layout = b.dataset.v;
    Array.prototype.forEach.call(this.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    draw();
  });
  $("impact-form").addEventListener("input", later(impact));
  $("impact-form").addEventListener("submit", function (e) { e.preventDefault(); });
  $("hero-objective").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    objective = b.dataset.v;
    Array.prototype.forEach.call(this.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    draw();
  });
  draw(); impact();
  $("pilot-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target.elements, text = tr("Company: ", "Azienda: ") + f.company.value + "\nEmail: " + f.email.value + tr("\nHeat source: ", "\nSorgente di calore: ") + f.source.value;
    var to = RIORC_CONFIG.contactEmail;
    if (to) {
      location.href = "mailto:" + to + "?subject=" + encodeURIComponent("riORC pilot audit") + "&body=" + encodeURIComponent(text);
      $("pilot-status").textContent = tr("Your email program should open. Send the message there to complete the request.", "Si aprirà il tuo programma di posta. Invia il messaggio per completare la richiesta.");
    } else {
      var done = function (ok) { $("pilot-status").textContent = ok ? tr("Nothing was sent. The request text is copied; paste it into an email to us.", "Non è stato inviato nulla. Il testo è copiato: incollalo in un'email.") : tr("Nothing was sent. Copy your details into an email to us.", "Non è stato inviato nulla. Copia i tuoi dati in un'email."); };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); }); else done(false);
    }
  });
})();
