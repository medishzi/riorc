"""Request handling as plain functions, so it can be tested without a web framework."""
import csv, io

from .cycle import solve, compare, DEFAULTS, LIMITS, SOURCES
from .properties import FLUIDS
from .copilot import answer
from . import surrogate

MAX_CSV_ROWS = 200


def meta():
    return {"fluids": FLUIDS, "sources": SOURCES, "defaults": DEFAULTS, "limits": LIMITS}


def calculate(payload):
    return solve(payload.get("fluid", "R245fa"), payload.get("inputs") or {}, payload.get("backend", "auto"))


def rank(payload):
    return compare(payload.get("inputs") or {}, payload.get("fluids"), payload.get("backend", "auto"))


def quick(payload):
    """Millisecond estimate from the surrogate, for bulk screening. Confirm with calculate()."""
    return surrogate.predict(payload.get("fluid", "R245fa"), payload.get("inputs") or {})


def ask(payload):
    q = str(payload.get("question", "")).strip()
    if not 3 <= len(q) <= 1000:
        raise ValueError("question must be 3 to 1000 characters")
    return answer(q, payload.get("backend", "auto"))


def batch(text, backend="auto"):
    """CSV in (columns: case, fluid, plus any model input), CSV out."""
    rows = list(csv.DictReader(io.StringIO(text.lstrip("\ufeff"))))
    if not rows or len(rows) > MAX_CSV_ROWS:
        raise ValueError(f"CSV needs 1 to {MAX_CSV_ROWS} data rows")
    cols = ["case", "fluid", "layout", "feasible", "bleed_fraction", "pinch_min", "w_net", "eta_th", "t_evap", "p_evap", "apr", "capex", "payback", "npv", "error"]
    out = io.StringIO()
    w = csv.DictWriter(out, cols, extrasaction="ignore")
    w.writeheader()
    for i, row in enumerate(rows, 1):
        name = row.get("case") or str(i)
        if name[:1] in "=+-@":  # stop spreadsheet formula injection
            name = "'" + name
        fluid = (row.get("fluid") or "R245fa").strip()
        try:
            inputs = {k: v.strip() for k, v in row.items() if k in DEFAULTS and v and v.strip()}
            res = solve(fluid, inputs, backend)
            w.writerow({"case": name, "error": res.get("reason", ""),
                        **{k: (round(v, 3) if isinstance(v, float) else v) for k, v in res.items() if k != "name"},
                        "fluid": fluid})
        except ValueError as exc:
            w.writerow({"case": name, "fluid": fluid if fluid in FLUIDS else "?", "feasible": False, "error": str(exc)})
    return out.getvalue()
