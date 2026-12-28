"""Fast estimate of net power and efficiency from data/surrogate.json (see ml/train_surrogate.py).

Valid only inside the trained input ranges, with every other input at its default and a
minimum source outlet of 70 °C. It does not judge feasibility; confirm with the physics model.
"""
import json, math
from functools import lru_cache
from pathlib import Path

PATH = Path(__file__).resolve().parents[2] / "data" / "surrogate.json"
DEFAULT = {"t_source": 150, "m_source": 8, "t_cool_in": 20, "dp_h": 2, "dp_c": 2}


@lru_cache(maxsize=1)
def load():
    return json.loads(PATH.read_text())


def predict(fluid, inputs=None):
    model = load()
    if fluid not in model["fluids"]:
        raise ValueError(f"unknown fluid: {fluid}")
    inputs = inputs or {}
    extra = sorted(set(inputs) - set(model["features"]))
    if extra:
        raise ValueError("the quick estimate does not accept: " + ", ".join(extra))
    values, x = {}, []
    for name, (lo, hi) in zip(model["features"], model["range"]):
        v = float(inputs.get(name, DEFAULT[name]))
        if not lo <= v <= hi:
            raise ValueError(f"{name} must be between {lo} and {hi} for the quick estimate")
        values[name] = v
        x.append((v - lo) / (hi - lo) * 2 - 1)
    net = model["fluids"][fluid]
    for i, (w, b) in enumerate(zip(net["w"], net["b"])):
        x = [sum(x[r] * w[r][c] for r in range(len(x))) + b[c] for c in range(len(b))]
        if i < len(net["w"]) - 1:
            x = [math.tanh(v) for v in x]
    y = [v * s + m for v, s, m in zip(x, net["sd"], net["mu"])]
    return {"fluid": fluid, "w_net": y[0] * values["m_source"], "eta_th": y[1],
            "typical_error": net["metrics"], "method": "surrogate"}
