"""Turns a plain-language question (English, Italian, Persian) into model inputs, then reports on the results.

The parser is rule based and works offline. If ANTHROPIC_API_KEY is set, an LLM rewrites the
report; it never changes the numbers, which always come from the cycle model.
"""
import json, os, re, urllib.request

from .cycle import compare, clean, LIMITS
from .properties import FLUIDS

DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩٫", "01234567890123456789.")
NUM = r"(\d+(?:\.\d+)?)"
NAMES = {"R245fa": "r245fa|245fa", "R1233zdE": "1233zd", "R1336mzzZ": "1336mzz", "R1224ydZ": "1224yd",
         "R1234zeZ": r"1234ze\s*\(?z", "R1234zeE": r"1234ze(?!\s*\(?z)", "R134a": "134a", "Isopentane": "isopentane|ایزوپنتان",
         "nPentane": r"n-?pentane|(?<!iso)(?<!cyclo)pentane|نرمال\s*پنتان", "Isobutane": "isobutane|isobutano|ایزوبوتان",
         "Cyclopentane": "cyclopentane|ciclopentano|سیکلوپنتان",
         "nButane": r"n-?butane|(?<!iso)(?<!iso-)(?<!n-)\bbutane|نرمال\s*بوتان", "cis2Butene": "cis-?2-?butene",
         "trans2Butene": "trans-?2-?butene"}
NONFLAM = r"non[- ]?flammable|not flammable|non[- ]?infiammabil|غیر\s*قابل\s*اشتعال|غیر\s*اشتعال|اشتعال\s*ناپذیر|\ba1\b"
REPLACE = r"replac|alternative|substitut|sostitu|alternativ|جایگزین|به\s*جای|به\s*جا"
NOPFAS = r"pfas[- ]?free|no pfas|without pfas|senza pfas|بدون\s*pfas"


def parse(question):
    q = question.translate(DIGITS).lower()
    inputs, notes = {}, []

    def take(key, match):
        if not match:
            return
        v = float(match.group(1))
        lo, hi = LIMITS[key]
        if lo <= v <= hi:
            inputs[key] = v
        else:
            notes.append(f"{key}={v:g} is outside {lo}–{hi} and was ignored")

    temp = r"(?:°\s*c|℃|celsius|درجه|gradi|deg(?:rees)?(?:\s*c)?|\s?c\b)"
    drop = r"(?:pressure\s*drop|Δp|delta\s*p|perdit[ae] di carico|افت\s*فشار)"
    m = re.search(drop + r"\D{0,25}?" + NUM + r"\s*(?:%|٪|percent|درصد)", q) or \
        re.search(NUM + r"\s*(?:%|٪|percent|درصد)\s*(?:of\s+|di\s+)?" + drop, q)
    if m:
        for key in ("dp_h", "dp_c"):
            take(key, m)
    cool = r"(?:cooling|cool(?:ant)? water|condenser water|acqua di raffreddamento|آب\s*خنک(?:\s*کن|‌کن|کاری)?)"
    m = re.search(cool + r"\D{0,25}?" + NUM, q)
    take("t_cool_in", m)
    rest = q[:m.start()] + q[m.end():] if m else q
    take("t_source", re.search(NUM + r"\s*" + temp, rest))
    take("m_source", re.search(NUM + r"\s*kg\s*/\s*s", q) or re.search(NUM + r"\s*کیلوگرم", q))
    take("hours", re.search(NUM + r"\s*(?:h(?:ours)?\s*(?:/|per)\s*(?:year|yr|a\b)|ore\s*/?\s*anno|ساعت)", q))
    take("price", re.search(NUM + r"\s*(?:€|eur|یورو)\s*(?:/|per\s*|هر\s*)\s*(?:mwh|مگاوات)", q))
    if re.search(r"flue|exhaust|fumi|دود|گاز\s*خروجی", q):
        inputs["source"] = "flue_gas"
    elif re.search(r"hot water|acqua calda|آب\s*(?:داغ|گرم)", q):
        inputs["source"] = "hot_water"
        inputs.setdefault("t_source_min", min(70.0, inputs.get("t_source", 100) - 20))
    elif re.search(r"thermal oil|olio diatermico|روغن", q):
        inputs["source"] = "thermal_oil"
    if re.search(r"recuperat|regenerat|بازیاب", q):
        inputs["recup"] = 0.75
    if re.search(r"open\s*(?:feed|fwh)", q):
        inputs["layout"] = "open_fwh"
    elif re.search(r"closed\s*(?:feed|fwh)", q):
        inputs["layout"] = "closed_fwh"

    named = [k for k, rx in NAMES.items() if re.search(rx, q)]
    flags = {"non_flammable": bool(re.search(NONFLAM, q)), "no_pfas": bool(re.search(NOPFAS, q)),
             "replace": None}
    if re.search(REPLACE, q) and named:
        flags["replace"] = named[0]
        named = named[1:]
    lang = "fa" if re.search(r"[\u0600-\u06ff]", question) else "en"
    return {"inputs": inputs, "fluids": named, "notes": notes, "lang": lang, **flags}


