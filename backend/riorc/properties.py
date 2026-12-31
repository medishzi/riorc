"""Working-fluid properties behind one small interface.

PengRobinson : built in, no dependencies, mirrored in web/assets/js/engine.js.
CoolPropFluid: reference-grade backend, used when CoolProp is installed.
Units: T [K], P [Pa], h [J/kg], s [J/kg/K], rho [kg/m3].
"""
import json, math
from functools import lru_cache
from pathlib import Path

R = 8.314462618
T0, P0 = 273.15, 101325.0
SQ2 = math.sqrt(2.0)
FLUIDS = json.loads((Path(__file__).resolve().parents[2] / "data" / "fluids.json").read_text())


class PengRobinson:
    backend = "Peng-Robinson"

    def __init__(self, key):
        d = FLUIDS[key]
        self.Tc, self.Pc, self.M = d["Tc"], d["Pc"], d["M"] / 1000.0
        w = d["w"]
        self.k = 0.37464 + 1.54226 * w - 0.26992 * w * w
        self.ac = 0.45724 * (R * self.Tc) ** 2 / self.Pc
        self.b = 0.07780 * R * self.Tc / self.Pc
        self.cpb = (d["cp400"] - d["cp300"]) / 100.0      # ideal-gas cp, linear in T
        self.cpa = d["cp300"] - self.cpb * 300.0
        self.zra = 0.29056 - 0.08775 * w
        self._psat = {}

    def _a(self, T):
        sq = 1 + self.k * (1 - math.sqrt(T / self.Tc))
        return self.ac * sq * sq, -self.ac * self.k * sq / math.sqrt(T * self.Tc)

    def _roots(self, A, B):
        c2, c1, c0 = -(1 - B), A - 3 * B * B - 2 * B, -(A * B - B * B - B ** 3)
        p = c1 - c2 * c2 / 3
        q = 2 * c2 ** 3 / 27 - c2 * c1 / 3 + c0
        disc = q * q / 4 + p ** 3 / 27
        if disc > 0:
            u, v = -q / 2 + math.sqrt(disc), -q / 2 - math.sqrt(disc)
            z = math.copysign(abs(u) ** (1 / 3), u) + math.copysign(abs(v) ** (1 / 3), v) - c2 / 3
            return [z]
        r = 2 * math.sqrt(-p / 3)
        phi = math.acos(max(-1.0, min(1.0, 3 * q / (p * r))))
        zs = sorted(r * math.cos((phi - 2 * math.pi * i) / 3) - c2 / 3 for i in range(3))
        return [z for z in zs if z > B]

    def _z(self, T, P, liquid):
        a, _ = self._a(T)
        A, B = a * P / (R * T) ** 2, self.b * P / (R * T)
        zs = self._roots(A, B)
        return (zs[0] if liquid else zs[-1]), A, B

    def _lnphi(self, T, P, liquid):
        Z, A, B = self._z(T, P, liquid)
        return Z - 1 - math.log(Z - B) - A / (2 * SQ2 * B) * math.log((Z + (1 + SQ2) * B) / (Z + (1 - SQ2) * B))

    def psat(self, T):
        if T >= self.Tc:
            raise ValueError("temperature above critical point")
        if T not in self._psat:
            # Wilson estimate, then successive substitution on fugacity
            w = (self.k - 0.37464) / 1.54226
            P = self.Pc * math.exp(5.373 * (1 + w) * (1 - self.Tc / T))
            for _ in range(200):
                a, _d = self._a(T)
                A, B = a * P / (R * T) ** 2, self.b * P / (R * T)
                zs = self._roots(A, B)
                if len(zs) < 2 or zs[-1] - zs[0] < 1e-7:
                    P *= 0.9 if zs[0] < 0.3 else 1.1
                    continue
                f = math.exp(self._lnphi(T, P, True) - self._lnphi(T, P, False))
                P *= f
                if abs(f - 1) < 1e-9:
                    break
            else:
                raise ValueError("saturation pressure did not converge")
            self._psat[T] = P
        return self._psat[T]

    def tsat(self, P):
        lo, hi = 0.45 * self.Tc, 0.999 * self.Tc
        if not self.psat(lo) < P < self.psat(hi):
            raise ValueError("pressure outside saturation range")
        for _ in range(48):
            mid = (lo + hi) / 2
            if self.psat(mid) > P:
                hi = mid
            else:
                lo = mid
        return (lo + hi) / 2

    def _hs(self, T, P, liquid):
        Z, A, B = self._z(T, P, liquid)
        a, da = self._a(T)
        L = math.log((Z + (1 + SQ2) * B) / (Z + (1 - SQ2) * B))
        hdep = R * T * (Z - 1) + (T * da - a) / (2 * SQ2 * self.b) * L
        sdep = R * math.log(Z - B) + da / (2 * SQ2 * self.b) * L
        hig = self.cpa * (T - T0) + self.cpb * (T * T - T0 * T0) / 2
        sig = self.cpa * math.log(T / T0) + self.cpb * (T - T0) - R * math.log(P / P0)
        return (hig + hdep) / self.M, (sig + sdep) / self.M

    def liq(self, P, T):
        return self._hs(T, P, True)

    def vap(self, P, T):
        return self._hs(T, P, False)

    def satl(self, P):
        T = self.tsat(P)
        return (T,) + self._hs(T, P, True)

    def satv(self, P):
        T = self.tsat(P)
        return (T,) + self._hs(T, P, False)

    def rho_l(self, T):
        """Rackett saturated-liquid density."""
        v = R * self.Tc / self.Pc * self.zra ** (1 + max(0.0, 1 - T / self.Tc) ** (2 / 7))
        return self.M / v


