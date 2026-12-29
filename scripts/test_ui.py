"""Run with python scripts/test_ui.py from repo root. Requires Playwright, Chrome and CDN access."""
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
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
    p.select_option('#finder [name=use]', 'city')
    p.fill('#finder [name=max]', '1000000')
    p.click('.finder-form button')
    p.select_option('#finder .card-head select', 'popular')
    assert 'use=city' in p.url and 'popular' in p.url
    assert '/100' in p.locator('#finder .car-item').first.inner_text()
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
    p.locator('#evMap path').first.dispatch_event('click')
    p.wait_for_selector('#evMap .sel')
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
    p.locator('#marketChart').scroll_into_view_if_needed()
    p.wait_for_function("!!Chart.getChart('marketChart')")
    p.goto(url + '#/ranking')
    p.wait_for_selector('#rankChart')
    p.goto(url + '#/')
    p.click('#market .expand-chart')
    p.wait_for_selector('#chartViewer[open] #marketChart')
    p.keyboard.press('Escape')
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
        finally:
            browser.close()
            server.shutdown()
