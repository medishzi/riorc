/* Offline port of the rule-based parser and report in backend/riorc/copilot.py */
(function (root) {
  "use strict";
  var E = typeof module !== "undefined" ? require("./engine.js") : root.RIORC, D = E.data;
  var NUM = "(\\d+(?:\\.\\d+)?)";
  var NAMES = { R245fa: "r245fa|245fa", R1233zdE: "1233zd", R1336mzzZ: "1336mzz", R1224ydZ: "1224yd",
    R1234zeZ: "1234ze\\s*\\(?z", R1234zeE: "1234ze(?!\\s*\\(?z)", R134a: "134a", Isopentane: "isopentane|ایزوپنتان",
    nPentane: "n-?pentane|(?<!iso)(?<!cyclo)pentane|نرمال\\s*پنتان", Isobutane: "isobutane|isobutano|ایزوبوتان",
    Cyclopentane: "cyclopentane|ciclopentano|سیکلوپنتان",
    nButane: "n-?butane|(?<!iso)(?<!iso-)(?<!n-)\\bbutane|نرمال\\s*بوتان", cis2Butene: "cis-?2-?butene", trans2Butene: "trans-?2-?butene" };
  var NONFLAM = /non[- ]?flammable|not flammable|non[- ]?infiammabil|غیر\s*قابل\s*اشتعال|غیر\s*اشتعال|اشتعال\s*ناپذیر|\ba1\b/;
  var REPLACE = /replac|alternative|substitut|sostitu|alternativ|جایگزین|به\s*جای|به\s*جا/;
  var NOPFAS = /pfas[- ]?free|no pfas|without pfas|senza pfas|بدون\s*pfas/;

  function parse(question) {
    var q = question.replace(/[۰-۹]/g, function (c) { return c.charCodeAt(0) - 0x06f0; })
      .replace(/[٠-٩]/g, function (c) { return c.charCodeAt(0) - 0x0660; }).replace(/٫/g, ".").toLowerCase();
    var inputs = {}, notes = [];
    function find(rx, s) { return new RegExp(rx).exec(s === undefined ? q : s); }
    function take(key, m) {
      if (!m) return;
      var v = parseFloat(m[1]), lim = D.limits[key];
      if (v >= lim[0] && v <= lim[1]) inputs[key] = v;
      else notes.push(key + "=" + v + " is outside " + lim[0] + "–" + lim[1] + " and was ignored");
    }
    var temp = "(?:°\\s*c|℃|celsius|درجه|gradi|deg(?:rees)?(?:\\s*c)?|\\s?c\\b)";
    var drop = "(?:pressure\\s*drop|δp|delta\\s*p|perdit[ae] di carico|افت\\s*فشار)";
    var m = find(drop + "\\D{0,25}?" + NUM + "\\s*(?:%|٪|percent|درصد)") ||
      find(NUM + "\\s*(?:%|٪|percent|درصد)\\s*(?:of\\s+|di\\s+)?" + drop);
    if (m) { take("dp_h", m); take("dp_c", m); }
    var cool = "(?:cooling|cool(?:ant)? water|condenser water|acqua di raffreddamento|آب\\s*خنک(?:\\s*کن|‌کن|کاری)?)";
    m = find(cool + "\\D{0,25}?" + NUM);
    take("t_cool_in", m);
    var rest = m ? q.slice(0, m.index) + q.slice(m.index + m[0].length) : q;
    take("t_source", find(NUM + "\\s*" + temp, rest));
    take("m_source", find(NUM + "\\s*kg\\s*/\\s*s") || find(NUM + "\\s*کیلوگرم"));
    take("hours", find(NUM + "\\s*(?:h(?:ours)?\\s*(?:/|per)\\s*(?:year|yr|a\\b)|ore\\s*/?\\s*anno|ساعت)"));
    take("price", find(NUM + "\\s*(?:€|eur|یورو)\\s*(?:/|per\\s*|هر\\s*)\\s*(?:mwh|مگاوات)"));
    if (/flue|exhaust|fumi|دود|گاز\s*خروجی/.test(q)) inputs.source = "flue_gas";
    else if (/hot water|acqua calda|آب\s*(?:داغ|گرم)/.test(q)) {
      inputs.source = "hot_water";
      if (inputs.t_source_min === undefined) inputs.t_source_min = Math.min(70, (inputs.t_source || 100) - 20);
    } else if (/thermal oil|olio diatermico|روغن/.test(q)) inputs.source = "thermal_oil";
    if (/recuperat|regenerat|بازیاب/.test(q)) inputs.recup = 0.75;
    if (/open\s*(?:feed|fwh)/.test(q)) inputs.layout = "open_fwh";
    else if (/closed\s*(?:feed|fwh)/.test(q)) inputs.layout = "closed_fwh";
    var named = Object.keys(NAMES).filter(function (k) { return new RegExp(NAMES[k]).test(q); });
    var out = { inputs: inputs, fluids: named, notes: notes, lang: /[\u0600-\u06ff]/.test(question) ? "fa" : "en",
      non_flammable: NONFLAM.test(q), no_pfas: NOPFAS.test(q), replace: null };
    if (REPLACE.test(q) && named.length) out.replace = named.shift();
    return out;
  }

  function answer(question, base) {
    var it = parse(question), inputs = E.clean(Object.assign({}, base, it.inputs));
    var keys = Object.keys(D.fluids), ref = it.replace;
    if (it.non_flammable) keys = keys.filter(function (k) { return D.fluids[k].safety === "A1"; });
    if (it.no_pfas) keys = keys.filter(function (k) { return !D.fluids[k].pfas; });
    if (it.fluids.length) keys = it.fluids;
    if (ref) keys = keys.filter(function (k) { return k !== ref && +D.fluids[k].gwp < Math.max(150, D.fluids[ref].gwp * 0.2); });
    var rows = keys.length ? E.compare(inputs, keys).filter(function (r) { return r.feasible; }) : [];
    var refRow = ref ? E.solve(ref, inputs) : null;
    return { intent: it, inputs: inputs, results: rows, reference: refRow, report: report(it, inputs, rows, refRow) };
  }

  function report(it, p, rows, base) {
    var fa = it.lang === "fa";
    if (!rows.length) {
      if (it.non_flammable && it.no_pfas) return fa ? "هیچ سیال این پایگاه داده هم‌زمان غیرقابل‌اشتعال (A1) و بدون PFAS نیست."
        : "No fluid in this database is both non-flammable (A1) and PFAS-free.";
      return fa ? "با این شرایط سیکل عملی پیدا نشد." : "No feasible cycle was found for these conditions.";
    }
    var b = rows[0], pay = b.payback === null ? "—" : b.payback.toFixed(1), s, eur = "€" + Math.round(b.capex).toLocaleString("en-US");
    var delta = base && base.feasible ? (100 * (b.w_net / base.w_net - 1)) : null;
    var sign = delta === null ? "" : (delta >= 0 ? "+" : "") + delta.toFixed(1) + "%";
    if (fa) {
      s = ["بهترین گزینه " + b.name + " است: توان خالص " + b.w_net.toFixed(0) + " kW، بازده حرارتی " + b.eta_th.toFixed(1) + "%، دمای تبخیر " + b.t_evap.toFixed(0) + "°C، ایمنی " + b.safety + "، GWP=" + b.gwp + ".",
        "شرایط: منبع " + p.t_source + "°C با دبی " + p.m_source + " kg/s، افت فشار " + p.dp_h + "% (گرم) و " + p.dp_c + "% (سرد).",
        "اقتصاد اولیه: سرمایه حدود " + eur + " و بازگشت ساده " + pay + " سال، بر پایه فرض‌های هزینه که باید با قیمت واقعی جایگزین شوند."];
      if (sign) s.push("نسبت به " + base.name + ": توان " + sign + ".");
      if (b.pfas) s.push("توجه: این سیال فلوئوردار است و وضعیت آن در پیشنهاد محدودیت PFAS اتحادیه اروپا باید بررسی شود.");
      if (rows.length > 1) s.push("گزینه بعدی: " + rows[1].name + " با " + rows[1].w_net.toFixed(0) + " kW.");
    } else {
      s = ["Best option: " + b.name + ", " + b.w_net.toFixed(0) + " kW net, " + b.eta_th.toFixed(1) + "% thermal efficiency, evaporating at " + b.t_evap.toFixed(0) + " °C, safety class " + b.safety + ", GWP " + b.gwp + ".",
        "Basis: source " + p.t_source + " °C at " + p.m_source + " kg/s, pressure drop " + p.dp_h + "% hot side and " + p.dp_c + "% cold side.",
        "Screening economics: CAPEX about " + eur + ", simple payback " + pay + " years, using placeholder cost assumptions."];
      if (sign) s.push("Against " + base.name + ": " + sign + " net power.");
      if (b.pfas) s.push("Note: this fluid is fluorinated; check its position under the proposed EU PFAS restriction.");
      if (rows.length > 1) s.push("Runner-up: " + rows[1].name + " at " + rows[1].w_net.toFixed(0) + " kW.");
    }
    return s.join("\n");
  }

  var api = { parse: parse, answer: answer };
  if (typeof module !== "undefined") module.exports = api; else root.RIORC_COPILOT = api;
})(typeof window !== "undefined" ? window : this);
