"""Run with python scripts/test_vehicle_details.py from repo root (standard library only)."""
import csv
import re
import unittest
from datetime import date
from functools import lru_cache
from urllib.parse import urlparse

from test_car_data import ROOT, read  # scripts/ is sys.path[0] when this file is run directly

FLAGS = "abs,ebd,stability,traction,blind_spot,rear_cross,side_curtain,front_side,tyre_monitor,rear_camera,parking_sensors,hill_start,wireless_charger,rear_vents,sunroof,cruise,leather,carplay,android_auto".split(",")
DETAIL_HEADER = ("model_id,variant,battery_type,motors,ac_kw,dc_kw,accel_s,top_kmh,cylinders,valves_per_cyl,tank_l,fuel_kmpl,doors,curb_kg,turn_radius_m,tyre,front_suspension,rear_suspension".split(",")
                 + FLAGS + "body_style,colors,maintenance,source_url,source_label,confidence,observed_on,note".split(","))
LIFECYCLE_HEADER = ("model_id,event,event_date,model_year,source_url,source_label,confidence,note,"
                    "colors,service_years,service_km,warranty_years,warranty_km").split(",")
# vehicle_details columns that carry information about the car (not identity or provenance)
USEFUL = [k for k in DETAIL_HEADER if k not in ("model_id", "variant", "source_url", "source_label", "confidence", "observed_on", "note")]
REVIEW_HEADER = "dataset,model_id,variant,source_url,confidence,observed_on,review_note".split(",")
COUNTS = {"motors": (1, 4), "cylinders": (1, 16), "valves_per_cyl": (2, 5), "doors": (2, 6)}  # whole numbers
NUM = {**COUNTS, "ac_kw": (1, 50), "dc_kw": (5, 1000), "accel_s": (1.5, 40), "top_kmh": (50, 500), "tank_l": (15, 200),
       "fuel_kmpl": (3, 150), "curb_kg": (400, 4500), "turn_radius_m": (3, 8)}
# A manufacturer, B official distributor, C editorial, D aggregator, then unresolved / conflicting
CONFIDENCE = {"A", "B", "C", "D", "Pending", "Conflict"}
EVENTS = {"launch", "facelift", "discontinued", "price_announcement", "market_reference"}
PLACEHOLDERS = {"-", "–", "—", "?", "n/a", "na", "none", "null", "nan", "tbd", "unknown"}  # unknown is an empty cell


class CsvCase(unittest.TestCase):
    def load(self, path, header):
        raw = (ROOT / path).read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"), "BOM")
        self.assertEqual(next(csv.reader(raw.decode("utf-8").splitlines())), header)
        rows = read(path)
        self.assertTrue(rows, path)
        for r in rows:
            self.assertNotIn(None, r.values(), r)  # too few columns
            self.assertNotIn(None, r, r)  # too many columns
            for v in r.values():
                self.assertEqual(v, v.strip(), r)
                self.assertNotIn(v.lower(), PLACEHOLDERS, r)
        return rows

    def check_source(self, r, date_field):
        url = r["source_url"]
        u = urlparse(url)
        self.assertIn(u.scheme, ("http", "https"), r)
        self.assertTrue(u.netloc and " " not in url, r)
        self.assertFalse(re.search(r"utm_|[?&]fbclid=|[?&]gclid=", url), r)
        self.assertIn(r["confidence"], CONFIDENCE, r)
        self.check_date(r[date_field])

    def check_date(self, v):
        self.assertRegex(v, r"^\d{4}-\d\d-\d\d$")
        date.fromisoformat(v)  # raises on impossible dates

    def check_colors(self, r):
        if r["colors"]:
            colors = r["colors"].split("|")
            self.assertTrue(all(c and c == c.strip() for c in colors), r)
            self.assertEqual(len(colors), len(set(colors)), r)


def model_ids():
    return {m["model_id"] for m in read("data/models.csv")}


@lru_cache(maxsize=None)
def variant_keys(path):
    return frozenset((t["model_id"], t.get("variant")) for t in read(path))


class VehicleDetails(CsvCase):
    @classmethod
    def setUpClass(cls):
        cls.path = "data/vehicle_details.csv"

    def setUp(self):
        self.rows = self.load(self.path, DETAIL_HEADER)

    def test_rows_match_specs(self):  # sparse: a spec without evidence has no row
        keys = [(r["model_id"], r["variant"]) for r in self.rows]
        self.assertEqual(len(keys), len(set(keys)), "duplicate variants")
        self.assertEqual(sorted(set(keys) - variant_keys("data/specs.csv")), [], "no matching spec row")
        for r in self.rows:
            self.assertTrue(any(r[k] for k in USEFUL), f"empty row: {r['model_id']} {r['variant']}")

    def test_values(self):
        for r in self.rows:
            for k in FLAGS:
                self.assertIn(r[k], ("", "Yes", "No"), f"{r['model_id']} {r['variant']} {k}")
            for k, (lo, hi) in NUM.items():
                if r[k]:  # blank = unknown, never 0
                    if k in COUNTS:
                        self.assertRegex(r[k], r"^\d+$", r)
                    self.assertTrue(lo <= float(r[k]) <= hi, f"{r['model_id']} {r['variant']} {k}={r[k]}")
            self.check_colors(r)

    def test_sources(self):
        for r in self.rows:
            self.assertTrue(r["source_label"] and r["note"], r)
            self.check_source(r, "observed_on")


class Lifecycle(CsvCase):
    def test_events(self):
        rows, models = self.load("data/model_lifecycle.csv", LIFECYCLE_HEADER), model_ids()
        keys = [tuple(r[k] for k in LIFECYCLE_HEADER[:4]) for r in rows]
        self.assertEqual(len(keys), len(set(keys)), "duplicate entries")
        for r in rows:
            self.assertIn(r["model_id"], models, r)
            self.assertIn(r["event"], EVENTS, r)
            if r["model_year"]:
                self.assertRegex(r["model_year"], r"^20\d\d$", r)  # CE, not Buddhist era
            self.assertTrue(r["source_label"], r)
            self.check_source(r, "event_date")
            self.check_colors(r)
            for k in ("service_years", "service_km", "warranty_years", "warranty_km"):
                if r[k]:
                    self.assertRegex(r[k], r"^[1-9]\d*$", r)


class SourceReview(CsvCase):
    def test_reviews(self):
        rows, models = self.load("data/source_review.csv", REVIEW_HEADER), model_ids()
        for r in rows:
            self.assertRegex(r["dataset"], r"^[a-z_]+$", r)  # a data/<dataset>.csv stem
            path = f"data/{r['dataset']}.csv"
            self.assertTrue((ROOT / path).is_file(), r)
            self.assertIn(r["model_id"], models, r)
            # spec-keyed datasets need the exact variant; elsewhere blank means the whole model
            if r["variant"] or r["dataset"] in ("specs", "vehicle_details"):
                self.assertIn((r["model_id"], r["variant"]), variant_keys(path), r)
            self.assertTrue(r["review_note"], r)
            self.check_source(r, "observed_on")


if __name__ == "__main__":
    unittest.main()
