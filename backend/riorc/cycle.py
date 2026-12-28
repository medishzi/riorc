"""Subcritical ORC with pressure drops, pinch constraints, recuperator, sizing and economics.

State points: 1 pump inlet, 2 pump outlet, 2r recuperator cold outlet,
3 turbine inlet, 4 turbine outlet, 4r recuperator hot outlet.
"""
import math
from .properties import FLUIDS, fluid

SOURCES = {  # cp [J/kg/K], overall U on the heating side [W/m2/K]
    "flue_gas": {"label": "Flue / exhaust gas", "cp": 1100.0, "U": (45.0, 55.0, 40.0)},
    "hot_water": {"label": "Pressurised hot water", "cp": 4300.0, "U": (700.0, 900.0, 250.0)},
    "thermal_oil": {"label": "Thermal oil", "cp": 2300.0, "U": (500.0, 700.0, 200.0)},
}
DEFAULTS = {
    "source": "thermal_oil", "t_source": 150.0, "m_source": 8.0, "t_source_min": 70.0,
    "t_cool_in": 20.0, "dt_cool": 8.0, "pinch_h": 10.0, "pinch_c": 5.0, "superheat": 5.0, "subcool": 3.0,
    "eta_t": 0.80, "eta_p": 0.65, "eta_g": 0.95, "dp_h": 2.0, "dp_c": 2.0, "dp_r": 1.0, "recup": 0.0,
    "hours": 7500.0, "price": 140.0, "hx_cost": 450.0, "exp_cost": 1200.0, "bop": 1.6, "atex": 15.0,
    "om": 2.0, "rate": 7.0, "years": 15.0,
}
LIMITS = {
    "t_source": (80, 350), "m_source": (0.05, 500), "t_source_min": (30, 300), "t_cool_in": (-10, 45),
    "dt_cool": (2, 25), "pinch_h": (2, 60), "pinch_c": (2, 30), "superheat": (1, 60), "subcool": (0.5, 15),
    "eta_t": (0.4, 0.92), "eta_p": (0.3, 0.9), "eta_g": (0.7, 0.99), "dp_h": (0, 15), "dp_c": (0, 15),
    "dp_r": (0, 10), "recup": (0, 0.9), "hours": (0, 8760), "price": (0, 1000), "hx_cost": (0, 10000),
    "exp_cost": (0, 20000), "bop": (1, 5), "atex": (0, 100), "om": (0, 15), "rate": (0, 30), "years": (1, 40),
}


def clean(inputs):
    p = dict(DEFAULTS)
    for k, v in (inputs or {}).items():
        if k not in DEFAULTS or v is None:
            continue
        if k == "source":
            if v not in SOURCES:
                raise ValueError("unknown heat source type")
            p[k] = v
            continue
        v = float(v)
        lo, hi = LIMITS[k]
        if not (math.isfinite(v) and lo <= v <= hi):
            raise ValueError(f"{k} must be between {lo} and {hi}")
        p[k] = v
    return p


def _T_at(f, P, target, idx, lo, hi):
    """Vapour or liquid temperature that gives h (idx 0) or s (idx 1) equal to target."""
    fn, lo_, hi_ = f, lo, hi
    for _ in range(40):
        mid = (lo_ + hi_) / 2
        if fn(P, mid)[idx] > target:
            hi_ = mid
        else:
            lo_ = mid
    return (lo_ + hi_) / 2


def _lmtd(a, b):
    a, b = max(a, 0.5), max(b, 0.5)
    return a if abs(a - b) < 1e-6 else (a - b) / math.log(a / b)


