"""Run with python scripts/test_car_data.py from repo root (standard library only)."""
import csv
import json
import re
import unittest
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse, unquote

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://sunjirapath.github.io/thai-auto-data/"
HEADER = "model_id,variant,powertrain,engine_cc,power_kw,torque_nm,length_mm,width_mm,height_mm,seats,battery_kwh,range_km,range_cycle,source_url,source_label".split(",")
NUM = {"engine_cc": (600, 8000), "power_kw": (10, 1500), "torque_nm": (30, 3000), "length_mm": (2500, 6500),
       "width_mm": (1400, 2300), "height_mm": (1100, 2400), "seats": (2, 15), "battery_kwh": (5, 300), "range_km": (30, 1500)}
EV = {"BEV", "PHEV", "REEV"}
CYCLES = {"NEDC", "WLTP", "CLTC", "EPA", "JC08"}


def read(path):
    with open(ROOT / path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def top50():
    units = Counter()
    for r in read("summaries/model_monthly.csv"):
        if "2025-12" <= r["period"] <= "2026-11":
            units[r["model_id"]] += int(r["units"] or 0)
    return [m for m, _ in units.most_common(50)]


def page(path):
    return (ROOT / path).read_text(encoding="utf-8")


class Specs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = read("data/specs.csv")

    def test_format(self):
        raw = (ROOT / "data/specs.csv").read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"), "BOM")
        self.assertEqual(list(csv.reader(raw.decode("utf-8").splitlines()))[0], HEADER)
        self.assertTrue(self.rows)
        for r in self.rows:
            self.assertNotIn(None, r.values(), r)  # too few columns
            self.assertNotIn(None, r, r)  # too many columns
        keys = [(r["model_id"], r["variant"]) for r in self.rows]
        self.assertEqual(len(keys), len(set(keys)), "duplicate variants")

    def test_top50_covered_with_representative_variant(self):
        # a representative variant has a name and at least one size/power figure
        ok = {r["model_id"] for r in self.rows if r["variant"].strip() and
              any(r[k].strip() for k in ("engine_cc", "power_kw", "length_mm", "battery_kwh"))}
        self.assertEqual(sorted(set(top50()) - ok), [])

    def test_source_urls_clean(self):
        for r in self.rows:
            u = urlparse(r["source_url"])
            self.assertIn(u.scheme, ("http", "https"), r)
            self.assertTrue(u.netloc and " " not in r["source_url"], r)
            self.assertFalse(re.search(r"utm_|[?&]fbclid=|[?&]gclid=", r["source_url"]), r)
            self.assertTrue(r["source_label"].strip(), r)

    def test_ranges_no_fabricated_zero(self):
        for r in self.rows:
            for k, (lo, hi) in NUM.items():
                v = r[k].strip()
                if v:  # blank = unknown, never 0
                    if k == "battery_kwh" and r["powertrain"] == "HEV":
                        lo = 0.5  # self-charging hybrids carry ~1-2 kWh packs
                    self.assertTrue(lo <= float(v) <= hi, f"{r['model_id']} {k}={v}")

    def test_ev_range_names_cycle(self):
        for r in self.rows:
            if r["range_km"].strip():
                self.assertIn(r["range_cycle"], CYCLES, r)
            else:
                self.assertEqual(r["range_cycle"], "", r)
            if r["powertrain"] in EV:
                self.assertTrue(r["battery_kwh"].strip(), r)


class Pages(unittest.TestCase):
    def check_page(self, path, ld=True):
        h = page(path)
        rel = Path(path).parent.relative_to("pages").as_posix() if path != "index.html" else ""
        self.assertIn(f'<link rel="canonical" href="{BASE}pages/{rel}/">', h, path)
        self.assertRegex(h, r"<title>[^<]{5,}</title>", path)
        if ld:
            blocks = re.findall(r'<script type="application/ld\+json">(.*?)</script>', h, re.S)
            self.assertTrue(blocks, path)
            for b in blocks:
                json.loads(b)
        self.assertRegex(h, r'<script[^>]+src="[^"]*analytics[^"]*\.js', path)
        self.assertIn(f"<loc>{BASE}pages/{rel}/</loc>", page("sitemap.xml"), path)
        for href in re.findall(r'<a[^>]+href="([^"]+)"', h):
            if re.match(r"(https?:|mailto:|tel:|#|javascript:)", href):
                continue
            p = unquote(urlparse(href).path)
            t = ROOT / p.lstrip("/") if p.startswith("/") else (ROOT / path).parent / p
            if t.is_dir():
                t /= "index.html"
            self.assertTrue(t.exists(), f"{path}: broken link {href}")

    def test_model_pages_top50(self):
        for m in top50():
            self.check_page(f"pages/models/{m}/index.html")

    def test_compare_pages(self):
        self.check_page("pages/compare/index.html")
        pairs = [p for p in (ROOT / "pages/compare").iterdir() if p.is_dir()]
        self.assertTrue(pairs, "no compare pair pages")
        for p in pairs:
            self.check_page(f"pages/compare/{p.name}/index.html")


if __name__ == "__main__":
    unittest.main()
