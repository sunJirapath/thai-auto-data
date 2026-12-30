/* Joins list prices to specs per trim. Trims match on case and whitespace only, or through an explicit alias row. */
(function () {
  'use strict';
  function norm(name) { return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  function byModel(rows) {
    var groups = new Map();
    (rows || []).forEach(function (r) { groups.set(r.model_id, (groups.get(r.model_id) || []).concat(r)); });
    return groups;
  }
  // Same "newest" rule as currentPrices() in site/app.js.
  function priceDate(p) { return p.effective_from || p.published_on || p.observed_on; }
  function newer(p, cur) {
    return priceDate(p) > priceDate(cur) || (priceDate(p) === priceDate(cur) && p.observed_on > cur.observed_on);
  }

  // A dated past list price: shown in price history, never offered as current.
  function historyOnly(p) { return String(p.note || '').indexOf('[history-only]') >= 0; }

  function list(prices, specs, aliases) {
    var latest = new Map(), used = new Set();
    (prices || []).forEach(function (p) {
      if (p.price_type !== 'list' || historyOnly(p)) return;
      var k = norm(p.variant), cur = latest.get(k);
      if (!cur || newer(p, cur)) latest.set(k, p);
    });
    var options = (specs || []).map(function (s) {
      var k = norm(s.variant), alias;
      // An exact trim wins over an alias, so two options never share a label.
      if (k && !latest.has(k)) {
        alias = (aliases || []).find(function (a) { return a.model_id === s.model_id && norm(a.spec_variant) === k; });
        k = alias ? norm(alias.price_variant) : '';
      }
      var price = k && latest.get(k) || null;
      if (price) used.add(price);
      return { variant: s.variant, price: price, spec: s };
    });
    latest.forEach(function (p) { if (!used.has(p)) options.push({ variant: p.variant, price: p, spec: null }); });
    // Cheapest first, unpriced trims last.
    return options.sort(function (a, b) {
      return !a.price - !b.price || (a.price ? a.price.price_thb - b.price.price_thb : 0);
    });
  }

  function coverage(models, prices, specs, aliases) {
    var pricesBy = byModel(prices), specsBy = byModel(specs), ids = new Set(models.map(function (m) { return m.model_id; }));
    var out = { total: ids.size, priced: 0, verified: 0, withSpecs: 0, linked: 0, variants: 0 };
    ids.forEach(function (id) {
      var options = list(pricesBy.get(id), specsBy.get(id), aliases);
      out.priced += options.some(function (o) { return o.price; });
      out.verified += options.some(function (o) { return o.price && o.price.status === 'verified'; });
      out.withSpecs += specsBy.has(id);
      out.linked += options.filter(function (o) { return o.price && o.spec; }).length;
      out.variants += options.length;
    });
    return out;
  }

  var CarVariants = { list: list, coverage: coverage, historyOnly: historyOnly };
  if (typeof window !== 'undefined') window.CarVariants = CarVariants;
  if (typeof module !== 'undefined') module.exports = CarVariants;
})();
