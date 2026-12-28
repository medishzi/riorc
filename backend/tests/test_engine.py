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
