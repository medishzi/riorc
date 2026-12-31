"""Regenerate web/assets/js/data.js after editing fluids, sources or defaults."""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from riorc import cycle, properties

data = {"fluids": properties.FLUIDS, "sources": cycle.SOURCES, "defaults": cycle.DEFAULTS, "limits": cycle.LIMITS, "options": cycle.OPTIONS}
(ROOT / "web/assets/js/data.js").write_text(
    "// generated from data/fluids.json and backend/riorc/cycle.py (python3 ml/export_web_data.py)\n"
    f"var RIORC_DATA={json.dumps(data)};\nif(typeof module!==\"undefined\")module.exports=RIORC_DATA;\n")
