import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from riorc import cycle


class SizeDependentCost(unittest.TestCase):
    def test_small_plants_cost_more_per_kw(self):
        small = cycle.solve("R1233zdE", {"t_source": 150, "m_source": 0.6})
        big = cycle.solve("R1233zdE", {"t_source": 150, "m_source": 30})
        self.assertGreater(small["capex_per_kw"], 1.8 * big["capex_per_kw"])

    def test_placeholders_can_be_switched_off(self):
        r = cycle.solve("R245fa", {"cost_exp": 0, "fixed_cost": 0})
        expected = (r["area"]["total"] * 450 + r["w_net"] * 1200) * 1.6
        self.assertAlmostEqual(r["capex"], expected, delta=1)


if __name__ == "__main__":
    unittest.main()
