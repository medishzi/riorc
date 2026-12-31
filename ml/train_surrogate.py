"""Train a fast surrogate of the cycle model and export it for the server.

A small neural network per target, on inputs sampled from the physics model. Exported as plain
JSON weights, so no ML library is needed at prediction time.
    python3 ml/train_surrogate.py [samples_per_fluid]
"""
import json, sys, time
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from sklearn.neural_network import MLPRegressor

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from riorc.cycle import solve          # noqa: E402
from riorc.properties import FLUIDS    # noqa: E402

FEATURES = {"t_source": (100, 220), "m_source": (2, 20), "t_cool_in": (5, 35), "dp_h": (0, 5), "dp_c": (0, 5)}
TARGETS = ["w_net", "eta_th"]


def one(job):
    key, x = job
    r = solve(key, {**dict(zip(FEATURES, x)), "t_source_min": 70}, "pr")
    return key, x, [r[t] for t in TARGETS] if r["feasible"] else None


def main(n=1500, only_missing=False):
    rng = np.random.default_rng(7)
    lo, hi = np.array(list(FEATURES.values()), float).T
    out_path = ROOT / "data/surrogate.json"
    old = json.loads(out_path.read_text()) if only_missing and out_path.exists() else {"fluids": {}}
    keys = [k for k in FLUIDS if k not in old["fluids"]]
    jobs = [(k, [float(v) for v in x]) for k in keys for x in lo + rng.random((n, len(lo))) * (hi - lo)]
    cache = ROOT / f"ml/dataset-{n}-{len(keys)}.json"   # delete it after changing the physics model
    if cache.exists():
        data = json.loads(cache.read_text())
    else:
        t0 = time.time()
        with Pool() as pool:
            data = pool.map(one, jobs, chunksize=20)
        cache.write_text(json.dumps(data))
        print(f"{len(jobs)} physics solves in {time.time() - t0:.0f} s")
    model = {"features": list(FEATURES), "range": list(FEATURES.values()), "targets": TARGETS, "fluids": old["fluids"]}
    for key in keys:
        rows = [(x, y) for k, x, y in data if k == key and y]
        X = (np.array([r[0] for r in rows]) - lo) / (hi - lo) * 2 - 1
        Y = np.array([r[1] for r in rows])
        # net power scales with mass flow, so learn it per kg/s of source
        m = np.array([r[0][1] for r in rows])
        Z = Y.copy(); Z[:, 0] /= m
        mu, sd = Z.mean(0), Z.std(0)
        cut = int(0.85 * len(X))
        net = MLPRegressor(hidden_layer_sizes=(24, 24), activation="tanh", solver="lbfgs", alpha=1e-5, max_iter=4000, random_state=1)
        net.fit(X[:cut], (Z[:cut] - mu) / sd)
        pred = net.predict(X[cut:]) * sd + mu
        pred[:, 0] *= m[cut:]
        err = np.abs(pred - Y[cut:])
        metrics = {"test_points": len(X) - cut,
                   "w_net_median_pct": float(np.median(err[:, 0] / Y[cut:, 0]) * 100),
                   "w_net_p95_pct": float(np.percentile(err[:, 0] / Y[cut:, 0], 95) * 100),
                   "eta_th_mae_points": float(err[:, 1].mean())}
        model["fluids"][key] = {"w": [np.round(w, 6).tolist() for w in net.coefs_],
                                "b": [np.round(b, 6).tolist() for b in net.intercepts_],
                                "mu": mu.tolist(), "sd": sd.tolist(), "metrics": metrics}
        print(key, len(rows), {k: round(v, 3) for k, v in metrics.items()})
    out_path.write_text(json.dumps(model))


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 1500, "--missing" in sys.argv)
