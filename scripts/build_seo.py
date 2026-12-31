#!/usr/bin/env python3
"""Regenerate the crawlable parts of index.html and sitemap.xml from the CSVs.

Run from anywhere after each data refresh (no dependencies, standard library only):

    python scripts/build_seo.py          # rewrite index.html, pages/{brands,models,models/<id>,compare,compare/<slug>,ev,monthly,monthly/YYYY-MM}/ and sitemap.xml
    python scripts/build_seo.py --check  # exit 1 if any of them is out of date (no writes)

In index.html it rewrites only the regions between <!-- seo:NAME:start --> ... <!-- seo:NAME:end -->,
plus the JSON-LD "description"/"temporalCoverage" values. pages/ is generated whole.
"""
import csv
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import date
from functools import lru_cache
from html import escape
from pathlib import Path

from seo_cars import COMPARES  # scripts/ is sys.path[0] when this file is run directly

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://sunjirapath.github.io/thai-auto-data/"
GROUP = "pages"  # all static summary pages live here so the repo root stays small
TH_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
             "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"]
EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July",
             "August", "September", "October", "November", "December"]


@lru_cache(maxsize=None)  # callers never mutate the returned list; monthly pages re-read the same CSVs
def rows(path):
    with open(ROOT / path, newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def n(x):
    return f"{int(x):,}"


def month_names(period):
    y, m = (int(p) for p in period.split("-"))
    return f"{TH_MONTHS[m - 1]} {y + 543}", f"{EN_MONTHS[m - 1]} {y}"


def build_facts(per=None):
    market = rows("summaries/market_monthly.csv")
    ok = [r for r in market if r["status"] == "ok"]
    first = ok[0]
    last = next(r for r in ok if r["period"] == per) if per else ok[-1]
    per = last["period"]
    src = next((s for s in rows("data/sources.csv") if s["source_id"] == last["source_id"]), {})
    brands = {b["brand_id"]: b["name"] for b in rows("data/brands.csv")}
    models = {m["model_id"]: m["name"] for m in rows("data/models.csv")}
    top_b = sorted((r for r in rows("summaries/brand_monthly.csv") if r["period"] == per),
                   key=lambda r: int(r["rank"]))[:25]
    top_m = sorted((r for r in rows("summaries/model_monthly.csv") if r["period"] == per),
                   key=lambda r: int(r["rank"]))[:25]
    latest = max((r for r in market if r["status"] in ("ok", "provisional")), key=lambda r: r["period"])
    th, en = month_names(per)
    return dict(per=per, first=first["period"], total=int(last["total"]), th=th, en=en, latest=latest, complete=last,
                brands=brands, models=models, top_b=top_b, top_m=top_m, months=ok, modified=src.get("retrieved_on", ""))


def pct(v):
    return f"{float(v):+.1f}%" if v else "–"


def table(caption, head, body):
    th = "".join(f"<th scope=\"col\"{' class=\"n\"' if i >= len(head) - 2 else ''}>{h}</th>" for i, h in enumerate(head))
    return (f"<div class=\"table-wrap\"><table><caption>{caption}</caption><thead><tr>{th}</tr></thead>"
            f"<tbody>{body}</tbody></table></div>")


def b_rows(f, rs):
    return "".join(
        f"<tr><td>{r['rank']}</td><td>{escape(f['brands'].get(r['brand_id'], r['brand_id']))}</td>"
        f"<td class=\"n\">{n(r['units'])}</td><td class=\"n\">{float(r['share_pct']):.1f}%</td></tr>" for r in rs)


def m_rows(f, rs, linked=()):
    """linked: model_ids that have a static page next to the current one (pages/models/<id>/)."""
    def name(r):
        t = escape(f['models'].get(r['model_id'], r['model_id']))
        return f'<a href="{r["model_id"]}/">{t}</a>' if r["model_id"] in linked else t
    return "".join(
        f"<tr><td>{r['rank']}</td><td>{name(r)}</td>"
        f"<td>{escape(f['brands'].get(r['brand_id'], r['brand_id']))}</td>"
        f"<td class=\"n\">{n(r['units'])}</td><td class=\"n\">{float(r['share_pct']):.1f}%</td></tr>" for r in rs)


def locale_copy(th, en):
    return f'<span class="locale-copy" lang="th">{escape(th)}</span><span class="locale-copy" lang="en">{escape(en)}</span>'


def static_html(f):
    b_body, m_body = b_rows(f, f["top_b"][:10]), m_rows(f, f["top_m"][:10])
    columns = [locale_copy("ยี่ห้อ", "Brand"), locale_copy("คัน", "Vehicles"), locale_copy("ส่วนแบ่ง", "Share")]
    brand_table = table(locale_copy("10 อันดับยี่ห้อ", "Top 10 brands"), ["#", *columns], b_body)
    model_table = table(locale_copy("10 อันดับรุ่น", "Top 10 models"), ["#", locale_copy("รุ่น", "Model"), *columns], m_body)
    complete, latest = f["complete"], f["latest"]
    per, th, en = f["per"], f["th"], f["en"]
    total = n(complete["total"])
    previous = f"{int(per[:4]) - 1}{per[4:]}"
    prev_th, prev_en = month_names(previous)
    previous_total = next((int(r["total"]) for r in f["months"] if r["period"] == previous), 0)
    compare_th, compare_en = "ไม่มีข้อมูลเทียบกับปีก่อน", "Year-over-year comparison unavailable"
    if previous_total:
        yoy = 100 * (int(complete["total"]) - previous_total) / previous_total
        change = f'<b class="change{" decline" if yoy < 0 else ""}">{yoy:+.1f}%</b>'
        compare_th, compare_en = f"{change} เทียบกับ {prev_th}", f"{change} vs {prev_en}"
    leader = f["top_b"][0]
    leader_name = escape(f["brands"][leader["brand_id"]])
    leader_units = n(leader["units"])
    md = date.fromisoformat(f["modified"])
    mod_th = f"{md.day} {TH_MONTHS[md.month - 1]} {md.year + 543}"
    mod_en = f"{EN_MONTHS[md.month - 1]} {md.day}, {md.year}"
    provisional = ""
    if latest["status"] == "provisional":
        pending_period = latest["period"]
        pending_th, pending_en = month_names(pending_period)
        pending_total = n(latest["total"])
        provisional = f"""
    <div class="latest-provisional">
      <p class="note locale-copy" lang="th"><time datetime="{pending_period}">{pending_th}</time> · ยอดจดทะเบียนเบื้องต้นทั่วประเทศ <strong>{pending_total} คัน</strong> · รอข้อมูลแยกยี่ห้อและรุ่น</p>
      <p class="note locale-copy" lang="en"><time datetime="{pending_period}">{pending_en}</time> · Provisional national total <strong>{pending_total} registrations</strong> · Brand and model detail pending</p>
    </div>"""
    return f"""<section class="card" id="seoStatic" data-page="overview" aria-labelledby="seoStaticH">
    <div class="snapshot">
      <h2 id="seoStaticH">{locale_copy("ยอดจดทะเบียนทั่วประเทศ", "Nationwide registrations")} · <time datetime="{per}">{locale_copy(th, en)}</time></h2>
      <p class="locale-copy" lang="th"><strong class="latest-count">{total} <small>คัน</small></strong>{compare_th}</p>
      <p class="locale-copy" lang="en"><strong class="latest-count">{total} <small>vehicles</small></strong>{compare_en}</p>
      <p class="note locale-copy" lang="th">ยี่ห้อที่จดทะเบียนมากที่สุด <strong>{leader_name} · {leader_units} คัน</strong></p>
      <p class="note locale-copy" lang="en">Most-registered brand <strong>{leader_name} · {leader_units} vehicles</strong></p>
    </div>{provisional}
    <div class="controls">
      <a class="btn" href="#/ranking?range=custom&amp;from={per}&amp;to={per}"><span class="locale-copy" lang="th">ดูอันดับ</span><span class="locale-copy" lang="en">View rankings</span></a>
      <a class="btn" href="#/trends"><span class="locale-copy" lang="th">แนวโน้มส่วนแบ่ง</span><span class="locale-copy" lang="en">Market share trends</span></a>
      <a class="btn" href="#/report?month={per}"><span class="locale-copy" lang="th">รายงานรายเดือน</span><span class="locale-copy" lang="en">Monthly report</span></a>
      <a class="btn" href="#/ev?range=custom&amp;from={per}&amp;to={per}"><span class="locale-copy" lang="th">สถิติรถไฟฟ้า</span><span class="locale-copy" lang="en">EV statistics</span></a>
    </div>
    <details>
      <summary><span class="locale-copy" lang="th">10 อันดับยี่ห้อและรุ่น เดือน{f['th']}</span><span class="locale-copy" lang="en">Top 10 brands and models in {f['en']}</span></summary>
      <p class="note locale-copy" lang="th">ที่มา <a href="https://web.dlt.go.th/statistics/">กรมการขนส่งทางบก</a> · <a href="data/sources.csv">ทะเบียนแหล่งข้อมูล</a></p>
      <p class="note locale-copy" lang="en">Source <a href="https://web.dlt.go.th/statistics/">Department of Land Transport</a> · <a href="data/sources.csv">Source register</a></p>
      <p class="note locale-copy" lang="th">อัปเดตข้อมูลล่าสุด <time datetime="{f['modified']}">{mod_th}</time></p>
      <p class="note locale-copy" lang="en">Data last updated <time datetime="{f['modified']}">{mod_en}</time></p>
      <p class="note locale-copy" lang="th"><a href="pages/brands/">อันดับยี่ห้อ</a> · <a href="pages/models/">อันดับรุ่น</a> · <a href="pages/ev/">ยอดจดทะเบียน EV</a> · <a href="pages/compare/">เปรียบเทียบรถ</a> · <a href="pages/monthly/">ยอดจดทะเบียนรายเดือนย้อนหลัง</a> · <a href="summaries/market_monthly.csv">ยอดรายเดือน CSV</a></p>
      <p class="note locale-copy" lang="en"><a href="#/ranking?rank=brand&amp;range=custom&amp;from={per}&amp;to={per}&amp;lang=en">Brand rankings</a> · <a href="#/ranking?rank=model&amp;range=custom&amp;from={per}&amp;to={per}&amp;lang=en">Model rankings</a> · <a href="#/powertrain?range=custom&amp;from={per}&amp;to={per}&amp;lang=en">EV registrations</a> · <a href="pages/compare/">Car comparisons</a> · <a href="pages/monthly/">Monthly archive (Thai and English)</a> · <a href="summaries/market_monthly.csv">Monthly totals CSV</a></p>
      <div class="two">
        <div>{brand_table}</div>
        <div>{model_table}</div>
      </div>
    </details>
  </section>"""


def home_meta(f):
    latest = f["latest"]
    th, _ = month_names(latest["period"])
    title = escape(f"ยอดจดทะเบียนรถยนต์ล่าสุด {th} รวม {n(latest['total'])} คัน | thai-auto-data")
    coverage = ("ยอดรวมเบื้องต้น รอข้อมูลยี่ห้อและรุ่น" if latest["status"] == "provisional"
                else "ดูอันดับยี่ห้อ รุ่น และยอดจดทะเบียน EV")
    desc = escape(f"{th} ไทยจดทะเบียนรถยนต์ใหม่ {n(latest['total'])} คัน (ร.ย.1–3) "
                  f"จากกรมการขนส่งทางบก {coverage} พร้อม CSV")
    return f"""<title>{title}</title>
<meta name="description" content="{desc}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">"""


def json_str(s):
    return json.dumps(s, ensure_ascii=False)


def description(f):
    return (f"ยอดจดทะเบียนรถยนต์ใหม่ในประเทศไทยรายเดือน (ร.ย.1–3) แยกยี่ห้อ รุ่น จังหวัด และเชื้อเพลิง ตั้งแต่ {f['first']} ถึง {f['per']} "
            f"จากกรมการขนส่งทางบก พร้อมราคารถจากเว็บไซต์ผู้ผลิต (บางรุ่นใช้แหล่งไม่ทางการและระบุว่ายังไม่ยืนยัน) เป็นยอดจดทะเบียน ไม่ใช่ยอดขาย. "
            f"Monthly new vehicle registrations in Thailand (DLT categories RY1-RY3) by brand, model, province and fuel type "
            f"from {f['first']} to {f['per']}, with prices from official manufacturer websites (non-official sources marked unverified). Registrations, not sales. "
            f"Missing data is left empty, never 0.")


RAW = "https://raw.githubusercontent.com/sunJirapath/thai-auto-data/main/"


def fuel_mix(f):
    codes = {r["fuel_th"]: r for r in rows("data/fuel_types.csv")}  # KeyError = a new fuel string: add it to fuel_types.csv
    mix, bev = Counter(), Counter()
    for r in rows(f"data/registrations_by_fuel/{f['per']}.csv"):
        k, c = codes[r["fuel"]], int(r["count"])
        mix[k["label_th"], k["label_en"]] += c
        if k["fuel_code"] == "bev":
            bev[r["brand_raw"]] += c
    t, b = sum(mix.values()), sum(bev.values())
    assert t == f["total"], "fuel file does not add up to the market total"
    fuel = "".join(f"<tr><td>{th} <span class=\"sub\" lang=\"en\">{en}</span></td><td class=\"n\">{n(u)}</td>"
                   f"<td class=\"n\">{u / t * 100:.1f}%</td></tr>" for (th, en), u in mix.most_common())
    top = "".join(f"<tr><td>{i}</td><td>{escape(name)}</td><td class=\"n\">{n(u)}</td><td class=\"n\">{u / b * 100:.1f}%</td></tr>"
                  for i, (name, u) in enumerate(bev.most_common(10), 1))
    period = f"{f['th']} · {f['en']}"
    t1 = table(f"แยกตามเชื้อเพลิง · Registrations by fuel · {period}", ["Fuel · เชื้อเพลิง", "Vehicles · คัน", "Share · ส่วนแบ่ง"], fuel)
    t2 = table(f"10 อันดับยี่ห้อ EV · Top 10 BEV brands · {period}", ["#", "Brand · ยี่ห้อ", "Vehicles · คัน", "Share of BEV · ส่วนแบ่ง"], top)
    return f"<div class=\"two\"><div>{t1}</div><div>{t2}</div></div>"


def pages(f):
    def one(h1, what_th, what_en, desc, body, app, csv):
        return dict(h1=h1, app=app, csv=csv, body=body, desc=desc,
                    th=f"{what_th} {f['th']} จากทั้งหมด {n(f['total'])} คัน (ร.ย.1–3) เป็นยอดจดทะเบียน ไม่ใช่ยอดขาย",
                    en=f"{what_en} in {f['en']}, out of {n(f['total'])} new vehicles (DLT categories RY1–3). Registrations, not sales.")
    cap = lambda s: f"{s} · {f['th']} · {f['en']}"
    return {
        "brands": one(f"ยอดจดทะเบียนรถยนต์ใหม่ แยกตามยี่ห้อ {f['th']} · Top car brands", "25 ยี่ห้อที่จดทะเบียนใหม่มากที่สุดในเดือน", "The 25 brands with the most new registrations",
                      f"อันดับ 25 ยี่ห้อรถยนต์ใหม่ที่จดทะเบียนมากที่สุดในไทย {f['th']} · Top 25 car brands by new registrations, {f['en']}",
                      table(cap("Top 25 brands · 25 อันดับยี่ห้อ"), ["#", "Brand · ยี่ห้อ", "Vehicles · คัน", "Share · ส่วนแบ่ง"], b_rows(f, f["top_b"])),
                      f"#/ranking?range=custom&amp;from={f['per']}&amp;to={f['per']}", ["summaries/brand_monthly.csv", "data/brands.csv"]),
        "models": one(f"ยอดจดทะเบียนรถยนต์ใหม่ แยกตามรุ่น {f['th']} · Top car models", "25 รุ่นที่จดทะเบียนใหม่มากที่สุดในเดือน", "The 25 models with the most new registrations",
                      f"อันดับ 25 รุ่นรถยนต์ใหม่ที่จดทะเบียนมากที่สุดในไทย {f['th']} · Top 25 car models by new registrations, {f['en']}",
                      table(cap("Top 25 models · 25 อันดับรุ่น"), ["#", "Model · รุ่น", "Brand · ยี่ห้อ", "Vehicles · คัน", "Share · ส่วนแบ่ง"], m_rows(f, f["top_m"], car_models(f)))
                      + models_hub(f),
                      f"#/ranking?rank=model&amp;range=custom&amp;from={f['per']}&amp;to={f['per']}", ["summaries/model_monthly.csv", "data/models.csv"]),
        "ev": one(f"ยอดจดทะเบียนรถยนต์ไฟฟ้า EV และเชื้อเพลิง {f['th']} · EV and fuel mix", "สัดส่วนรถยนต์ใหม่ตามเชื้อเพลิง (BEV, HEV, PHEV, ดีเซล, เบนซิน) ในเดือน", "New registrations by fuel type, with the leading EV brands",
                  f"รถยนต์ใหม่จดทะเบียนตามเชื้อเพลิง (BEV, HEV, PHEV, ดีเซล, เบนซิน) และยี่ห้อ EV อันดับต้น {f['th']} · Thai registrations by fuel, {f['en']}",
                  fuel_mix(f), f"#/powertrain?range=custom&amp;from={f['per']}&amp;to={f['per']}", [f"data/registrations_by_fuel/{f['per']}.csv", "data/fuel_types.csv"]),
    }


def monthly(f):
    """One page per data month (long-tail queries like "ยอดจดทะเบียนรถยนต์ มีนาคม 2569") plus a hub table."""
    periods = [r["period"] for r in f["months"]]
    hub_rows, out = "", {}
    for i, per in enumerate(periods):
        m = build_facts(per)
        r, t = m["complete"], n(m["total"])
        mom = f" · {pct(r['mom_pct'])} เทียบเดือนก่อน" if r["mom_pct"] else ""
        yoy = f" · {pct(r['yoy_pct'])} เทียบปีก่อน" if r["yoy_pct"] else ""
        nav = " · ".join(x for x in (
            f'<a href="../{periods[i - 1]}/">← {month_names(periods[i - 1])[0]}</a>' if i else "",
            f'<a href="../{periods[i + 1]}/">{month_names(periods[i + 1])[0]} →</a>' if i + 1 < len(periods) else "",
            '<a href="../">ยอดจดทะเบียนรายเดือนย้อนหลัง</a>') if x)
        period_label = f"{m['th']} · {m['en']}"
        body = (f'<p class="note">{nav}</p>'
                + table(f"10 อันดับยี่ห้อ · Top 10 brands · {period_label}", ["#", "Brand · ยี่ห้อ", "Vehicles · คัน", "Share · ส่วนแบ่ง"], b_rows(m, m["top_b"][:10]))
                + table(f"10 อันดับรุ่น · Top 10 models · {period_label}", ["#", "Model · รุ่น", "Brand · ยี่ห้อ", "Vehicles · คัน", "Share · ส่วนแบ่ง"], m_rows(m, m["top_m"][:10])))
        out[f"monthly/{per}"] = dict(
            h1=f"ยอดจดทะเบียนรถยนต์ใหม่ในประเทศไทย {m['th']} รวม {t} คัน",
            app=f"#/ranking?range=custom&amp;from={per}&amp;to={per}", body=body,
            csv=["summaries/market_monthly.csv", "summaries/brand_monthly.csv", "summaries/model_monthly.csv"],
            desc=f"ยอดจดทะเบียนรถยนต์ใหม่ในไทย {m['th']} รวม {t} คัน (ร.ย.1–3) พร้อมอันดับยี่ห้อและรุ่น จากกรมการขนส่งทางบก · Thai new car registrations, {m['en']}",
            th=f"{m['th']} มีรถยนต์ใหม่จดทะเบียนทั่วประเทศ {t} คัน (ร.ย.1–3){mom}{yoy} เป็นยอดจดทะเบียน ไม่ใช่ยอดขาย",
            en=f"Thailand registered {t} new vehicles (DLT categories RY1–3) in {m['en']}. Registrations, not sales.")
        hub_rows = (f'<tr><td><a href="{per}/">{m["th"]}</a></td><td class="n">{t}</td>'
                    f'<td class="n">{pct(r["mom_pct"])}</td><td class="n">{pct(r["yoy_pct"])}</td></tr>') + hub_rows
    span = f"{month_names(periods[0])[0]} – {f['th']}"
    hub = dict(
        h1=f"ยอดจดทะเบียนรถยนต์ใหม่รายเดือน ย้อนหลัง {span}", app="#/overview", csv=["summaries/market_monthly.csv"],
        body=table("ยอดรวมรายเดือน · Monthly totals (เดือนล่าสุดอยู่บนสุด)", ["Month · เดือน", "Vehicles · คัน", "MoM · เทียบเดือนก่อน", "YoY · เทียบปีก่อน"], hub_rows),
        desc=f"ตารางยอดจดทะเบียนรถยนต์ใหม่ในไทยรายเดือน {span} ทั้งหมด {len(periods)} เดือน จากกรมการขนส่งทางบก · Monthly Thai new car registrations",
        th=f"ยอดจดทะเบียนรถยนต์ใหม่ทั่วประเทศรายเดือน {span} (ร.ย.1–3) กดชื่อเดือนเพื่อดูอันดับยี่ห้อและรุ่น เป็นยอดจดทะเบียน ไม่ใช่ยอดขาย",
        en=f"Monthly new vehicle registrations in Thailand, {month_names(periods[0])[1]} to {f['en']} (DLT categories RY1–3). Registrations, not sales.")
    return {"monthly": hub, **dict(reversed(out.items()))}


BODY = {"sedan": "ซีดาน", "suv": "เอสยูวี", "hatchback": "แฮตช์แบ็ก", "pickup": "กระบะ", "mpv": "เอ็มพีวี",
        "ppv": "พีพีวี", "van": "รถตู้", "sports": "สปอร์ต", "wagon": "แวกอน"}
SPEC = [("engine_cc", "Engine · เครื่องยนต์", "{} cc"), ("power_kw", "Power · กำลัง", "{} kW"), ("torque_nm", "Torque · แรงบิด", "{} N·m"),
        ("seats", "Seats · ที่นั่ง", "{}"), ("battery_kwh", "Battery · แบตเตอรี่", "{} kWh")]


def clip(s, k=150):  # the meta description check counts the escaped text, so keep slack under 160
    return s if len(s) <= k else s[:k - 1] + "…"


@lru_cache(maxsize=None)
def car_stats():
    by = defaultdict(list)
    for r in rows("summaries/model_monthly.csv"):
        by[r["model_id"]].append((r["period"], int(r["units"]), int(r["rank"])))
    return {k: sorted(v) for k, v in by.items()}


def history_only(r):
    """Same as historyOnly() in site/variants.js."""
    return "[history-only]" in (r.get("note") or "")


def current_low(price_rows):
    """Same as priceRange(id, true)[0] in site/app.js: newest list row per variant first, then verified only, then lowest."""
    latest = {}
    for r in price_rows:
        if r["price_type"] != "list" or history_only(r):
            continue
        k = (r["model_id"], r["variant"])
        when = (r["effective_from"] or r["published_on"] or r["observed_on"], r["observed_on"])
        if k not in latest or when > latest[k][0]:
            latest[k] = (when, r)
    best = {}
    for (mid, _), (_, r) in latest.items():
        if r["status"] == "verified" and r["price_thb"] and (mid not in best or int(r["price_thb"]) < int(best[mid]["price_thb"])):
            best[mid] = r
    return best


@lru_cache(maxsize=None)
def car_prices():
    """Lowest current verified list price per model (not an all-time low; promos never headline a page)."""
    return current_low(rows("data/prices.csv"))


def norm(name):
    """Trim-name key, same as norm() in site/variants.js."""
    return " ".join((name or "").split()).lower()


@lru_cache(maxsize=None)
def car_specs():
    """One representative trim per model (the cheapest priced trim when it has specs). Blank = unknown. Needs an explicit source."""
    if not (ROOT / "data/specs.csv").exists():
        return {}
    price, out, best = car_prices(), {}, {}
    listed = {(r["model_id"], norm(r["variant"])) for r in rows("data/prices.csv") if r["price_type"] == "list" and not history_only(r)}
    aliases = {(r["model_id"], norm(r["spec_variant"])): norm(r["price_variant"])
               for r in rows("data/variant_aliases.csv")} if (ROOT / "data/variant_aliases.csv").exists() else {}
    for r in rows("data/specs.csv"):
        if not r["source_url"]:
            continue
        mid, k = r["model_id"], norm(r["variant"])
        want = norm(price.get(mid, {}).get("variant"))
        # An exact trim beats an alias, and a name that is itself a listed trim is never aliased (site/variants.js).
        rank = 0 if not want else 2 if k == want else int((mid, k) not in listed and aliases.get((mid, k)) == want)
        if mid not in out or rank > best[mid]:
            out[mid], best[mid] = r, rank
    return out


def spec_rows(s):
    if not s:
        return []
    out = [("Trim · รุ่นย่อย", escape(s["variant"]))] if s["variant"] else []
    if s["powertrain"]:
        out.append(("Powertrain · ระบบขับเคลื่อน", escape(s["powertrain"])))
    for k, label, fmt in SPEC:
        if s[k]:
            out.append((label, fmt.format(escape(s[k]))))
        if k == "torque_nm" and s["length_mm"] and s["width_mm"] and s["height_mm"]:
            out.append(("L × W × H · ขนาด", f"{escape(s['length_mm'])} × {escape(s['width_mm'])} × {escape(s['height_mm'])} mm"))
    if s["range_km"]:
        out.append(("Range · ระยะทางวิ่ง", f"{escape(s['range_km'])} km" + (f" ({escape(s['range_cycle'])})" if s["range_cycle"] else "")))
    return out


def car_models(f):
    """Every model with sourced specs, plus those with 3+ months and 200+ registrations or a verified price."""
    st, pr, sp = car_stats(), car_prices(), car_specs()
    return {m["model_id"]: m for m in rows("data/models.csv")
            if m["model_id"] in sp or (m["model_id"] in st and
            ((len(st[m["model_id"]]) >= 3 and sum(u for _, u, _ in st[m["model_id"]]) >= 200) or m["model_id"] in pr))}


def car_name(f, m):
    b, nm = f["brands"].get(m["brand_id"], m["brand_id"]), m["name"]
    return nm if nm.lower().startswith(b.lower()) else f"{b} {nm}"


def car_sum(f, mid):
    s, last12 = car_stats().get(mid, []), {r["period"] for r in f["months"][-12:]}  # specs-only models may have no rows
    return dict(total=sum(u for _, u, _ in s), months=len(s), first=s[0][0] if s else "", last=s[-1][0] if s else "", rows=s,
                now={p: (u, k) for p, u, k in s}.get(f["per"]), y12=sum(u for p, u, _ in s if p in last12),
                n12=sum(p in last12 for p, _, _ in s), peak=max(s, key=lambda x: x[1], default=None))


def valid_compares(f):
    keep = car_models(f)
    ok = lambda mid: mid in keep and car_sum(f, mid)["n12"] >= 3  # discontinued models make stale comparisons
    return [c for c in COMPARES if c[1] != c[2] and ok(c[1]) and ok(c[2])]


def mlabel(p):
    th, en = month_names(p)
    return f"{th} · {en}"


def price_text(mid):
    p = car_prices().get(mid)
    return f"฿{n(p['price_thb'])} ({escape(p['variant'])})" if p else "–"


SPEC_LABELS = ["Powertrain · ระบบขับเคลื่อน", *(label for _, label, _ in SPEC[:3]), "L × W × H · ขนาด",
               *(label for _, label, _ in SPEC[3:]), "Range · ระยะทางวิ่ง"]  # order of spec_rows()


def source_link(url, label):
    return f'<a href="{escape(url)}" rel="nofollow">{escape(label)}</a>'


def price_source(mid):
    p = car_prices().get(mid)
    return f"{source_link(p['source_url'], p['source_publisher'] or 'source')}, {p['observed_on']}" if p else "–"


def spec_links(s, fallback="source"):
    extra = s.get("supplement_url")  # optional column
    return (source_link(s["source_url"], s["source_label"] or fallback)
            + (f" · {source_link(extra, 'supplement · แหล่งเสริม')}" if extra else ""))


def spec_source(s):
    if not s:
        return "–"
    return f"{escape(s['variant'] or '–')}<br>{spec_links(s)}"


def models_hub(f):
    keep = car_models(f)
    links = " · ".join(f'<a href="{mid}/">{escape(car_name(f, m))}</a>' for mid, m in sorted(keep.items(), key=lambda x: car_name(f, x[1])))
    return (f'<details><summary>หน้ารายรุ่น · All {len(keep)} model pages</summary><p class="note">{links}</p></details>'
            '<p class="note"><a href="../compare/">เปรียบเทียบรถ · Car comparisons</a></p>')


def cars(f):
    """pages/models/<id>/ for every model with enough data and pages/compare/<slug>/ for the curated pairs plus a hub."""
    keep, pr, sp = car_models(f), car_prices(), car_specs()
    names = {mid: car_name(f, m) for mid, m in keep.items()}
    cmps = valid_compares(f)
    out = {}
    for mid, m in keep.items():
        s, nm, p, spec = car_sum(f, mid), escape(names[mid]), pr.get(mid), spec_rows(sp.get(mid))
        brand = f["brands"].get(m["brand_id"], m["brand_id"])
        body = BODY.get(m["body_type"])
        facts = [("Brand · ยี่ห้อ", escape(brand))]
        if m["body_type"]:
            facts.append(("Body type · ประเภทตัวถัง", f"{m['body_type']}" + (f" · {body}" if body else "")))
        facts.append((f"{f['th']} · {f['en']}", f"{n(s['now'][0])} · #{s['now'][1]}" if s["now"] else "ไม่มีข้อมูลเดือนนี้ · no data this month"))
        if s["n12"]:
            facts.append(("12 months · 12 เดือนล่าสุด", f"{n(s['y12'])} ({s['n12']}/12)"))
        if s["rows"]:
            facts += [("All months with data · ทุกเดือนที่มีข้อมูล", f"{n(s['total'])} ({s['months']})"),
                      ("Peak month · เดือนสูงสุด", f"{mlabel(s['peak'][0])}: {n(s['peak'][1])}"),
                      ("Data span · ช่วงข้อมูล", f"{s['first']} – {s['last']}")]
        if p:
            facts.append(("Starting price (verified) · ราคาเริ่มต้นที่ยืนยันแล้ว", price_text(mid)))
        years = defaultdict(list)
        for per, u, _ in s["rows"]:
            years[per[:4]].append(u)
        yr = "".join(f"<tr><td>{y}</td><td>{len(v)}</td><td class=\"n\">{n(sum(v))}</td><td class=\"n\">{n(sum(v) // len(v))}</td></tr>" for y, v in sorted(years.items(), reverse=True))
        spec_s = sp.get(mid)
        peers = [x for x in sorted(keep, key=lambda x: -car_sum(f, x)["total"]) if keep[x]["brand_id"] == m["brand_id"] and x != mid][:8]
        mine = [c for c in cmps if mid in c[1:3]]
        links = " · ".join([f'<a href="../{x}/">{escape(names[x])}</a>' for x in peers]
                           + [f'<a href="../../compare/{c[0]}/">{escape(names[c[1]])} vs {escape(names[c[2]])}</a>' for c in mine])
        notes = ""
        if p:
            notes += (f'<p class="note">ราคาเริ่มต้น · Starting price: {escape(p["variant"])} ฿{n(p["price_thb"])} (list price), '
                      f'<a href="{escape(p["source_url"])}" rel="nofollow">{escape(p["source_publisher"] or "source")}</a>, observed {p["observed_on"]}. '
                      f'ราคาเป็นข้อมูลจากแหล่งที่ระบุ ไม่รวมโปรโมชันชั่วคราว · Not a promotion; check the dealer for today\'s price.</p>')
        if spec:
            notes += (f'<p class="note">สเปกรุ่นตัวแทน · Representative trim; blank = unknown. Source: '
                      f'{spec_links(spec_s, spec_s["source_url"])}</p>')
        csvs = ["summaries/model_monthly.csv"] + (["data/prices.csv"] if p else []) + (["data/specs.csv"] if spec else [])
        th = f"{names[mid]} จดทะเบียนใหม่ {n(s['total'])} คันใน {s['months']} เดือนที่มีข้อมูล" + (f" ({n(s['y12'])} คันใน 12 เดือนล่าสุด)" if s["n12"] else "")
        en = f"{names[mid]}: {n(s['total'])} new registrations across {s['months']} months with data" + (f", {n(s['y12'])} in the latest 12 months" if s["n12"] else "")
        if not s["rows"]:  # unknown, never "0 registrations"
            th, en = f"{names[mid]} ยังไม่มีข้อมูลยอดจดทะเบียนรายรุ่น", f"{names[mid]}: no model-level registration data yet"
        car = {"@context": "https://schema.org", "@type": "Car", "name": names[mid], "brand": {"@type": "Brand", "name": brand},
               "url": f"{SITE}{GROUP}/models/{mid}/", **({"bodyType": m["body_type"]} if m["body_type"] else {}),
               **({"additionalProperty": [{"@type": "PropertyValue", "name": "Verified starting price (THB)", "value": int(p["price_thb"])}]} if p else {})}
        out[f"models/{mid}"] = dict(
            h1=f"{names[mid]} ยอดจดทะเบียน{' ราคา' if p else ''}{' สเปก' if spec else ''}ในไทย · Thailand registrations", app=f"#/model/{mid}", csv=csvs, ld=[car],
            desc=clip(f"{names[mid]} ยอดจดทะเบียนไทย {n(s['total']) + ' คัน' if s['rows'] else 'ยังไม่มีข้อมูล'}" + (f" ราคาเริ่มต้น ฿{n(p['price_thb'])}" if p else "") + f" · {names[mid]} Thai registrations" + (", price" if p else "") + (", specs" if spec else "")),
            th=th + " เป็นยอดจดทะเบียน ไม่ใช่ยอดขาย", en=en + ". Registrations, not sales. Months without data are unknown, not zero.",
            links=f'{links} · ' if links else "",
            body=table(f"{nm} · สถิติ · Key facts", ["Item · รายการ", "Value · ค่า"], "".join(f"<tr><td>{a}</td><td class=\"n\">{b}</td></tr>" for a, b in facts))
            + table(f"{nm} · รายปี · By year", ["Year · ปี", "Months · เดือน", "Vehicles · คัน", "Avg/month · เฉลี่ยต่อเดือน"], yr)
            + (table(f"{nm} · สเปก · Specs", ["Item · รายการ", "Value · ค่า"], "".join(f"<tr><td>{a}</td><td class=\"n\">{b}</td></tr>" for a, b in spec)) if spec else "")
            + notes + f'<p class="note"><a href="../">อันดับรุ่น · Model rankings</a> · <a href="../../compare/">เปรียบเทียบรถ · Compare cars</a></p>')
    rows_ = ""
    for slug, a, b, ang_th, ang_en in cmps:
        sa, sb, na, nb = car_sum(f, a), car_sum(f, b), escape(names[a]), escape(names[b])
        r = [("Brand · ยี่ห้อ", escape(f["brands"].get(keep[a]["brand_id"], "")), escape(f["brands"].get(keep[b]["brand_id"], ""))),
             ("Body type · ตัวถัง", escape(keep[a]["body_type"] or "–"), escape(keep[b]["body_type"] or "–")),
             (f"{f['th']} · {f['en']}", *(f"{n(x['now'][0])} · #{x['now'][1]}" if x["now"] else "–" for x in (sa, sb))),
             ("12 months · 12 เดือนล่าสุด", *(f"{n(x['y12'])} ({x['n12']}/12)" for x in (sa, sb))),
             ("All months with data · ทุกเดือนที่มีข้อมูล", n(sa["total"]), n(sb["total"])),
             ("Peak month · เดือนสูงสุด", *(f"{x['peak'][0]}: {n(x['peak'][1])}" for x in (sa, sb))),
             ("Starting price (verified) · ราคาเริ่มต้นที่ยืนยันแล้ว", price_text(a), price_text(b))]
        r.append(("Price source · แหล่งราคา", price_source(a), price_source(b)))
        da, db = dict(spec_rows(sp.get(a))), dict(spec_rows(sp.get(b)))
        r += [(k, da.get(k, "–"), db.get(k, "–")) for k in SPEC_LABELS if k in da or k in db]  # "–" for the side that lacks it
        r.append(("Spec source · แหล่งสเปก", spec_source(sp.get(a)), spec_source(sp.get(b))))
        lead_th, lead_en = (na, nb) if sa["y12"] >= sb["y12"] else (nb, na)
        lead_th = "เท่ากัน" if sa["y12"] == sb["y12"] else f"{lead_th} นำ"
        lead_en = "level" if sa["y12"] == sb["y12"] else f"{lead_en} ahead"
        out[f"compare/{slug}"] = dict(
            h1=f"เปรียบเทียบ {names[a]} กับ {names[b]} · {names[a]} vs {names[b]} in Thailand", app=f"#/compare/{a},{b}",
            csv=["summaries/model_monthly.csv"] + (["data/prices.csv"] if a in pr or b in pr else []) + (["data/specs.csv"] if sp.get(a) or sp.get(b) else []),
            ld=[{"@context": "https://schema.org", "@type": "ItemList", "itemListElement": [
                {"@type": "ListItem", "position": i, "url": f"{SITE}{GROUP}/models/{x}/", "name": names[x]} for i, x in enumerate((a, b), 1)]}],
            desc=clip(f"{ang_th}: {names[a]} vs {names[b]} 12 เดือน {n(sa['y12'])} / {n(sb['y12'])} คัน · {names[a]} vs {names[b]} Thai registrations" + (", price" if a in pr or b in pr else "")),
            th=f"{ang_th}: {names[a]} จดทะเบียน {n(sa['y12'])} คัน และ {names[b]} {n(sb['y12'])} คันในช่วง 12 เดือนล่าสุด ({lead_th}) เป็นยอดจดทะเบียน ไม่ใช่ยอดขาย",
            en=f"{ang_en}: {names[a]} registered {n(sa['y12'])} and {names[b]} {n(sb['y12'])} new vehicles in the latest 12 months ({lead_en}). Registrations, not sales; unknown values shown as –.",
            links=f'<a href="../">เปรียบเทียบอื่น · More comparisons</a> · <a href="../../models/{a}/">{na}</a> · <a href="../../models/{b}/">{nb}</a> · ',
            body=table(f"{na} vs {nb} · เทียบข้อมูล · Side by side", ["Item · รายการ", na, nb], "".join(f"<tr><td>{x}</td><td class=\"n\">{y}</td><td class=\"n\">{z}</td></tr>" for x, y, z in r)))
        rows_ += f'<tr><td><a href="{slug}/">{na} vs {nb}</a></td><td>{ang_th} · {ang_en}</td></tr>'
    if cmps:
        out["compare"] = dict(
            h1="เปรียบเทียบรถในไทย · Thai car comparisons",app="#/compare/", csv=["summaries/model_monthly.csv", "data/prices.csv"],
            desc=clip(f"เปรียบเทียบรถ {len(cmps)} คู่ในไทย ยอดจดทะเบียน ราคา สเปก · {len(cmps)} head-to-head Thai car comparisons"),
            th=f"รวม {len(cmps)} คู่รถที่เราคัดมา เทียบยอดจดทะเบียนจากกรมการขนส่งทางบกและราคาเริ่มต้นที่ยืนยันแล้ว",
            en=f"{len(cmps)} curated head-to-head comparisons of cars sold in Thailand, using DLT registrations and verified starting prices.",
            body=table("Comparisons · รายการเปรียบเทียบ", ["Comparison · คู่เปรียบเทียบ", "Angle · ประเด็น"], rows_))
    return out


def page_html(slug, p):
    url, title = f"{SITE}{GROUP}/{slug}/", f"{p['h1']} · thai-auto-data"
    up = "../" * (slug.count("/") + 2)  # path from this page back to the repo root
    ld = json_str({"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "thai-auto-data", "item": SITE},
        {"@type": "ListItem", "position": 2, "name": p["h1"], "item": url}]})
    csv = " · ".join(f"<a href=\"{RAW}{c}\">{c}</a>" for c in p["csv"])
    extra_ld = "".join(f'\n<script type="application/ld+json">{json_str(x)}</script>' for x in p.get("ld", []))
    share_script = ('<script>if (location.hash.startsWith("#/ranking?")) location.replace("../../" + location.hash);</script>'
                    if slug in {"brands", "models"} else "")
    social_desc = escape({
        "brands": "อันดับยี่ห้อรถจดทะเบียนใหม่ในไทย · Thai car brand rankings by new registrations. Source: DLT.",
        "models": "อันดับรุ่นรถจดทะเบียนใหม่ในไทย · Thai car model rankings by new registrations. Source: DLT.",
        "ev": p["desc"],
    }.get(slug, p["desc"]))
    social_title = {
        "brands": "อันดับยี่ห้อรถจดทะเบียนใหม่ในไทย · Thai car brand rankings · thai-auto-data",
        "models": "อันดับรุ่นรถจดทะเบียนใหม่ในไทย · Thai car model rankings · thai-auto-data",
    }.get(slug, title)
    return f"""<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(title)}</title>
<meta name="description" content="{escape(p['desc'])}">
<link rel="canonical" href="{url}">
<link rel="alternate" hreflang="th" href="{url}">
<link rel="alternate" hreflang="x-default" href="{url}">
<meta property="og:type" content="website">
<meta property="og:title" content="{escape(social_title)}">
<meta property="og:description" content="{social_desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}site/og-image.png?v=2">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Thai new-vehicle registrations · ยอดจดทะเบียนรถใหม่ในไทย">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{escape(social_title)}">
<meta name="twitter:description" content="{social_desc}">
<meta name="twitter:image" content="{SITE}site/og-image.png?v=2">
<meta name="twitter:image:alt" content="Thai new-vehicle registrations · ยอดจดทะเบียนรถใหม่ในไทย">
<meta property="og:locale" content="th_TH">
<link rel="icon" href="{up}site/favicon.svg?v=2" type="image/svg+xml">
<link rel="apple-touch-icon" href="{up}site/icon-192.png?v=2">
<script src="{up}site/theme.js"></script>
<script defer src="{up}site/mobile-nav.js" data-root="{up}"></script>
<script defer src="{up}site/search.js" data-root="{up}"></script>
<script defer src="{up}site/tables.js?v=2"></script>
<script defer src="{up}site/analytics.js"></script>
<link rel="stylesheet" href="{up}site/style.css?v=47">
{share_script}
<script type="application/ld+json">{ld}</script>{extra_ld}
</head>
<body>
<main style="max-width:1000px;margin:0 auto;padding:16px">
<section class="card">
  <a class="brand" href="{up}"><img src="{up}site/favicon.svg?v=2" width="32" height="32" alt="">Thai Auto Data</a>
  <div class="global-search" id="globalSearch" role="search" hidden></div>
  <button type="button" id="themeToggle" hidden></button>
  <h1>{p['h1']}</h1>
  <p>{p['th']}</p>
  <p lang="en">{p['en']}</p>
  <p><a class="btn" href="{up}{p['app']}">ดูแบบโต้ตอบ · Open in the interactive dashboard</a></p>
  {p['body']}
  <p class="note">Source: Department of Land Transport (กรมการขนส่งทางบก), new registrations RY1–3 · CC BY 4.0 · CSV: {csv}</p>
  <p class="note">{p.get('links', '')}<a href="{up}">ยอดจดทะเบียนรถยนต์ล่าสุดทั่วประเทศ</a></p>
</section>
</main>
</body>
</html>
"""


