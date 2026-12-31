"""Compare riORC's built-in Peng-Robinson properties with CoolProp.

    pip install CoolProp
    python3 tools/validate_coolprop.py

For every fluid it checks the saturation pressure, the latent heat and, at the design states
riORC finds, the turbine's ideal enthalpy drop and the heat input. Writes validation.csv.
"""
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from riorc import cycle                                       # noqa: E402
from riorc.properties import CoolPropFluid, PengRobinson      # noqa: E402

try:
    from CoolProp.CoolProp import PropsSI as cp
except ImportError:
    sys.exit("CoolProp is not installed: pip install CoolProp")

LIMIT = 5.0   # per cent; larger differences are flagged


def pct(model, reference):
    return 100 * (model - reference) / reference


def checks(key):
    f, name = PengRobinson(key), CoolPropFluid.NAMES[key]
    for t in (60.0, 100.0):
        T = t + 273.15
        if T < 0.95 * f.Tc:
            P = f.psat(T)
            yield f"saturation pressure at {t:.0f} C", P, cp("P", "T", T, "Q", 0, name)
            yield f"latent heat at {t:.0f} C", f.vap(P, T)[0] - f.liq(P, T)[0], cp("H", "T", T, "Q", 1, name) - cp("H", "T", T, "Q", 0, name)
    for source in (150, 180):
        r = cycle.solve(key, {"t_source": source}, "pr")
        if not r["feasible"]:
            continue
        p3, p4, p2 = r["p_evap"] * 1e5, r["p_cond"] * 1e5, r["p_pump_out"] * 1e5
        T3, T2 = r["temps"]["T3"] + 273.15, r["temps"]["T2r"] + 273.15
        h3, s3 = f.vap(p3, T3)
        ideal = cycle._expand(f, {"eta_t": 1.0}, s3, h3, p4, T3)[0]
        ref_h3, ref_s3 = cp("H", "P", p3, "T", T3, name), cp("S", "P", p3, "T", T3, name)
        yield f"ideal turbine work, source {source} C", h3 - ideal, ref_h3 - cp("H", "P", p4, "S", ref_s3, name)
        yield f"heat input, source {source} C", h3 - f.liq(p2, T2)[0], ref_h3 - cp("H", "P", p2, "T", T2, name)


def main():
    rows = []
    for key in cycle.FLUIDS:
        try:
            for what, model, ref in checks(key):
                rows.append([key, what, round(model, 1), round(ref, 1), round(pct(model, ref), 2)])
        except Exception as e:
            print(f"{key}: not checked ({e})")
    with open("validation.csv", "w", newline="") as out:
        w = csv.writer(out)
        w.writerow(["fluid", "quantity", "riorc_SI", "coolprop_SI", "difference_pct"])
        w.writerows(rows)
    if not rows:
        sys.exit("Nothing could be checked.")
    flagged = [r for r in rows if abs(r[4]) > LIMIT]
    for r in flagged:
        print(f"{r[0]:14s} {r[1]:36s} {r[4]:+.1f} %")
    worst = max(rows, key=lambda r: abs(r[4]))
    print(f"{len(rows)} checks, {len(flagged)} beyond {LIMIT:.0f} %, largest {worst[4]:+.1f} % ({worst[0]}, {worst[1]}).")


if __name__ == "__main__":
    main()
