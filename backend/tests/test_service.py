import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from riorc import service
from riorc.copilot import parse


class Copilot(unittest.TestCase):
    def test_strategy_example(self):
        i = parse("Best non-flammable replacement for R245fa at 160 °C with 2% pressure drop")
        self.assertEqual(i["inputs"], {"dp_h": 2, "dp_c": 2, "t_source": 160})
        self.assertEqual(i["replace"], "R245fa")
        self.assertTrue(i["non_flammable"])

    def test_persian(self):
        i = parse("بهترین جایگزین غیرقابل اشتعال برای R245fa در دمای ۱۶۰ درجه با افت فشار ۲ درصد")
        self.assertEqual(i["inputs"]["t_source"], 160)
        self.assertEqual(i["inputs"]["dp_h"], 2)
        self.assertTrue(i["non_flammable"])
        self.assertEqual(i["lang"], "fa")

    def test_cooling_water_is_not_source(self):
        i = parse("cooling water 15 °C, flue gas at 280 °C, 6 kg/s")
        self.assertEqual((i["inputs"]["t_cool_in"], i["inputs"]["t_source"], i["inputs"]["m_source"]), (15, 280, 6))
        self.assertEqual(i["inputs"]["source"], "flue_gas")

    def test_answer_only_returns_a1(self):
        out = service.ask({"question": "non-flammable replacement for R245fa at 160 C", "backend": "pr"})
        self.assertTrue(out["results"])
        self.assertTrue(all(r["safety"] == "A1" for r in out["results"]))
        self.assertNotIn("R245fa", [r["fluid"] for r in out["results"]])


class Batch(unittest.TestCase):
    def test_csv(self):
        out = service.batch("case,fluid,t_source\nA,R245fa,150\n=cmd,nope,150\n", "pr")
        lines = out.strip().splitlines()
        self.assertEqual(len(lines), 3)
        self.assertIn("A,R245fa,simple,True", lines[1])
        self.assertTrue(lines[2].startswith("'=cmd,?,,False"))

    def test_empty_rejected(self):
        with self.assertRaises(ValueError):
            service.batch("case,fluid\n")


if __name__ == "__main__":
    unittest.main()