def region(html, name, body):
    pat = re.compile(rf"(<!-- seo:{name}:start -->).*?(<!-- seo:{name}:end -->)", re.S)
    assert pat.search(html), f"marker seo:{name} missing in index.html"
    return pat.sub(lambda m: f"{m.group(1)}\n  {body}\n  {m.group(2)}", html, count=1)


def build_index(html, f):
    html = region(html, "head", home_meta(f))
    html = region(html, "static", static_html(f))
    html = re.sub(r'("description": )"[^"\n]*(?:\\.[^"\n]*)*"(,\n "url")',
                  lambda m: m.group(1) + json_str(description(f)) + m.group(2), html, count=1)
    html, k = re.subn(r'(?: "dateModified": "[^"]*",\n)?( "temporalCoverage": )"[^"]*"',
                      lambda m: f' "dateModified": "{f["modified"]}",\n{m.group(1)}"{f["first"]}/{f["per"]}"', html, count=1)
    assert k == 1, "temporalCoverage not found"
    return html


def build_sitemap(xml, urls, changed, today):
    # Only indexable pages. Hash routes (#/…) are one URL to Google, llms.txt is not a page.
    # A URL keeps its old lastmod unless its content changed (or it is new).
    old = dict(re.findall(r"<loc>([^<]*)</loc>\s*<lastmod>([^<]*)</lastmod>", xml))
    body = "".join(f"  <url>\n    <loc>{u}</loc>\n    <lastmod>{today if u in changed or u not in old else old[u]}</lastmod>\n"
                   f"    <changefreq>monthly</changefreq>\n  </url>\n" for u in urls)
    return re.sub(r"(<urlset[^>]*>\n).*?(</urlset>)", lambda m: m.group(1) + body + m.group(2), xml, count=1, flags=re.S)


