"""Run with python scripts/test_car_data.py from repo root (standard library only)."""
import csv
import json
import re
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlparse, unquote

import build_seo  # scripts/ is sys.path[0] when this file is run directly

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://sunjirapath.github.io/thai-auto-data/"
HEADER = "model_id,variant,powertrain,engine_cc,power_kw,torque_nm,length_mm,width_mm,height_mm,seats,battery_kwh,range_km,range_cycle,source_url,source_label,supplement_url,transmission,drive_type,wheelbase_mm,ground_clearance_mm,cargo_l,dc_charge,warranty,power_hp".split(",")
NUM = {"engine_cc": (600, 8000), "power_kw": (10, 1500), "torque_nm": (30, 3000), "length_mm": (2500, 6500),
       "width_mm": (1400, 2300), "height_mm": (1100, 2400), "seats": (2, 15), "battery_kwh": (5, 300), "range_km": (30, 1500),
       "wheelbase_mm": (1800, 4500), "ground_clearance_mm": (80, 400), "cargo_l": (30, 5000),
       "power_hp": (10, 2000)}
YEAR_HEADER = "model_id,variant,observed_on,source_url,model_year".split(",")
EV = {"BEV", "PHEV", "REEV"}
CYCLES = {"NEDC", "WLTP", "CLTC", "EPA", "JC08"}


