"""Subcritical ORC with pressure drops, pinch constraints, recuperator, sizing and economics.

State points: 1 pump inlet, 2 pump outlet, 2r preheater inlet (after recuperator or
feed heater), 3 turbine inlet, b bleed, 4 turbine outlet, 4r condenser vapour inlet.

Layouts: "simple" (with optional recuperator), "closed_fwh" (closed feed heater, drain
throttled to the condenser) and "open_fwh" (direct-contact feed heater, two pumps).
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
    "hours": 7500.0, "price": 140.0, "hx_cost": 450.0, "exp_cost": 1200.0, "cost_exp": 0.3, "fixed_cost": 10000.0, "bop": 1.6, "atex": 15.0,
    "om": 2.0, "rate": 7.0, "years": 15.0,
    "layout": "simple", "objective": "power", "ttd_fwh": 3.0,
}
LAYOUTS = ("simple", "closed_fwh", "open_fwh")
OBJECTIVES = ("power", "efficiency")
OPTIONS = {"source": tuple(SOURCES), "layout": LAYOUTS, "objective": OBJECTIVES}
LIMITS = {
    "t_source": (80, 350), "m_source": (0.05, 500), "t_source_min": (30, 300), "t_cool_in": (-10, 45),
    "dt_cool": (2, 25), "pinch_h": (2, 60), "pinch_c": (2, 30), "superheat": (1, 60), "subcool": (0.5, 15),
    "eta_t": (0.4, 0.92), "eta_p": (0.3, 0.9), "eta_g": (0.7, 0.99), "dp_h": (0, 15), "dp_c": (0, 15),
    "dp_r": (0, 10), "recup": (0, 0.9), "hours": (0, 8760), "price": (0, 1000), "hx_cost": (0, 10000),
    "exp_cost": (0, 20000), "cost_exp": (0, 0.6), "fixed_cost": (0, 1000000), "bop": (1, 5), "atex": (0, 100), "om": (0, 15), "rate": (0, 30), "years": (1, 40), "ttd_fwh": (1, 20),
}


def clean(inputs):
    p = dict(DEFAULTS)
    for k, v in (inputs or {}).items():
        if k not in DEFAULTS or v is None:
            continue
        if k in OPTIONS:
            if v not in OPTIONS[k]:
                raise ValueError(f"unknown {k}: {v}")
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


def _expand(f, p, s_in, h_in, p_out, t_max):
    """One turbine stage down to p_out: (h, s, T, wet)."""
    Tg, hg, sg = f.satv(p_out)
    if s_in >= sg:
        h_s = f.vap(p_out, _T_at(f.vap, p_out, s_in, 1, Tg, t_max))[0]
    else:
        _, hl, sl = f.satl(p_out)
        h_s = hl + (s_in - sl) / (sg - sl) * (hg - hl)
    h = h_in - p["eta_t"] * (h_in - h_s)
    if h < hg:
        _, hl, sl = f.satl(p_out)
        return h, sl + (h - hl) / (hg - hl) * (sg - sl), Tg, True
    T = _T_at(f.vap, p_out, h, 0, Tg, t_max)
    return h, f.vap(p_out, T)[1], T, False


def states(f, p, Te, beta=0.5):
    """Solve the cycle per kg for an evaporator saturation temperature Te [K].

    beta places the bleed temperature between condensing and evaporating temperature.
    """
    layout = p["layout"]
    Tc = p["t_cool_in"] + 273.15 + p["dt_cool"] + p["pinch_c"]
    p1 = f.psat(Tc)
    p4 = p1 / (1 - p["dp_c"] / 100)
    p3 = f.psat(Te)
    p2 = p3 / (1 - p["dp_h"] / 100)
    recup = layout == "simple" and p["recup"] > 0
    if recup:
        p4, p2 = p4 / (1 - p["dp_r"] / 100), p2 / (1 - p["dp_r"] / 100)
    if p3 <= p4 * 1.15 or p2 >= 0.92 * f.Pc:
        return None
    T1 = Tc - p["subcool"]
    h1, s1 = f.liq(p1, T1)
    rho1 = f.rho_l(T1)
    T3 = Te + p["superheat"]
    h3, s3 = f.vap(p3, T3)
    r = dict(Tc=Tc, Te=Te, p1=p1, p2=p2, p3=p3, p4=p4, T1=T1, h1=h1, s1=s1, T3=T3, h3=h3, s3=s3,
             y=0.0, q_rec=0.0)

    if layout == "simple":
        wp = (p2 - p1) / rho1 / p["eta_p"]
        h2 = h1 + wp
        T2 = _T_at(f.liq, p2, h2, 0, T1 - 2, T1 + 25)
        s2 = f.liq(p2, T2)[1]
        h4, s4, T4, wet = _expand(f, p, s3, h3, p4, T3 + 5)
        h2r, T2r, s2r, h4r, T4r, s4r = h2, T2, s2, h4, T4, s4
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
            s2r, s4r = f.liq(p2, T2r)[1], f.vap(pv, T4r)[1]
            r["q_rec"] = q_rec
        r.update(wt=h3 - h4)
    else:
        Tx = Tc + beta * (Te - Tc)
        pb = f.psat(Tx)
        if not (p4 * 1.05 < pb < p3 * 0.97):      # the bleed must lie inside the turbine
            return None
        hb, sb, Tbl, wet_b = _expand(f, p, s3, h3, pb, T3 + 5)
        h4, s4, T4, wet4 = _expand(f, p, sb, hb, p4, T3 + 5)
        wet = wet_b or wet4
        hx, sx = f.liq(pb, Tx)                    # saturated liquid at bleed pressure
        if layout == "open_fwh":
            hp1 = h1 + (pb - p1) / rho1 / p["eta_p"]
            Tp1 = _T_at(f.liq, pb, hp1, 0, T1 - 2, T1 + 25)
            sp1 = f.liq(pb, Tp1)[1]
            y = (hx - hp1) / (hb - hp1)
            h2 = hx + (p2 - pb) / f.rho_l(Tx) / p["eta_p"]
            T2 = _T_at(f.liq, p2, h2, 0, Tx - 2, Tx + 25)
            s2 = f.liq(p2, T2)[1]
            wp = (1 - y) * (hp1 - h1) + (h2 - hx)
            h2r, T2r, s2r = h2, T2, s2
            r.update(sp1=sp1, hp1=hp1, Tp1=Tp1)
        else:
            wp = (p2 - p1) / rho1 / p["eta_p"]
            h2 = h1 + wp
            T2 = _T_at(f.liq, p2, h2, 0, T1 - 2, T1 + 25)
            s2 = f.liq(p2, T2)[1]
            T2r = Tx - p["ttd_fwh"]
            if T2r < T2 + 2:
                return None
            h2r, s2r = f.liq(p2, T2r)
            y = (h2r - h2) / (hb - hx)
        if not 0 < y < 0.6:
            return None
        h4r, T4r, s4r = h4, T4, s4
        r.update(y=y, Tx=Tx, pbleed=pb, hb=hb, sb=sb, Tbleed=Tbl, hx=hx, sx=sx,
                 wt=(h3 - hb) + (1 - y) * (hb - h4))

    pm = (p2 + p3) / 2                            # mean boiling pressure: the dP shifts saturation
    Tb, hbl, _s = f.satl(pm)
    hbv = f.satv(pm)[1]
    r.update(Tb=Tb, pm=pm, hbl=hbl, hbv=hbv, wp=wp, wet=wet, h2=h2, T2=T2, s2=s2, h2r=h2r, T2r=T2r, s2r=s2r,
             h4=h4, T4=T4, s4=s4, h4r=h4r, T4r=T4r, s4r=s4r)
    return r


def preheat_points(f, st, n=12):
    """(enthalpy, temperature) of the working fluid from preheater inlet to the onset of boiling."""
    pts = [(st["h2r"], st["T2r"])]
    for i in range(1, n):
        T = st["T2r"] + (st["Tb"] - st["T2r"]) * i / n
        pts.append((f.liq(st["pm"], T)[0], T))
    pts.append((st["hbl"], st["Tb"]))
    return pts


def evaluate(f, p, Te, beta=0.5):
    """Scale a solved cycle to the heat source. Returns None when infeasible."""
    st = states(f, p, Te, beta)
    if st is None:
        return None
    src = SOURCES[p["source"]]
    C = p["m_source"] * src["cp"]
    Ts, Ttop = p["t_source"] + 273.15, st["T3"]
    pinch = p["pinch_h"]
    if Ttop > Ts - pinch or st["h2r"] >= st["hbl"]:
        return None
    limits = []
    # pinch everywhere in the preheater (liquid heat capacity rises near the critical point,
    # so the closest approach can be inside it), then the minimum outlet temperature
    st["liquid"] = preheat_points(f, st)
    for h, T in st["liquid"]:
        limits.append(C * (Ts - T - pinch) / (st["h3"] - h))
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
    """Evaporating temperature (and bleed position) giving the most net power or efficiency."""
    Tc = p["t_cool_in"] + 273.15 + p["dt_cool"] + p["pinch_c"]
    lo = Tc + 15
    hi = min(0.965 * f.Tc, p["t_source"] + 273.15 - p["pinch_h"] - p["superheat"])
    if hi <= lo:
        return None
    regen = p["layout"] != "simple"
    betas = (0.2, 0.35, 0.5, 0.65, 0.8) if regen else (0.5,)
    n = 13 if regen else 25
    best = None

    def attempt(Te, beta):
        nonlocal best
        r = evaluate(f, p, Te, beta)
        if r:
            r["score"] = r["Wnet"] / r["Qin"] if p["objective"] == "efficiency" else r["Wnet"]
            if best is None or r["score"] > best["score"]:
                r["beta"] = beta
                best = r

    step = (hi - lo) / (n - 1)
    for beta in betas:
        for i in range(n):
            attempt(lo + i * step, beta)
    if best is None:
        return None
    step_b = 0.15
    for _ in range(4):
        c, step = best["Te"], step / 3
        for Te in (c - 2 * step, c - step, c + step, c + 2 * step):
            if lo <= Te <= hi:
                attempt(Te, best["beta"])
        if regen:
            step_b /= 2
            c, b = best["Te"], best["beta"]
            for beta in (b - step_b, b + step_b):
                if 0.05 <= beta <= 0.95:
                    attempt(c, beta)
    return best


def exergy_balance(p, st):
    """Where the exergy of the heat source goes [kW]. T0 is the cooling-water inlet temperature."""
    T0, m, C, y = p["t_cool_in"] + 273.15, st["m"], st["C"], st["y"]
    Ts, Tso, layout = p["t_source"] + 273.15, st["Tso"], p["layout"]
    ex = lambda T: C * ((T - T0) - T0 * math.log(T / T0))
    d = {"evaporator": T0 * (m * (st["s3"] - st["s2r"]) + C * math.log(Tso / Ts))}
    cond = (1 - y) * ((st["h4r"] - st["h1"]) - T0 * (st["s4r"] - st["s1"]))
    pumps = st["s2"] - st["s1"]
    heater = valve = recup = 0.0
    if layout == "simple":
        turbine = st["s4"] - st["s3"]
        recup = (st["s2r"] - st["s2"]) + (st["s4r"] - st["s4"])
    else:
        turbine = (st["sb"] - st["s3"]) + (1 - y) * (st["s4"] - st["sb"])
        if layout == "open_fwh":
            pumps = (1 - y) * (st["sp1"] - st["s1"]) + (st["s2"] - st["sx"])
            heater = st["sx"] - y * st["sb"] - (1 - y) * st["sp1"]
        else:
            Tc, p1 = st["Tc"], st["p1"]
            return_l, return_v = st["f_liq"](p1, Tc), st["f_vap"](p1, Tc)
            quality = (st["hx"] - return_l[0]) / (return_v[0] - return_l[0])
            s_v = return_l[1] + quality * (return_v[1] - return_l[1])
            heater = (st["s2r"] - st["s2"]) + y * (st["sx"] - st["sb"])
            valve = y * (s_v - st["sx"])
            cond += y * ((st["hx"] - st["h1"]) - T0 * (s_v - st["s1"]))
    d.update(turbine=T0 * m * turbine, pumps=T0 * m * pumps, feed_heater=T0 * m * heater, valve=T0 * m * valve,
             recuperator=T0 * m * recup, condenser=m * cond,
             generator_motor=m * (st["wt"] * (1 - p["eta_g"]) + st["wp"] * (1 / 0.95 - 1)),
             exhaust=ex(Tso))
    out = {k: v / 1000 for k, v in d.items()}
    out["net_power"] = st["Wnet"] / 1000
    out["source_total"] = ex(Ts) / 1000
    return out


def heating_profile(f, p, st):
    """Source and working-fluid temperature against heat transferred (the T-Q diagram)."""
    m, C, Ts = st["m"], st["C"], p["t_source"] + 273.15
    pts = list(st["liquid"])
    if st["h3"] > st["hbv"]:
        pts.append((st["hbv"], st["Tb"]))
    pts.append((st["h3"], st["T3"]))
    rows = []
    for h, T in pts:
        q = m * (h - st["h2r"])
        rows.append([q / 1000, st["Tso"] + q / C - 273.15, T - 273.15])
    return rows, min(r[1] - r[2] for r in rows)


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
    q_cond = m * ((st["h3"] - st["h2r"]) + st["wp"] - st["wt"])
    A_fwh = 0.0
    if p["layout"] == "closed_fwh":
        A_fwh = m * (st["h2r"] - st["h2"]) / (800.0 * _lmtd(st["Tx"] - st["T2"], p["ttd_fwh"]))
    elif p["layout"] == "open_fwh":   # vessel costed like an exchanger of equivalent duty
        A_fwh = m * (1 - st["y"]) * (st["hx"] - st["hp1"]) / (800.0 * _lmtd(st["Tx"] - st["Tp1"], p["ttd_fwh"]))
    Tci = p["t_cool_in"] + 273.15
    Tco = Tci + p["dt_cool"]
    A_co = q_cond / (600.0 * _lmtd(st["Tc"] - Tci, st["Tc"] - Tco))
    A_rec = 0.0
    if st["q_rec"] > 0:
        A_rec = m * st["q_rec"] / (120.0 * _lmtd(st["T4"] - st["T2r"], st["T4r"] - st["T2"]))
    area = A_sh + A_ev + A_pre + A_co + A_rec + A_fwh
    kw = st["Wnet"] / 1000
    # machines cost more per kW when small: exp_cost applies at 100 kW
    equipment = area * p["hx_cost"] + kw * p["exp_cost"] * (kw / 100) ** -p["cost_exp"]
    capex = equipment * p["bop"] * (1 + p["atex"] / 100 if FLUIDS[key]["safety"] == "A3" else 1) + p["fixed_cost"]
    mwh = kw * p["hours"] / 1000
    cash = mwh * p["price"] - capex * p["om"] / 100
    r, n = p["rate"] / 100, int(p["years"])
    annuity = n if r == 0 else (1 - (1 + r) ** -n) / r
    return dict(area={"preheater": A_pre, "evaporator": A_ev, "superheater": A_sh, "condenser": A_co,
                      "recuperator": A_rec, "feedheater": A_fwh, "total": area},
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
    st["f_liq"], st["f_vap"] = f.liq, f.vap
    balance = exergy_balance(p, st)
    profile, pinch_min = heating_profile(f, p, st)
    given_up = balance["source_total"] - balance["exhaust"]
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
        "layout": p["layout"], "bleed_fraction": st["y"],
        "t_bleed": st["Tx"] - 273.15 if st["y"] else None, "p_bleed": st["pbleed"] / 1e5 if st["y"] else None,
        "eta_exergy_given": 100 * balance["net_power"] / given_up, "exergy_kw": balance,
        "tq": profile, "pinch_min": pinch_min,
        **econ, "warnings": warnings,
    }


def compare(inputs=None, keys=None, backend="auto"):
    out = [solve(k, inputs, backend) for k in (keys or FLUIDS)]
    return sorted(out, key=lambda r: -r["w_net"] if r["feasible"] else 1)
