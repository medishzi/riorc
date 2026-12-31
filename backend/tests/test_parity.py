"""The browser engine must agree with the Python engine. Needs Node.js."""
import json, shutil, subprocess, sys, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from riorc.cycle import compare

CASES = [{}, {"t_source": 180, "recup": 0.75, "dp_h": 4}, {"source": "flue_gas", "t_source": 300, "m_source": 6, "t_source_min": 130},
         {"source": "hot_water", "t_source": 95, "m_source": 20, "t_source_min": 70, "t_cool_in": 10},
         {"layout": "closed_fwh", "t_source": 170, "objective": "efficiency"},
         {"layout": "open_fwh", "t_source": 180, "dp_h": 5, "dp_c": 5}]


@unittest.skipUnless(shutil.which("node"), "node not installed")
class Parity(unittest.TestCase):
    def test_same_numbers(self):
        js = "const e=require(%s);console.log(JSON.stringify(%s.map(c=>e.compare(c))))" % (
            json.dumps(str(ROOT / "web/assets/js/engine.js")), json.dumps(CASES))
        other = json.loads(subprocess.check_output(["node", "-e", js]))
        for case, rows in zip(CASES, other):
            mine = {r["fluid"]: r for r in compare(case, backend="pr")}
            for r in rows:
                m = mine[r["fluid"]]
                self.assertEqual(m["feasible"], r["feasible"], (case, r["fluid"]))
                if m["feasible"]:
                    for part, v in m["exergy_kw"].items():
                        self.assertAlmostEqual(v, r["exergy_kw"][part], delta=abs(v) * 1e-4 + 1e-3, msg=(case, r["fluid"], part))
                    for k in ("w_net", "eta_th", "t_evap", "capex", "npv", "bleed_fraction", "pinch_min"):
                        self.assertAlmostEqual(m[k], r[k], delta=abs(m[k]) * 1e-4 + 1e-6, msg=(case, r["fluid"], k))



QUESTIONS = ["Best non-flammable replacement for R245fa at 160 °C with 2% pressure drop",
             "بهترین جایگزین غیرقابل اشتعال برای R245fa در دمای ۱۶۰ درجه با افت فشار ۲ درصد",
             "cooling water 15 °C, flue gas at 280 °C, 6 kg/s", "compare isopentane and cyclopentane, hot water 110 C",
             "closed feedwater heater with cis-2-butene and n-butane at 170 C",
             "pfas-free alternative to R134a, 7000 hours per year, 160 €/MWh, with recuperator"]


@unittest.skipUnless(shutil.which("node"), "node not installed")
class ParserParity(unittest.TestCase):
    def test_same_intent(self):
        from riorc.copilot import parse
        js = "const c=require(%s);console.log(JSON.stringify(%s.map(c.parse)))" % (
            json.dumps(str(ROOT / "web/assets/js/copilot.js")), json.dumps(QUESTIONS))
        js = js.replace(".map(c.parse)", ".map(q=>c.parse(q))")
        for q, other in zip(QUESTIONS, json.loads(subprocess.check_output(["node", "-e", js]))):
            self.assertEqual(parse(q), other, q)


if __name__ == "__main__":
    unittest.main()
