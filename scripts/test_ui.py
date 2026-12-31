"""Run with python scripts/test_ui.py from repo root. Requires Playwright, Chrome and CDN access."""
import re
import csv
import json
from collections import Counter
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from math import isclose
from threading import Thread

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    revision = 1

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path != '/sw.js':
            return super().do_GET()
        # Exercise a waiting worker without changing any files on disk.
        with open('sw.js', 'rb') as script:
            data = script.read() + f'\n// revision {self.revision}'.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/javascript')
        self.end_headers()
        self.wfile.write(data)


def check_mobile_chart_data(browser, url):
    def csv_rows(path):
        with open(path, newline='', encoding='utf-8-sig') as source:
            return list(csv.DictReader(source))

    market = {row['period']: int(row['total']) for row in csv_rows('summaries/market_monthly.csv')
              if row['status'] == 'ok'}
    periods = [f'2026-{month:02d}' for month in range(6, 12)]
    current = [market[period] for period in periods]
    previous = [market['2025' + period[4:]] for period in periods]
    fuel_codes = {row['fuel_th']: row['fuel_code'] for row in csv_rows('data/fuel_types.csv')}
    fuels = ['bev', 'phev', 'hev']
    raw = csv_rows('data/registrations_by_fuel/2026-11.csv')
    old_raw = csv_rows('data/registrations_by_fuel/2025-11.csv')

    def fuel_totals(rows):
        totals = Counter()
        for row in rows:
            totals[fuel_codes[row['fuel']]] += int(row['count'])
        return totals

    fuel = fuel_totals(raw)
    old_fuel = fuel_totals(old_raw)
    october_fuel = fuel_totals(csv_rows('data/registrations_by_fuel/2026-10.csv'))
    assert sum(fuel.values()) == current[-1]
    province_regions = {row['province_iso']: row['region'] for row in csv_rows('data/provinces.csv')}
    province_regions['TH-10'] = 'bkk'
    populations = Counter()
    for row in csv_rows('data/population.csv'):
        populations[province_regions[row['province_iso']]] += int(row['population'])
    region_totals = Counter()
    province_totals = Counter()
    for row in csv_rows('summaries/province_monthly.csv'):
        if row['period'] == periods[-1]:
            province_totals[row['province_iso']] += int(row['units'])
            region_totals[province_regions[row['province_iso']]] += int(row['units'])
    province_bev = Counter()
    bev_brand = Counter()
    for row in raw:
        if fuel_codes[row['fuel']] == 'bev':
            province_bev[row['province_iso']] += int(row['count'])
            bev_brand[row['brand_raw']] += int(row['count'])
    region_order = ['bkk', 'central', 'east', 'northeast', 'north', 'west', 'south']

    def chart_data(page, chart_id, kind):
        chart = page.locator('#' + chart_id)
        chart.scroll_into_view_if_needed()
        page.wait_for_function("([id, kind]) => Chart.getChart(id)?.config.type === kind", arg=[chart_id, kind])
        return page.evaluate("""id => Chart.getChart(id).data.datasets.map(d => ({
            label: d.label, data: d.data, color: d.borderColor || d.backgroundColor, dash: d.borderDash
        }))""", chart_id)

    def chart_csv(page, chart_id):
        tools = page.locator('#' + chart_id).locator('xpath=../following-sibling::*[1]')
        with page.expect_download() as download:
            tools.locator('[data-format=CSV]').tap()
        with open(download.value.path(), newline='', encoding='utf-8-sig') as result:
            return list(csv.reader(result))[1:]

    def close_values(actual, expected, tolerance=1e-8):
        assert len(actual) == len(expected)
        assert all(isclose(a, b, abs_tol=tolerance, rel_tol=0) for a, b in zip(actual, expected)), (actual, expected)

    month_filter = 'range=custom&from=2026-11&to=2026-11'
    for width, height, lang, theme in [(320, 568, 'th', 'light'), (390, 844, 'en', 'dark'), (430, 844, 'th', 'dark'), (430, 932, 'th', 'light')]:
        context = browser.new_context(viewport={'width': width, 'height': height}, is_mobile=True, has_touch=True,
                                      color_scheme=theme, service_workers='block', ignore_https_errors=True)
        try:
            page = context.new_page()
            page.set_default_timeout(10000)
            page.add_init_script("localStorage.setItem('thai-auto-data.analytics.ga-consent', 'denied')")
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))

            def check_width():
                assert page.evaluate('document.documentElement.scrollWidth') == width

            page.goto(url + f'#/report?month={periods[-1]}&lang={lang}')
            report = chart_data(page, 'reportTrendChart', 'line')
            assert [d['data'] for d in report] == [current, previous]
            assert report[1]['dash']
            exported = chart_csv(page, 'reportTrendChart')
            assert [[int(row[1]), int(row[2])] for row in exported] == [list(values) for values in zip(current, previous)]
            assert all(row[5:7] == [periods[0], periods[-1]] for row in exported)
            report_values = page.locator('#report .tiles .value').all_inner_texts()
            assert int(report_values[0].replace(',', '')) == current[-1]
            assert all(f'{n:,}' in page.locator('#report .tiles .detail').nth(3).inner_text() for n in (fuel['bev'], current[-1]))
            assert report_values[1:3] == [f'{100 * (current[-1] / base - 1):+.1f}%' for base in [current[-2], previous[-1]]]
            page.emulate_media(media='print')
            assert page.locator('.report-print-data').is_visible() and not page.locator('#reportTrendChart').is_visible()
            page.emulate_media(media='screen')
            check_width()

            page.goto(url + '#/ev?' + month_filter + '&lang=' + lang)
            volume = chart_data(page, 'evTrendChart', 'bar')
            penetration = chart_data(page, 'evCompareChart', 'bar')
            assert [d['data'][0] for d in volume] == [fuel[key] for key in fuels]
            assert [d['color'] for d in volume] == [d['color'] for d in penetration]
            expected_share = [100 * fuel[key] / current[-1] for key in fuels]
            close_values([d['data'][0] for d in penetration], expected_share)
            close_values([float(v) for v in chart_csv(page, 'evCompareChart')[0][1:4]], expected_share, 0.0051)
            page.locator('#evMap path').first.wait_for(state='attached')
            mapped = page.locator('#evMap').locator('../..').locator('tbody tr').evaluate_all("""rows =>
                Object.fromEntries(rows.map(row => [
                    new URLSearchParams(row.querySelector('a').hash.split('?')[1]).get('area').slice(5),
                    [...row.querySelectorAll('td')].slice(2, 4).map(td => Number(td.textContent.replaceAll(',', '')))
                ]))
            """)
            assert len(mapped) == len(province_regions)
            assert mapped == {iso: [province_bev[iso], province_totals[iso]] for iso in province_regions}
            page.locator('#ev [data-mode=growth]').tap()
            growth = chart_data(page, 'evCompareChart', 'bar')
            close_values([d['data'][0] for d in growth], [100 * (fuel[k] - old_fuel[k]) / old_fuel[k] for k in fuels])
            page.locator('#ev [data-mode=battle]').tap()
            # The controls and chart share a card; exclude the unrelated province picker.
            brands = page.locator('#ev .card').filter(has=page.locator('#evCompareChart')).locator('select')
            brands.nth(0).select_option('byd')
            brands.nth(1).select_option('tesla')
            battle = chart_data(page, 'evCompareChart', 'bar')
            close_values([d['data'][0] for d in battle], [100 * bev_brand[key] / fuel['bev'] for key in ['BYD', 'TESLA']])
            check_width()

            page.goto(url + f'#/ev?range=custom&from=2026-10&to=2026-11&lang={lang}')
            trend = chart_data(page, 'evTrendChart', 'line')
            assert [d['data'] for d in trend] == [[october_fuel[key], fuel[key]] for key in fuels]
            assert [d['color'] for d in trend] == [d['color'] for d in volume]
            assert len({tuple(d['dash']) for d in trend}) == len(fuels)
            check_width()

            page.goto(url + '#/regions?' + month_filter + '&lang=' + lang)
            regions = chart_data(page, 'regionChart', 'bar')
            expected_regions = [region_totals[region] for region in region_order]
            assert regions[0]['data'] == expected_regions and sum(expected_regions) == current[-1]
            assert page.evaluate("Chart.getChart('regionChart').scales.x.max") >= max(expected_regions)
            assert [int(row[1]) for row in chart_csv(page, 'regionChart')] == expected_regions
            page.locator('#geoMetric button').nth(1).tap()
            page.wait_for_function("Chart.getChart('regionChart')?.exportContext.unit === 'percap'")
            per_capita = chart_data(page, 'regionChart', 'bar')
            close_values(per_capita[0]['data'], [1000 * region_totals[r] / populations[r] for r in region_order])
            check_width()
            assert not errors, errors
            print(f'{width}px {lang}/{theme}: report, EV and regional charts match CSV')
        finally:
            context.close()


