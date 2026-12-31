"""A year of operation at part load, and the uncertainty of the economics.

Off-design is quasi-steady with the plant fixed at its design point:
  * the turbine swallows mass flow in proportion to inlet pressure / sqrt(inlet temperature);
  * evaporating pressure slides down until the heat available produces exactly that flow;
  * above the design point the plant is held at design flow and the spare heat is bypassed;
  * a feed heater that cannot work at part load is bypassed;
  * turbine efficiency falls as eta_design * (1 - derate * (1 - load)^2);
  * below min_load the unit is stopped.
Pinch and relative pressure drops keep their design values (conservative for pinch).
"""
import math
from . import cycle
from .cycle import clean, evaluate, optimise, states
from .properties import fluid

MAX_BINS = 200


def bins(profile):
    """Group similar rows so that hourly data stays fast. Rows: hours, t_source, m_source, t_cool_in."""
    out = {}
    for row in profile:
        h, t, m, tc = (float(row[k]) for k in ("hours", "t_source", "m_source", "t_cool_in"))
        if not all(map(math.isfinite, (h, t, m, tc))) or h < 0 or m < 0 or not -10 <= tc <= 45 or not 0 <= t <= 600:
            raise ValueError("profile values out of range")
        key = (math.floor(t / 2 + 0.5) * 2, math.floor(m * 4 + 0.5) / 4, math.floor(tc / 2 + 0.5) * 2)
        b = out.setdefault(key, [0.0, 0.0, 0.0, 0.0])
        b[0] += h
        b[1] += h * t
        b[2] += h * m
        b[3] += h * tc
    if sum(b[0] for b in out.values()) > 8784:
        raise ValueError("the profile has more hours than a year")
    if len(out) > MAX_BINS:
        raise ValueError(f"the profile has more than {MAX_BINS} different operating points")
    return [{"hours": h, "t_source": t / h, "m_source": m / h, "t_cool_in": tc / h} for h, t, m, tc in out.values() if h > 0]


def operating_point(f, p, design, row, derate, min_load):
    """Net power [kW] and load of the fixed plant under one set of conditions."""
    off = {"w_net": 0.0, "load": 0.0}
    q = dict(p, t_source=row["t_source"], m_source=row["m_source"], t_cool_in=row["t_cool_in"])
    md, p3d, T3d = design["m"], design["p3"], design["T3"]
    beta = design["beta"]
    lo = q["t_cool_in"] + 273.15 + q["dt_cool"] + q["pinch_c"] + 8
    hi = min(design["Te"], q["t_source"] + 273.15 - q["pinch_h"] - q["superheat"])
    if q["m_source"] <= 0 or hi <= lo:
        return off

    bypass = dict(q, layout="simple", recup=0.0)

    def setting(Te):
        # a feed heater that cannot work at these conditions is bypassed
        return bypass if q["layout"] != "simple" and states(f, q, Te, beta) is None else q

    def flows(Te):
        s = setting(Te)
        st = states(f, s, Te, beta)
        if st is None:
            return None
        swallow = md * (st["p3"] / p3d) * math.sqrt(T3d / st["T3"])
        scaled = evaluate(f, s, Te, beta)
        return (scaled["m"] if scaled else 0.0), swallow

    top = flows(hi)
    if top is not None and top[0] >= top[1]:
        Te = hi
    else:
        bottom = flows(lo)
        if bottom is None or bottom[0] < bottom[1]:
            return off
        a, b = lo, hi
        for _ in range(24):
            mid = (a + b) / 2
            v = flows(mid)
            if v is not None and v[0] >= v[1]:
                a = mid
            else:
                b = mid
        Te = a
    heat, swallow = flows(Te)
    load = min(heat, swallow, md) / md
    if load < min_load:
        return off
    st = evaluate(f, dict(setting(Te), eta_t=p["eta_t"] * (1 - derate * (1 - load) ** 2)), Te, beta)
    if st is None:
        return off
    m = min(st["m"], swallow, md)
    return {"w_net": m * (st["wt"] * p["eta_g"] - st["wp"] / 0.95) / 1000, "load": m / md}


# screening windows: (power range kW, largest volume ratio per stage)
EXPANDERS = {"scroll": ((0, 20), 4.0), "screw": ((20, 1000), 5.0), "radial_turbine": ((50, 3000), 9.0)}