def states(f, p, Te):
    """Solve the cycle per kg for an evaporator-outlet saturation temperature Te [K]."""
    Tc = p["t_cool_in"] + 273.15 + p["dt_cool"] + p["pinch_c"]
    p1 = f.psat(Tc)
    p4 = p1 / (1 - p["dp_c"] / 100)
    p3 = f.psat(Te)
    p2 = p3 / (1 - p["dp_h"] / 100)
    recup = p["recup"] > 0
    if recup:
        p4, p2 = p4 / (1 - p["dp_r"] / 100), p2 / (1 - p["dp_r"] / 100)
    if p3 <= p4 * 1.15 or p2 >= 0.92 * f.Pc:
        return None
    T1 = Tc - p["subcool"]
    h1, s1 = f.liq(p1, T1)
    wp = (p2 - p1) / f.rho_l(T1) / p["eta_p"]
    h2 = h1 + wp
    T2 = _T_at(f.liq, p2, h2, 0, T1 - 2, T1 + 25)
    T3 = Te + p["superheat"]
    h3, s3 = f.vap(p3, T3)
    Tg4, hg4, sg4 = f.satv(p4)
    if s3 >= sg4:
        T4s = _T_at(f.vap, p4, s3, 1, Tg4, T3 + 5)
        h4s, x4s = f.vap(p4, T4s)[0], None
    else:
        _, hl, sl = f.satl(p4)
        x4s = (s3 - sl) / (sg4 - sl)
        h4s = hl + x4s * (hg4 - hl)
    h4 = h3 - p["eta_t"] * (h3 - h4s)
    wet = h4 < hg4
    T4 = Tg4 if wet else _T_at(f.vap, p4, h4, 0, Tg4, T3 + 5)
    q_rec, h2r, T2r, h4r, T4r = 0.0, h2, T2, h4, T4
    if recup and not wet and T4 - T2 > 5:
        pv = p4 * (1 - p["dp_r"] / 100)
        h_cold_limit = f.vap(pv, max(T2, f.tsat(pv) + 0.01))[0]
        p2o = p2 * (1 - p["dp_r"] / 100)
        _, hl2, _s = f.satl(p2o)
        h_hot_limit = f.liq(p2o, T4)[0] if T4 < f.tsat(p2o) else hl2
        q_rec = p["recup"] * max(0.0, min(h4 - h_cold_limit, h_hot_limit - h2))
        h2r, h4r = h2 + q_rec, h4 - q_rec
        T2r = _T_at(f.liq, p2, h2r, 0, T2 - 2, min(T4, f.tsat(p2) + 0.01))
        T4r = _T_at(f.vap, pv, h4r, 0, f.tsat(pv), T4 + 2)
    pb = (p2 + p3) / 2                       # mean boiling pressure: the dP shifts saturation
    Tb, hbl, _s = f.satl(pb)
    hbv = f.satv(pb)[1]
    return dict(Tc=Tc, Te=Te, Tb=Tb, p1=p1, p2=p2, p3=p3, p4=p4, T1=T1, T2=T2, T2r=T2r, T3=T3, T4=T4, T4r=T4r,
                h1=h1, h2=h2, h2r=h2r, h3=h3, h4=h4, h4r=h4r, hbl=hbl, hbv=hbv, s1=s1, s3=s3,
                wp=wp, wt=h3 - h4, q_rec=q_rec, wet=wet)


def evaluate(f, p, Te):
    """Scale a solved cycle to the heat source. Returns None when infeasible."""
    st = states(f, p, Te)
    if st is None:
        return None
    src = SOURCES[p["source"]]
    C = p["m_source"] * src["cp"]
    Ts, Ttop = p["t_source"] + 273.15, st["T3"]
    pinch = p["pinch_h"]
    if Ttop > Ts - pinch or st["h2r"] >= st["hbl"]:
        return None
    limits = []
    # pinch at onset of boiling, minimum stack / return temperature, pinch at cold end
    above = st["h3"] - st["hbl"]
    limits.append(C * (Ts - (st["Tb"] + pinch)) / above)
    total = st["h3"] - st["h2r"]
    t_floor = max(p["t_source_min"] + 273.15, st["T2r"] + pinch)
    limits.append(C * (Ts - t_floor) / total)
    m = min(limits)
    if m <= 0:
        return None
    wnet = m * (st["wt"] * p["eta_g"] - st["wp"] / 0.95)
    qin = m * total
    if wnet <= 0:
        return None
    st.update(m=m, Qin=qin, Wnet=wnet, Tso=Ts - qin / C, C=C)
    return st


def optimise(f, p):
    """Evaporating temperature that maximises net electric power."""
    Tc = p["t_cool_in"] + 273.15 + p["dt_cool"] + p["pinch_c"]
    lo = Tc + 15
    hi = min(0.965 * f.Tc, p["t_source"] + 273.15 - p["pinch_h"] - p["superheat"])
    if hi <= lo:
        return None
    best, step = None, (hi - lo) / 24
    for i in range(25):
        r = evaluate(f, p, lo + i * step)
        if r and (best is None or r["Wnet"] > best["Wnet"]):
            best = r
    if best is None:
        return None
    for _ in range(4):
        c, step = best["Te"], step / 3
        for Te in (c - 2 * step, c - step, c + step, c + 2 * step):
            if lo <= Te <= hi:
                r = evaluate(f, p, Te)
                if r and r["Wnet"] > best["Wnet"]:
                    best = r
    return best