def check_readability(browser, url):
    """Headline, legend, search and map checks that a chart-data comparison cannot see."""
    context = browser.new_context(viewport={'width': 430, 'height': 932}, is_mobile=True, has_touch=True,
                                  color_scheme='light', service_workers='block')
    try:
        page = context.new_page()
        page.set_default_timeout(10000)
        page.add_init_script("localStorage.setItem('thai-auto-data.analytics.ga-consent', 'denied')")
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url + '#/?lang=th')
        for width in (320, 390, 412, 430, 530):
            page.set_viewport_size({'width': width, 'height': 932})
            assert page.locator('.snapshot').evaluate('e => getComputedStyle(e).backgroundSize') == 'cover', width
        page.set_viewport_size({'width': 430, 'height': 932})
        page.wait_for_function("Chart.getChart('marketChart')")
        page.locator('#filterToggle').tap()
        dots = page.locator('#fCats i').evaluate_all('els => els.map(e => getComputedStyle(e).backgroundColor)')
        bars = page.evaluate("""() => Chart.getChart('marketChart').legend.legendItems.filter(i => i.pointStyle === 'rect').map(i => {
            const e = document.createElement('i'); e.style.color = i.fillStyle; document.body.append(e);
            const color = getComputedStyle(e).color; e.remove(); return color;
        })""")
        assert dots == bars and len(set(dots)) == 3, (dots, bars)
        page.keyboard.press('Escape')

        box = page.locator('#vehicleSearch')
        for query, expected in [('โตโยต้า', 'Toyota'), ('โตโย', 'Toyota'), ('ยาริส', 'Toyota Yaris'), ('รีโว่', 'Toyota Hilux Revo'),
                                ('โตโยต้ายาริส', 'Toyota Yaris'), ('hilx', 'Toyota Hilux Revo'), ('yarsi', 'Toyota Yaris'), ('cr-v', 'Honda CR-V')]:
            box.fill(query)
            found = page.locator('#vehicleSearch-list li span:first-child').all_inner_texts()
            assert expected in found, (query, found)
        box.fill('zzzzzz')
        assert page.locator('#vehicleSearch-list .empty').count() == 1
        box.fill('')

        for route, chart in [('segments', 'segmentChart'), ('origin', 'originChart'), ('powertrain', 'fuelChart')]:
            page.goto(url + f'#/{route}?lang=th')
            page.wait_for_function('id => Chart.getChart(id)', arg=chart)
            assert not page.evaluate('id => Chart.getChart(id).options.plugins.legend.labels.usePointStyle', chart), route

        # Colour alone keys a series: no triangles, squares or stars on the lines, and colour boxes in the tooltip.
        for route in ['trends', 'launches', 'seasonality', 'ev', 'analytics', 'compare/brands/toyota,honda,byd', 'compare/toyota-yaris-ativ,honda-city']:
            page.goto(url + f'#/{route}?lang=th')
            page.reload()
            page.locator('canvas:visible').first.wait_for()
            for canvas in page.locator('canvas:visible').all():   # charts are drawn once scrolled into view
                canvas.scroll_into_view_if_needed()
                page.wait_for_function('c => Chart.getChart(c)', arg=canvas.element_handle())
            page.wait_for_function("Object.values(Chart.instances).some(c => c.config.type === 'line')")
            lines = page.evaluate("""() => Object.values(Chart.instances).filter(c => c.config.type === 'line').map(c => {
                const i = c.data.labels.length - 1, sets = c.data.datasets.map((d, n) => c.getDatasetMeta(n)).filter(m => m.data[i] && !m.data[i].skip);
                c.tooltip.setActiveElements(sets.map(m => ({ datasetIndex: m.index, index: i })), { x: 0, y: 0 });
                c.update('none');
                return { id: c.canvas.id, styles: c.data.datasets.map((d, n) => c.getDatasetMeta(n).data[0].options.pointStyle),
                    shapes: !!c.options.plugins.tooltip.usePointStyle, filled: c.data.datasets.some(d => d.fill),
                    keys: c.tooltip.labelColors.map(k => k.backgroundColor), text: c.tooltip.body.flatMap(b => b.lines).join(' '), colors: c.tooltip.dataPoints?.map(p => p.dataset.borderColor) };
            })""")
            for line in lines:
                assert set(line['styles']) == {'circle'} and not line['shapes'], (route, line)
                assert not re.search('[▲▼↑↓]', line['text']), (route, line)
                assert line['filled'] or line['keys'] == line['colors'], (route, line)

        page.goto(url + '#/regions?range=custom&from=2026-11&to=2026-11&lang=th')
        page.locator('#mapWrap path').first.wait_for(state='attached')
        fills = page.locator('#mapWrap path').evaluate_all('els => els.map(e => e.style.fill)')
        assert sorted(Counter(fills).values())[0] == 1, Counter(fills)
        assert 'กรุงเทพมหานคร' in page.locator('#mapLegend').inner_text()
        assert not errors, errors
        print('Headline, legends, Thai search and map outlier passed')
    finally:
        context.close()


