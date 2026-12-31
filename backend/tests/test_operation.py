import json, shutil, subprocess, sys, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from riorc import operation

INPUTS = {"t_source": 170}


def row(t=170, m=8, tc=20, h=1000):
    return {"hours": h, "t_source": t, "m_source": m, "t_cool_in": tc}


class Annual(unittest.TestCase):
    def test_design_point_is_reproduced(self):
        for layout in ("simple", "closed_fwh", "open_fwh"):
            r = operation.annual("R1233zdE", dict(INPUTS, layout=layout), [row()])
            self.assertAlmostEqual(r["rows"][0]["w_net"], r["design_kw"], delta=r["design_kw"] * 0.005)

    def test_part_load_loses_power_and_extra_heat_is_capped(self):
        r = operation.annual("R1233zdE", INPUTS, [row(m=8), row(m=6), row(m=4), row(m=12), row(m=0.5)])
        by = {x["m_source"]: x for x in r["rows"]}
        self.assertLess(by[6]["w_net"], by[8]["w_net"])
        self.assertLess(by[4]["w_net"], by[6]["w_net"])
        self.assertLessEqual(by[12]["load"], 1.0 + 1e-9)
        self.assertEqual(by[0.5]["w_net"], 0)
        self.assertEqual(r["stopped_hours"], 1000)
        self.assertLess(r["mwh"], r["design_mwh"])

    def test_feed_heaters_do_not_stop_the_plant_early(self):
        profile = [row(t=140, m=6), row(tc=30)]
        base = operation.annual("R1233zdE", {"t_source": 150}, profile)
        for layout in ("closed_fwh", "open_fwh"):
            r = operation.annual("R1233zdE", {"t_source": 150, "layout": layout}, profile)
            self.assertEqual(r["stopped_hours"], 0, layout)
            self.assertAlmostEqual(r["mwh"], base["mwh"], delta=base["mwh"] * 0.05)

    def test_profile_limits(self):
        with self.assertRaises(ValueError):
            operation.annual("R1233zdE", INPUTS, [row(h=9000)])
        self.assertEqual(len(operation.bins([row(h=1)] * 500)), 1)


class Uncertainty(unittest.TestCase):
    def test_percentiles_are_ordered_and_zero_spread_is_the_base(self):
        a = operation.uncertainty(500000, 900, 140, 2, 7, 15)
        self.assertTrue(a["npv"][0] < a["npv"][1] < a["npv"][2])
        b = operation.uncertainty(500000, 900, 140, 2, 7, 15, 0, 0, 0)
        self.assertAlmostEqual(b["npv"][0], b["base"])


class Expander(unittest.TestCase):
    def test_ratios_and_choice(self):
        r = operation.expander("R1233zdE", {"t_source": 160})
        self.assertTrue(1 < r["volume_ratio"] < r["pressure_ratio"] * 1.3)
        self.assertGreater(r["outlet_l_s"], r["inlet_l_s"])
        fits = {m["type"]: m["fit"] for m in r["machines"]}
        self.assertEqual(fits["scroll"], "outside")        # far above 20 kW
        small = operation.expander("R1233zdE", {"t_source": 120, "m_source": 1})
        self.assertNotEqual({m["type"]: m["fit"] for m in small["machines"]}["scroll"], "outside")


@unittest.skipUnless(shutil.which("node"), "node not installed")
class OperationParity(unittest.TestCase):
    def test_same_expander(self):
        cases = [{"t_source": 160}, {"t_source": 180, "layout": "closed_fwh"}]
        js = "const o=require(%s);console.log(JSON.stringify(%s.map(c=>o.expander('R245fa',c))))" % (
            json.dumps(str(ROOT / "web/assets/js/operation.js")), json.dumps(cases))
        for case, other in zip(cases, json.loads(subprocess.check_output(["node", "-e", js]))):
            mine = operation.expander("R245fa", case)
            for k in ("volume_ratio", "inlet_l_s", "outlet_l_s", "size_parameter_m"):
                self.assertAlmostEqual(mine[k], other[k], delta=abs(mine[k]) * 1e-3)
            self.assertEqual(mine["machines"], other["machines"])

    def test_same_numbers(self):
        profile = [row(), row(t=155, m=6, h=2000), row(t=140, m=4, tc=28, h=500), row(t=90, m=2, h=300)]
        cases = [{"t_source": 170}, {"t_source": 180, "layout": "open_fwh"}]
        js = "const o=require(%s);console.log(JSON.stringify([%s.map(c=>o.annual('R1233zdE',c,%s)),o.uncertainty(%s)]))" % (
            json.dumps(str(ROOT / "web/assets/js/operation.js")), json.dumps(cases), json.dumps(profile),
            json.dumps(dict(capex=5e5, mwh=900, price=140, om=2, rate=7, years=15, spread_price=25, spread_capex=30, spread_energy=15)))
        annual, unc = json.loads(subprocess.check_output(["node", "-e", js]))
        for case, other in zip(cases, annual):
            mine = operation.annual("R1233zdE", case, profile)
            for a, b in zip(mine["rows"], other["rows"]):
                self.assertAlmostEqual(a["w_net"], b["w_net"], delta=abs(a["w_net"]) * 1e-3 + 1e-6)
            self.assertAlmostEqual(mine["npv"], other["npv"], delta=abs(mine["npv"]) * 1e-3)
        mine = operation.uncertainty(5e5, 900, 140, 2, 7, 15)
        for k in ("npv", "payback"):
            for a, b in zip(mine[k], unc[k]):
                self.assertAlmostEqual(a, b, delta=abs(a) * 1e-9)


if __name__ == "__main__":
    unittest.main()