def size_and_cost(key, p, st):
    U_pre, U_ev, U_sh = SOURCES[p["source"]]["U"]
    m, C = st["m"], st["C"]
    Ts = p["t_source"] + 273.15
    q_sh = m * max(0.0, st["h3"] - st["hbv"])
    q_ev = m * (min(st["h3"], st["hbv"]) - st["hbl"])
    q_pre = m * (st["hbl"] - st["h2r"])
    Ta = Ts - q_sh / C
    Tb_ = Ta - q_ev / C
    A_sh = q_sh / (U_sh * _lmtd(Ts - st["T3"], Ta - st["Tb"]))
    A_ev = q_ev / (U_ev * _lmtd(Ta - st["Tb"], Tb_ - st["Tb"]))
    A_pre = q_pre / (U_pre * _lmtd(Tb_ - st["Tb"], st["Tso"] - st["T2r"]))
    q_cond = m * (st["h4r"] - st["h1"])
    Tci = p["t_cool_in"] + 273.15
    Tco = Tci + p["dt_cool"]
    A_co = q_cond / (600.0 * _lmtd(st["Tc"] - Tci, st["Tc"] - Tco))
    A_rec = 0.0
    if st["q_rec"] > 0:
        A_rec = m * st["q_rec"] / (120.0 * _lmtd(st["T4"] - st["T2r"], st["T4r"] - st["T2"]))
    area = A_sh + A_ev + A_pre + A_co + A_rec
    kw = st["Wnet"] / 1000
    equipment = area * p["hx_cost"] + kw * p["exp_cost"]
    capex = equipment * p["bop"] * (1 + p["atex"] / 100 if FLUIDS[key]["safety"] == "A3" else 1)
    mwh = kw * p["hours"] / 1000
    cash = mwh * p["price"] - capex * p["om"] / 100
    r, n = p["rate"] / 100, int(p["years"])
    annuity = n if r == 0 else (1 - (1 + r) ** -n) / r
    return dict(area={"preheater": A_pre, "evaporator": A_ev, "superheater": A_sh, "condenser": A_co,
                      "recuperator": A_rec, "total": area},
                apr=area / kw, capex=capex, capex_per_kw=capex / kw, mwh=mwh, cash=cash,
                payback=capex / cash if cash > 0 else None, npv=cash * annuity - capex, q_cond=q_cond)


def solve(key, inputs=None, backend="auto"):
    p = clean(inputs)
    f = fluid(key, backend)
    d = FLUIDS[key]
    st = optimise(f, p)
    if st is None:
        return {"fluid": key, "name": d["name"], "feasible": False,
                "reason": "No feasible subcritical cycle for this source, sink and pinch."}
    Ts, Tamb = p["t_source"] + 273.15, p["t_cool_in"] + 273.15
    available = st["C"] * (Ts - Tamb)
    exergy = st["C"] * ((Ts - Tamb) - Tamb * math.log(Ts / Tamb))
    econ = size_and_cost(key, p, st)
    warnings = []
    if p["source"] == "flue_gas" and st["Tso"] - 273.15 < 120:
        warnings.append("Flue gas leaves below 120 °C: check the acid dew point of this gas before recovering that much heat.")
    if st["wet"]:
        warnings.append("Turbine outlet is wet: increase superheat or choose another fluid.")
    if st["Te"] > 0.93 * f.Tc:
        warnings.append("Close to the critical point: property uncertainty is higher.")
    if st["p1"] < 101325:
        warnings.append("Condenser runs below atmospheric pressure: air ingress must be managed.")
    if d["safety"] == "A3":
        warnings.append("Highly flammable: ATEX design applies (cost uplift included).")
    return {
        "fluid": key, "name": d["name"], "feasible": True, "backend": f.backend,
        "gwp": d["gwp"], "safety": d["safety"], "pfas": d["pfas"],
        "t_evap": st["Te"] - 273.15, "t_cond": st["Tc"] - 273.15,
        "p_evap": st["p3"] / 1e5, "p_cond": st["p1"] / 1e5, "p_pump_out": st["p2"] / 1e5,
        "m_wf": st["m"], "q_in": st["Qin"] / 1000, "w_turbine": st["m"] * st["wt"] / 1000,
        "w_pump": st["m"] * st["wp"] / 1000, "w_net": st["Wnet"] / 1000,
        "eta_th": 100 * st["Wnet"] / st["Qin"], "eta_recovery": 100 * st["Wnet"] / available,
        "eta_exergy": 100 * st["Wnet"] / exergy, "t_source_out": st["Tso"] - 273.15,
        "temps": {k: st[k] - 273.15 for k in ("T1", "T2", "T2r", "Tb", "T3", "T4", "T4r")},
        **econ, "warnings": warnings,
    }


def compare(inputs=None, keys=None, backend="auto"):
    out = [solve(k, inputs, backend) for k in (keys or FLUIDS)]
    return sorted(out, key=lambda r: -r["w_net"] if r["feasible"] else 1)