def check_small_fixes(browser, url):
    """Desktop table fit, readable dates, one word for counts and a short consent notice."""
    for lang, width in (('th', 1280), ('en', 1280), ('th', 1024), ('en', 1024)):
        context = browser.new_context(viewport={'width': width, 'height': 900}, service_workers='block')
        page = context.new_page()
        page.set_default_timeout(10000)
        page.goto(url + '#/?lang=' + lang)
        page.evaluate("localStorage.setItem('thai-auto-data.analytics.ga-consent', 'denied')")
        for route in ['ranking', 'regions', 'launches', 'seasonality', 'model/toyota-yaris-ativ', 'brand/toyota']:
            page.goto('about:blank')
            page.goto(url + f'#/{route}?lang={lang}')
            page.locator('.table-wrap table').first.wait_for(state='attached')
            # Ranking and province tables sit in half-width cards, too narrow for every column at 1024 px.
            half = ('#rankTable', '#provinceTable') if width >= 1280 else ()
            for table in half + ('#launchTable', '#seasonHeat', '#detail .table-wrap'):
                for wide in page.locator(table).evaluate_all("""els => els.filter(e => {
                    const d = e.closest('details'); if (d && !/^Chart data|^ข้อมูลกราฟ/.test(d.textContent)) d.open = true;
                    return e.checkVisibility() && e.scrollWidth > e.clientWidth;
                }).map(e => e.scrollWidth - e.clientWidth)"""):
                    raise AssertionError((lang, width, route, table, wide))
            text = page.locator('body').inner_text()
            assert not re.search(r'\b20\d\d-\d\d(-\d\d)?\b', text), (lang, route)
            assert lang == 'th' or not re.search(r'\d units\b', text), route
        page.goto(url + '#/report?month=2026-11&lang=' + lang)
        page.wait_for_function("Chart.getChart('reportTrendChart')")
        scope = page.evaluate("Chart.getChart('reportTrendChart').exportContext.scope.join(' ')")
        assert not re.search(r'20\d\d-\d\d', scope), scope
        assert page.evaluate("Chart.getChart('reportTrendChart').exportContext.to") == '2026-11'
        context.close()
    for lang in ('th', 'en'):
        context = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, service_workers='block')
        page = context.new_page()
        page.goto(url + '#/?lang=' + lang)
        notice = page.locator('.an-consent')
        notice.wait_for()
        page.wait_for_function("getComputedStyle(document.querySelector('.an-consent')).display === 'flex'")
        assert notice.bounding_box()['height'] <= 130, notice.bounding_box()
        assert 'IP' in notice.inner_text()
        assert all(b['height'] >= 44 for b in [notice.locator('button').nth(i).bounding_box() for i in range(3)])
        notice.locator('button').nth(2).tap()
        assert page.locator('.an-dialog').is_visible()
        assert page.evaluate("localStorage.getItem('thai-auto-data.analytics.ga-consent')") is None
        context.close()
    print('Tables, dates, units and consent notice passed')


