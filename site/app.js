/* thai-auto-data dashboard: reads the CSVs in this repo directly, no build step.
   Routes: #/ (market), #/brand/<brand_id>, #/model/<model_id>, #/compare/<model_id>,..., #/compare/brands/<brand_id>,... */
(function () {
  'use strict';

  // ---------- language: Thai by default (matches the static HTML), English with ?lang=en or the saved choice ----------
  var LANG = document.documentElement.lang;
  // L('English', 'ไทย'): the Thai text when the page is in Thai (the default), else the English
  function L(en, th) { return LANG === 'th' && th !== undefined ? th : en; }
  var overviewTitle = L('New Car Registrations in Thailand | thai-auto-data', document.title);
  function yearOf(ce) { return LANG === 'en' ? ce : ce + 543; }
  var REGION_EN = { central: 'Central', east: 'East', northeast: 'Northeast', north: 'North', west: 'West', south: 'South' };
  function provName(iso) { var p = D.provinceInfo[iso]; return LANG === 'en' ? p.name_en : p.name_th; }
  // Translate dashboard controls from site/i18n-th.js. The landing summary already has both languages.
  function translateStatic() {
    document.documentElement.lang = LANG;
    if (LANG !== 'th') return;
    var T = window.TH || {};
    function th(s) { var k = s.replace(/\s+/g, ' ').trim(); return k && T[k] !== undefined ? T[k] : null; }
    var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n, nodes = [];
    while ((n = walk.nextNode())) nodes.push(n);
    nodes.forEach(function (node) {
      if (/^(SCRIPT|STYLE|PRE|NOSCRIPT)$/.test(node.parentNode.nodeName)) return;
      var v = th(node.nodeValue);
      if (v !== null) node.nodeValue = node.nodeValue.match(/^\s*/)[0] + v + node.nodeValue.match(/\s*$/)[0];
    });
    document.querySelectorAll('[aria-label],[placeholder],[title]').forEach(function (e) {
      ['aria-label', 'placeholder', 'title'].forEach(function (a) {
        var v = e.getAttribute(a) && th(e.getAttribute(a));
        if (v) e.setAttribute(a, v);
      });
    });
    document.getElementById('citeText').textContent =
      'ข้อมูลจาก thai-auto-data โดย sunJirapath, https://doi.org/10.5281/zenodo.23348748, สัญญาอนุญาต CC BY 4.0\n' +
      'ข้อมูลต้นฉบับจากกรมการขนส่งทางบก (web.dlt.go.th/statistics)';
  }
  function scrollToEl(node) {
    if (node) node.scrollIntoView({ block: 'start' });
  }
  function setLang(lang) {
    try { localStorage.setItem('lang', lang); } catch (e) { /* private mode: the link still carries it */ }
    var h = location.hash || '#/', base = h.split('?')[0], q = (h.split('?')[1] || '').split('&').filter(function (kv) { return kv && kv.indexOf('lang=') !== 0; });
    q.push('lang=' + lang);
    var search = new URLSearchParams(location.search);
    search.delete('lang');
    history.replaceState(null, '', location.pathname + (search.size ? '?' + search : '') + base + '?' + q.join('&'));
    location.reload();
  }

  var TH_MONTHS = [L('Jan', 'ม.ค.'), L('Feb', 'ก.พ.'), L('Mar', 'มี.ค.'), L('Apr', 'เม.ย.'), L('May', 'พ.ค.'), L('Jun', 'มิ.ย.'), L('Jul', 'ก.ค.'), L('Aug', 'ส.ค.'), L('Sep', 'ก.ย.'), L('Oct', 'ต.ค.'), L('Nov', 'พ.ย.'), L('Dec', 'ธ.ค.')];
  var CATS = [['ry1', L('RY1 Private car, up to 7 seats', 'ร.ย.1 รถยนต์นั่งส่วนบุคคลไม่เกิน 7 คน')], ['ry2', L('RY2 Private car, more than 7 seats', 'ร.ย.2 รถยนต์นั่งส่วนบุคคลเกิน 7 คน')], ['ry3', L('RY3 Private truck', 'ร.ย.3 รถยนต์บรรทุกส่วนบุคคล')]];
  var CAT_LABEL = { RY1: L('RY1', 'ร.ย.1'), RY2: L('RY2', 'ร.ย.2'), RY3: L('RY3', 'ร.ย.3') };
  var MAX_SERIES = 8, MAX_COMPARE = 4;
  var charts = {};
  var { load, el, add, comboBox } = window.AutoUI;
  var D = {};          // loaded data

  // ---------- helpers ----------
  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function baht(n) { return '฿' + fmt(n); }
  function monthLabel(p, long) {
    var y = yearOf(+p.slice(0, 4)), m = +p.slice(5, 7) - 1;
    return TH_MONTHS[m] + ' ' + (long ? y : String(y).slice(2));
  }
  function dateLabel(d) {
    if (!d) return '—';
    return +d.slice(8, 10) + ' ' + TH_MONTHS[+d.slice(5, 7) - 1] + ' ' + yearOf(+d.slice(0, 4));
  }
  function sourceLabel(value) {
    var label = document.createDocumentFragment();
    value.split(/([\u0e00-\u0e7f]+(?:[ ][\u0e00-\u0e7f]+)*)/g).forEach(function (part, i) {
      label.appendChild(i % 2 ? el('span', { lang: 'th' }, part) : document.createTextNode(part));
    });
    return label;
  }
  function pctText(v) {
    if (v === '' || v === undefined || v === null) return '—';
    var n = +v;
    if (n > 999) return '▲ >999%';
    return (n > 0 ? '▲ +' : n < 0 ? '▼ ' : '') + n.toFixed(1) + '%';
  }
  function pctCell(v) {
    var td = el('td', { class: 'n ' + (v === '' || v === undefined ? 'na' : +v > 0 ? 'up' : +v < 0 ? 'down' : '') }, pctText(v));
    if (v !== '' && v !== undefined && +v > 999) td.title = (+v).toFixed(1) + L('% (very small base last year)', '% (ฐานปีก่อนต่ำมาก)');
    return td;
  }
  function table(headers, rows, enhance = true) {
    var t = el('table'), thead = el('thead'), tr = el('tr');
    headers.forEach(function (h) { tr.appendChild(el('th', h[1] ? { class: 'n' } : {}, h[0])); });
    thead.appendChild(tr); t.appendChild(thead);
    var tb = el('tbody');
    rows.forEach(function (r) { tb.appendChild(r); });
    t.appendChild(tb);
    if (enhance && AutoUI.enhanceTable) AutoUI.enhanceTable(t);
    return t;
  }
  function seriesColor(slot) { return css('--s' + (slot + 1)); }
  function card(title, sub, note) {
    var c = el('section', { class: 'card' }), head = el('div', { class: 'card-head' }), t = el('div');
    var h = el('h2', {}, title + ' ');
    if (sub && !(LANG === 'en' && title.toLowerCase().indexOf(String(sub).toLowerCase()) === 0)) h.appendChild(el('span', { class: 'sub' }, sub));
    add(t, h, note ? el('p', { class: 'note' }, note) : null);
    head.appendChild(t); c.appendChild(head);
    c.head = head;
    return c;
  }
  function tile(label, value, detail) {
    return add(el('div', { class: 'tile' }), el('span', { class: 'label' }, label), el('span', { class: 'value' }, value),
      el('span', { class: 'detail' }, detail || ''));
  }
  function link(href, text, cls) { return el('a', { href: href, class: cls || '' }, text); }
  function brandLabel(id) { return D.brandName[id] || id; }
  function modelName(id) {
    var m = D.modelInfo[id];
    if (!m) return id;
    return AutoUI.modelLabel(brandLabel(m.brand_id), m.name);
  }
  function index(rows, key) {
    var out = {};
    rows.forEach(function (r) { (out[r[key]] = out[r[key]] || {})[r.period] = r; });
    return out;
  }
  function okPeriods() { return D.market.filter(function (r) { return r.status === 'ok'; }).map(function (r) { return r.period; }); }
  function lastOk() { var p = okPeriods(); return p[p.length - 1]; }
  function sumLast12(byPeriod) {
    var ps = okPeriods().slice(-12), s = 0;
    ps.forEach(function (p) { if (byPeriod && byPeriod[p]) s += +byPeriod[p].units; });
    return s;
  }
  function missingIndices() {
    var out = [];
    D.market.forEach(function (r, i) { if (r.status !== 'ok') out.push(i); });
    return out;
  }
  // a short message in the status line, then back to the "latest data" line
  function flash(msg) {
    var st = document.getElementById('status');
    st.textContent = msg;
    clearTimeout(flash.t);
    flash.t = setTimeout(function () { st.textContent = D.statusText || ''; }, 5000);
  }
  var pendingCharts = new Map();
  var chartObserver = window.IntersectionObserver && new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) mountChart(entry.target);
    });
  }, { rootMargin: '320px' });
  function mountChart(canvas) {
    var start = pendingCharts.get(canvas);
    if (start) start();
  }
  function createChart(canvas, config) {
    if (!chartObserver || canvas.getBoundingClientRect().top < window.innerHeight + 320) return new Chart(canvas, config);
    var instance;
    function cancel() {
      chartObserver.unobserve(canvas);
      pendingCharts.delete(canvas);
      canvas.removeAttribute('aria-busy');
    }
    canvas.setAttribute('aria-busy', 'true');
    pendingCharts.set(canvas, function () {
      cancel();
      if (canvas.isConnected) instance = new Chart(canvas, config);
    });
    chartObserver.observe(canvas);
    return { destroy: function () { cancel(); if (instance) instance.destroy(); } };
  }
  window.addEventListener('beforeprint', function () { pendingCharts.forEach(function (start) { start(); }); });
  function destroyCharts(prefix) {
    Object.keys(charts).forEach(function (k) {
      if (k.indexOf(prefix) === 0) { charts[k].destroy(); delete charts[k]; }
    });
  }

  // Current prices: the newest list price per variant, plus promos still running.
  function priceDate(p) { return p.effective_from || p.published_on || p.observed_on; }
  function currentPrices(modelId) {
    var today = new Date().toISOString().slice(0, 10), latest = {};
    (D.pricesBy[modelId] || []).forEach(function (p) {
      if (CarVariants.historyOnly(p) || (p.price_type === 'promo' && (!p.effective_to || p.effective_to < today))) return;
      var k = p.price_type + '|' + p.variant, cur = latest[k];
      if (!cur || priceDate(p) > priceDate(cur) || (priceDate(p) === priceDate(cur) && p.observed_on > cur.observed_on)) latest[k] = p;
    });
    return Object.keys(latest).map(function (k) { return latest[k]; })
      .sort(function (a, b) { return a.price_type.localeCompare(b.price_type) || (+a.price_thb - +b.price_thb); });
  }
  function priceRange(modelId, verifiedOnly) {
    var list = currentPrices(modelId).filter(function (p) {
      return p.price_type === 'list' && (!verifiedOnly || p.status === 'verified');
    });
    if (!list.length) return null;
    var values = list.map(function (p) { return +p.price_thb; });
    return [Math.min.apply(null, values), Math.max.apply(null, values), values.length,
      list.some(function (p) { return p.status === 'unverified'; })];
  }
  function priceCaveat(r) { return r[3] ? L(' · includes unverified prices', ' · รวมราคาที่ยังไม่ยืนยัน') : ''; }
  // the name a trim's price records use: its own, else an alias that has records
  function priceName(modelId, variant) {
    function recorded(name) { return (D.pricesBy[modelId] || []).some(function (p) { return trimKey(p.variant) === trimKey(name); }); }
    var alias = !recorded(variant) && (D.aliasesBy && D.aliasesBy[modelId] || []).find(function (a) {
      return trimKey(a.spec_variant) === trimKey(variant) && recorded(a.price_variant);
    });
    return alias ? alias.price_variant : variant;
  }
  // past records exist, for the model or for one trim
  function hasPastPrice(modelId, variant) {
    var name = variant && trimKey(priceName(modelId, variant));
    return (D.pricesBy[modelId] || []).some(function (p) { return CarVariants.historyOnly(p) && (!name || trimKey(p.variant) === name); });
  }
  function noPrice(modelId) { return hasPastPrice(modelId) ? L('No current price', 'ไม่มีราคาปัจจุบัน') : L('No data yet', 'ยังไม่มีข้อมูล'); }
  function rangeText(r, modelId) {
    if (!r) return noPrice(modelId);
    return (r[0] === r[1] ? baht(r[0]) : baht(r[0]) + ' – ' + baht(r[1])) + priceCaveat(r);
  }

  // Hatched band behind months with no source data, so a gap never reads as zero.
  var missingBands = {
    id: 'missingBands',
    beforeDatasetsDraw: function (chart, args, opts) {
      if (!opts || !opts.indices || !opts.indices.length) return;
      var ctx = chart.ctx, area = chart.chartArea, x = chart.scales.x;
      var w = area.width / chart.data.labels.length;
      ctx.strokeStyle = css('--hatch'); ctx.lineWidth = 1;
      opts.indices.forEach(function (i) {
        var left = x.getPixelForValue(i) - w / 2;
        ctx.save();
        ctx.beginPath(); ctx.rect(left, area.top, w, area.height); ctx.clip();  // one month's column only
        for (var s = -area.height; s < w; s += 6) {
          ctx.beginPath(); ctx.moveTo(left + s, area.bottom); ctx.lineTo(left + s + area.height, area.top); ctx.stroke();
        }
        ctx.restore();
      });
    }
  };

  function baseOptions() {
    Chart.defaults.font.family = css('--font');
    Chart.defaults.color = css('--muted');
    // tooltips key each row with the series colour alone, as the legend does
    Chart.defaults.plugins.tooltip.callbacks.labelColor = function (item) {
      var d = item.dataset, line = (d.type || item.chart.config.type) === 'line' && !d.fill;
      var color = line ? d.borderColor : item.chart.getDatasetMeta(item.datasetIndex).controller.getStyle(item.dataIndex).backgroundColor;
      return { borderColor: color, backgroundColor: color };
    };
    return {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { color: css('--ink-2'), boxWidth: 10, boxHeight: 8 } },
        tooltip: {
          backgroundColor: css('--surface'), titleColor: css('--ink'), bodyColor: css('--ink-2'), footerColor: css('--ink'),
          borderColor: css('--axis'), borderWidth: 1, padding: 10, boxWidth: 10, boxHeight: 10, boxPadding: 4, callbacks: {}
        }
      },
      scales: {
        x: { grid: { display: false }, border: { color: css('--axis') }, ticks: { color: css('--muted'), maxRotation: 0, autoSkipPadding: 12 } },
        y: { grid: { color: css('--grid') }, border: { display: false }, ticks: { color: css('--muted') }, beginAtZero: true }
      }
    };
  }
  function kTicks(v) { return v >= 1000 ? (v / 1000) + L('k', ' พัน') : v; }
  function fmtK(v) { return v >= 10000 ? (v / 1000).toFixed(v >= 100000 ? 0 : 1) + L('k', ' พัน') : fmt(v); }
  // change in a share, in percentage points; rounding to 0.0 reads "no change", never "-0.0"
  function ptsText(d) { var r = Math.round(d * 10) / 10; return r === 0 ? L('no change', 'ไม่เปลี่ยน') : (r > 0 ? '▲ +' : '▼ ') + r.toFixed(1) + L(' pts', ' จุด'); }
  function ptsClass(d) { var r = Math.round(d * 10) / 10; return r > 0 ? 'up' : r < 0 ? 'down' : ''; }
  // fuel colours mean something: electrified in cool colours (BEV, PHEV, HEV), combustion in warm and neutral ones
  function fuelColor(code) { return css('--f-' + code); }
  var thaiWordBreaks = LANG === 'th' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('th') : null;
  var shortThaiRegions = new Map([
    ['กรุงเทพมหานคร', ['กรุงเทพฯ']],
    ['ภาคกลาง (ไม่รวมกรุงเทพฯ)', ['ภาคกลาง', 'ไม่รวม กทม.']],
    ['ภาคตะวันออก', ['ตะวันออก']],
    ['ภาคตะวันออกเฉียงเหนือ', ['ภาคอีสาน']]
  ]);
  function wrapLabel(text, width) {
    var lines = [], font = '12px ' + css('--font');
    if (shortThaiRegions.has(text) && textWidth(text, font) > width) return shortThaiRegions.get(text);
    while (textWidth(text, font) > width && text.length > 1) {
      var cut = text.length - 1;
      while (cut > 1 && textWidth(text.slice(0, cut), font) > width) cut--;
      var boundary = text.lastIndexOf(' ', cut);
      if (thaiWordBreaks) {
        for (var token of thaiWordBreaks.segment(text)) {
          if (token.index > cut) break;
          boundary = Math.max(boundary, token.index);
        }
      }
      if (boundary > 0) cut = boundary;
      while (cut > 1 && /\p{Mark}/u.test(text[cut])) cut--;
      lines.push(text.slice(0, cut));
      text = text.slice(cut).trimStart();
    }
    return lines.concat(text);
  }

  // ---------- direct labels: read a chart without matching colours to a legend ----------
  function textWidth(t, font) { var c = textWidth.c || (textWidth.c = document.createElement('canvas').getContext('2d')); c.font = font; return c.measureText(t).width; }
  // a name after the last point of each line, nudged apart so they never overlap (halo keeps them readable over lines)
  var endLabels = {
    id: 'endLabels',
    afterDatasetsDraw: function (chart, args, opts) {
      if (!opts || !opts.on) return;
      var ctx = chart.ctx, area = chart.chartArea, items = [];
      chart.data.datasets.forEach(function (ds, i) {
        var meta = chart.getDatasetMeta(i);
        if (meta.hidden) return;
        for (var k = ds.data.length - 1; k >= (opts.format ? ds.data.length - 1 : 0); k--) {   // a value label is only true for the last period
          var v = ds.data[k], pt = meta.data[k];
          if (v !== null && v !== undefined && pt && isFinite(pt.y)) { items.push({ x: pt.x + 8, y: pt.y, text: opts.format ? opts.format(v) : ds.label }); break; }
        }
      });
      items.sort(function (a, b) { return a.y - b.y; });
      for (var i = 1; i < items.length; i++) if (items[i].y - items[i - 1].y < 13) items[i].y = items[i - 1].y + 13;
      var over = items.length ? items[items.length - 1].y - area.bottom : 0;
      if (over > 0) items.forEach(function (it) { it.y -= over; });
      ctx.save();
      ctx.font = opts.font; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.fillStyle = css('--ink');
      items.forEach(function (it) {
        ctx.strokeStyle = css('--surface'); ctx.lineWidth = 3; ctx.strokeText(it.text, it.x, it.y);
        ctx.fillText(it.text, it.x, it.y);
      });
      ctx.restore();
    }
  };
  // turns end labels on when the chart is wide enough; returns whether it did (the legend is then redundant)
  function withEndLabels(o, canvas, names) {
    if ((canvas.parentNode.clientWidth || 0) < 560) return false;
    var font = '600 11px ' + css('--font'), w = Math.max.apply(null, names.map(function (n) { return textWidth(n, font); }).concat([0]));
    o.plugins.endLabels = { on: true, font: font };
    o.layout = o.layout || {};
    o.layout.padding = Object.assign({}, o.layout.padding, { right: Math.min(170, Math.ceil(w) + 14) });
    return true;
  }
  // names periods counting back from the newest, so the last one is always readable
  function lastTicks(options) {
    options.scales.x.ticks.autoSkip = false;
    options.scales.x.ticks.callback = function (value, i, ticks) {
      var widest = Math.max.apply(null, this.getLabels().map(function (t) { return textWidth(String(t), '12px ' + css('--font')); }));
      var every = Math.max(1, Math.ceil(ticks.length * (widest + 14) / Math.max(1, this.chart.width - 90)));
      return (ticks.length - 1 - i) % every ? '' : this.getLabelForValue(value);
    };
  }
  // a 100% stacked area: each layer's name and latest share at the right edge, when the layer is tall enough
  var areaLabels = {
    id: 'areaLabels',
    afterDatasetsDraw: function (chart, args, opts) {
      if (!opts || !opts.on) return;
      var ctx = chart.ctx, area = chart.chartArea, below = area.bottom;
      ctx.save();
      ctx.textBaseline = 'middle';
      ctx.font = '600 11px ' + css('--font'); ctx.fillStyle = css('--ink');
      ctx.fillText(chart.data.labels[chart.data.labels.length - 1], area.right + 8, area.top - 9);   // the shares are this period's, not the range's
      ctx.font = '11px ' + css('--font');
      chart.data.datasets.forEach(function (ds, i) {
        var meta = chart.getDatasetMeta(i), pt = meta.data[meta.data.length - 1];
        if (!pt || pt.skip) return;
        var top = pt.y, v = ds.data[ds.data.length - 1], y = (top + below) / 2;
        if (below - top >= 12) {
          ctx.fillStyle = chart.getDatasetMeta(i).controller.getStyle(0).backgroundColor; ctx.fillRect(area.right + 8, y - 4, 8, 8);
          ctx.fillStyle = css('--ink-2'); ctx.fillText(ds.label + ' ' + Math.round(v) + '%', area.right + 20, y);
        }
        below = top;
      });
      ctx.restore();
    }
  };
  // a horizontal 100% stacked bar: the share printed inside each segment wide enough to hold it
  var segLabels = {
    id: 'segLabels',
    afterDatasetsDraw: function (chart, args, opts) {
      var ctx = chart.ctx;
      ctx.save();
      ctx.font = '600 10.5px ' + css('--font'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      chart.data.datasets.forEach(function (ds, i) {
        var meta = chart.getDatasetMeta(i);
        if (meta.hidden) return;
        meta.data.forEach(function (bar, k) {
          var v = ds.data[k];
          if (!v || Math.abs(bar.x - bar.base) < 30) return;
          var label = (opts.digits ? v.toFixed(opts.digits) : Math.round(v)) + '%';
          if (ctx.measureText(label).width + 6 > Math.abs(bar.x - bar.base)) return;
          ctx.fillStyle = tint(ds.seriesColor || ds.backgroundColor, 100).fg;
          ctx.fillText(label, (bar.x + bar.base) / 2, bar.y);
        });
      });
      ctx.restore();
    }
  };

  // ---------- trend chart (lines over all months) ----------
  // Color follows the entity: each selection keeps its slot while selected.
  function makeTrend(root, cfg) {
    var slots = {};
    var mode = cfg.mode || 'units';
    var c = card(cfg.title, cfg.subtitle, cfg.note || L('Up to ', 'เลือกได้สูงสุด ') + MAX_SERIES + L(' series. Gaps are months with no data', ' รายการ เส้นที่ขาดคือเดือนที่ไม่มีข้อมูล'));
    var controls = el('div', { class: 'controls' });
    var listId = cfg.key + 'List';
    var input = el('input', { type: 'search', placeholder: L('Search to add…', 'ค้นหาเพื่อเพิ่ม…'), list: listId, 'aria-label': L('Add to ', 'เพิ่มใน') + cfg.title, id: cfg.key + 'Search' });
    var dl = el('datalist', { id: listId });
    cfg.options().forEach(function (o) { dl.appendChild(el('option', { value: o.label })); });
    var seg = el('div', { class: 'seg', role: 'group', 'aria-label': L('Unit', 'หน่วย') });
    [['units', L('Vehicles', 'จำนวน (คัน)')], ['share_pct', L('Share (%)', 'ส่วนแบ่ง (%)')]].forEach(function (m) {
      var b = el('button', { type: 'button', 'aria-pressed': String(m[0] === mode) }, m[1]);
      b.addEventListener('click', function () {
        mode = m[0];
        seg.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        draw();
      });
      seg.appendChild(b);
    });
    add(controls, input, dl, seg);
    c.head.appendChild(controls);
    var chips = el('div', { class: 'chips' });
    var box = el('div', { class: 'chart-box' });
    var canvas = el('canvas', { 'aria-label': cfg.title, 'data-export-key': cfg.key });
    box.appendChild(canvas);
    add(c, chips, box);
    root.appendChild(c);

    input.addEventListener('change', function () {
      var options = cfg.options(), hit = options.filter(function (o) { return o.label === input.value; })[0], found = hit ? [] : AutoUI.matchLabels(options, input.value);
      if (found.length === 1) hit = found[0].it;   // a Thai name or typo that can only mean one entry
      if (hit) { addId(hit.id); input.value = ''; }
    });

    function addId(id) {
      if (id in slots) return;
      var used = Object.keys(slots).map(function (k) { return slots[k]; });
      for (var s = 0; s < MAX_SERIES; s++) if (used.indexOf(s) < 0) break;
      if (s >= MAX_SERIES) {
        flash(L('The ', 'กราฟ') + cfg.title + L(' chart shows at most ', 'แสดงได้สูงสุด ') + MAX_SERIES + L(' series. Remove one first', ' รายการ ลบรายการเดิมก่อน'));
        return;
      }
      slots[id] = s; draw();
      if (cfg.onUser) cfg.onUser(ids());
    }
    function remove(id) { delete slots[id]; draw(); if (cfg.onUser) cfg.onUser(ids()); }
    function ids() { return Object.keys(slots).sort(function (a, b) { return slots[a] - slots[b]; }); }

    function draw() {
      chips.textContent = '';
      ids().forEach(function (id) {
        var chip = el('span', { class: 'chip' });
        var dot = el('i'); dot.style.background = seriesColor(slots[id]);
        add(chip, dot, cfg.href ? link(cfg.href(id), cfg.nameOf(id), 'chip-link') : document.createTextNode(cfg.nameOf(id)));
        var x = el('button', { type: 'button', 'aria-label': L('Remove ', 'ลบ ') + cfg.nameOf(id) }, L('Remove', 'ลบ'));
        x.addEventListener('click', function () { remove(id); });
        chip.appendChild(x); chips.appendChild(chip);
      });
      var surface = css('--surface');
      var datasets = ids().map(function (id) {
        var byP = cfg.rows ? cfg.rows[id] || {} : null;
        return {
          label: cfg.nameOf(id),
          data: cfg.values ? cfg.values(id, mode) : D.market.map(function (r) {
            if (r.status !== 'ok') return null;             // no source data: a gap, never zero
            var row = byP[r.period];
            return row ? +row[mode] : 0;                    // absent from a published month = no registrations
          }),
          borderColor: seriesColor(slots[id]), backgroundColor: seriesColor(slots[id]),
          borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointHoverBorderColor: surface, pointHoverBorderWidth: 2,
          tension: 0, spanGaps: false
        };
      });
      var opt = baseOptions();
      opt.plugins.missingBands = { indices: cfg.labels ? [] : missingIndices() };
      opt.plugins.legend.display = datasets.length > 1 && !withEndLabels(opt, canvas, datasets.map(function (d) { return d.label; }));
      lineLegend(opt); lastTicks(opt);
      opt.scales.y.ticks.callback = function (v) { return mode === 'units' ? kTicks(v) : v + '%'; };
      opt.plugins.tooltip.callbacks.label = function (ctx) {
        return ' ' + ctx.dataset.label + ': ' + (mode === 'units' ? fmt(ctx.raw) + L(' vehicles', ' คัน') : (+ctx.raw).toFixed(2) + '%');
      };
      canvas.dataset.unit = mode === 'units' ? 'registrations' : 'share';
      if (charts[cfg.key]) charts[cfg.key].destroy();
      charts[cfg.key] = createChart(canvas, {
        type: 'line', data: { labels: cfg.labels ? cfg.labels() : D.market.map(function (r) { return monthLabel(r.period); }), datasets: datasets },
        options: opt, plugins: [missingBands, endLabels]
      });
      if (cfg.onChange) cfg.onChange(ids());
    }
    cfg.defaults().forEach(function (id, i) { if (i < MAX_SERIES) slots[id] = i; });
    draw();
    return { toggle: function (id) { if (id in slots) remove(id); else addId(id); }, has: function (id) { return id in slots; }, ids: ids };
  }

  function modelOptions(filter) {
    return function () {
      return Object.keys(D.modelRows).filter(filter || function () { return true; })
        .map(function (id) { return { id: id, label: modelName(id) }; })
        .sort(function (a, b) { return a.label.localeCompare(b.label); });
    };
  }

  // ---------- market explorer (home): filters, stacked bars vs last year, regions, map ----------
  var REGION_GROUPS = [['bkk', L('Bangkok', 'กรุงเทพมหานคร')], ['central', L('Central (excl. Bangkok)', 'ภาคกลาง (ไม่รวมกรุงเทพฯ)')], ['east', L('East', 'ภาคตะวันออก')],
    ['northeast', L('Northeast', 'ภาคตะวันออกเฉียงเหนือ')], ['north', L('North', 'ภาคเหนือ')], ['west', L('West', 'ภาคตะวันตก')], ['south', L('South', 'ภาคใต้')]];
  var RANGES = [['12', L('12 months', '12 เดือน')], ['24', L('24 months', '24 เดือน')], ['36', L('3 years', '3 ปี')], ['ytd', L('This year', 'ปีนี้')], ['all', L('All', 'ทั้งหมด')], ['custom', L('Custom', 'กำหนดเอง')]];
  var GRAINS = [['m', L('Monthly', 'รายเดือน')], ['q', L('Quarterly', 'รายไตรมาส')], ['y', L('Yearly', 'รายปี')]];
  var M = { range: '12', grain: 'm', cats: { RY1: true, RY2: true, RY3: true }, area: 'all', from: null, to: null, metric: 'units' };

  // Region bars and comparison columns use the same hues. Maps use a single metric scale.
  var HUE = { north: '--r-north', northeast: '--r-northeast', central: '--r-central', east: '--r-east', west: '--r-west', south: '--r-south', bkk: '--r-bkk' };
  function regionGroup(iso) { return iso === 'TH-10' ? 'bkk' : D.provinceInfo[iso].region; }
  function areaProvinces(area) {
    if (area === 'all') return null;
    var all = Object.keys(D.provinceInfo);
    if (area === 'bkk') return ['TH-10'];
    if (area === 'upcountry') return all.filter(function (i) { return i !== 'TH-10'; });
    if (area.indexOf('region:') === 0) { var rg = area.slice(7); return all.filter(function (i) { return D.provinceInfo[i].region === rg; }); }
    return [area.slice(5)];   // 'prov:TH-50'
  }
  function areaLabel(area) {
    if (area === 'all') return L('Whole country', 'ทั้งประเทศ');
    if (area === 'bkk') return L('Bangkok', 'กรุงเทพมหานคร');
    if (area === 'upcountry') return L('Outside Bangkok', 'ต่างจังหวัด (ไม่รวมกรุงเทพฯ)');
    if (area.indexOf('region:') === 0) return D.regionName[area.slice(7)] + (area === 'region:central' ? L(' (incl. Bangkok)', ' (รวมกรุงเทพฯ)') : '');
    return LANG === 'en' ? provName(area.slice(5)) : 'จ.' + provName(area.slice(5));
  }
  function selCats() { return ['RY1', 'RY2', 'RY3'].filter(function (c) { return M.cats[c]; }); }
  // units for one month, area and category (0 when absent from a published month)
  function unitsFor(period, isos, cat) {
    if (!isos) return +D.marketBy[period][cat.toLowerCase()];
    var byIso = D.provBy[period] || {}, s = 0;
    isos.forEach(function (i) { s += (byIso[i] && byIso[i][cat]) || 0; });
    return s;
  }
  // a month the DLT has published only as national totals: no area split, so it exists for the whole country only
  function provPeriod() {
    var r = D.provisional[D.provisional.length - 1];
    return r && r.period > lastOk() && M.area === 'all' ? r.period : null;
  }
  function selectedMonths(state = M) {
    var ps = okPeriods(), last = ps[ps.length - 1];
    if (state.range === 'all') return ps;
    if (state.range === 'ytd') return ps.filter(function (p) { return p.slice(0, 4) === last.slice(0, 4); });
    if (state.range === 'custom') return ps.filter(function (p) { return p >= state.from && p <= state.to; });
    return ps.slice(-(+state.range));
  }
  function shiftMonth(p, n) {
    var y = +p.slice(0, 4), m = +p.slice(5, 7) + n;
    while (m < 1) { m += 12; y--; }
    while (m > 12) { m -= 12; y++; }
    return y + '-' + (m < 10 ? '0' : '') + m;
  }
  // A range total is compared with the same calendar months 1, 2 or 3 years earlier, the first that does not overlap
  // the range: 12 months -> the year before, 24 months -> the 24 months before, an 18-month range -> 2 years earlier.
  // (Always shifting by 12 compared 24 months with a period sharing a year with them.) Single months and chart
  // buckets still compare with the same month a year earlier.
  function priorShift(months) { return 12 * Math.max(1, Math.ceil(months.length / 12)); }
  function priorMonths(months) { var k = priorShift(months); return months.map(function (p) { return shiftMonth(p, -k); }); }
  function priorOk(months) { return priorMonths(months).every(function (p) { return D.okSet[p]; }); }
  // how that comparison reads: 'noun' (in a sentence), 'title' (a row or column name), 'short' (a narrow column)
  function priorText(months, form) {
    var k = priorShift(months), n = months.length, y = k / 12;
    var t = k === 12 ? { noun: L('the same period last year', 'ช่วงเดียวกันปีก่อน'), title: L('Same period last year', 'ช่วงเดียวกันปีก่อน'), short: L('YoY', 'เทียบปีก่อน') }
      : k === n ? { noun: L('the previous ' + n + ' months', n + ' เดือนก่อนหน้า'), title: L('Previous ' + n + ' months', n + ' เดือนก่อนหน้า'), short: L('vs prev. ' + n + ' mo', 'เทียบ ' + n + ' ด. ก่อน') }
      : { noun: L('the same months ' + y + ' years earlier', 'เดือนเดียวกันเมื่อ ' + y + ' ปีก่อน'), title: L('Same months ' + y + ' years earlier', 'เดือนเดียวกันเมื่อ ' + y + ' ปีก่อน'), short: L('vs ' + y + ' yrs earlier', 'เทียบ ' + y + ' ปีก่อน') };
    return t[form];
  }
  function bucketKey(p) {
    if (M.grain === 'm') return p;
    if (M.grain === 'q') return p.slice(0, 4) + '-Q' + Math.ceil(+p.slice(5, 7) / 3);
    return p.slice(0, 4);
  }
  function bucketLabel(k, n) {
    var y = yearOf(+k.slice(0, 4));
    if (M.grain === 'm') return monthLabel(k);
    if (M.grain === 'q') return 'Q' + k.slice(6) + (LANG === 'en' ? ' ' : '/') + String(y).slice(2) + (n < 3 ? '*' : '');
    return String(y) + (n < 12 ? ' (' + n + L(' mo)', ' ด.)') : '');
  }

  var CAT_COLORS = ['--s6', '--s2', '--s7'];   // RY1-RY3, shared by the filter dots and the market chart
  function buildMarketControls(state) {
    function seg(id, items, key) {
      var box = document.getElementById(id);
      box.textContent = '';
      items.forEach(function (it) {
        var b = el('button', { type: 'button', 'aria-pressed': String(state[key] === it[0]) }, it[1]);
        b.addEventListener('click', function () {
          state[key] = it[0];
          box.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
          document.getElementById('fCustom').hidden = !pageFilters(D.page).range || state.range !== 'custom';
          previewFilters();
        });
        box.appendChild(b);
      });
    }
    seg('fRange', RANGES, 'range');
    seg('fGrain', GRAINS, 'grain');
    var cats = document.getElementById('fCats');
    cats.textContent = '';
    CATS.forEach(function (c, k) {
      var code = c[0].toUpperCase();
      var b = el('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(state.cats[code]), title: c[1] });
      var dot = el('i'); dot.style.background = 'var(' + CAT_COLORS[k] + ')';
      add(b, dot, document.createTextNode(CAT_LABEL[code]));
      b.addEventListener('click', function () {
        if (state.cats[code] && Object.values(state.cats).filter(Boolean).length === 1) return;   // keep at least one category
        state.cats[code] = !state.cats[code]; b.setAttribute('aria-pressed', String(state.cats[code])); previewFilters();
      });
      cats.appendChild(b);
    });
    var area = document.getElementById('fArea');
    area.textContent = '';
    [['all', L('Whole country', 'ทั้งประเทศ')], ['bkk', L('Bangkok', 'กรุงเทพมหานคร')], ['upcountry', L('Outside Bangkok', 'ต่างจังหวัด (ไม่รวมกรุงเทพฯ)')]].forEach(function (o) {
      area.appendChild(el('option', { value: o[0] }, o[1]));
    });
    var og = el('optgroup', { label: L('Regions', 'ภูมิภาค') });
    Object.keys(D.regionName).forEach(function (r) { og.appendChild(el('option', { value: 'region:' + r }, areaLabel('region:' + r))); });
    area.appendChild(og);
    var op = el('optgroup', { label: L('Provinces', 'จังหวัด') });
    Object.keys(D.provinceInfo).sort(function (a, b) { return provName(a).localeCompare(provName(b), LANG); })
      .forEach(function (i) { op.appendChild(el('option', { value: 'prov:' + i }, provName(i))); });
    area.appendChild(op);
    area.value = state.area;
    area.onchange = function () { state.area = area.value; previewFilters(); };
    var ps = okPeriods(), from = document.getElementById('fFrom'), to = document.getElementById('fTo');
    from.textContent = ''; to.textContent = '';
    ps.forEach(function (p) {
      from.appendChild(el('option', { value: p }, monthLabel(p, true)));
      to.appendChild(el('option', { value: p }, monthLabel(p, true)));
    });
    state.from = state.from || ps[Math.max(0, ps.length - 12)]; state.to = state.to || ps[ps.length - 1];
    from.value = state.from; to.value = state.to;
    function onRange() {
      state.from = from.value; state.to = to.value;
      if (state.from > state.to) { var t = state.from; state.from = state.to; state.to = t; from.value = state.from; to.value = state.to; }
      previewFilters();
    }
    from.onchange = onRange; to.onchange = onRange;
    document.getElementById('fCustom').hidden = state.range !== 'custom';
  }

  var filterBar = document.getElementById('filterbar');
  new ResizeObserver(function () {
    filterBar.parentNode.style.setProperty('--filter-offset', (filterBar.offsetHeight + 14) + 'px');
  }).observe(filterBar);
  var panel = document.getElementById('filterControls'), draft;
  var toggleFilters = document.getElementById('filterToggle');
  function previewFilters() {
    var isos = areaProvinces(draft.area), ps = okPeriods();
    var months = pageFilters(D.page).range ? selectedMonths(draft) : ps;
    var cats = Object.keys(draft.cats).filter(function (k) { return draft.cats[k]; });
    function count(list) {
      var sum = 0;
      list.forEach(function (p) { cats.forEach(function (cat) { sum += unitsFor(p, isos, cat); }); });
      return fmt(sum) + L(' vehicles', ' คัน');
    }
    if (D.page === 'report') months = [analysis.month];
    var text = count(months) + ' · ' + months.length + L(' mo', ' เดือน');
    if (D.page === 'periods') {
      text = ['a', 'b'].map(function (k) {
        return k.toUpperCase() + ' ' + count(ps.filter(function (p) { return p >= analysis[k + 1] && p <= analysis[k + 2]; }));
      }).join(' · ');
    }
    document.getElementById('filterPreview').textContent = L('Registrations · ', 'ยอดจดทะเบียน · ') + text;
  }
  function prepareFilters(reset) {
    draft = { ...M, cats: { ...M.cats } };
    var pf = pageFilters(D.page);
    if (reset) {
      draft.area = 'all';
      Object.keys(draft.cats).forEach(function (k) { draft.cats[k] = true; });
      if (pf.range) { draft.range = '12'; draft.from = draft.to = null; }
      if (pf.grain) draft.grain = 'm';
    }
    buildMarketControls(draft);
    document.getElementById('fCustom').hidden = !pf.range || draft.range !== 'custom';
    previewFilters();
  }
  function setFilterPanel(open) {
    toggleFilters.setAttribute('aria-expanded', String(open));
    if (!open) { panel.close(); return; }
    prepareFilters(false);
    panel.showModal();
    panel.querySelector('.filter-body').scrollTop = 0;
  }
  toggleFilters.onclick = function () { setFilterPanel(true); };
  panel.onclose = function () { toggleFilters.setAttribute('aria-expanded', 'false'); };
  document.getElementById('cancelFilters').onclick = function () { setFilterPanel(false); };
  document.getElementById('draftReset').onclick = function () { prepareFilters(true); };
  document.getElementById('applyFilters').onclick = function () {
    Object.assign(M, draft);
    setFilterPanel(false);
    renderExplorer();
  };
  // Only expose filters that affect the current view. An excluded category is
  // restored independently, so removing its chip never leaves zero categories.
  function activeFilters() {
    var f = pageFilters(D.page), filters = [];
    function addFilter(key, label, clear) { filters.push({ key: key, label: label, clear: clear }); }
    if (D.page === 'periods' || D.page === 'report') {
      var defaults = analysisDefaults(D.page);
      if (Object.keys(defaults).some(function (k) { return defaults[k] !== analysis[k]; })) {
        addFilter('analysis', D.page === 'report' ? monthLabel(analysis.month, true) : L('Custom comparison', 'การเปรียบเทียบที่กำหนดเอง'), function () { analysis = defaults; });
      }
    }
    if (D.page === 'finder') {
      if (finder.make) addFilter('make', brandLabel(finder.make), function () { finder.make = ''; });
      if (finder.body) addFilter('body', bodyName(finder.body), function () { finder.body = ''; });
      if (finder.min) addFilter('min', L('From ', 'ตั้งแต่ ') + baht(finder.min), function () { finder.min = ''; });
      if (finder.max) addFilter('max', L('Up to ', 'ไม่เกิน ') + baht(finder.max), function () { finder.max = ''; });
      if (finder.use) addFilter('use', driving[finder.use][0], function () { finder.use = ''; });
      if (finder.order) addFilter('order', finder.order === 'popular' ? L('Popularity', 'ความนิยม') : L('Lowest price first', 'ราคาต่ำสุดก่อน'), function () { finder.order = ''; });
    }
    if (f.area && M.area !== 'all') addFilter('area', areaLabel(M.area), function () { M.area = 'all'; });
    if (f.range && M.range !== '12') {
      var range = M.range === 'custom' ? monthLabel(M.from) + ' – ' + monthLabel(M.to)
        : RANGES.find(function (r) { return r[0] === M.range; })[1];
      addFilter('range', range, function () { M.range = '12'; M.from = M.to = null; });
    }
    if (f.grain && M.grain !== 'm') addFilter('grain', GRAINS.find(function (g) { return g[0] === M.grain; })[1], function () { M.grain = 'm'; });
    if (f.cats) Object.keys(M.cats).forEach(function (c) {
      if (!M.cats[c]) addFilter(c, L('Exclude ', 'ไม่รวม ') + CAT_LABEL[c], function () { M.cats[c] = true; });
    });
    if ((D.page === 'overview' || D.page === 'regions') && M.metric !== 'units') {
      addFilter('metric', L('Per 1,000 people', 'ต่อประชากร 1,000 คน'), function () { M.metric = 'units'; });
    }
    if (D.page === 'prices') {
      if (budget.band !== 'all') addFilter('band', PRICE_BANDS[+budget.band][2], function () { budget.band = 'all'; });
      if (budget.max !== null) addFilter('max', L('Up to ', 'ไม่เกิน ') + baht(budget.max), function () { budget.max = null; });
    }
    return filters;
  }
  function clearFilters(filters) {
    filters.forEach(function (filter) { filter.clear(); });
    D.controlsBuilt = false;
    buildControlsOnce();
    renderExplorer();
  }
  function renderFilterChips() {
    var row = document.getElementById('activeFilters'), filters = activeFilters();
    row.hidden = !filters.length;
    row.replaceChildren();
    filters.forEach(function (filter, index) {
      var button = el('button', { type: 'button', 'data-filter': filter.key,
        'aria-label': L('Remove filter: ', 'ลบตัวกรอง: ') + filter.label }, filter.label);
      button.appendChild(el('span', { 'aria-hidden': 'true' }, '×'));
      button.onclick = function () {
        clearFilters([filter]);
        (row.children[index] || row.lastElementChild || document.getElementById('filterToggle')).focus({ preventScroll: true });
      };
      row.appendChild(button);
    });
  }
  document.getElementById('resetFilters').onclick = function () { clearFilters(activeFilters()); };

  // total above each stacked bar when there are few enough bars to read them
  var totalLabels = {
    id: 'totalLabels',
    afterDatasetsDraw: function (chart, args, opts) {
      if (!opts || !opts.totals) return;
      var slot = chart.chartArea.width / chart.data.labels.length, crowded = slot < 34, lastIndex = opts.totals.length - 1;
      var ctx = chart.ctx, meta = chart.getDatasetMeta(opts.topIndex);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.strokeStyle = css('--surface'); ctx.lineWidth = 3; ctx.lineJoin = 'round';
      opts.totals.forEach(function (t, i) {
        if (!meta.data[i]) return;
        // crowded: only the peak and the latest period, and the latest wins when they would touch
        if (crowded && (!opts.hi[i] || i !== lastIndex && (lastIndex - i) * slot < 56)) return;
        var y = chart.scales.y.getPixelForValue(t), mark = opts.marks && opts.marks[i];
        if (mark !== null && mark !== undefined) {
          var my = chart.scales.y.getPixelForValue(mark);
          if (my > y - 20 && my < y + 2) y = my - 3;   // lift the label above the prior-year value at this bucket
        }
        var hi = opts.hi && opts.hi[i];
        ctx.font = (hi ? '600 12px ' : '11px ') + css('--font'); ctx.fillStyle = hi ? css('--ink') : css('--ink-2');
        var label = fmtK(t), half = ctx.measureText(label).width / 2, x = Math.min(meta.data[i].x, chart.width - half - 2);
        ctx.strokeText(label, x, y - 5);
        ctx.fillText(label, x, y - 5);
      });
      ctx.restore();
    }
  };

  function renderMarketCard() {
    var isos = areaProvinces(M.area), cats = selCats(), months = selectedMonths();
    var order = [], buckets = {}, prov = provPeriod();
    // the chart and table also carry the national-total-only month when the range reaches the latest full month (the stats and map below do not)
    var chartMonths = prov && months[months.length - 1] === lastOk() ? months.concat(prov) : months;
    chartMonths.forEach(function (p) {
      var k = bucketKey(p);
      if (!buckets[k]) { buckets[k] = { months: [], cat: {}, total: 0, prev: 0, prevOk: true }; order.push(k); }
      var b = buckets[k];
      b.months.push(p);
      if (p === prov) b.prov = true;
      cats.forEach(function (c) { var v = unitsFor(p, isos, c); b.cat[c] = (b.cat[c] || 0) + v; b.total += v; });
      var q = shiftMonth(p, -12);
      if (!D.okSet[q]) b.prevOk = false;
      else cats.forEach(function (c) { b.prev += unitsFor(q, isos, c); });
    });
    var total = 0, prev = 0, prevOk = priorOk(months);
    months.forEach(function (p) { cats.forEach(function (c) { total += unitsFor(p, isos, c); }); });   // ok months only: the stats exclude the national-total-only month
    if (prevOk) priorMonths(months).forEach(function (q) { cats.forEach(function (c) { prev += unitsFor(q, isos, c); }); });

    // stats
    var last = months[months.length - 1], before = shiftMonth(last, -1), lastV = 0, beforeV = null;
    cats.forEach(function (c) { lastV += unitsFor(last, isos, c); });
    if (D.okSet[before]) { beforeV = 0; cats.forEach(function (c) { beforeV += unitsFor(before, isos, c); }); }
    function stat(label, value, detail, cls) {
      return add(el('div', { class: 'stat' }), el('span', { class: 'label' }, label), el('span', { class: 'value' }, value),
        el('span', { class: 'detail ' + (cls || '') }, detail));
    }
    var yoy = prevOk && prev ? 100 * (total - prev) / prev : null;
    var mom = beforeV ? 100 * (lastV - beforeV) / beforeV : null;
    var stats = document.getElementById('mStats');
    stats.textContent = '';
    add(stats,
      stat(L('Total · ', 'รวม · ') + areaLabel(M.area), fmt(total) + L(' vehicles', ' คัน'), monthLabel(months[0]) + ' – ' + monthLabel(last)),
      stat(prevOk ? L('vs ', 'เทียบ') + priorText(months, 'noun') : L('vs an earlier period', 'เทียบช่วงก่อนหน้า'), signedPercent(yoy),
        prevOk ? monthLabel(priorMonths(months)[0]) + ' – ' + monthLabel(priorMonths(months)[months.length - 1]) + ': ' + fmt(prev) + L(' vehicles', ' คัน')
          : L('The data starts in ', 'ข้อมูลเริ่ม ') + monthLabel(okPeriods()[0], true) + L('; choose a shorter range', ' เลือกช่วงที่สั้นลง'),
        yoy === null ? '' : yoy >= 0 ? 'up' : 'down'),
      stat(L('Monthly average', 'เฉลี่ยต่อเดือน'), fmt(Math.round(total / months.length)) + L(' vehicles', ' คัน'), months.length + L(' months', ' เดือน')),
      stat(L('Latest month · ', 'เดือนล่าสุด · ') + monthLabel(last, true), fmt(lastV) + L(' vehicles', ' คัน'), mom === null ? '' : L('vs previous month ', 'จากเดือนก่อน ') + signedPercent(mom), mom === null ? '' : mom >= 0 ? 'up' : 'down'));
    if (prov) {
      var provV = 0, okV = 0;
      cats.forEach(function (c) { provV += unitsFor(prov, null, c); okV += unitsFor(lastOk(), null, c); });
      var provMom = okV ? 100 * (provV - okV) / okV : null;
      add(stats, stat(monthLabel(prov, true) + L(' · national total only', ' · ยอดรวมทั้งประเทศเท่านั้น'), fmt(provV) + L(' vehicles', ' คัน'),
        (provMom === null ? '' : signedPercent(provMom) + ' ' + L('vs previous month · ', 'จากเดือนก่อน · ')) + L('awaiting brand and model data', 'รอข้อมูลยี่ห้อและรุ่น'),
        provMom === null ? '' : provMom >= 0 ? 'up' : 'down'));
    }

    // main chart: stacked categories + same period last year (one axis, same unit)
    var datasets = [], legendText = [], categoryColors = CAT_COLORS.map(css);
    CATS.forEach(function (c, k) {
      var code = c[0].toUpperCase();
      if (!M.cats[code]) return;
      legendText.push(CAT_LABEL[code]);
      datasets.push({ type: 'bar', label: c[1], data: order.map(function (key) { return buckets[key].cat[code]; }),
        backgroundColor: function (ctx) { var col = categoryColors[k]; return buckets[order[ctx.dataIndex]].prov && /^#[0-9a-f]{6}$/i.test(col) ? col + '66' : col; },   // the national-total-only month is drawn faded
        borderWidth: 0, borderSkipped: 'start', maxBarThickness: 34, stack: 'm', order: 2 });   // no separators: they hid the thin RY2 band
    });
    datasets[datasets.length - 1].borderRadius = { topLeft: 4, topRight: 4 };
    var topIndex = datasets.length - 1;
    var priorTotals = order.map(function (key) { return buckets[key].prevOk ? buckets[key].prev : null; });
    legendText.push(L('Last year', 'ปีก่อน'));
    datasets.push({ type: 'line', label: L('Same period last year (total)', 'ช่วงเดียวกันปีก่อน (รวม)'), data: priorTotals,
      borderColor: css('--ink'), backgroundColor: css('--ink'), borderDash: [6, 4], borderWidth: 2,
      spanGaps: false, pointRadius: function (context) {
        var i = context.dataIndex;
        return Number.isFinite(priorTotals[i]) &&
          !Number.isFinite(priorTotals[i - 1]) && !Number.isFinite(priorTotals[i + 1]) ? 4 : 0;
      },
      pointHoverRadius: 4, pointBorderColor: css('--surface'), pointBorderWidth: 1, order: 0 });
    var opt = baseOptions();
    opt.plugins.seriesStyle = false;   // this chart uses its own line and point styling
    opt.plugins.legend.onClick = null;   // keep the visible categories in sync with the displayed totals
    Object.assign(opt.plugins.legend.labels, { usePointStyle: true, pointStyleWidth: 12 });
    opt.plugins.legend.labels.generateLabels = function (chart) {
      return Chart.defaults.plugins.legend.labels.generateLabels(chart).map(function (item) {
        item.text = legendText[item.datasetIndex];
        item.pointStyle = item.datasetIndex === topIndex + 1 ? 'line' : 'rect';
        if (item.pointStyle === 'line') {
          item.strokeStyle = css('--ink');
          item.lineWidth = 2;
        }
        return item;
      });
    };
    opt.scales.x.stacked = true; opt.scales.y.stacked = true;
    opt.scales.y.ticks.callback = kTicks;
    lastTicks(opt);
    opt.layout = { padding: { top: 18 } };
    var totals = order.map(function (k) { return buckets[k].total; });
    var full = order.filter(function (k) { return !buckets[k].prov && buckets[k].months.length === (M.grain === 'm' ? 1 : M.grain === 'q' ? 3 : 12); });
    var peakK = full.reduce(function (m, k) { return !m || buckets[k].total > buckets[m].total ? k : m; }, null);
    var lowK = full.reduce(function (m, k) { return !m || buckets[k].total < buckets[m].total ? k : m; }, null);
    var lastK = order[order.length - 1];
    opt.plugins.totalLabels = { totals: totals, topIndex: topIndex, marks: priorTotals,
      hi: order.map(function (k) { return k === peakK || k === lastK; }) };
    var insight = document.getElementById('mInsight');
    var avg = full.length ? full.reduce(function (s, k) { return s + buckets[k].total; }, 0) / full.length : 0;
    insight.textContent = '';
    if (full.length >= 3 && peakK !== lowK) {
      function part(label, k) { return label + ' ' + bucketLabel(k, buckets[k].months.length) + ' ' + fmt(buckets[k].total) + L(' vehicles', ' คัน'); }
      var lastFull = full[full.length - 1], dv = avg ? 100 * (buckets[lastFull].total - avg) / avg : 0;
      insight.textContent = part(L('Peak', 'สูงสุด'), peakK) + ' · ' + part(L('Lowest', 'ต่ำสุด'), lowK) + ' · ' +
        bucketLabel(lastFull, buckets[lastFull].months.length) + ' ' + (dv >= 0 ? L('is above', 'สูงกว่า') : L('is below', 'ต่ำกว่า')) + L(' the period average by ', 'ค่าเฉลี่ยช่วงนี้ ') + Math.abs(dv).toFixed(1) + '%';
    }
    opt.plugins.tooltip.callbacks = {
      title: function (items) {
        var b = buckets[order[items[0].dataIndex]];
        return items[0].label + (b.months.length > 1 ? ' (' + monthLabel(b.months[0]) + '–' + monthLabel(b.months[b.months.length - 1]) + ')' : '') + (b.prov ? L(' · national total only', ' · ยอดรวมเท่านั้น') : '');
      },
      label: function (c) { return c.raw === null ? ' ' + c.dataset.label + L(': no data', ': ไม่มีข้อมูล') : ' ' + c.dataset.label + ': ' + fmt(c.raw) + L(' vehicles', ' คัน'); },
      footer: function (items) {
        var b = buckets[order[items[0].dataIndex]];
        return L('Total ', 'รวม ') + fmt(b.total) + L(' vehicles', ' คัน') + (b.prevOk && b.prev ? L(' · vs last year ', ' · เทียบปีก่อน ') + signedPercent(100 * (b.total - b.prev) / b.prev) : '');
      }
    };
    var marketCanvas = document.getElementById('marketChart');
    marketCanvas.dataset.exportFrom = chartMonths[0];
    marketCanvas.dataset.exportTo = chartMonths[chartMonths.length - 1];
    marketCanvas.dataset.exportNote = chartMonths.includes(prov) ? L('Latest month provisional, national totals only', 'เดือนล่าสุดเป็นยอดรวมเบื้องต้นทั่วประเทศ') : '';
    if (charts.market) charts.market.destroy();
    charts.market = createChart(marketCanvas, {
      data: { labels: order.map(function (k) { return bucketLabel(k, buckets[k].months.length); }), datasets: datasets },
      options: opt, plugins: [totalLabels]
    });
    var notes = [L('Many four-door pickups are registered as RY1', 'กระบะ 4 ประตูจำนวนมากจดเป็น ร.ย.1')];
    if (M.grain !== 'm') notes.push(L('* or (n mo) marks a period with incomplete data under the selected filters', '* หรือ (n ด.) คือช่วงที่มีข้อมูลไม่ครบในตัวกรองที่เลือก'));
    if (prov && chartMonths.indexOf(prov) >= 0) notes.push(L('Faded bar: ' + monthLabel(prov, true) + ' is a national total only (RY1–RY3), not yet split by brand and model; it is not in the stats and map', 'แท่งจาง: ' + monthLabel(prov, true) + ' มีเฉพาะยอดรวมทั้งประเทศ (ร.ย.1–3) ยังไม่แยกยี่ห้อและรุ่น ไม่นับในสถิติด้านบนและแผนที่'));
    if (M.area !== 'all') notes.push(L('Vehicles are counted where they are registered; company and leasing cars registered in Bangkok make Bangkok higher than local use', 'รถนับตามจังหวัดที่จดทะเบียน รถของบริษัทและลีสซิ่งที่จดในกรุงเทพฯ ทำให้ยอดกรุงเทพฯ สูงกว่าจำนวนผู้ใช้จริงในพื้นที่'));
    document.getElementById('mNote').textContent = notes.join(' · ');

    var trs = order.slice().reverse().map(function (k) {
      var b = buckets[k], tr = el('tr');
      tr.appendChild(el('td', { 'data-sort': k }, bucketLabel(k, b.months.length) + (b.prov ? L(' (national total only)', ' (ยอดรวมเท่านั้น)') : '')));
      ['RY1', 'RY2', 'RY3'].forEach(function (c) { tr.appendChild(el('td', { class: 'n' }, M.cats[c] ? fmt(b.cat[c]) : '—')); });
      tr.appendChild(el('td', { class: 'n' }, fmt(b.total)));
      tr.appendChild(el('td', { class: 'n' }, b.prevOk ? fmt(b.prev) : '—'));
      tr.appendChild(pctCell(b.prevOk && b.prev ? (100 * (b.total - b.prev) / b.prev).toFixed(2) : ''));
      return tr;
    });
    var tb = document.getElementById('marketTable');
    tb.textContent = '';
    tb.appendChild(table([[L('Period', 'ช่วง')], [L('RY1', 'ร.ย.1'), 1], [L('RY2', 'ร.ย.2'), 1], [L('RY3', 'ร.ย.3'), 1], [L('Total', 'รวม'), 1], [L('Last year', 'ปีก่อน'), 1], [L('YoY', 'เทียบปีก่อน'), 1]], trs));

    renderGeo(months, cats);
  }

  function renderGeo(months, cats) {
    // per-province totals for the selected months and categories; always the whole country, for context
    var byIso = {}, prevIso = {}, grand = 0;
    var prevOk = priorOk(months), pmonths = priorMonths(months);
    Object.keys(D.provinceInfo).forEach(function (i) { byIso[i] = 0; prevIso[i] = 0; });
    months.forEach(function (p, j) {
      var rows = D.provBy[p] || {}, prows = D.provBy[pmonths[j]] || {};
      Object.keys(byIso).forEach(function (i) {
        cats.forEach(function (c) {
          byIso[i] += (rows[i] && rows[i][c]) || 0;
          prevIso[i] += (prows[i] && prows[i][c]) || 0;
        });
      });
    });
    Object.keys(byIso).forEach(function (i) { grand += byIso[i]; });
    var percap = M.metric === 'percap';
    function per1000(i) { return 1000 * byIso[i] / D.population[i]; }
    var selSet = {};
    (areaProvinces(M.area) || []).forEach(function (i) { selSet[i] = true; });

    // region bars (Bangkok shown on its own: it is about half the country)
    var groups = {};
    REGION_GROUPS.forEach(function (g) { groups[g[0]] = 0; });
    Object.keys(byIso).forEach(function (i) { groups[regionGroup(i)] += byIso[i]; });
    function activeGroup(g) {
      if (M.area === 'all') return true;
      if (M.area === 'bkk') return g === 'bkk';
      if (M.area === 'upcountry') return g !== 'bkk';
      if (M.area.indexOf('region:') === 0) return g === M.area.slice(7) || (M.area === 'region:central' && g === 'bkk');
      return g === regionGroup(M.area.slice(5));
    }
    var dim = css('--axis');
    var ro = baseOptions();
    ro.indexAxis = 'y';
    ro.interaction = { mode: 'nearest', intersect: true, axis: 'y' };
    ro.plugins.legend.display = false;
    ro.scales.x.grid = { color: css('--grid') }; ro.scales.x.ticks.callback = kTicks;
    ro.scales.y.grid = { display: false };
    ro.scales.y.ticks.callback = function (v) {
      var label = this.chart.width < 420 && REGION_GROUPS[v][0] === 'central' ? L('Central*', 'ภาคกลาง*') : this.getLabelForValue(v);
      return wrapLabel(label, Math.max(30, this.maxWidth - 14));
    };
    var groupPop = {};
    REGION_GROUPS.forEach(function (g) { groupPop[g[0]] = 0; });
    Object.keys(byIso).forEach(function (i) { groupPop[regionGroup(i)] += D.population[i]; });
    ro.plugins.tooltip.callbacks = { label: function (c) {
      var g = REGION_GROUPS[c.dataIndex][0];
      return percap ? ' ' + c.raw.toFixed(1) + L(' per 1,000 people · total ', ' คันต่อประชากร 1,000 คน · รวม ') + fmt(groups[g]) + L(' vehicles', ' คัน')
        : ' ' + fmt(c.raw) + L(' vehicles · ', ' คัน · ') + (grand ? (100 * c.raw / grand).toFixed(1) : 0) + L('% of the country', '% ของทั้งประเทศ');
    } };
    if (percap) ro.scales.x.ticks.callback = function (v) { return v; };
    var values = REGION_GROUPS.map(function (g) { return percap ? 1000 * groups[g[0]] / groupPop[g[0]] : groups[g[0]]; });
    var valueLabels = values.map(function (v) { return percap ? v.toFixed(1) : fmt(v); });
    var labelWidth = Math.max.apply(null, valueLabels.map(function (label) { return textWidth(label, '12px ' + css('--font')); }));
    ro.layout = { padding: { right: 12 + Math.ceil(labelWidth) } };
    ro.plugins.barLabels = { labels: valueLabels };
    document.getElementById('regionBasis').textContent = L('All regions · ', 'ทุกภูมิภาค · ') +
      (percap ? L('registrations per 1,000 people', 'ยอดจดทะเบียนต่อประชากร 1,000 คน') : L('new registrations (vehicles)', 'ยอดจดทะเบียนใหม่ (คัน)')) +
      L(' · * Central excludes Bangkok', ' · * ภาคกลางไม่รวมกรุงเทพฯ');
    ro.onClick = function (e, els) {
      if (!els.length) return;
      var g = REGION_GROUPS[els[0].index][0], next = g === 'bkk' ? 'bkk' : 'region:' + g;
      applyMapArea(M.area === next ? 'all' : next);
    };
    var regionCanvas = document.getElementById('regionChart');
    regionCanvas.dataset.unit = percap ? 'percap' : 'registrations';
    regionCanvas.dataset.exportNote = percap ? L('Registered population (DOPA), ', 'ประชากรตามทะเบียนราษฎร (กรมการปกครอง) ') + D.populationAsOf : '';
    if (charts.region) charts.region.destroy();
    charts.region = createChart(regionCanvas, {
      type: 'bar', options: ro, plugins: [barLabels],
      data: { labels: REGION_GROUPS.map(function (g) { return g[1]; }),
        datasets: [{ data: values,
          backgroundColor: REGION_GROUPS.map(function (g) { return activeGroup(g[0]) ? css(HUE[g[0]]) : dim; }),
          borderRadius: 4, borderSkipped: 'start', maxBarThickness: 22 }] }
    });

    function metric(i) { return percap ? per1000(i) : byIso[i]; }
    var rank = Object.keys(byIso).sort(function (a, b) { return metric(b) - metric(a); });
    var trs = rank.map(function (i, n) {
      var v = byIso[i], info = D.provinceInfo[i], tr = el('tr', selSet[i] ? { class: 'sel-row' } : {});
      add(tr, el('td', { class: 'n' }, String(n + 1)), el('td', {}, provName(i)), el('td', {}, D.regionName[info.region]),
        el('td', { class: 'n' }, fmt(v)), el('td', { class: 'n' }, per1000(i).toFixed(1)), el('td', { class: 'n' }, (grand ? 100 * v / grand : 0).toFixed(2) + '%'),
        pctCell(prevOk && prevIso[i] ? (100 * (v - prevIso[i]) / prevIso[i]).toFixed(2) : ''));
      return tr;
    });
    var pt = document.getElementById('provinceTable');
    pt.textContent = '';
    pt.appendChild(table([['#', 1], [L('Provinces', 'จังหวัด')], [L('Region', 'ภาค')], [L('Vehicles', 'คัน'), 1], [L('Per 1,000 people', 'ต่อ 1,000 คน'), 1], [L('Share', 'ส่วนแบ่ง'), 1], [priorText(months, 'short'), 1]], trs));
    document.getElementById('mapAreaEcho').textContent = L('Selected area: ', 'พื้นที่ที่เลือก: ') + areaLabel(M.area);
    document.getElementById('populationBasis').textContent = L('Per 1,000 people uses registered population from the Department of Provincial Administration, ', 'อัตราต่อประชากร 1,000 คนใช้ข้อมูลประชากรตามทะเบียนราษฎรจากกรมการปกครอง เดือน') + monthLabel(D.populationAsOf, true);
    var areas = areaProvinces(M.area) || Object.keys(byIso);
    var areaUnits = areas.reduce(function (total, iso) { return total + byIso[iso]; }, 0);
    var areaPopulation = areas.reduce(function (total, iso) { return total + D.population[iso]; }, 0);
    document.getElementById('mapAreaSummary').textContent = fmt(areaUnits) + L(' vehicles · ', ' คัน · ') +
      (1000 * areaUnits / areaPopulation).toFixed(1) + L(' per 1,000 people', ' คันต่อประชากร 1,000 คน');
    var last = months[months.length - 1], yearAgo = shiftMonth(last, -12), isos = areaProvinces(M.area);
    function monthUnits(p) { return cats.reduce(function (n, c) { return n + unitsFor(p, isos, c); }, 0); }
    var lastUnits = monthUnits(last);
    document.getElementById('mapAreaLatest').textContent = L('Latest month · ', 'เดือนล่าสุด · ') + monthLabel(last, true) + ': ' + fmt(lastUnits) + L(' vehicles', ' คัน') +
      yearChange(lastUnits, D.okSet[yearAgo] ? monthUnits(yearAgo) : null, yearAgo);
    document.getElementById('mapRankings').href = '#/ranking' + filterQuery();
    if (D.map) renderProvinceMap({ metric: metric, percap: percap, selected: selSet, totals: byIso, per1000: per1000 });
    else if (!D.mapFailed) loadMap();
  }

  function fetchGeometry() {
    if (D.map) return Promise.resolve();
    if (!D.geometry) D.geometry = fetch('site/th-provinces.geojson').then(function (r) {
      if (!r.ok) throw new Error('site/th-provinces.geojson');
      return r.json();
    }).then(function (geo) {
      var map = prepareMap(geo);
      if (map.paths.length === 0) throw new Error('Empty province geometry');
      D.map = map;
    }).catch(function (error) { D.geometry = null; throw error; });
    return D.geometry;
  }
  function loadMap() {
    if (D.mapRequest) return;
    var message = document.getElementById('mapStatus'), retry = document.getElementById('mapRetry');
    D.mapFailed = false;
    if (document.activeElement === retry) document.getElementById('mapArea').focus();
    retry.hidden = true;
    message.className = 'status loading';
    message.textContent = L('Loading province map…', 'กำลังโหลดแผนที่จังหวัด…');
    D.mapRequest = fetchGeometry().then(function () {
      message.className = 'status';
      message.textContent = '';
      if (D.page === 'overview' || D.page === 'regions') renderGeo(selectedMonths(), selCats());
    }).catch(function () {
      D.map = null;
      D.mapFailed = true;
      message.className = 'status error';
      message.textContent = L('The map could not load. You can still use the province table below.', 'โหลดแผนที่ไม่สำเร็จ ยังดูข้อมูลจากตารางจังหวัดด้านล่างได้');
      retry.hidden = false;
    }).finally(function () { D.mapRequest = null; });
  }
  document.getElementById('mapRetry').onclick = loadMap;
  document.getElementById('mapArea').onclick = function () {
    setFilterPanel(true);
    document.getElementById('fArea').focus();
  };

  function renderProvinceMap(g) {
    // Use up to five quantile bands on one scale so provinces can be compared across regions.
    var vals = Object.keys(g.totals).map(g.metric).filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; });
    // One province far above the rest (Bangkok) gets the darkest band to itself; the others share the remaining four.
    var alone = vals.length > 5 && vals[vals.length - 1] > 2 * vals[vals.length - 2], rest = alone ? vals.slice(0, -1) : vals;
    var breaks = (alone ? [0.25, 0.5, 0.75, 1] : [0.2, 0.4, 0.6, 0.8]).map(function (q) { return rest[Math.floor(q * (rest.length - 1))]; })
      .filter(function (v, i, a) { return v < vals[vals.length - 1] && a.indexOf(v) === i; });
    function cls(v) { var k = 0; while (k < breaks.length && v > breaks[k]) k++; return k; }
    function shade(k) {
      var t = breaks.length ? k / breaks.length : 0.5;
      return g.color ? tint(g.color, 24 + 68 * t).bg : 'var(--q' + (1 + Math.round(4 * t)) + ')';
    }
    var wrap = g.wrap || document.getElementById('mapWrap');
    wrap.textContent = '';
    var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', D.map.viewBox);
    svg.setAttribute('aria-hidden', 'true');
    var tip = el('div', { class: 'map-tip', 'aria-hidden': 'true' });
    tip.hidden = true;
    D.map.paths.forEach(function (f) {
      var path = document.createElementNS(NS, 'path'), v = g.metric(f.iso);
      path.setAttribute('d', f.d);
      path.style.fill = v ? shade(cls(v)) : 'var(--grid)';
      path.setAttribute('class', 'prov' + (g.selected[f.iso] ? ' sel' : ''));
      var text = g.label ? g.label(f.iso) : provName(f.iso) + ' · ' + D.regionName[D.provinceInfo[f.iso].region] + ' · ' + fmt(g.totals[f.iso]) +
        L(' vehicles · ', ' คัน · ') + g.per1000(f.iso).toFixed(1) + L(' per 1,000 people', ' คันต่อประชากร 1,000 คน');
      path.addEventListener('pointermove', function (e) {
        tip.textContent = text; tip.hidden = false;
        var r = wrap.getBoundingClientRect();
        tip.style.left = Math.max(0, Math.min(e.clientX - r.left + 12, r.width - 200)) + 'px';
        tip.style.top = (e.clientY - r.top + 14) + 'px';
      });
      path.addEventListener('pointerleave', function () { tip.hidden = true; });
      path.addEventListener('click', function () {
        applyMapArea(M.area === 'prov:' + f.iso ? 'all' : 'prov:' + f.iso);
      });
      svg.appendChild(path);
    });
    svg.querySelectorAll('.prov.sel').forEach(function (path) { svg.appendChild(path); });
    add(wrap, svg, tip);
    var legend = g.legend || document.getElementById('mapLegend');
    legend.textContent = '';
    function key(fill, text) {
      var sw = el('i', { 'aria-hidden': 'true' });
      sw.style.background = fill;
      legend.appendChild(add(el('span'), sw, document.createTextNode(text)));
    }
    function label(v) { return g.label ? v.toFixed(1) + '%' : g.percap ? v.toFixed(2) : fmt(v); }
    key('var(--grid)', '0');
    if (vals.length) {
      breaks.forEach(function (v, k) { key(shade(k), (k ? '> ' + label(breaks[k - 1]) + ' – ≤ ' : '≤ ') + label(v)); });
      key(shade(breaks.length), (breaks.length ? '> ' + label(breaks[breaks.length - 1]) : L('Above 0', 'มากกว่า 0')) +
        (alone ? ' · ' + provName(Object.keys(g.totals).find(function (i) { return g.metric(i) === vals[vals.length - 1]; })) : ''));
    }
    if (!g.label) document.getElementById('mapUnit').textContent = g.percap ? L('Registrations per 1,000 people · band limits rounded', 'ยอดจดทะเบียนต่อประชากร 1,000 คน · ขอบช่วงปัดเศษ') : L('New registrations · vehicles', 'ยอดจดทะเบียนใหม่ · คัน');
  }
  function applyMapArea(area) {
    M.area = area;
    document.getElementById('fArea').value = area;
    renderExplorer();
  }

  // equirectangular projection scaled by cos(latitude); fine for a country Thailand's size
  function prepareMap(geo) {
    var minX = 999, minY = 999, maxX = -999, maxY = -999;
    geo.features.forEach(function (f) {
      f.geometry.coordinates.forEach(function (poly) {
        poly[0].forEach(function (pt) {
          minX = Math.min(minX, pt[0]); maxX = Math.max(maxX, pt[0]); minY = Math.min(minY, pt[1]); maxY = Math.max(maxY, pt[1]);
        });
      });
    });
    var k = Math.cos((minY + maxY) / 2 * Math.PI / 180), W = 300, s = W / ((maxX - minX) * k), H = (maxY - minY) * s;
    return {
      viewBox: '0 0 ' + W + ' ' + H.toFixed(1),
      paths: geo.features.map(function (f) {
        var d = f.geometry.coordinates.map(function (poly) {
          return 'M' + poly[0].map(function (pt) { return ((pt[0] - minX) * k * s).toFixed(1) + ',' + ((maxY - pt[1]) * s).toFixed(1); }).join('L') + 'Z';
        }).join('');
        return { iso: f.properties.province_iso, d: d };
      })
    };
  }

  // ---------- home: rankings, hot models and trends follow the same filters as the market chart ----------
  var A = { cache: {}, kind: 'b', hot: 'yoy', custom: {}, top5: {}, token: 0 };

  function areaKey(area) {
    if (area === 'all') return 'all';
    if (area === 'bkk') return 'TH-10';
    if (area === 'upcountry') return 'upcountry';
    if (area.indexOf('region:') === 0) return 'region-' + area.slice(7);
    return area.slice(5);
  }
  // summaries/areas/<key>.csv -> idx[period][kind][id][category] = units
  function loadArea(key) {
    if (!A.cache[key]) {
      A.cache[key] = load('summaries/areas/' + key + '.csv').then(function (rows) {
        var idx = {};
        rows.forEach(function (r) {
          var p = idx[r.period] = idx[r.period] || { b: {}, m: {} };
          var k = p[r.kind] = p[r.kind] || {};   // b, m, f (fuel) or bf (brand|fuel)
          var o = k[r.id] = k[r.id] || {};
          o[r.category] = +r.units;
        });
        return idx;
      }).catch(function (error) {
        delete A.cache[key];
        throw error;
      });
    }
    return A.cache[key];
  }
  function sumById(idx, kind, months, cats) {
    var out = {};
    months.forEach(function (p) {
      var k = idx[p] && idx[p][kind];
      if (!k) return;
      Object.keys(k).forEach(function (id) {
        var s = 0;
        cats.forEach(function (c) { s += k[id][c] || 0; });
        if (s) out[id] = (out[id] || 0) + s;
      });
    });
    return out;
  }
  // "Share of brand" denominator. Brand totals follow the DLT brand but a model counts all its cars (GWM-badged Haval H6
  // are in GWM's total and in Haval H6), so a brand's models can outnumber its total; then the models' sum is the base.
  function brandBase(brandId, bUnits, mUnits) {
    var models = 0;
    Object.keys(mUnits).forEach(function (id) { if ((D.modelInfo[id] || {}).brand_id === brandId) models += mUnits[id]; });
    return Math.max(bUnits[brandId] || 0, models);
  }
  function sortedIds(obj) { return Object.keys(obj).sort(function (a, b) { return obj[b] - obj[a] || a.localeCompare(b); }); }
  function sumValues(obj) { var s = 0; Object.keys(obj).forEach(function (k) { s += obj[k]; }); return s; }
  function nameFor(kind, id) { return kind === 'b' ? brandLabel(id) : modelName(id); }
  function hrefFor(kind, id) { return (kind === 'b' ? '#/brand/' : '#/model/') + id + filterQuery(); }
  // Which shared filters each page reads. The others are hidden on that page, so no visible control is ignored.
  var ALL_FILTERS = { range: 1, grain: 1, cats: 1, area: 1 };
  var PAGE_FILTERS = {
    costs: {}, personal: {}, quality: {},
    analytics: { range: 1, cats: 1, area: 1 },
    finder: { range: 1, cats: 1, area: 1 },
    periods: { cats: 1, area: 1 }, report: { cats: 1, area: 1 },
    watchlist: { range: 1, cats: 1, area: 1 },
    ranking: { range: 1, cats: 1, area: 1 },    // totals over the period: no time axis
    prices: { range: 1, cats: 1, area: 1 },
    launches: { range: 1, cats: 1, area: 1 },   // x axis is months since launch
    regions: { range: 1, cats: 1, area: 1 },
    seasonality: { cats: 1, area: 1 },          // always every year, month by month
    data: {}
  };
  function pageFilters(page) { return PAGE_FILTERS[page] || ALL_FILTERS; }
  function filterText() {
    var f = pageFilters(D.page), ms = selectedMonths(), cats = selCats(), parts = [];
    if (f.area) parts.push(areaLabel(M.area));
    if (D.page === 'seasonality') ms = okPeriods().concat(provPeriod() || []);
    if (f.range || D.page === 'seasonality') parts.push(monthLabel(ms[0]) + (ms.length > 1 ? ' – ' + monthLabel(ms[ms.length - 1]) : ''));
    if (f.cats) parts.push(cats.length === 3 ? L('RY1–3', 'ร.ย.1–3') : cats.map(function (c) { return CAT_LABEL[c]; }).join(', '));
    return parts.join(' · ');
  }

  function chartExportContext(canvas) {
    var id = canvas.id, data = canvas.dataset, months = selectedMonths();
    var region = data.dimension === 'region' || /^(region|originRegion|segmentRegion|fuelRegion)Chart$/.test(id);
    var isPrice = data.unit === 'price' || data.unit === 'price-history';   // these ignore the area, month and category filters
    var title = data.exportTitle || canvas.getAttribute('aria-label') || L('Registrations chart', 'กราฟยอดจดทะเบียน');
    var detail = ['brand', 'model', 'compare'].includes(D.page) && document.querySelector('#detail .page-title');
    if (detail && !title.includes(detail.textContent)) title += ' · ' + detail.textContent;
    var area = region ? L('All regions', 'ทุกภูมิภาค') : areaLabel(M.area);
    var from = data.exportFrom || months[0], to = data.exportTo || months[months.length - 1];
    // read by people on images and in the viewer; file names and CSV columns keep YYYY-MM
    var scope = [area, monthLabel(from) + (to === from ? '' : ' – ' + monthLabel(to)), selCats().map(function (c) { return CAT_LABEL[c]; }).join('/')];
    if (isPrice) { from = ''; to = ''; scope = data.unit === 'price' ? [L('Latest recorded list prices · observation dates vary', 'ราคาล่าสุดที่บันทึก · วันที่เก็บราคาต่างกันตามรุ่น')] : []; }
    scope.push(chartExportUnit(data.unit || 'registrations'));
    if (data.exportNote) scope.push(data.exportNote);
    var source = id === 'priceScatter' || id === 'priceBandChart'
      ? L('thai-auto-data / DLT / official manufacturer websites', 'thai-auto-data / กรมการขนส่งทางบก / เว็บไซต์ทางการผู้ผลิต')
      : isPrice ? L('thai-auto-data / manufacturer websites and linked price sources', 'thai-auto-data / เว็บไซต์ผู้ผลิตและแหล่งราคาที่อ้างอิง')
      : L('thai-auto-data / Department of Land Transport', 'thai-auto-data / กรมการขนส่งทางบก');
    var key = data.exportKey || id.replace(/Chart$/, '') || D.page;
    var filename = ['thai-auto-data', key, ['brand', 'model', 'compare'].includes(D.page) ? D.detailArg : '',
      isPrice ? '' : region ? 'all-regions' : areaKey(M.area), from, to, isPrice ? '' : selCats().join('-'), data.unit].filter(Boolean).join('-').toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    return { title: title, csvTitle: LANG === 'en' ? title.replace('by vehicles', 'by units') : title, source: source, scope: scope, from: from, to: to, area: isPrice ? '' : area,
      categories: isPrice ? '' : selCats().join('/'), filename: filename,
      dimension: data.dimension || (region ? 'region' : 'period'), unit: data.unit || 'registrations', note: data.exportNote || '' };
  }

  function chartExportUnit(unit) {
    return {
      registrations: L('Registrations (vehicles)', 'ยอดจดทะเบียน (คัน)'), share: L('Share (%)', 'ส่วนแบ่ง (%)'),
      growth: L('Growth (%)', 'การเติบโต (%)'), hhi: 'HHI', rank: L('Rank', 'อันดับ'), increase: L('Registrations gained (vehicles)', 'ยอดจดทะเบียนเพิ่ม (คัน)'),
      decrease: L('Registrations lost (vehicles)', 'ยอดจดทะเบียนลด (คัน)'),
      percap: L('Registrations per 1,000 people', 'ยอดจดทะเบียนต่อประชากร 1,000 คน'),
      price: L('List price range (THB)', 'ช่วงราคาที่มีแหล่งอ้างอิง (บาท)'), 'price-history': L('List price (THB)', 'ราคาปกติ (บาท)')
    }[unit];
  }

  function chartRows(chart, context, dataOnly) {
    var ds = chart.data.datasets, labels = chart.data.labels || [];
    var dimensions = {
      period: L('Period', 'ช่วงเวลา'), date: L('Date', 'วันที่'), month: L('Month', 'เดือน'), brand: L('Brand', 'ยี่ห้อ'), model: L('Model', 'รุ่น'),
      region: L('Region', 'ภูมิภาค'), band: L('Starting price band (THB)', 'ช่วงราคาเริ่มต้น (บาท)'),
      launch: L('Month since first registration', 'เดือนนับจากเริ่มจดทะเบียน')
    };
    function cell(v) { return v === null || v === undefined ? '' : Array.isArray(v) ? v.join('–') : typeof v === 'number' && v % 1 ? +v.toFixed(2) : v; }
    var head, rows;
    if (chart.config.type === 'scatter') {
      head = [L('Model', 'รุ่น'), L('Starting list price (THB)', 'ราคาเริ่มต้นที่มีแหล่งอ้างอิง (บาท)'), chartExportUnit('registrations')];
      rows = ds.flatMap(function (d) { return d.data.map(function (pt) { return [modelName(pt.id), cell(pt.x), cell(pt.y)]; }); });
    } else {
      head = [dimensions[context.dimension]].concat(ds.map(function (d) {
        return d.label ? d.label + ' · ' + chartExportUnit(context.unit) : chartExportUnit(context.unit);
      }));
      rows = labels.map(function (lab, j) {
        return [Array.isArray(lab) ? lab.join(' ') : lab].concat(ds.map(function (d) { return cell((d.exportData || d.data)[j]); }));
      });
    }
    if (dataOnly) return [head].concat(rows);
    var fields = [L('Chart', 'กราฟ'), L('Area', 'พื้นที่'), L('From (YYYY-MM)', 'ตั้งแต่ (ค.ศ. YYYY-MM)'),
      L('To (YYYY-MM)', 'ถึง (ค.ศ. YYYY-MM)'), L('Vehicle categories', 'ประเภทรถ'), L('Notes', 'หมายเหตุ'), L('Source', 'ที่มา')];
    var values = [context.csvTitle, context.area, context.from, context.to, context.categories, context.note, context.source];
    return [head.concat(fields)].concat(rows.length ? rows.map(function (r) { return r.concat(values); }) : [head.map(function () { return ''; }).concat(values)]);
  }

  var appDialog = document.getElementById('appDialog'), appStatus = appDialog.querySelector('[role="status"]');
  appDialog.querySelector('button').onclick = function () { appDialog.close(); };
  function openPanel(title, ...content) {
    document.getElementById('appTitle').textContent = title;
    document.getElementById('appContent').replaceChildren(...content);
    appStatus.textContent = '';
    appDialog.showModal();
  }

  // Render the actual filtered charts locally. No dashboard data is sent to an image service.
  function snapshot(canvases, stats) {
    var out = el('canvas'), ctx = out.getContext('2d'), width = 1440, pad = 42;
    var cols = canvases.length > 1 ? 2 : 1, gap = 22;
    var w = (width - pad * 2 - (cols - 1) * gap) / cols;
    canvases.forEach(mountChart);
    var panels = canvases.map(function (canvas, i) {
      var panelWidth = i % cols === 0 && i === canvases.length - 1 ? width - pad * 2 : w;
      return { canvas: canvas, title: Chart.getChart(canvas).exportContext.title, width: panelWidth,
        height: Math.round(Math.min(panelWidth * canvas.height / canvas.width, 780)) };
    });
    var y = 306;
    for (var i = 0; i < panels.length; i += cols) {
      var row = panels.slice(i, i + cols), height = Math.max(...row.map(function (p) { return p.height; }));
      row.forEach(function (p, j) { p.x = pad + j * (w + gap); p.y = y; p.h = height; });
      y += height + 104;
    }
    out.width = width; out.height = y + 64;
    function rect(x, y, w, h, color) {
      ctx.fillStyle = css(color); ctx.fillRect(x, y, w, h);
    }
    function text(str, x, y, size, color, max) {
      ctx.font = '600 ' + size + 'px ' + css('--font');
      ctx.fillStyle = css(color); ctx.fillText(str, x, y, max);
    }
    rect(0, 0, width, out.height, '--page');
    rect(0, 0, width, 12, '--primary');
    text('Thai Auto Data', pad, 75, 44, '--ink', 600);
    text(L('Market snapshot', 'สรุปตลาดรถยนต์'), 485, 75, 34, '--accent', 870);
    var grain = GRAINS.find(function (g) { return g[0] === M.grain; })[1];
    text(filterText() + ' · ' + grain, pad, 124, 26, '--ink-2', width - pad * 2);
    var tw = (width - pad * 2 - 3 * gap) / 4;
    stats.forEach(function (s, i) {
      var x = pad + i * (tw + gap);
      rect(x, 152, tw, 130, '--surface');
      text(s[0], x + 17, 193, 23, '--muted', tw - 34);
      text(s[1], x + 17, 249, 36, '--accent', tw - 34);
    });
    panels.forEach(function (p) {
      rect(p.x, p.y, p.width, p.h + 82, '--surface');
      text(p.title, p.x + 20, p.y + 44, 26, '--ink', p.width - 40);
      var scale = Math.min((p.width - 40) / p.canvas.width, p.h / p.canvas.height);
      var cw = p.canvas.width * scale, ch = p.canvas.height * scale;
      ctx.drawImage(p.canvas, p.x + (p.width - cw) / 2, p.y + 62 + (p.h - ch) / 2, cw, ch);
    });
    text(L('Source · Department of Land Transport, Thailand · New registrations', 'ที่มา · กรมการขนส่งทางบก · ยอดจดทะเบียนใหม่') +
      '   /   sunjirapath.github.io/thai-auto-data', pad, y + 28, 23, '--muted', width - pad * 2);
    return out;
  }
  function previewImage(image, name) {
    var download = el('button', { type: 'button', class: 'btn' }, L('Download PNG', 'ดาวน์โหลด PNG'));
    var share = el('button', { type: 'button', class: 'btn discover-action' }, L('Share', 'แชร์'));
    var copy = el('button', { type: 'button', class: 'btn' }, L('Copy image', 'คัดลอกภาพ'));
    share.hidden = copy.hidden = true;
    image.setAttribute('role', 'img');
    image.setAttribute('aria-label', name);
    download.onclick = function () { downloadImage(image, name); };
    openPanel(L('Share as image', 'แชร์เป็นภาพ'), image, add(el('div', { class: 'controls' }), share, copy, download));
    image.toBlob(function (blob) {
      if (!blob) return;
      var payload = { files: [new File([blob], name + '.png', { type: 'image/png' })] };
      share.hidden = !(navigator.share && navigator.canShare && navigator.canShare(payload));
      copy.hidden = !(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem);
      function failed(e) {
        if (e.name !== 'AbortError') appStatus.textContent = L('Could not share. Download the PNG instead.', 'แชร์ไม่สำเร็จ กรุณาดาวน์โหลด PNG');
      }
      share.onclick = function () { navigator.share(payload).catch(failed); };
      copy.onclick = function () {
        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(function () {
          appStatus.textContent = L('Image copied', 'คัดลอกภาพแล้ว');
        }, failed);
      };
    }, 'image/png');
  }

  function chartPNG(chart, context) {
    var src = chart.canvas, out = document.createElement('canvas'), ctx = out.getContext('2d');
    var scale = chart.currentDevicePixelRatio || 1;
    var width = Math.max(480, chart.width);
    out.width = Math.round(width * scale);
    var titleFont = 'bold 16px ' + css('--font'), detailFont = '13px ' + css('--font');
    var segmenter = new Intl.Segmenter(LANG, { granularity: 'word' });
    function lines(text, font) {
      ctx.font = font;
      var rows = [], row = '';
      for (var part of segmenter.segment(text)) {
        if (row && ctx.measureText(row + part.segment).width > width - 32) { rows.push(row.trim()); row = ''; }
        row += part.segment;
      }
      if (row.trim()) rows.push(row.trim());
      return rows;
    }
    var title = lines(context.title, titleFont);
    var details = lines(context.scope.join(' · '), detailFont).concat(lines(context.source, detailFont));
    var caption = 28 + 22 * title.length + 18 * details.length;
    out.height = src.height + Math.ceil(caption * scale);
    ctx.scale(scale, scale);
    ctx.fillStyle = css('--surface'); ctx.fillRect(0, 0, out.width, out.height);
    ctx.fillStyle = css('--ink');
    ctx.font = titleFont;
    title.forEach(function (line, i) { ctx.fillText(line, 16, 24 + 22 * i); });
    ctx.font = detailFont;
    details.forEach(function (line, i) { ctx.fillText(line, 16, 26 + 22 * title.length + 18 * i); });
    ctx.drawImage(src, (width - chart.width) / 2, caption, chart.width, chart.height);
    ctx.fillStyle = css('--primary'); ctx.fillRect(0, 0, out.width, 4);
    return out;
  }
  function downloadImage(out, name) {
    var a = el('a', { href: out.toDataURL('image/png'), download: name + '.png' });
    document.body.appendChild(a); a.click(); a.remove();
  }

  // Keep the live chart (including legend visibility and drill-downs) in the viewer.
  var viewer = document.getElementById('chartViewer'), restoreChart;
  var viewerClose = document.getElementById('closeViewer');
  viewerClose.setAttribute('aria-label', L('Exit full screen', 'ออกจากโหมดเต็มจอ'));
  function closeChart() {
    if (!viewer.open) return;
    restoreChart();
    restoreChart = null;
    viewer.close();
  }
  viewerClose.onclick = closeChart;
  viewer.oncancel = function (event) { event.preventDefault(); closeChart(); };
  function expandChart(canvas) {
    var chart = Chart.getChart(canvas);
    if (!chart) return;
    var box = canvas.parentNode, placeholder = el('div', { class: 'chart-box', 'aria-hidden': 'true' });
    placeholder.style.height = box.offsetHeight + 'px';
    document.getElementById('viewerTitle').textContent = chart.exportContext.title;
    document.getElementById('viewerScope').textContent = chart.exportContext.scope.join(' · ');
    box.replaceWith(placeholder);
    viewer.querySelector('.viewer-body').replaceChildren(box);
    restoreChart = function () {
      placeholder.replaceWith(box);
      chart.resize();
    };
    viewer.showModal();
    chart.resize();
  }

  var seriesDashes = [[], [8, 4], [3, 3], [10, 3, 2, 3], [2, 4], [12, 4], [6, 2, 2, 2], [8, 2, 2, 2, 2, 2], [1, 3]];
  // Lines carry no point symbols; only a value with no neighbour gets a dot, or it would not show at all.
  function lonePoint(values) {
    return function (context) {
      var i = context.dataIndex;
      return Number.isFinite(values[i]) && !Number.isFinite(values[i - 1]) && !Number.isFinite(values[i + 1]) ? 4 : 0;
    };
  }
  function lineLegend(options) {
    Object.assign(options.plugins.legend.labels, { usePointStyle: true, pointStyle: 'line', pointStyleWidth: 22,
      generateLabels: function (chart) {
        return Chart.defaults.plugins.legend.labels.generateLabels(chart).map(function (item) {
          var series = chart.data.datasets[item.datasetIndex];
          return Object.assign(item, { strokeStyle: series.borderColor, lineWidth: 2.5, lineDash: series.borderDash });
        });
      } });
  }
  function timeSeries(label, values, color, dash, highlightLast) {
    return { label: label, data: values, borderColor: color, backgroundColor: color, borderDash: dash,
      borderWidth: 2.5, pointStyle: 'circle', spanGaps: false, pointHoverRadius: 4,
      pointRadius: function (context) {
        var i = context.dataIndex;
        return Number.isFinite(values[i]) && (highlightLast && i === values.length - 1 ||
          !Number.isFinite(values[i - 1]) && !Number.isFinite(values[i + 1])) ? 4 : 0;
      } };
  }
  if (window.Chart) Chart.register({
    id: 'seriesStyle',
    beforeInit: function (chart) {
      if (chart.data.datasets.length < 2) return;
      chart.data.datasets.forEach(function (dataset, i) {
        var type = dataset.type || chart.config.type;
        if (type === 'line' && dataset.showLine !== false) {
          dataset.borderDash ??= seriesDashes[i % seriesDashes.length];
        }
        if ((type === 'bar' || dataset.fill) && dataset.backgroundColor) {
          dataset.seriesColor = dataset.backgroundColor;
        }
      });
    }
  }, { id: 'exportTools', afterInit: function (chart) {
    var canvas = chart.canvas;
    var box = canvas.parentNode, next = box && box.nextElementSibling;
    canvas.setAttribute('role', 'img');
    if (!box || !box.parentNode) return;
    chart.exportContext = chartExportContext(canvas);
    var tools = next && next.classList.contains('chart-tools') ? next : null;
    if (!tools) {
      tools = el('div', { class: 'chart-tools' });
      // Static canvases retain their controls while a new chart waits offscreen.
      tools.addEventListener('click', function () { mountChart(canvas); }, true);
      ['CSV', 'PNG'].forEach(function (format) {
        var btn = add(el('button', { type: 'button', 'data-format': format }), el('span', {}, L('Download ', 'ดาวน์โหลด ')), document.createTextNode(format));
        btn.addEventListener('click', function () {
          var c = Chart.getChart(canvas);
          if (!c) return;
          if (format === 'CSV') downloadCSV(c.exportContext.filename + '.csv', chartRows(c, c.exportContext));
          else downloadImage(chartPNG(c, c.exportContext), c.exportContext.filename);
        });
        tools.appendChild(btn);
      });
      var share = el('button', { type: 'button', class: 'share-chart', title: L('Share as image', 'แชร์เป็นภาพ'),
        'aria-label': L('Share as image', 'แชร์เป็นภาพ') }, L('Share', 'แชร์'));
      share.onclick = function () {
        var c = Chart.getChart(canvas);
        if (c) previewImage(chartPNG(c, c.exportContext), c.exportContext.filename);
      };
      add(tools, share);
      var expand = el('button', { type: 'button', class: 'expand-chart' }, L('Full screen', 'เต็มจอ'));
      expand.onclick = function () { expandChart(canvas); };
      tools.appendChild(expand);
      box.after(tools);
      var details = add(el('details', { class: 'chart-data' }), el('summary'), el('div', { class: 'table-wrap', tabindex: '0' }));
      tools.appendChild(details);
      details.addEventListener('toggle', function () {
        if (details.open) fillChartTable(Chart.getChart(canvas), details);
      });
    }
    var details = tools.querySelector('.chart-data');
    var title = chart.exportContext.title;
    details.firstChild.textContent = L('Chart data · ', 'ข้อมูลกราฟ · ') + title;
    details.lastChild.setAttribute('role', 'region');
    details.lastChild.setAttribute('aria-label', title);
    if (details.open) fillChartTable(chart, details);
    tools.querySelectorAll('button').forEach(function (button) {
      var label = button.textContent + ' · ' + title;
      button.setAttribute('aria-label', label);
      button.title = label;
    });
  } });
  function fillChartTable(chart, details) {
    if (!chart) return;
    var rows = chartRows(chart, chart.exportContext, true);
    var headers = rows.shift().map(function (label, i) { return [label, i > 0]; });
    details.lastChild.replaceChildren(table(headers, rows.map(function (row) {
      return add.apply(null, [el('tr')].concat(row.map(function (value, i) {
        return el('td', { class: i ? 'n' : '' }, value === '' ? '—' : String(value));
      })));
    })));
  }
  var barLabels = {
    id: 'barLabels',
    afterDatasetsDraw: function (chart, args, opts) {
      if (!opts || !opts.labels) return;
      var ctx = chart.ctx, meta = chart.getDatasetMeta(0);
      ctx.save();
      ctx.fillStyle = css('--ink-2'); ctx.font = '12px ' + css('--font'); ctx.textBaseline = 'middle';
      meta.data.forEach(function (bar, i) { ctx.fillText(opts.labels[i], Math.min(bar.x, chart.chartArea.right) + 6, bar.y); });
      ctx.restore();
    }
  };
  function hbar(key, canvas, labels, values, texts, onPick, shortTexts, color) {
    var narrow = canvas.parentNode.clientWidth < 520;
    if (narrow && shortTexts) texts = shortTexts;
    var o = baseOptions();
    o.indexAxis = 'y';
    o.interaction = { mode: 'nearest', intersect: true, axis: 'y' };
    o.plugins.legend.display = false;
    o.plugins.tooltip.enabled = false;
    o.plugins.barLabels = { labels: texts };
    var right = 12 + Math.ceil(Math.max(0, ...texts.map(function (text) { return textWidth(text, '12px ' + css('--font')); })));
    o.layout = { padding: { right: right } };
    o.scales.x.display = false;
    o.scales.y.grid = { display: false };
    o.scales.y.ticks = { color: css('--ink'), font: { size: 12 }, autoSkip: false,
      callback: function (v) { return wrapLabel(this.getLabelForValue(v), Math.max(30, this.maxWidth - 14)); } };
    o.onClick = function (e, els) { if (els.length && onPick) onPick(els[0].index); };
    o.onHover = function (e, els) { e.native.target.style.cursor = els.length && onPick ? 'pointer' : 'default'; };
    if (charts[key]) charts[key].destroy();
    var maxLines = Math.max(1, ...labels.map(function (label) {
      return wrapLabel(label, Math.max(30, (canvas.parentNode.clientWidth - right) / 2 - 14)).length;
    }));
    canvas.parentNode.style.height = (36 + Math.max(30, 15 * maxLines + 6) * labels.length) + 'px';
    charts[key] = createChart(canvas, {
      type: 'bar', options: o, plugins: [barLabels],
      data: { labels: labels, datasets: [{ data: values, backgroundColor: color || css('--accent'), borderRadius: 4, borderSkipped: 'start', barPercentage: 0.72, categoryPercentage: 1 }] }
    });
  }

  function renderRankCard(idx) {
    var months = selectedMonths(), cats = selCats(), kind = A.kind;
    var cur = sumById(idx, kind, months, cats), total = sumValues(sumById(idx, 'b', months, cats));
    var prevMonths = priorMonths(months);
    var prevOk = priorOk(months);
    var prev = prevOk ? sumById(idx, kind, prevMonths, cats) : {};
    var prevRank = {};
    sortedIds(prev).forEach(function (id, i) { prevRank[id] = i + 1; });
    var ids = sortedIds(cur);
    var top = ids.slice(0, 15);
    var canvas = document.getElementById('rankChart');
    canvas.dataset.dimension = kind === 'b' ? 'brand' : 'model';
    canvas.dataset.exportKey = 'ranking-' + canvas.dataset.dimension;
    canvas.dataset.exportTitle = kind === 'b' ? L('Brand ranking', 'อันดับยี่ห้อ') : L('Model ranking', 'อันดับรุ่น');
    canvas.parentNode.hidden = !top.length;
    if (top.length) hbar('rank', canvas, top.map(function (id) { return nameFor(kind, id); }),
      top.map(function (id) { return cur[id]; }),
      top.map(function (id) { return fmt(cur[id]) + L(' vehicles · ', ' คัน · ') + (100 * cur[id] / total).toFixed(1) + '%'; }),
      function (i) { location.hash = hrefFor(kind, top[i]); },
      top.map(function (id) { return fmt(cur[id]) + ' · ' + (100 * cur[id] / total).toFixed(1) + '%'; }));
    A.top5[kind] = ids.slice(0, 5);
    var rc = document.getElementById('rankCompare');
    rc.hidden = !ids.length;
    document.getElementById('rankEmpty').hidden = !!ids.length;
    rc.href = compareHref(kind, ids.filter(function (id) { return kind === 'b' || D.modelInfo[id]; }).slice(0, MAX_COMPARE));
    rc.textContent = kind === 'b' ? L('Compare the top 4 brands →', 'เปรียบเทียบ 4 ยี่ห้อแรก →') : L('Compare the top 4 models →', 'เปรียบเทียบ 4 รุ่นแรก →');
    var search = document.getElementById('rankSearch');
    if (A.rankSearchKind !== kind) { search.value = ''; A.rankSearchKind = kind; }
    search.placeholder = kind === 'b' ? L('Search a brand…', 'ค้นหายี่ห้อ…') : L('Search a model…', 'ค้นหารุ่น…');
    search.setAttribute('aria-label', search.placeholder.replace('…', ''));
    function renderRankTable() {
    var q = search.value.trim(), all = ids.map(function (id, i) { return { i: i, label: nameFor(kind, id) }; });
    var shown = (q ? AutoUI.matchLabels(all, q).map(function (x) { return x.it; }) : all).map(function (x) { return x.i; }).sort(function (a, b) { return a - b; }).slice(0, 50);
    var trs = shown.map(function (i) {
      var id = ids[i];
      var tr = el('tr'), td = el('td', { class: 'name' });
      var on = trendIds(kind).indexOf(id) >= 0;
      var plus = el('button', { type: 'button', class: 'plus', 'data-id': id, 'aria-pressed': String(!!on), 'aria-label': L('Add ', 'เพิ่ม ') + nameFor(kind, id) + L(' to the trend chart', ' ลงกราฟเทรนด์') }, on ? '✓' : '＋');
      plus.addEventListener('click', function () { toggleTrendId(kind, id); });
      add(td, favoriteButton(kind, id), plus, link(hrefFor(kind, id), nameFor(kind, id)));
      var move = '—';
      if (prevOk) {
        if (!prevRank[id]) move = L('New', 'ใหม่');
        else if (prevRank[id] === i + 1) move = '=';
        else move = (prevRank[id] > i + 1 ? '▲' : '▼') + Math.abs(prevRank[id] - (i + 1));
      }
      add(tr, el('td', { class: 'n' }, String(i + 1)), td, el('td', { class: 'n' }, fmt(cur[id])),
        el('td', { class: 'n' }, (100 * cur[id] / total).toFixed(1) + '%'),
        el('td', { class: 'n' }, prevOk ? fmt(prev[id] || 0) : '—'),
        pctCell(prevOk && prev[id] ? (100 * (cur[id] - prev[id]) / prev[id]).toFixed(2) : ''),
        el('td', { class: 'n move ' + (move[0] === '▲' || move === L('New', 'ใหม่') ? 'up' : move[0] === '▼' ? 'down' : 'na') }, move));
      return tr;
    });
    var box = document.getElementById('rankTable');
    box.textContent = '';
    box.closest('details').hidden = !ids.length;
    if (q) box.closest('details').open = true;
    if (!trs.length && ids.length) box.appendChild(el('p', { class: 'note empty-state' }, L('No match for “', 'ไม่พบ “') + search.value.trim() + L('” in this area and period', '” ในพื้นที่และช่วงที่เลือก')));
    if (trs.length) box.appendChild(table([['#', 1], [kind === 'b' ? L('Brand', 'ยี่ห้อ') : L('Model', 'รุ่น')], [L('Vehicles', 'คัน'), 1], [L('Share', 'ส่วนแบ่ง'), 1], [priorText(months, 'title'), 1], [priorText(months, 'short'), 1], [L('Rank', 'อันดับ'), 1]], trs));
    }
    A.rankTable = renderRankTable; renderRankTable();
    document.getElementById('rankNote').textContent = (kind === 'm' ? L('Only matched model names are counted; share is of all registrations in the selected area and period · ', 'นับเฉพาะชื่อรุ่นที่จับคู่ได้ ส่วนแบ่งคิดจากยอดทั้งหมดในพื้นที่และช่วงที่เลือก · ') : L('Share is of all registrations in the selected area and period · ', 'ส่วนแบ่งคิดจากยอดทั้งหมดในพื้นที่และช่วงที่เลือก · ')) +
      L('Rank compared with ', 'อันดับเทียบกับ') + priorText(months, 'noun') + L(' · click a bar or name for details · click ＋ in the table to add it to the chart on the Trends page', ' · กดแท่งหรือชื่อเพื่อดูรายละเอียด · กด ＋ ในตารางเพื่อเพิ่มลงกราฟในหน้าเทรนด์');
  }
  document.getElementById('rankSearch').addEventListener('input', function () { if (A.rankTable) A.rankTable(); });
  document.getElementById('jumpMap').addEventListener('click', function () { scrollToEl(document.getElementById('geography')); });
  function trendIds(kind) { return A.custom[kind] || A.top5[kind] || []; }
  function toggleTrendId(kind, id) {
    var ids = trendIds(kind).slice(), i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1); else if (ids.length < MAX_SERIES) ids.push(id);
    A.custom[kind] = ids;
    syncRankButtons();
  }
  function syncRankButtons() {
    var kind = A.kind;
    document.querySelectorAll('#rankTable .plus').forEach(function (b) {
      var on = trendIds(kind).indexOf(b.getAttribute('data-id')) >= 0;
      b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '✓' : '＋';
    });
  }

  // Fastest growing and biggest declines: the same comparison, sorted both ways
  function modelGains(cur, prev) {
    var gains = {};
    Object.keys(cur).forEach(function (id) {
      var gain = cur[id] - (prev[id] || 0);
      if (gain > 0) gains[id] = gain;
    });
    return gains;
  }

  // The overview chart can render even if the area breakdown is unavailable.
  // Mini charts follow the selected months, even when the main chart is grouped by year.
  function kpiTrend(box, href, values, months, percent) {
    if (href && box.tagName !== 'A') {
      var anchor = link(href, '', box.className);
      anchor.append(...box.childNodes);
      box.replaceWith(anchor);
      box = anchor;
    }
    box.classList.add('kpi');
    var points = values.filter(Number.isFinite);
    if (points.length < 2) return box;
    var low = Math.min(...points), high = Math.max(...points);
    function svgNode(tag, attrs) {
      var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
      return node;
    }
    var svg = svgNode('svg', { viewBox: '0 0 160 34', class: 'spark', role: 'img' });
    var path = '', last;
    values.forEach(function (v, i) {
      if (!Number.isFinite(v)) return;
      var x = 4 + 152 * i / (values.length - 1), y = high === low ? 17 : 29 - (v - low) * 24 / (high - low);
      path += (Number.isFinite(values[i - 1]) ? 'L' : 'M') + x + ' ' + y;
      last = svgNode('circle', { cx: x, cy: y, r: 3 });
    });
    function endpoint(i) {
      return monthLabel(months[i]) + ' · ' + (values[i] === null ? '—' : percent ? values[i].toFixed(1) + '%' : fmt(values[i]));
    }
    var title = L('Monthly trend', 'แนวโน้มรายเดือน') + ' · ' + endpoint(0) + ' → ' + endpoint(values.length - 1);
    svg.setAttribute('aria-label', title);
    box.title = title;
    svg.append(svgNode('path', { d: path }), last);
    box.appendChild(svg);
    return box;
  }
  function monthlyKpis(idx, months, cats, brand, model) {
    var mix = months.map(function (p) { return fuelMix(idx, [p], cats); });
    var totals = mix.map(sumValues);
    function series(kind, id) {
      return id ? months.map(function (p) {
        var record = idx[p] && idx[p][kind] && idx[p][kind][id];
        return cats.reduce(function (s, c) { return s + (record && record[c] || 0); }, 0);
      }) : [];
    }
    return [totals, mix.map(function (m, i) { return totals[i] ? 100 * m.bev / totals[i] : null; }),
      series('b', brand), series('m', model)];
  }
  var PREDECESSOR = { 'toyota-hilux-travo': 'toyota-hilux-revo' };   // same car line under a new name: a gain here is partly the old name's loss
  function predecessorText(id, cur, prev) {
    var old = PREDECESSOR[id], change = old && (cur[old] || 0) - (prev[old] || 0);
    return change < 0 ? L('previous generation ', 'รุ่นก่อนหน้า ') + modelName(old) + ' ' + signedUnits(change) + L(' vehicles', ' คัน') : '';
  }
  function renderInsights(token) {
    var root = document.getElementById('insights');
    root.replaceChildren(el('span', { class: 'status loading' }, L('Loading insights…', 'กำลังโหลดสรุปข้อมูล…')));
    loadArea(areaKey(M.area)).then(function (idx) {
      if (token !== A.token) return;
      var months = selectedMonths(), cats = selCats(), unit = L(' vehicles', ' คัน');
      var brands = sumById(idx, 'b', months, cats), brand = sortedIds(brands)[0];
      var comparable = priorOk(months);
      var now = sumById(idx, 'm', months, cats), before = comparable ? sumById(idx, 'm', priorMonths(months), cats) : {};
      var gains = comparable ? modelGains(now, before) : {};
      var model = sortedIds(gains)[0], replaced = model && predecessorText(model, now, before);
      var fuels = fuelMix(idx, months, cats), total = sumValues(fuels);
      var empty = L('No data for these filters', 'ไม่มีข้อมูลตามตัวกรองนี้');
      var trends = monthlyKpis(idx, months, cats, brand, model);
      function insight(icon, label, value, detail, href) {
        var box = el(href ? 'a' : 'div', { class: 'insight' });
        if (href) box.href = href;
        var svg = document.querySelector('[data-nav="' + icon + '"] svg').cloneNode(true);
        add(box, add(el('span', { class: 'label' }), svg, document.createTextNode(label)),
          el('strong', {}, value), el('span', { class: 'note' }, detail));
        var index = icon === 'ranking' ? 2 : icon === 'trends' ? 3 : 1;
        return kpiTrend(box, href, trends[index], months, index === 1);
      }
      var period = monthLabel(months[0]);
      if (months.length > 1) period += ' – ' + monthLabel(months[months.length - 1]);
      root.replaceChildren(
        el('h2', { class: 'insights-period' }, L('Selected period', 'ช่วงที่เลือก') + ' · ' + period),
        insight('ranking', L('Top brand', 'ยี่ห้ออันดับหนึ่ง'), brand ? brandLabel(brand) : '—',
          brand ? fmt(brands[brand]) + unit : empty, brand && hrefFor('b', brand)),
        insight('trends', L('Largest model gain', 'รุ่นที่เพิ่มขึ้นมากที่สุด'), model ? modelName(model) : '—',
          model ? '+' + fmt(gains[model]) + unit + ' · ' + priorText(months, 'short') + (replaced ? ' · ' + replaced : '')
            : comparable ? L('No model gained registrations', 'ไม่มีรุ่นที่มียอดเพิ่มขึ้น') : L('No comparable period', 'ไม่มีข้อมูลช่วงเปรียบเทียบ'),
          model && hrefFor('m', model)),
        insight('powertrain', L('Battery electric share', 'สัดส่วนรถไฟฟ้าล้วน (BEV)'), total ? (100 * fuels.bev / total).toFixed(1) + '%' : '—',
          total ? fmt(fuels.bev) + unit : empty, '#/powertrain' + filterQuery()));
    }).catch(function (error) {
      if (token !== A.token) return;
      var retry = el('button', { type: 'button', class: 'btn' }, L('Retry', 'ลองอีกครั้ง'));
      retry.onclick = function () { renderInsights(token); };
      root.replaceChildren(el('span', { class: 'status error' }, L('Could not load insights', 'โหลดสรุปข้อมูลไม่สำเร็จ')), retry);
      console.error(error);
    });
  }

  function renderHotCard(idx) {
    var cats = selCats(), months = selectedMonths(), cur, prev, label, all = okPeriods();
    if (A.hot === 'yoy') {
      var pm = priorMonths(months);
      if (!priorOk(months)) { var msg = L('The data does not cover ', 'ข้อมูลไม่ครอบคลุม') + priorText(months, 'noun') + L('; try a shorter range', ' ลองเลือกช่วงที่สั้นลง'); hotEmpty(msg, 'drop'); return hotEmpty(msg); }
      cur = sumById(idx, 'm', months, cats); prev = sumById(idx, 'm', pm, cats);
      label = monthLabel(months[0]) + '–' + monthLabel(months[months.length - 1]) + L(' vs ', ' เทียบ ') + monthLabel(pm[0]) + '–' + monthLabel(pm[pm.length - 1]);
    } else {
      var end = all.indexOf(months[months.length - 1]);
      if (end < 5) { var few = L('Needs at least 6 months of data', 'ต้องมีข้อมูลอย่างน้อย 6 เดือน'); hotEmpty(few, 'drop'); return hotEmpty(few); }
      var last3 = all.slice(end - 2, end + 1), prev3 = all.slice(end - 5, end - 2);
      cur = sumById(idx, 'm', last3, cats); prev = sumById(idx, 'm', prev3, cats);
      months = last3;
      label = monthLabel(last3[0]) + '–' + monthLabel(last3[2]) + L(' vs ', ' เทียบ ') + monthLabel(prev3[0]) + '–' + monthLabel(prev3[2]);
    }
    ['hot', 'drop'].forEach(function (key) {
      Object.assign(document.getElementById(key + 'Chart').dataset, { dimension: 'model',
        unit: key === 'hot' ? 'increase' : 'decrease', exportFrom: months[0], exportTo: months[months.length - 1], exportNote: label });
    });
    var gains = modelGains(cur, prev), losses = {};
    Object.keys(prev).forEach(function (id) { var d = prev[id] - (cur[id] || 0); if (d > 0) losses[id] = d; });
    var top = sortedIds(gains).slice(0, 10), drop = sortedIds(losses).slice(0, 10);
    document.getElementById('hotNote').textContent = label + L(' · ranked by vehicles gained (not %, so small bases do not look huge) · registrations, not sales', ' · เรียงตามจำนวนคันที่เพิ่มขึ้น (ไม่ใช่ % เพื่อไม่ให้รุ่นฐานเล็กดูโตเกินจริง) · ยอดจดทะเบียน ไม่ใช่ยอดขาย');
    document.getElementById('dropNote').textContent = label + L(' · ranked by vehicles lost · a new generation under a new name (e.g. Hilux Revo → Hilux Travo) shows here as a decline and in the left list as growth', ' · เรียงตามจำนวนคันที่ลดลง · รุ่นที่เปลี่ยนโฉมและเปลี่ยนชื่อ (เช่น Hilux Revo → Hilux Travo) จะขึ้นเป็นยอดลดที่นี่ และเป็นยอดเพิ่มในรายการรุ่นมาแรง');
    if (!drop.length) hotEmpty(L('No model declined under these filters', 'ไม่มีรุ่นที่ลดลงในตัวกรองนี้'), 'drop');
    else {
      document.getElementById('dropEmpty').hidden = true;
      document.getElementById('dropChart').parentNode.hidden = false;
      hbar('drop', document.getElementById('dropChart'), drop.map(function (id) { return modelName(id); }),
        drop.map(function (id) { return losses[id]; }),
        drop.map(function (id) {
          return '−' + fmt(losses[id]) + L(' vehicles · ', ' คัน · ') + pctText(-100 * losses[id] / prev[id]) + L(' · total ', ' · รวม ') + fmt(cur[id] || 0);
        }),
        function (i) { location.hash = '#/model/' + drop[i] + filterQuery(); },
        drop.map(function (id) { return '−' + fmt(losses[id]) + (cur[id] ? '' : L(' · none', ' · ไม่มียอด')); }),
        css('--down'));
    }
    top.forEach(function (id) {
      var text = predecessorText(id, cur, prev);
      if (text) document.getElementById('hotNote').textContent += ' · ' + modelName(id) + ': ' + text;
    });
    if (!top.length) return hotEmpty(L('No model grew under these filters', 'ไม่มีรุ่นที่เพิ่มขึ้นในตัวกรองนี้'));
    document.getElementById('hotEmpty').hidden = true;
    document.getElementById('hotChart').parentNode.hidden = false;
    hbar('hot', document.getElementById('hotChart'), top.map(function (id) { return modelName(id); }),
      top.map(function (id) { return gains[id]; }),
      top.map(function (id) {
        var p = prev[id] || 0;
        return '+' + fmt(gains[id]) + L(' vehicles · ', ' คัน · ') + (p ? (p * 10 < cur[id] ? L('>10×', '>10 เท่า') : pctText(100 * gains[id] / p)) : L('New', 'ใหม่')) + L(' · total ', ' · รวม ') + fmt(cur[id]);
      }),
      function (i) { location.hash = '#/model/' + top[i] + filterQuery(); },
      top.map(function (id) { return '+' + fmt(gains[id]) + (prev[id] ? '' : L(' · new', ' · ใหม่')); }), css('--up'));
  }
  function hotEmpty(msg, key) {
    key = key || 'hot';
    var e = document.getElementById(key + 'Empty');
    e.textContent = msg; e.hidden = false;
    document.getElementById(key + 'Chart').parentNode.hidden = true;
  }

  function renderHomeTrends(idx) {
    var months = selectedMonths(), cats = selCats();
    var order = [], bucketMonths = {};
    months.forEach(function (p) { var k = bucketKey(p); if (!bucketMonths[k]) { bucketMonths[k] = []; order.push(k); } bucketMonths[k].push(p); });
    var labels = order.map(function (k) { return bucketLabel(k, bucketMonths[k].length); });
    var totals = order.map(function (k) { return sumValues(sumById(idx, 'b', bucketMonths[k], cats)); });
    function series(kind) {
      var cache = {};
      return function (id, mode) {
        if (!cache[id]) cache[id] = order.map(function (k) { return sumById(idx, kind, bucketMonths[k], cats)[id] || 0; });
        return mode === 'units' ? cache[id] : cache[id].map(function (v, i) { return totals[i] ? +(100 * v / totals[i]).toFixed(2) : 0; });
      };
    }
    function options(kind) {
      var ids = {};
      Object.keys(idx).forEach(function (p) { Object.keys(idx[p][kind]).forEach(function (id) { ids[id] = true; }); });
      return function () {
        return Object.keys(ids).filter(function (id) { return kind === 'b' || D.modelInfo[id]; })
          .map(function (id) { return { id: id, label: nameFor(kind, id) }; }).sort(function (a, b) { return a.label.localeCompare(b.label); });
      };
    }
    [['b', 'brandTrend', L('Brand trend', 'แนวโน้มรายยี่ห้อ')], ['m', 'modelTrend', L('Model trend', 'แนวโน้มรายรุ่น')]].forEach(function (t) {
      var kind = t[0], root = document.getElementById(t[1]);
      root.textContent = '';
      var top5 = sortedIds(sumById(idx, kind, months, cats)).slice(0, 5);
      var tr = makeTrend(root, {
        key: t[1], title: t[2], nameOf: function (id) { return nameFor(kind, id); },
        href: function (id) { return hrefFor(kind, id); }, options: options(kind),
        labels: function () { return labels; }, values: series(kind),
        note: L('Follows the filters above · share is of all registrations in the area · up to ', 'ตามตัวกรองด้านบน · ส่วนแบ่งคิดจากยอดทั้งหมดในพื้นที่ · เลือกได้สูงสุด ') + MAX_SERIES + L(' series', ' รายการ'),
        defaults: function () { return A.custom[kind] || top5; },
        onUser: function (ids) { A.custom[kind] = ids; syncRankButtons(); }
      });
      // makeTrend renders a card inside the section; keep a single card
      var inner = root.firstChild;
      while (inner.firstChild) root.appendChild(inner.firstChild);
      root.removeChild(inner);
      if (kind === 'b') D.brandTrend = tr; else D.modelTrend = tr;
    });
    syncRankButtons();
  }

  function buildHomeControls() {
    function seg(id, items, get, set) {
      var box = document.getElementById(id);
      box.textContent = '';
      items.forEach(function (it) {
        var b = el('button', { type: 'button', 'aria-pressed': String(get() === it[0]) }, it[1]);
        b.addEventListener('click', function () {
          set(it[0]);
          box.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
          renderExplorer();
        });
        box.appendChild(b);
      });
    }
    seg('rankKind', [['b', L('Brand', 'ยี่ห้อ')], ['m', L('Model', 'รุ่น')]], function () { return A.kind; }, function (v) { A.kind = v; });
    seg('hotMode', [['yoy', L('vs earlier period', 'เทียบช่วงก่อนหน้า')], ['mom3', L('Last 3 months', '3 เดือนล่าสุด')]], function () { return A.hot; }, function (v) { A.hot = v; });
    seg('regionMode', [['share', L('Share', 'ส่วนแบ่ง')], ['index', L('vs national average', 'เทียบค่าเฉลี่ยประเทศ')]], function () { return RG.mode; }, function (v) { RG.mode = v; });
    seg('regionKind', [['b', L('Brand', 'ยี่ห้อ')], ['m', L('Model', 'รุ่น')]], function () { return RG.kind; }, function (v) { RG.kind = v; });
    seg('regionShade', [['col', L('Shade by region', 'ไล่สีตามภาค')], ['row', L('Shade by row', 'ไล่สีตามแถว')]], function () { return RG.shade; }, function (v) { RG.shade = v; });
    seg('seasonMode', [['units', L('Vehicles', 'จำนวน (คัน)')], ['index', L('vs year average', 'เทียบค่าเฉลี่ยของปี')]], function () { return SE.mode; }, function (v) { SE.mode = v; });
    seg('launchMode', [['cum', L('Cumulative', 'สะสม')], ['month', L('Monthly', 'รายเดือน')]], function () { return LA.mode; }, function (v) { LA.mode = v; });
    seg('geoMetric', [['units', L('Vehicles', 'จำนวน (คัน)')], ['percap', L('Per 1,000 people', 'ต่อประชากร 1,000 คน')]], function () { return M.metric; }, function (v) { M.metric = v; });
  }

  function buildControlsOnce() {
    if (D.controlsBuilt) return;
    D.controlsBuilt = true;
    buildHomeControls();
  }

  // ---------- filters in the URL (shareable views) ----------
  function filterQuery() {
    var q = [];
    if (M.range !== '12') q.push('range=' + M.range);
    if (M.range === 'custom') q.push('from=' + M.from, 'to=' + M.to);
    if (M.grain !== 'm') q.push('grain=' + M.grain);
    var cats = selCats();
    if (cats.length < 3) q.push('cats=' + cats.join('.'));
    if (M.area !== 'all') q.push('area=' + encodeURIComponent(M.area));
    if (M.metric !== 'units') q.push('metric=' + M.metric);
    q.push('lang=' + LANG);
    return '?' + q.join('&');
  }
  function applyQuery(qs, page) {
    var P = Object.fromEntries(new URLSearchParams(qs));
    if (page === 'ranking') A.kind = P.rank === 'model' ? 'm' : 'b';
    if (page === 'prices') {
      budget.band = PRICE_BANDS.some(function (_, i) { return String(i) === P.band; }) ? P.band : 'all';
      budget.max = P.max ? budgetLimit(+P.max) : null;
    }
    var ps = okPeriods(), ranges = RANGES.map(function (r) { return r[0]; });
    M.range = ranges.indexOf(P.range) >= 0 ? P.range : '12';
    if (M.range === 'custom') {
      M.from = ps.indexOf(P.from) >= 0 ? P.from : ps[Math.max(0, ps.length - 12)];
      M.to = ps.indexOf(P.to) >= 0 ? P.to : ps[ps.length - 1];
      if (M.from > M.to) [M.from, M.to] = [M.to, M.from];
    }
    M.grain = ['m', 'q', 'y'].indexOf(P.grain) >= 0 ? P.grain : 'm';
    var cats = (P.cats || 'RY1.RY2.RY3').split('.').filter(function (c) { return ['RY1', 'RY2', 'RY3'].indexOf(c) >= 0; });
    if (!cats.length) cats = ['RY1', 'RY2', 'RY3'];
    ['RY1', 'RY2', 'RY3'].forEach(function (c) { M.cats[c] = cats.indexOf(c) >= 0; });
    var a = P.area || 'all';
    M.area = a === 'all' || a === 'bkk' || a === 'upcountry' || (a.indexOf('region:') === 0 && Object.hasOwn(D.regionName, a.slice(7))) ||
      (a.indexOf('prov:') === 0 && Object.hasOwn(D.provinceInfo, a.slice(5))) ? a : 'all';
    M.metric = P.metric === 'percap' ? 'percap' : 'units';
  }
  function syncHash() {
    renderFilterChips();
    var base = (location.hash || '#/').split('?')[0];
    var query = new URLSearchParams(D.page === 'data' ? '' : filterQuery());
    if (D.page === 'periods' || D.page === 'report') {
      Object.keys(analysis).forEach(function (key) { query.set(key, analysis[key]); });
    }
    if (D.page === 'analytics') analyticsParams(query, marketView.view);
    if (D.page === 'ev') {
      if (evMode !== 'share') query.set('mode', evMode);
      if (evMode === 'battle') query.set('brands', evPair.join(','));
    }
    if (D.page === 'costs' && Object.hasOwn(D.modelInfo, costModel)) {
      query.set('car', costModel);
      if (TRIM[costModel]) query.set('trim', TRIM[costModel]);
    }
    if (D.page === 'compare' && D.openOwnership) {
      query.set('ownership', D.sharedOwnership ? JSON.stringify(D.sharedOwnership) : '1');
    }
    if (D.page === 'model' && D.priceHistoryTrim) query.set('history', D.priceHistoryTrim);
    if (D.page === 'dashboard') query.set('charts', layout.join(','));
    if (D.page === 'finder') Object.keys(finder).forEach(function (key) {
      if (finder[key]) query.set(key, finder[key]);
    });
    if (D.page === 'ranking') query.set('rank', A.kind === 'm' ? 'model' : 'brand');
    if (D.page === 'prices') {
      if (budget.band !== 'all') query.set('band', budget.band);
      if (budget.max !== null) query.set('max', budget.max);
    }
    query.set('lang', LANG);
    var want = base + '?' + query;
    if (want !== location.hash) {
      history.replaceState(null, '', want);
      resetShareLink();
    }
  }
  function resetShareLink() {
    document.getElementById('shareLink').classList.remove('copied');
    document.querySelector('#shareLink span').textContent = L('Copy link to this view', 'คัดลอกลิงก์มุมมองนี้');
  }

  // Independent calendar windows, restricted to completed months.
  var analysis;
  function analysisDefaults(page) {
    var ps = okPeriods(), end = ps.length - 1;
    if (page === 'report') return { month: ps[end] };
    return { a1: ps[Math.max(0, end - 23)], a2: ps[Math.max(0, end - 12)],
      b1: ps[Math.max(0, end - 11)], b2: ps[end], kind: 'b', sort: 'units' };
  }
  function readAnalysis(page, query) {
    analysis = analysisDefaults(page);
    var ps = okPeriods();
    Object.keys(analysis).forEach(function (key) {
      var choices = key === 'kind' ? ['b', 'm'] : key === 'sort' ? ['units', 'pct'] : ps;
      if (choices.includes(query.get(key))) analysis[key] = query.get(key);
    });
    if (page === 'periods') ['a', 'b'].forEach(function (k) {
      if (analysis[k + 1] > analysis[k + 2]) analysis[k + 2] = analysis[k + 1];
    });
  }
  function monthField(key, label, idx) {
    var select = el('select', { id: 'period-' + key });
    if (key !== 'month') select.setAttribute('aria-label', key[0].toUpperCase() + ' · ' + label);
    okPeriods().reverse().forEach(function (p) { select.add(new Option(monthLabel(p, true), p)); });
    select.value = analysis[key];
    select.onchange = function () {
      analysis[key] = select.value;
      if (key === 'month') renderReport(idx);
      else {
        var k = key[0];
        if (analysis[k + 1] > analysis[k + 2]) analysis[k + (key[1] === '1' ? 2 : 1)] = select.value;
        renderPeriods(idx);
      }
      syncHash();
      document.getElementById(select.id).focus({ preventScroll: true });
    };
    return add(el('label', { class: 'field' }, label), select);
  }
  function periodHref(kind, id, months) {
    var q = new URLSearchParams(filterQuery());
    q.set('range', 'custom'); q.set('from', months[0]); q.set('to', months[months.length - 1]);
    return hrefFor(kind, id).split('?')[0] + '?' + q;
  }
  function periodLink(kind, id, months) { return link(periodHref(kind, id, months), nameFor(kind, id)); }
  function rate(now, base) { return base ? 100 * (now - base) / base : null; }
  function signedUnits(n) { return (n > 0 ? '+' : '') + fmt(n); }
  function signedPercent(value) {
    if (!Number.isFinite(value)) return '—';
    var rounded = Math.round(value * 10) / 10;
    return (rounded > 0 ? '+' : '') + rounded.toFixed(1) + '%';
  }
  function shareText(n, total) { return total ? (100 * n / total).toFixed(1) + '%' : '—'; }
  // Advanced analytics always use complete calendar months. Brand totals include
  // vehicles whose model is not identified, so they are the market denominator.
  var analyticsViews = {
    summary: L('Market insights', 'สรุปตลาด'),
    share: L('Share change', 'ส่วนแบ่งที่เปลี่ยนไป'),
    heat: L('Monthly heatmap', 'ฮีตแมปรายเดือน'),
    trend: L('Trend explorer', 'แนวโน้ม'),
    areas: L('Compare provinces', 'เทียบจังหวัด')
  };
  var marketView;
  function readAnalytics(q) {
    var kind = q.get('kind') === 'm' ? 'm' : 'b';
    marketView = {
      view: Object.hasOwn(analyticsViews, q.get('view')) ? q.get('view') : 'summary',
      kind: kind, item: cmpKnown(kind, q.get('item')) ? q.get('item') : '',
      other: Object.hasOwn(D.provinceInfo, q.get('other')) ? q.get('other') : '',
      scale: q.get('scale') === 'row' ? 'row' : 'all'
    };
  }
  function peerProvince() {
    var base = areaKey(M.area);
    if (marketView.other && marketView.other !== base) return marketView.other;
    return base === 'TH-10' ? 'TH-50' : 'TH-10';
  }
  function analyticsParams(q, view) {
    q.set('view', view);
    if (marketView.kind === 'm') q.set('kind', 'm');
    if ((view === 'trend' || view === 'heat') && marketView.item) q.set('item', marketView.item);
    if (view === 'areas') q.set('other', peerProvince());
    if (view === 'heat' && marketView.scale === 'row') q.set('scale', 'row');
    return q;
  }
  function analyticsLink(view) {
    return '#/analytics?' + analyticsParams(new URLSearchParams(filterQuery()), view);
  }
  function marketSlice(idx, months, cats, kind) {
    var brands = sumById(idx, 'b', months, cats);
    return { counts: kind === 'b' ? brands : sumById(idx, 'm', months, cats), total: sumValues(brands) };
  }
  function concentration(market) {
    if (!market.total) return null;
    var shares = sortedIds(market.counts).map(function (id) { return 100 * market.counts[id] / market.total; });
    function top(n) { return shares.slice(0, n).reduce(function (a, x) { return a + x; }, 0); }
    return { top3: top(3), top5: top(5), hhi: shares.reduce(function (a, x) { return a + x * x; }, 0) };
  }
  function shareChanges(a, b) {
    if (!a.total || !b.total) return [];
    return Object.keys({ ...a.counts, ...b.counts }).map(function (id) {
      var x = a.counts[id] || 0, y = b.counts[id] || 0;
      return { id: id, x: x, y: y, delta: 100 * (y / b.total - x / a.total) };
    }).sort(function (l, r) { return r.delta - l.delta || r.y - l.y; });
  }
  function pointLabel(n) {
    return (n >= .005 ? '+' : '') + (Math.abs(n) < .005 ? 0 : n).toFixed(2) + L(' pp', ' จุด');
  }
  function shareBoard(kind, a, b, labels, href) {
    var changes = shareChanges(a, b);
    if (!changes.length) return el('p', { class: 'note empty-state' }, L('Both sides need registrations to calculate shares.', 'ต้องมียอดจดทะเบียนทั้งสองฝั่งจึงจะคำนวณส่วนแบ่งได้'));
    var rows = changes.map(function (r) {
      var delta = el('td', { class: 'n ' + (r.delta >= .005 ? 'up' : r.delta <= -.005 ? 'down' : '') }, pointLabel(r.delta));
      return add(el('tr'), add(el('td'), link(href(r.id), nameFor(kind, r.id))),
        el('td', { class: 'n' }, fmt(r.x)), el('td', { class: 'n' }, (100 * r.x / a.total).toFixed(2) + '%'),
        el('td', { class: 'n' }, fmt(r.y)), el('td', { class: 'n' }, (100 * r.y / b.total).toFixed(2) + '%'), delta);
    });
    var units = L(' · vehicles', ' · คัน');
    return add(el('div', { class: 'table-wrap stick-first' }), table([[kind === 'b' ? L('Brand', 'ยี่ห้อ') : L('Model', 'รุ่นรถ')],
      [labels[0] + units, 1], [labels[0] + ' %', 1], [labels[1] + units, 1], [labels[1] + ' %', 1],
      [L('Share Δ (pp)', 'ผลต่าง (จุดเปอร์เซ็นต์)'), 1]], rows));
  }
  function marketLine(box, title, months, series, unit, note) {
    var canvas = el('canvas', { id: 'marketAnalysisChart', 'aria-label': title, 'data-unit': unit, 'data-export-note': note });
    add(box, add(el('div', { class: 'chart-box' }), canvas));
    var options = baseOptions();
    options.plugins.legend.display = series.length > 1;
    lineLegend(options);
    charts.analytics = createChart(canvas, { type: 'line', options: options, data: {
      labels: months.map(function (p) { return monthLabel(p); }),
      datasets: series.map(function (s, i) {
        var color = i === 0 ? css('--primary') : seriesColor(i === 1 ? 0 : i);
        return { label: s[0], data: s[1], borderColor: color, backgroundColor: color,
          borderWidth: i ? 2 : 2.5, pointRadius: lonePoint(s[1]) };
      })
    } });
  }
  function renderMarketSummary(root, idx, months, cats, current, previous) {
    var now = concentration(current), old = previous && concentration(previous);
    if (!now) return add(root, el('p', { class: 'note empty-state' }, L('No registrations in this selection.', 'ไม่มียอดจดทะเบียนตามตัวกรองนี้')));
    var monthly = months.map(function (p) { return marketSlice(idx, [p], cats, 'b'); });
    var peak = monthly.reduce(function (best, x, i) { return x.total > monthly[best].total ? i : best; }, 0);
    var top = sortedIds(current.counts)[0], notes = card(L('Automated insights', 'ข้อสังเกตจากข้อมูล'), '', filterText());
    var list = el('ul', { class: 'market-notes' });
    var unit = L(' vehicles', ' คัน');
    var change = old ? ' · ' + pctText(rate(current.total, previous.total)) + ' ' + priorText(months, 'short') : '';
    add(list, el('li', {}, L('Total · ', 'จดทะเบียนรวม ') + fmt(current.total) + unit + change),
      el('li', {}, brandLabel(top) + L(' leads with ', ' มียอดสูงสุด ') + fmt(current.counts[top]) + unit +
        L(' or ', ' คิดเป็น ') + shareText(current.counts[top], current.total) + L(' of the market', ' ของตลาด')));
    if (months.length > 1) add(list, el('li', {}, L('Peak month · ', 'เดือนที่มียอดสูงสุดคือ ') + monthLabel(months[peak], true) + ' · ' + fmt(monthly[peak].total) + unit));
    if (old) {
      var gains = shareChanges(previous, current);
      [gains[0], gains[gains.length - 1]].forEach(function (r) {
        if (Math.abs(r.delta) >= .005) add(list, add(el('li'), link(hrefFor('b', r.id), brandLabel(r.id)),
          document.createTextNode((r.delta > 0 ? L(' gained the most share · ', ' มีส่วนแบ่งเพิ่มขึ้นมากที่สุด ') :
            L(' lost the most share · ', ' มีส่วนแบ่งลดลงมากที่สุด ')) + pointLabel(r.delta) + ' · ' + priorText(months, 'short'))));
      });
    }
    var bev = fuelMix(idx, months, cats).bev;
    add(list, add(el('li'), link('#/ev' + filterQuery(), L('Battery electric vehicles', 'รถไฟฟ้าล้วน')),
      document.createTextNode(' · ' + fmt(bev) + unit + L(' or ', ' คิดเป็น ') + shareText(bev, current.total) + L(' of the market', ' ของตลาด'))));
    add(root, add(notes, list, link(analyticsLink('share'), L('Explore share changes →', 'ดูการเปลี่ยนแปลงส่วนแบ่ง →'), 'btn')));
    var title = L('Market concentration', 'การกระจุกตัวของตลาด');
    var box = card(title, '', L('By registered brand. Top 3 and Top 5 are combined shares. HHI sums squared percentage shares across all brands (maximum 10,000). Higher values mean more concentration.',
      'นับตามยี่ห้อที่จดทะเบียน Top 3 และ Top 5 คือส่วนแบ่งรวมของยี่ห้ออันดับต้น ส่วน HHI คือผลรวมกำลังสองของส่วนแบ่งทุกยี่ห้อในหน่วยเปอร์เซ็นต์ ค่าสูงสุด 10,000 ยิ่งสูงยิ่งกระจุกตัว'));
    var tiles = el('div', { class: 'tiles' });
    [['top3', 'Top 3'], ['top5', 'Top 5'], ['hhi', 'HHI']].forEach(function (pair) {
      var k = pair[0], hhi = k === 'hhi', diff = old && now[k] - old[k];
      add(tiles, tile(pair[1], hhi ? fmt(Math.round(now[k])) : now[k].toFixed(2) + '%',
        old ? (hhi ? signedUnits(Math.round(diff)) : pointLabel(diff)) + ' · ' + priorText(months, 'short') : L('No comparable base', 'ไม่มีฐานเปรียบเทียบ')));
    });
    add(root, add(box, tiles, el('h3', {}, L('Monthly HHI', 'HHI รายเดือน'))));
    marketLine(box, L('Monthly HHI by brand', 'การกระจุกตัวรายเดือนตามยี่ห้อ'), months, [['HHI', monthly.map(function (m) {
      var c = concentration(m); return c && Math.round(c.hhi);
    })]], 'hhi', L('By registered brand', 'ตามยี่ห้อที่จดทะเบียน'));
  }

  function marketPicker(ids, kind, label, empty, key, onPick) {
    var select = el('select', { id: key });
    select.add(new Option(empty, ''));
    ids.slice().sort(function (a, b) { return nameFor(kind, a).localeCompare(nameFor(kind, b), LANG); })
      .forEach(function (id) { select.add(new Option(nameFor(kind, id), id)); });
    select.value = marketView.item;
    select.onchange = function () { marketView.item = select.value; onPick(key); };
    return add(el('label', { class: 'field' }, label), select);
  }
  function renderMarketHeat(box, idx, months, cats, ids, kind, refresh) {
    var per = months.map(function (p) { return sumById(idx, kind, [p], cats); });
    var top = ids.slice(0, 20);
    if (marketView.item && !top.includes(marketView.item)) top.unshift(marketView.item);
    var rowMode = marketView.scale === 'row';
    var scale = el('select', { id: 'heatScale' });
    scale.add(new Option(L('Entire table', 'ทั้งตาราง'), 'all'));
    scale.add(new Option(L('Within each row', 'แยกแต่ละแถว'), 'row'));
    scale.value = marketView.scale;
    scale.onchange = function () { marketView.scale = scale.value; refresh('heatScale'); };
    add(box, add(el('div', { class: 'controls' }), marketPicker(ids, kind, L('Highlight', 'เน้นรายการ'), L('Top 20', '20 อันดับแรก'), 'heatPick', refresh),
      add(el('label', { class: 'field' }, L('Color scale', 'เทียบสี')), scale)),
      el('p', { class: 'note' }, L('Monthly registrations · Top 20 by total, plus any highlighted item. Darker orange means more vehicles. Select a name to open its moving averages.',
        'ยอดรายเดือนของ 20 อันดับแรกตามยอดรวม และรายการที่เลือกเพิ่ม สีส้มยิ่งเข้มยิ่งมียอดสูง กดชื่อเพื่อดูค่าเฉลี่ยเคลื่อนที่')));
    var max = Math.max(1, ...per.map(function (m) { return Math.max(...top.map(function (id) { return m[id] || 0; })); }));
    var rows = top.map(function (id) {
      var values = per.map(function (m) { return m[id] || 0; });
      var peak = rowMode ? Math.max(1, ...values) : max;
      var tr = el('tr', { class: id === marketView.item ? 'highlight' : '' });
      var q = analyticsParams(new URLSearchParams(filterQuery()), 'trend');
      q.set('item', id);
      add(tr, add(el('td'), link('#/analytics?' + q, nameFor(kind, id))));
      values.forEach(function (v, i) {
        var cell = heatCell(fmt(v), v ? 8 + 84 * Math.sqrt(v / peak) : 0);
        cell.title = nameFor(kind, id) + ' · ' + monthLabel(months[i], true) + ' · ' + fmt(v);
        add(tr, cell);
      });
      return tr;
    });
    var head = [[kind === 'b' ? L('Brand', 'ยี่ห้อ') : L('Model', 'รุ่นรถ')]].concat(months.map(function (p) { return [monthLabel(p), 1]; }));
    add(box, add(el('div', { class: 'table-wrap stick-first market-heat' }), table(head, rows)));
  }
  function renderMovingAverage(box, idx, months, cats, ids, kind, refresh) {
    var item = marketView.item, label = item ? nameFor(kind, item) : L('Whole market', 'รวมทั้งตลาด');
    add(box, marketPicker(ids, kind, L('Monthly registrations', 'ยอดจดทะเบียนรายเดือน'), L('Whole market', 'รวมทั้งตลาด'), 'trendPick', refresh));
    var history = {};
    okPeriods().filter(function (p) { return p >= shiftMonth(months[0], -11) && p <= months[months.length - 1]; }).forEach(function (p) {
      var counts = sumById(idx, item ? kind : 'b', [p], cats);
      history[p] = item ? counts[item] || 0 : sumValues(counts);
    });
    var series = [[label, months.map(function (p) { return history[p]; })]];
    var tiles = el('div', { class: 'tiles' });
    [3, 6, 12].forEach(function (n) {
      var values = months.map(function (p) {
        var sum = 0;
        for (var i = 0; i < n; i++) {
          var value = history[shiftMonth(p, -i)];
          if (value === undefined) return null;
          sum += value;
        }
        return +(sum / n).toFixed(1);
      });
      var text = n + L('-month MA', ' เดือน'), last = values[values.length - 1];
      series.push([text, values]);
      add(tiles, tile(text, last === null ? '—' : fmt(last), monthLabel(months[months.length - 1], true)));
    });
    var note = L('Trailing averages include the current month and earlier months even outside the selected range. Incomplete windows are blank.',
      'ค่าเฉลี่ยย้อนหลังรวมเดือนที่แสดงและเดือนก่อนหน้า แม้อยู่นอกช่วงที่เลือก เว้นว่างเมื่อมีข้อมูลไม่ครบช่วง');
    add(box, tiles, el('p', { class: 'note' }, note));
    marketLine(box, label + L(' · Moving averages', ' · ค่าเฉลี่ยเคลื่อนที่'), months, series, 'registrations', note);
  }

  function renderAreaComparison(box, current, months, cats, kind) {
    var a = el('select', { id: 'areaBase' }), b = el('select', { id: 'areaPeer' });
    a.add(new Option(L('Whole country', 'ทั้งประเทศ'), 'all'));
    if (M.area !== 'all' && !M.area.startsWith('prov:') && M.area !== 'bkk') a.add(new Option(areaLabel(M.area), M.area));
    Object.keys(D.provinceInfo).sort(function (x, y) { return provName(x).localeCompare(provName(y), LANG); }).forEach(function (iso) {
      a.add(new Option(provName(iso), iso === 'TH-10' ? 'bkk' : 'prov:' + iso));
      if (iso !== areaKey(M.area)) b.add(new Option(provName(iso), iso));
    });
    a.value = areaKey(M.area) === 'TH-10' ? 'bkk' : M.area;
    b.value = peerProvince();
    a.onchange = function () { M.area = a.value; renderExplorer(); };
    b.onchange = function () {
      marketView.other = b.value;
      syncHash();
      document.querySelector('#analyticsNav [aria-current]').href = analyticsLink('areas');
      loadPeer();
    };
    var result = el('div', { id: 'areaComparison' });
    add(box, add(el('div', { class: 'controls' }), add(el('label', { class: 'field' }, L('A · Filter area', 'A · พื้นที่ในตัวกรอง')), a),
      add(el('label', { class: 'field' }, L('B · Compare with', 'B · เทียบกับ')), b)), result);
    function loadPeer() {
      var iso = b.value, token = A.token;
      result.replaceChildren(el('p', { class: 'status loading', role: 'status' }, L('Loading province…', 'กำลังโหลดข้อมูลจังหวัด…')));
      loadArea(iso).then(function (peer) {
        if (iso !== b.value || token !== A.token || !result.isConnected) return;
        var other = marketSlice(peer, months, cats, kind);
        var changes = shareChanges(current, other);
        var tiles = el('div', { class: 'tiles' });
        [current, other].forEach(function (m, i) {
          var id = sortedIds(m.counts)[0];
          add(tiles, tile((i ? 'B · ' + provName(iso) : 'A · ' + areaLabel(M.area)),
            id ? nameFor(kind, id) : '—', id ? fmt(m.counts[id]) + L(' vehicles · ', ' คัน · ') + shareText(m.counts[id], m.total) : ''));
        });
        var best = changes[0];
        if (best && best.delta >= .005) add(tiles, tile(L('Largest share advantage in B', 'ส่วนแบ่งใน B สูงกว่า A มากที่สุด'), nameFor(kind, best.id), pointLabel(best.delta)));
        result.replaceChildren(tiles, el('p', { class: 'note' }, L('Leaders by registrations in each area. The difference is B minus A in percentage points. Names open details for B.',
          'แสดงอันดับหนึ่งตามยอดจดทะเบียนในแต่ละพื้นที่ ผลต่างคือส่วนแบ่ง B ลบ A ในหน่วยจุดเปอร์เซ็นต์ กดชื่อเพื่อดูข้อมูลในพื้นที่ B')),
          shareBoard(kind, current, other, ['A', 'B'], function (id) {
            var q = new URLSearchParams(filterQuery());
            q.set('area', 'prov:' + iso);
            return hrefFor(kind, id).split('?')[0] + '?' + q;
          }));
      }).catch(function (err) {
        if (iso !== b.value || token !== A.token || !result.isConnected) return;
        var retry = el('button', { type: 'button', class: 'btn' }, L('Retry', 'ลองอีกครั้ง'));
        retry.onclick = loadPeer;
        result.replaceChildren(el('p', { class: 'status error', role: 'alert' }, L('Could not load ', 'โหลดข้อมูลไม่สำเร็จ · ') + provName(iso)), retry);
        console.error(err);
      });
    }
    loadPeer();
  }

  function renderAnalytics(idx) {
    destroyCharts('analytics');
    var root = document.getElementById('analyticsBody'), nav = document.getElementById('analyticsNav');
    var view = marketView.view, kind = view === 'summary' ? 'b' : marketView.kind;
    var months = selectedMonths(), cats = selCats(), current = marketSlice(idx, months, cats, kind);
    var ids = sortedIds(current.counts);
    var inactive = (view === 'trend' || view === 'heat') && marketView.item && !ids.includes(marketView.item);
    if (inactive) ids.push(marketView.item);
    nav.replaceChildren();
    Object.keys(analyticsViews).forEach(function (key) {
      var a = link(analyticsLink(key), analyticsViews[key]);
      if (view === key) a.setAttribute('aria-current', 'page');
      add(nav, a);
    });
    root.replaceChildren();
    var previous = (view === 'share' || view === 'summary') && priorOk(months) && marketSlice(idx, priorMonths(months), cats, kind);
    if (view === 'summary') return renderMarketSummary(root, idx, months, cats, current, previous);
    var box = card(analyticsViews[view], '', filterText());
    add(root, box);
    function refresh(id) {
      syncHash();
      renderAnalytics(idx);
      document.getElementById(id).focus({ preventScroll: true });
    }
    var segment = el('div', { class: 'seg', role: 'group', 'aria-label': L('Brand or model', 'ยี่ห้อหรือรุ่นรถ') });
    ['b', 'm'].forEach(function (k) {
      var btn = el('button', { type: 'button', id: 'marketKind-' + k, 'aria-pressed': kind === k }, k === 'b' ? L('Brand', 'ยี่ห้อ') : L('Model', 'รุ่นรถ'));
      btn.onclick = function () {
        if (k === marketView.kind) return;
        marketView.kind = k; marketView.item = ''; refresh(btn.id);
      };
      add(segment, btn);
    });
    add(box.head, segment);
    if (kind === 'm') add(box, el('p', { class: 'note' }, L('Only matched models appear. Shares use all registrations, including unmatched vehicles.',
      'แสดงเฉพาะรุ่นที่จับคู่ได้ ส่วนแบ่งคิดจากยอดทั้งหมดรวมคันที่ยังระบุรุ่นไม่ได้')));
    if (inactive) add(box, el('p', { class: 'note empty-state' }, nameFor(kind, marketView.item) +
      L(' has no matching registrations for these filters.', ' ไม่พบยอดจดทะเบียนตามตัวกรองนี้')));
    if (view === 'areas') return renderAreaComparison(box, current, months, cats, kind);
    if (view === 'share') {
      if (previous) {
        var pm = priorMonths(months);
        add(box, el('p', { class: 'note' }, 'A · ' + monthLabel(pm[0], true) + ' – ' + monthLabel(pm[pm.length - 1], true) +
          '   /   B · ' + monthLabel(months[0], true) + ' – ' + monthLabel(months[months.length - 1], true) +
          L(' · B minus A in percentage points', ' · ผลต่าง B ลบ A ในหน่วยจุดเปอร์เซ็นต์')),
          shareBoard(kind, previous, current, ['A', 'B'], function (id) { return hrefFor(kind, id); }));
      } else add(box, el('p', { class: 'note empty-state' }, L('The comparison period is outside the data. Choose a shorter range or select two periods.',
        'ข้อมูลไม่ครอบคลุมช่วงเปรียบเทียบ ลองเลือกช่วงสั้นลงหรือกำหนดช่วงเอง')));
      var q = new URLSearchParams(filterQuery());
      q.set('kind', kind); q.set('b1', months[0]); q.set('b2', months[months.length - 1]);
      if (previous) { q.set('a1', pm[0]); q.set('a2', pm[pm.length - 1]); }
      add(box, link('#/periods?' + q, L('Compare custom periods →', 'กำหนดสองช่วงเวลาเอง →'), 'btn'));
    } else if (view === 'trend') renderMovingAverage(box, idx, months, cats, ids, kind, refresh);
    else if (ids.length) renderMarketHeat(box, idx, months, cats, ids, kind, refresh);
    else add(box, el('p', { class: 'note empty-state' }, L('No matching registrations', 'ไม่มีข้อมูลตามตัวกรองนี้')));
  }

  function renderPeriods(idx) {
    var root = document.getElementById('periods'), cats = selCats(), ps = okPeriods();
    var overview = card(L('Period comparison', 'เปรียบเทียบช่วงเวลา'), '', filterText());
    var ranges = el('div', { class: 'two' });
    function period(k, title) {
      var months = ps.filter(function (p) { return p >= analysis[k + 1] && p <= analysis[k + 2]; });
      var fuels = fuelMix(idx, months, cats), total = sumValues(fuels);
      var box = tile(title, fmt(total) + L(' vehicles', ' คัน'), months.length + L(' months · ', ' เดือน · ') +
        fmt(Math.round(total / months.length)) + L(' per month', ' คัน/เดือน'));
      add(ranges, add(box, add(el('div', { class: 'controls' }),
        monthField(k + 1, L('From', 'จาก'), idx), monthField(k + 2, L('To', 'ถึง'), idx))));
      return { months: months, total: total, bev: fuels.bev };
    }
    var a = period('a', L('A · Baseline', 'A · ช่วงฐาน')), b = period('b', L('B · Comparison', 'B · ช่วงเปรียบเทียบ'));
    add(overview, ranges, add(el('div', { class: 'tiles' }),
      tile(L('Change (B − A)', 'ผลต่าง (B − A)'), signedUnits(b.total - a.total), pctText(rate(b.total, a.total))),
      tile(L('Monthly average change', 'ค่าเฉลี่ยต่อเดือนเปลี่ยนไป'), pctText(rate(b.total / b.months.length, a.total / a.months.length)), L('B compared with A', 'B เทียบกับ A')),
      tile(L('BEV share · B', 'สัดส่วน BEV · B'), shareText(b.bev, b.total), 'A · ' + shareText(a.bev, a.total))));
    if (a.months.length !== b.months.length) add(overview, el('p', { class: 'note' },
      L('Periods differ in length. Rankings compare totals. Use monthly averages for a like-for-like comparison.', 'ช่วงเวลายาวไม่เท่ากัน อันดับด้านล่างเทียบยอดรวม ควรดูค่าเฉลี่ยต่อเดือนประกอบ')));
    var movers = card(L('Market movers', 'อันดับการเปลี่ยนแปลง'), '', L('Top 10 by change from A to B. Zero baselines are excluded from % rankings.', '10 อันดับจาก A ไป B การจัดอันดับตาม % จะไม่รวมรายการที่ช่วง A มียอดเป็นศูนย์'));
    var shareBox = card(L('Share change', 'ส่วนแบ่งที่เปลี่ยนไป'), '', L('B minus A in percentage points, using all registrations as the base.',
      'ส่วนแบ่ง B ลบ A ในหน่วยจุดเปอร์เซ็นต์ คำนวณจากยอดจดทะเบียนทั้งหมดในแต่ละช่วง'));
    var shareList = el('div');
    add(shareBox, shareList);
    function toggle(key, labels, label) {
      var group = el('div', { class: 'seg', role: 'group', 'aria-label': label });
      Object.keys(labels).forEach(function (value) {
        var btn = el('button', { type: 'button', 'aria-pressed': analysis[key] === value }, labels[value]);
        btn.onclick = function () {
          analysis[key] = value;
          Array.from(group.children).forEach(function (c) { c.setAttribute('aria-pressed', c === btn); });
          syncHash(); update();
        };
        add(group, btn);
      });
      return group;
    }
    var labels = { b: L('Brand', 'ยี่ห้อ'), m: L('Model', 'รุ่นรถ') }, lists = el('div', { class: 'two' });
    add(movers, add(el('div', { class: 'controls' }), toggle('kind', labels, L('Group by', 'จัดกลุ่ม')),
      toggle('sort', { units: L('Vehicles', 'จำนวน (คัน)'), pct: '%' }, L('Rank by', 'เรียงตาม'))), lists);
    function update() {
      var kind = analysis.kind, prev = sumById(idx, kind, a.months, cats), cur = sumById(idx, kind, b.months, cats);
      shareBox.querySelector('h2').textContent = L('Share change · ', 'ส่วนแบ่งที่เปลี่ยนไป · ') + labels[kind];
      shareList.replaceChildren(shareBoard(kind, { counts: prev, total: a.total }, { counts: cur, total: b.total },
        ['A', 'B'], function (id) { return periodHref(kind, id, b.months); }));
      var rows = Object.keys(Object.assign({}, prev, cur)).map(function (id) {
        var x = prev[id] || 0, y = cur[id] || 0;
        return { id: id, x: x, y: y, units: y - x, pct: rate(y, x) };
      });
      lists.replaceChildren();
      [1, -1].forEach(function (dir) {
        var best = rows.filter(function (r) { return dir * r[analysis.sort] > 0; })
          .sort(function (x, y) { return dir * (y[analysis.sort] - x[analysis.sort] || y.units - x.units); }).slice(0, 10);
        var cls = dir > 0 ? 'up' : 'down';
        var box = add(el('div'), el('h3', { class: cls }, dir > 0 ? L('Biggest gains', 'เพิ่มขึ้นมากที่สุด') : L('Biggest declines', 'ลดลงมากที่สุด')));
        var trs = best.map(function (r) {
          return add(el('tr'), add(el('td'), periodLink(kind, r.id, b.months)),
            el('td', { class: 'n' }, fmt(r.x)), el('td', { class: 'n' }, fmt(r.y)),
            el('td', { class: 'n ' + cls }, signedUnits(r.units)),
            el('td', { class: 'n' }, r.pct === null ? '—' : (r.pct > 0 ? '+' : '') + fmt(+r.pct.toFixed(1)) + '%'));
        });
        add(lists, add(box, trs.length ? add(el('div', { class: 'table-wrap' }),
          table([[labels[kind]], ['A', 1], ['B', 1], ['Δ', 1], ['%', 1]], trs)) : el('p', { class: 'note empty-state' }, L('No matches', 'ไม่มีรายการ'))));
      });
    }
    update();
    root.replaceChildren(overview, movers, shareBox);
  }

  function renderReport(idx) {
    var month = analysis.month, cats = selCats(), ps = okPeriods();
    var fuels = fuelMix(idx, [month], cats), total = sumValues(fuels);
    var report = card(L('Monthly report', 'รายงานรายเดือน') + ' · ' + monthLabel(month, true), '', filterText());
    var print = el('button', { class: 'btn', type: 'button' }, L('Print / Save PDF', 'พิมพ์ / บันทึก PDF'));
    print.onclick = function () { window.print(); };
    add(report.head, add(el('div', { class: 'controls' }), monthField('month', L('Month', 'เดือน'), idx), print));
    function comparison(offset, title) {
      var p = shiftMonth(month, offset), available = ps.includes(p);
      var base = available ? sumValues(fuelMix(idx, [p], cats)) : null;
      return tile(title, signedPercent(rate(total, base)), monthLabel(p, true) + ' · ' + (available ? signedUnits(total - base) + L(' vehicles', ' คัน') : L('No data', 'ไม่มีข้อมูล')));
    }
    add(report, add(el('div', { class: 'tiles' }),
      tile(L('New registrations', 'จดทะเบียนใหม่'), fmt(total), L('vehicles', 'คัน')),
      comparison(-1, L('Month over month', 'เทียบเดือนก่อน')),
      comparison(-12, L('Year over year', 'เทียบปีก่อน')),
      tile(L('BEV share', 'สัดส่วน BEV'), shareText(fuels.bev, total), fmt(fuels.bev) + L(' of ', ' จาก ') + fmt(total) + L(' vehicles', ' คัน'))));
    var recent = Array.from({ length: 6 }, function (_, i) { return shiftMonth(month, i - 5); }).filter(function (p) { return p >= ps[0]; });
    function registrations(p) { return D.okSet[p] ? sumValues(fuelMix(idx, [p], cats)) : null; }
    var totals = recent.map(registrations);
    var previous = recent.map(function (p) { return registrations(shiftMonth(p, -12)); });
    var title = L('Monthly registrations', 'แนวโน้มยอดจดทะเบียนรายเดือน');
    var currentLabel = L('Registrations', 'ยอดจดทะเบียน'), priorLabel = L('Same month last year', 'เดือนเดียวกันปีก่อน');
    var chart = el('canvas', { id: 'reportTrendChart', 'aria-label': title, 'data-export-from': recent[0], 'data-export-to': month });
    var printRows = recent.map(function (p, i) {
      return add(el('tr'), el('td', {}, monthLabel(p, true)),
        el('td', { class: 'n' }, totals[i] === null ? '—' : fmt(totals[i])),
        el('td', { class: 'n' }, previous[i] === null ? '—' : fmt(previous[i])));
    });
    add(report, add(el('div', { class: 'report-trend' }), el('h3', {}, title), add(el('div', { class: 'chart-box' }), chart),
      add(el('div', { class: 'report-print-data' }), table([[L('Month', 'เดือน')], [currentLabel, 1], [priorLabel, 1]], printRows))));
    function leaders(kind, title) {
      var counts = sumById(idx, kind, [month], cats);
      var rows = sortedIds(counts).slice(0, 10).map(function (id, i) {
        return add(el('tr'), el('td', {}, i + 1), add(el('td'), periodLink(kind, id, [month])),
          el('td', { class: 'n' }, fmt(counts[id])), el('td', { class: 'n' }, shareText(counts[id], total)));
      });
      return add(el('div'), el('h3', {}, title), add(el('div', { class: 'table-wrap' }),
        table([['#'], [kind === 'b' ? L('Brand', 'ยี่ห้อ') : L('Model', 'รุ่นรถ')], [L('Vehicles', 'คัน'), 1], [L('Share', 'สัดส่วน'), 1]], rows)));
    }
    if (total) add(report, add(el('div', { class: 'two' }), leaders('b', L('Top 10 brands', '10 อันดับยี่ห้อ')), leaders('m', L('Top 10 models', '10 อันดับรุ่นรถ'))));
    else add(report, el('p', { class: 'note empty-state' }, L('No registrations for these filters', 'ไม่มียอดจดทะเบียนตามตัวกรองนี้')));
    add(report, el('p', { class: 'note' }, L('Source · Department of Land Transport, Thailand · New registrations by registration area', 'ที่มา · กรมการขนส่งทางบก · ยอดจดทะเบียนใหม่ตามพื้นที่จดทะเบียน') + ' · thai-auto-data'));
    destroyCharts('reportTrend');
    document.getElementById('report').replaceChildren(report);
    var options = baseOptions();
    lineLegend(options);
    options.scales.x.ticks.autoSkip = false;
    options.scales.x.ticks.callback = function (value, i, ticks) {
      if (this.chart.width >= 420 || i === 0 || i === ticks.length - 1 || i === Math.floor((ticks.length - 1) / 2)) {
        return this.getLabelForValue(value);
      }
      return '';
    };
    options.scales.y.ticks.callback = kTicks;
    options.plugins.tooltip.callbacks.label = function (c) { return ' ' + c.dataset.label + ': ' + fmt(c.raw) + L(' vehicles', ' คัน'); };
    var series = [timeSeries(currentLabel, totals, css('--s6'), [], true)];
    if (previous.some(Number.isFinite)) series.push(timeSeries(priorLabel, previous, css('--ink'), [6, 4]));
    charts.reportTrend = createChart(chart, { type: 'line', data: { labels: recent.map(function (p) { return monthLabel(p); }), datasets: series }, options: options });
  }

  // Save the same validated route used for sharing, without pinning the UI language.
  var views = document.getElementById('views'), viewInput = views.querySelector('input');
  var viewKey = 'thai-auto-data.views';
  function viewHash(hash) {
    var parts = hash.split('?'), q = new URLSearchParams(parts[1]);
    q.delete('lang');
    return parts[0] + (q.size ? '?' + q : '');
  }
  function showViews(change) {
    var list = document.getElementById('viewList'), status = views.querySelector('[role="status"]');
    try {
      var saved = JSON.parse(localStorage.getItem(viewKey) || '[]').filter(function (v) {
        return v && typeof v.name === 'string' && typeof v.hash === 'string' && v.hash.startsWith('#/');
      });
      if (change) {
        change(saved);
        localStorage.setItem(viewKey, JSON.stringify(saved));
      }
      status.textContent = L('Saved in this browser', 'บันทึกไว้ในเบราว์เซอร์นี้') + ' · ' + saved.length;
      list.replaceChildren();
      saved.forEach(function (v) {
        var open = link(v.hash + (v.hash.includes('?') ? '&' : '?') + 'lang=' + LANG, v.name);
        open.onclick = function () { views.close(); };
        var remove = el('button', { type: 'button', class: 'btn', 'aria-label': L('Delete ', 'ลบ ') + v.name }, L('Delete', 'ลบ'));
        remove.onclick = function () {
          if (confirm(L('Delete this view? ', 'ลบมุมมองนี้หรือไม่ ') + v.name)) showViews(function (items) {
            var pos = items.findIndex(function (item) { return item.hash === v.hash; });
            if (pos >= 0) items.splice(pos, 1);
          });
        };
        add(list, add(el('div', { class: 'controls' }), open, remove));
      });
    } catch (e) {
      status.textContent = L('Browser storage unavailable', 'ไม่สามารถใช้พื้นที่จัดเก็บของเบราว์เซอร์ได้');
    }
  }
  document.getElementById('openViews').onclick = function () {
    var title = document.title.split(' · ')[0];
    if (D.page === 'report') title += ' · ' + monthLabel(analysis.month, true);
    if (D.page === 'periods') title += ' · ' + monthLabel(analysis.a1) + '–' + monthLabel(analysis.a2) + ' / ' + monthLabel(analysis.b1) + '–' + monthLabel(analysis.b2);
    viewInput.value = title.slice(0, 80);
    showViews();
    views.showModal(); viewInput.select();
  };
  views.querySelector('button').onclick = function () { views.close(); };
  views.querySelector('form').onsubmit = function (event) {
    event.preventDefault();
    if (!viewInput.value.trim()) { viewInput.focus(); return; }
    var hash = viewHash(location.hash);
    showViews(function (items) {
      var pos = items.findIndex(function (item) { return item.hash === hash; });
      if (pos >= 0) items.splice(pos, 1);
      items.unshift({ name: viewInput.value.trim(), hash: hash });
    });
  };

  // ---------- page orchestration ----------
  // Which page is showing, and what it renders when the shared filters change.
  var PAGE_RENDER = {
    costs: renderCosts, personal: renderPersonal, quality: renderQuality,
    analytics: renderAnalytics,
    dashboard: renderDashboard,
    finder: renderFinder, ev: renderEV,
    periods: renderPeriods, report: renderReport,
    overview: function () { renderMarketCard(); },
    watchlist: renderWatchlist,
    ranking: function (idx) { renderRankCard(idx); renderHotCard(idx); },
    trends: function (idx) { renderHomeTrends(idx); renderShareAndBump(idx); },
    origin: function (idx) { renderGroupPage(idx, ORIGIN); },
    segments: function (idx) { renderGroupPage(idx, SEGMENT); },
    regions: function (res) { renderRegions(res[0], res[1], res[2]); },
    seasonality: function () { renderSeasonality(); },
    prices: function (idx) { renderPricePage(idx); },
    launches: function (idx) { renderLaunches(idx); },
    powertrain: function (idx) { renderPowertrain(idx); },
    brand: function (idx) { renderDetail(function (root) { renderBrand(root, D.detailArg, idx); }); },
    model: function (idx) { renderDetail(function (root) { renderModel(root, D.detailArg, idx); }); },
    compare: function (idx) { renderDetail(function (root) { renderCompare(root, D.detailArg, idx); }); }
  };
  function renderDetail(fn) {
    var detail = document.getElementById('detail');
    destroyCharts('d-');
    detail.textContent = '';
    fn(detail);
    var t = detail.querySelector('.page-title');
    document.title = (t ? t.textContent : L('Page not found', 'ไม่พบหน้านี้')) + ' · thai-auto-data';
  }
  var NEEDS_AREA = { costs: 1, quality: 1, personal: 1, analytics: 1, dashboard: 1, finder: 1, ev: 1, periods: 1, report: 1, watchlist: 1, ranking: 1, trends: 1, origin: 1, segments: 1, regions: 1, prices: 1, launches: 1, powertrain: 1, brand: 1, model: 1, compare: 1 };
  function showResults(page, show) {
    var selector = '[data-page~="' + page + '"]:not(#geography)' + (['brand', 'model', 'compare'].includes(page) ? ', #detail' : '');
    document.querySelectorAll(selector).forEach(function (section) { section.hidden = !show; });
  }
  var priceRequest, modelRequest, trimRequest, detailRequest;
  function loadPageData(page) {
    var jobs = [];
    if (['brand', 'model', 'compare', 'prices', 'launches', 'finder', 'costs', 'quality'].includes(page)) {
      if (!priceRequest) priceRequest = Promise.all([
        load('data/prices.csv'),
        load('data/price_years.csv').catch(function () { return []; })   // optional
      ]).then(function (res) {
        D.priceRows = res[0];
        D.pricesBy = byModel(res[0]);
        D.modelYears = new Map(res[1].map(function (r) { return [yearKey(r), r.model_year]; }));
      }).catch(function (error) { priceRequest = null; throw error; });
      jobs.push(priceRequest);
    }
    if (page === 'quality' && !D.sources) jobs.push(load('data/sources.csv').then(function (rows) {
      D.sources = Object.fromEntries(rows.map(function (r) { return [r.source_id, r]; }));
    }));
    if (['model', 'compare', 'costs', 'quality'].includes(page) && !D.specsBy) {
      // optional: a missing or broken specs.csv or variant_aliases.csv must not block the page
      if (!trimRequest) trimRequest = Promise.all([
        load('data/specs.csv').catch(function () { D.specsFailed = true; return []; }),
        load('data/variant_aliases.csv').catch(function () { return []; })
      ]).then(function (res) {
        D.specRows = res[0]; D.aliasRows = res[1];
        D.specsBy = byModel(res[0]); D.aliasesBy = byModel(res[1]);
      });
      jobs.push(trimRequest);
    }
    if (['model', 'compare'].includes(page)) {
      // optional: any of these files may be missing
      if (!detailRequest) detailRequest = Promise.all(['vehicle_details', 'model_lifecycle', 'source_review'].map(function (name) {
        return load('data/' + name + '.csv').catch(function () { return []; });
      })).then(function (res) {
        D.detailsBy = byModel(res[0]); D.lifecycleBy = byModel(res[1]); D.reviewsBy = byModel(res[2]);
      });
      jobs.push(detailRequest);
    }
    if (['model', 'compare', 'launches'].includes(page)) {
      if (!modelRequest) modelRequest = load('summaries/model_monthly.csv').then(function (rows) {
        D.modelRows = index(rows, 'model_id');
      }).catch(function (error) { modelRequest = null; throw error; });
      jobs.push(modelRequest);
    }
    return Promise.all(jobs);
  }
  function renderExplorer() {
    closeChart();
    var page = D.page, token = ++A.token;
    var status = document.getElementById('areaState'), message = document.getElementById('areaMessage');
    var retry = document.getElementById('areaRetry');
    var focusRoute = D.focusRoute;
    D.focusRoute = false;
    document.querySelectorAll('.filter-echo').forEach(function (e) { e.textContent = filterText(); });
    syncHash();
    if (!NEEDS_AREA[page] || (page === 'watchlist' && !favorites.size)) {
      status.hidden = true;
      if (PAGE_RENDER[page]) PAGE_RENDER[page]();
      if (page === 'overview') renderInsights(token);
      if (focusRoute) focusPage();
      return;
    }
    if (page === 'regions') {
      renderGeo(selectedMonths(), selCats());
      if (focusRoute) { focusPage(); focusRoute = false; }
    }
    var key = ['costs', 'quality', 'personal'].includes(page) ? 'all' : areaKey(M.area), scope = [page, key, D.detailArg].join('/');
    if (D.renderedScope !== scope) {
      showResults(page, false);
      status.hidden = false;
      message.className = 'status loading';
      message.textContent = L('Loading area data…', 'กำลังโหลดข้อมูลพื้นที่…');
      if (focusRoute || document.activeElement === retry) focusTarget(message);
      retry.hidden = true;
    }
    var request = page === 'regions' ? Promise.all([loadRegionGroups(), loadArea('all'), loadArea(key)]) : loadArea(key);
    Promise.all([request, loadPageData(page)]).then(function (res) {
      if (token !== A.token) return;
      var moveFocus = document.activeElement === message;
      status.hidden = true;
      showResults(page, true);
      PAGE_RENDER[page](res[0]);
      D.renderedScope = scope;
      if (document.activeElement === message || ((moveFocus || focusRoute) && document.activeElement === document.body)) focusPage();
    }).catch(function (error) {
      if (token !== A.token) return;
      showResults(page, false);
      D.renderedScope = null;
      status.hidden = false;
      message.className = 'status error';
      message.textContent = !navigator.onLine
        ? L('Offline. Reconnect to load ', 'ออฟไลน์อยู่ เชื่อมต่ออินเทอร์เน็ตเพื่อโหลดข้อมูล ') + areaLabel(M.area)
        : L('Could not load area data for ', 'โหลดข้อมูลพื้นที่ไม่สำเร็จสำหรับ ') +
        areaLabel(M.area) + L('. Use Retry to try again.', ' กดลองใหม่เพื่อโหลดอีกครั้ง');
      retry.hidden = false;
      console.error(error);
    });
  }
  document.getElementById('areaRetry').onclick = renderExplorer;

  // ---------- analysis pages (all follow the shared filter bar) ----------
  var ORIGIN_GROUPS = [['JP', L('Japan', 'ญี่ปุ่น')], ['CN', L('China', 'จีน')], ['KR', L('South Korea', 'เกาหลีใต้')], ['EU', L('Europe', 'ยุโรป')], ['US', L('United States', 'สหรัฐฯ')], ['OT', L('Other / unknown', 'อื่นๆ / ไม่ระบุ')]];
  var EU = { DE: 1, NL: 1, IT: 1, FR: 1, GB: 1, SE: 1 };
  // body types in data/models.csv; 'other' also holds mixed-body models and units whose model name is not matched
  var SEGMENTS = [['pickup', L('Pickup', 'กระบะ')], ['ppv', L('PPV (pickup-based SUV)', 'PPV')], ['suv', L('SUV / crossover', 'SUV / ครอสโอเวอร์')], ['sedan', L('Sedan', 'ซีดาน')],
    ['hatchback', L('Hatchback', 'แฮทช์แบ็ก')], ['mpv', L('MPV', 'MPV')], ['van', L('Van', 'รถตู้')], ['wagon', L('Wagon / sports', 'สเตชันแวกอน / สปอร์ต')],
    ['other', L('Unclassified / unmatched', 'ไม่ระบุ / ยังไม่จับคู่')]];
  var PRICE_BANDS = [[0, 600000, L('Under ฿600k', 'ต่ำกว่า 6 แสน')], [600000, 800000, L('฿600–800k', '6–8 แสน')], [800000, 1000000, L('฿800k–1M', '8 แสน–1 ล้าน')],
    [1000000, 1500000, L('฿1–1.5M', '1–1.5 ล้าน')], [1500000, 2000000, L('฿1.5–2M', '1.5–2 ล้าน')], [2000000, Infinity, L('฿2M and up', '2 ล้านขึ้นไป')]];
  var budget = { band: 'all', max: null };
  function budgetLimit(value) { return Number.isSafeInteger(value) && value >= 0 ? value : null; }

  function originGroup(brandId) {
    var c = D.brandCountry[brandId] || '';
    if (c === 'JP' || c === 'CN' || c === 'KR' || c === 'US') return c;
    return EU[c] ? 'EU' : 'OT';
  }
  function buckets() {
    var order = [], months = {};
    selectedMonths().forEach(function (p) { var k = bucketKey(p); if (!months[k]) { months[k] = []; order.push(k); } months[k].push(p); });
    return { order: order, months: months, labels: order.map(function (k) { return bucketLabel(k, months[k].length); }) };
  }
  // one line under a row of share tiles saying what the ▲▼ compare with
  function basisNote(box, months, ok) {
    var n = box.nextElementSibling;
    if (!n || !n.classList.contains('basis')) { n = el('p', { class: 'note basis' }); box.parentNode.insertBefore(n, box.nextSibling); }
    n.textContent = ok ? L('▲▼ change in share, in percentage points, vs ', '▲▼ ส่วนแบ่งที่เปลี่ยนไป (จุด) เทียบกับ') + priorText(months, 'noun') : '';
  }
  function heatCell(text, pct, neg) {
    var td = el('td', { class: 'n heat' }, text);
    var shade = tint(css(neg ? '--down' : '--accent'), pct);
    td.style.background = shade.bg;
    td.style.color = shade.fg;
    return td;
  }
  function areaRows(kind, idx, months, cats) { return sumById(idx, kind, months, cats); }
  // A colour mixed into the card background at pct %, with the text colour that reads best on it.
  function tint(hex, pct) {
    function rgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&'); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
    var a = rgb(hex), b = rgb(css('--surface')), f = pct / 100;
    var c = a.map(function (v, i) { return Math.round(v * f + b[i] * (1 - f)); });
    var lin = c.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    var lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    return { bg: 'rgb(' + c.join(',') + ')', fg: lum > 0.179 ? '#0b0b0b' : '#ffffff' };   // the higher-contrast of black and white
  }
  // the seven region groups used on the regions/origin pages: Bangkok, the rest of the central region, and five regions
  function loadRegionGroups() {
    var keys = ['TH-10', 'region-central', 'region-east', 'region-northeast', 'region-north', 'region-west', 'region-south'];
    return Promise.all(keys.map(loadArea)).then(function (r) {
      return { bkk: r[0], central: r[1], east: r[2], northeast: r[3], north: r[4], west: r[5], south: r[6] };
    });
  }
  function renderRegionalChart(box, draw) {
    var token = A.token, sibling = box.nextElementSibling;
    var tools = sibling && sibling.classList.contains('chart-tools') ? sibling : null;
    var status = (tools || box).nextElementSibling;
    if (!status || !status.classList.contains('regional-status')) {
      status = el('div', { class: 'regional-status controls' });
      (tools || box).after(status);
    }
    var retry = el('button', { type: 'button', class: 'btn' }, L('Retry', 'ลองใหม่'));
    var text = el('span', { class: 'status loading', role: 'status' }, L('Loading regional data…', 'กำลังโหลดข้อมูลภูมิภาค…'));
    status.replaceChildren(text);
    box.hidden = true;
    status.hidden = false;
    loadRegionGroups().then(function (groups) {
      if (token !== A.token || !box.isConnected) return;
      box.hidden = false;
      status.hidden = true;
      draw(groups);
    }).catch(function (error) {
      if (token !== A.token || !box.isConnected) return;
      box.hidden = true;
      status.hidden = false;
      text.className = 'status error';
      text.textContent = L('Regional data could not load.', 'โหลดข้อมูลภูมิภาคไม่สำเร็จ');
      retry.onclick = function () {
        focusTarget(status.closest('.card').querySelector('h2, h3'));
        renderRegionalChart(box, draw);
      };
      status.appendChild(retry);
      console.error(error);
    });
  }
  function groupTotals(groups, kind, months, cats) {
    var out = {};
    REGION_GROUPS.forEach(function (g) {
      var s = sumById(groups[g[0]], kind, months, cats);
      if (g[0] === 'central') {   // region-central includes Bangkok; show it without
        var b = sumById(groups.bkk, kind, months, cats);
        Object.keys(b).forEach(function (id) { s[id] = (s[id] || 0) - b[id]; if (!s[id]) delete s[id]; });
      }
      out[g[0]] = s;
    });
    return out;
  }
  function stackedArea(key, canvas, labels, series, opts) {
    canvas.dataset.unit = 'share';
    var marketShare = key === 'share';
    var singlePeriod = marketShare && labels.length === 1;
    if (marketShare) canvas.toggleAttribute('data-single-period', singlePeriod);
    var o = baseOptions();
    var shareAxis = singlePeriod ? 'x' : 'y';
    var scale = o.scales[shareAxis];
    scale.stacked = true; scale.max = 100;
    scale.ticks.callback = function (v) { return v + '%'; };
    if (marketShare) o.plugins.legend.onClick = function () {}; // the displayed segments always add up to the whole market
    if (singlePeriod) {
      o.indexAxis = 'y';
      scale.min = 0;
      o.scales.y.stacked = true;
      o.interaction.axis = 'y';
      o.plugins.segLabels = { digits: 1 };
    }
    else lastTicks(o);
    o.plugins.tooltip.itemSort = function (a, b) { return b.datasetIndex - a.datasetIndex; };
    o.plugins.tooltip.callbacks.label = function (c) { return ' ' + c.dataset.label + ': ' + c.raw.toFixed(1) + '%' + (opts && opts.units ? ' (' + fmt(opts.units[c.datasetIndex][c.dataIndex]) + L(' vehicles)', ' คัน)') : ''); };
    o.elements = { point: { radius: 0, hoverRadius: 4 }, line: { borderWidth: 1 } };
    if (!singlePeriod && (canvas.parentNode.clientWidth || 0) >= 560) {
      var w = Math.max.apply(null, series.map(function (x) { return textWidth(x.label + ' 100%', '11px ' + css('--font')); }));
      o.plugins.areaLabels = { on: true };
      o.layout = { padding: { top: 18, right: Math.min(190, Math.ceil(w) + 26) } };
    }
    if (charts[key]) charts[key].destroy();
    charts[key] = createChart(canvas, {
      type: singlePeriod ? 'bar' : 'line', options: o, plugins: [singlePeriod ? segLabels : areaLabels],
      data: { labels: labels, datasets: series.map(function (s, i) {
        if (singlePeriod) return { label: s.label, data: s.data, backgroundColor: s.color, maxBarThickness: 36 };
        // monotone: smooth without bending past the data
        return { label: s.label, data: s.data, fill: i === 0 ? 'origin' : '-1', backgroundColor: s.color,
          borderColor: css('--surface'), borderDash: [], cubicInterpolationMode: 'monotone' };
      }) }
    });
  }

  // ----- trends page extras: share over time and rank bump chart -----
  function renderShareAndBump(idx) {
    var b = buckets(), cats = selCats();
    var range = sumById(idx, 'b', selectedMonths(), cats);
    var top = sortedIds(range).slice(0, 8);
    var per = b.order.map(function (k) { return sumById(idx, 'b', b.months[k], cats); });
    var tot = per.map(sumValues);
    var series = top.map(function (id, i) {
      return { label: brandLabel(id), color: seriesColor(i), data: per.map(function (o, j) { return tot[j] ? 100 * (o[id] || 0) / tot[j] : null; }) };
    });
    series.push({ label: L('Others', 'อื่นๆ'), color: css('--axis'), data: per.map(function (o, j) {
      var s = 0; top.forEach(function (id) { s += o[id] || 0; }); return tot[j] ? 100 * (tot[j] - s) / tot[j] : null;
    }) });
    var units = top.map(function (id) { return per.map(function (o) { return o[id] || 0; }); });
    units.push(per.map(function (o, j) { var s = 0; top.forEach(function (id) { s += o[id] || 0; }); return tot[j] - s; }));
    stackedArea('share', document.getElementById('shareChart'), b.labels, series, { units: units });

    // ranks of the same 8 brands in each bucket (rank among all brands)
    var ranks = per.map(function (o) { var r = {}; sortedIds(o).forEach(function (id, i) { r[id] = i + 1; }); return r; });
    var o = baseOptions();
    o.scales.y.reverse = true; o.scales.y.min = 1; o.scales.y.max = 12; o.scales.y.beginAtZero = false;
    o.scales.y.ticks.stepSize = 1;
    o.scales.y.ticks.autoSkip = false;
    o.scales.y.ticks.callback = function (v) { return v === 1 || v % 3 === 0 ? '#' + v : null; };
    o.plugins.tooltip.callbacks.label = function (c) { return ' ' + c.dataset.label + L(': rank ', ': อันดับ ') + c.raw; };
    Object.assign(o.plugins.legend.labels, { usePointStyle: true, pointStyle: 'line', pointStyleWidth: 22 });
    o.plugins.legend.labels.generateLabels = function (chart) {
      return Chart.defaults.plugins.legend.labels.generateLabels(chart).map(function (item) {
        return Object.assign(item, { strokeStyle: seriesColor(item.datasetIndex), lineWidth: 2.5,
          lineDash: chart.data.datasets[item.datasetIndex].borderDash });
      });
    };
    // point at a line to bring it forward; the other brands fade
    o.interaction = { mode: 'nearest', intersect: false };
    o.onHover = function (e, els, chart) {
      var hi = els.length ? els[0].datasetIndex : -1;
      if (chart.$hi === hi) return;
      chart.$hi = hi;
      chart.data.datasets.forEach(function (d, i) { d.borderColor = hi < 0 || i === hi ? seriesColor(i) : seriesColor(i) + '33'; d.borderWidth = i === hi ? 3.5 : 2.5; });
      chart.update('none');
    };
    var bumpCanvas = document.getElementById('bumpChart');
    if (withEndLabels(o, bumpCanvas, top.map(brandLabel))) o.plugins.legend.display = false;
    bumpCanvas.dataset.unit = 'rank';
    if (charts.bump) charts.bump.destroy();
    charts.bump = createChart(bumpCanvas, {
      type: 'line', options: o, plugins: [endLabels],
      data: { labels: b.labels, datasets: top.map(function (id, i) {
        var data = ranks.map(function (r) { return r[id] && r[id] <= 12 ? r[id] : null; });
        return { label: brandLabel(id), data: data,
          borderColor: seriesColor(i), backgroundColor: seriesColor(i), borderWidth: 2.5, pointStyle: 'circle',
          pointRadius: function (c) {
            var j = c.dataIndex;
            return data[j] != null && data[j - 1] == null && data[j + 1] == null ? 3 : 0;
          },
          tension: 0, spanGaps: false };
      }) }
    });
  }

  // ----- origin page: parent-company country groups -----
  // Brand origin (brands by parent-company country) and Segments (models by body type) share one page layout:
  // share over time, share tiles, members table and the mix in each region. g.other collects what has no group;
  // for models that includes units whose DLT name is not matched, so shares are always of the whole market.
  var ORIGIN = { key: 'origin', kind: 'b', groups: ORIGIN_GROUPS, groupOf: originGroup, other: 'OT', word: L(' brands', ' ยี่ห้อ'), head: L('Brand', 'ยี่ห้อ'),
    where: function (id, g) { return g === 'EU' || g === 'OT' ? countryName(D.brandCountry[id]) : ''; } };   // the country only where the group name does not say it
  var SEGMENT = { key: 'segment', kind: 'm', groups: SEGMENTS, groupOf: function (id) { var t = (D.modelInfo[id] || {}).body_type; return t === 'sports' ? 'wagon' : t || 'other'; }, other: 'other',
    word: L(' models', ' รุ่น'), head: L('Model', 'รุ่น'), where: function (id) { return brandLabel((D.modelInfo[id] || {}).brand_id); } };
  function groupColor(i) { return i < 8 ? seriesColor(i) : css('--hatch'); }   // 8 series colours; a 9th group (Unclassified) is grey
  function renderGroupPage(idx, g) {
    var b = buckets(), cats = selCats(), months = selectedMonths();
    function byGroup(s, total) {
      var o = {}, sum = 0;
      g.groups.forEach(function (x) { o[x[0]] = 0; });
      Object.keys(s).forEach(function (id) { o[g.groupOf(id)] += s[id]; sum += s[id]; });
      if (total !== undefined) o[g.other] += Math.max(0, total - sum);
      return o;
    }
    function sums(group, ms) { return [sumById(group, g.kind, ms, cats), g.kind === 'm' ? sumValues(sumById(group, 'b', ms, cats)) : undefined]; }
    var per = b.order.map(function (k) { var x = sums(idx, b.months[k]); return byGroup(x[0], x[1]); });
    var tot = per.map(sumValues);
    stackedArea(g.key, document.getElementById(g.key + 'Chart'), b.labels, g.groups.map(function (x, i) {
      return { label: x[1], color: groupColor(i), data: per.map(function (o, j) { return tot[j] ? 100 * o[x[0]] / tot[j] : 0; }) };
    }), { units: g.groups.map(function (x) { return per.map(function (o) { return o[x[0]]; }); }) });

    // stats: share in the selected range, and change vs the same period last year
    var pm = priorMonths(months), prevOk = priorOk(months);
    var rx = sums(idx, months), px = prevOk ? sums(idx, pm) : [{}, 0];
    var range = rx[0], prev = px[0];
    var cur = byGroup(range, rx[1]), was = byGroup(prev, px[1]), ct = sumValues(cur), pt = sumValues(was);
    var box = document.getElementById(g.key + 'Stats');
    box.textContent = '';
    g.groups.forEach(function (x, i) {
      var share = ct ? 100 * cur[x[0]] / ct : 0, pshare = pt ? 100 * was[x[0]] / pt : null;
      var d = (pshare === null ? '' : ptsText(share - pshare) + ' · ') + fmt(cur[x[0]]) + L(' vehicles', ' คัน');
      var st = add(el('div', { class: 'stat' }), el('span', { class: 'label' }, x[1]), el('span', { class: 'value' }, share.toFixed(1) + '%'),
        el('span', { class: 'detail ' + (pshare === null ? '' : ptsClass(share - pshare)) }, d));
      st.style.borderLeftColor = groupColor(i);
      box.appendChild(st);
    });
    basisNote(box, months, prevOk);

    // members of each group, as a table: a total row per group, then its members, biggest first
    var list = document.getElementById(g.key + 'Members');
    list.textContent = '';
    function pct(v) { return v > 0 && v < 0.01 ? '<0.01%' : v.toFixed(v < 1 ? 2 : 1) + '%'; }
    function change(now, before) { return pctCell(prevOk && before ? (100 * (now - before) / before).toFixed(2) : ''); }
    var rows = [];
    g.groups.forEach(function (x, i) {
      var ids = sortedIds(range).filter(function (id) { return g.groupOf(id) === x[0]; });
      if (!ids.length && !cur[x[0]]) return;
      var gu = cur[x[0]], dot = el('i', { class: 'dot' });
      dot.style.background = groupColor(i);
      var head = add(el('tr', { class: 'origin-group' }), add(el('td'), dot, document.createTextNode(x[1] + ' · ' + ids.length + g.word)),
        el('td', { class: 'n' }, fmt(gu)), el('td', { class: 'n' }, pct(ct ? 100 * gu / ct : 0)), el('td', { class: 'n' }, '100%'), change(gu, was[x[0]]));
      head.style.boxShadow = 'inset 3px 0 0 ' + groupColor(i);
      rows.push(head);
      ids.forEach(function (id) {
        var where = g.where(id, x[0]);
        rows.push(add(el('tr'), add(el('td', { class: 'name' }), link(hrefFor(g.kind, id), nameFor(g.kind, id)), where ? el('span', { class: 'country' }, where) : null),
          el('td', { class: 'n' }, fmt(range[id])), el('td', { class: 'n' }, pct(100 * range[id] / ct)), el('td', { class: 'n' }, pct(gu ? 100 * range[id] / gu : 0)),
          change(range[id], prev[id])));
      });
    });
    list.appendChild(table([[g.head], [L('Vehicles', 'คัน'), 1], [L('Market share', 'ส่วนแบ่งตลาด'), 1],
      [L('Share of group', 'สัดส่วนในกลุ่ม'), 1], [priorText(months, 'short'), 1]], rows));

    // by region (100% bars), always all regions
    renderRegionalChart(document.getElementById(g.key + 'RegionChart').parentNode, function (groups) {
      var gt = groupTotals(groups, g.kind, months, cats), bt = g.kind === 'm' ? groupTotals(groups, 'b', months, cats) : null;
      var mix = REGION_GROUPS.map(function (r) { return byGroup(gt[r[0]], bt ? sumValues(bt[r[0]]) : undefined); });
      var regTot = mix.map(sumValues);
      var o = baseOptions();
      o.indexAxis = 'y';
      o.scales.x.stacked = true; o.scales.y.stacked = true; o.scales.x.max = 100;
      o.scales.x.ticks.callback = function (v) { return v + '%'; };
      o.scales.y.grid = { display: false };
      o.interaction = { mode: 'index', intersect: false, axis: 'y' };
      o.plugins.tooltip.callbacks.label = function (c) { return ' ' + c.dataset.label + ': ' + c.raw.toFixed(1) + '%'; };
      document.getElementById(g.key + 'RegionChart').dataset.unit = 'share';
      if (charts[g.key + 'Region']) charts[g.key + 'Region'].destroy();
      charts[g.key + 'Region'] = createChart(document.getElementById(g.key + 'RegionChart'), {
        type: 'bar', options: o, plugins: [segLabels],
        data: { labels: REGION_GROUPS.map(function (r) { return r[1]; }), datasets: g.groups.map(function (x, i) {
          return { label: x[1], backgroundColor: groupColor(i), borderColor: css('--surface'), borderWidth: { right: 1 }, borderSkipped: false, barPercentage: 0.75,
            data: mix.map(function (m, j) { return regTot[j] ? 100 * m[x[0]] / regTot[j] : 0; }) };
        }) }
      });
    });
  }

  // ----- regions page: brand x region heatmap -----
  var RG = { mode: 'share', kind: 'b', shade: 'col' };
  function renderRegions(groups, all, local) {
    var months = selectedMonths(), cats = selCats(), kind = RG.kind;
    document.getElementById('compareAreas').href = '#/analytics' + filterQuery() + '&view=areas&kind=' + kind;
    var selected = document.getElementById('regionLocal');
    selected.hidden = M.area === 'all';
    if (!selected.hidden) {
      var counts = sumById(local, 'b', months, cats);
      var rows = sortedIds(counts).slice(0, 10).map(function (id) {
        return add(el('tr'), add(el('td'), link(hrefFor('b', id), brandLabel(id))), el('td', { class: 'n' }, fmt(counts[id])));
      });
      document.getElementById('regionLocalTable').replaceChildren(rows.length
        ? table([[L('Brand', 'ยี่ห้อ')], [L('Registrations (vehicles)', 'ยอดจดทะเบียน (คัน)'), 1]], rows)
        : el('p', { class: 'note empty-state' }, L('No registrations in this area for the selected filters.', 'ไม่พบยอดจดทะเบียนในพื้นที่ตามตัวกรองที่เลือก')));
    }
    var gt = groupTotals(groups, kind, months, cats), bt = groupTotals(groups, 'b', months, cats);
    var nat = sumById(all, kind, months, cats), natTot = sumValues(sumById(all, 'b', months, cats));
    var regTot = {};
    REGION_GROUPS.forEach(function (r) { regTot[r[0]] = sumValues(bt[r[0]]); });
    var top = sortedIds(nat).slice(0, 20);
    // each region column has its own colour; in share mode the shade compares within the column (who leads the region)
    // or within the row (where each brand or model is strongest)
    var share = function (r, id) { return regTot[r] ? 100 * (gt[r][id] || 0) / regTot[r] : 0; };
    var colMax = {};
    REGION_GROUPS.forEach(function (r) { colMax[r[0]] = Math.max.apply(null, top.map(function (id) { return share(r[0], id); })); });
    document.getElementById('regionShade').hidden = RG.mode !== 'share';
    var head = [[kind === 'b' ? L('Brand', 'ยี่ห้อ') : L('Model', 'รุ่น')], [L('Whole country', 'ทั้งประเทศ'), 1]].concat(REGION_GROUPS.map(function (r) { return [r[1].replace(L(' (excl. Bangkok)', ' (ไม่รวมกรุงเทพฯ)'), '*'), 1]; }));
    var trs = top.map(function (id) {
      var natShare = 100 * nat[id] / natTot, tr = el('tr');
      var rowMax = Math.max.apply(null, REGION_GROUPS.map(function (r) { return regTot[r[0]] ? (gt[r[0]][id] || 0) / regTot[r[0]] : 0; })) * 100;
      add(tr, add(el('td', { class: 'name' }), link(hrefFor(kind, id), nameFor(kind, id))), el('td', { class: 'n' }, natShare.toFixed(1) + '%'));
      REGION_GROUPS.forEach(function (r) {
        var v = share(r[0], id), td;
        if (RG.mode === 'share') {
          var max = RG.shade === 'col' ? colMax[r[0]] : rowMax, c = tint(css(HUE[r[0]]), max && v ? 10 + 70 * Math.sqrt(v / max) : 0);   // square root: one dominant brand would leave the rest pale
          td = el('td', { class: 'n heat' }, v.toFixed(1) + '%');
          td.style.background = c.bg; td.style.color = c.fg;
        } else {
          var ix = natShare ? 100 * v / natShare : 0, dev = ix - 100;
          var shade = tint(css(dev < 0 ? '--down' : '--r-east'), Math.min(80, Math.abs(dev) * 0.9));
          td = el('td', { class: 'n heat' }, String(Math.round(ix)));
          td.style.background = shade.bg; td.style.color = shade.fg;
        }
        td.title = nameFor(kind, id) + L(' in ', ' ใน') + r[1] + ': ' + fmt(gt[r[0]][id] || 0) + L(' vehicles · ', ' คัน · ') + v.toFixed(2) + '%';
        tr.appendChild(td);
      });
      return tr;
    });
    var box = document.getElementById('regionHeat');
    box.textContent = '';
    var t = table(head, trs); t.classList.add('heatmap');
    Array.prototype.slice.call(t.querySelectorAll('thead th'), 2).forEach(function (th, j) {
      th.style.boxShadow = 'inset 0 3px 0 ' + css(HUE[REGION_GROUPS[j][0]]);
    });
    box.appendChild(t);
    var what = kind === 'b' ? L('brand', 'ยี่ห้อ') : L('model', 'รุ่น');
    document.getElementById('regionHeatNote').textContent = RG.mode === 'share'
      ? L('Each value is the share of the ', 'ตัวเลขคือส่วนแบ่งของแต่ละ') + what + L(' in that region; each region has its own colour · ', 'ในภาคนั้น แต่ละภาคมีสีของตัวเอง · ') +
        (RG.shade === 'col'
          ? L('shades compare within a column: the darkest cell is the ', 'สีเทียบภายในคอลัมน์: สีเข้มสุดคือ') + what + L(' with the highest share in that region', 'ที่มีส่วนแบ่งสูงสุดในภาคนั้น')
          : L('shades compare within a row: the darkest cell is the region where the ', 'สีเทียบภายในแถว: สีเข้มสุดคือภาคที่') + what + L(' has its highest share', 'นั้นมีส่วนแบ่งสูงสุด')) +
        L(' · * Central excludes Bangkok · sorted by national registrations', ' · * ภาคกลางไม่รวมกรุงเทพฯ · เรียงตามยอดทั้งประเทศ')
      : L('Index = share in the region ÷ national share × 100 · above 100 (blue) = stronger than the national average · below 100 (red) = weaker · * Central excludes Bangkok', 'ดัชนี = ส่วนแบ่งในภาค ÷ ส่วนแบ่งทั้งประเทศ × 100 · มากกว่า 100 (สีน้ำเงิน) = แข็งกว่าค่าเฉลี่ยประเทศ · น้อยกว่า 100 (สีแดง) = อ่อนกว่า · * ภาคกลางไม่รวมกรุงเทพฯ');
  }

  // ----- seasonality page: year x month heatmap and one line per year -----
  var SE = { mode: 'units' };
  function renderSeasonality() {
    var isos = areaProvinces(M.area), cats = selCats(), years = {}, prov = provPeriod(), all = okPeriods().concat(prov || []);   // every year; types and area follow the filters
    all.forEach(function (p) {
      var y = p.slice(0, 4), v = 0;
      cats.forEach(function (c) { v += unitsFor(p, isos, c); });
      (years[y] = years[y] || {})[+p.slice(5, 7)] = v;
    });
    var ys = Object.keys(years).sort(), max = 0, min = Infinity;
    ys.forEach(function (y) { Object.keys(years[y]).forEach(function (m) { max = Math.max(max, years[y][m]); min = Math.min(min, years[y][m]); }); });
    var trs = ys.map(function (y) {
      var row = years[y], vals = Object.keys(row).map(function (m) { return row[m]; }), avg = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
      var tr = el('tr');
      tr.appendChild(el('th', { scope: 'row' }, String(yearOf(+y))));
      for (var m = 1; m <= 12; m++) {
        if (row[m] === undefined) { tr.appendChild(el('td', { class: 'n na' }, '—')); continue; }
        var isProv = y + '-' + (m < 10 ? '0' : '') + m === prov;
        var ratio = avg ? 100 * row[m] / avg : null;
        var td = SE.mode === 'units' ? heatCell(fmt(row[m]), 8 + 72 * (row[m] - min) / ((max - min) || 1))
          : ratio === null ? el('td', { class: 'n na' }, '—') : heatCell(String(Math.round(ratio)), Math.min(80, Math.abs(ratio - 100) * 1.2), ratio < 100);
        if (isProv) td.appendChild(document.createTextNode('*'));
        tr.appendChild(td);
      }
      tr.appendChild(el('td', { class: 'n' }, fmt(vals.reduce(function (a, b) { return a + b; }, 0)) + (vals.length < 12 ? ' (' + vals.length + L(' mo)', ' ด.)') : '')));
      return tr;
    });
    var box = document.getElementById('seasonHeat');
    box.textContent = '';
    var t = table([[L('Year', 'ปี')]].concat(TH_MONTHS.map(function (m) { return [m, 1]; })).concat([[L('Total', 'รวม'), 1]]), trs);
    t.classList.add('heatmap');
    box.appendChild(t);
    if (prov) box.appendChild(el('p', { class: 'note' }, '* ' + monthLabel(prov, true) + L(': national total only (RY1–RY3), brand and model data pending; the dashed line segment is the same month', ': ยอดรวมทั้งประเทศเท่านั้น (ร.ย.1–3) รอข้อมูลยี่ห้อและรุ่น เส้นประในกราฟคือเดือนเดียวกัน')));

    var o = baseOptions();
    o.scales.y.ticks.callback = kTicks;
    o.plugins.tooltip.callbacks.label = function (c) { return ' ' + c.dataset.label + ': ' + (c.raw === null ? L('No data', 'ไม่มีข้อมูล') : fmt(c.raw) + L(' vehicles', ' คัน')); };
    if (charts.season) charts.season.destroy();
    var recent = ys.slice(-6), seasonCanvas = document.getElementById('seasonChart');
    Object.assign(seasonCanvas.dataset, { dimension: 'month', exportFrom: all.find(function (p) { return p.startsWith(recent[0]); }),
      exportTo: all[all.length - 1], exportNote: prov ? L('Latest month provisional, national totals only', 'เดือนล่าสุดเป็นยอดรวมเบื้องต้นทั่วประเทศ') : '' });
    var olderYears = ['--s3', '--s7', '--s5', '--s6', '--s1'];   // the latest year is the accent, so no orange here
    function yearColor(i) { return css(i === recent.length - 1 ? '--accent' : olderYears[i]); }
    lineLegend(o);
    if (withEndLabels(o, seasonCanvas, recent.map(function (y) { return String(yearOf(+y)); }))) o.plugins.legend.display = false;
    charts.season = createChart(seasonCanvas, {
      type: 'line', options: o, plugins: [endLabels],
      data: { labels: TH_MONTHS, datasets: recent.map(function (y, i) {
        var last = i === recent.length - 1;
        var data = TH_MONTHS.map(function (m, j) { return years[y][j + 1] === undefined ? null : years[y][j + 1]; });
        return { label: String(yearOf(+y)), data: data,
          borderColor: yearColor(i), backgroundColor: yearColor(i), borderWidth: last ? 3 : 1.75, pointRadius: lonePoint(data), tension: 0, spanGaps: false,
          segment: { borderDash: function (c) { return prov && last && c.p1DataIndex === +prov.slice(5, 7) - 1 ? [5, 4] : undefined; } } };   // dashed into the national-total-only month
      }) }
    });
  }

  // ----- prices page: registrations by starting-price band, and price vs units -----
  // Use the same verified starting prices as the price distribution.
  var finder;
  function verifiedRanges() {
    if (!D.verifiedRanges) D.verifiedRanges = Object.fromEntries(Object.keys(D.pricesBy).map(function (id) {
      return [id, priceRange(id, true)];
    }).filter(function (entry) { return entry[1]; }));
    return D.verifiedRanges;
  }
  function bodyName(type) {
    if (type === 'wagon') return L('Wagon', 'สเตชันแวกอน');
    var group = SEGMENTS.find(function (s) { return s[0] === type; });
    return group ? group[1] : type === 'sports' ? L('Sports car', 'รถสปอร์ต') : L('Unknown', 'ไม่ระบุ');
  }
  function finderQuery(q) {
    function amount(key) {
      var v = q.get(key);
      return v && budgetLimit(+v) !== null ? String(+v) : '';
    }
    var min = amount('min'), max = amount('max');
    if (min && max && +min > +max) [min, max] = [max, min];
    return { min: min, max: max, make: Object.hasOwn(D.brandName, q.get('make')) ? q.get('make') : '',
      body: Object.values(D.modelInfo).some(function (m) { return m.body_type === q.get('body'); }) ? q.get('body') : '',
      use: Object.hasOwn(driving, q.get('use')) ? q.get('use') : '',
      order: ['price', 'popular'].includes(q.get('order')) ? q.get('order') : '' };
  }
  function rivals(ids) {
    var id = ids[0], ranges = verifiedRanges(), model = D.modelInfo[id];
    if (!model || !model.body_type || !ranges[id]) return [];
    var base = ranges[id][0];
    function gap(k) { return Math.abs(ranges[k][0] - base); }
    return Object.keys(ranges).filter(function (k) {
      var other = D.modelInfo[k];
      return other && other.body_type === model.body_type && other.brand_id !== model.brand_id &&
        !ids.includes(k) && gap(k) <= base * 0.2;
    }).sort(function (a, b) { return gap(a) - gap(b) || a.localeCompare(b); }).slice(0, MAX_COMPARE - ids.length);
  }
  function showRivals(root, ids) {
    var matches = rivals(ids), ranges = verifiedRanges();
    if (!matches.length) return;
    var box = card(L('Compare competitors', 'เปรียบเทียบคู่แข่ง'), '', modelName(ids[0]) + ' · ' + baht(ranges[ids[0]][0]) +
      L(' · Other brands with the same body type and verified starting price within ±20%', ' · ต่างยี่ห้อ ตัวถังประเภทเดียวกัน ราคาเริ่มต้นที่ยืนยันแล้วต่างกันไม่เกิน 20%'));
    var list = el('div', { class: 'rival-list' });
    matches.forEach(function (id) {
      var a = link(compareHref('m', ids.concat(id)), '', 'rival');
      add(list, add(a, el('strong', {}, modelName(id)), el('span', {}, baht(ranges[id][0]) + ' →')));
    });
    add(root, add(box, list, matches.length > 1 && link(compareHref('m', ids.concat(matches)), L('Compare all', 'เปรียบเทียบทั้งหมด'), 'btn discover-action')));
  }
  // Buying tools use editable scenarios, independent of registration filters.
  var costModel, scenario = {};
  function amountField(parent, state, key, label, initial, max, min, step) {
    var input = el('input', { type: 'number', name: key, min: min || 0, max: max || 100000000,
      step: step || 'any', required: '', inputmode: step === 1 ? 'numeric' : 'decimal' });
    input.value = state[key] === undefined ? initial : state[key];
    input.oninput = function () { state[key] = input.value; };
    add(parent, add(el('label', { class: 'field' }, label), input));
    return input;
  }
  function money(n) { return baht(Math.round(n)); }
  function ownershipFields(parent, state, keys) {
    var fields = {
      down: [L('Down payment (%)', 'เงินดาวน์ (%)'), 100],
      rate: [L('Annual interest (%)', 'ดอกเบี้ยต่อปี (%)'), 100],
      term: [L('Months', 'จำนวนงวด (เดือน)'), 120, 1, 1],
      km: [L('Distance (km/year)', 'ระยะทาง (กม./ปี)'), 1000000],
      fixed: [L('Insurance, tax & service (฿/year)', 'ประกัน ภาษี บำรุงรักษา (บาท/ปี)')],
      resale5: [L('Resale at year 5 (%)', 'ราคาขายต่อปีที่ 5 (%)'), 100],
      kwh: [L('Electricity (kWh/100 km)', 'การใช้ไฟ (kWh/100 กม.)'), 1000, .01],
      tariff: [L('Electricity (฿/kWh)', 'ค่าไฟ (บาท/kWh)'), 1000],
      eff: [L('Fuel economy (km/L)', 'อัตราสิ้นเปลือง (กม./ลิตร)'), 1000, .1],
      fuel: [L('Fuel (฿/L)', 'น้ำมัน (บาท/ลิตร)'), 1000],
      energy: [L('Energy (฿/km)', 'พลังงาน (บาท/กม.)'), 10000],
      fallback: [L('Fallback energy (฿/km)', 'ค่าพลังงานเมื่อใช้ค่าเฉลี่ย (บาท/กม.)'), 10000]
    };
    keys.forEach(function (key) {
      var [label, max, min, step] = fields[key];
      var name = key === 'fallback' ? 'energy' : key;
      amountField(parent, state, name, label, CarCosts.defaults[name], max, min, step);
    });
  }
  function interestField(parent, state, calculate) {
    var method = el('select', { name: 'method' });
    method.add(new Option(L('Flat rate', 'เงินต้นคงที่'), 'flat'));
    method.add(new Option(L('Reducing balance', 'ลดต้นลดดอก'), 'reducing'));
    method.value = state.method || CarCosts.defaults.method;
    method.onchange = function () { state.method = method.value; calculate(); };
    add(parent, add(el('label', { class: 'field' }, L('Interest method', 'วิธีคิดดอกเบี้ย')), method));
    return method;
  }
  function renderCosts() {
    var root = document.getElementById('costs');
    var loan = card(L('Car loan', 'คำนวณสินเชื่อรถยนต์'), '', L('Illustrative inputs only. Excludes taxes and fees. Select a model and trim with a verified price, or enter your own.',
      'ตัวเลขตั้งต้นเป็นตัวอย่าง ไม่รวมภาษีและค่าธรรมเนียม เลือกรุ่นและรุ่นย่อยที่มีราคายืนยันแล้ว หรือระบุราคาเอง'));
    var form = el('form', { class: 'scenario' });
    form.onsubmit = function (e) { e.preventDefault(); };
    // a range can hold a superseded verified price, so list only models with a verified trim
    var catalog = Object.keys(verifiedRanges()).filter(function (id) { return verifiedTrims(id).length; });
    var choose = el('select', { id: 'costCar' });
    choose.add(new Option(L('Enter a price', 'กำหนดราคาเอง'), ''));
    catalog.sort(function (a,b) { return modelName(a).localeCompare(modelName(b)); }).forEach(function (id) {
      choose.add(new Option(modelName(id), id));
    });
    if (!catalog.includes(costModel)) costModel = '';
    choose.value = costModel;
    var price = amountField(form, scenario, 'price', L('Car price (฿)', 'ราคารถ (บาท)'), 800000, null, 1);
    var trim = el('select', { id: 'costTrim' }), trimField = add(el('label', { class: 'field' }, L('Trim (verified price)', 'รุ่นย่อย (ราคายืนยันแล้ว)')), trim);
    var trimNote = el('p', { class: 'note', role: 'status' });
    // the chosen trim if its price is verified, else the cheapest verified one
    function useCar() {
      var list = costModel ? verifiedTrims(costModel) : [], wanted = costModel && TRIM[costModel];
      var chosen = list.find(function (o) { return o.variant === wanted; }) || list[0];
      trim.replaceChildren(...list.map(function (o) { return new Option(o.variant + ' · ' + baht(o.price.price_thb) + dated(o.price), o.variant); }));
      if (chosen) trim.value = chosen.variant;
      trimField.hidden = !chosen;
      trimNote.textContent = chosen && wanted && chosen.variant !== wanted
        ? wanted + L(' has no verified price here. Using ', ' ไม่มีราคายืนยัน จึงใช้ราคาของ ') + chosen.variant : '';
      if (chosen) price.value = chosen.price.price_thb;
    }
    form.prepend(add(el('label', { class: 'field' }, L('Model', 'รุ่นรถ')), choose), trimField);
    useCar();
    choose.onchange = function () {
      costModel = choose.value;
      useCar();
      if (!costModel) price.value = scenario.price || 800000;
      syncHash(); calculate();
    };
    trim.onchange = function () { TRIM[costModel] = trim.value; useCar(); syncHash(); calculate(); };
    price.addEventListener('input', function () { choose.value = costModel = ''; useCar(); syncHash(); });
    ownershipFields(form, scenario, ['down', 'rate', 'term']);
    var method = interestField(form, scenario, calculate);
    var payments = el('div', { class: 'tiles', 'aria-live': 'polite' });
    add(loan, form, trimNote, payments);
    var own = card(L('Ownership cost', 'ต้นทุนการถือครอง'), '', L('Purchase price less resale value, plus full contract interest, energy and annual expenses. Assumes the full loan is paid even if you sell early.',
      'ราคารถหักราคาขายต่อ บวกดอกเบี้ยเต็มสัญญา ค่าพลังงาน และค่าใช้จ่ายรายปี แม้ขายก่อนหมดสัญญาก็รวมดอกเบี้ยเต็มจำนวน'));
    var inputs = el('div', { class: 'scenario' });
    ownershipFields(inputs, scenario, ['km', 'fixed', 'energy']);
    [3, 5, 7].forEach(function (years, i) {
      amountField(inputs, scenario, 'resale' + years, L('Resale at year ', 'ราคาขายต่อปีที่ ') + years + ' (%)', [65, CarCosts.defaults.resale5, 35][i], 100);
    });
    var costs = el('div', { class: 'tiles', 'aria-live': 'polite' });
    add(own, inputs, costs);
    var power = card(L('EV vs ICE', 'รถไฟฟ้าเทียบรถน้ำมัน'), '', L('Uses annual distance above. Payback covers the purchase premium from energy savings alone.',
      'ใช้ระยะทางต่อปีจากด้านบน คิดเวลาคืนส่วนต่างราคารถจากค่าพลังงานที่ประหยัดได้เท่านั้น'));
    var rates = el('div', { class: 'scenario' });
    amountField(rates, scenario, 'ev', L('EV price (฿)', 'ราคารถไฟฟ้า (บาท)'), 900000, null, 1);
    ownershipFields(rates, scenario, ['kwh', 'tariff']);
    amountField(rates, scenario, 'ice', L('ICE price (฿)', 'ราคารถน้ำมัน (บาท)'), 800000, null, 1);
    ownershipFields(rates, scenario, ['eff', 'fuel']);
    var savings = el('div', { class: 'tiles', 'aria-live': 'polite' });
    add(power, rates, savings);
    root.replaceChildren(loan, own, power);
    function calculate() {
      var v = {}, invalid = L('Check the highlighted fields.', 'ตรวจสอบช่องที่ระบุค่าไม่ถูกต้อง');
      root.querySelectorAll('input').forEach(function (input) { v[input.name] = input.valueAsNumber; });
      function ready(box, error) {
        if (!error) return true;
        box.replaceChildren(el('p', { class: 'note empty-state' }, invalid));
        return false;
      }
      if (ready(payments, form.querySelector(':invalid'))) {
        var plan = CarCosts.loan(v.price, v.down, v.rate, v.term, method.value === 'reducing');
        payments.replaceChildren(tile(L('Per month', 'ค่างวดต่อเดือน'), money(plan.monthly), v.term + L(' payments', ' งวด')),
          tile(L('Down payment', 'เงินดาวน์'), money(plan.down), L('Financed ', 'ยอดจัด ') + money(plan.principal)),
          tile(L('Interest', 'ดอกเบี้ยรวม'), money(plan.interest)), tile(L('Total incl. down payment', 'ยอดชำระรวมเงินดาวน์'), money(plan.total)));
      }
      if (ready(costs, !plan || inputs.querySelector(':invalid'))) {
        costs.replaceChildren(...[3, 5, 7].map(function (y) {
          var total = CarCosts.ownership(v.price, plan.interest, y, v.km, v.energy, v.fixed, v['resale' + y]);
          return tile(y + L(' years', ' ปี'), money(total), money(total / (12 * y)) + L('/month', '/เดือน'));
        }));
      }
      if (ready(savings, inputs.querySelector('[name=km]:invalid') || rates.querySelector(':invalid'))) {
        var r = CarCosts.energy(v.km, v.kwh, v.tariff, v.eff, v.fuel, v.ev, v.ice);
        savings.replaceChildren(tile(L('Electricity/year', 'ค่าไฟ/ปี'), money(r.ev)), tile(L('Fuel/year', 'ค่าน้ำมัน/ปี'), money(r.ice)),
          tile(L('Savings/year', 'ประหยัด/ปี'), money(r.saving)),
          tile(L('Payback', 'คืนส่วนต่าง'), r.years === null ? L('No payback', 'ไม่คืนทุน') : r.years === 0 ? L('No premium', 'ไม่มีส่วนต่างเพิ่ม') : r.years.toFixed(1) + L(' years', ' ปี')));
      }
    }
    root.oninput = calculate;
    calculate();
  }

  function popularity(idx, months, cats, counts) {
    var end = months[months.length - 1], recent = [end, shiftMonth(end, -1), shiftMonth(end, -2)];
    var base = recent.map(function (p) { return shiftMonth(p, -3); });
    var valid = recent.concat(base).every(function (p) { return D.okSet[p]; });
    var now = sumById(idx, 'm', recent, cats), prev = sumById(idx, 'm', base, cats);
    var peak = Math.max(1, ...Object.values(counts));
    return function (id) {
      if (!counts[id]) return 0;
      var a = now[id] || 0, b = prev[id] || 0;
      var momentum = valid && a + b ? a / (a + b) : .5;
      return Math.round(70 * Math.sqrt(counts[id] / peak) + 30 * momentum);
    };
  }
  function scoreInfo() {
    return add(el('details'), el('summary', {}, L('How popularity is scored', 'วิธีคิดคะแนนความนิยม')),
      el('p', { class: 'note' }, L('70 × √(vehicles / leading model vehicles) in the selection + 30 × last 3 months / last 6 months through the selected end month. Missing history or zero six-month volume gives 15 trend points. Zero selected vehicles scores 0. This measures registrations, not quality.',
        '70 × รากที่สองของ (ยอดรุ่นนี้ ÷ ยอดรุ่นอันดับหนึ่ง) ตามตัวกรอง บวก 30 × ยอด 3 เดือนล่าสุด ÷ ยอด 6 เดือนล่าสุดถึงเดือนสิ้นสุดที่เลือก ประวัติไม่ครบหรือยอด 6 เดือนเป็นศูนย์ให้ส่วนแนวโน้ม 15 คะแนน หากยอดช่วงที่เลือกเป็นศูนย์ให้ 0 คะแนน คะแนนสะท้อนยอดจดทะเบียน ไม่ได้วัดคุณภาพรถ')));
  }

  var driving = {
    city: [L('Urban driving', 'ขับในเมือง'), ['hatchback', 'sedan']],
    family: [L('Family travel', 'เดินทางกับครอบครัว'), ['mpv', 'suv', 'ppv', 'wagon']],
    haul: [L('Hauling cargo', 'บรรทุกของ'), ['pickup', 'van']]
  };

  var ownershipComparison = { key: '', open: false, slots: [], assumptions: {} };
  function updateOwnershipScrollHint() {
    var hint = document.getElementById('ownershipScrollHint');
    if (!hint) return;
    var wrap = hint.nextElementSibling;
    hint.hidden = wrap.scrollWidth <= wrap.clientWidth;
  }
  new ResizeObserver(updateOwnershipScrollHint).observe(document.getElementById('detail'));

  function readOwnershipView(value) {
    if (!value || value.length > 4096) return null;
    var view;
    try { view = JSON.parse(value); } catch (e) { return null; }
    if (!Array.isArray(view?.slots) || view.slots.length < 2 || view.slots.length > 3 ||
        !view.slots.every(function (slot) {
          return Array.isArray(slot) && slot.length === 2 && typeof slot[0] === 'string' &&
            (slot[1] === null || typeof slot[1] === 'string');
        })) return null;
    var assumptions = {};
    Object.keys(CarCosts.defaults).forEach(function (key) {
      var input = view.assumptions?.[key];
      if (key === 'method' ? ['flat', 'reducing'].includes(input) : Number.isFinite(input)) assumptions[key] = input;
    });
    return { slots: view.slots, assumptions: assumptions };
  }

  function ownershipShareUrl(url) {
    var panel = document.querySelector('#ownershipCompare[open]');
    if (!panel) return url;
    var invalid = panel.querySelector('input:invalid');
    if (invalid) {
      invalid.closest('details').open = true;
      invalid.reportValidity();
      return null;
    }
    var assumptions = { method: panel.querySelector('[name=method]').value };
    panel.querySelectorAll('.scenario input').forEach(function (input) { assumptions[input.name] = input.valueAsNumber; });
    var slots = ownershipComparison.slots.map(function (slot) { return [slot.model, slot.trim ?? null]; });
    var linkUrl = new URL(url), [path, search] = linkUrl.hash.split('?');
    var params = new URLSearchParams(search);
    params.set('ownership', JSON.stringify({ slots: slots, assumptions: assumptions }));
    linkUrl.hash = path + '?' + params;
    return linkUrl.href;
  }

  function renderOwnershipCompare(ids) {
    var state = ownershipComparison, key = ids.join(',');
    var options = new Map(ids.map(function (id) { return [id, trims(id)]; }));
    var changed = state.key !== key;
    if (changed) {
      state.key = key;
      state.open = false;
      state.slots = [0, 1].concat(ids.length === 3 ? [2] : []).map(function (i) {
        return { model: ids[i] || '' };
      });
    }
    var shared = D.sharedOwnership;
    var restoring = shared && (changed || state.shared !== shared);
    if (restoring) {
      state.shared = shared;
      state.slots = shared.slots.map(function ([id, trim]) {
        return options.has(id) ? { model: id, trim: trim } : { model: '', trim: null };
      });
      state.assumptions = { ...shared.assumptions };
    }
    var section = el('details', { id: 'ownershipCompare' });
    section.open = state.open || D.openOwnership;
    section.ontoggle = function () {
      if (!section.isConnected) return;
      state.open = section.open;
      resetShareLink();
      if (section.open && !picks.childElementCount) renderPicks();
      if (!section.open && D.openOwnership) {
        D.openOwnership = false;
        D.sharedOwnership = null;
        syncHash();
      }
    };
    var picks = el('div', { class: 'trim-picks' });
    var third = el('button', { type: 'button', class: 'btn' });
    var inputs = el('div', { class: 'scenario' });
    var assumptionsSummary = el('summary', { id: 'ownershipAssumptions' });
    var assumptions = add(el('details'), assumptionsSummary,
      el('p', { class: 'note' }, L('Estimates subtract resale value and include full loan interest.',
        'ประมาณการโดยหักราคาขายต่อและรวมดอกเบี้ยเต็มสัญญา')), inputs);
    ownershipFields(inputs, state.assumptions, ['km', 'down', 'rate', 'term']);
    var method = interestField(inputs, state.assumptions, calculate);
    ownershipFields(inputs, state.assumptions, ['fixed', 'resale5', 'kwh', 'tariff', 'eff', 'fuel', 'fallback']);
    if (restoring) inputs.querySelectorAll('input:invalid').forEach(function (input) {
      input.value = CarCosts.defaults[input.name];
      delete state.assumptions[input.name];
    });
    inputs.oninput = calculate;
    var results = el('div', { id: 'ownershipResults', 'aria-live': 'polite' });
    var specOutput = el('div'), specSelection = [], renderedSpecKey;
    var specDifferences = add(el('details', { id: 'ownershipSpecDifferences', hidden: '' }),
      el('summary', {}, L('Show only differing specs', 'ดูเฉพาะสเปกที่ต่างกัน')), specOutput);
    specDifferences.ontoggle = drawSpecDifferences;
    add(section, el('summary', {}, L('Compare 5-year ownership costs', 'เทียบต้นทุนถือครอง 5 ปี')),
      add(el('div', { class: 'ownership-body' }),
        picks, add(el('div', { class: 'controls' }), third), results, assumptions, specDifferences));
    third.onclick = function () {
      if (state.slots.length === 3) state.slots.pop();
      else state.slots.push({ model: ids.find(function (id) {
        return !state.slots.some(function (slot) { return slot.model === id; });
      }) || '' });
      renderPicks();
    };
    if (section.open) renderPicks();
    return section;

    function renderPicks() {
      third.textContent = state.slots.length === 3 ? L('Remove third trim', 'ลบรุ่นย่อยที่สาม') : L('Add third trim', 'เพิ่มรุ่นย่อยที่สาม');
      picks.replaceChildren(...state.slots.map(function (slot, i) {
        var model = el('select', { name: 'ownership-model' }), trim = el('select', { name: 'ownership-trim' });
        model.add(new Option(L('Choose a model', 'เลือกรุ่นรถ'), ''));
        ids.forEach(function (id) { model.add(new Option(modelName(id), id)); });
        model.value = slot.model;
        function populate() {
          var list = options.get(slot.model) || [];
          trim.replaceChildren(new Option(slot.model && !list.length
            ? L('No trim data', 'ไม่มีข้อมูลรุ่นย่อย') : L('Choose a trim', 'เลือกรุ่นย่อย'), ''));
          list.forEach(function (o, j) {
            trim.add(new Option(o.variant || L('Unspecified trim', 'ไม่ระบุรุ่นย่อย'), String(j)));
          });
          if (slot.trim === undefined && slot.model) {
            var chosen = TRIM[slot.model];
            if (chosen === undefined) {
              var verified = list.find(function (o) { return o.price && o.price.status === 'verified'; });
              chosen = (verified || list[0])?.variant;
            }
            slot.trim = chosen ?? null;
          }
          var selected = list.findIndex(function (o) { return o.variant === slot.trim; });
          trim.value = selected < 0 ? '' : String(selected);
          trim.disabled = !list.length;
          trim.onchange = function () {
            slot.trim = trim.value === '' ? null : list[+trim.value].variant;
            calculate();
          };
        }
        model.onchange = function () {
          slot.model = model.value;
          slot.trim = undefined;
          populate();
          calculate();
        };
        populate();
        return add(el('div', { class: 'trim-item' }),
          add(el('label', { class: 'field' }, L('Model ', 'รุ่นรถ ') + (i + 1)), model),
          add(el('label', { class: 'field' }, L('Trim ', 'รุ่นย่อย ') + (i + 1)), trim));
      }));
      calculate();
    }

    function drawSpecDifferences() {
      if (!specDifferences.open || specDifferences.hidden) return;
      var key = JSON.stringify(specSelection.map(function (slot) { return [slot.model, slot.option.variant]; }));
      if (key === renderedSpecKey) return;
      renderedSpecKey = key;
      renderSpecDifferences(specOutput, specSelection);
    }

    function calculate() {
      resetShareLink();
      function message(value) {
        specDifferences.hidden = true;
        results.replaceChildren(el('p', { class: 'note' }, value));
      }
      var summaryLabel = L('Assumptions', 'สมมติฐาน');
      if (inputs.querySelector(':invalid')) {
        assumptionsSummary.textContent = summaryLabel;
        message(L('Check the highlighted assumptions.', 'ตรวจสอบค่าที่ทำเครื่องหมายในสมมติฐาน'));
        return;
      }
      var values = { method: method.value };
      inputs.querySelectorAll('input').forEach(function (input) { values[input.name] = input.valueAsNumber; });
      assumptionsSummary.textContent = [summaryLabel, fmt(values.km) + L(' km/yr', ' กม./ปี'),
        L('Down ', 'ดาวน์ ') + fmt(values.down) + '%', fmt(values.term) + L(' mo', ' งวด'),
        method.selectedOptions[0].textContent + ' ' + values.rate + L('%/yr', '%/ปี')].join(' · ');
      var chosen = state.slots.map(function (slot) {
        return { model: slot.model, option: options.get(slot.model)?.find(function (o) { return o.variant === slot.trim; }) };
      }).filter(function (slot) { return slot.option; });
      if (chosen.length < 2) {
        message(L('Select at least two trims to see the estimates.', 'เลือกอย่างน้อยสองรุ่นย่อยเพื่อดูประมาณการ'));
        return;
      }
      if (new Set(chosen.map(function (slot) { return JSON.stringify([slot.model, slot.option.variant]); })).size < chosen.length) {
        message(L('Select a different trim in each slot.', 'เลือกรุ่นย่อยให้ต่างกันในแต่ละช่อง'));
        return;
      }
      var rows = chosen.map(function (slot) {
        var o = slot.option, p = o.price, price = p && p.status === 'verified' && +p.price_thb > 0 ? +p.price_thb : null;
        var label = add(el('th', { scope: 'row' }, modelName(slot.model)), el('div', { class: 'note' }, o.variant));
        if (p && p.variant) add(label, link(hrefFor('m', slot.model) + '&history=' + encodeURIComponent(p.variant),
          L('Price history', 'ประวัติราคา'), 'compare-price-history'));
        if (price === null) {
          return add(el('tr'), label, el('td', { colspan: '4' }, L('No verified list price for this trim.', 'รุ่นย่อยนี้ยังไม่มีราคาป้ายที่ยืนยันแล้ว')));
        }
        var powertrain = o.spec && o.spec.powertrain;
        var type = powertrain === 'BEV' ? 'bev' : ['ICE', 'HEV', 'MHEV'].includes(powertrain) ? 'fuel' : 'other';
        var cost = CarCosts.compare(price, type, values);
        var energyLabel = type === 'bev' ? L('Electricity', 'ค่าไฟ') : type === 'fuel' ? L('Fuel', 'ค่าน้ำมัน') : L('Fallback rate', 'ใช้ค่าเฉลี่ย');
        return add(el('tr'), label,
          add(el('td', { class: 'n ownership-total' }), el('strong', {}, money(cost.total))),
          el('td', { class: 'n' }, money(price)),
          el('td', { class: 'n' }, money(cost.monthly)),
          add(el('td', { class: 'n' }, money(cost.annualEnergy)), el('div', { class: 'note' }, energyLabel)));
      });
      var hint = add(el('p', { id: 'ownershipScrollHint', class: 'note ownership-scroll-hint', hidden: '' }),
        el('span', { 'aria-hidden': 'true' }, '↔'),
        document.createTextNode(L('Scroll sideways to see more columns', 'เลื่อนตารางซ้าย–ขวาเพื่อดูคอลัมน์เพิ่มเติม')));
      results.replaceChildren(hint, add(el('div', { class: 'table-wrap stick-first', tabindex: '0', role: 'region',
        'aria-label': L('Ownership cost estimates', 'ประมาณการต้นทุนถือครอง') }),
        table([[L('Trim', 'รุ่นย่อย')], [L('5-year total', 'รวม 5 ปี'), 1], [L('List price', 'ราคาป้าย'), 1],
          [L('Payment/month', 'ค่างวด/เดือน'), 1], [L('Energy/year', 'ค่าพลังงาน/ปี'), 1]], rows, false)));
      requestAnimationFrame(updateOwnershipScrollHint);
      specSelection = chosen;
      specDifferences.hidden = false;
      drawSpecDifferences();
    }
  }

  function shortlist(root, ids, score) {
    var box = card(L('Shortlist · 5-year spending', 'รถที่เลือก · ค่าใช้จ่าย 5 ปี'), '',
      L('Starting price plus five years of editable running costs, before interest and resale. Fill missing prices to compare.',
        'ราคาเริ่มต้นบวกค่าใช้จ่ายรายปีที่ระบุเอง 5 ปี ยังไม่รวมดอกเบี้ยและราคาขายต่อ กรอกราคาที่ขาดเพื่อเปรียบเทียบ'));
    var grid = el('div', { class: 'car-grid' }), summary = el('p', { role: 'status' });
    var options = ids.map(function (id) {
      var item = el('section', { class: 'car-item scenario-item' }), r = verifiedRanges()[id];
      add(grid, add(item, el('h3', {}, modelName(id)), el('span', { class: 'note' },
        bodyName(D.modelInfo[id].body_type) + ' · ' + L('Popularity ', 'ความนิยม ') + score(id) + '/100')));
      var price = amountField(item, scenario, 'buy-'+id, L('Price (฿)', 'ราคา (บาท)'), r ? r[0] : '', null, 1);
      var run = amountField(item, scenario, 'run-'+id, L('Running cost (฿/year)', 'ค่าใช้จ่าย (บาท/ปี)'), 50000);
      var output = el('strong');
      add(item, output, verifiedTrims(id).length > 0 && link('#/costs?car=' + id + '&lang=' + LANG, L('Estimate payments', 'คำนวณค่างวด'), 'btn'));
      return { id: id, price: price, run: run, output: output };
    });
    function update() {
      var valid = options.filter(function (r) {
        r.total = r.price.valueAsNumber + 5 * r.run.valueAsNumber;
        var ok = r.price.validity.valid && r.run.validity.valid;
        r.output.textContent = ok ? money(r.total) : '—';
        return ok;
      }).sort(function (a,b) { return a.total - b.total; });
      var gap = valid.length && valid[valid.length-1].total - valid[0].total;
      summary.textContent = valid.length !== ids.length ? L('Complete all prices and costs.', 'กรอกราคาและค่าใช้จ่ายให้ครบ') :
        gap ? modelName(valid[0].id) + L(' has the lowest estimate. Range · ', ' มีต้นทุนต่ำสุด ส่วนต่างกับคันสูงสุด ') + money(gap) :
        L('Equal estimated costs', 'ค่าใช้จ่ายโดยประมาณเท่ากัน');
    }
    grid.oninput = update; update();
    add(root, add(box, grid, summary, scoreInfo()));
  }

  function renderFinder(idx) {
    var root = document.getElementById('finder'), ranges = verifiedRanges(), units = sumById(idx, 'm', selectedMonths(), selCats());
    var score = popularity(idx, selectedMonths(), selCats(), units);
    var catalog = Object.keys(ranges).filter(function (id) { return D.modelInfo[id]; });
    var box = card(L('Find a car', 'เลือกรถตามงบ'), '', L('Latest verified starting list prices, excluding promotions. Area, period and vehicle category apply to registration counts only.',
      'ใช้ราคาเริ่มต้นล่าสุดที่ยืนยันแล้ว ไม่รวมโปรโมชัน พื้นที่ ช่วงเวลา และประเภทรถจดทะเบียนมีผลเฉพาะยอดจดทะเบียน'));
    var form = el('form', { class: 'finder-form' });
    function field(label, control) {
      control.value = finder[control.name];
      add(form, add(el('label', { class: 'field' }, label), control));
      return control;
    }
    function amount(key, label) {
      return field(label, el('input', { name: key, type: 'number', min: 0, step: 1, max: Number.MAX_SAFE_INTEGER,
        placeholder: L('Any', 'ไม่จำกัด'), inputmode: 'numeric' }));
    }
    function select(key, label, prop, name) {
      var values = Array.from(new Set(catalog.map(function (id) { return D.modelInfo[id][prop]; }).filter(Boolean)));
      var input = el('select', { name: key });
      input.add(new Option(L('All', 'ทั้งหมด'), ''));
      values.sort(function (a, b) { return name(a).localeCompare(name(b), LANG); }).forEach(function (v) { input.add(new Option(name(v), v)); });
      field(label, input);
    }
    var min = amount('min', L('Min (฿)', 'ราคาต่ำสุด (บาท)')), max = amount('max', L('Max (฿)', 'ราคาสูงสุด (บาท)'));
    var budgetError = el('p', { id: 'finderBudgetError', class: 'finder-budget-error', hidden: '' });
    var maxField = max.closest('label'), budgetGroup = el('div');
    maxField.before(budgetGroup);
    add(budgetGroup, maxField, budgetError);
    max.setAttribute('aria-describedby', budgetError.id);
    select('body', L('Body type', 'ประเภทตัวถัง'), 'body_type', bodyName);
    select('make', L('Brand', 'ยี่ห้อ'), 'brand_id', brandLabel);
    var use = el('select', { name: 'use' });
    use.add(new Option(L('Any', 'ทั้งหมด'), ''));
    Object.keys(driving).forEach(function (k) { use.add(new Option(driving[k][0], k)); });
    field(L('Driving needs', 'รูปแบบการใช้งาน'), use);
    add(form, el('button', { class: 'btn discover-action', type: 'submit' }, L('Find cars', 'ค้นหารถ')));
    var head = el('div', { class: 'card-head' }), count = el('h2', { role: 'status' }), order = el('select', { 'aria-label': L('Sort by', 'เรียงตาม') });
    order.add(new Option(L('Most registered', 'จดทะเบียนมากที่สุด'), ''));
    order.add(new Option(L('Lowest price first', 'ราคาต่ำสุดก่อน'), 'price'));
    order.add(new Option(L('Popularity score', 'คะแนนความนิยม'), 'popular'));
    order.value = finder.order;
    add(head, count, order);
    var grid = el('div', { class: 'car-grid' }), more = el('button', { class: 'btn', type: 'button' }, L('Show more', 'แสดงเพิ่มเติม'));
    var selecting = false, selected = new Set();
    var compareToggle = el('button', { id: 'finderCompareToggle', type: 'button', class: 'btn',
      'aria-expanded': 'false', 'aria-controls': 'finderComparison' }, L('Select cars to compare', 'เลือกรถเพื่อเปรียบเทียบ'));
    var compareAction = el('button', { type: 'button', class: 'btn finder-compare-action' });
    var compareControls = add(el('div', { id: 'finderComparison', hidden: '' }), compareAction);
    compareToggle.onclick = function () {
      selecting = !selecting;
      if (!selecting) selected.clear();
      compareToggle.setAttribute('aria-expanded', String(selecting));
      compareToggle.textContent = selecting ? L('Cancel selection', 'ยกเลิกการเลือก') : L('Select cars to compare', 'เลือกรถเพื่อเปรียบเทียบ');
      updateSelection();
    };
    compareAction.onclick = function () {
      location.hash = compareHref('m', Array.from(selected)) + '&ownership=1';
    };
    function updateSelection() {
      compareControls.hidden = !selecting;
      compareAction.disabled = selected.size < 2;
      compareAction.textContent = L('Compare costs', 'เทียบต้นทุน') + ' (' + selected.size + '/3)';
      grid.querySelectorAll('[name=finder-compare]').forEach(function (cb) {
        cb.closest('label').hidden = !selecting;
        cb.checked = selected.has(cb.value);
        cb.disabled = selected.size === 3 && !cb.checked;
      });
    }
    var recover = el('button', { type: 'button', class: 'btn' }, L('Clear car search', 'ล้างเงื่อนไขค้นหารถ'));
    recover.onclick = function () {
      finder = finderQuery(new URLSearchParams());
      renderExplorer();
    };
    var results = [];
    function appendCars() {
      var start = grid.childElementCount;
      results.slice(start, start + 12).forEach(function (id) {
        var model = D.modelInfo[id], matches = rivals([id]);
        var item = el('article', { class: 'car-item' });
        var check = el('input', { type: 'checkbox', name: 'finder-compare', value: id,
          'aria-label': L('Select ', 'เลือก ') + modelName(id) });
        check.onchange = function () {
          if (check.checked) selected.add(id); else selected.delete(id);
          updateSelection();
        };
        add(grid, add(item, add(el('div', { class: 'card-head' }), add(el('h3'), link(hrefFor('m', id), modelName(id))), favoriteButton('m', id)),
          el('span', { class: 'note' }, bodyName(model.body_type) + ' · ' + L('Popularity ', 'ความนิยม ') + score(id) + '/100'),
          link('#/costs?car=' + id + '&lang=' + LANG, L('Estimate payments', 'คำนวณค่างวด')),
          el('strong', {}, L('From ', 'เริ่มต้น ') + baht(ranges[id][0])),
          el('span', { class: 'note' }, L('Registrations · ', 'จดทะเบียน · ') + fmt(units[id] || 0) + L(' vehicles', ' คัน')),
          link(compareHref('m', [id].concat(matches)), matches.length ? L('Compare competitors', 'เทียบคู่แข่ง') + ' (' + matches.length + ') →' : L('Choose a comparison →', 'เลือกรุ่นเปรียบเทียบ →'), 'btn'),
          add(el('label', { class: 'switch' }), check, el('span', {}, L('Select to compare', 'เลือกเพื่อเปรียบเทียบ')))));
      });
      updateSelection();
      more.hidden = grid.childElementCount >= results.length;
      if (start) grid.children[start].querySelector('a').focus({ preventScroll: true });
    }
    function update() {
      results = catalog.filter(function (id) {
        var p = ranges[id][0], m = D.modelInfo[id];
        return (!finder.use || driving[finder.use][1].includes(m.body_type)) && (!finder.make || finder.make === m.brand_id) && (!finder.body || finder.body === m.body_type) &&
          (!finder.min || p >= +finder.min) && (!finder.max || p <= +finder.max);
      }).sort(function (a, b) {
        return (finder.order === 'popular' && score(b) - score(a)) || (!finder.order && (units[b] || 0) - (units[a] || 0)) || ranges[a][0] - ranges[b][0] || a.localeCompare(b);
      });
      recover.hidden = !!results.length;
      compareToggle.hidden = !results.length;
      selected.forEach(function (id) { if (!results.includes(id)) selected.delete(id); });
      if (!results.length && selecting) compareToggle.onclick();
      count.classList.toggle('empty-state', !results.length);
      count.textContent = results.length ? fmt(results.length) + L(' models', ' รุ่นที่ตรงเงื่อนไข') : L('No matches. Try a wider budget or another brand.', 'ไม่พบรถที่ตรงเงื่อนไข ลองขยายงบหรือเปลี่ยนยี่ห้อ');
      grid.replaceChildren();
      appendCars();
    }
    function validateBudget() {
      var reversed = min.valueAsNumber > max.valueAsNumber;
      var message = reversed ? L('Maximum must be at least the minimum.', 'ราคาสูงสุดต้องไม่น้อยกว่าราคาต่ำสุด') : '';
      max.setCustomValidity(message);
      if (reversed) max.setAttribute('aria-invalid', 'true');
      else max.removeAttribute('aria-invalid');
      budgetError.textContent = message;
      budgetError.hidden = !reversed;
      return !reversed;
    }
    form.oninput = function (event) {
      if (!budgetError.hidden && (event.target === min || event.target === max)) validateBudget();
    };
    max.addEventListener('invalid', function (event) {
      if (!max.validity.customError) return;
      event.preventDefault();
      max.focus();
    });
    form.onsubmit = function (event) {
      event.preventDefault();
      if (!validateBudget()) {
        max.focus();
        return;
      }
      finder = finderQuery(new FormData(form));
      finder.order = order.value;
      syncHash(); update();
    };
    order.onchange = function () { finder.order = order.value; syncHash(); update(); };
    more.onclick = appendCars;
    var hint = el('p', { class: 'note' }, L('Compare up to 3 models from other brands with the same body type and starting prices within 20% of your chosen model, including cars outside the search filters.',
      'เทียบคู่แข่งได้สูงสุด 3 รุ่นจากยี่ห้ออื่น ตัวถังประเภทเดียวกัน ราคาเริ่มต้นต่างจากรุ่นที่เลือกไม่เกิน 20% รวมรถที่อยู่นอกตัวกรองค้นหา'));
    head.appendChild(recover);
    var why = el('p', { class: 'note' }, L('Driving needs filter by body type. City · hatchback or sedan. Family · SUV, wagon, MPV or PPV. Cargo · pickup or van.',
      'แนะนำตามประเภทตัวถัง ในเมืองเลือกแฮทช์แบ็กหรือซีดาน ครอบครัวเลือก SUV สเตชันแวกอน MPV หรือ PPV บรรทุกเลือกกระบะหรือรถตู้'));
    root.replaceChildren(add(box, form, why, scoreInfo(), head, hint,
      add(el('div', { class: 'controls' }), compareToggle, compareControls), grid, more));
    update();
  }

  // Dashboard layouts in shared URLs never overwrite a visitor's personal layout.
  var layoutKey = 'thai-auto-data.dashboard', layout;
  var widgetTitles = {
    market: L('New registrations', 'ยอดจดทะเบียนใหม่'),
    brands: L('Top 8 brands', '8 อันดับยี่ห้อ'),
    models: L('Top 8 models', '8 อันดับรุ่นรถ'),
    electric: L('Battery electric registrations', 'ยอดจดทะเบียนรถไฟฟ้าล้วน'),
    mix: L('Powertrain share', 'สัดส่วนตามชนิดพลังงาน'),
    bevBrands: L('Top 8 BEV brands', '8 อันดับยี่ห้อรถไฟฟ้าล้วน')
  };
  var defaultLayout = ['market', 'brands', 'models', 'electric'];
  function dashboardLayout(value) {
    if (!value) {
      try { value = localStorage.getItem(layoutKey); } catch (e) {}
    }
    var keys = Array.from(new Set((value || '').split(',').filter(function (key) { return Object.hasOwn(widgetTitles, key); })));
    return keys.length ? keys : defaultLayout.slice();
  }
  document.getElementById('editDashboard').onclick = function () {
    var list = el('div', { class: 'widget-list' });
    var save = el('button', { type: 'button', class: 'btn discover-action' }, L('Save layout', 'บันทึกการจัดวาง'));
    var reset = el('button', { type: 'button', class: 'btn' }, L('Restore defaults', 'คืนค่าเริ่มต้น'));
    function selected() {
      return Array.from(list.querySelectorAll('input:checked'), function (input) { return input.value; });
    }
    function refresh() {
      save.disabled = !selected().length;
      Array.from(list.children).forEach(function (row) {
        row.children[1].disabled = !row.previousElementSibling;
        row.children[2].disabled = !row.nextElementSibling;
      });
    }
    function populate(keys) {
      list.replaceChildren();
      keys.concat(Object.keys(widgetTitles).filter(function (k) { return !keys.includes(k); })).forEach(function (k) {
        var check = el('input', { type: 'checkbox', value: k });
        check.checked = keys.includes(k);
        var row = add(el('div'), add(el('label'), check, document.createTextNode(widgetTitles[k])));
        [-1, 1].forEach(function (dir) {
          var label = dir < 0 ? L('Move up', 'เลื่อนขึ้น') : L('Move down', 'เลื่อนลง');
          var move = el('button', { type: 'button', class: 'btn', 'aria-label': label + ' · ' + widgetTitles[k] }, dir < 0 ? '↑' : '↓');
          move.onclick = function () {
            if (dir < 0) row.previousElementSibling.before(row);
            else row.nextElementSibling.after(row);
            refresh();
            (move.disabled ? check : move).focus();
          };
          add(row, move);
        });
        add(list, row);
      });
      refresh();
    }
    populate(layout);
    list.onchange = refresh;
    reset.onclick = function () { populate(defaultLayout); };
    save.onclick = function () {
      layout = selected();
      try { localStorage.setItem(layoutKey, layout.join(',')); }
      catch (e) { flash(L('Layout saved only in this URL', 'บันทึกได้เฉพาะในลิงก์นี้')); }
      appDialog.close();
      renderExplorer();
    };
    openPanel(L('Customize dashboard', 'จัดแดชบอร์ด'), el('p', { class: 'note' },
      L('Choose at least one chart. Use the arrows to set display order on this browser.', 'เลือกอย่างน้อยหนึ่งกราฟ ใช้ลูกศรจัดลำดับ แล้วบันทึกไว้ในเบราว์เซอร์นี้')),
      list, add(el('div', { class: 'controls' }), save, reset));
  };

  function renderDashboard(idx) {
    destroyCharts('dash-');
    var months = selectedMonths(), cats = selCats(), bucketsByDate = buckets();
    var fuels = fuelMix(idx, months, cats), total = sumValues(fuels);
    var brands = sumById(idx, 'b', months, cats), models = sumById(idx, 'm', months, cats);
    var lead = sortedIds(brands)[0], model = sortedIds(models)[0];
    var stats = [
      [L('Registrations', 'ยอดจดทะเบียน'), fmt(total), L('vehicles', 'คัน')],
      [L('BEV share', 'สัดส่วน BEV'), shareText(fuels.bev, total), fmt(fuels.bev) + L(' vehicles', ' คัน')],
      [L('Top brand', 'ยี่ห้ออันดับหนึ่ง'), lead ? brandLabel(lead) : '—', lead ? fmt(brands[lead]) : ''],
      [L('Top model', 'รุ่นอันดับหนึ่ง'), model ? modelName(model) : '—', model ? fmt(models[model]) : '']
    ];
    var data = monthlyKpis(idx, months, cats, lead, model);
    var targets = ['#/ranking' + filterQuery(), '#/ev' + filterQuery(), lead && hrefFor('b', lead), model && hrefFor('m', model)];
    document.getElementById('dashStats').replaceChildren(...stats.map(function (s, i) {
      return kpiTrend(tile(...s), targets[i], data[i], months, i === 1);
    }));
    var grid = document.getElementById('dashCharts');
    grid.replaceChildren();
    var per = bucketsByDate.order.map(function (k) { return fuelMix(idx, bucketsByDate.months[k], cats); });
    var totals = per.map(sumValues);
    layout.forEach(function (k) {
      var key = 'dash-' + k, title = widgetTitles[k], box = card(title);
      var canvas = el('canvas', { id: key, 'aria-label': title });
      add(grid, add(box, add(el('div', { class: 'chart-box' }), canvas)));
      if (k === 'market' || k === 'electric') {
        var values = k === 'market' ? totals : per.map(function (m) { return m.bev; });
        var options = baseOptions();
        options.plugins.legend.display = false;
        charts[key] = createChart(canvas, { type: 'line', options: options, data: { labels: bucketsByDate.labels,
          datasets: [{ label: title, data: values, borderColor: css('--primary'), backgroundColor: css('--accent-soft'),
            fill: true, pointRadius: lonePoint(values), borderWidth: 2.5 }] } });
      } else if (k === 'mix') {
        drawFuelMix(key, canvas, bucketsByDate.labels, per, totals);
      } else {
        var kind = k === 'models' ? 'm' : 'b', counts = kind === 'm' ? models : brands;
        if (k === 'bevBrands') counts = bevByBrand(sumById(idx, 'bf', months, cats));
        var top = sortedIds(counts).slice(0, 8);
        if (!top.length) {
          canvas.parentNode.replaceWith(el('p', { class: 'note empty-state' }, L('No registrations for these filters', 'ไม่พบยอดจดทะเบียนตามตัวกรองนี้')));
          return;
        }
        canvas.dataset.dimension = kind === 'b' ? 'brand' : 'model';
        hbar(key, canvas, top.map(function (id) { return nameFor(kind, id); }),
          top.map(function (id) { return counts[id]; }), top.map(function (id) { return fmt(counts[id]); }),
          function (i) { location.hash = hrefFor(kind, top[i]); });
      }
    });
    document.getElementById('shareDashboard').onclick = function () {
      previewImage(snapshot(Array.from(grid.querySelectorAll('canvas')), stats), 'thai-auto-data-' + months[0] + '-' + months[months.length - 1]);
    };
  }

  function bevByBrand(bf) {
    var brands = {};
    Object.keys(bf).forEach(function (k) { if (k.endsWith('|bev')) brands[k.split('|')[0]] = bf[k]; });
    return brands;
  }
  var evMode = 'units', evPair = [], provinceData;
  function evRegions(container, months, cats) {
    var token = A.token;
    container.replaceChildren(el('p', { role: 'status', class: 'status loading' }, L('Loading provinces…', 'กำลังโหลดข้อมูลจังหวัด…')));
    if (!provinceData) provinceData = load('summaries/province_bev.csv').catch(function (e) { provinceData = null; throw e; });
    provinceData.then(function (rows) {
      if (token !== A.token || !container.isConnected) return;
      var totals = {}, counts = {}, selected = {}, periods = new Set(months);
      var ids = Object.keys(D.provinceInfo);
      ids.forEach(function (id) {
        counts[id] = 0; totals[id] = 0;
        months.forEach(function (p) { cats.forEach(function (cat) { totals[id] += unitsFor(p, [id], cat); }); });
        selected[id] = areaKey(M.area) === id;
      });
      rows.forEach(function (r) {
        if (periods.has(r.period)) cats.forEach(function (cat) { counts[r.province_iso] += +r[cat]; });
      });
      function metric(id) { return totals[id] ? 100 * counts[id] / totals[id] : 0; }
      ids.sort(function (a,b) { return Number(!!totals[b]) - Number(!!totals[a]) || metric(b) - metric(a) || counts[b] - counts[a]; });
      var trs = ids.map(function (id, i) {
        var q = new URLSearchParams(filterQuery()); q.set('area', 'prov:' + id);
        var shade = tint(fuelColor('bev'), Math.min(85, metric(id)));
        var share = el('td', { class: 'n heat' }, shareText(counts[id], totals[id]));
        share.style.background = shade.bg;
        share.style.color = shade.fg;
        return add(el('tr', selected[id] ? { class: 'sel-row' } : {}), el('td', {}, totals[id] ? i + 1 : '—'),
          add(el('td'), link('#/ev?' + q, provName(id))), el('td', { class: 'n' }, fmt(counts[id])),
          el('td', { class: 'n' }, fmt(totals[id])), share);
      });
      var province = el('select', { id: 'evProvince' });
      province.add(new Option(L('Whole country', 'ทั้งประเทศ'), 'all'));
      ids.slice().sort(function (a,b) { return provName(a).localeCompare(provName(b), LANG); }).forEach(function (id) {
        province.add(new Option(provName(id), 'prov:' + id));
      });
      province.value = M.area;
      if (!province.value) {
        var current = new Option(areaLabel(M.area), M.area, false, true);
        current.disabled = true;
        province.add(current, 0);
      }
      province.onchange = function () {
        D.focusRoute = true;
        applyMapArea(province.value);
      };
      var map = el('div', { class: 'map-wrap', id: 'evMap' }), legend = el('div', { class: 'map-legend' });
      var left = add(el('div'), add(el('label', { class: 'field ev-province-field' }, L('Choose a province', 'เลือกจังหวัด')), province), map, legend);
      container.replaceChildren(add(el('div', { class: 'two' }), left, add(el('div', { class: 'table-wrap' }),
        table([['#'], [L('Province', 'จังหวัด')], ['BEV', 1], [L('Total', 'รวม'),1], ['BEV %',1]], trs))));
      function draw() {
        if (!D.map) {
          map.replaceChildren(el('span', { class: 'status loading' }, L('Loading map…', 'กำลังโหลดแผนที่…')));
          fetchGeometry().then(function () { if (map.isConnected && token === A.token) draw(); }).catch(function () {
            var retry = el('button', { class: 'btn', type: 'button' }, L('Retry map', 'โหลดแผนที่อีกครั้ง'));
            retry.onclick = draw; map.replaceChildren(retry);
          });
          return;
        }
        renderProvinceMap({ totals: counts, selected: selected, metric: metric, wrap: map, legend: legend, color: fuelColor('bev'),
          label: function (id) { return provName(id) + ' · ' + fmt(counts[id]) + ' BEV · ' + shareText(counts[id], totals[id]); } });
      }
      draw();
    }).catch(function (e) {
      var retry = el('button', { class: 'btn' }, L('Retry provinces', 'โหลดจังหวัดอีกครั้ง'));
      retry.onclick = function () { evRegions(container, months, cats); };
      container.replaceChildren(retry); console.error(e);
    });
  }

  var evBarValues = {
    id: 'evBarValues',
    afterDatasetsDraw: function (chart, args, options) {
      var ctx = chart.ctx;
      ctx.save();
      ctx.fillStyle = css('--ink-2');
      ctx.font = '600 11px ' + css('--font');
      ctx.textAlign = 'center';
      var metas = chart.getSortedVisibleDatasetMetas();
      var gap = metas.length > 1 ? Math.abs(metas[1].data[0].x - metas[0].data[0].x) : Infinity;
      var named = metas.every(function (meta) { return ctx.measureText(chart.data.datasets[meta.index].label).width + 6 < gap; });   // else the legend names them
      metas.forEach(function (meta) {
        var value = chart.data.datasets[meta.index].data[0];
        if (!Number.isFinite(value)) return;
        var bar = meta.data[0];
        ctx.textBaseline = value < 0 ? 'top' : 'bottom';
        ctx.fillText(options.format(value), bar.x, bar.y + (value < 0 ? 4 : -4));
        if (named) ctx.fillText(chart.data.datasets[meta.index].label, bar.x, bar.y + (value < 0 ? 18 : -18));
      });
      ctx.restore();
    }
  };
  function drawEVSeries(key, canvas, labels, series, colors, mode) {
    var options = baseOptions(), singlePeriod = labels.length === 1;
    function format(value) { return mode === 'growth' ? signedPercent(value) : mode ? value.toFixed(1) + '%' : fmt(value); }
    if (singlePeriod) {
      options.plugins.evBarValues = { format: format };
      options.scales.y.grace = '30%';
    } else {
      var font = '600 11px ' + css('--font');
      lineLegend(options); lastTicks(options);
      options.plugins.endLabels = { on: true, font: font, format: format };
      options.layout = { padding: { right: 12 + Math.ceil(Math.max.apply(null, [0].concat(series.map(function (s) {
        var v = s[1][s[1].length - 1];
        return Number.isFinite(v) ? textWidth(format(v), font) : 0;
      })))) } };
    }
    options.scales.y.ticks.callback = mode ? function (v) { return v + '%'; } : kTicks;
    if (mode === 'growth') options.scales.y.grid.color = function (c) { return css(c.tick?.value === 0 ? '--axis' : '--grid'); };
    options.plugins.tooltip.callbacks.label = function (c) {
      return ' ' + c.dataset.label + ': ' + format(c.raw) + (mode ? '' : L(' vehicles', ' คัน'));
    };
    charts[key] = createChart(canvas, { type: singlePeriod ? 'bar' : 'line', options: options, plugins: [singlePeriod ? evBarValues : endLabels], data: { labels: labels,
      datasets: series.map(function ([label, values], i) {
        return singlePeriod ? { label: label, data: values, backgroundColor: colors[i], borderRadius: 4, maxBarThickness: 42 }
          : timeSeries(label, values, colors[i], seriesDashes[i]);
      })
    } });
  }

  function evExplorer(root, idx, months, cats, b, ids, per, prior, ranking) {
    var tracker = card(L('Growth tracker', 'ติดตามการเติบโต'), '', prior ? priorText(months, 'title') : L('No comparison period', 'ไม่มีช่วงเปรียบเทียบ'));
    var current = fuelMix(idx, months, cats);
    var fuels = ['bev','phev','hev'];
    add(tracker, add(el('div', { class: 'tiles' }), ...fuels.map(function (f) {
      return tile(f.toUpperCase(), fmt(current[f]), prior ? signedUnits(current[f] - prior[f]) + L(' vehicles · ', ' คัน · ') + signedPercent(rate(current[f], prior[f])) : '—');
    })));
    var view = card(L('EV trends & brand comparison', 'แนวโน้มและการแข่งขันในตลาด EV'), '', filterText());
    var controls = el('div', { class: 'seg ev-chart-modes', role: 'group', 'aria-label': L('EV chart', 'กราฟ EV') });
    var labels = { share: L('Market share', 'ส่วนแบ่งตลาด'), growth: L('YoY growth', 'เทียบปีก่อน'), battle: L('BEV brands', 'เทียบยี่ห้อ BEV') };
    var picks = el('div', { class: 'controls' }), note = el('p', { class: 'note' }), plot = el('div');
    add(view, controls, picks, note, plot);
    var geo = card(L('BEV adoption by province', 'สัดส่วนรถไฟฟ้าล้วนรายจังหวัด'), '',
      L('BEV registrations divided by all registrations in each province. Includes all provinces for the selected months and categories. Select a province to filter the dashboard.',
        'ยอด BEV หารด้วยยอดจดทะเบียนทั้งหมดในแต่ละจังหวัด แสดงทุกจังหวัดตามช่วงเวลาและประเภทรถที่เลือก กดจังหวัดเพื่อกรองแดชบอร์ด'));
    var region = el('div');
    add(root, view, tracker, ranking, add(geo, region));
    var totals = per.map(sumValues);
    var before = b.order.map(function (k) {
      var p = b.months[k].map(function (m) { return shiftMonth(m,-12); });
      return p.every(function (m) { return D.okSet[m]; }) ? fuelMix(idx,p,cats) : null;
    });
    var mode = evMode === 'units' ? 'share' : evMode;
    Object.keys(labels).forEach(function (key) {
      var button = el('button', { type: 'button', 'data-mode': key }, labels[key]);
      button.onclick = function () { mode = key; draw(); };
      add(controls, button);
    });
    function draw() {
      destroyCharts('evCompare');
      evMode = mode;
      Array.from(controls.children).forEach(function (btn) { btn.setAttribute('aria-pressed', btn.dataset.mode === mode); });
      picks.replaceChildren(); plot.replaceChildren();
      var series = [], battle = mode === 'battle';
      note.textContent = mode === 'growth' ? L('Same months one year earlier. Gaps indicate missing or zero baselines.', 'เทียบเดือนเดียวกันของปีก่อน เว้นว่างเมื่อไม่มีฐานหรือฐานเป็นศูนย์') :
        battle ? L('Percentage of all BEV registrations', 'ส่วนแบ่งภายในตลาดรถไฟฟ้าล้วน') : L('Percentage of all registrations', 'ส่วนแบ่งจากยอดจดทะเบียนทุกชนิดพลังงาน');
      if (battle) {
        evPair = [...new Set(evPair.concat(ids).filter(function (id) { return ids.includes(id); }))].slice(0,2);
        if (evPair.length < 2) {
          note.textContent = L('Select a broader range with at least two BEV brands.', 'ขยายช่วงเวลาให้มียอด BEV อย่างน้อยสองยี่ห้อ'); syncHash(); return;
        }
        evPair.forEach(function (id, i) {
          var select = el('select');
          ids.forEach(function (k) { if (k !== evPair[1-i]) select.add(new Option(brandLabel(k), k)); });
          select.value = id;
          select.onchange = function () { evPair[i] = select.value; draw(); picks.querySelectorAll('select')[i].focus({ preventScroll: true }); };
          add(picks, add(el('label', { class: 'field' }, L('Brand ', 'ยี่ห้อ ') + (i+1)), select));
          series.push([brandLabel(id), seriesFor(idx,'bf',id+'|bev',b,cats).map(function (v,j) { return per[j].bev ? 100*v/per[j].bev : null; })]);
        });
      } else fuels.forEach(function (f) {
        series.push([f.toUpperCase(), per.map(function (m,i) {
          return mode === 'growth' ? before[i] && rate(m[f], before[i][f]) : totals[i] ? 100*m[f]/totals[i] : null;
        })]);
      });
      syncHash();
      if (!series.some(function (s) { return s[1].some(Number.isFinite); })) return add(plot, el('p',{class:'empty-state'},L('No comparable data','ไม่มีข้อมูลให้เปรียบเทียบ')));
      var canvas = el('canvas', { id: 'evCompareChart', 'aria-label': labels[mode], 'data-unit': mode === 'growth' ? 'growth' : 'share', 'data-export-note': note.textContent });
      add(plot, add(el('div', { class: 'chart-box' }), canvas));
      drawEVSeries('evCompare', canvas, b.labels, series, battle ? [css('--primary'), seriesColor(0)] : fuels.map(fuelColor), mode);
    }
    draw();
    evRegions(region, months, cats);
  }

  function yearChange(now, before, period) {
    return before ? ' · ' + signedPercent(100 * (now - before) / before) + L(' vs ', ' เทียบ ') + monthLabel(period, true) : '';
  }
  function renderEV(idx) {
    destroyCharts('evTrend');
    var root = document.getElementById('ev'), months = selectedMonths(), cats = selCats(), b = buckets();
    var mix = fuelMix(idx, months, cats), total = sumValues(mix);
    var prior = priorOk(months) ? fuelMix(idx, priorMonths(months), cats) : null;
    var before = prior && sumValues(prior), share = total && 100 * mix.bev / total;
    var head = card(L('Battery electric vehicles (BEV)', 'รถไฟฟ้าล้วน (BEV)'), '', filterText());
    var brands = bevByBrand(sumById(idx, 'bf', months, cats));
    var ids = sortedIds(brands), top = ids[0];
    add(head, add(el('div', { class: 'tiles' }),
      tile(L('BEV registrations', 'ยอดจดทะเบียน BEV'), fmt(mix.bev), L('vehicles', 'คัน')),
      tile(L('Market share', 'ส่วนแบ่งตลาด'), shareText(mix.bev, total), L('Of all registrations', 'ของยอดจดทะเบียนทั้งหมด')),
      tile(L('Share change', 'ส่วนแบ่งที่เปลี่ยนไป'), before && total ? ptsText(share - 100 * prior.bev / before) : '—', priorText(months, 'title')),
      tile(L('Leading brand', 'ยี่ห้ออันดับหนึ่ง'), top ? brandLabel(top) : '—', top ? shareText(brands[top], mix.bev) + L(' of BEVs', ' ของ BEV') : '')));
    var last = months[months.length - 1], lastMix = fuelMix(idx, [last], cats), lastTotal = sumValues(lastMix), yearAgo = shiftMonth(last, -12);
    add(head, el('p', { class: 'note latest-month' }, L('Latest month · ', 'เดือนล่าสุด · ') + monthLabel(last, true) + L(': BEV ', ': BEV ') + fmt(lastMix.bev) +
      L(' of ', ' จาก ') + fmt(lastTotal) + L(' vehicles', ' คัน') + ' (' + shareText(lastMix.bev, lastTotal) + ')' + yearChange(lastMix.bev, D.okSet[yearAgo] ? fuelMix(idx, [yearAgo], cats).bev : null, yearAgo)));
    var trends = monthlyKpis(idx, months, cats);
    var bevSeries = months.map(function (p) { return fuelMix(idx, [p], cats).bev; });
    var tiles = head.querySelectorAll('.tile');
    kpiTrend(tiles[0], '#/powertrain' + filterQuery(), bevSeries, months);
    kpiTrend(tiles[1], '#/powertrain' + filterQuery(), trends[1], months, true);
    if (top) kpiTrend(tiles[3], hrefFor('b', top), months.map(function (p) {
      return sumById(idx, 'bf', [p], cats)[top + '|bev'] || 0;
    }), months);
    var title = L('BEV, PHEV and HEV registrations', 'ยอดจดทะเบียน BEV, PHEV และ HEV');
    var trend = card(title, '', L('Plug-in hybrids (PHEV) and hybrids (HEV) are shown separately from BEVs.', 'แยกรถปลั๊กอินไฮบริด (PHEV) และไฮบริด (HEV) ออกจากยอดรถไฟฟ้าล้วน'));
    var canvas = el('canvas', { id: 'evTrendChart', 'aria-label': title });
    add(trend, add(el('div', { class: 'chart-box' }), canvas));
    var ranking = card(L('Top BEV brands', 'อันดับยี่ห้อรถไฟฟ้าล้วน'), '', L('The source identifies fuel by brand, without model-level fuel data.', 'ข้อมูลเชื้อเพลิงแยกตามยี่ห้อ ไม่มีข้อมูลแยกตามรุ่น'));
    if (ids.length) {
      var all = sumById(idx, 'b', months, cats);
      var rows = ids.slice(0, 12).map(function (id, i) {
        return add(el('tr'), el('td', {}, i + 1), add(el('td'), link(hrefFor('b', id), brandLabel(id))),
          el('td', { class: 'n' }, fmt(brands[id])), heatCell(shareText(brands[id], mix.bev), 100 * brands[id] / mix.bev),
          el('td', { class: 'n' }, shareText(brands[id], all[id])));
      });
      if (ids.length > 1) add(ranking.head, link(compareHref('b', ids.slice(0, MAX_COMPARE)), L('Compare leading brands', 'เทียบยี่ห้อชั้นนำ'), 'btn'));
      add(ranking, add(el('div', { class: 'table-wrap' }), table([['#'], [L('Brand', 'ยี่ห้อ')], [L('BEVs', 'BEV (คัน)'), 1],
        [L('Share of BEVs', 'ส่วนแบ่งในตลาด BEV'), 1], [L('BEV share within brand', 'สัดส่วน BEV ในยี่ห้อ'), 1]], rows)));
    } else add(ranking, el('p', { class: 'note empty-state' }, L('No BEV registrations in this selection.', 'ไม่พบยอดจดทะเบียน BEV ตามตัวกรองนี้')));
    root.replaceChildren(head, trend);
    var per = b.order.map(function (k) { return fuelMix(idx, b.months[k], cats); });
    evExplorer(root, idx, months, cats, b, ids, per, prior, ranking);
    var fuels = ['bev', 'phev', 'hev'];
    drawEVSeries('evTrend', canvas, b.labels, fuels.map(function (key) {
      return [key.toUpperCase(), per.map(function (m) { return m[key]; })];
    }), fuels.map(fuelColor));
  }

  function renderPricePage(idx) {
    var months = selectedMonths(), cats = selCats();
    var units = sumById(idx, 'm', months, cats), total = sumValues(sumById(idx, 'b', months, cats));
    var ranges = verifiedRanges();
    var priced = Object.keys(ranges);
    var band = PRICE_BANDS.map(function () { return { units: 0, models: [] }; }), covered = 0;
    priced.forEach(function (id) {
      var r = ranges[id], u = units[id] || 0;
      covered += u;
      PRICE_BANDS.forEach(function (b, i) { if (r[0] >= b[0] && r[0] < b[1]) { band[i].units += u; band[i].models.push(id); } });
    });
    // the last bar holds every unit without a price, so empty bands are not read as zero sales
    var missing = { units: Math.max(0, total - covered), models: sortedIds(units).filter(function (id) { return !ranges[id]; }) };
    band.push(missing);
    document.getElementById('priceCoverage').textContent = L('Verified official prices for ', 'มีราคาที่ยืนยันจากเว็บไซต์ทางการ ') + priced.length + L(' models, covering ', ' รุ่น คิดเป็น ') +
      (total ? (100 * covered / total).toFixed(1) : 0) + L('% of registrations under these filters · bands use each model\'s starting price · % is of all registrations; the grey bar shows registrations without a verified price', '% ของยอดจดทะเบียนในตัวกรองนี้ · จัดช่วงตามราคาเริ่มต้นของแต่ละรุ่น · % คิดจากยอดทั้งหมด แท่งสีเทาคือยอดที่ยังไม่มีราคายืนยัน');
    var o = baseOptions();
    o.plugins.legend.display = false;
    o.scales.y.ticks.callback = kTicks;
    o.scales.x.ticks.autoSkip = false; o.scales.x.ticks.maxRotation = 45;
    o.layout = { padding: { top: 18 } };
    o.plugins.tooltip.callbacks.label = function (c) { return ' ' + fmt(c.raw) + L(' vehicles · ', ' คัน · ') + band[c.dataIndex].models.length + L(' models', ' รุ่น'); };
    o.plugins.tooltip.callbacks.afterLabel = function (c) {
      var ms = band[c.dataIndex].models;
      if (band[c.dataIndex] !== missing) return ms.map(modelName).join(', ');
      return L('Most registered without a verified price · ', 'รุ่นที่จดทะเบียนมากที่สุดในกลุ่มที่ยังไม่มีราคายืนยัน · ') + ms.slice(0, 8).map(modelName).join(', ') + L(' · also vehicles with unmatched model names', ' · รวมยอดที่ยังจับคู่ชื่อรุ่นไม่ได้');
    };
    var priceCanvas = document.getElementById('priceBandChart');
    priceCanvas.dataset.dimension = 'band';
    priceCanvas.dataset.exportNote = L('Grouped by latest verified official starting prices. Promotions excluded.', 'จัดกลุ่มตามราคาเริ่มต้นล่าสุดที่ยืนยันจากเว็บไซต์ทางการ ไม่รวมโปรโมชัน');
    if (charts.priceBand) charts.priceBand.destroy();
    charts.priceBand = createChart(priceCanvas, {
      type: 'bar', options: o,
      data: { labels: PRICE_BANDS.map(function (b) { return b[2]; }).concat(L('No verified price', 'ยังไม่มีราคายืนยัน')), datasets: [{ data: band.map(function (b) { return b.units; }),
        backgroundColor: band.map(function (b) { return b === missing ? css('--hatch') : css('--accent'); }), borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'start', maxBarThickness: 56 }] },
      plugins: [{ id: 'bandLabels', afterDatasetsDraw: function (ch) {
        var ctx = ch.ctx, meta = ch.getDatasetMeta(0);
        ctx.save(); ctx.font = '11px ' + css('--font'); ctx.textAlign = 'center'; ctx.fillStyle = css('--ink-2');
        meta.data.forEach(function (bar, i) {
          var b = band[i];
          ctx.fillText(b.units || b.models.length ? fmtK(b.units) + ' · ' + (total ? Math.round(100 * b.units / total) : 0) + '%' : L('no model priced yet', 'ยังไม่มีรุ่นที่มีราคา'), bar.x, bar.y - 6);
        });
        ctx.restore();
      } }]
    });

    var pts = priced.map(function (id) { var r = ranges[id]; return { x: r[0], y: units[id] || 0, id: id }; });
    var so = baseOptions();
    so.plugins.legend.display = false;
    so.interaction = { mode: 'nearest', intersect: true };
    so.scales.x = { type: 'linear', grid: { color: css('--grid') }, ticks: { color: css('--muted'), callback: function (v) { return v >= 1000000 ? '฿' + (v / 1000000) + L('M', ' ล้าน') : '฿' + fmt(v); } },
      title: { display: true, text: L('Starting price (official website)', 'ราคาเริ่มต้น (เว็บไซต์ทางการ)'), color: css('--muted') } };
    so.scales.y.ticks.callback = kTicks;
    so.scales.y.title = { display: true, text: L('Registrations in the selected period', 'ยอดจดทะเบียนในช่วงที่เลือก'), color: css('--muted') };
    so.plugins.tooltip.callbacks.label = function (c) { var p = c.raw; return ' ' + modelName(p.id) + ': ' + rangeText(ranges[p.id]) + ' · ' + fmt(p.y) + L(' vehicles', ' คัน'); };
    so.onClick = function (e, els) { if (els.length) location.hash = '#/model/' + pts[els[0].index].id + filterQuery(); };
    document.getElementById('priceScatter').dataset.exportNote = priceCanvas.dataset.exportNote;
    if (charts.priceScatter) charts.priceScatter.destroy();
    charts.priceScatter = createChart(document.getElementById('priceScatter'), {
      type: 'scatter', options: so, plugins: [{ id: 'ptLabels', afterDatasetsDraw: function (ch) {
        var ctx = ch.ctx, meta = ch.getDatasetMeta(0), area = ch.chartArea, boxes = [];
        var dots = meta.data.map(function (pt) { return { l: pt.x - 7, r: pt.x + 7, t: pt.y - 7, b: pt.y + 7 }; });   // labels avoid other models' dots too
        ctx.save(); ctx.fillStyle = css('--ink-2'); ctx.font = '11px ' + css('--font');
        pts.map(function (p, i) { return i; }).sort(function (a, b) { return pts[b].y - pts[a].y; }).forEach(function (i) {
          var pt = meta.data[i], text = D.modelInfo[pts[i].id].name, w = ctx.measureText(text).width;
          var right = { l: pt.x + 7, r: pt.x + 9 + w, t: pt.y - 6, b: pt.y + 7 }, left = { l: pt.x - 9 - w, r: pt.x - 7, t: pt.y - 6, b: pt.y + 7 };
          function hit(bx, o) { return bx.l < o.r && bx.r > o.l && bx.t < o.b && bx.b > o.t; }
          function free(bx) { return bx.l >= 0 && bx.r <= ch.width && !boxes.some(function (o) { return hit(bx, o); }) && !dots.some(function (o, j) { return j !== i && hit(bx, o); }); }
          var bx = free(right) ? right : free(left) ? left : null;
          if (!bx) return;   // no room: the name is still in the tooltip and the table
          boxes.push(bx);
          ctx.fillText(text, bx.l, pt.y + 4);
        });
        ctx.restore();
      } }],
      data: { datasets: [{ data: pts, backgroundColor: css('--accent'), borderColor: css('--surface'), borderWidth: 2, pointRadius: 6, pointHoverRadius: 8 }] }
    });

    var picker = document.getElementById('budgetBand'), max = document.getElementById('budgetMax');
    picker.replaceChildren(el('option', { value: 'all' }, L('All recorded prices', 'ราคาที่บันทึกทั้งหมด')));
    PRICE_BANDS.forEach(function (b, i) { picker.appendChild(el('option', { value: String(i) }, b[2])); });
    picker.value = budget.band;
    max.value = budget.max === null ? '' : budget.max;
    picker.onchange = max.oninput = function () {
      budget.band = picker.value;
      budget.max = budgetLimit(max.valueAsNumber);
      syncHash();
      showBudget();
    };
    showBudget();

    function showBudget() {
      var q = new URLSearchParams(filterQuery()), limits = PRICE_BANDS[+budget.band] || [0, Infinity];
      var cap = Math.min(limits[1] - 1, budget.max === null ? Infinity : budget.max);
      var find = document.getElementById('openFinder');
      find.hidden = cap < limits[0];
      if (limits[0]) q.set('min', limits[0]);
      if (isFinite(cap)) q.set('max', cap);
      find.href = '#/finder?' + q;
      var scope = budget.band === 'all' ? priced : band[+budget.band].models;
      var ids = scope.filter(function (id) { return units[id] > 0 && (budget.max === null || ranges[id][0] <= budget.max); })
        .sort(function (a, b) { return units[b] - units[a]; });
      var box = document.getElementById('budgetModels');
      var status = document.getElementById('budgetResult');
      box.replaceChildren();
      if (!ids.length) {
        status.textContent = L('No priced models have registrations in this range. Choose another price band or period.', 'ไม่พบยอดจดทะเบียนของรุ่นที่มีราคาในช่วงนี้ ลองเลือกช่วงราคาหรือช่วงเวลาอื่น');
        return;
      }
      status.textContent = L('Showing ', 'แสดง ') + Math.min(10, ids.length) + L(' of ', ' จาก ') + ids.length + L(' models by registrations.', ' รุ่น เรียงตามยอดจดทะเบียน');
      box.appendChild(el('h3', {}, L('Models with the most registrations', 'รุ่นที่จดทะเบียนมากที่สุด')));
      var rows = ids.slice(0, 10).map(function (id) {
        return add(el('tr'), add(el('td'), link(hrefFor('m', id), modelName(id))),
          el('td', { class: 'n' }, baht(ranges[id][0])), el('td', { class: 'n' }, fmt(units[id])));
      });
      box.appendChild(add(el('div', { class: 'table-wrap' }), table([[L('Model', 'รุ่น')], [L('Starting price (THB)', 'ราคาเริ่มต้น (บาท)'), 1], [L('Registrations (vehicles)', 'ยอดจดทะเบียน (คัน)'), 1]], rows)));
      if (ids.length > 1) box.appendChild(link(compareHref('m', ids.slice(0, 3)), L('Compare the first ', 'เปรียบเทียบ ') + Math.min(3, ids.length) + L(' models', ' รุ่นแรก'), 'btn'));
    }
  }

  // ----- launches page: models whose first registration falls in the selected range -----
  // A few vehicles are often registered months before a model's real launch (imports, test cars).
  // Launch = first month with at least 20 units and at least 3% of the model's best month.
  function launchMonth(id) {
    var rows = D.modelRows[id], ps = okPeriods(), peak = 0;
    ps.forEach(function (p) { if (rows[p]) peak = Math.max(peak, +rows[p].units); });
    var floor = Math.max(20, 0.03 * peak), pre = 0;
    for (var i = 0; i < ps.length; i++) {
      var v = rows[ps[i]] ? +rows[ps[i]].units : 0;
      if (v >= floor) return { start: ps[i], pre: pre, firstSeen: pre ? firstSeen(rows, ps) : ps[i] };
      pre += v;
    }
    return null;
  }
  function firstSeen(rows, ps) { for (var i = 0; i < ps.length; i++) if (rows[ps[i]] && +rows[ps[i]].units > 0) return ps[i]; return null; }
  var LA = { mode: 'cum' };
  function renderLaunches(idx) {
    var months = selectedMonths(), cats = selCats(), all = okPeriods(), first = all[0];
    var launches = Object.keys(D.modelRows).map(function (id) { var l = launchMonth(id); return l && { id: id, start: l.start, pre: l.pre, seen: l.firstSeen }; })
      .filter(function (x) { return x && x.seen > shiftMonth(first, 2) && months.indexOf(x.start) >= 0; });
    launches.forEach(function (x) {
      var i = all.indexOf(x.start);
      x.curve = [];
      for (var k = 0; k < 12; k++) {
        var p = all[i + k];
        if (!p) break;
        var s = idx[p] && idx[p].m[x.id], v = 0;
        if (s) cats.forEach(function (c) { v += s[c] || 0; });
        x.curve.push(v);
      }
      x.first3 = x.curve.slice(0, 3).reduce(function (a, b) { return a + b; }, 0);
      x.first6 = x.curve.slice(0, 6).reduce(function (a, b) { return a + b; }, 0);
      x.total = (sumById(idx, 'm', all.slice(i), cats)[x.id]) || 0;
    });
    launches = launches.filter(function (x) { return x.total > 0; });
    // The chart compares like with like: models with at least 3 months since launch, ranked by those first 3 months.
    // (Ranking by 6 months mixed full 6-month totals with 3- or 4-month totals of the newest models.)
    var top = launches.filter(function (x) { return x.curve.length >= 3 && x.first3 > 0; })
      .sort(function (a, b) { return b.first3 - a.first3; }).slice(0, 8);
    var cum = LA.mode === 'cum';
    var o = baseOptions();
    o.scales.y.ticks.callback = kTicks;
    o.scales.y.title = { display: true, text: cum ? L('Cumulative registrations', 'ยอดจดทะเบียนสะสม') : L('Registrations per month', 'ยอดจดทะเบียนต่อเดือน'), color: css('--muted') };
    o.scales.x.title = { display: true, text: L('Months since launch', 'เดือนที่นับจากเดือนเปิดตัว'), color: css('--muted') };
    o.plugins.tooltip.callbacks.title = function (items) { return L('Month ', 'เดือนที่ ') + items[0].label; };
    o.plugins.tooltip.callbacks.label = function (c) { return ' ' + c.dataset.label + ': ' + fmt(c.raw) + L(' vehicles', ' คัน'); };
    lineLegend(o);
    if (charts.launch) charts.launch.destroy();
    var canvas = document.getElementById('launchChart'), empty = document.getElementById('launchEmpty');
    canvas.parentNode.hidden = !top.length;
    canvas.parentNode.style.height = canvas.parentNode.clientWidth < 560 ? 260 + 22 * top.length + 'px' : '';   // room for one legend line per model on phones
    empty.hidden = !!top.length;
    empty.textContent = launches.length ? L('No new model has 3 months of data under these filters yet; see the table below', 'ยังไม่มีรุ่นใหม่ที่มีข้อมูลครบ 3 เดือนในตัวกรองนี้ ดูรายการได้ในตารางด้านล่าง')
      : L('No model launched in the selected period; try a longer range', 'ไม่มีรุ่นที่เริ่มมีทะเบียนในช่วงที่เลือก ลองเลือกช่วงที่ยาวขึ้น');
    canvas.dataset.dimension = 'launch';
    canvas.dataset.exportNote = LA.mode === 'cum' ? L('Cumulative since first registration', 'สะสมตั้งแต่เริ่มจดทะเบียน') : L('Monthly since first registration', 'รายเดือนนับจากเริ่มจดทะเบียน');
    if (top.length) charts.launch = createChart(canvas, {
      type: 'line', options: o,
      data: { labels: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], datasets: top.map(function (x, i) {
        var run = 0, data = cum ? x.curve.map(function (v) { return (run += v); }) : x.curve;
        return { label: modelName(x.id) + ' (' + monthLabel(x.start) + ')', data: data, borderColor: seriesColor(i), backgroundColor: seriesColor(i),
          borderWidth: 2, pointRadius: lonePoint(data), pointHoverRadius: 5, tension: 0 };   // straight segments: no curve overshooting the data
      }) }
    });
    document.getElementById('launchNote').textContent = L(
      'Models launched in the selected period (models present since the start of the data, Jan 2021, are left out) · the chart compares the 8 with the most vehicles in their first 3 months, among models launched at least 3 months ago · ' +
      'the "launch month" comes from whole-country, all-type registrations: the first month with at least 20 vehicles and at least 3% of the model\'s best month (earlier registrations are under "Registered before launch"); it is not the official launch date · ' +
      'the vehicle types and area you select change the vehicle counts only',
      'รุ่นที่เปิดตัวในช่วงที่เลือก (ไม่นับรุ่นที่มีตั้งแต่ต้นข้อมูล ม.ค. 2564) · กราฟเทียบ 8 รุ่นที่ยอด 3 เดือนแรกสูงสุด เฉพาะรุ่นที่เปิดตัวมาแล้วอย่างน้อย 3 เดือน · ' +
      '"เดือนเปิดตัว" คิดจากยอดทั้งประเทศทุกประเภทรถ: เดือนแรกที่มีอย่างน้อย 20 คันและไม่ต่ำกว่า 3% ของเดือนสูงสุดของรุ่นนั้น (ทะเบียนก่อนหน้านั้นอยู่ในคอลัมน์ "ทะเบียนก่อนเปิดตัว") ไม่ใช่วันเปิดตัวทางการ · ' +
      'ประเภทรถและพื้นที่ที่เลือกเปลี่ยนเฉพาะจำนวนคัน');
    var trs = launches.sort(function (a, b) { return b.start.localeCompare(a.start) || b.first3 - a.first3; }).map(function (x) {
      return add(el('tr'), add(el('td', { class: 'name' }), link('#/model/' + x.id + filterQuery(), modelName(x.id))), el('td', {}, monthLabel(x.start, true)),
        el('td', { class: 'n' }, String(all.length - all.indexOf(x.start))), el('td', { class: 'n' }, fmt(x.first3)),
        el('td', { class: 'n' }, x.curve.length >= 6 ? fmt(x.first6) : '—'), el('td', { class: 'n' }, fmt(x.total)),
        el('td', { class: 'n' }, x.pre ? fmt(x.pre) + L(' (since ', ' (ตั้งแต่ ') + monthLabel(x.seen) + ')' : '—'),
        el('td', { class: 'n' }, rangeText(priceRange(x.id), x.id)));
    });
    var box = document.getElementById('launchTable');
    box.textContent = '';
    box.appendChild(trs.length ? table([[L('Model', 'รุ่น')], [L('Launch month', 'เดือนเปิดตัว')], [L('Months', 'จำนวนเดือน'), 1], [L('First 3 months', '3 เดือนแรก'), 1], [L('First 6 months', '6 เดือนแรก'), 1], [L('Total to date', 'รวมถึงปัจจุบัน'), 1], [L('Registered before launch', 'ทะเบียนก่อนเปิดตัว'), 1], [L('Price', 'ราคา'), 1]], trs)
      : el('p', { class: 'note empty-state' }, L('No model launched in the selected period; try a longer range', 'ไม่มีรุ่นที่เริ่มมีทะเบียนในช่วงที่เลือก ลองเลือกช่วงที่ยาวขึ้น')));
  }

  // ----- powertrain page: fuel types from the DLT brand x fuel file -----
  var FUELS = [['bev', L('Battery electric (BEV)', 'ไฟฟ้า (BEV)')], ['phev', L('Plug-in hybrid (PHEV)', 'ปลั๊กอินไฮบริด (PHEV)')], ['hev', L('Hybrid (HEV)', 'ไฮบริด (HEV)')], ['petrol', L('Petrol', 'เบนซิน')], ['diesel', L('Diesel', 'ดีเซล')], ['gas', L('Gas (LPG/CNG)', 'ก๊าซ (LPG/CNG)')]];
  function fuelMix(idx, months, cats) {
    var s = sumById(idx, 'f', months, cats), o = {};
    FUELS.forEach(function (f) { o[f[0]] = s[f[0]] || 0; });
    return o;
  }
  function drawFuelMix(key, canvas, labels, per, tot) {
    stackedArea(key, canvas, labels, FUELS.map(function (f, i) {
      return { label: f[1], color: fuelColor(f[0]), data: per.map(function (o, j) { return tot[j] ? 100 * o[f[0]] / tot[j] : 0; }) };
    }), { units: FUELS.map(function (f) { return per.map(function (o) { return o[f[0]]; }); }) });
  }
  function renderPowertrain(idx) {
    var b = buckets(), cats = selCats(), months = selectedMonths();
    var per = b.order.map(function (k) { return fuelMix(idx, b.months[k], cats); }), tot = per.map(sumValues);
    drawFuelMix('fuel', document.getElementById('fuelChart'), b.labels, per, tot);

    var cur = fuelMix(idx, months, cats), pm = priorMonths(months);
    var prevOk = priorOk(months), prev = prevOk ? fuelMix(idx, pm, cats) : null;
    var ct = sumValues(cur), pt = prev ? sumValues(prev) : 0;
    document.getElementById('openEV').href = '#/ev' + filterQuery();
    document.getElementById('fuelCompare').href = compareHref('m', []);
    var first = per[0], last = per[per.length - 1];
    document.getElementById('bevTrend').textContent = tot[0] && tot[tot.length - 1]
      ? L('Battery-electric share · ', 'สัดส่วนรถไฟฟ้าล้วน · ') +
        b.labels[0] + ' ' + (100 * first.bev / tot[0]).toFixed(1) + '% · ' +
        b.labels[b.labels.length - 1] + ' ' + (100 * last.bev / tot[tot.length - 1]).toFixed(1) + '%'
      : L('No fuel totals for one or more periods. Try a wider range.', 'บางช่วงเวลาไม่มีข้อมูลเชื้อเพลิง ลองเลือกช่วงเวลาที่ยาวขึ้น');
    var box = document.getElementById('fuelStats');
    box.textContent = '';
    FUELS.forEach(function (f, i) {
      var share = ct ? 100 * cur[f[0]] / ct : 0, ps = pt ? 100 * prev[f[0]] / pt : null;
      var st = add(el('div', { class: 'stat' }), el('span', { class: 'label' }, f[1]), el('span', { class: 'value' }, share.toFixed(1) + '%'),
        el('span', { class: 'detail ' + (ps === null ? '' : ptsClass(share - ps)) },
          (ps === null ? '' : ptsText(share - ps) + ' · ') + fmt(cur[f[0]]) + L(' vehicles', ' คัน')));
      st.style.borderLeftColor = fuelColor(f[0]);
      box.appendChild(st);
    });
    basisNote(box, months, prevOk);

    // BEV brands: top 10 by battery-electric registrations in the range
    var bf = sumById(idx, 'bf', months, cats), bev = bevByBrand(bf), bevTot = sumValues(bev);
    var topBev = sortedIds(bev).slice(0, 12);
    document.getElementById('bevChart').dataset.dimension = 'brand';
    hbar('bevRank', document.getElementById('bevChart'), topBev.map(brandLabel), topBev.map(function (id) { return bev[id]; }),
      topBev.map(function (id) { return fmt(bev[id]) + L(' vehicles · ', ' คัน · ') + (100 * bev[id] / bevTot).toFixed(1) + L('% of BEV', '% ของ BEV'); }),
      function (i) { location.hash = '#/brand/' + topBev[i] + filterQuery(); },
      topBev.map(function (id) { return fmt(bev[id]) + ' · ' + (100 * bev[id] / bevTot).toFixed(0) + '%'; }), fuelColor('bev'));

    // powertrain mix of the 12 biggest brands
    var brandTot = sumById(idx, 'b', months, cats), top = sortedIds(brandTot).slice(0, 12);
    var o = baseOptions();
    o.indexAxis = 'y';
    o.scales.x.stacked = true; o.scales.y.stacked = true; o.scales.x.max = 100;
    o.scales.x.ticks.callback = function (v) { return v + '%'; };
    o.scales.y.grid = { display: false };
    o.interaction = { mode: 'index', intersect: false, axis: 'y' };
    o.plugins.tooltip.callbacks.label = function (c) { return c.raw ? ' ' + c.dataset.label + ': ' + c.raw.toFixed(1) + '%' : null; };
    Object.assign(document.getElementById('brandFuelChart').dataset, { dimension: 'brand', unit: 'share' });
    if (charts.brandFuel) charts.brandFuel.destroy();
    document.getElementById('brandFuelChart').parentNode.style.height = (60 + 30 * top.length) + 'px';
    charts.brandFuel = createChart(document.getElementById('brandFuelChart'), {
      type: 'bar', options: o, plugins: [segLabels],
      data: { labels: top.map(brandLabel), datasets: FUELS.map(function (f, i) {
        return { label: f[1], backgroundColor: fuelColor(f[0]), borderColor: css('--surface'), borderWidth: { right: 1 }, borderSkipped: false, barPercentage: 0.75,
          data: top.map(function (id) { return brandTot[id] ? 100 * (bf[id + '|' + f[0]] || 0) / brandTot[id] : 0; }) };
      }) }
    });

    // by region
    renderRegionalChart(document.getElementById('fuelRegionChart').parentNode, function (groups) {
      var gt = groupTotals(groups, 'f', months, cats);
      var ro = baseOptions();
      ro.indexAxis = 'y';
      ro.scales.x.stacked = true; ro.scales.y.stacked = true; ro.scales.x.max = 100;
      ro.scales.x.ticks.callback = function (v) { return v + '%'; };
      ro.scales.y.grid = { display: false };
      ro.interaction = { mode: 'index', intersect: false, axis: 'y' };
      ro.plugins.tooltip.callbacks.label = function (c) { return ' ' + c.dataset.label + ': ' + c.raw.toFixed(1) + '%'; };
      document.getElementById('fuelRegionChart').dataset.unit = 'share';
      if (charts.fuelRegion) charts.fuelRegion.destroy();
      charts.fuelRegion = createChart(document.getElementById('fuelRegionChart'), {
        type: 'bar', options: ro, plugins: [segLabels],
        data: { labels: REGION_GROUPS.map(function (r) { return r[1]; }), datasets: FUELS.map(function (f, i) {
          return { label: f[1], backgroundColor: fuelColor(f[0]), borderColor: css('--surface'), borderWidth: { right: 1 }, borderSkipped: false, barPercentage: 0.75,
            data: REGION_GROUPS.map(function (r) { var t = sumValues(gt[r[0]]); return t ? 100 * (gt[r[0]][f[0]] || 0) / t : 0; }) };
        }) }
      });
    });
  }

  // ---------- detail pages (brand, model, compare) follow the shared filters ----------
  // Units, share and rank of one brand or model within the selected area, months and categories.
  function standing(idx, kind, id, months, cats) {
    var cur = sumById(idx, kind, months, cats), total = sumValues(sumById(idx, 'b', months, cats));
    var ids = sortedIds(cur), pm = priorMonths(months);
    var prev = priorOk(months) ? sumById(idx, kind, pm, cats) : null;
    return {
      prior: priorText(months, 'noun'), priorShort: priorText(months, 'short'),
      units: cur[id] || 0, total: total, share: total ? 100 * (cur[id] || 0) / total : 0,
      rank: cur[id] ? ids.indexOf(id) + 1 : null, of: ids.length,
      prev: prev ? prev[id] || 0 : null,
      prevRank: prev && prev[id] ? sortedIds(prev).indexOf(id) + 1 : null,
      yoy: prev && prev[id] ? 100 * ((cur[id] || 0) - prev[id]) / prev[id] : null
    };
  }
  function seriesFor(idx, kind, id, b, cats) {
    return b.order.map(function (k) { return sumById(idx, kind, b.months[k], cats)[id] || 0; });
  }
  function prevSeriesFor(idx, kind, id, b, cats) {
    return b.order.map(function (k) {
      var pm = b.months[k].map(function (p) { return shiftMonth(p, -12); });
      return pm.every(function (p) { return D.okSet[p]; }) ? sumById(idx, kind, pm, cats)[id] || 0 : null;
    });
  }
  function lastYearMark(c) { var bar = c.chart.getDatasetMeta(0).data[c.dataIndex]; return bar && bar.width ? bar.width / 2 + 3 : 8; }
  function barsVsLastYear(key, root, title, name, labels, values, prev) {
    var c = card(title, name);
    var box = add(el('div', { class: 'chart-box' }), el('canvas', { 'aria-label': title + ' ' + name, 'data-export-key': key }));
    c.appendChild(box); root.appendChild(c);
    var o = baseOptions();
    o.scales.y.ticks.callback = kTicks;
    o.plugins.tooltip.callbacks.label = function (ctx) { return ctx.raw === null ? null : ' ' + ctx.dataset.label + ': ' + fmt(ctx.raw) + L(' vehicles', ' คัน'); };
    charts[key] = createChart(box.firstChild, {
      data: { labels: labels, datasets: [
        { type: 'bar', label: name, data: values, backgroundColor: css('--accent'), borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'start', maxBarThickness: 34, order: 2 },
        { type: 'line', label: L('Same period last year', 'ช่วงเดียวกันปีก่อน'), data: prev, showLine: false, pointStyle: 'line',
          pointRadius: lastYearMark, pointHoverRadius: lastYearMark, pointBorderWidth: 2.5, pointHoverBorderWidth: 3.5, borderColor: css('--ink'), backgroundColor: css('--ink'), order: 0 }
      ] },
      options: o
    });
  }
  function regionBreakdown(key, root, kind, id, name, months, cats) {
    var c = card(L('By region', 'แยกตามภูมิภาค'), name, L('Period and categories follow the filters, all regions shown · % is the share of ', 'ช่วงเวลาและประเภทรถตามตัวกรอง แสดงทุกภูมิภาค · % คือส่วนแบ่งของ ') + name + L(' in that region\'s market', ' ในตลาดภาคนั้น'));
    var box = add(el('div', { class: 'chart-box' }), el('canvas', { 'aria-label': L('Registrations of ', 'ยอดจดทะเบียนของ ') + name + L(' by region', ' แยกตามภูมิภาค'), 'data-dimension': 'region', 'data-export-key': key }));
    c.appendChild(box); root.appendChild(c);
    renderRegionalChart(box, function (groups) {
      var gt = groupTotals(groups, kind, months, cats), bt = groupTotals(groups, 'b', months, cats);
      var vals = REGION_GROUPS.map(function (r) { return gt[r[0]][id] || 0; });
      var shares = REGION_GROUPS.map(function (r, i) { var t = sumValues(bt[r[0]]); return t ? 100 * vals[i] / t : 0; });
      if (!box.isConnected) return;
      hbar(key, box.firstChild, REGION_GROUPS.map(function (r) { return r[1]; }), vals,
        vals.map(function (v, i) { return fmt(v) + L(' vehicles · ', ' คัน · ') + shares[i].toFixed(1) + '%'; }), null,
        vals.map(function (v, i) { return fmt(v) + ' · ' + shares[i].toFixed(1) + '%'; }));
    });
  }
  function rankText(s, what) {
    if (!s.rank) return L('No registrations under these filters', 'ไม่มียอดในตัวกรองนี้');
    var t = L('Rank ', 'อันดับ ') + s.rank + L(' of ', ' จาก ') + s.of + ' ' + what;
    if (s.prevRank) t += s.prevRank === s.rank ? L(' (unchanged vs ', ' (เท่าเดิมเมื่อเทียบกับ') + s.prior + ')' : L(' (was ', ' (เดิมอันดับ ') + s.prevRank + L(' in ', ' ใน') + s.prior + ')';
    return t;
  }

  // Personal workspace. Keep saved filters and dashboards as shareable routes.
  var boardsKey = 'thai-auto-data.boards', recentKey = 'thai-auto-data.recent';
  var monthKey = 'thai-auto-data.seenMonth', introKey = 'thai-auto-data.intro';
  function readList(key) {
    try {
      var items = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(items)) return items.filter(function (v) {
        return v && typeof v.name === 'string' && typeof v.hash === 'string' && v.hash.startsWith('#/');
      });
    } catch (e) {}
    return [];
  }
  function writeList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); return true; }
    catch (e) { flash(L('Browser storage unavailable', 'ไม่สามารถบันทึกในเบราว์เซอร์นี้')); return false; }
  }
  function action(text, fn, primary) {
    var btn = el('button', { type: 'button', class: primary ? 'btn discover-action' : 'btn' }, text);
    btn.onclick = fn;
    return btn;
  }
  function rememberPage(page) {
    if (page === 'personal' || !location.hash.startsWith('#/')) return;
    var nav = document.querySelector('.side-nav [data-nav="' + page + '"]');
    var name = nav ? nav.textContent : page === 'brand' ? brandLabel(D.detailArg) : modelName(D.detailArg);
    if (page === 'compare' && D.detailArg) {
      var req = parseCompareArg(D.detailArg);
      name = req.ids.filter(function (id) { return cmpKnown(req.kind,id); }).slice(0,MAX_COMPARE)
        .map(function (id) { return nameFor(req.kind,id); }).join(' / ') || name;
    }
    var hash = viewHash(location.hash);
    var list = readList(recentKey).filter(function (entry) { return entry.hash.split('?')[0] !== hash.split('?')[0]; });
    list.unshift({ name: name, hash: hash });
    try { localStorage.setItem(recentKey, JSON.stringify(list.slice(0,12))); } catch (e) {}
  }
  function routeList(key) {
    var box = el('div', { class: 'route-list' });
    function draw() {
      box.replaceChildren();
      var list = readList(key);
      if (!list.length) add(box, el('p', { class: 'note' }, L('No saved items yet', 'ยังไม่มีรายการ')));
      list.forEach(function (v) {
        var a = link(v.hash + (v.hash.includes('?') ? '&' : '?') + 'lang=' + LANG, v.name);
        a.onclick = function () { if (appDialog.open) appDialog.close(); };
        add(box, add(el('div', { class: 'controls' }), a, action(L('Remove','ลบ'), function () {
          if (!confirm(L('Remove ', 'ลบ ') + v.name + '?')) return;
          writeList(key, readList(key).filter(function (r) { return r.hash !== v.hash || r.name !== v.name; }));
          draw();
        })));
      });
    }
    draw(); return box;
  }
  document.getElementById('manageBoards').onclick = function () {
    var input = el('input', { required: '', maxlength: 60, placeholder: L('Dashboard name', 'ชื่อแดชบอร์ด'), 'aria-label': L('Dashboard name', 'ชื่อแดชบอร์ด') });
    var form = el('form', { class: 'controls' });
    add(form, input, el('button', { class: 'btn discover-action' }, L('Save current', 'บันทึกชุดนี้')));
    var list = routeList(boardsKey);
    form.onsubmit = function (e) {
      e.preventDefault();
      var name = input.value.trim(), existing = readList(boardsKey);
      if (!name) return input.focus();
      if (existing.some(function (v) { return v.name === name; }) && !confirm(L('Replace ', 'แทนที่ ') + name + '?')) return;
      var next = existing.filter(function (v) { return v.name !== name; });
      next.unshift({ name: name, hash: viewHash(location.hash) });
      if (!writeList(boardsKey,next)) { appStatus.textContent = L('Could not save', 'บันทึกไม่สำเร็จ'); return; }
      var fresh = routeList(boardsKey); list.replaceWith(fresh); list = fresh; input.value = '';
    };
    openPanel(L('My dashboards', 'ชุดแดชบอร์ดของฉัน'), el('p', { class: 'note' }, L('Save chart order and filters together. Use the same name to update.', 'บันทึกลำดับกราฟพร้อมตัวกรอง ใช้ชื่อเดิมเพื่ออัปเดต')), form, list);
  };
  function tour() {
    var steps = [
      ['overview', L('Find brands or models with search. Preview market totals in Filters before applying.', 'ใช้ช่องค้นหายี่ห้อหรือรุ่น กดตัวกรองเพื่อดูยอดก่อนเลือกใช้')],
      ['finder', L('Choose a budget and driving needs. Star vehicles to compare them on your watchlist.', 'ระบุงบกับรูปแบบการใช้รถ แล้วกดดาวเพื่อเปรียบเทียบในรายการโปรด')],
      ['dashboard', L('Customize your chart order and save named dashboards for different filters.', 'จัดลำดับกราฟและบันทึกชื่อแดชบอร์ดหลายชุดพร้อมตัวกรอง')],
      ['personal', L('Check monthly changes and export a backup before moving browsers.', 'ดูความเปลี่ยนแปลงรายเดือนและสำรองการตั้งค่าก่อนเปลี่ยนเบราว์เซอร์')]
    ];
    var i = 0;
    function draw() {
      var step = steps[i], nav = document.querySelector('[data-nav="' + step[0] + '"]');
      var open = link(nav.getAttribute('href'), nav.textContent + ' →', 'btn');
      open.onclick = function () { appDialog.close(); };
      var next = action(i === steps.length-1 ? L('Finish','เสร็จสิ้น') : L('Next','ถัดไป'), function () {
        if (++i === steps.length) appDialog.close(); else draw();
      }, true);
      openPanel((i+1) + ' / ' + steps.length + ' · ' + nav.textContent, el('p', {}, step[1]),
        add(el('div',{class:'controls'}), i && action(L('Back','ย้อนกลับ'),function () { i--; draw(); }), open, next));
      next.focus();
    }
    draw();
  }
  function initPersonal() {
    var notice = document.getElementById('dataUpdate'), last = lastOk();
    try {
      var seen = localStorage.getItem(monthKey);
      if (!seen) localStorage.setItem(monthKey, last);
      if (seen && seen < last) {
        notice.hidden = false;
        notice.firstChild.textContent += ' · ' + monthLabel(last,true) + ' →';
      }
      if (!localStorage.getItem(introKey)) {
        var start = action(L('Quick tour', 'แนะนำการใช้งาน'), tour);
        start.id = 'startTour';
        document.getElementById('homeHeading').appendChild(start);
        localStorage.setItem(introKey,'1');
      }
    } catch (e) {}
  }
  function preferences() {
    var box = card(L('Preferences backup', 'สำรองการตั้งค่า'), '', L('Favorites, saved views, dashboards, theme, language and navigation. A restore replaces these settings. History is excluded.',
      'สำรองรายการโปรด มุมมอง แดชบอร์ด ธีม ภาษา และเมนู การนำเข้าจะแทนที่การตั้งค่าเหล่านี้ ไม่รวมประวัติการเข้าชม'));
    var status = el('p', { class: 'note', role: 'status' });
    var file = el('input', { type: 'file', accept: '.json,application/json', hidden: '' });
    var themeKey = 'thai-auto-data.theme', sideKey = 'thai-auto-data.sidebar';
    var keys = [favoriteKey, viewKey, boardsKey, layoutKey, themeKey, sideKey, navKey, 'lang'];
    function snapshotSettings() {
      return Object.fromEntries(keys.map(function (key) { return [key, key === 'lang' ? LANG : localStorage.getItem(key)]; }));
    }
    function invalid() { status.textContent = L('Check the backup file and browser storage.', 'ตรวจสอบไฟล์สำรองและสิทธิ์จัดเก็บของเบราว์เซอร์'); }
    var save = action(L('Export JSON', 'ส่งออก JSON'), function () {
      try {
        var data = JSON.stringify({ version: 1, settings: snapshotSettings() }, null, 2);
        var url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
        var a = el('a', { href: url, download: 'thai-auto-preferences.json' });
        a.click(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      } catch (e) { invalid(); }
    }, true);
    function validate(key, value) {
      if (value === null && key !== 'lang') return true;
      if (typeof value !== 'string') return false;
      if (key === themeKey) return ['light','dark'].includes(value);
      if (key === sideKey) return ['compact','full'].includes(value);
      if (key === 'lang') return ['th','en'].includes(value);
      if (key === navKey) return !value || value.split(',').every(function (k) { return /^nav-(home|market|cars|energy|data)$/.test(k); });
      if (key === layoutKey) return value.split(',').every(function (k) { return Object.hasOwn(widgetTitles,k); });
      var entries = JSON.parse(value);
      return Array.isArray(entries) && entries.every(function (v) {
        if (key === favoriteKey) return typeof v === 'string' && /^[bm]:/.test(v) && cmpKnown(v[0],v.slice(2));
        return v && typeof v.name === 'string' && v.name.length <= 80 && typeof v.hash === 'string' &&
          v.hash.startsWith('#/') && (key !== boardsKey || v.hash.startsWith('#/dashboard?'));
      });
    }
    function restore(settings) {
      keys.forEach(function (k) {
        if (settings[k] === null) localStorage.removeItem(k); else localStorage.setItem(k,settings[k]);
      });
    }
    file.onchange = async function () {
      var f = file.files[0]; file.value = '';
      if (!f) return;
      try {
        if (f.size > 2000000) return invalid();
        var backup = JSON.parse(await f.text());
        if (backup.version !== 1 || !keys.every(function (k) { return validate(k,backup.settings[k]); })) return invalid();
        if (!confirm(L('Replace saved preferences and reload?', 'แทนที่การตั้งค่าและโหลดหน้าใหม่หรือไม่'))) return;
        var old = snapshotSettings();
        try { restore(backup.settings); } catch (e) { restore(old); throw e; }
        setLang(backup.settings.lang);
      } catch (e) { invalid(); }
    };
    return add(box, add(el('div',{class:'controls'}), save, action(L('Import JSON','นำเข้า JSON'), function () { file.click(); }), file),status);
  }
  function renderPersonal(idx) {
    var last = lastOk(), previous = shiftMonth(last,-1), current = D.marketBy[last];
    var root = document.getElementById('personal');
    var update = card(L('Monthly updates','อัปเดตประจำเดือน'), monthLabel(last,true),
      L('National registrations · All categories · Compared with the previous month','ยอดทั่วประเทศ รวมทุกหมวด เทียบกับเดือนก่อน'));
    add(update.head, action(L('Quick tour','แนะนำการใช้งาน'),tour));
    add(update, add(el('div',{class:'tiles'}),
      tile(L('Registrations','จดทะเบียนใหม่'),fmt(current.total),monthLabel(last,true)),
      tile(L('Monthly change','เทียบเดือนก่อน'),pctText(current.mom_pct)),
      tile(L('Annual change','เทียบปีก่อน'),pctText(current.yoy_pct))),
      link('#/report?month='+last+'&lang='+LANG,L('Monthly report →','เปิดรายงานรายเดือน →'),'btn'));
    var alerts = card(L('Watchlist alerts','ความเคลื่อนไหวรายการโปรด'),'',L('National · Latest complete month vs previous month','ทั่วประเทศ · เดือนล่าสุดที่ข้อมูลครบเทียบเดือนก่อน'));
    var values = {};
    ['b','m'].forEach(function (kind) {
      var cats = Object.keys(M.cats);
      values[kind] = [sumById(idx,kind,[previous],cats),sumById(idx,kind,[last],cats)];
    });
    var rows = Array.from(favorites,function (key) {
      var kind = key[0], id = key.slice(2), counts = values[kind], x = counts[0][id] || 0, y = counts[1][id] || 0;
      var href = (kind === 'b' ? '#/brand/' : '#/model/') + id + '?lang=' + LANG + '&range=custom&from=' + last + '&to=' + last;
      return add(el('tr'),add(el('td'),link(href,nameFor(kind,id))),el('td',{class:'n'},D.okSet[previous] ? fmt(x) : '—'),
        el('td',{class:'n'},fmt(y)),el('td',{class:'n '+ptsClass(y-x)},D.okSet[previous] ? signedUnits(y-x) : '—'),pctCell(x ? rate(y,x) : ''));
    });
    if (rows.length) add(alerts, add(el('div',{class:'table-wrap'}), table([[L('Favorite','รายการโปรด')],[monthLabel(previous),1],[monthLabel(last),1],['Δ',1],['%',1]],rows)));
    else add(alerts, link('#/ranking',L('Star brands or models to track them →','กดดาวที่ยี่ห้อหรือรุ่นเพื่อเริ่มติดตาม →')));
    var history = card(L('Recently viewed','ดูล่าสุด'));
    add(history.head, action(L('Clear history','ล้างประวัติ'),function () {
      if (confirm(L('Clear recent history?', 'ล้างประวัติการเข้าชมหรือไม่')) && writeList(recentKey,[])) renderPersonal(idx);
    }));
    add(history,routeList(recentKey));
    var boards = card(L('Dashboards','ชุดแดชบอร์ด'));
    add(boards,routeList(boardsKey),link('#/dashboard',L('Manage dashboards →','จัดการชุดแดชบอร์ด →'),'btn'));
    root.replaceChildren(update,alerts,boards,history,preferences());
    try {
      if ((localStorage.getItem(monthKey) || '') < last) localStorage.setItem(monthKey,last);
      document.getElementById('dataUpdate').hidden = true;
    } catch (e) {}
  }

  function renderQuality(idx) {
    var root = document.getElementById('quality'), last = lastOk(), current = D.marketBy[last];
    var filled = okPeriods(), models = Object.keys(D.modelInfo), verified = Object.keys(verifiedRanges()).length;
    var scope = L('National · All categories','ทั่วประเทศ · ทุกประเภทรถ');
    var head = card(L('Data coverage','ความครบถ้วนของข้อมูล'),monthLabel(last,true),scope);
    add(head,add(el('div',{class:'tiles'}),
      tile(L('Complete months','เดือนที่ข้อมูลครบ'),filled.length + ' / ' + (D.market.length + D.provisional.length),monthLabel(filled[0],true)+' – '+monthLabel(last,true)),
      tile(L('Model match','จับคู่รุ่นสำเร็จ'),shareText(+current.total - +current.unmatched_model_units,+current.total),fmt(current.unmatched_model_units)+L(' unmatched',' คันที่ไม่พบรุ่น')),
      tile(L('Verified list prices','มีราคายืนยัน'),verified+' / '+models.length,L('Models in catalog','รุ่นในฐานข้อมูล')),
      tile(L('Provinces','จังหวัด'),Object.keys(D.provBy[last] || {}).length + ' / ' + Object.keys(D.provinceInfo).length,monthLabel(last,true))));
    var audit = card(L('Monthly checks','ผลตรวจรายเดือน'),'',L('Complete requires published data and matching brand, fuel and provincial totals. Fuel is not available by model.',
      'ตรวจว่าข้อมูลเผยแพร่ครบ และยอดรวมรายยี่ห้อ เชื้อเพลิง และจังหวัดตรงกับยอดตลาด ไม่มีข้อมูลเชื้อเพลิงรายรุ่น'));
    var cats = Object.keys(M.cats);
    var rows = D.market.concat(D.provisional).slice().sort(function (a,b) { return b.period.localeCompare(a.period); }).map(function (r) {
      var p = r.period, source = D.sources[r.source_id];
      var check = ['b','f'].every(function (k) { return sumValues(sumById(idx,k,[p],cats)) === +r.total; }) &&
        Object.keys(D.provBy[p] || {}).length === Object.keys(D.provinceInfo).length &&
        Object.values(D.provBy[p] || {}).reduce(function (s,v) { return s + sumValues(v); },0) === +r.total;
      var ok = r.status === 'ok' && check;
      var src = source && /^https?:/.test(source.url) ? link(source.url,L('Source','ต้นทาง')+' · '+(source.retrieved_on ? dateLabel(source.retrieved_on) : r.source_id)) : el('span',{},r.source_id || '—');
      return add(el('tr'),el('td',{'data-sort':p},monthLabel(p,true)),el('td',{class:ok?'up':'down'},ok?L('Checked','ผ่าน'):r.status==='ok'?L('Review','ตรวจสอบ'):r.status),
        el('td',{class:'n'},r.total ? fmt(r.total) : '—'),el('td',{class:'n'},r.unmatched_model_units ? fmt(r.unmatched_model_units) : '—'),add(el('td'),src));
    });
    add(audit,add(el('div',{class:'table-wrap'}),table([[L('Month','เดือน')],[L('Status','สถานะ')],[L('Vehicles','คัน'),1],[L('Unmatched','ไม่พบรุ่น'),1],[L('DLT · Retrieved','กรมการขนส่งทางบก · วันที่เก็บ')]],rows)),
      link('#/data',L('Sources and downloads →','แหล่งข้อมูลและดาวน์โหลด →'),'btn'));
    var cov = CarVariants.coverage(Object.values(D.modelInfo), D.priceRows, D.specRows, D.aliasRows);
    var trimCover = card(L('Data Coverage: prices and specifications','ความครอบคลุมข้อมูล: ราคาและข้อมูลจำเพาะ'),'',L('Counts what this catalog records today. A missing record does not mean a model or trim is unavailable to buy.',
      'นับเฉพาะข้อมูลที่ฐานข้อมูลนี้บันทึกไว้ การไม่มีข้อมูลไม่ได้หมายความว่ารุ่นหรือรุ่นย่อยนั้นหาซื้อไม่ได้'));
    trimCover.id = 'trimCoverage';
    function specCount(n, of) { return D.specsFailed ? '—' : fmt(n) + ' / ' + fmt(of); }
    add(trimCover,add(el('div',{class:'tiles'}),
      tile(L('Models with a list price','รุ่นที่มีราคาปกติ'),fmt(cov.priced)+' / '+fmt(cov.total),L('Verified or unverified','ยืนยันแล้วหรือยังไม่ยืนยัน')),
      tile(L('Models with a verified price','รุ่นที่มีราคายืนยัน'),fmt(cov.verified)+' / '+fmt(cov.total),L('At least one trim','อย่างน้อยหนึ่งรุ่นย่อย')),
      tile(L('Models with specifications','รุ่นที่มีข้อมูลจำเพาะ'),specCount(cov.withSpecs,cov.total),L('At least one trim','อย่างน้อยหนึ่งรุ่นย่อย')),
      tile(L('Trims with price and specifications','รุ่นย่อยที่มีทั้งราคาและข้อมูลจำเพาะ'),specCount(cov.linked,cov.variants),L('Of all trim options','จากรุ่นย่อยทั้งหมด'))),
      D.specsFailed ? el('p',{class:'note'},L('Specifications could not load, so their counts are unavailable.','โหลดข้อมูลจำเพาะไม่สำเร็จ จึงไม่แสดงจำนวน')) : null);
    root.replaceChildren(head,trimCover,audit);
  }

  // ---------- local watchlist ----------
  var favoriteKey = 'thai-auto-data.favorites', favorites = new Set();
  var watchNav = document.querySelector('[data-nav="watchlist"]');
  function initFavorites() {
    function readSaved() {
      try {
        var saved = JSON.parse(localStorage.getItem(favoriteKey) || '[]');
        favorites = new Set(Array.isArray(saved) ? saved.filter(function (key) {
          return typeof key === 'string' && /^[bm]:/.test(key) && cmpKnown(key[0], key.slice(2));
        }) : []);
      } catch (e) { favorites = new Set(); }
      syncFavorites();
    }
    readSaved();
    window.addEventListener('storage', function (event) {
      if (event.key !== favoriteKey && event.key !== null) return;
      readSaved();
      if (D.page === 'watchlist') renderExplorer();
    });
  }
  function syncFavorites() {
    watchNav.dataset.count = String(favorites.size);
    document.querySelectorAll('[data-favorite]').forEach(updateFavoriteButton);
  }
  function updateFavoriteButton(button) {
    var key = button.dataset.favorite, saved = favorites.has(key);
    var label = saved ? L('Saved', 'บันทึกแล้ว') : L('Save', 'บันทึก');
    button.setAttribute('aria-pressed', String(saved));
    button.title = (saved ? L('Remove from watchlist: ', 'นำออกจากรายการโปรด: ') : L('Add to watchlist: ', 'เพิ่มในรายการโปรด: ')) + nameFor(key[0], key.slice(2));
    var caption = button.querySelector('span');
    if (caption) caption.textContent = label;
  }
  function favoriteButton(kind, id, withText) {
    var key = kind + ':' + id;
    var button = el('button', { type: 'button', class: 'btn favorite', 'data-favorite': key,
      'aria-label': L('Watchlist: ', 'รายการโปรด: ') + nameFor(kind, id) });
    button.appendChild(watchNav.querySelector('svg').cloneNode(true));
    if (withText) button.appendChild(el('span'));
    updateFavoriteButton(button);
    button.onclick = function () {
      var removing = favorites.has(key);
      if (removing) favorites.delete(key); else favorites.add(key);
      try {
        localStorage.setItem(favoriteKey, JSON.stringify(Array.from(favorites)));
        document.getElementById('saveWarning').hidden = true;
      } catch (e) {
        var warning = document.getElementById('saveWarning');
        warning.hidden = false;
        warning.textContent = L('Storage unavailable. Watchlist changes last until this page reloads.', 'เบราว์เซอร์บันทึกไม่ได้ การเปลี่ยนแปลงรายการโปรดจะอยู่จนกว่าจะโหลดหน้าใหม่');
      }
      syncFavorites();
      document.getElementById('viewNotice').textContent = nameFor(kind, id) + (removing ? L(' removed from watchlist', ' ถูกนำออกจากรายการโปรดแล้ว') : L(' saved to watchlist', ' เพิ่มในรายการโปรดแล้ว'));
      if (D.page === 'watchlist') {
        var root = document.getElementById('watchlist');
        var buttons = Array.from(root.querySelectorAll('.favorite')), pos = buttons.indexOf(button);
        renderWatchlist(D.watchIndex);
        buttons = root.querySelectorAll('.favorite');
        focusTarget(buttons[Math.min(pos, buttons.length - 1)] || root.querySelector('h2'));
      }
    };
    return button;
  }
  function detailHeading(kind, id, name) {
    return add(el('div', { class: 'card-head' }), el('h2', { class: 'page-title' }, name), favoriteButton(kind, id, true));
  }
  function renderWatchlist(idx) {
    var root = document.getElementById('watchlist');
    root.replaceChildren();
    D.watchIndex = idx;
    if (!favorites.size) {
      var empty = card(L('Your watchlist is empty', 'ยังไม่มีรายการโปรด'), '',
        L('Select the star on a brand, model or ranking table to save it here.', 'กดดาวในหน้ายี่ห้อ รุ่นรถ หรือตารางอันดับ เพื่อเก็บไว้ดูที่นี่'));
      empty.classList.add('empty-state');
      empty.appendChild(link('#/ranking' + filterQuery(), L('Browse rankings', 'ดูอันดับรถ'), 'btn'));
      root.appendChild(empty);
      return;
    }
    add(root,link('#/personal', L('Monthly watchlist alerts →','ดูความเคลื่อนไหวรายเดือน →'),'btn'));
    var months = selectedMonths(), cats = selCats();
    ['b', 'm'].forEach(function (kind) {
      var ids = Array.from(favorites).filter(function (key) { return key[0] === kind; }).map(function (key) { return key.slice(2); });
      if (!ids.length) return;
      var units = sumById(idx, kind, months, cats);
      var prev = priorOk(months) ? sumById(idx, kind, priorMonths(months), cats) : null;
      var section = card(kind === 'b' ? L('Brands', 'ยี่ห้อ') : L('Models', 'รุ่น'), String(ids.length),
        L('Registrations vs ', 'ยอดจดทะเบียนเทียบ') + priorText(months, 'noun'));
      var compare = link('#/compare/', '', 'btn'), checks = [];
      function updateCompare() {
        var selected = checks.filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
        checks.forEach(function (c) { c.disabled = !c.checked && selected.length >= MAX_COMPARE; });
        compare.textContent = L('Compare', 'เปรียบเทียบ') + ' (' + selected.length + '/' + MAX_COMPARE + ')';
        compare.classList.toggle('disabled', selected.length < 2);
        compare.setAttribute('aria-disabled', String(selected.length < 2));
        if (selected.length >= 2) compare.href = compareHref(kind, selected);
        else compare.removeAttribute('href');
      }
      if (ids.length > 1) section.head.appendChild(compare);
      var list = el('ul', { class: 'saved-list' });
      ids.forEach(function (id) {
        var name = nameFor(kind, id), value = units[id] || 0;
        var row = el('li');
        if (ids.length > 1) {
          var check = el('input', { type: 'checkbox', value: id, 'aria-label': L('Compare ', 'เปรียบเทียบ ') + name });
          checks.push(check);
          check.onchange = updateCompare;
          row.appendChild(check);
        }
        var change = prev && prev[id] ? 100 * (value - prev[id]) / prev[id] : null;
        add(row, link(hrefFor(kind, id), name), el('strong', {}, fmt(value) + L(' vehicles', ' คัน')),
          el('span', { class: change > 0 ? 'up' : change < 0 ? 'down' : 'na' }, pctText(change)), favoriteButton(kind, id));
        list.appendChild(row);
      });
      updateCompare();
      section.appendChild(list);
      root.appendChild(section);
    });
  }

  // ---------- brand page ----------
  function renderBrand(root, brandId, idx) {
    if (!Object.hasOwn(D.brandName, brandId)) { notFound(root, L('Brand not found', 'ไม่พบยี่ห้อ')); return; }
    var name = brandLabel(brandId), months = selectedMonths(), cats = selCats(), b = buckets(), area = areaLabel(M.area);
    add(root, crumbs([[name]]), detailHeading('b', brandId, name), el('p', { class: 'note filter-echo' }, filterText()));
    var s = standing(idx, 'b', brandId, months, cats);
    var models = Object.keys(D.modelInfo).filter(function (id) { return D.modelInfo[id].brand_id === brandId; });
    var mUnits = sumById(idx, 'm', months, cats), active = models.filter(function (id) { return mUnits[id]; });
    var last = months[months.length - 1], lastV = sumById(idx, 'b', [last], cats)[brandId] || 0;
    add(root, add(el('section', { class: 'tiles' }),
      tile(L('Registrations · ', 'ยอดจดทะเบียน · ') + area, fmt(s.units) + L(' vehicles', ' คัน'), monthLabel(months[0]) + ' – ' + monthLabel(last) + (s.yoy === null ? '' : ' · ' + s.priorShort + ' ' + pctText(s.yoy))),
      tile(L('Market share', 'ส่วนแบ่งตลาด'), s.share.toFixed(1) + '%', rankText(s, L('brands', 'ยี่ห้อ'))),
      tile(L('Latest month · ', 'เดือนล่าสุด · ') + monthLabel(last, true), fmt(lastV) + L(' vehicles', ' คัน'), ''),
      tile(L('Models with registrations', 'รุ่นที่มียอด'), active.length + L(' models', ' รุ่น'), L('matched names under these filters', 'ที่จับคู่ชื่อได้ในตัวกรองนี้'))));

    var toModels = el('button', { type: 'button', class: 'btn' }, L('Models of this brand ↓', 'รายการรุ่นของยี่ห้อนี้ ↓'));
    toModels.onclick = function () { scrollToEl(mc); };
    root.appendChild(add(el('div', { class: 'controls' }), link(compareHref('b', [brandId]), L('Compare with other brands →', 'เปรียบเทียบกับยี่ห้ออื่น →'), 'btn'), toModels));
    barsVsLastYear('d-brand', root, L('Registrations', 'ยอดจดทะเบียน'), name, b.labels, seriesFor(idx, 'b', brandId, b, cats), prevSeriesFor(idx, 'b', brandId, b, cats));

    // powertrain mix of this brand
    var fc = card(L('Fuel type', 'ชนิดเชื้อเพลิง'), name, L('From the DLT brand × fuel file', 'จากไฟล์ยี่ห้อ × ชนิดเชื้อเพลิงของกรมฯ'));
    var fbox = add(el('div', { class: 'chart-box' }), el('canvas', { 'aria-label': L('Registrations of ', 'ยอดจดทะเบียนของ ') + name + L(' by fuel type', ' ตามชนิดเชื้อเพลิง'), 'data-export-key': 'brand-fuel' }));
    fc.appendChild(fbox); root.appendChild(fc);
    var fo = baseOptions();
    fo.scales.x.stacked = true; fo.scales.y.stacked = true; fo.scales.y.ticks.callback = kTicks;
    fo.plugins.tooltip.callbacks.label = function (ctx) { return ctx.raw ? ' ' + ctx.dataset.label + ': ' + fmt(ctx.raw) + L(' vehicles', ' คัน') : null; };
    charts['d-brandFuel'] = createChart(fbox.firstChild, {
      type: 'bar', options: fo,
      data: { labels: b.labels, datasets: FUELS.map(function (f, i) {
        return { label: f[1], backgroundColor: fuelColor(f[0]), borderColor: css('--surface'), borderWidth: { top: 1 }, borderSkipped: 'start', maxBarThickness: 34,
          data: seriesFor(idx, 'bf', brandId + '|' + f[0], b, cats) };
      }).filter(function (d) { return d.data.some(function (v) { return v; }); }) }
    });

    regionBreakdown('d-brandRegion', root, 'b', brandId, name, months, cats);

    // models table with compare checkboxes
    var mc = card(L('Models of ', 'รุ่นของ ') + name, 'Models', L('Vehicles in the selected period and area · click a model for details · tick 2–', 'ยอดในช่วงและพื้นที่ที่เลือก · กดชื่อรุ่นเพื่อดูรายละเอียด · เลือก 2–') + MAX_COMPARE + L(' models to compare', ' รุ่นเพื่อเปรียบเทียบ'));
    var cmp = el('a', { class: 'btn', href: '#/compare/' }, L('Compare selected', 'เปรียบเทียบที่เลือก'));
    mc.head.appendChild(cmp);
    var wrap = el('div', { class: 'table-wrap' });
    mc.appendChild(wrap); root.appendChild(mc);
    var picked = [], allRank = sortedIds(mUnits), pm = priorMonths(months), own = {};
    own[brandId] = s.units;
    var base = brandBase(brandId, own, mUnits);
    var prev = priorOk(months) ? sumById(idx, 'm', pm, cats) : null;
    function updateCompare() {
      if (picked.length >= 2) cmp.setAttribute('href', compareHref('m', picked));
      else cmp.removeAttribute('href');
      cmp.setAttribute('aria-disabled', String(picked.length < 2));
      cmp.textContent = L('Compare selected (', 'เปรียบเทียบที่เลือก (') + picked.length + ')';
      cmp.classList.toggle('disabled', picked.length < 2);
    }
    var trs = active.sort(function (a, c) { return mUnits[c] - mUnits[a]; }).map(function (id) {
      var tr = el('tr'), cb = el('input', { type: 'checkbox', 'aria-label': L('Select ', 'เลือก ') + modelName(id) + L(' to compare', ' เพื่อเปรียบเทียบ') });
      cb.addEventListener('change', function () {
        if (cb.checked) { if (picked.length >= MAX_COMPARE) { cb.checked = false; return; } picked.push(id); }
        else picked.splice(picked.indexOf(id), 1);
        updateCompare();
      });
      add(tr, add(el('td'), cb), add(el('td', { class: 'name' }), favoriteButton('m', id), link('#/model/' + id + filterQuery(), modelName(id))),
        el('td', { class: 'n' }, fmt(mUnits[id])), el('td', { class: 'n' }, base ? (100 * mUnits[id] / base).toFixed(1) + '%' : '—'),
        el('td', { class: 'n' }, String(allRank.indexOf(id) + 1)),
        pctCell(prev && prev[id] ? (100 * (mUnits[id] - prev[id]) / prev[id]).toFixed(2) : ''), el('td', { class: 'n' }, rangeText(priceRange(id), id)));
      return tr;
    });
    wrap.appendChild(trs.length ? table([[L('Select', 'เลือก')], [L('Model', 'รุ่น')], [L('Vehicles', 'คัน'), 1], [L('% of brand', '% ของยี่ห้อ'), 1], [L('Model rank', 'อันดับรุ่น'), 1], [priorText(months, 'short'), 1], [L('Sourced price', 'ราคาที่มีแหล่งอ้างอิง'), 1]], trs)
      : el('p', { class: 'note empty-state' }, L('No matched model has registrations under these filters', 'ไม่มียอดจดทะเบียนของรุ่นที่จับคู่ได้ในตัวกรองนี้')));
    updateCompare();

    var totals = b.order.map(function (k) { return sumValues(sumById(idx, 'b', b.months[k], cats)); });
    var cache = {};
    makeTrend(root, {
      key: 'd-brandModels', title: L('Model trend of ', 'เทรนด์รายรุ่นของ ') + name, nameOf: modelName,
      href: function (id) { return '#/model/' + id + filterQuery(); },
      options: function () { return models.map(function (id) { return { id: id, label: modelName(id) }; }).sort(function (a, c) { return a.label.localeCompare(c.label); }); },
      labels: function () { return b.labels; },
      values: function (id, mode) {
        cache[id] = cache[id] || seriesFor(idx, 'm', id, b, cats);
        return mode === 'units' ? cache[id] : cache[id].map(function (v, i) { return totals[i] ? +(100 * v / totals[i]).toFixed(2) : 0; });
      },
      defaults: function () { return active.slice(0, 5); }
    });
  }

  // ---------- model page ----------
  function renderModel(root, modelId, idx) {
    var info = D.modelInfo[modelId];
    if (!Object.hasOwn(D.modelInfo, modelId)) { notFound(root, L('Model not found', 'ไม่พบรุ่น')); return; }
    var name = modelName(modelId), months = selectedMonths(), cats = selCats(), b = buckets(), area = areaLabel(M.area);
    add(root, crumbs([[brandLabel(info.brand_id), '#/brand/' + info.brand_id + filterQuery()], [info.name]]), detailHeading('m', modelId, name),
      el('p', { class: 'note filter-echo' }, filterText()));
    var s = standing(idx, 'm', modelId, months, cats), brandUnits = brandBase(info.brand_id, sumById(idx, 'b', months, cats), sumById(idx, 'm', months, cats));
    var range = priceRange(modelId), last = months[months.length - 1];
    var pastOnly = !range && (D.pricesBy[modelId] || []).some(CarVariants.historyOnly);
    add(root, add(el('section', { class: 'tiles' }),
      tile(L('Registrations · ', 'ยอดจดทะเบียน · ') + area, fmt(s.units) + L(' vehicles', ' คัน'), monthLabel(months[0]) + ' – ' + monthLabel(last) + (s.yoy === null ? '' : ' · ' + s.priorShort + ' ' + pctText(s.yoy))),
      tile(L('Market share', 'ส่วนแบ่งตลาด'), s.share.toFixed(2) + '%', rankText(s, L('models', 'รุ่น'))),
      tile(L('Share of brand', 'สัดส่วนในยี่ห้อ'), brandUnits ? (100 * s.units / brandUnits).toFixed(1) + '%' : '—', L('of ', 'ของยอด ') + brandLabel(info.brand_id)),
      tile(L('Model price range (sourced)', 'ช่วงราคาของรุ่น (มีแหล่งอ้างอิง)'), range ? rangeText(range) : pastOnly ? L('No current price', 'ไม่มีราคาปัจจุบัน') : L('No data yet', 'ยังไม่มีข้อมูล'), range ? range[2] + L(' variants', ' รุ่นย่อย') : pastOnly ? L('Historical prices are in the price history', 'ราคาย้อนหลังอยู่ในประวัติราคา') : L('Help add it on GitHub', 'ช่วยเพิ่มได้ที่ GitHub'))));
    root.appendChild(add(el('div', { class: 'controls' }), link(compareHref('m', [modelId]), L('Compare with other models →', 'เปรียบเทียบกับรุ่นอื่น →'), 'btn'),
      // only models with specifications are sure to have their own summary page
      D.specsBy && D.specsBy[modelId] ? link('pages/models/' + encodeURIComponent(modelId) + '/', L('Model summary', 'สรุปรุ่นรถ'), 'btn')
        : link('pages/models/', L('All model summaries', 'สรุปรุ่นรถทั้งหมด'), 'btn')));

    if (verifiedRanges()[modelId]) add(root, link('#/costs?car=' + modelId + '&lang=' + LANG, L('Estimate ownership costs', 'คำนวณค่าใช้จ่ายในการถือครอง'), 'btn discover-action'));
    showRivals(root, [modelId]);
    var totals = b.order.map(function (k) { return sumValues(sumById(idx, 'b', b.months[k], cats)); }), cache = {};
    makeTrend(root, {
      key: 'd-model', title: L('Registrations', 'ยอดจดทะเบียน'), subtitle: L('Add other models to compare', 'เพิ่มรุ่นอื่นเพื่อเปรียบเทียบ'), nameOf: modelName,
      href: function (id) { return '#/model/' + id + filterQuery(); }, options: modelOptions(),
      labels: function () { return b.labels; },
      values: function (id, mode) {
        cache[id] = cache[id] || seriesFor(idx, 'm', id, b, cats);
        return mode === 'units' ? cache[id] : cache[id].map(function (v, i) { return totals[i] ? +(100 * v / totals[i]).toFixed(2) : 0; });
      },
      defaults: function () { return [modelId]; },
      note: L('Follows the filters above · new registrations, not sales · search to add other models to the same chart', 'ตามตัวกรองด้านบน · ยอดจดทะเบียนใหม่ ไม่ใช่ยอดขาย · ค้นหาเพื่อเพิ่มรุ่นอื่นลงกราฟเดียวกัน')
    });

    regionBreakdown('d-modelRegion', root, 'm', modelId, name, months, cats);
    var showHistory;
    renderSpecs(root, modelId, function (o) { showHistory(o); });
    showHistory = renderPrices(root, modelId);
    renderLifecycle(root, modelId);

    var vc = card(L('Variant names as recorded by the DLT', 'ชื่อรุ่นย่อยตามที่กรมฯ บันทึก'), monthLabel(months[0]) + ' – ' + monthLabel(last) + L(' · whole country', ' · ทั้งประเทศ'),
      L('Names from DLT vehicle registrations, not always the manufacturer\'s official trim names; some brands report only the model · this table is always national', 'เป็นชื่อในทะเบียนรถของกรมการขนส่งทางบก ไม่ใช่ชื่อรุ่นย่อยทางการของค่ายรถเสมอไป บางค่ายแจ้งเฉพาะชื่อรุ่น · ตารางนี้เป็นยอดทั้งประเทศเสมอ'));
    var vbox = el('div', { class: 'table-wrap' });
    vc.appendChild(vbox); root.appendChild(vc);
    showVariants();
    function showVariants() {
      var message = el('p', { class: 'status loading', role: 'status', tabindex: '-1' }, L('Loading registered variant names…', 'กำลังโหลดชื่อรุ่นย่อยในทะเบียน…'));
      var hadFocus = vbox.contains(document.activeElement);
      vbox.replaceChildren(message);
      if (hadFocus) message.focus();
      loadVariants().then(drawVariants).catch(function () {
        if (!vbox.isConnected) return;
        message.className = 'status error';
        message.textContent = L('Variant names could not load. Try again.', 'โหลดชื่อรุ่นย่อยไม่สำเร็จ กรุณาลองใหม่');
        var retry = el('button', { type: 'button', class: 'btn' }, L('Retry variant names', 'ลองโหลดชื่อรุ่นย่อยอีกครั้ง'));
        retry.onclick = showVariants;
        vbox.appendChild(retry);
        if (document.activeElement === message) retry.focus();
      });
    }
    function drawVariants() {
      if (!vbox.isConnected) return;
      var agg = {};
      (D.variantsBy[modelId] || []).forEach(function (v) {
        if (months.indexOf(v.period) < 0 || cats.indexOf(v.category) < 0) return;
        var k = v.category + '|' + v.variant;
        agg[k] = agg[k] || { category: v.category, variant: v.variant, units: 0, last: v.period };
        agg[k].units += +v.units;
        if (v.period > agg[k].last) agg[k].last = v.period;
      });
      var list = Object.keys(agg).map(function (k) { return agg[k]; }).sort(function (a, c) { return c.units - a.units; });
      var total = list.reduce(function (t, x) { return t + x.units; }, 0);
      if (vbox.contains(document.activeElement)) focusTarget(vc.querySelector('h2'));
      vbox.textContent = '';
      vbox.appendChild(list.length ? table([[L('Registered name', 'ชื่อในทะเบียน')], [L('Category', 'ประเภท')], [L('Vehicles', 'คัน'), 1], [L('Share', 'สัดส่วน'), 1], [L('Last month seen', 'เดือนล่าสุดที่มี'), 1]], list.map(function (x) {
        return add(el('tr'), add(el('td'), sourceLabel(x.variant || L('(blank)', '(ว่าง)'))), el('td', {}, CAT_LABEL[x.category] || x.category),
          el('td', { class: 'n' }, fmt(x.units)), el('td', { class: 'n' }, (100 * x.units / total).toFixed(1) + '%'),
          el('td', { class: 'n' }, monthLabel(x.last)));
      })) : el('p', { class: 'note empty-state' }, L('No registrations in the selected period', 'ไม่มีการจดทะเบียนในช่วงที่เลือก')));
    }
  }

  // ---------- source ratings (confidence codes in the optional detail, lifecycle and source_review files) ----------
  var CONFIDENCE = { A: ['A, manufacturer', 'A ผู้ผลิตโดยตรง'], B: ['B, official distributor', 'B ผู้จัดจำหน่ายทางการ'], C: ['C, editorial', 'C สื่อหรือบทความ'],
    D: ['D, data aggregator', 'D เว็บรวบรวมข้อมูล'], Pending: ['pending, unresolved', 'รอตรวจสอบ'], Conflict: ['conflicting sources', 'แหล่งข้อมูลขัดแย้งกัน'] };
  // the review of this row's source link: same observation date first, else the newest
  function review(dataset, row, url) {
    var found = (D.reviewsBy[row.model_id] || []).filter(function (v) {
      return v.dataset === dataset && v.source_url === url && trimKey(v.variant) === trimKey(row.variant);
    }).sort(function (a, b) { return a.observed_on < b.observed_on ? -1 : 1; });
    return found.find(function (v) { return v.observed_on === row.observed_on; }) || found.pop();
  }
  function rating(row) {
    var c = row && CONFIDENCE[row.confidence];
    return c ? el('span', { class: 'note rating' + (/^[AB]$/.test(row.confidence) ? '' : ' caution'), title: row.review_note || row.note || '' },
      L(' · source rating: ', ' · ระดับแหล่งข้อมูล: ') + L(c[0], c[1])) : null;
  }
  // rated is the row that holds the confidence code; an unusable URL shows as plain text
  function ratedSource(url, label, rated) {
    var text = sourceLabel(label || url || '—');
    return add(el('span'), /^https?:\/\//.test(url) ? add(link(url, ''), text) : text, rating(rated));
  }

  // dated events exactly as recorded; no event says anything about what is on sale today
  var LIFE_EVENTS = { launch: ['Launch', 'เปิดตัว'], facelift: ['Facelift', 'ปรับโฉม'], discontinued: ['Discontinued', 'ยุติการจำหน่าย'], price_announcement: ['Price announcement', 'ประกาศราคา'],
    market_reference: ['Historical article', 'บทความอ้างอิงย้อนหลัง'] };
  function statedTerm(label, years, km) {
    var parts = [/^\d+$/.test(years) ? fmt(years) + L(' yr', ' ปี') : '', /^\d+$/.test(km) ? fmt(km) + L(' km', ' กม.') : ''].filter(Boolean);
    return parts.length ? label + parts.join(' · ') : '';
  }
  function renderLifecycle(root, modelId) {
    var events = (D.lifecycleBy[modelId] || []).filter(function (e) { return LIFE_EVENTS[e.event] && /^\d{4}-\d{2}-\d{2}$/.test(e.event_date); })
      .sort(function (a, b) { return a.event_date.localeCompare(b.event_date); });
    if (!events.length) return;
    var c = card(L('Model timeline', 'ลำดับเหตุการณ์ของรุ่น'), null, L('Past market events with their sources. The list may be incomplete and does not show whether the model is on sale today.',
      'เหตุการณ์ในตลาดที่ผ่านมาพร้อมแหล่งอ้างอิง รายการอาจไม่ครบ และไม่ได้บอกว่ารุ่นนี้ยังจำหน่ายอยู่ในปัจจุบัน'));
    var list = el('ul', { class: 'lifecycle' });
    events.forEach(function (e) {
      var name = LIFE_EVENTS[e.event], body = add(el('div'), el('strong', {}, L(name[0], name[1])),
        /^\d{4}$/.test(e.model_year) ? el('span', { class: 'note' }, L(' · model year ', ' · รุ่นปี ') + yearOf(+e.model_year)) : null,
        add(el('div'), ratedSource(e.source_url, e.source_label, e)),
        e.note ? add(el('p', { class: 'note' }), sourceLabel(e.note)) : null);
      var colors = (e.colors || '').split('|').filter(Boolean), stated = [
        colors.length ? L('Colors stated: ', 'สีที่ระบุ: ') + colors.join(' · ') : '',
        statedTerm(L('Service package stated: ', 'แพ็กเกจบริการที่ระบุ: '), e.service_years, e.service_km),
        statedTerm(L('Warranty stated: ', 'การรับประกันที่ระบุ: '), e.warranty_years, e.warranty_km)].filter(Boolean);
      if (stated.length) stated.push(L('Historical information as of this source date. Availability varies by trim and period.',
        'ข้อมูลย้อนหลัง ณ วันที่ของแหล่งอ้างอิง อาจต่างกันตามรุ่นย่อยและช่วงเวลา'));
      stated.forEach(function (line) { body.appendChild(add(el('p', { class: 'note' }), sourceLabel(line))); });
      list.appendChild(add(el('li'), el('time', { datetime: e.event_date }, dateLabel(e.event_date)), body));
    });
    root.appendChild(add(c, list));
  }

  // source link; a status=unverified row (non-official source) carries a visible marker
  function srcLink(p, label) {
    var a = add(el('span'), add(link(p.source_url, ''), sourceLabel(label || p.source_publisher)), rating(review('prices', p, p.source_url)));
    if (p.status !== 'unverified') return a;
    return add(a, el('span', { class: 'note', title: p.note || '' }, L(' · non-official source, unverified', ' · แหล่งไม่ทางการ ยังไม่ยืนยัน')));
  }

  function renderPrices(root, modelId) {
    var pc = card(L('Price', 'ราคา'), null, L('Prices are shown as observed. Official manufacturer prices and unverified non-official prices are identified by source. Actual prices vary with promotions and dealers.', 'แสดงราคาตามวันที่บันทึก โดยระบุแหล่งที่มาของราคาทางการและราคาที่ไม่เป็นทางการซึ่งยังไม่ยืนยัน ราคาจริงอาจต่างกันตามโปรโมชันและตัวแทนจำหน่าย'));
    root.appendChild(pc);
    var all = (D.pricesBy[modelId] || []).slice();
    if (!all.length) {
      pc.appendChild(add(el('p', { class: 'note' }, L('No sourced price for this model yet. ', 'ยังไม่มีข้อมูลราคาที่มีแหล่งอ้างอิงสำหรับรุ่นนี้ ')),
        link('https://github.com/sunJirapath/thai-auto-data/issues', L('Send a price with its source link', 'ส่งข้อมูลราคาพร้อมลิงก์แหล่งที่มา'))));
      return function () {};
    }
    var cur = currentPrices(modelId), lists = cur.filter(function (p) { return p.price_type === 'list'; });
    if (lists.length) {
      var low = lists[0], seen = lists.reduce(function (m, p) { return p.observed_on > m ? p.observed_on : m; }, ''),
        unv = lists.filter(function (p) { return p.status === 'unverified'; }).length;
      pc.appendChild(add(el('section', { class: 'tiles' }),
        tile(L('Model starting price', 'ราคาเริ่มต้นของรุ่น'), baht(low.price_thb), L('Lowest list price, variant ', 'ราคาปกติต่ำสุด รุ่นย่อย ') + low.variant),
        tile(L('Latest observation', 'บันทึกล่าสุด'), dateLabel(seen), L('Promotions excluded', 'ไม่รวมโปรโมชัน')),
        tile(L('Source status', 'สถานะแหล่งที่มา'), unv === lists.length ? L('Unverified', 'ยังไม่ยืนยัน') : unv ? L('Partly unverified', 'ยืนยันบางส่วน') : L('Official', 'เว็บไซต์ทางการ'),
          unv ? unv + L(' of ', ' จาก ') + lists.length + L(' variants from non-official sources', ' รุ่นย่อยมาจากแหล่งไม่ทางการ') : L('All from the manufacturer website', 'ทุกรายการมาจากเว็บไซต์ผู้ผลิต'))));
    }
    if (all.some(CarVariants.historyOnly)) pc.appendChild(el('p', { class: 'note' }, L('Records marked historical only are past list prices, unverified. They appear in price history and are not current offers.',
      'รายการที่ระบุว่าเป็นราคาย้อนหลังคือราคาปกติในอดีตที่ยังไม่ยืนยัน แสดงในประวัติราคาเท่านั้น ไม่ใช่ราคาที่เสนอขายในปัจจุบัน')));
    if (cur.length) {
      pc.appendChild(el('h3', {}, L('Latest recorded prices', 'ราคาล่าสุดที่บันทึก')));
      pc.appendChild(add(el('div', { class: 'table-wrap' }), table([[L('Variants', 'รุ่นย่อย')], [L('Category', 'ประเภท')], [L('Price', 'ราคา'), 1], [L('Observed on', 'วันที่บันทึก'), 1], [L('Source', 'แหล่งที่มา')]], cur.map(function (p) {
        return add(el('tr'), add(el('td'), sourceLabel(p.variant)), el('td', {}, p.price_type === 'list' ? L('List price', 'ราคาปกติ') : L('Promotion until ', 'โปรโมชัน ถึง ') + dateLabel(p.effective_to)),
          el('td', { class: 'n' }, baht(p.price_thb)), el('td', { class: 'n' }, dateLabel(p.observed_on)),
          add(el('td'), srcLink(p)));
      }))));
    }

    // ----- price history: filter by variant, type and which date to use -----
    var DATES = [['best', L('Effective, else published, else observed', 'วันที่มีผล หรือเผยแพร่ หรือบันทึก')], ['effective_from', L('Effective date', 'วันที่มีผล')],
      ['published_on', L('Published date', 'วันที่เผยแพร่')], ['observed_on', L('Observed (recorded) date', 'วันที่เราบันทึก')]];
    function pick(label, options) {
      var s = el('select');
      options.forEach(function (o) { s.add(new Option(o[1], o[0])); });
      return { select: s, field: add(el('label', { class: 'field' }, label), s) };
    }
    // one option per trim name, ignoring case and spacing; unpriced trims are listed so their history reads as empty
    var names = new Map(all.map(function (p) { return [trimKey(p.variant), p.variant]; }));
    trims(modelId).forEach(function (o) { if (!o.price && !names.has(trimKey(priceName(modelId, o.variant)))) names.set(trimKey(o.variant), o.variant); });
    var variants = Array.from(names.values()).sort();
    var fv = pick(L('Variant', 'รุ่นย่อย'), [['', L('All variants', 'ทุกรุ่นย่อย')]].concat(variants.map(function (v) { return [v, v]; })));
    var ft = pick(L('Price type', 'ประเภทราคา'), [['', L('List and promotion', 'ราคาปกติและโปรโมชัน')], ['list', L('List price only', 'เฉพาะราคาปกติ')], ['promo', L('Promotion only', 'เฉพาะโปรโมชัน')]]);
    var fd = pick(L('Date type', 'ชนิดวันที่'), DATES);
    var out = el('div'), status = el('p', { class: 'note', role: 'status' });
    pc.appendChild(el('h3', { id: 'priceHistory' }, L('Price history', 'ประวัติราคา')));
    var reset = el('button', { type: 'button', class: 'btn', id: 'priceReset' }, L('Reset history filters', 'ล้างตัวกรองประวัติราคา'));
    reset.addEventListener('click', function () { fv.select.value = ft.select.value = ''; fd.select.value = 'best'; drawHistory(); });
    pc.appendChild(add(el('div', { class: 'controls price-filters' }), fv.field, ft.field, fd.field, reset));
    pc.appendChild(status); pc.appendChild(out);
    [fv, ft, fd].forEach(function (f) { f.select.addEventListener('change', drawHistory); });
    function showTrim(o) {
      fv.select.value = names.get(trimKey(o.price ? o.price.variant : priceName(modelId, o.variant))) || '';
      drawHistory();
    }
    if (D.priceHistoryTrim && names.has(trimKey(D.priceHistoryTrim))) {
      fv.select.value = names.get(trimKey(D.priceHistoryTrim));
      drawHistory();
    } else if (TRIM[modelId] && pickTrim(modelId)) showTrim(pickTrim(modelId)); else drawHistory();
    return showTrim;

    function drawHistory() {
      var mode = fd.select.value, dateOf = function (p) { return (mode === 'best' ? priceDate(p) : p[mode]) || ''; };
      if (charts['d-priceHist']) { charts['d-priceHist'].destroy(); delete charts['d-priceHist']; }
      var rows = all.filter(function (p) { return (!fv.select.value || trimKey(p.variant) === trimKey(fv.select.value)) && (!ft.select.value || p.price_type === ft.select.value); })
        .sort(function (a, b) { return dateOf(a).localeCompare(dateOf(b)) || a.variant.localeCompare(b.variant) || a.price_type.localeCompare(b.price_type); });
      var basis = L('Dates: ', 'วันที่ที่ใช้: ') + fd.select.selectedOptions[0].textContent;
      status.textContent = rows.length + L(' of ', ' จาก ') + all.length + L(' records shown', ' รายการ') + ' · ' + basis;
      out.replaceChildren();
      if (!rows.length) { out.appendChild(el('p', { class: 'note empty-state' }, L('No records match these filters', 'ไม่มีรายการตรงกับตัวกรอง'))); return; }

      // One price per day for each variant, price type and source status: the newest observation.
      // Different prices observed on the same day have no order, so that day is null: not charted, not compared.
      var days = {};
      function keyOf(p) { return [p.price_type, p.variant, p.status].join('|'); }
      rows.forEach(function (p) {
        var d = dateOf(p), k = keyOf(p);
        if (!d) return;
        var byDay = days[k] = days[k] || {}, cur = byDay[d];
        if (!cur || p.observed_on > cur.seen) byDay[d] = { seen: p.observed_on, price: +p.price_thb };
        else if (p.observed_on === cur.seen && cur.price !== +p.price_thb) cur.price = null;
      });
      // Chart only list prices; the variants with the most dates first.
      var lines = {}, conflicts = 0;
      rows.forEach(function (p) {
        var k = keyOf(p), name = p.variant + (p.status === 'verified' ? '' : L(' (unverified)', ' (ยังไม่ยืนยัน)'));
        if (p.price_type !== 'list' || !days[k] || lines[name]) return;
        var line = {};
        Object.keys(days[k]).forEach(function (d) { if (days[k][d].price === null) conflicts++; else line[d] = days[k][d].price; });
        if (Object.keys(line).length) lines[name] = line;
      });
      function points(k) { return Object.keys(lines[k]).length; }
      var charted = Object.keys(lines).sort(function (a, b) { return points(b) - points(a); }), keys = charted.slice(0, MAX_SERIES);
      if (keys.length) {
        var labels = Array.from(new Set([].concat.apply([], keys.map(function (k) { return Object.keys(lines[k]); })))).sort();
        var singles = keys.filter(function (k) { return points(k) === 1; }).length;
        var chartNote = [basis,
          singles ? L('A single point means one recorded date, so there is no trend yet', 'จุดเดียวคือมีราคาเพียงวันเดียว จึงยังบอกแนวโน้มไม่ได้') : '',
          conflicts ? L('Days with different prices for the same variant are left out', 'ไม่แสดงวันที่มีหลายราคาในรุ่นย่อยเดียวกัน') : '',
          charted.length > keys.length ? L('Showing ', 'แสดง ') + keys.length + L(' of ', ' จาก ') + charted.length + L(' variants; pick a variant to see the others', ' รุ่นย่อย เลือกรุ่นย่อยเพื่อดูรายการอื่น') : ''
        ].filter(Boolean).join(' · ');
        var box = add(el('div', { class: 'chart-box' }), el('canvas', { 'aria-label': L('List price over time by variant. The table below has the same figures.', 'ราคาปกติตามเวลาแยกตามรุ่นย่อย ตัวเลขเดียวกันอยู่ในตารางด้านล่าง'),
          'data-export-title': L('List price history', 'ประวัติราคาปกติ'), 'data-unit': 'price-history', 'data-dimension': 'date', 'data-export-note': chartNote }));
        box.style.height = 260 + 22 * keys.length + 'px';   // room for one legend line per variant on phones
        out.appendChild(box);
        out.appendChild(el('p', { class: 'note' }, chartNote));
        var o = baseOptions();
        o.scales.y.beginAtZero = false;
        o.scales.y.ticks.callback = function (v) { return '฿' + (v / 1000) + 'k'; };
        o.plugins.tooltip.callbacks.label = function (ctx) { return ' ' + ctx.dataset.label + ': ' + baht(ctx.raw); };
        charts['d-priceHist'] = createChart(box.firstChild, { type: 'line', options: o, data: {
          labels: labels.map(dateLabel),
          datasets: keys.map(function (k, i) {
            return { label: k + (points(k) === 1 ? L(' · 1 date', ' · วันเดียว') : ''), borderColor: seriesColor(i), backgroundColor: seriesColor(i), borderWidth: 2, pointRadius: points(k) === 1 ? 5 : 3, stepped: 'before', spanGaps: true,
              data: labels.map(function (d) { return lines[k][d] === undefined ? null : lines[k][d]; }) };
          }) } });
      } else out.appendChild(el('p', { class: 'note' }, L('No chart: no list price here has a single clear value on the chosen date type. Promotions are not charted.',
        'ไม่มีกราฟ: ไม่มีราคาปกติที่ระบุวันที่ตามชนิดที่เลือกและมีค่าเดียวชัดเจนในวันนั้น ไม่นำโปรโมชันมาแสดงในกราฟ')));

      var trs = rows.map(function (p) {
        var d = null, day = dateOf(p), byDay = days[keyOf(p)];
        if (day && byDay[day].price === +p.price_thb) {
          var before = Object.keys(byDay).filter(function (x) { return x < day; }).sort().pop();
          if (before && byDay[before].price !== null) d = +p.price_thb - byDay[before].price;
        }
        var ev = /^https?:\/\//.test(p.source_url) ? add(link(p.source_url, ''), sourceLabel(p.source_publisher)) : sourceLabel(p.source_publisher || '—');
        var year = D.modelYears.get(yearKey(p));
        return add(el('tr'), el('td', {}, dateLabel(dateOf(p))),
          add(el('td'), sourceLabel(p.variant), /^\d{4}$/.test(year) ? el('span', { class: 'note' }, L(' · model year ', ' · รุ่นปี ') + yearOf(+year)) : null),
          el('td', {}, p.price_type === 'list' ? L('List price', 'ราคาปกติ') : L('Promotion', 'โปรโมชัน') + (p.effective_to ? L(' until ', ' ถึง ') + dateLabel(p.effective_to) : '')),
          el('td', { class: 'n' }, baht(p.price_thb)),
          el('td', { class: 'n ' + (d > 0 ? 'down' : d < 0 ? 'up' : 'na') }, d === null ? '—' : d === 0 ? L('Unchanged', 'เท่าเดิม') : (d > 0 ? '+' : '−') + fmt(Math.abs(d))),
          el('td', {}, (p.status === 'verified' ? L('Verified', 'ยืนยันแล้ว') : L('Unverified', 'ยังไม่ยืนยัน')) + (CarVariants.historyOnly(p) ? L(' · historical only', ' · ราคาย้อนหลังเท่านั้น') : '')), add(el('td'), ev, rating(review('prices', p, p.source_url))));
      });
      out.appendChild(add(el('details'), el('summary', {}, L('Price records (', 'รายการราคา (') + rows.length + ')'),
        add(el('div', { class: 'table-wrap' }), table([[L('Date', 'วันที่')], [L('Variants', 'รุ่นย่อย')], [L('Price type', 'ประเภทราคา')], [L('Price', 'ราคา'), 1], [L('Change', 'เปลี่ยนแปลง'), 1], [L('Status', 'สถานะ')], [L('Evidence', 'หลักฐาน')]], trs.slice().reverse())),
        el('p', { class: 'note' }, L('Change compares with the previous date of the same variant, price type and source status. Prices from the same day are never compared with each other. Records without the chosen date show — and are not compared. History starts when we started collecting, so it is not complete back in time.',
          'การเปลี่ยนแปลงเทียบกับวันที่ก่อนหน้าของรุ่นย่อย ประเภทราคาและสถานะแหล่งเดียวกัน ไม่เทียบราคาที่อยู่ในวันเดียวกัน รายการที่ไม่มีวันที่ตามที่เลือกแสดง — และไม่นำมาเทียบ ประวัติเริ่มจากวันที่เราเริ่มเก็บ จึงไม่ครบย้อนหลัง'))));
    }
  }

  // ---------- trims (site/variants.js joins list prices to data/specs.csv rows) ----------
  var TRIM = Object.create(null);   // model_id -> chosen trim name, shared by model, compare and cost pages
  function byModel(rows) {
    var out = {};
    rows.forEach(function (r) { (out[r.model_id] = out[r.model_id] || []).push(r); });
    return out;
  }
  function trimKey(v) { return String(v || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  function yearKey(r) { return [r.model_id, r.variant, r.observed_on, r.source_url].join('|'); }
  function trims(modelId) {
    return CarVariants.list(D.pricesBy[modelId] || [], D.specsBy && D.specsBy[modelId] || [], D.aliasesBy && D.aliasesBy[modelId] || []);
  }
  // the chosen trim, else the model's first specification row, else the first option
  function pickTrim(modelId) {
    var list = trims(modelId), first = D.specsBy && D.specsBy[modelId] && D.specsBy[modelId][0];
    return list.find(function (o) { return o.variant === TRIM[modelId]; }) ||
      list.find(function (o) { return first && o.spec === first; }) || list[0] || null;
  }
  function verifiedTrims(modelId) { return trims(modelId).filter(function (o) { return o.price && o.price.status === 'verified'; }); }
  function dated(price) { return L(' · price date ', ' · ราคา ณ วันที่ ') + dateLabel(priceDate(price)); }
  // describes our price record only; it says nothing about whether a trim is on sale
  function availability(modelId, o) {
    var price = o && o.price, kind = !price ? 'missing' : price.status === 'verified' ? 'verified' : 'unverified';
    return el('span', { class: 'avail ' + kind }, kind === 'verified' ? L('✓ Verified price', '✓ ราคายืนยันแล้ว') + dated(price) :
      kind === 'unverified' ? L('! Unverified price', '! ราคายังไม่ยืนยัน') + dated(price) :
      hasPastPrice(modelId, o && o.variant) ? L('– No current price', '– ไม่มีราคาปัจจุบัน') : L('– No price recorded', '– ยังไม่มีข้อมูลราคา'));
  }
  function trimPicker(modelId, label, onChange) {
    var s = el('select', { id: 'trim-' + modelId });
    trims(modelId).forEach(function (o) {
      s.add(new Option((o.variant || L('(unnamed)', '(ไม่ระบุชื่อ)')) + ' · ' + (o.price
        ? baht(o.price.price_thb) + (o.price.status === 'verified' ? '' : L(' · unverified', ' · ยังไม่ยืนยัน')) + dated(o.price)
        : hasPastPrice(modelId, o.variant) ? L('no current price', 'ไม่มีราคาปัจจุบัน') : L('no price recorded', 'ยังไม่มีข้อมูลราคา')), o.variant));
    });
    s.value = pickTrim(modelId).variant;
    s.addEventListener('change', function () { TRIM[modelId] = s.value; onChange(); });
    return add(el('label', { class: 'field trim-field' }, label), s);
  }
  function setCell(td, value) { if (typeof value === 'string') td.textContent = value; else td.replaceChildren(value); }

  // ---------- specifications (data/specs.csv, optional): one row per trim, the first is the default ----------
  var SPEC_FIELDS = [['engine_cc', 'Engine displacement', 'ความจุเครื่องยนต์', 'cc'], ['power_kw', 'Max power', 'กำลังสูงสุด', 'kW'], ['power_hp', 'Power as reported (hp)', 'กำลังตามแหล่งข้อมูล (hp)', ''], ['torque_nm', 'Max torque', 'แรงบิดสูงสุด', 'Nm'],
    ['length_mm', 'Length', 'ความยาว', 'mm', 'มม.'], ['width_mm', 'Width', 'ความกว้าง', 'mm', 'มม.'], ['height_mm', 'Height', 'ความสูง', 'mm', 'มม.'], ['seats', 'Seats', 'จำนวนที่นั่ง', ''],
    ['battery_kwh', 'Battery capacity', 'ความจุแบตเตอรี่', 'kWh'], ['range_km', 'Range', 'ระยะทางวิ่ง', 'km'],
    ['transmission', 'Transmission', 'ระบบส่งกำลัง', ''], ['drive_type', 'Drive type', 'ระบบขับเคลื่อนล้อ', ''], ['wheelbase_mm', 'Wheelbase', 'ระยะฐานล้อ', 'mm', 'มม.'],
    ['ground_clearance_mm', 'Ground clearance', 'ระยะต่ำสุดจากพื้น', 'mm', 'มม.'], ['cargo_l', 'Cargo volume', 'ความจุที่เก็บสัมภาระ', 'L', 'ลิตร'],
    ['dc_charge', 'DC fast charging', 'การชาร์จเร็ว DC', ''], ['warranty', 'Warranty', 'การรับประกัน', '']];
  // data/vehicle_details.csv (optional): extra fields, one row per specs.csv trim
  var DETAIL_FIELDS = [['body_style', 'Body style', 'รูปแบบตัวถัง', ''], ['doors', 'Doors', 'จำนวนประตู', ''], ['curb_kg', 'Curb weight', 'น้ำหนักรถเปล่า', 'kg', 'กก.'], ['turn_radius_m', 'Turning radius', 'รัศมีวงเลี้ยว', 'm', 'ม.'],
    ['cylinders', 'Cylinders', 'จำนวนกระบอกสูบ', ''], ['valves_per_cyl', 'Valves per cylinder', 'วาล์วต่อกระบอกสูบ', ''], ['tank_l', 'Fuel tank', 'ความจุถังน้ำมัน', 'L', 'ลิตร'], ['fuel_kmpl', 'Fuel economy', 'อัตราสิ้นเปลืองน้ำมัน', 'km/L', 'กม./ลิตร'],
    ['battery_type', 'Battery type', 'ชนิดแบตเตอรี่', ''], ['motors', 'Electric motors', 'จำนวนมอเตอร์ไฟฟ้า', ''], ['ac_kw', 'Max AC charging power', 'กำลังชาร์จ AC สูงสุด', 'kW'], ['dc_kw', 'Max DC charging power', 'กำลังชาร์จ DC สูงสุด', 'kW'],
    ['accel_s', '0–100 km/h', 'อัตราเร่ง 0–100 กม./ชม.', 's', 'วินาที'], ['top_kmh', 'Top speed', 'ความเร็วสูงสุด', 'km/h', 'กม./ชม.'],
    ['tyre', 'Tyres', 'ขนาดยาง', ''], ['front_suspension', 'Front suspension', 'ช่วงล่างหน้า', ''], ['rear_suspension', 'Rear suspension', 'ช่วงล่างหลัง', ''],
    ['abs', 'Anti-lock brakes (ABS)', 'ระบบเบรกป้องกันล้อล็อก (ABS)'], ['ebd', 'Electronic brakeforce distribution (EBD)', 'ระบบกระจายแรงเบรก (EBD)'],
    ['stability', 'Stability control (VSA/ESC)', 'ระบบควบคุมเสถียรภาพ (VSA/ESC)'], ['traction', 'Traction control', 'ระบบป้องกันล้อหมุนฟรี'],
    ['blind_spot', 'Blind spot monitoring / LaneWatch', 'ระบบเตือนมุมอับสายตา / LaneWatch'], ['rear_cross', 'Rear cross-traffic alert', 'ระบบเตือนรถตัดผ่านด้านหลัง'],
    ['front_side', 'Front side airbags', 'ถุงลมด้านข้างคู่หน้า'], ['side_curtain', 'Side curtain airbags', 'ม่านถุงลมด้านข้าง'], ['tyre_monitor', 'Tyre pressure monitoring', 'ระบบตรวจสอบแรงดันลมยาง'],
    ['rear_camera', 'Rear camera', 'กล้องมองหลัง'], ['parking_sensors', 'Parking sensors', 'เซ็นเซอร์ช่วยจอด'], ['hill_start', 'Hill start assist', 'ระบบช่วยออกตัวบนทางลาดชัน'],
    ['cruise', 'Cruise control (not adaptive)', 'ระบบควบคุมความเร็วคงที่ (ไม่ใช่แบบแปรผัน)'], ['wireless_charger', 'Wireless phone charger', 'ที่ชาร์จโทรศัพท์ไร้สาย'], ['rear_vents', 'Rear air vents', 'ช่องแอร์ด้านหลัง'],
    ['sunroof', 'Sunroof', 'ซันรูฟ'], ['leather', 'Leather seats', 'เบาะหนัง'], ['carplay', 'Apple CarPlay', 'Apple CarPlay'], ['android_auto', 'Android Auto', 'Android Auto'],
    ['colors', 'Exterior colors', 'สีภายนอก', ''], ['maintenance', 'Maintenance', 'การบำรุงรักษา', '']];   // no unit entry at all = a Yes/No field
  var YES_NO = { Yes: ['Yes', 'มี'], No: ['No', 'ไม่มี'] };
  var TEXT_SPECS = ['transmission', 'drive_type', 'dc_charge', 'warranty', 'colors', 'maintenance'];   // shown as written, never number-formatted
  var POWERTRAIN = { bev: ['Battery electric (BEV)', 'ไฟฟ้า (BEV)'], phev: ['Plug-in hybrid (PHEV)', 'ปลั๊กอินไฮบริด (PHEV)'], hev: ['Hybrid (HEV)', 'ไฮบริด (HEV)'],
    mhev: ['Mild hybrid (MHEV)', 'มายด์ไฮบริด (MHEV)'], reev: ['Range-extended electric (REEV)', 'ไฟฟ้าพร้อมเครื่องยนต์ปั่นไฟ (REEV)'], ice: ['Combustion engine', 'เครื่องยนต์สันดาป'] };
  function notRecorded() { return L('Not recorded', 'ยังไม่มีข้อมูล'); }
  // translates the known words in a text spec; anything else stays as written ('$&' keeps the English word)
  function specText(field, t) {
    if (field === 'transmission') return t.replace(/\bautomatic\b/gi, L('$&', 'อัตโนมัติ')).replace(/\bmanual\b/gi, L('$&', 'ธรรมดา'));
    if (field === 'dc_charge') return t.replace(/\bin (?=\d+ ?min\b)/g, L('in ', 'ใน ')).replace(/\bmin\b/g, L('min', 'นาที'));
    if (field === 'warranty') return t.replace(/\b\d{4,}(?= ?km\b)/g, function (n) { return fmt(+n); })
      .replace(/\byr\b/g, L('yr', 'ปี')).replace(/\bunlimited km\b/gi, L('$&', 'ไม่จำกัดระยะทาง')).replace(/\bkm\b/g, L('km', 'กม.'));
    if (field === 'colors') return t.split('|').map(function (c) { return c.trim(); }).filter(Boolean).join(', ');
    return t;
  }
  // [label, text or node, missing, extra] rows for the chosen trim; missing values are never shown as zero.
  // Always the same rows in the same order: compare matches trims by row position.
  function specRows(modelId, o = pickTrim(modelId), includeContext = true) {
    var s = o && o.spec, vp = o && o.price, none = notRecorded(), rows = [];
    var d = s && (D.detailsBy[modelId] || []).find(function (r) { return trimKey(r.variant) === trimKey(s.variant); });
    function val(v) { return v ? [v, false] : [none, true]; }
    if (includeContext) {
      rows.push([L('Variant (specification)', 'รุ่นย่อย (ข้อมูลจำเพาะ)')].concat(val(o && o.variant)));
      rows.push([L('Variant list price', 'ราคาปกติของรุ่นย่อยนี้')].concat(vp ? [baht(vp.price_thb) + (vp.status === 'verified' ? '' : L(' · unverified', ' · ยังไม่ยืนยัน')), false]
        : [hasPastPrice(modelId, o && o.variant) ? L('No current price', 'ไม่มีราคาปัจจุบัน') : none, true]));
    }
    rows.push([L('Powertrain', 'ระบบขับเคลื่อน')].concat(val(s && s.powertrain && (POWERTRAIN[s.powertrain.toLowerCase()] ? POWERTRAIN[s.powertrain.toLowerCase()][LANG === 'th' ? 1 : 0] : s.powertrain))));
    SPEC_FIELDS.forEach(function (f) {
      var v = (s && s[f[0]] || '').trim(), text = TEXT_SPECS.indexOf(f[0]) >= 0;
      if (!v || (!text && +v === 0)) { rows.push([L(f[1], f[2]), none, true]); return; }
      var t = text ? specText(f[0], v) : isNaN(v) ? v : fmt(+v);
      if (f[3]) t += ' ' + L(f[3], f[4]);
      if (f[0] === 'range_km' && s.range_cycle) t += ' · ' + s.range_cycle;
      rows.push([L(f[1], f[2]), t, false]);
    });
    function safe(u) { return /^https?:\/\//.test(u) ? u : ''; }
    if (includeContext) {
      var url = s ? safe(s.source_url) : '', extra = s ? safe(s.supplement_url) : '';
      var src = url ? ratedSource(url, s.source_label, review('specs', s, url)) : null;
      var sup = extra ? ratedSource(extra, L('Supplementary source', 'แหล่งข้อมูลเสริม'), review('specs', s, extra)) : null;
      // both links share one cell, so compare rows and CSV columns stay aligned
      var cell = src && sup ? add(el('span'), src, document.createTextNode(' · '), sup) : src || sup;
      rows.push([L('Specification source', 'แหล่งข้อมูลจำเพาะ'), cell || none, !cell]);
    }
    DETAIL_FIELDS.forEach(function (f) {
      var v = (d && d[f[0]] || '').trim(), yn = f.length === 3;
      if (yn) v = YES_NO[v] ? L(YES_NO[v][0], YES_NO[v][1]) : '';
      else if (TEXT_SPECS.indexOf(f[0]) >= 0) v = specText(f[0], v);
      else if (v && !isNaN(v)) v = +v ? fmt(+v) : '';
      if (v && f[3]) v += ' ' + L(f[3], f[4]);
      rows.push([L(f[1], f[2]), v ? sourceLabel(v) : none, !v, true]);
    });
    if (includeContext) {
      rows.push([L('Extra details source', 'แหล่งข้อมูลรายละเอียดเพิ่มเติม'), d ? add(ratedSource(d.source_url, d.source_label, d),
        el('span', { class: 'note' }, L(' · recorded ', ' · บันทึกเมื่อ ') + dateLabel(d.observed_on))) : none, !d, true]);
      rows.push([L('Extra details note', 'หมายเหตุรายละเอียดเพิ่มเติม'), d && d.note ? sourceLabel(d.note) : none, !(d && d.note), true]);
    }
    return rows;
  }
  // Compare only visible columns; equal labels can link to different sources.
  function sameComparisonValues(tr) {
    var keys = Array.from(tr.querySelectorAll('td')).filter(function (td) { return !td.hidden; }).map(function (td) {
      return [td.textContent].concat(Array.from(td.querySelectorAll('a'), function (a) { return a.href; })).join(' ');
    });
    return keys.length > 1 && keys.every(function (key) { return key === keys[0]; });
  }
  function renderSpecDifferences(root, slots) {
    var columns = slots.map(function (slot) { return specRows(slot.model, slot.option, false); });
    var rows = columns[0].map(function (row, i) {
      return add(el('tr'), el('th', { scope: 'row' }, row[0]), ...columns.map(function (column) {
        var td = el('td', { class: column[i][2] ? 'na' : '' });
        setCell(td, column[i][1]);
        return td;
      }));
    }).filter(function (row) { return !sameComparisonValues(row); });
    if (!rows.length) {
      root.replaceChildren(el('p', { class: 'note' }, L('No differences in the recorded specifications.', 'ไม่พบความต่างในสเปกที่บันทึกไว้')));
      return;
    }
    var headers = [[L('Specification', 'สเปก')]].concat(slots.map(function (slot) {
      return [modelName(slot.model) + ' · ' + slot.option.variant];
    }));
    root.replaceChildren(add(el('div', { class: 'table-wrap stick-first', tabindex: '0', role: 'region',
      'aria-label': L('Specification differences', 'สเปกที่ต่างกัน') }), table(headers, rows, false)));
  }
  function renderSpecs(root, modelId, onTrim) {
    var c = card(L('Specifications', 'ข้อมูลจำเพาะ'), null, L('Trim price and specifications follow the trim you choose. Registrations and the model price range are model totals, not per trim.',
      'ราคาและข้อมูลจำเพาะเปลี่ยนตามรุ่นย่อยที่เลือก ส่วนยอดจดทะเบียนและช่วงราคาของรุ่นเป็นข้อมูลรวมของรุ่นหลัก ไม่ได้แยกตามรุ่นย่อย'));
    root.appendChild(c);
    var status = el('p', { class: 'trim-status', role: 'status' }), out = el('div');
    if (pickTrim(modelId)) add(c, trimPicker(modelId, L('Trim', 'รุ่นย่อย'), function () { draw(); onTrim(pickTrim(modelId)); }), status);
    c.appendChild(out);
    draw();
    function draw() {
      var o = pickTrim(modelId);
      out.replaceChildren();
      if (o) {
        status.replaceChildren(availability(modelId, o));
        if (o.price && o.price.status === 'verified') status.appendChild(link('#/costs?car=' + modelId + '&trim=' + encodeURIComponent(o.variant) + '&lang=' + LANG,
          L('Estimate costs for this trim', 'คำนวณค่าใช้จ่ายของรุ่นย่อยนี้'), 'btn'));
      }
      if (!o || !o.spec) out.appendChild(el('p', { class: 'note' }, D.specsFailed ? L('Specifications could not load. Prices and registrations still work.', 'โหลดข้อมูลจำเพาะไม่สำเร็จ ราคาและยอดจดทะเบียนยังใช้ได้')
        : D.specsBy && D.specsBy[modelId] ? L('No specifications recorded for this trim yet.', 'ยังไม่มีข้อมูลจำเพาะของรุ่นย่อยนี้')
        : L('No specifications recorded for this model yet.', 'ยังไม่มีข้อมูลจำเพาะของรุ่นนี้')));
      if (!o) return;
      out.appendChild(add(el('div', { class: 'table-wrap' }), table([[L('Specification', 'รายการ')], [L('Value', 'ค่า')]], specRows(modelId).filter(function (r) { return !(r[3] && r[2]); }).map(function (r) {
        var td = el('td', { class: r[2] ? 'na' : '' });
        setCell(td, r[1]);
        return add(el('tr'), el('th', { scope: 'row' }, r[0]), td);
      }))));
    }
  }

  // ---------- compare page ----------
  // Up to MAX_COMPARE models or brands side by side, under the shared filters:
  //   #/compare/<model_id>,...        #/compare/brands/<brand_id>,...
  var CMP = { mode: 'units', focus: false, diff: false };
  function compareHref(kind, ids) { return '#/compare/' + (kind === 'b' ? 'brands/' : '') + ids.join(',') + filterQuery(); }
  function parseCompareArg(arg) {
    var m = /^brands(?:\/(.*))?$/.exec(arg || '');
    return m ? { kind: 'b', ids: (m[1] || '').split(',').filter(Boolean) } : { kind: 'm', ids: (arg || '').split(',').filter(Boolean) };
  }
  function cmpKnown(kind, id) { return Object.hasOwn(kind === 'b' ? D.brandName : D.modelInfo, id); }
  // switching models <-> brands keeps the selection meaningful: a model's brand, or a brand's best-selling model
  function switchKind(kind, ids, idx, months, cats) {
    var out = [];
    if (kind === 'm') ids.forEach(function (id) { var b = D.modelInfo[id].brand_id; if (out.indexOf(b) < 0) out.push(b); });
    else {
      var mu = sumById(idx, 'm', months, cats);
      ids.forEach(function (bid) {
        var top = sortedIds(mu).filter(function (id) { return D.modelInfo[id] && D.modelInfo[id].brand_id === bid; })[0];
        if (top) out.push(top);
      });
    }
    return out.slice(0, MAX_COMPARE);
  }
  function countryName(code) {
    if (!code) return '—';
    try { return new Intl.DisplayNames([LANG], { type: 'region' }).of(code); } catch (e) { return code; }
  }
  function csvCell(v) { v = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  // The page says "vehicles"; the comparison file keeps the wording its users already read.
  function csvWords(row) {
    return row.map(function (cell) {
      return LANG === 'en' ? String(cell).replace(/^Vehicles$/, 'Units').replace(/^Models with registrations$/, 'Models with units').replace(/(\d) vehicles\b/g, '$1 units') : cell;
    });
  }
  function downloadCSV(name, rows) {
    // BOM so Excel opens the Thai names as UTF-8
    var text = '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n') + '\n';
    var a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function renderCompare(root, arg, idx) {
    var req = parseCompareArg(arg), kind = req.kind;
    var ids = Array.from(new Set(req.ids.filter(function (id) { return cmpKnown(kind, id); }))).slice(0, MAX_COMPARE);
    var unknown = req.ids.some(function (id) { return !cmpKnown(kind, id); });
    var months = selectedMonths(), cats = selCats(), last = months[months.length - 1];
    var cur = sumById(idx, kind, months, cats);
    var what = kind === 'b' ? L('brands', 'ยี่ห้อ') : L('models', 'รุ่น');
    var heading = kind === 'b' ? L('Compare brands', 'เปรียบเทียบยี่ห้อ') : L('Compare models', 'เปรียบเทียบรุ่น');
    add(root, el('h2', { class: 'page-title' }, ids.length > 1 ? ids.map(function (id) { return nameFor(kind, id); }).join(L(' vs ', ' เทียบกับ ')) : heading),
      el('p', { class: 'note filter-echo' }, filterText()));
    function go(next) {
      CMP.focus = true;
      location.hash = compareHref(kind, next);
      document.getElementById('viewNotice').textContent = next.length + L(' selected for comparison.', ' รายการที่เลือกเปรียบเทียบ');
    }

    // ----- picker -----
    var pick = card(kind === 'b' ? L('Choose brands', 'เลือกยี่ห้อ') : L('Choose models', 'เลือกรุ่น'), L('up to ', 'สูงสุด ') + MAX_COMPARE + ' ' + what,
      L('Search or pick a suggestion. Figures are new registrations under the filters above, not sales', 'ค้นหาหรือกดรายการแนะนำ ตัวเลขเป็นยอดจดทะเบียนใหม่ในตัวกรองด้านบน ไม่ใช่ยอดขาย'));
    pick.addEventListener('click', function (event) {
      // A second click can land on a different button after the selection rerenders.
      if (event.detail > 1 && event.target.closest('button')) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);
    var seg = el('div', { class: 'seg', role: 'group', 'aria-label': L('What to compare', 'เปรียบเทียบอะไร') });
    [['m', L('Models', 'รุ่น')], ['b', L('Brands', 'ยี่ห้อ')]].forEach(function (k) {
      var bt = el('button', { type: 'button', 'aria-pressed': String(k[0] === kind) }, k[1]);
      bt.addEventListener('click', function () { if (k[0] !== kind) location.hash = compareHref(k[0], switchKind(kind, ids, idx, months, cats)); });
      seg.appendChild(bt);
    });
    var full = ids.length >= MAX_COMPARE;
    var combo = comboBox({
      id: 'cmpSearch', disabled: full,
      label: kind === 'b' ? L('Search brands to compare', 'ค้นหายี่ห้อเพื่อเปรียบเทียบ') : L('Search models to compare', 'ค้นหารุ่นเพื่อเปรียบเทียบ'),
      placeholder: full ? L('Full: ', 'ครบ ') + MAX_COMPARE + L(' chosen, remove one to add', ' รายการ ลบก่อนเพิ่ม') : kind === 'b' ? L('Search brands…', 'ค้นหายี่ห้อ…') : L('Search models…', 'ค้นหารุ่น…'),
      items: function () {
        return Object.keys(kind === 'b' ? D.brandName : D.modelInfo).filter(function (id) { return ids.indexOf(id) < 0; }).map(function (id) {
          var u = cur[id] || 0;
          return { id: id, label: nameFor(kind, id), units: u, sub: u ? fmt(u) + L(' vehicles', ' คัน') : L('none under these filters', 'ไม่มียอดในตัวกรองนี้') };
        });
      },
      onPick: function (id) { go(ids.concat([id])); }
    });
    add(pick.head, add(el('div', { class: 'controls' }), seg, combo));

    var chips = el('div', { class: 'chips' });
    ids.forEach(function (id, i) {
      var dot = el('i'), x = el('button', { type: 'button', 'aria-label': L('Remove ', 'ลบ ') + nameFor(kind, id) }, L('Remove', 'ลบ'));
      dot.style.background = seriesColor(i);
      x.addEventListener('click', function () { go(ids.filter(function (y) { return y !== id; })); });
      chips.appendChild(add(el('span', { class: 'chip' }), dot, link(hrefFor(kind, id), nameFor(kind, id), 'chip-link'), x));
    });
    if (ids.length > 1) {
      var clear = el('button', { type: 'button', class: 'linkbtn note' }, L('Clear all', 'ล้างทั้งหมด'));
      clear.addEventListener('click', function () { go([]); });
      chips.appendChild(clear);
    }
    pick.appendChild(chips);

    // suggestions: the biggest in the current filter, and ready-made sets
    if (!full) {
      var sug = add(el('div', { class: 'suggest' }), el('span', {}, L('Most registered', 'จดทะเบียนมากที่สุด')));
      sortedIds(cur).filter(function (id) { return cmpKnown(kind, id) && ids.indexOf(id) < 0; }).slice(0, 6).forEach(function (id) {
        var bt = el('button', { type: 'button', class: 'chip add', 'aria-label': L('Add ', 'เพิ่ม ') + nameFor(kind, id) }, nameFor(kind, id));
        bt.addEventListener('click', function () { go(ids.concat([id])); });
        sug.appendChild(bt);
      });
      pick.appendChild(sug);
    }
    var mUnits = sumById(idx, 'm', months, cats), bUnits = kind === 'b' ? cur : sumById(idx, 'b', months, cats);
    var bf = sumById(idx, 'bf', months, cats), bev = bevByBrand(bf);
    var sets = [
      [L('Top 4 models', '4 รุ่นยอดสูงสุด'), 'm', sortedIds(mUnits).filter(function (id) { return D.modelInfo[id]; }).slice(0, 4)],
      [L('Top 4 brands', '4 ยี่ห้อยอดสูงสุด'), 'b', sortedIds(bUnits).slice(0, 4)],
      [L('Top 4 EV (BEV) brands', '4 ยี่ห้อรถไฟฟ้า (BEV) ยอดสูงสุด'), 'b', sortedIds(bev).slice(0, 4)]
    ].filter(function (s) { return s[2].length > 1; });
    if (sets.length) {
      var quick = add(el('div', { class: 'suggest' }), el('span', {}, L('Ready-made:', 'ชุดสำเร็จรูป:')));
      sets.forEach(function (s) { quick.appendChild(link(compareHref(s[1], s[2]), s[0], 'chip-link quick')); });
      pick.appendChild(quick);
    }
    if (unknown) pick.appendChild(el('p', { class: 'note' }, L('Some selections could not be found. Search to pick a replacement.', 'ไม่พบบางรายการ ลองค้นหาเพื่อเลือกรายการอื่น')));
    if (kind === 'm') pick.appendChild(el('p', { class: 'note' }, L(
      'This dataset records fuel by brand and province. A fuel breakdown by model is unavailable here.',
      'ชุดข้อมูลนี้แยกชนิดเชื้อเพลิงตามยี่ห้อและจังหวัด จึงแสดงรายละเอียดแยกตามรุ่นไม่ได้')));
    root.appendChild(pick);
    if (kind === 'm' && ids.length && !full) showRivals(root, ids);
    if (CMP.focus) {
      CMP.focus = false;
      (full ? chips.querySelector('.chip:last-of-type button') : combo.input).focus();
    }
    if (!ids.length) { pick.appendChild(el('p', { class: 'note' }, L('Nothing chosen yet. Pick at least 2 to compare', 'ยังไม่ได้เลือก เลือกอย่างน้อย 2 รายการเพื่อเปรียบเทียบ'))); return; }

    if (kind === 'm' && ids.length >= 2) shortlist(root, ids, popularity(idx, months, cats, mUnits));
    // ----- side-by-side table -----
    var all = okPeriods(), b = buckets(), span = monthLabel(months[0]) + '–' + monthLabel(last), monthCache = {};
    function monthUnits(p) { return monthCache[p] || (monthCache[p] = sumById(idx, kind, [p], cats)); }
    function unitsIn(ps, id) { var s = 0; ps.forEach(function (p) { s += monthUnits(p)[id] || 0; }); return s; }
    var end = all.indexOf(last), before = shiftMonth(last, -1);
    var last3 = end >= 5 ? all.slice(end - 2, end + 1) : null, prev3 = end >= 5 ? all.slice(end - 5, end - 2) : null;
    var S = {};
    ids.forEach(function (id) {
      var s = standing(idx, kind, id, months, cats);
      s.last = monthUnits(last)[id] || 0;
      var pb = D.okSet[before] ? monthUnits(before)[id] || 0 : 0;
      s.mom = pb ? 100 * (s.last - pb) / pb : null;
      var a = last3 ? unitsIn(last3, id) : 0, z = last3 ? unitsIn(prev3, id) : 0;
      s.momentum = z ? 100 * (a - z) / z : null;
      s.peak = null;
      months.forEach(function (p) { var v = monthUnits(p)[id] || 0; if (v && (!s.peak || v > s.peak[1])) s.peak = [p, v]; });
      if (kind === 'm') {
        var bu = brandBase(D.modelInfo[id].brand_id, bUnits, mUnits);
        s.inBrand = bu ? 100 * s.units / bu : null;
        s.launch = launchMonth(id);
        s.price = priceRange(id);
      } else {
        var own = sortedIds(mUnits).filter(function (m) { return D.modelInfo[m] && D.modelInfo[m].brand_id === id; });
        s.models = own.length;
        s.top = own[0] || null;
        var f = function (code) { return bf[id + '|' + code] || 0; };
        s.bev = s.units ? 100 * f('bev') / s.units : null;
        s.hybrid = s.units ? 100 * (f('phev') + f('hev')) / s.units : null;
      }
      S[id] = s;
    });
    function pctOrDash(v, digits) { return v === null || v === undefined ? '—' : v.toFixed(digits === undefined ? 1 : digits) + '%'; }
    // [label, text(id) -> string | node, value(id) -> number | null where higher is better (highlighted)]
    var groups = [[L('Registrations ', 'ยอดจดทะเบียน ') + span, [
      kind === 'm' ? [L('Brand', 'ยี่ห้อ'), function (id) { var bid = D.modelInfo[id].brand_id; return link(hrefFor('b', bid), brandLabel(bid)); }]
        : [L('Parent-company country', 'ประเทศบริษัทแม่'), function (id) { return countryName(D.brandCountry[id]); }],
      [L('Vehicles', 'ยอดรวม'), function (id) { return fmt(S[id].units) + L(' vehicles', ' คัน'); }, function (id) { return S[id].units; }],
      [L('Market share', 'ส่วนแบ่งตลาด'), function (id) { return pctOrDash(S[id].share, 2); }, function (id) { return S[id].share; }],
      [kind === 'm' ? L('Model rank', 'อันดับรุ่น') : L('Brand rank', 'อันดับยี่ห้อ'), function (id) { return S[id].rank ? S[id].rank + L(' of ', ' จาก ') + S[id].of : '—'; }, function (id) { return S[id].rank ? -S[id].rank : null; }],
      [L('Monthly average', 'เฉลี่ยต่อเดือน'), function (id) { return fmt(Math.round(S[id].units / months.length)) + L(' vehicles', ' คัน'); }],
      kind === 'm' ? [L('Share of brand', 'สัดส่วนในยี่ห้อ'), function (id) { return pctOrDash(S[id].inBrand); }]
        : [L('Models with registrations', 'รุ่นที่มียอด'), function (id) { return String(S[id].models); }, function (id) { return S[id].models; }],
      kind === 'b' ? [L('Most-registered model', 'รุ่นที่จดทะเบียนมากที่สุด'), function (id) {
        var t = S[id].top;
        return t ? add(el('span'), link(hrefFor('m', t), D.modelInfo[t].name), document.createTextNode(' · ' + pctOrDash(S[id].units ? 100 * mUnits[t] / S[id].units : null))) : '—';
      }] : null
    ]], [L('Trend', 'แนวโน้ม'), [
      [priorText(months, 'title'), function (id) { return S[id].prev === null ? '—' : fmt(S[id].prev) + L(' vehicles', ' คัน'); }],
      [priorText(months, 'short'), function (id) { return S[id].yoy === null ? '—' : pctText(S[id].yoy); }, function (id) { return S[id].yoy; }],
      [L('Latest month · ', 'เดือนล่าสุด · ') + monthLabel(last), function (id) { return fmt(S[id].last) + L(' vehicles', ' คัน') + (S[id].mom === null ? '' : ' (' + pctText(S[id].mom) + ')'); }, function (id) { return S[id].last; }],
      [last3 ? monthLabel(last3[0]) + '–' + monthLabel(last3[2]) + L(' vs the 3 months before', ' เทียบ 3 เดือนก่อนหน้า') : L('Last 3 months', '3 เดือนล่าสุด'),
        function (id) { return S[id].momentum === null ? '—' : pctText(S[id].momentum); }, function (id) { return S[id].momentum; }],
      [L('Best month in range', 'เดือนที่สูงสุดในช่วง'), function (id) { var p = S[id].peak; return p ? fmt(p[1]) + ' (' + monthLabel(p[0]) + ')' : '—'; }],
      kind === 'm' ? [L('Launch month (whole country)', 'เดือนเปิดตัว (ทั้งประเทศ)'), function (id) {
        var l = S[id].launch;
        return !l ? '—' : l.start === all[0] ? L('before ', 'ก่อน ') + monthLabel(all[0], true) : monthLabel(l.start, true);
      }] : null
    ]]];
    if (kind === 'b') groups.push([L('Fuel type', 'ชนิดเชื้อเพลิง'), [
      [L('Battery electric (BEV)', 'ไฟฟ้า (BEV)'), function (id) { return pctOrDash(S[id].bev); }],
      [L('Hybrid and plug-in hybrid', 'ไฮบริดและปลั๊กอินไฮบริด'), function (id) { return pctOrDash(S[id].hybrid); }]
    ]]);
    else {
      groups.push([L('Model price (sourced, all variants)', 'ราคาของรุ่น (มีแหล่งอ้างอิง ทุกรุ่นย่อย)'), [
        [L('Model starting price', 'ราคาเริ่มต้นของรุ่น'), function (id) { return S[id].price ? baht(S[id].price[0]) + priceCaveat(S[id].price) : noPrice(id); }, function (id) { return S[id].price ? -S[id].price[0] : null; }],
        [L('Highest variant price', 'ราคารุ่นย่อยสูงสุด'), function (id) { return S[id].price ? baht(S[id].price[1]) + priceCaveat(S[id].price) : noPrice(id); }],
        [L('Variants with a price', 'จำนวนรุ่นย่อยที่มีราคา'), function (id) { return S[id].price ? String(S[id].price[2]) : '—'; }]
      ]]);
      var SR = {};
      ids.forEach(function (id) { SR[id] = specRows(id); });
      groups.push([L('Specifications (chosen trim; the trim price is separate from the model price)', 'ข้อมูลจำเพาะ (รุ่นย่อยที่เลือก ราคาของรุ่นย่อยแยกจากราคาของรุ่นหลัก)'),
        SR[ids[0]].map(function (r, i) { return [r[0], function (id) { return SR[id][i][1]; }]; })]);
    }

    var tc = card(L('Comparison table', 'ตารางเปรียบเทียบ'), areaLabel(M.area) + ' · ' + span,
      L('The best value in each comparable row is highlighted; missing data shows as —, never zero', 'ค่าที่ดีที่สุดในแถวที่เทียบกันได้ถูกเน้นไว้ ข้อมูลที่ไม่มีแสดงเป็น — ไม่ใช่ศูนย์'));
    if (kind === 'm') tc.appendChild(el('p', { class: 'note' }, L(
      'Prices use the latest list prices we recorded. Non-official sources are marked unverified. Observation dates vary by model and promotions are excluded.',
      'ราคาอ้างอิงจากราคาปกติล่าสุดที่บันทึก แหล่งไม่ทางการระบุว่ายังไม่ยืนยัน วันที่บันทึกต่างกันตามรุ่นและไม่รวมราคาโปรโมชัน')));
    var t = el('table', { class: 'compare' }), thead = el('thead'), htr = el('tr'), csv = [[L('metric', 'รายการ')].concat(ids.map(function (id) { return nameFor(kind, id); }))];
    htr.appendChild(el('th', { scope: 'col' }, L('Measure', 'รายการเปรียบเทียบ')));
    ids.forEach(function (id, i) {
      var dot = el('i', { class: 'dot' });
      dot.style.background = seriesColor(i);
      htr.appendChild(add(el('th', { scope: 'col' }), dot, link(hrefFor(kind, id), nameFor(kind, id))));
    });
    add(t, add(thead, htr));
    var metas = [];   // rows by group, for the differences-only switch
    groups.forEach(function (g) {
      var tb = el('tbody'), gtr = el('tr', { class: 'group' });
      t.appendChild(tb);
      tb.appendChild(add(gtr, el('th', { scope: 'rowgroup', colspan: String(ids.length + 1) }, g[0])));
      var gm = { head: gtr, rows: [] };
      metas.push(gm);
      g[1].filter(Boolean).forEach(function (m) {
        var tr = el('tr'), best = null, row = [m[0]];
        if (m[2] && ids.length > 1) {
          var vals = ids.map(m[2]).filter(function (v) { return v !== null; });
          if (vals.length > 1) best = Math.max.apply(null, vals);
        }
        tr.appendChild(el('th', { scope: 'row' }, m[0]));
        ids.forEach(function (id) {
          var v = m[1](id), td = el('td', { class: best !== null && m[2](id) === best ? 'best' : '' });
          if (typeof v === 'string') td.textContent = v; else td.appendChild(v);
          row.push(td.textContent);
          tr.appendChild(td);
        });
        tb.appendChild(tr);
        gm.rows.push(tr);
        tr.csvRow = row;
        csv.push(row);
      });
    });
    if (AutoUI.enhanceTable) AutoUI.enhanceTable(t);
    var diff = el('input', { type: 'checkbox', role: 'switch', id: 'cmpDiff' }), diffNote = el('p', { class: 'note', role: 'status' });
    diff.checked = CMP.diff;
    function applyDiff() {
      CMP.diff = diff.checked;
      var hidden = 0;
      metas.forEach(function (g) {
        g.rows.forEach(function (tr) {
          tr.hidden = diff.checked && sameComparisonValues(tr);
          tr.classList.toggle('grid-excluded', tr.hidden);
          if (tr.hidden) hidden++;
        });
        g.head.hidden = g.rows.every(function (tr) { return tr.hidden; });
      });
      if (t.refreshGrid) t.refreshGrid();   // adds the table search on top
      diffNote.textContent = diff.checked ? hidden + L(' rows with identical values hidden', ' แถวที่ค่าเหมือนกันถูกซ่อน') : '';
    }
    diff.addEventListener('change', applyDiff);
    t.addEventListener('change', function () { if (ids.length > 1) applyDiff(); });   // a column was shown or hidden
    if (ids.length > 1) tc.appendChild(add(el('div', { class: 'controls' }), add(el('label', { class: 'switch' }), diff, el('span', {}, L('Show differences only', 'แสดงเฉพาะส่วนที่ต่างกัน'))), diffNote));
    if (kind === 'm') {
      var picks = el('div', { class: 'trim-picks' }), specGroup = metas[metas.length - 1];
      ids.forEach(function (id, col) {
        var status = el('span', { role: 'status' }), o = pickTrim(id);
        function showStatus() { status.replaceChildren(availability(id, pickTrim(id))); }
        if (!o) {
          picks.appendChild(add(el('div', { class: 'trim-item' }), el('strong', {}, modelName(id)), availability(id, null)));
          return;
        }
        picks.appendChild(add(el('div', { class: 'trim-item' }), trimPicker(id, modelName(id) + L(' · trim', ' · รุ่นย่อย'), function () {
          showStatus();
          // update cells in place so hidden columns, table search and focus survive
          specRows(id).forEach(function (r, i) {
            var tr = specGroup.rows[i], td = tr.querySelectorAll('td')[col];
            setCell(td, r[1]);
            tr.csvRow[col + 1] = td.textContent;
          });
          if (ids.length > 1) applyDiff(); else if (t.refreshGrid) t.refreshGrid();
        }), status));
        showStatus();
      });
      tc.appendChild(picks);
      tc.appendChild(renderOwnershipCompare(ids));
    }
    tc.appendChild(add(el('div', { class: 'table-wrap' }), t));
    if (ids.length > 1) applyDiff();
    var stem = 'thai-auto-data-compare-' + ids.join('-');
    var dlTable = el('button', { type: 'button', class: 'btn' }, L('Download table (CSV)', 'ดาวน์โหลดตาราง (CSV)'));
    dlTable.addEventListener('click', function () { downloadCSV(stem + '-summary.csv', csv.map(csvWords)); });
    tc.appendChild(add(el('div', { class: 'controls' }), dlTable, link('pages/compare/', L('Popular comparisons', 'เปรียบเทียบรถยอดนิยม'), 'btn'),
      el('span', { class: 'note' }, L('When you reuse it, credit thai-auto-data and the Department of Land Transport (CC BY 4.0)', 'เมื่อนำไปใช้ กรุณาอ้างอิง thai-auto-data และกรมการขนส่งทางบก (CC BY 4.0)'))));
    root.appendChild(tc);

    // ----- registrations over the selected range: units or share -----
    var totals = b.order.map(function (k) { return sumValues(sumById(idx, 'b', b.months[k], cats)); });
    var series = ids.map(function (id) { return seriesFor(idx, kind, id, b, cats); });
    var share = series.map(function (s) { return s.map(function (v, i) { return totals[i] ? 100 * v / totals[i] : 0; }); });
    var rc = card(L('Registrations', 'ยอดจดทะเบียน'), L('Compare · ', 'เปรียบเทียบ · ') + areaLabel(M.area));
    var modeSeg = el('div', { class: 'seg', role: 'group', 'aria-label': L('Unit', 'หน่วย') });
    var rbox = add(el('div', { class: 'chart-box tall' }), el('canvas', { 'aria-label': L('Registrations comparison chart', 'กราฟเปรียบเทียบยอดจดทะเบียน') }));
    function drawTrend() {
      var units = CMP.mode === 'units', opt = baseOptions();
      Object.assign(rbox.firstChild.dataset, { exportKey: 'compare-registrations', unit: units ? 'registrations' : 'share' });
      opt.plugins.legend.display = ids.length > 1 && !withEndLabels(opt, rbox.firstChild, ids.map(function (id) { return nameFor(kind, id); }));
      lineLegend(opt); lastTicks(opt);
      opt.scales.y.ticks.callback = units ? kTicks : function (v) { return v + '%'; };
      opt.plugins.tooltip.callbacks.label = function (ctx) {
        return ' ' + ctx.dataset.label + ': ' + (units ? fmt(ctx.raw) + L(' vehicles', ' คัน') : ctx.raw.toFixed(2) + '%');
      };
      if (charts['d-cmp']) charts['d-cmp'].destroy();
      charts['d-cmp'] = createChart(rbox.firstChild, {
        type: 'line', options: opt, plugins: [endLabels],
        data: { labels: b.labels, datasets: ids.map(function (id, i) {
          return { label: nameFor(kind, id), borderColor: seriesColor(i), backgroundColor: seriesColor(i), borderWidth: 2,
            pointRadius: lonePoint(units ? series[i] : share[i]), pointHoverRadius: 5, tension: 0, data: units ? series[i] : share[i] };
        }) }
      });
    }
    [['units', L('Vehicles', 'จำนวน (คัน)')], ['share', L('Share (%)', 'ส่วนแบ่ง (%)')]].forEach(function (m) {
      var bt = el('button', { type: 'button', 'aria-pressed': String(CMP.mode === m[0]) }, m[1]);
      bt.addEventListener('click', function () {
        CMP.mode = m[0];
        modeSeg.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === bt)); });
        drawTrend();
      });
      modeSeg.appendChild(bt);
    });
    rc.head.appendChild(modeSeg);
    rc.appendChild(rbox);
    var dlSeries = el('button', { type: 'button', class: 'btn' }, L('Download the series (CSV)', 'ดาวน์โหลดยอดรายช่วง (CSV)'));
    dlSeries.addEventListener('click', function () {
      var head = ['period', 'first_month', 'last_month'].concat(ids.map(function (id) { return id + '_units'; })).concat(ids.map(function (id) { return id + '_share_pct'; }));
      downloadCSV(stem + '-series.csv', [head].concat(b.order.map(function (k, j) {
        var ms = b.months[k];
        return [k, ms[0], ms[ms.length - 1]].concat(series.map(function (s) { return s[j]; })).concat(share.map(function (s) { return s[j].toFixed(3); }));
      })));
    });
    rc.appendChild(add(el('div', { class: 'controls' }), dlSeries));
    root.appendChild(rc);
    drawTrend();

    regionCompare(root, kind, ids, months, cats);
    if (kind === 'b') fuelCompare(root, ids, bf, cur);
    else comparePrices(root, ids);
  }

  function regionCompare(root, kind, ids, months, cats) {
    var c = card(L('Share by region', 'ส่วนแบ่งแยกตามภูมิภาค'), L('Compare', 'เปรียบเทียบ'),
      (kind === 'b' ? L('Each brand\'s share of each region\'s market', 'ส่วนแบ่งของแต่ละยี่ห้อในตลาดของแต่ละภาค') : L('Each model\'s share of each region\'s market', 'ส่วนแบ่งของแต่ละรุ่นในตลาดของแต่ละภาค')) +
      L('; period and categories follow the filters; all regions shown', ' ช่วงเวลาและประเภทรถตามตัวกรอง แสดงทุกภูมิภาค'));
    var box = add(el('div', { class: 'chart-box tall' }), el('canvas', { 'aria-label': L('Share of the chosen items in each region', 'ส่วนแบ่งของรายการที่เลือกในแต่ละภูมิภาค'), 'data-dimension': 'region', 'data-unit': 'share', 'data-export-key': 'compare-regions' }));
    c.appendChild(box); root.appendChild(c);
    renderRegionalChart(box, function (groups) {
      if (!box.isConnected) return;
      var gt = groupTotals(groups, kind, months, cats), bt = groupTotals(groups, 'b', months, cats);
      var o = baseOptions();
      o.indexAxis = 'y';
      o.scales.x.ticks.callback = function (v) { return v + '%'; };
      o.scales.y.grid = { display: false };
      o.interaction = { mode: 'index', intersect: false, axis: 'y' };
      o.plugins.tooltip.callbacks.label = function (ctx) { return ' ' + ctx.dataset.label + ': ' + ctx.raw.toFixed(2) + '%'; };
      charts['d-cmpRegion'] = createChart(box.firstChild, {
        type: 'bar', options: o,
        data: { labels: REGION_GROUPS.map(function (r) { return r[1]; }), datasets: ids.map(function (id, i) {
          return { label: nameFor(kind, id), backgroundColor: seriesColor(i), borderRadius: 3, borderSkipped: 'start', barPercentage: 0.85,
            data: REGION_GROUPS.map(function (r) { var tt = sumValues(bt[r[0]]); return tt ? 100 * (gt[r[0]][id] || 0) / tt : 0; }) };
        }) }
      });
    });
  }

  // brands only: powertrain mix as 100% bars (one bar per brand)
  function fuelCompare(root, ids, bf, units) {
    var c = card(L('Fuel type', 'ชนิดเชื้อเพลิง'), L('Compare', 'เปรียบเทียบ'), L('Each brand\'s vehicles by the fuel type the DLT records, under the filters above', 'สัดส่วนของยอดแต่ละยี่ห้อตามชนิดเชื้อเพลิงที่กรมฯ บันทึก ตามตัวกรองด้านบน'));
    var box = add(el('div', { class: 'chart-box' }), el('canvas', { 'aria-label': L('Powertrain mix of the chosen brands', 'สัดส่วนชนิดเชื้อเพลิงของยี่ห้อที่เลือก'), 'data-dimension': 'brand', 'data-unit': 'share', 'data-export-key': 'compare-fuel' }));
    box.style.height = (90 + 44 * ids.length) + 'px';
    c.appendChild(box); root.appendChild(c);
    var o = baseOptions();
    o.indexAxis = 'y';
    o.scales.x.stacked = true; o.scales.y.stacked = true; o.scales.x.max = 100;
    o.scales.x.ticks.callback = function (v) { return v + '%'; };
    o.scales.y.grid = { display: false };
    o.interaction = { mode: 'index', intersect: false, axis: 'y' };
    o.plugins.tooltip.callbacks.label = function (ctx) { return ctx.raw ? ' ' + ctx.dataset.label + ': ' + ctx.raw.toFixed(1) + '%' : null; };
    charts['d-cmpFuel'] = createChart(box.firstChild, {
      type: 'bar', options: o, plugins: [segLabels],
      data: { labels: ids.map(brandLabel), datasets: FUELS.map(function (f, i) {
        return { label: f[1], backgroundColor: fuelColor(f[0]), borderColor: css('--surface'), borderWidth: { right: 1 }, borderSkipped: false, barPercentage: 0.7,
          data: ids.map(function (id) { return units[id] ? 100 * (bf[id + '|' + f[0]] || 0) / units[id] : 0; }) };
      }).filter(function (d) { return d.data.some(function (v) { return v; }); }) }
    });
  }

  // models only: price ranges as floating bars (one axis: baht) and the variant prices behind them
  function comparePrices(root, ids) {
    var priced = ids.filter(function (id) { return priceRange(id); });
    var pc = card(L('Price range', 'ช่วงราคา'), L('Sourced price', 'ราคาที่มีแหล่งอ้างอิง'), priced.length ? L('Bars span the lowest to highest price of the variants with data', 'แท่งคือช่วงราคาต่ำสุดถึงสูงสุดของรุ่นย่อยที่มีข้อมูล') : L('None of the selected models has a current sourced price', 'รุ่นที่เลือกยังไม่มีราคาปัจจุบันพร้อมแหล่งอ้างอิง'));
    root.appendChild(pc);
    if (!priced.length) return;
    var pbox = add(el('div', { class: 'chart-box' }), el('canvas', { 'aria-label': L('Price ranges of the selected models', 'ช่วงราคาของรุ่นที่เลือก'), 'data-dimension': 'model', 'data-unit': 'price', 'data-export-key': 'compare-price' }));
    pbox.style.height = (70 + 48 * priced.length) + 'px';
    pc.appendChild(pbox);
    var unverified = priced.filter(function (id) { return priceRange(id)[3]; }).map(modelName);
    if (unverified.length) pbox.firstChild.dataset.exportNote = L('Includes non-official, unverified prices for ', 'รวมราคาจากแหล่งไม่ทางการที่ยังไม่ยืนยันสำหรับ ') + unverified.join(', ');
    var po = baseOptions();
    po.indexAxis = 'y';
    po.interaction = { mode: 'nearest', intersect: true };
    po.plugins.legend.display = false;
    po.scales.x.grid = { color: css('--grid') }; po.scales.x.beginAtZero = false;
    po.scales.x.ticks.callback = function (v) { return '฿' + (v / 1000) + 'k'; };
    po.scales.y.grid = { display: false }; po.scales.y.beginAtZero = false;
    po.plugins.tooltip.callbacks.label = function (ctx) { return ' ' + rangeText(priceRange(priced[ctx.dataIndex])); };
    charts['d-price'] = createChart(pbox.firstChild, {
      type: 'bar', options: po,
      data: {
        labels: priced.map(modelName),
        datasets: [{ exportData: priced.map(function (id) { return priceRange(id).slice(0, 2); }), data: priced.map(function (id) { var r = priceRange(id); return r[0] === r[1] ? [r[0] - 2000, r[1] + 2000] : [r[0], r[1]]; }),
          backgroundColor: priced.map(function (id) { return seriesColor(ids.indexOf(id)); }), borderRadius: 4, borderSkipped: false, maxBarThickness: 22 }]
      }
    });
    priced.forEach(function (id) {
      pc.appendChild(add(el('details'), el('summary', {}, L('Variant prices: ', 'ราคารุ่นย่อย ') + modelName(id)),
        add(el('div', { class: 'table-wrap' }), table([[L('Variants', 'รุ่นย่อย')], [L('Price', 'ราคา'), 1], [L('Source', 'แหล่งที่มา')]], currentPrices(id).filter(function (p) { return p.price_type === 'list'; }).map(function (p) {
          return add(el('tr'), add(el('td'), sourceLabel(p.variant)), el('td', { class: 'n' }, baht(p.price_thb)), add(el('td'), srcLink(p, p.source_publisher + ' · ' + dateLabel(p.observed_on))));
        })))));
    });
  }

  function notFound(root, msg) {
    add(root, crumbs([[msg]]), add(el('section', { class: 'card empty-state' }), el('h2', { class: 'page-title' }, msg),
      el('p', { class: 'note' }, L('The link may be old or mistyped; try the ranking page', 'ลิงก์อาจเก่าหรือพิมพ์ผิด ลองดูจากหน้าอันดับ')), link('#/ranking' + filterQuery(), L('Go to the ranking', 'ไปหน้าอันดับ'), 'btn')));
  }
  function crumbs(items) {
    var nav = el('nav', { class: 'crumbs', 'aria-label': L('Breadcrumb', 'เส้นทางหน้าเว็บ') });
    nav.appendChild(link('#/', L('Home', 'หน้าแรก')));
    items.forEach(function (it) {
      nav.appendChild(el('span', { 'aria-hidden': 'true' }, ' / '));
      nav.appendChild(it[1] ? link(it[1], it[0]) : el('span', { 'aria-current': 'page' }, it[0]));
    });
    return nav;
  }

  var variantsPromise = null;
  function loadVariants() {
    if (!variantsPromise) {
      variantsPromise = load('summaries/variant_monthly.csv').then(function (rows) {
        D.variantsBy = {};
        rows.forEach(function (v) { (D.variantsBy[v.model_id] = D.variantsBy[v.model_id] || []).push(v); });
      }).catch(function (error) { variantsPromise = null; throw error; });
    }
    return variantsPromise;
  }

  // ---------- router ----------
  var PAGES = ['costs', 'personal', 'quality', 'analytics', 'dashboard', 'finder', 'ev', 'periods', 'report', 'overview', 'watchlist', 'ranking', 'trends', 'powertrain', 'segments', 'origin', 'regions', 'seasonality', 'prices', 'launches', 'data'];
  function route() {
    if (appDialog.open) appDialog.close();
    if (views.open) views.close();
    closeChart();
    var h = location.hash || '#/';
    if (h.indexOf('#/') !== 0) return;   // in-page anchors such as #cite
    var parts = h.slice(2).split('?'), path = parts[0].replace(/\/$/, '');
    var nextLang = new URLSearchParams(parts[1]).get('lang');
    if ((nextLang === 'th' || nextLang === 'en') && nextLang !== LANG) { location.reload(); return; }
    var m = path.match(/^(brand|model|compare)(?:\/(.*))?$/), page;
    if (m) {
      page = m[1]; D.detailArg = m[2] || '';
      try { D.detailArg = decodeURIComponent(D.detailArg); } catch (e) { /* invalid ID */ }
    } else {
      page = PAGES.indexOf(path || 'overview') >= 0 ? path || 'overview' : 'overview';
      // unknown route (e.g. #/models): show the overview and make the URL say so, instead of a soft-404 under a wrong address
      if (path && page === 'overview' && path !== 'overview') history.replaceState(null, '', '#/overview' + (parts.length > 1 ? '?' + parts[1] : ''));
      D.detailArg = '';
    }
    if (parts.length > 1) {
      applyQuery(parts[1], page);
      D.controlsBuilt = false;
    } else if (page === 'ranking' && A.kind !== 'b') {
      A.kind = 'b';
      D.controlsBuilt = false;
    }
    if (page === 'ev') {
      var evParams = new URLSearchParams(parts[1]);
      evMode = ['growth', 'battle'].includes(evParams.get('mode')) ? evParams.get('mode') : 'share';
      evPair = (evParams.get('brands') || '').split(',').filter(function (id) { return Object.hasOwn(D.brandName, id); }).slice(0,2);
    }
    if (page === 'costs') {
      var costParams = new URLSearchParams(parts[1]);
      costModel = costParams.get('car');
      if (costModel && costParams.get('trim')) TRIM[costModel] = costParams.get('trim');
    }
    var detailParams = new URLSearchParams(parts[1]);
    var ownershipParam = page === 'compare' && parseCompareArg(D.detailArg).kind === 'm'
      ? detailParams.get('ownership') : null;
    D.sharedOwnership = readOwnershipView(ownershipParam);
    D.openOwnership = ownershipParam === '1' || !!D.sharedOwnership;
    D.priceHistoryTrim = page === 'model' ? detailParams.get('history') : null;
    if (page === 'analytics') readAnalytics(new URLSearchParams(parts[1]));
    if (page === 'dashboard') layout = dashboardLayout(new URLSearchParams(parts[1]).get('charts'));
    if (page === 'finder') finder = finderQuery(new URLSearchParams(parts[1]));
    if (page === 'periods' || page === 'report') readAnalysis(page, new URLSearchParams(parts[1]));
    buildControlsOnce();
    var changed = page !== D.page || (m && D.lastArg !== D.detailArg);
    var drawerOpen = document.body.classList.contains('nav-open');
    D.focusRoute = !!D.page && (changed || drawerOpen || D.priceHistoryTrim || D.openOwnership);
    D.page = page; D.lastArg = D.detailArg;
    document.getElementById('status').hidden = page === 'overview';
    if (changed) {
      destroyCharts('');
      document.getElementById('viewNotice').textContent = '';
    }
    document.querySelectorAll('[data-page]').forEach(function (sec) { sec.hidden = true; });
    var detail = document.getElementById('detail');
    detail.hidden = !m;
    if (!m) detail.textContent = '';
    document.querySelectorAll('[data-page~="' + page + '"]').forEach(function (sec) { sec.hidden = false; });
    delete document.documentElement.dataset.deepLink;
    var pf = pageFilters(page);
    filterBar.hidden = false;
    document.getElementById('shareLink').hidden = page === 'watchlist';
    document.querySelector('.filter-actions').hidden = !Object.keys(pf).length;
    if (panel.open) setFilterPanel(false);
    document.getElementById('fRange').hidden = !pf.range;
    document.getElementById('fCustom').hidden = !pf.range || M.range !== 'custom';
    document.getElementById('fGrain').hidden = !pf.grain;
    document.getElementById('fCats').hidden = !pf.cats;
    document.getElementById('categoryHelp').hidden = !pf.cats;
    document.getElementById('fArea').parentNode.hidden = !pf.area;
    setNav(page === 'brand' || page === 'model' ? '' : page);
    var title = document.querySelector('.side-nav a[data-nav="' + page + '"]');
    updateHeading(page, title);
    if (page === 'overview') document.title = overviewTitle;
    else if (!m) document.title = (title ? title.textContent : L('Thai Car Market', 'ตลาดรถยนต์ไทย')) + ' · thai-auto-data';
    renderExplorer();
    rememberPage(page);
  }
  function updateHeading(page, nav) {
    var heading = document.getElementById('sectionHeading');
    document.getElementById('homeHeading').hidden = page !== 'overview';
    heading.hidden = page === 'overview';
    if (heading.hidden) return;

    // Reuse the localized navigation and overview copy.
    var title = heading.querySelector('h1'), description = heading.querySelector('p');
    var entry = nav && document.querySelector('.explore-card[href="' + nav.getAttribute('href') + '"] span');
    var label = nav ? nav.textContent : page === 'brand' ? L('Brand profile', 'ข้อมูลยี่ห้อ') : L('Model profile', 'ข้อมูลรุ่นรถ');
    var icon = nav || document.querySelector('[data-nav="segments"]');
    title.replaceChildren(icon.querySelector('svg').cloneNode(true), label);
    description.textContent = page === 'watchlist' ? L('Saved brands and models on this browser', 'ยี่ห้อและรุ่นรถที่บันทึกในเบราว์เซอร์นี้') : entry ? entry.textContent : '';
    description.hidden = !description.textContent;
  }
  var navKey = 'thai-auto-data.navGroups';
  var navGroups = Array.from(document.querySelectorAll('.side-group button'));
  function expandGroup(button, expanded) {
    button.setAttribute('aria-expanded', String(expanded));
    document.getElementById(button.getAttribute('aria-controls')).classList.toggle('folded', !expanded);
  }
  function setupGroups() {
    var saved = [];
    try { saved = (localStorage.getItem(navKey) || '').split(','); } catch (e) {}
    navGroups.forEach(function (button) {
      expandGroup(button, !saved.includes(button.getAttribute('aria-controls')));
      button.onclick = function () {
        expandGroup(button, button.getAttribute('aria-expanded') !== 'true');
        var folded = navGroups.filter(function (b) { return b.getAttribute('aria-expanded') === 'false'; });
        try { localStorage.setItem(navKey, folded.map(function (b) { return b.getAttribute('aria-controls'); }).join(',')); } catch (e) {}
      };
    });
  }
  function setNav(page) {
    setDrawer(false);
    document.querySelectorAll('.side-nav a, .bottom-nav a').forEach(function (a) {
      if ((a.dataset.nav || a.dataset.tab) === page) {
        a.setAttribute('aria-current', 'page');
        if (a.dataset.nav) expandGroup(a.parentNode.previousElementSibling.querySelector('button'), true);
      } else a.removeAttribute('aria-current');
    });
  }

  // ---------- boot ----------
  function focusTarget(target) {
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus();
  }
  function focusPage() {
    var root = ['brand', 'model', 'compare'].includes(D.page) ? document.getElementById('detail')
      : document.querySelector('[data-page~="' + D.page + '"]:not([hidden])');
    var target = D.priceHistoryTrim ? '#priceHistory' : D.openOwnership ? '#ownershipCompare > summary' : 'h2';
    focusTarget(root && (root.querySelector(target) || root.querySelector('h2')) || document.getElementById('main'));
  }

  // phones: the side navigation becomes a modal drawer
  var menu = document.getElementById('menuBtn'), side = document.getElementById('side');
  var backdrop = document.getElementById('navBackdrop'), skip = document.getElementById('skipLink');
  var closeDrawer = document.getElementById('drawerClose');
  var bottomMenu = document.querySelector('.bottom-nav button'), menuOpener = menu;
  function setDrawer(open, restoreFocus) {
    document.body.classList.toggle('nav-open', open);
    document.querySelector('.page').inert = open;
    skip.inert = open;
    menu.setAttribute('aria-expanded', String(open));
    bottomMenu.setAttribute('aria-expanded', String(open));
    backdrop.hidden = !open;
    if (open) {
      side.setAttribute('role', 'dialog');
      side.setAttribute('aria-modal', 'true');
      side.setAttribute('aria-label', L('Pages', 'หน้าเว็บ'));
      closeDrawer.focus();
    } else {
      ['role', 'aria-modal', 'aria-label'].forEach(function (a) { side.removeAttribute(a); });
      if (restoreFocus) menuOpener.focus();
    }
  }
  menu.onclick = bottomMenu.onclick = function () { menuOpener = this; setDrawer(true); };
  document.querySelector('.bottom-nav').addEventListener('click', function (event) {
    var link = event.target.closest('a');
    if (link && link.getAttribute('aria-current') && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      window.scrollTo(0, 0);
    }
  });
  backdrop.onclick = closeDrawer.onclick = function () { setDrawer(false, true); };
  skip.onclick = function (e) { e.preventDefault(); focusTarget(document.getElementById('main')); };
  document.addEventListener('keydown', function (e) {
    if (!document.body.classList.contains('nav-open')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setDrawer(false, true);
    } else if (e.key === 'Tab') {
      var links = side.querySelectorAll('a[href], .side-group button, #installApp:not([hidden])'), last = Array.from(links).filter(function (link) { return link.getClientRects().length; }).pop();
      if ((e.shiftKey && document.activeElement === closeDrawer) || (!e.shiftKey && document.activeElement === last)) {
        e.preventDefault();
        (e.shiftKey ? last : closeDrawer).focus();
      }
    }
  });
  side.addEventListener('click', function (e) {
    var link = e.target.closest('a[href]');
    if (link && link.hash === location.hash && document.body.classList.contains('nav-open')) {
      e.preventDefault();
      setDrawer(false);
      focusPage();
    }
  });
  window.matchMedia('(max-width: 960px)').addEventListener('change', function (e) {
    var active = document.activeElement;
    var drawerOpen = document.body.classList.contains('nav-open');
    if (e.matches) {
      if (!drawerOpen && side.contains(active)) menu.focus();
    } else if (drawerOpen) {
      setDrawer(false);
      if (active === closeDrawer || active === document.body) {
        (side.querySelector('[aria-current="page"]') || side.querySelector('a')).focus();
      }
    }
  });
  translateStatic();
  setupGroups();
  var sidebarToggle = document.getElementById('sidebarToggle');
  function syncSidebar() {
    var compact = document.documentElement.classList.contains('compact');
    sidebarToggle.setAttribute('aria-expanded', String(!compact));
    sidebarToggle.title = compact ? L('Expand sidebar', 'ขยายเมนู') : L('Collapse sidebar', 'ย่อเมนู');
    sidebarToggle.setAttribute('aria-label', sidebarToggle.title);
  }
  side.querySelectorAll('[data-nav]').forEach(function (a) { a.title = a.textContent; });
  syncSidebar();
  sidebarToggle.hidden = false;
  sidebarToggle.onclick = function () {
    var compact = document.documentElement.classList.toggle('compact');
    syncSidebar();
    try { localStorage.setItem('thai-auto-data.sidebar', compact ? 'compact' : 'full'); } catch (e) {}
  };
  document.getElementById('insights').setAttribute('aria-label', L('Quick insights', 'สรุปตามตัวกรอง'));
  var install = document.getElementById('installApp'), installPrompt;
  var standalone = window.matchMedia('(display-mode: standalone)');
  function updateInstall() {
    install.hidden = standalone.matches || !!navigator.standalone || !window.isSecureContext;
  }
  updateInstall();
  standalone.addEventListener('change', updateInstall);
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    installPrompt = event;
    updateInstall();
  });
  window.addEventListener('appinstalled', function () {
    installPrompt = null; install.hidden = true;
  });
  install.onclick = function () {
    if (document.body.classList.contains('nav-open')) setDrawer(false, true);
    if (installPrompt) {
      var prompt = installPrompt;
      installPrompt = null;
      prompt.prompt().catch(installGuide);
    } else installGuide();
  };
  function installGuide() {
    openPanel(L('Install Thai Auto Data', 'ติดตั้ง Thai Auto Data'),
      el('p', {}, L('On iPhone or iPad, open in Safari, tap Share and choose Add to Home Screen.', 'บน iPhone หรือ iPad เปิดใน Safari แตะแชร์ แล้วเลือกเพิ่มไปยังหน้าจอโฮม')),
      el('p', {}, L('In other browsers, look for Install app or Add to Home Screen in the browser menu. Availability varies by browser.', 'ในเบราว์เซอร์อื่น เปิดเมนูแล้วมองหาติดตั้งแอปหรือเพิ่มไปยังหน้าจอหลัก ตัวเลือกขึ้นอยู่กับเบราว์เซอร์')),
      el('p', { class: 'note' }, L('Load each area online first to use its cached data offline.', 'เปิดข้อมูลพื้นที่ที่ต้องการขณะออนไลน์ก่อน เพื่อเก็บข้อมูลไว้ใช้ออฟไลน์')));
  }
  function showOfflineStatus() { document.getElementById('offlineNotice').hidden = navigator.onLine; }
  window.addEventListener('online', showOfflineStatus);
  window.addEventListener('offline', showOfflineStatus);
  showOfflineStatus();
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      var sw = navigator.serviceWorker, applying = false;
      sw.addEventListener('controllerchange', function () { if (applying) location.reload(); });
      sw.register('sw.js').then(function (registration) {
        function offer() {
          if (!sw.controller || !registration.waiting) return;
          document.getElementById('appUpdate').hidden = false;
          document.getElementById('applyUpdate').onclick = function () {
            if (!registration.waiting) return location.reload();
            applying = true;
            registration.waiting.postMessage('ACTIVATE_UPDATE');
          };
        }
        function track() {
          var worker = registration.installing;
          if (worker) worker.addEventListener('statechange', offer);
          offer();
        }
        track();
        registration.addEventListener('updatefound', track);
      }).catch(function (error) { console.warn(error); });
    });
  }
  var bootRetry = document.getElementById('bootRetry');
  bootRetry.onclick = function () { location.reload(); };
  document.querySelectorAll('[data-lang]').forEach(function (a) {
    if (a.getAttribute('data-lang') === LANG) a.setAttribute('aria-current', 'true');
    a.addEventListener('click', function (e) { e.preventDefault(); if (a.getAttribute('data-lang') !== LANG) setLang(a.getAttribute('data-lang')); });
  });
  if (!window.Chart) {
    bootRetry.hidden = false;
    var unavailable = document.getElementById('status');
    unavailable.className = 'status error';
    unavailable.textContent = L('Could not load the interactive charts.', 'โหลดกราฟแบบโต้ตอบไม่สำเร็จ');
    return;
  }
  Promise.all([
    load('summaries/market_monthly.csv'), load('data/brands.csv'), load('data/models.csv'),
    load('summaries/province_monthly.csv'), load('data/provinces.csv'), load('data/population.csv')
  ]).then(function (res) {
    D.provBy = {};
    res[3].forEach(function (r) { var p = D.provBy[r.period] = D.provBy[r.period] || {}; (p[r.province_iso] = p[r.province_iso] || {})[r.category] = +r.units; });
    D.provinceInfo = {}; D.regionName = {};
    res[4].forEach(function (p) { D.provinceInfo[p.province_iso] = p; D.regionName[p.region] = LANG === 'en' ? REGION_EN[p.region] : p.region_th; });
    D.population = {}; res[5].forEach(function (p) { D.population[p.province_iso] = +p.population; D.populationAsOf = p.as_of; });
    D.provisional = res[0].filter(function (r) { return r.status === 'provisional'; });   // national totals only; exclude from area analysis
    D.market = res[0].filter(function (r) { return r.status !== 'provisional'; });
    D.okSet = {}; D.marketBy = {};
    D.market.forEach(function (r) { D.marketBy[r.period] = r; if (r.status === 'ok') D.okSet[r.period] = true; });
    D.provisional.forEach(function (r) { D.marketBy[r.period] = r; });   // readable by unitsFor for the whole country, but never in okSet
    D.brandName = {}; D.brandCountry = {};
    res[1].forEach(function (b) { D.brandName[b.brand_id] = b.name; D.brandCountry[b.brand_id] = b.parent_country; });
    D.modelInfo = {}; res[2].forEach(function (m) { D.modelInfo[m.model_id] = m; });
    initFavorites();
    initPersonal();
    AutoUI.setupSearch(res[1], res[2], hrefFor);
    D.statusText = L('Latest complete data: ', 'ข้อมูลครบล่าสุด: ') + monthLabel(lastOk(), true) + L(' · Source: Department of Land Transport', ' · แหล่งข้อมูล: กรมการขนส่งทางบก');
    var stEl = document.getElementById('status');
    stEl.className = 'status';
    stEl.textContent = D.statusText;
    window.addEventListener('hashchange', route);
    route();
    window.addEventListener('themechange', function () { renderExplorer(); });
  }).catch(function (e) {
    var st = document.getElementById('status');
    st.hidden = false;
    st.className = 'status error';
    st.textContent = L('Dashboard data could not load. Try again.', 'โหลดข้อมูลแดชบอร์ดไม่สำเร็จ กรุณาลองใหม่');
    bootRetry.hidden = false;
    console.error(e);
  });

  document.getElementById('shareLink').addEventListener('click', function () {
    var button = this;
    var url = D.page === 'ranking' ? new URL((A.kind === 'b' ? 'pages/brands/' : 'pages/models/') + location.hash, location.href).href : location.href;
    if (D.page === 'compare') url = ownershipShareUrl(url);
    if (!url) return;
    function done() {
      button.classList.add('copied');
      button.querySelector('span').textContent = L('Link copied', 'คัดลอกลิงก์แล้ว');
      document.getElementById('viewNotice').textContent = L('Link copied.', 'คัดลอกลิงก์แล้ว');
    }
    if (!navigator.clipboard) { window.prompt(L('Copy this link', 'คัดลอกลิงก์นี้'), url); return; }
    navigator.clipboard.writeText(url).then(done, function () { window.prompt(L('Copy this link', 'คัดลอกลิงก์นี้'), url); });
  });

  document.getElementById('copyCite').addEventListener('click', function () {
    var t = document.getElementById('citeText').textContent, b = this;
    function selectCitation() {
      var r = document.createRange(); r.selectNodeContents(document.getElementById('citeText'));
      var s = getSelection(); s.removeAllRanges(); s.addRange(r);
      document.getElementById('viewNotice').textContent = L('Citation selected. Copy the selected text.', 'เลือกข้อความอ้างอิงแล้ว กดคัดลอกข้อความที่เลือก');
    }
    if (!navigator.clipboard) { selectCitation(); return; }
    navigator.clipboard.writeText(t).then(function () {
      b.textContent = L('Copied', 'คัดลอกแล้ว');
      document.getElementById('viewNotice').textContent = L('Citation copied.', 'คัดลอกข้อความอ้างอิงแล้ว');
    }, selectCitation);
  });
})();
