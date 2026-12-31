import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from riorc import cycle


class PinchNeverViolated(unittest.TestCase):
    def test_all_fluids_layouts_temperatures(self):
        checked = 0
        for key in cycle.FLUIDS:
            for layout in cycle.LAYOUTS:
                for t in (120, 160, 200, 250, 320):
                    for pinch in (5, 10, 20):
                        r = cycle.solve(key, {"t_source": t, "layout": layout, "pinch_h": pinch})
                        if r["feasible"]:
                            checked += 1
                            self.assertGreaterEqual(r["pinch_min"], pinch - 1e-6, (key, layout, t, pinch))
        self.assertGreater(checked, 500)


if __name__ == "__main__":
    unittest.main()