def province_ev():
    """Build a compact province breakdown with the rest of each data refresh."""
    totals = Counter()
    lines = ["period,province_iso,RY1,RY2,RY3"]
    for province in rows("data/provinces.csv"):
        iso = province["province_iso"]
        counts = Counter()
        periods = set()
        with (ROOT / "summaries/areas" / f"{iso}.csv").open(encoding="utf-8") as src:
            for r in csv.DictReader(src):
                if r["kind"] == "f":
                    periods.add(r["period"])
                    if r["id"] == "bev":
                        counts[r["period"], r["category"]] += int(r["units"])
                        totals[r["period"], r["category"]] += int(r["units"])
        for p in sorted(periods):
            lines.append(",".join([p, iso] + [str(counts[p, c]) for c in ("RY1", "RY2", "RY3")]))
    national = Counter({(r["period"], r["category"]): int(r["units"])
                        for r in rows("summaries/areas/all.csv") if r["kind"] == "f" and r["id"] == "bev"})
    assert totals == national, "Provincial BEV totals differ from national data"
    return "\n".join(lines) + "\n"


def main():
    check = "--check" in sys.argv
    row = lambda day, thb, status: dict(model_id="m", variant="v", price_type="list", price_thb=thb, effective_from="",
                                        published_on="", observed_on=day, status=status)
    assert not current_low([row("2026-01-01", "1", "verified"), row("2026-02-01", "2", "unverified")]), "stale price resurfaced"
    past = dict(row("2026-03-01", "0", "verified"), note="x [history-only]")
    assert current_low([row("2026-01-01", "1", "verified"), past])["m"]["price_thb"] == "1" and not current_low([past]), "history-only price is current"
    assert len({c[0] for c in COMPARES}) == len({frozenset(c[1:3]) for c in COMPARES}) == len(COMPARES), "duplicate comparison"
    f = build_facts()
    idx_p, map_p = ROOT / "index.html", ROOT / "sitemap.xml"
    idx = idx_p.read_text(encoding="utf-8")
    new_idx = build_index(idx, f)
    # self-checks: output must stay valid and carry what crawlers need without JS
    ld = re.search(r'<script type="application/ld\+json">(.*?)</script>', new_idx, re.S).group(1)
    j = json.loads(ld)
    assert j["@type"] == "Dataset" and j["temporalCoverage"] == f"{f['first']}/{f['per']}"
    assert new_idx.count("<table>") >= 2 and f["en"] in new_idx
    assert f'<time datetime="{f["latest"]["period"]}">' in new_idx
    assert j["dateModified"] == f["modified"] and f'<time datetime="{f["modified"]}">' in new_idx, "freshness signal missing"
    assert f"รวม {n(f['latest']['total'])} คัน" in new_idx.split("</title>")[0], "home title lacks the total"
    out = {idx_p: new_idx}
    urls = {idx_p: SITE}
    for slug, p in {**pages(f), **monthly(f), **cars(f)}.items():
        out[ROOT / GROUP / slug / "index.html"] = h = page_html(slug, p)
        urls[ROOT / GROUP / slug / "index.html"] = f"{SITE}{GROUP}/{slug}/"
        assert json.loads(re.search(r'ld\+json">(.*?)</script>', h, re.S).group(1))["@type"] == "BreadcrumbList"
        assert h.count("<h1") == 1 and "<table>" in h and f'href="{"../" * (slug.count("/") + 2)}"' in h, f"{slug}: h1/table/home link"
    for h in out.values():
        desc = re.search(r'<meta name="description" content="([^"]*)"', h)
        assert desc and len(desc.group(1)) <= 160, f"meta description missing or over 160 chars: {desc and len(desc.group(1))}"
    old = {p_: p_.read_text(encoding="utf-8") if p_.exists() else "" for p_ in out}
    # lastmod = data month's release date is unknown here, so use the build date; only touch it when content changed
    changed = {urls[p_] for p_ in out if out[p_] != old[p_]}
    ev_path = ROOT / "summaries/province_bev.csv"
    out[ev_path] = province_ev()
    old[ev_path] = ev_path.read_text(encoding="utf-8") if ev_path.exists() else ""
    sm = map_p.read_text(encoding="utf-8")
    out[map_p], old[map_p] = build_sitemap(sm, list(urls.values()), changed, date.today().isoformat()), sm
    stale = [p_.relative_to(ROOT).as_posix() for p_ in out if out[p_] != old[p_]]
    if check:
        if stale:
            print("seo: out of date: " + ", ".join(stale), file=sys.stderr)
        sys.exit(1 if stale else 0)
    for p_ in map(ROOT.joinpath, stale):
        p_.parent.mkdir(parents=True, exist_ok=True)
        p_.write_text(out[p_], encoding="utf-8", newline="\n")
    print(f"seo: latest month {f['per']}, {f['total']:,} registrations; updated: {', '.join(stale) or 'nothing'}")


if __name__ == "__main__":
    main()