def expander(key, inputs=None, backend="pr"):
    """Volume flows, volume ratio and size parameter of the design turbine, and which machines suit them."""
    p = clean(inputs)
    f = fluid(key, "pr")
    d = optimise(f, p)
    if d is None:
        return {"feasible": False}
    rho = lambda T, P: f.M * P / (f._z(T, P, False)[0] * 8.314462618 * T)
    out_flow = d["m"] * (1 - d["y"])
    v_in = d["m"] / rho(d["T3"], d["p3"])
    v_out = out_flow / rho(d["T4"], d["p4"])
    h_s, _s, T_s, _wet = cycle._expand(f, dict(p, eta_t=1.0), d["s3"], d["h3"], d["p4"], d["T3"] + 5)
    ratio = (v_out / out_flow) / (v_in / d["m"])
    size = math.sqrt(out_flow / rho(T_s, d["p4"])) / (d["h3"] - h_s) ** 0.25
    power = d["Wnet"] / 1000
    machines = []
    for name, ((lo, hi), limit) in EXPANDERS.items():
        stages = max(1, math.ceil(math.log(ratio) / math.log(limit) - 1e-9))
        fit = "outside" if not lo <= power <= hi or stages > 2 else "fits" if stages == 1 else "two_stages"
        machines.append({"type": name, "fit": fit, "stages": stages})
    return {"feasible": True, "power": power, "volume_ratio": ratio, "pressure_ratio": d["p3"] / d["p4"],
            "inlet_l_s": 1000 * v_in, "outlet_l_s": 1000 * v_out, "size_parameter_m": size, "machines": machines}


def annual(key, inputs, profile, derate=0.5, min_load=0.3, backend="pr"):
    if not (0 <= derate <= 1.5 and 0.05 <= min_load <= 0.9):
        raise ValueError("derate or minimum load out of range")
    p = clean(inputs)
    f = fluid(key, backend)
    design = optimise(f, p)
    if design is None:
        return {"feasible": False}
    r = cycle.solve(key, inputs, backend)
    rows = []
    for row in bins(profile):
        rows.append(dict(row, **operating_point(f, p, design, row, derate, min_load)))
    hours = sum(x["hours"] for x in rows)
    mwh = sum(x["w_net"] * x["hours"] for x in rows) / 1000
    cash = mwh * p["price"] - r["capex"] * p["om"] / 100
    rate, n = p["rate"] / 100, int(p["years"])
    annuity = n if rate == 0 else (1 - (1 + rate) ** -n) / rate
    return {"feasible": True, "design_kw": r["w_net"], "capex": r["capex"], "hours": hours,
            "stopped_hours": sum(x["hours"] for x in rows if x["w_net"] <= 0), "mwh": mwh,
            "design_mwh": r["w_net"] * hours / 1000, "full_load_hours": mwh * 1000 / r["w_net"],
            "cash": cash, "payback": r["capex"] / cash if cash > 0 else None,
            "npv": cash * annuity - r["capex"], "rows": rows}


def _random(seed):
    """mulberry32, so that Python and the browser draw the same samples."""
    a = seed & 0xFFFFFFFF

    def next_():
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((a ^ (a >> 15)) * (a | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return next_


def _triangle(u, spread):
    """Factor between 1-spread and 1+spread, most likely 1."""
    return 1 + spread * (math.sqrt(2 * u) - 1 if u < 0.5 else 1 - math.sqrt(2 * (1 - u)))


def uncertainty(capex, mwh, price, om, rate, years, spread_price=25, spread_capex=30, spread_energy=15, samples=5000):
    spreads = [spread_price / 100, spread_capex / 100, spread_energy / 100]
    if not all(0 <= s <= 0.9 for s in spreads):
        raise ValueError("uncertainty ranges must be between 0 and 90 %")
    r, n = rate / 100, int(years)
    annuity = n if r == 0 else (1 - (1 + r) ** -n) / r

    def result(fp, fc, fe):
        c = capex * fc
        cash = mwh * fe * price * fp - c * om / 100
        return cash * annuity - c, (c / cash if cash > 0 else math.inf)

    rnd = _random(7)
    npvs, paybacks = [], []
    for _ in range(samples):
        v, b = result(*[_triangle(rnd(), s) for s in spreads])
        npvs.append(v)
        paybacks.append(b)
    npvs.sort()
    paybacks.sort()
    pick = lambda xs, q: xs[int(q * (len(xs) - 1))]
    finite = lambda x: x if math.isfinite(x) else None
    tornado = []
    for i, name in enumerate(("price", "capex", "energy")):
        lo, hi = [1.0, 1.0, 1.0], [1.0, 1.0, 1.0]
        lo[i], hi[i] = 1 - spreads[i], 1 + spreads[i]
        tornado.append({"name": name, "low": result(*lo)[0], "high": result(*hi)[0]})
    return {"npv": [pick(npvs, q) for q in (0.1, 0.5, 0.9)],
            "payback": [finite(pick(paybacks, q)) for q in (0.1, 0.5, 0.9)],
            "p_positive": sum(v > 0 for v in npvs) / samples, "base": result(1, 1, 1)[0], "tornado": tornado}
