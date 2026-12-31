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

  // Thai spellings of the most registered brands and models, as they read in the English label without spaces or dashes.
  // Tone and silencing marks are ignored when matching.
  var THAI_NAMES = plain('โตโยต้า=toyota ฮอนด้า=honda อีซูซุ=isuzu บีวายดี=byd เจคู=jaecoo เอ็มจี=mg มิตซูบิชิ=mitsubishi มิตซู=mitsubishi ไอออน=aion จีลี่=geely ฟอร์ด=ford เกรทวอลล์=gwm ดีพอล=deepal ดีพาล=deepal เทสล่า=tesla เทสลา=tesla เชอรี่=chery บีเอ็มดับเบิลยู=bmw บีเอ็ม=bmw มาสด้า=mazda นิสสัน=nissan เมอร์เซเดส=mercedes เบนซ์=benz ซีเคอร์=zeekr ฉางอาน=changan เอ็กซ์เผิง=xpeng ซูซูกิ=suzuki อู่หลิง=wuling โอโมดา=omoda โอร่า=ora ฮุนได=hyundai ริดดารา=riddara มินิ=mini วอลโว่=volvo ปอร์เช่=porsche เกีย=kia เดนซ่า=denza โฟตอน=foton ฮาวาล=haval เล็กซัส=lexus เลกซัส=lexus ออดี้=audi อาวดี้=audi เนต้า=neta ฮีโน่=hino ซูบารุ=subaru แลนด์โรเวอร์=landrover เปอโยต์=peugeot โลตัส=lotus เฟอร์รารี่=ferrari ลัมโบร์กินี=lamborghini ' +
    'ยาริส=yaris เอทีฟ=ativ ครอส=cross ไฮลักซ์=hilux รีโว่=revo ทราโว่=travo แชมป์=champ โคโรลล่า=corolla อัลติส=corolla ฟอร์จูนเนอร์=fortuner คอมมูเตอร์=commuter แคมรี่=camry วีออส=vios เวลอซ=veloz อัลพาร์ด=alphard เวลไฟร์=vellfire อินโนวา=innova ไฮเอซ=hiace มาเจสตี้=majesty แลนด์ครุยเซอร์=landcruiser ดีแมกซ์=dmax ดีแม็ก=dmax มิวเอ็กซ์=mux ซิตี้=city แฮทช์แบ็ก=hatchback ซีวิค=civic แอคคอร์ด=accord แจ๊ส=jazz เอชอาร์วี=hrv ซีอาร์วี=crv แอตโต้=atto ดอลฟิน=dolphin ซีล=seal ซีไลออน=sealion เรนเจอร์=ranger แรปเตอร์=raptor เอเวอเรสต์=everest ไทรทัน=triton เอ็กซ์แพนเดอร์=xpander ปาเจโร่=pajero เอ็กซ์ฟอร์ซ=xforce มิราจ=mirage แอททราจ=attrage แทงค์=tank โมเดล=model เซเรน่า=serena คิกส์=kicks อัลเมร่า=almera นาวาร่า=navara สวิฟท์=swift ฟรองซ์=fronx กู๊ดแคท=goodcat คาร์นิวัล=carnival สตาเรีย=staria คาเยนน์=cayenne คูเปอร์=cooper').split(' ')
    .map(function (pair) { return pair.split('='); }).sort(function (a, b) { return b[0].length - a[0].length; });   // longest first
  function plain(text) { return text.toLowerCase().replace(/[\u0E47-\u0E4E]/g, ''); }
  // Each search word becomes the list of spellings it can stand for; an unfinished Thai word stands for every name it starts.
  function searchWords(q) {
    q = plain(q);
    THAI_NAMES.forEach(function (n) { q = q.split(n[0]).join(' ' + n[1] + ' '); });
    return q.split(/\s+/).map(function (t) { return t.replace(/[-_.()]/g, ''); }).filter(Boolean).map(function (t) {
      var names = /[\u0E00-\u0E7F]/.test(t) ? THAI_NAMES.filter(function (n) { return n[0].indexOf(t) === 0; }).map(function (n) { return n[1]; }) : [];
      return names.length ? names : [t];
    });
  }
  // one letter added, missing, wrong or swapped with its neighbour
  function nearly(a, b) {
    var i = 0, j = 0;
    while (i < a.length && a[i] === b[i]) i++;
    while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    var x = a.slice(i, a.length - j), y = b.slice(i, b.length - j);
    return x.length < 2 && y.length < 2 || x.length === 2 && x === y[1] + y[0];
  }
  // items: [{ label }] => [{ it, score }], lower is better; near misses only when nothing matches as typed
  function matchLabels(items, q) {
    var words = searchWords(q), whole = words.map(function (w) { return w[0]; }).join('');
    if (!words.length) return [];
    function find(hit) {
      return items.map(function (it) {
        var flat = it.label.toLowerCase().replace(/[\s\-_.()]+/g, ''), parts = it.label.toLowerCase().split(/[\s\-]+/);
        if (!words.every(function (w) { return w.some(function (t) { return hit(t, flat, parts); }); })) return null;
        var starts = flat.indexOf(whole) === 0 || parts.some(function (p) { return words[0].some(function (t) { return p.indexOf(t) === 0; }); });
        return { it: it, score: flat === whole ? -1 : starts ? 0 : 1 };
      }).filter(Boolean);
    }
    function exact(t, flat) { return flat.indexOf(t) >= 0; }
    var found = find(exact);
    return found.length ? found : find(function (t, flat, parts) {
      return exact(t, flat) || /^[a-z]{4,}$/.test(t) && parts.some(function (p) { return p.length > 3 && nearly(t, p); });
    });
  }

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
      var all = o.items(), found = matchLabels(all, q);
      if (!q.trim()) return all.slice().sort(function (a, b) { return b.units - a.units; }).slice(0, 8);   // empty box: biggest first
      return found.sort(function (a, b) { return a.score - b.score || b.it.units - a.it.units || a.it.label.localeCompare(b.it.label); })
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

  window.AutoUI = { load: load, el: el, add: add, comboBox: comboBox, matchLabels: matchLabels, modelLabel: modelLabel, setupSearch: setupSearch };

  var base = document.currentScript.dataset.root;
  if (base) {
    Promise.all([load(base + 'data/brands.csv'), load(base + 'data/models.csv')]).then(function (rows) {
      setupSearch(rows[0], rows[1], function (kind, id) {
        return base + (kind === 'b' ? '#/brand/' : '#/model/') + encodeURIComponent(id);
      });
    }).catch(function (error) { console.error(error); });
  }
})();
