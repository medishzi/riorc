import json, sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from riorc.properties import PengRobinson, FLUIDS
from riorc.cycle import solve, compare, DEFAULTS


class Properties(unittest.TestCase):
    def test_boiling_point_within_1K(self):
        for k, d in FLUIDS.items():
            self.assertAlmostEqual(PengRobinson(k).tsat(101325) - 273.15, d["nbp"], delta=1.0, msg=k)

    def test_latent_heat_within_8_percent(self):
        for k, d in FLUIDS.items():
            f = PengRobinson(k)
            h = (f.satv(101325)[1] - f.satl(101325)[1]) / 1000
            self.assertLess(abs(h / d["hfg"] - 1), 0.08, k)


class Cycle(unittest.TestCase):
    def setUp(self):
        self.r = solve("R245fa", backend="pr")

    def test_energy_balance(self):
        r = self.r
        net = r["w_turbine"] * DEFAULTS["eta_g"] - r["w_pump"] / 0.95
        self.assertAlmostEqual(net, r["w_net"], places=6)
        closure = r["q_in"] + r["w_pump"] - r["w_turbine"] - r["q_cond"] / 1000
        self.assertLess(abs(closure) / r["q_in"], 0.002)

    def test_below_carnot(self):
        hot, cold = self.r["t_evap"] + DEFAULTS["superheat"] + 273.15, self.r["t_cond"] + 273.15
        self.assertLess(self.r["eta_th"] / 100, 1 - cold / hot)

    def test_pressure_drop_reduces_power(self):
        a = solve("R245fa", {"dp_h": 0, "dp_c": 0}, "pr")["w_net"]
        b = solve("R245fa", {"dp_h": 5, "dp_c": 5}, "pr")["w_net"]
        self.assertGreater(a, b)

    def test_source_outlet_respects_limit(self):
        self.assertGreaterEqual(self.r["t_source_out"], DEFAULTS["t_source_min"] - 1e-6)

    def test_exergy_balance_closes_for_every_layout(self):
        for layout in ("simple", "closed_fwh", "open_fwh"):
            for objective in ("power", "efficiency"):
                r = solve("R1233zdE", {"layout": layout, "objective": objective, "t_source": 165}, "pr")
                parts = r["exergy_kw"]
                total = sum(v for k, v in parts.items() if k != "source_total")
                self.assertAlmostEqual(total / parts["source_total"], 1.0, places=4, msg=(layout, objective))
                self.assertGreaterEqual(min(parts.values()), -1e-6, (layout, objective))

    def test_pinch_and_bleed_position_respected(self):
        for layout in ("simple", "closed_fwh", "open_fwh"):
            r = solve("R245fa", {"layout": layout, "objective": "efficiency", "t_source": 160}, "pr")
            self.assertGreaterEqual(r["pinch_min"], DEFAULTS["pinch_h"] - 0.05, layout)
            if layout != "simple":
                self.assertLess(r["p_bleed"], r["p_evap"])
                self.assertGreater(r["p_bleed"], r["p_cond"])

    def test_regeneration_raises_efficiency(self):
        eff = {k: solve("R245fa", {"layout": k, "objective": "efficiency"}, "pr")["eta_th"] for k in ("simple", "closed_fwh", "open_fwh")}
        self.assertGreater(eff["closed_fwh"], eff["simple"])
        self.assertGreater(eff["open_fwh"], eff["simple"])

    def test_bad_input_rejected(self):
        with self.assertRaises(ValueError):
            solve("R245fa", {"eta_t": 3})
        with self.assertRaises(ValueError):
            solve("water")

    def test_every_case_finishes(self):
        for t in (90, 130, 180, 250, 350):
            for rec in (0, 0.8):
                for r in compare({"t_source": t, "recup": rec}, backend="pr"):
                    if r["feasible"]:
                        self.assertGreater(r["w_net"], 0)


if __name__ == "__main__":
    unittest.main()