class CoolPropFluid:
    backend = "CoolProp"
    NAMES = {"R245fa": "R245fa", "R1233zdE": "R1233zd(E)", "R1336mzzZ": "R1336mzz(Z)", "R1224ydZ": "R1224yd(Z)",
             "R1234zeZ": "R1234ze(Z)", "R1234zeE": "R1234ze(E)", "R134a": "R134a", "Isopentane": "Isopentane",
             "nPentane": "n-Pentane", "Isobutane": "IsoButane", "Cyclopentane": "Cyclopentane",
             "nButane": "n-Butane", "cis2Butene": "cis-2-Butene", "trans2Butene": "trans-2-Butene"}

    def __init__(self, key):
        from CoolProp.CoolProp import PropsSI
        self._p = PropsSI
        self.n = self.NAMES[key]
        self.Tc, self.Pc = PropsSI("Tcrit", self.n), PropsSI("Pcrit", self.n)

    def psat(self, T):
        return self._p("P", "T", T, "Q", 0, self.n)

    def tsat(self, P):
        return self._p("T", "P", P, "Q", 0, self.n)

    def _hs(self, P, T, phase):
        key = "T|liquid" if phase else "T|gas"
        return (self._p("H", "P", P, key, T, self.n), self._p("S", "P", P, key, T, self.n))

    def liq(self, P, T):
        return self._hs(P, T, True)

    def vap(self, P, T):
        return self._hs(P, T, False)

    def satl(self, P):
        return tuple(self._p(k, "P", P, "Q", 0, self.n) for k in "THS")

    def satv(self, P):
        return tuple(self._p(k, "P", P, "Q", 1, self.n) for k in "THS")

    def rho_l(self, T):
        return self._p("D", "T", T, "Q", 0, self.n)


@lru_cache(maxsize=None)
def fluid(key, backend="auto"):
    if key not in FLUIDS:
        raise ValueError(f"unknown fluid: {key}")
    if backend in ("auto", "coolprop"):
        try:
            return CoolPropFluid(key)
        except Exception:
            if backend == "coolprop":
                raise
    return PengRobinson(key)
