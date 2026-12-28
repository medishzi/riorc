import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from riorc import surrogate
from riorc.cycle import solve


class Surrogate(unittest.TestCase):
    def test_close_to_physics(self):
        case = {"t_source": 165, "m_source": 11, "t_cool_in": 18, "dp_h": 1.5, "dp_c": 3}
        for key in surrogate.load()["fluids"]:
            fast = surrogate.predict(key, case)
            exact = solve(key, {**case, "t_source_min": 70}, "pr")
            self.assertLess(abs(fast["w_net"] / exact["w_net"] - 1), 0.05, key)

    def test_refuses_outside_range(self):
        with self.assertRaises(ValueError):
            surrogate.predict("R245fa", {"t_source": 400})
        with self.assertRaises(ValueError):
            surrogate.predict("R245fa", {"recup": 0.5})


if __name__ == "__main__":
    unittest.main()