def read(path):
    with open(ROOT / path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def top(n):
    units = Counter()
    for r in read("summaries/model_monthly.csv"):
        if "2025-12" <= r["period"] <= "2026-11":
            units[r["model_id"]] += int(r["units"] or 0)
    return [m for m, _ in units.most_common(n)]


def price_links():
    """Current list-price trim keys, and spec trim key -> price trim name."""
    norm = build_seo.norm
    listed = {(p["model_id"], norm(p["variant"])) for p in read("data/prices.csv")
              if p["price_type"] == "list" and not build_seo.history_only(p)}
    aliases = {(a["model_id"], norm(a["spec_variant"])): norm(a["price_variant"]) for a in read("data/variant_aliases.csv")}
    return listed, aliases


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

    def test_top200_covered_with_representative_variant(self):
        # a representative variant has a name and at least one size/power figure
        ok = {r["model_id"] for r in self.rows if r["variant"].strip() and
              any(r[k].strip() for k in ("engine_cc", "power_kw", "length_mm", "battery_kwh"))}
        self.assertEqual(sorted(set(top(200)) - ok), [])

    def test_specs_map_to_distinct_list_prices_and_known_models(self):
        self.assertEqual(sorted({r["model_id"] for r in self.rows} - {m["model_id"] for m in read("data/models.csv")}), [], "orphan model ids")
        norm = build_seo.norm
        listed, aliases = price_links()
        used = {}
        for r in self.rows:
            key = (r["model_id"], norm(r["variant"]))
            if key not in listed:  # an exact trim beats an alias, as in site/variants.js
                key = (r["model_id"], aliases.get(key))
            if key in listed:
                self.assertNotIn(key, used, f"{r['variant']!r} and {used.get(key)!r} share a list price")
                used[key] = r["variant"]

    def test_top100_have_named_spec_with_list_price(self):
        listed, aliases = price_links()
        named = {k for k in listed if k[1]}  # a blank trim name is not a match
        specs = {(r["model_id"], build_seo.norm(r["variant"])) for r in self.rows}
        ok = {m for m, v in specs if v and {(m, v), (m, aliases.get((m, v)))} & named}
        self.assertEqual([m for m in top(100) if m not in ok], [], "no named spec matches a current list price")

    def test_source_urls_clean(self):
        for r in self.rows:
            for url in filter(None, (r["source_url"] or " ", r.get("supplement_url"))):  # supplement is optional
                u = urlparse(url)
                self.assertIn(u.scheme, ("http", "https"), r)
                self.assertTrue(u.netloc and " " not in url, r)
                self.assertFalse(re.search(r"utm_|[?&]fbclid=|[?&]gclid=", url), r)
            self.assertTrue(r["source_label"].strip(), r)

    def test_variant_aliases_resolve_and_are_unique(self):
        aliases, norm = read("data/variant_aliases.csv"), build_seo.norm
        ends = {"spec_variant": self.rows,
                "price_variant": [r for r in read("data/prices.csv") if r["price_type"] == "list"]}
        for col, targets in ends.items():
            known = {(r["model_id"], norm(r["variant"])) for r in targets}
            keys = [(a["model_id"], norm(a[col])) for a in aliases]
            self.assertEqual(sorted(set(keys) - known), [], f"{col} matches no row")
            self.assertEqual(len(keys), len(set(keys)), f"duplicate {col}")

    def test_alias_picks_representative(self):
        spec = lambda v: dict(model_id="m", variant=v, source_url="https://example.com")
        data = {"data/specs.csv": [spec("Top"), spec("Base  AT")], "data/prices.csv": [],
                "data/variant_aliases.csv": [dict(model_id="m", spec_variant="base at", price_variant="BASE A/T")]}
        with patch.object(build_seo, "rows", data.__getitem__), \
             patch.object(build_seo, "car_prices", lambda: {"m": {"variant": " base a/t"}}):
            self.assertEqual(build_seo.car_specs.__wrapped__()["m"]["variant"], "Base  AT")

    def test_ranges_no_fabricated_zero(self):
        for r in self.rows:
            for k, (lo, hi) in NUM.items():
                v = r[k].strip()
                if v:  # blank = unknown, never 0
                    if k == "battery_kwh" and r["powertrain"] == "HEV":
                        lo = 0.5  # self-charging hybrids carry ~1-2 kWh packs
                    if k == "range_km" and r["powertrain"] == "PHEV":
                        lo = 10  # electric-only range, e.g. 25 km for the 296 GTS
                    if k == "height_mm" and r["model_id"] == "mercedes-benz-sprinter":
                        hi = 3000  # high-roof van, 419 Business measures 2708 mm
                    self.assertTrue(lo <= float(v) <= hi, f"{r['model_id']} {k}={v}")

    def test_ev_range_names_cycle(self):
        for r in self.rows:
            if r["range_km"].strip():
                self.assertIn(r["range_cycle"], CYCLES, r)
            else:
                self.assertEqual(r["range_cycle"], "", r)
            if r["powertrain"] in EV:
                self.assertTrue(r["battery_kwh"].strip(), r)


    def test_dc_charge_states_window_and_time(self):
        for r in self.rows:
            if r["dc_charge"].strip():
                self.assertRegex(r["dc_charge"], r"\d+\s*[-–]\s*\d+\s*%", r)
                self.assertRegex(r["dc_charge"], r"\d\s*min\b", r)


class PriceYears(unittest.TestCase):
    def test_refs_and_unique_keys(self):
        path = ROOT / "data/price_years.csv"  # optional
        if not path.exists():
            self.skipTest("no data/price_years.csv")
        with open(path, newline="", encoding="utf-8") as f:
            self.assertEqual(next(csv.reader(f)), YEAR_HEADER)
        rows = read("data/price_years.csv")
        key = lambda r: tuple(r[k] for k in YEAR_HEADER[:4])
        keys = [key(r) for r in rows]
        self.assertEqual(len(keys), len(set(keys)), "duplicate keys")
        self.assertEqual(sorted(set(keys) - {key(r) for r in read("data/prices.csv")}), [], "no matching price row")
        for r in rows:
            self.assertRegex(r["model_year"] or "", r"^20\d\d$", r)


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
        for m in top(50):
            self.check_page(f"pages/models/{m}/index.html")

    def test_compare_pages(self):
        self.check_page("pages/compare/index.html")
        pairs = [p for p in (ROOT / "pages/compare").iterdir() if p.is_dir()]
        self.assertTrue(pairs, "no compare pair pages")
        for p in pairs:
            self.check_page(f"pages/compare/{p.name}/index.html")


if __name__ == "__main__":
    unittest.main()