def check_ownership(page, url):
    viewport = page.viewport_size
    page.set_viewport_size(dict(width=390, height=844))
    page.goto(url + '#/compare/toyota-yaris-ativ,byd-atto-3?lang=th')
    panel = page.locator('#ownershipCompare')
    assert panel.get_attribute('open') is None
    panel.locator('summary').first.click()
    models = panel.locator('select[name=ownership-model]')
    trims = panel.locator('select[name=ownership-trim]')
    trims.nth(0).select_option(label='Sport')
    trims.nth(1).select_option(label='Premium')
    result = panel.locator('#ownershipResults')
    sport = result.locator('tbody tr').filter(has_text='Sport')
    premium = result.locator('tbody tr').filter(has_text='Premium')
    assumptions = panel.locator('#ownershipAssumptions')

    def assert_costs(row, monthly, energy, total):
        cells = row.locator('td').all_inner_texts()
        assert cells[0] == total and cells[2] == monthly and cells[3].startswith(energy), cells

    assert result.evaluate("""node => node.compareDocumentPosition(
        document.getElementById('ownershipAssumptions')) & Node.DOCUMENT_POSITION_FOLLOWING""")
    assert result.locator('thead th').nth(1).inner_text() == 'รวม 5 ปี'
    assert assumptions.inner_text() == 'สมมติฐาน · 15,000 กม./ปี · ดาวน์ 20% · 60 งวด · เงินต้นคงที่ 3%/ปี'
    assert_costs(sport, '฿8,725', '฿38,571', '฿645,637')
    assert_costs(premium, '฿12,265', '฿12,000', '฿655,938')
    scroll_hint = result.locator('#ownershipScrollHint')
    for width in (320, 390, 430):
        page.set_viewport_size(dict(width=width, height=844))
        scroll_hint.wait_for()
        assert result.locator('.table-wrap').evaluate("""wrap => {
            const name = wrap.querySelector('tbody th');
            wrap.scrollLeft = 0;
            const left = name.getBoundingClientRect().left;
            wrap.scrollLeft = wrap.scrollWidth;
            return wrap.scrollLeft > 0 && Math.abs(name.getBoundingClientRect().left - left) < 1;
        }""")
        assert page.evaluate('document.documentElement.scrollWidth') == width
    page.set_viewport_size(viewport)
    scroll_hint.wait_for(state='hidden')
    page.set_viewport_size(dict(width=390, height=844))
    assumptions.click()
    panel.locator('[name=km]').fill('0')
    assert assumptions.inner_text() == 'สมมติฐาน · 0 กม./ปี · ดาวน์ 20% · 60 งวด · เงินต้นคงที่ 3%/ปี'
    assert_costs(sport, '฿8,725', '฿0', '฿452,780')
    assert_costs(premium, '฿12,265', '฿0', '฿595,938')
    models.nth(1).select_option('toyota-yaris-ativ')
    trims.nth(1).select_option(label='Smart')
    assert '฿471,380' in result.locator('tbody tr').filter(has_text='Smart').inner_text()
    differences = panel.locator('#ownershipSpecDifferences')
    assert not differences.locator('table').count()
    differences.get_by_text('ดูเฉพาะสเปกที่ต่างกัน', exact=True).click()
    headers = differences.locator('thead th')
    headers.nth(2).wait_for()
    assert [text.split(' · ')[-1] for text in headers.all_inner_texts()[1:]] == ['Sport', 'Smart']
    camera = differences.get_by_role('row', name='กล้องมองหลัง')
    assert camera.locator('td').all_inner_texts() == ['ไม่มี', 'มี']
    assert not differences.get_by_role('rowheader', name='ขนาดยาง', exact=True).count()
    assert not differences.get_by_role('rowheader', name='ราคาปกติของรุ่นย่อยนี้', exact=True).count()
    panel.get_by_role('button', name='เพิ่มรุ่นย่อยที่สาม').click()
    models.nth(2).select_option('byd-atto-3')
    trims.nth(2).select_option(label='Premium')
    assert [text.split(' · ')[-1] for text in headers.all_inner_texts()[1:]] == ['Sport', 'Smart', 'Premium']
    assert result.locator('tbody tr').count() == 3
    assert_costs(premium, '฿12,265', '฿0', '฿595,938')
    assert page.evaluate('document.documentElement.scrollWidth') == 390
    panel.locator('[name=down]').fill('35')
    panel.locator('[name=method]').select_option('reducing')
    assert 'ลดต้นลดดอก 3%/ปี' in assumptions.inner_text()
    panel.locator('[name=rate]').fill('0')
    assert 'ลดต้นลดดอก 0%/ปี' in assumptions.inner_text()
    panel.locator('[name=rate]').fill('3.25')
    assert 'ลดต้นลดดอก 3.25%/ปี' in assumptions.inner_text()
    expected_rows = result.locator('tbody tr').all_text_contents()
    page.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    page.locator('#shareLink').click()
    page.locator('#shareLink.copied').wait_for()
    shared_url = page.evaluate('navigator.clipboard.readText()')
    recipient = page.context.browser.new_page(service_workers='block', ignore_https_errors=True)
    try:
        recipient.goto(shared_url)
        copied_panel = recipient.locator('#ownershipCompare[open]')
        copied_rows = copied_panel.locator('#ownershipResults tbody tr')
        copied_rows.nth(2).wait_for()
        assert copied_rows.all_text_contents() == expected_rows
        copied_summary = copied_panel.locator('#ownershipAssumptions').inner_text()
        assert '0 กม./ปี · ดาวน์ 35%' in copied_summary
        assert 'ลดต้นลดดอก 3.25%/ปี' in copied_summary
        assert copied_panel.locator('[name=method]').input_value() == 'reducing'
    finally:
        recipient.close()
    sport.locator('.compare-price-history').click()
    assert page.locator('.price-filters select').first.input_value() == 'Sport'
    page.set_viewport_size(viewport)