def answer(question, backend="auto"):
    intent = parse(question)
    inputs = clean(intent["inputs"])
    keys = list(FLUIDS)
    ref = intent["replace"]
    if intent["non_flammable"]:
        keys = [k for k in keys if FLUIDS[k]["safety"] == "A1"]
    if intent["no_pfas"]:
        keys = [k for k in keys if not FLUIDS[k]["pfas"]]
    if intent["fluids"]:
        keys = intent["fluids"]
    if ref:
        keys = [k for k in keys if k != ref and float(FLUIDS[k]["gwp"]) < max(150, FLUIDS[ref]["gwp"] * 0.2)]
    rows = [r for r in compare(inputs, keys, backend) if r["feasible"]] if keys else []
    base = compare(inputs, [ref], backend)[0] if ref else None
    out = {"intent": intent, "inputs": inputs, "results": rows, "reference": base}
    out["report"] = report(intent, inputs, rows, base)
    out["report_source"] = "template"
    if os.environ.get("ANTHROPIC_API_KEY") and rows:
        try:
            out["report"] = polish(question, out["report"])
            out["report_source"] = "llm"
        except Exception as exc:  # the template report is always a valid answer
            out["llm_error"] = str(exc)
    return out


def report(intent, p, rows, base):
    fa = intent["lang"] == "fa"
    if not rows:
        if intent["non_flammable"] and intent["no_pfas"]:
            return ("هیچ سیال این پایگاه داده هم‌زمان غیرقابل‌اشتعال (A1) و بدون PFAS نیست." if fa
                    else "No fluid in this database is both non-flammable (A1) and PFAS-free.")
        return ("با این شرایط سیکل عملی پیدا نشد." if fa else "No feasible cycle was found for these conditions.")
    b = rows[0]
    pay = "—" if b["payback"] is None else f"{b['payback']:.1f}"
    if fa:
        s = [f"بهترین گزینه {b['name']} است: توان خالص {b['w_net']:.0f} kW، بازده حرارتی {b['eta_th']:.1f}%، "
             f"دمای تبخیر {b['t_evap']:.0f}°C، ایمنی {b['safety']}، GWP={b['gwp']}.",
             f"شرایط: منبع {p['t_source']:g}°C با دبی {p['m_source']:g} kg/s، افت فشار {p['dp_h']:g}% (گرم) و {p['dp_c']:g}% (سرد).",
             f"اقتصاد اولیه: سرمایه حدود €{b['capex']:,.0f} و بازگشت ساده {pay} سال، بر پایه فرض‌های هزینه که باید با قیمت واقعی جایگزین شوند."]
        if base and base["feasible"]:
            s.append(f"نسبت به {base['name']}: توان {100 * (b['w_net'] / base['w_net'] - 1):+.1f}%.")
        if b["pfas"]:
            s.append("توجه: این سیال فلوئوردار است و وضعیت آن در پیشنهاد محدودیت PFAS اتحادیه اروپا باید بررسی شود.")
        if len(rows) > 1:
            s.append(f"گزینه بعدی: {rows[1]['name']} با {rows[1]['w_net']:.0f} kW.")
    else:
        s = [f"Best option: {b['name']}, {b['w_net']:.0f} kW net, {b['eta_th']:.1f}% thermal efficiency, "
             f"evaporating at {b['t_evap']:.0f} °C, safety class {b['safety']}, GWP {b['gwp']}.",
             f"Basis: source {p['t_source']:g} °C at {p['m_source']:g} kg/s, pressure drop {p['dp_h']:g}% hot side and {p['dp_c']:g}% cold side.",
             f"Screening economics: CAPEX about €{b['capex']:,.0f}, simple payback {pay} years, using placeholder cost assumptions."]
        if base and base["feasible"]:
            s.append(f"Against {base['name']}: {100 * (b['w_net'] / base['w_net'] - 1):+.1f}% net power.")
        if b["pfas"]:
            s.append("Note: this fluid is fluorinated; check its position under the proposed EU PFAS restriction.")
        if len(rows) > 1:
            s.append(f"Runner-up: {rows[1]['name']} at {rows[1]['w_net']:.0f} kW.")
    return "\n".join(s)


def polish(question, draft):
    body = json.dumps({
        "model": os.environ.get("RIORC_LLM_MODEL", "claude-haiku-5-5"), "max_tokens": 700,
        "system": "You edit engineering screening notes. Answer in the language of the question. "
                  "Keep every number and caveat exactly; add no new figures or claims.",
        "messages": [{"role": "user", "content": f"Question:\n{question}\n\nDraft:\n{draft}"}]}).encode()
    req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=body, headers={
        "content-type": "application/json", "anthropic-version": "2023-06-01",
        "x-api-key": os.environ["ANTHROPIC_API_KEY"]})
    with urllib.request.urlopen(req, timeout=30) as res:
        return "".join(c.get("text", "") for c in json.load(res)["content"])
