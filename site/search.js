/* Shared by the dashboard and the standalone archive pages. */
(function () {
  'use strict';
  function L(en, th) { return document.documentElement.lang === 'th' ? th : en; }

  function parseCSV(text) {
    var rows = [], row = [], field = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') q = false;
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    var head = rows.shift();
    return rows.map(function (r) {
      var o = {};
      head.forEach(function (h, j) { o[h] = r[j] === undefined ? '' : r[j]; });
      return o;
    });
  }
  function load(path) {
    return fetch(path).then(function (r) {
      if (!r.ok) throw new Error(path + ' (' + r.status + ')');
      return r.text();
    }).then(parseCSV);
  }

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === 'class') e.className = attrs[k]; else e.setAttribute(k, attrs[k]);
    }
    if (tag === 'canvas') e.setAttribute('role', 'img');
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function add(parent) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]); return parent; }

  // Search box: the WAI-ARIA APG combobox with list autocomplete (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/),
  // keyboard behaviour after Downshift (MIT): arrows move, Enter picks, Escape closes then clears; focus stays in the box.
  // o: { id, label, placeholder, disabled, items: () => [{ id, label, sub, units }], onPick: id => void }
  function comboBox(o) {
    var wrap = el('div', { class: 'combo' }), listId = o.id + '-list';
    var input = el('input', { type: 'text', id: o.id, role: 'combobox', autocomplete: 'off', spellcheck: 'false', 'aria-autocomplete': 'list',
      'aria-expanded': 'false', 'aria-controls': listId, 'aria-label': o.label, placeholder: o.placeholder });
    input.disabled = !!o.disabled;
    var list = el('ul', { role: 'listbox', id: listId, class: 'combo-list', 'aria-label': o.label });
    var live = el('span', { class: 'sr-only', 'aria-live': 'polite' });
    var shown = [], active = -1;
    list.hidden = true;
    function filter(q) {
      var all = o.items(), toks = q.toLowerCase().split(/\s+/).map(function (t) { return t.replace(/[-_.()]/g, ''); }).filter(Boolean);
      if (!toks.length) return all.slice().sort(function (a, b) { return b.units - a.units; }).slice(0, 8);   // empty box: biggest first
      var whole = toks.join('');
      return all.map(function (it) {
        var flat = it.label.toLowerCase().replace(/[\s\-_.()]+/g, '');
        if (!toks.every(function (t) { return flat.indexOf(t) >= 0; })) return null;
        var starts = flat.indexOf(whole) === 0 || it.label.toLowerCase().split(/[\s\-]+/).some(function (w) { return w.indexOf(toks[0]) === 0; });
        return { it: it, score: flat === whole ? -1 : starts ? 0 : 1 };
      }).filter(Boolean)
        .sort(function (a, b) { return a.score - b.score || b.it.units - a.it.units || a.it.label.localeCompare(b.it.label); })
        .slice(0, 8).map(function (x) { return x.it; });
    }
    function setActive(i) {
      active = i;
      Array.prototype.forEach.call(list.children, function (li, k) { li.setAttribute('aria-selected', String(k === i)); });
      if (i >= 0) { input.setAttribute('aria-activedescendant', list.children[i].id); list.children[i].scrollIntoView({ block: 'nearest' }); }
      else input.removeAttribute('aria-activedescendant');
    }
    function open() {
      shown = filter(input.value);
      list.textContent = '';
      shown.forEach(function (it, k) {
        var li = add(el('li', { role: 'option', id: o.id + '-opt-' + k, 'aria-selected': 'false' }), el('span', {}, it.label), el('span', { class: 'sub' }, it.sub || ''));
        li.addEventListener('mousedown', function (e) { e.preventDefault(); pick(k); });   // keep focus in the box
        list.appendChild(li);
      });
      if (!shown.length) list.appendChild(el('li', { class: 'empty', role: 'option', 'aria-disabled': 'true' }, L('No match', 'ไม่พบ')));
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      live.textContent = shown.length ? shown.length + L(' results', ' รายการ') : L('No match', 'ไม่พบ');
      setActive(input.value.trim() && shown.length ? 0 : -1);
    }
    function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); setActive(-1); }
    function pick(k) { var it = shown[k]; if (!it) return; input.value = ''; close(); o.onPick(it.id); }
    input.addEventListener('input', open);
    input.addEventListener('click', function () { if (list.hidden) open(); });
    input.addEventListener('blur', close);
    input.addEventListener('keydown', function (e) {
      if (e.isComposing) return;
      var n = shown.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.hidden) { open(); return; }
        if (n) setActive(e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1));
      } else if (e.key === 'Enter') {
        if (!list.hidden && active >= 0) { e.preventDefault(); pick(active); }
      } else if (e.key === 'Escape') {
        if (!list.hidden) { e.preventDefault(); close(); } else input.value = '';
      }
    });
    add(wrap, input, list, live);
    wrap.input = input;
    return wrap;
  }


  function modelLabel(brand, name) {
    return name.toLowerCase().indexOf(brand.toLowerCase()) === 0 ? name : brand + ' ' + name;
  }

  function setupSearch(brands, models, hrefFor) {
    var root = document.getElementById('globalSearch');
    var label = L('Search brands or models', 'ค้นหายี่ห้อหรือรุ่นรถ');
    var items = brands.map(function (b) {
      return { id: ['b', b.brand_id], label: b.name, sub: L('Brand', 'ยี่ห้อ'), units: 1 };
    });
    var names = Object.fromEntries(brands.map(function (b) { return [b.brand_id, b.name]; }));
    models.forEach(function (m) {
      items.push({ id: ['m', m.model_id], label: modelLabel(names[m.brand_id] || m.brand_id, m.name), sub: L('Model', 'รุ่น'), units: 0 });
    });
    var combo = comboBox({
      id: 'vehicleSearch', label: label, placeholder: label,
      items: function () { return items; },
      onPick: function (key) {
        combo.input.blur();
        location.href = hrefFor(key[0], key[1]);
      }
    });
    combo.input.setAttribute('aria-keyshortcuts', '/');
    combo.input.addEventListener('focus', function () {
      var rect = combo.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom + Math.min(260, window.innerHeight * 0.45) > window.innerHeight) {
        combo.scrollIntoView({ block: 'center' });
      }
    });
    root.appendChild(combo);
    root.hidden = false;
    document.addEventListener('keydown', function (e) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing ||
          e.target.isContentEditable || e.target.closest('input, textarea, select, [inert]') || root.closest('[inert]') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      combo.input.focus({ preventScroll: true });
      combo.input.select();
    });
  }

  window.AutoUI = { load: load, el: el, add: add, comboBox: comboBox, modelLabel: modelLabel, setupSearch: setupSearch };

  var base = document.currentScript.dataset.root;
  if (base) {
    Promise.all([load(base + 'data/brands.csv'), load(base + 'data/models.csv')]).then(function (rows) {
      setupSearch(rows[0], rows[1], function (kind, id) {
        return base + (kind === 'b' ? '#/brand/' : '#/model/') + encodeURIComponent(id);
      });
    }).catch(function (error) { console.error(error); });
  }
})();