def check(browser, url):
    p = browser.new_page(service_workers='block', ignore_https_errors=True)
    p.set_default_timeout(10000)
    errors = []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.goto(url + '#/?lang=th')
    p.click('#startTour')
    for i in range(4):
        assert p.inner_text('#appTitle').startswith(str(i + 1))
        p.keyboard.press('Enter')
    assert not p.is_visible('#appDialog')
    p.evaluate("""() => {
      localStorage.setItem('thai-auto-data.seenMonth','2020-01');
      localStorage.setItem('thai-auto-data.favorites','["b:toyota"]');
    }""")
    p.reload()
    p.wait_for_selector('#dataUpdate')
    p.click('#dataUpdate a')
    p.wait_for_selector('#personal tbody tr')
    assert not p.is_visible('#dataUpdate')
    p.goto(url + '#/costs')
    assert '896,000' in p.inner_text('#costs .tiles')
    p.fill('#costs [name=rate]', '0')
    assert '800,000' in p.inner_text('#costs .tiles')
    p.goto(url + '#/finder')
    min_budget = p.locator('#finder [name=min]')
    max_budget = p.locator('#finder [name=max]')
    budget_error = p.locator('#finderBudgetError')
    min_budget.fill('900000')
    max_budget.fill('800000')
    p.click('.finder-form button')
    assert max_budget.get_attribute('aria-invalid') == 'true'
    assert max_budget.get_attribute('aria-describedby') == 'finderBudgetError'
    assert 'ราคาสูงสุดต้องไม่น้อยกว่าราคาต่ำสุด' in budget_error.inner_text()
    assert p.evaluate("document.activeElement.name") == 'max'
    p.select_option('#finder [name=use]', 'city')
    max_budget.fill('850000')
    assert budget_error.is_visible()
    min_budget.fill('')
    budget_error.wait_for(state='hidden')
    assert max_budget.evaluate('input => input.validity.valid')
    p.select_option('#finder [name=use]', 'city')
    p.fill('#finder [name=max]', '1000000')
    p.click('.finder-form button')
    p.select_option('#finder .card-head select', 'popular')
    assert 'use=city' in p.url and 'popular' in p.url
    assert '/100' in p.locator('#finder .car-item').first.inner_text()
    p.click('#finderCompareToggle')
    finder_choices = p.locator('#finder input[name=finder-compare]')
    finder_choices.nth(0).check()
    finder_choices.nth(1).check()
    p.locator('#finder .finder-compare-action').click()
    p.wait_for_url('**/#/compare/*')
    p.wait_for_selector('#ownershipCompare[open]')
    check_ownership(p, url)
    p.goto(url + '#/ev?range=custom&from=2026-11&to=2026-11')
    p.wait_for_selector('#evMap path')
    assert p.locator('#evMap path').count() == 77
    rows = p.locator('#evMap').locator('../..').locator('tbody tr')
    assert rows.count() == 77
    for col, expected in [(2, 17807), (3, 52850)]:
        assert sum(int(v.replace(',', '')) for v in rows.locator(f'td:nth-child({col+1})').all_text_contents()) == expected
    for mode in ['growth', 'share', 'battle']:
        p.click(f'[data-mode={mode}]')
        p.wait_for_function("!!Chart.getChart('evCompareChart')")
    assert 'brands=' in p.url
    p.locator('#evProvince').select_option('prov:TH-50')
    p.wait_for_selector('#evMap .sel')
    assert p.locator('#evProvince').input_value() == 'prov:TH-50'
    assert p.locator('#evMap').locator('../..').locator('tr.sel-row').count() == 1
    assert 'from=2026-11' in p.url and 'to=2026-11' in p.url and 'brands=' in p.url
    p.locator('#evProvince').select_option('all')
    p.wait_for_selector('#evMap path')
    assert not p.locator('#evMap .sel').count()
    p.set_viewport_size(dict(width=390, height=844))
    p.locator('#evMap path').first.dispatch_event('click')
    p.wait_for_selector('#evMap .sel')
    assert p.evaluate('document.documentElement.scrollWidth') == 390
    p.set_viewport_size(dict(width=1280, height=720))
    p.goto(url + '#/quality')
    p.wait_for_selector('#quality tbody td.up')
    assert not p.locator('#quality tbody td.down').count()
    p.goto(url + '#/dashboard')
    p.click('#manageBoards')
    p.fill('#appDialog form input', 'Test')
    p.click('#appDialog form button')
    p.keyboard.press('Escape')
    p.goto(url + '#/personal')
    p.wait_for_selector('#personal a:has-text("Test")')
    with p.expect_download() as download:
        p.locator('#personal .card').last.locator('button').first.click()
    backup = download.value.path().read_bytes()
    key = 'thai-auto-data.boards'
    saved = json.loads(backup)['settings'][key]
    assert 'charts=' in saved
    p.evaluate('key => localStorage.removeItem(key)', key)
    p.on('dialog', lambda dialog: dialog.accept())
    with p.expect_event("load"):
        p.set_input_files('#personal input[type=file]', dict(name='test.json', mimeType='application/json', buffer=backup))
    p.wait_for_selector('#personal a:has-text("Test")')
    assert p.evaluate('key => localStorage.getItem(key)', key) == saved
    p.set_viewport_size(dict(width=390, height=844))
    p.goto(url + '#/')
    p.locator('#insights .insights-period').wait_for()
    assert 'ช่วงที่เลือก' in p.locator('#insights .insights-period').inner_text()
    p.locator('#marketChart').scroll_into_view_if_needed()
    p.wait_for_function("!!Chart.getChart('marketChart')")
    p.goto(url + '#/ranking')
    p.wait_for_selector('#rankChart')
    p.goto(url + '#/')
    p.click('#market .expand-chart')
    p.wait_for_selector('#chartViewer[open] #marketChart')
    p.keyboard.press('Escape')
    month = 'range=custom&from=2026-11&to=2026-11'
    p.goto(url + '#/?' + month)
    p.locator('#marketChart').scroll_into_view_if_needed()
    p.wait_for_function("""() => Chart.getChart('marketChart')?.data.datasets
        .map(dataset => dataset.data[0]).join() === '46255,901,5694,43877'""")
    assert p.evaluate("Chart.getChart('marketChart').data.datasets.at(-1).borderDash.length") > 0
    assert p.locator('#seoStatic .change:visible').inner_text() == '+20.5%'
    assert p.locator('#mStats .stat .value').nth(1).inner_text() == '+20.5%'
    p.goto(url + '#/trends?' + month)
    p.locator('#shareChart').scroll_into_view_if_needed()
    p.wait_for_function("Chart.getChart('shareChart')?.config.type === 'bar'")
    shares = p.evaluate("Chart.getChart('shareChart').data.datasets.map(d => [d.label, d.data[0]])")
    assert abs(sum(value for _, value in shares) - 100) < 1e-9
    assert abs(dict(shares)['Toyota'] - 100 * 16081 / 52850) < 1e-9
    p.goto(url + '#/trends?range=12')
    p.locator('#shareChart').scroll_into_view_if_needed()
    p.wait_for_function("Chart.getChart('shareChart')?.config.type === 'line'")
    p.goto(url + '#/analytics?view=share&kind=m')
    grid = p.locator('table.windowed:visible').first
    grid.wait_for()
    assert grid.locator('tbody tr').count() < 40
    grid.evaluate("t => {const w=t.closest('.table-wrap'); w.scrollTop=w.scrollHeight}")
    grid.locator('tbody tr[aria-rowindex="' + grid.get_attribute('aria-rowcount') + '"]').wait_for()
    grid.locator('summary').click()
    grid.locator('.show-all input').check()
    assert p.locator('#analyticsBody tbody tr').count() > 100
    p.fill('#analyticsBody input[type=search]', 'Toyota Yaris ATIV')
    assert 'Toyota Yaris ATIV' in p.inner_text('#analyticsBody tbody')
    routes = p.locator('.side-nav a').evaluate_all('els => els.map(e => e.hash)')
    routes += ['#/model/toyota-yaris-ativ', '#/brand/toyota', '#/compare/toyota-yaris-ativ,honda-city']
    for lang, theme, width in [('th','light',390), ('en','dark',1360)]:
        p.set_viewport_size(dict(width=width, height=900))
        p.emulate_media(color_scheme=theme)
        p.goto(url + '?lang=' + lang + '#/')
        p.wait_for_selector('#market')
        for route in routes:
            p.evaluate('hash => location.hash = hash', route)
            page = route.split('/')[1] or 'overview'
            p.wait_for_selector('#detail' if page in ('compare','brand','model') else f'[data-page~="{page}"]:visible')
            p.wait_for_selector('#areaState', state='hidden')
            assert p.locator('h1:visible').count() == 1, route
            assert p.evaluate('document.documentElement.scrollWidth') == width, route
        assert p.locator('input[name^="buy-"]:visible').count() == 2
        print(lang, len(routes), 'routes passed')
    assert not errors, errors
    p.close()

    p = browser.new_page(ignore_https_errors=True)
    p.goto(url + '#/costs')
    p.wait_for_function('!!navigator.serviceWorker.controller')
    Handler.revision += 1
    p.evaluate('navigator.serviceWorker.ready.then(r => r.update()).then(() => true)')
    with p.expect_navigation():
        p.click('#applyUpdate')
    p.wait_for_selector('#costCar')
    p.context.set_offline(True)
    p.reload()
    p.wait_for_selector('#costCar')
    p.wait_for_selector('#offlineNotice')
    print('PWA update and offline passed')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(channel='chrome')
        try:
            check(browser, f'http://127.0.0.1:{server.server_port}/')
            check_mobile_chart_data(browser, f'http://127.0.0.1:{server.server_port}/')
            check_readability(browser, f'http://127.0.0.1:{server.server_port}/')
            check_small_fixes(browser, f'http://127.0.0.1:{server.server_port}/')
        finally:
            browser.close()
            server.shutdown()
