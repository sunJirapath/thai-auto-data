/* Visitor stats. Local counters live only in this browser. GA4 loads only after the visitor opts in. */
(function () {
  'use strict';
  var css = document.currentScript && document.currentScript.src.replace(/analytics\.js(\?.*)?$/, 'analytics.css');
  var K = 'thai-auto-data.analytics', KC = K + '.ga-consent', KO = K + '.optout';
  var th = document.documentElement.lang !== 'en';
  function L(en, t) { return th ? t : en; }
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage blocked: stats stay in memory only */ } }

  // Only these names are ever stored or sent. Never user input, IDs, queries or URLs.
  var PAGES = ['overview', 'brand', 'model', 'compare', 'finder', 'prices', 'ev', 'costs', 'personal', 'quality', 'analytics', 'dashboard', 'periods', 'report', 'watchlist', 'ranking', 'trends', 'powertrain', 'segments', 'origin', 'regions', 'seasonality', 'launches', 'data'];
  var ACTIONS = { share: ['Copy link', 'คัดลอกลิงก์'], download: ['Download', 'ดาวน์โหลด'], lang_switch: ['Switch language', 'สลับภาษา'], theme_toggle: ['Switch theme', 'สลับธีม'], filter_change: ['Change filter', 'เปลี่ยนตัวกรอง'], search: ['Search', 'ค้นหา'],
    finder_submit: ['Car finder search', 'ค้นหาในตัวช่วยเลือกรถ'], chart_export: ['Chart export', 'ส่งออกกราฟ'], compare_diff: ['Comparison differences switch', 'สวิตช์แสดงเฉพาะส่วนที่ต่างกัน'], search_select: ['Pick a search result', 'เลือกผลการค้นหา'],
    price_history_filter: ['Filter price history', 'กรองประวัติราคา'] };
  // Only these fixed values may ever be sent as event parameters.
  var PARAMS = { chart_export: { format: ['CSV', 'PNG'] }, download: { format: ['CSV', 'PNG', 'JSON'] }, compare_diff: { state: ['on', 'off'] } };

  // === ONE place to configure Google Analytics 4 (all pages incl. generated ones load this file). Leave '' = off. ===
  var GA_ID = 'G-RVH036K4X6';   // public measurement ID
  var GTM_ID = 'GTM-KGKN54F5';  // Google tag container that loads gtag
  if (!/^G-[A-Z0-9]{6,12}$/.test(GA_ID)) GA_ID = '';
  var dnt = navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;

  function load() {
    var d = {}; try { d = JSON.parse(get(K)) || {}; } catch (e) { /* corrupt: start over */ }
    d.since = d.since || new Date().toISOString().slice(0, 10);
    d.views = d.views || {}; d.events = d.events || {}; d.days = d.days || {};
    return d;
  }
  function localOn() { return get(KO) !== '1'; }
  function gaOn() { return !!GA_ID && !dnt && get(KC) === 'granted'; }

  // GA's own kill switch: must be true before gtag loads and flips back when consent is revoked.
  function sync() { if (GA_ID) window['ga-disable-' + GA_ID] = !gaOn(); }
  sync();
  // Consent changed in another tab (or storage cleared): re-check at once.
  window.addEventListener('storage', function (e) { if (e.key === KC || e.key === null) { sync(); if (get(KC)) dropNotice(); } });

  var cur = ['overview', false], gaReady = false;
  // Sanitized page fields sent on EVERY hit (config and events), so GA never falls back to the real URL, title or referrer.
  // The referrer is a fixed non-empty value: gtag treats '' as unset and would send the real one.
  function base() { return { page_location: location.origin + '/' + cur[0], page_path: '/' + cur[0], page_title: cur[0], page_referrer: location.origin + '/', content_group: cur[1] ? 'archive' : 'app' }; }
  function ga(name, params) {
    sync();
    if (!gaOn()) return;
    if (!gaReady) {
      gaReady = true;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      // Order matters: send_page_view:false must be queued before 'js', or the initial page view is sent twice.
      window.gtag('set', Object.assign(base(), { send_page_view: false }));
      window.gtag('js', new Date());
      var cfg = base(); cfg.send_page_view = false; cfg.allow_google_signals = false; cfg.allow_ad_personalization_signals = false;
      window.gtag('config', GA_ID, cfg);
      var s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtm.js?id=' + GTM_ID; document.head.appendChild(s);
    }
    window.gtag('set', base());   // also covers hits gtag.js sends by itself (session_start, user_engagement)
    var p = base(); for (var k in params || {}) p[k] = params[k];
    window.gtag('event', name, p);
  }

  function bump(group, name) {
    var d = load(), day = new Date().toISOString().slice(0, 10);
    d[group][name] = (d[group][name] || 0) + 1; d.days[day] = (d.days[day] || 0) + 1;
    set(K, JSON.stringify(d));
  }
  function view(name, archive) {
    if (localOn()) bump('views', name);
    ga('page_view');   // cur is already set: virtual path only, no model IDs, queries or hashes
  }
  function track(name, param) {
    if (!ACTIONS[name]) return;
    var p = {}, spec = PARAMS[name];
    if (spec) for (var k in spec) if (param && spec[k].indexOf(param[k]) >= 0) p[k] = param[k];   // whitelisted values only
    if (localOn()) bump('events', name);
    ga(name, p);
  }

  // ---- what counts as a page view ----
  var last = '';
  function route() {
    var h = location.hash, name, archive = false;
    if (h.indexOf('#/') === 0) { name = h.slice(2).split('?')[0].split('/')[0] || 'overview'; if (PAGES.indexOf(name) < 0) name = 'overview'; }
    else if (h && !location.pathname.includes('/pages/')) return;   // in-page anchor
    else {
      var m = location.pathname.match(/\/pages\/([^/]+)/);
      if (m) { name = 'archive_' + (/^[a-z]+$/.test(m[1]) ? m[1] : 'other'); archive = true; }
      else name = 'overview';
    }
    var key = name === 'model' || name === 'brand' || name === 'compare' ? h.split('?')[0] : name;   // key only dedupes; never stored
    if (key === last) return;       // filter/lang changes in the query string are not new views
    last = key; cur = [name, archive]; view(name, archive);
  }

  // Real user gestures only (isTrusted): script-made clicks, e.g. the temporary link a chart export creates, are not counted twice.
  document.addEventListener('click', function (e) {
    var t = e.isTrusted && e.target.closest && e.target.closest('a[href],button');
    if (!t) return;
    if (t.closest('.chart-tools') && t.hasAttribute('data-format')) track('chart_export', { format: t.getAttribute('data-format') });
    else if (t.id === 'shareLink') track('share');
    else if (t.id === 'themeToggle') track('theme_toggle');
    else if (t.hasAttribute('data-lang')) track('lang_switch');
    else if (t.tagName === 'A' && /\.(csv|zip|json|xlsx)(\?|#|$)/i.test(t.getAttribute('href'))) track('download');
    else if (t.tagName === 'BUTTON' && /Download|Export|ดาวน์โหลด|ส่งออก/.test(t.textContent)) {
      // app.js export buttons save through a script-clicked blob link, so count the button itself.
      var f = t.textContent.match(/CSV|PNG|JSON/);
      if (f) track('download', { format: f[0] });
    }
  });
  // Capture phase: runs before app handlers clear or re-render the control.
  document.addEventListener('change', function (e) {
    var t = e.target; if (!e.isTrusted || !t.closest) return;
    var box = t.closest('.controls');
    if (t.id === 'cmpDiff') track('compare_diff', { state: t.checked ? 'on' : 'off' });
    else if (t.type === 'search') { if (t.value.trim()) track('search'); }   // the text itself is never read further
    else if (t.closest('.finder-form') || t.getAttribute('role') === 'combobox') return;   // counted on submit / pick
    else if (box && box.querySelector('option[value="effective_from"]')) track('price_history_filter');
    else if (t.closest('#filterBar, .filters, .controls')) track('filter_change');
  }, true);
  document.addEventListener('submit', function (e) {
    var f = e.target;   // bubbles after the app's handler, so a rejected range (custom validity) is already :invalid
    if (e.isTrusted && f.matches && f.matches('.finder-form') && !f.querySelector(':invalid')) track('finder_submit');
  });
  // Search result picked (site/search.js comboBox): capture phase runs before the box closes and clears its state.
  document.addEventListener('mousedown', function (e) {
    var o = e.isTrusted && e.button === 0 && e.target.closest && e.target.closest('.combo-list [role="option"]:not([aria-disabled])');
    if (o) track('search_select');
  }, true);
  document.addEventListener('keydown', function (e) {
    var i = e.target;
    if (e.isTrusted && e.key === 'Enter' && !e.isComposing && i.matches && i.matches('.combo input[role="combobox"]') && i.getAttribute('aria-expanded') === 'true' && i.getAttribute('aria-activedescendant')) track('search_select');
  }, true);
  window.thaiAutoAnalytics = { track: track };

  // ---- consent ----
  var notice;
  function dropNotice() { if (notice) { notice.remove(); notice = null; } }
  function consent(on) { set(KC, on ? 'granted' : 'denied'); sync(); dropNotice(); if (on) ga('page_view'); }
  // Inline at the top of the page (never fixed), so it cannot cover the mobile bottom nav.
  function ask() {
    if (!GA_ID || dnt || get(KC) !== null) return;
    var main = document.querySelector('main') || document.body;
    notice = document.createElement('div'); notice.className = 'an-consent'; notice.setAttribute('role', 'region'); notice.setAttribute('aria-labelledby', 'anAsk');
    var p = document.createElement('p'); p.id = 'anAsk';
    p.textContent = L('Allow Google Analytics? It sets cookies and gives Google page and action names, browser and device details and your IP address.',
      'อนุญาตให้ใช้ Google Analytics หรือไม่? ระบบจะตั้งคุกกี้ และ Google ได้รับชื่อหน้า ชื่อการใช้งาน ข้อมูลเบราว์เซอร์ อุปกรณ์ และที่อยู่ IP');
    var row = document.createElement('div');
    [[true, L('Allow', 'อนุญาต')], [false, L('Decline', 'ไม่อนุญาต')]].forEach(function (c) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = c[1];
      b.onclick = function () { consent(c[0]); main.setAttribute('tabindex', '-1'); main.focus({ preventScroll: true }); };
      row.appendChild(b);
    });
    var more = document.createElement('button'); more.type = 'button'; more.className = 'btn'; more.textContent = L('Details', 'รายละเอียด'); more.onclick = openDialog;
    row.appendChild(more);
    notice.append(p, row); main.prepend(notice);
  }

  // ---- dialog ----
  var dlg, body;
  function row(a, b) { var tr = document.createElement('tr'), x = document.createElement('th'), y = document.createElement('td'); x.scope = 'row'; x.textContent = a; y.textContent = b; tr.append(x, y); return tr; }
  function table(cap, rows) {
    var t = document.createElement('table'), c = document.createElement('caption'), b = document.createElement('tbody');
    c.textContent = cap; rows.forEach(function (r) { b.appendChild(row(r[0], r[1])); }); t.append(c, b); return t;
  }
  function sorted(o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }); }
  function check(label, on, fn, disabled, hint) {
    var l = document.createElement('label'), i = document.createElement('input'), s = document.createElement('span');
    i.type = 'checkbox'; i.checked = on; i.disabled = !!disabled; i.onchange = function () { fn(i.checked); render(L('Saved.', 'บันทึกแล้ว')); };
    s.textContent = label; l.append(i, s); l.className = 'an-opt';
    if (hint) { var p = document.createElement('small'); p.textContent = hint; l.appendChild(p); }
    return l;
  }
  function render(msg) {
    var d = load(), vt = Object.keys(d.views).reduce(function (n, k) { return n + d.views[k]; }, 0);
    body.textContent = '';
    var p = document.createElement('p'); p.className = 'note';
    p.textContent = L('Counts are stored only in this browser and never sent anywhere. They show this device only, not all visitors.', 'ตัวเลขเก็บไว้ในเบราว์เซอร์นี้เท่านั้น ไม่ถูกส่งไปที่ใด และแสดงเฉพาะอุปกรณ์นี้ ไม่ใช่ผู้เข้าชมทั้งหมด');
    body.appendChild(p);
    body.appendChild(table(L('Summary', 'สรุป'), [
      [L('Since', 'ตั้งแต่'), new Date(d.since + 'T00:00').toLocaleDateString(th ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })], [L('Page views', 'จำนวนการเปิดหน้า'), String(vt)], [L('Days active', 'จำนวนวันที่ใช้งาน'), String(Object.keys(d.days).length)]]));
    body.appendChild(table(L('Pages viewed', 'หน้าที่เปิด'), sorted(d.views).map(function (k) { return [k, String(d.views[k])]; }).concat(vt ? [] : [['—', '0']])));
    var ev = sorted(d.events).filter(function (k) { return ACTIONS[k]; });
    body.appendChild(table(L('Actions', 'การใช้งาน'), ev.map(function (k) { return [ACTIONS[k][th ? 1 : 0], String(d.events[k])]; }).concat(ev.length ? [] : [['—', '0']])));
    body.appendChild(check(L('Count my visits on this device', 'นับการใช้งานบนอุปกรณ์นี้'), localOn(), function (on) { set(KO, on ? null : '1'); }));
    body.appendChild(GA_ID
      ? check(L('Share usage statistics with the site (Google Analytics)', 'แชร์สถิติการใช้งานให้เว็บไซต์ (Google Analytics)'), gaOn(), consent, dnt,
        dnt ? L('Disabled: your browser sends Do Not Track / Global Privacy Control.', 'ปิดอยู่: เบราว์เซอร์ส่งสัญญาณ Do Not Track / Global Privacy Control') : L('Off until you tick this. Google receives generic page and action names, never your searches or URLs, but Google Analytics also sets cookies and receives standard browser and device details and your IP address (used for approximate location). Untick any time.', 'ปิดไว้จนกว่าคุณจะเลือก Google ได้รับชื่อหน้าและชื่อการใช้งานแบบทั่วไป ไม่ได้รับคำค้นหาหรือ URL แต่ Google Analytics ตั้งคุกกี้และได้รับข้อมูลเบราว์เซอร์ อุปกรณ์ และที่อยู่ IP (ใช้ประมาณตำแหน่ง) ยกเลิกได้ทุกเมื่อ'))
      : (function () { var n = document.createElement('p'); n.className = 'note'; n.textContent = L('Site-wide analytics is not configured: nothing is sent.', 'ยังไม่ได้ตั้งค่าสถิติรวมของเว็บไซต์ จึงไม่มีการส่งข้อมูลใด'); return n; })());
    var r = document.createElement('button'); r.type = 'button'; r.className = 'btn'; r.textContent = L('Reset my stats', 'ล้างสถิติของฉัน');
    r.onclick = function () { set(K, null); render(L('Stats cleared.', 'ล้างสถิติแล้ว')); };
    body.appendChild(r);
    var s = document.createElement('p'); s.className = 'note'; s.setAttribute('role', 'status'); s.textContent = msg || ''; body.appendChild(s);
  }
  function build() {
    dlg = document.createElement('dialog'); dlg.className = 'app-dialog an-dialog'; dlg.setAttribute('aria-labelledby', 'anTitle');
    var head = document.createElement('div'), h = document.createElement('h2'), x = document.createElement('button');
    head.className = 'card-head'; h.id = 'anTitle'; h.textContent = L('Privacy and stats', 'ความเป็นส่วนตัวและสถิติ');
    x.type = 'button'; x.className = 'btn'; x.textContent = '×'; x.setAttribute('aria-label', L('Close', 'ปิด')); x.onclick = function () { dlg.close(); };
    head.append(h, x); body = document.createElement('div'); dlg.append(head, body); document.body.appendChild(dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  }
  function openDialog() { if (!dlg) build(); render(); dlg.showModal(); }
  function init() {
    if (css) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = css; document.head.appendChild(l); }
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn an-open'; b.textContent = L('Privacy and stats', 'ความเป็นส่วนตัวและสถิติ');
    b.onclick = openDialog;
    var f = document.querySelector('footer'); if (!f) { f = document.createElement('footer'); f.className = 'foot'; document.body.appendChild(f); }
    f.appendChild(document.createTextNode(' · ')); f.appendChild(b);
    ask(); route(); window.addEventListener('hashchange', route);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
