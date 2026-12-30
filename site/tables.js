// Shared by the interactive dashboard and generated archive pages.
(function () {
  'use strict';
  var { el, add } = window.AutoUI;
  var th = document.documentElement.lang === 'th';
  var collate = new Intl.Collator(th ? 'th' : 'en', { numeric: true, sensitivity: 'base' });
  var months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec ม.ค. ก.พ. มี.ค. เม.ย. พ.ค. มิ.ย. ก.ค. ส.ค. ก.ย. ต.ค. พ.ย. ธ.ค.'.split(' ');
  function value(cell) {
    if (cell.dataset.sort) return cell.dataset.sort;
    var s = cell.textContent.trim().replace(/[,＋✓]/g, '').trim();
    var date = s.match(/^(?:(\d{1,2}) )?(\S+) (\d{2,4})$/);
    if (date && months.includes(date[2])) return +date[3] * 10000 + months.indexOf(date[2]) % 12 * 100 + +(date[1] || 0);
    if (!s || /^[–—-]$/.test(s)) return null;
    var n = s.replace(/^▼(?=\d)/, '-').replace(/^[▲▼฿<>\s]+/, '').match(/^[+-]?\d+(?:\.\d+)?(?=%|$|\s)/);
    return n ? Number(n[0]) : s;
  }

  function enhance(t) {
    if (!t.tHead || !t.tBodies.length || t.classList.contains('data-grid')) return;
    var headers = Array.from(t.tHead.rows[0].cells);
    var rows = Array.from(t.querySelectorAll('tbody tr'));
    if (!rows.length || headers.length < 2) return;
    t.classList.add('data-grid');
    var sections = [], group;
    rows.forEach(function (row) {
      var heading = row.matches('.group, .origin-group');
      if (heading || !group || group.body !== row.parentNode) {
        group = { body: row.parentNode, heading: heading && row, rows: [] };
        sections.push(group);
      }
      if (!heading) group.rows.push(row);
    });
    var caption = t.caption || t.createCaption();
    var tools = el('details', { class: 'grid-tools' });
    var search = el('input', { type: 'search', placeholder: th ? 'ค้นหาในตาราง' : 'Search table',
      'aria-label': th ? 'ค้นหาในตาราง' : 'Search table' });
    var count = el('span', { role: 'status', class: 'note' });
    var columns = el('div', { class: 'grid-columns' });
    var clear = el('button', { type: 'button', class: 'btn' }, th ? 'คืนค่า' : 'Reset');
    add(caption, add(tools, el('summary', {}, th ? 'ค้นหาและเลือกคอลัมน์' : 'Search & choose columns'),
      add(el('div', { class: 'controls' }), search, clear), columns, count));
    var current = -1, direction = 0;
    // Window only flat lists. Keep original nodes, listeners and all sort keys.
    var refreshWindow;
    if (rows.length > 100 && sections.length === 1 && !sections[0].heading) {
      var allRows = el('input', { type: 'checkbox' });
      add(tools, add(el('label', { class: 'show-all' }), allRows, document.createTextNode(th ? 'แสดงทุกแถว' : 'Show all rows')));
      requestAnimationFrame(function () {
        var wrap = t.closest('.table-wrap');
        if (!wrap || !t.isConnected) return;
        // The monthly report prints all rows, including those hidden by search.
        if (t.closest('#report')) { allRows.parentNode.remove(); return; }
        var body = t.tBodies[0], visible, first = -1, height = 48;
        function spacer(n) {
          var td = el('td', { colspan: headers.filter(function (h) { return !h.hidden; }).length });
          td.style.height = n * height + 'px';
          return add(el('tr', { class: 'grid-spacer', 'aria-hidden': 'true' }), td);
        }
        function paint() {
          if (!t.isConnected) { wrap.removeEventListener('scroll',paint); return; }
          var full = allRows.checked || visible.length <= 100;
          var offset = wrap.getBoundingClientRect().top - body.getBoundingClientRect().top;
          var from = full ? 0 : Math.max(0,Math.min(visible.length-35, Math.floor(offset/height)-10));
          if (from === first || body.contains(document.activeElement)) return;
          first = from;
          var end = full ? visible.length : Math.min(visible.length, from + 35);
          var fragment = document.createDocumentFragment();
          if (from) fragment.appendChild(spacer(from));
          visible.slice(from,end).forEach(function (row,i) {
            row.setAttribute('aria-rowindex',from+i+2);
            fragment.appendChild(row);
          });
          if (end < visible.length) fragment.appendChild(spacer(visible.length-end));
          body.replaceChildren(fragment);
        }
        refreshWindow = function () {
          first = -1;
          visible = (sections[0].ordered || rows).filter(function (r) { return !r.hidden; });
          t.setAttribute('aria-rowcount',visible.length+1);
          t.classList.toggle('windowed',!allRows.checked && visible.length > 100);
          wrap.scrollTop = 0;
          paint();
        };
        // Tab navigation must reach links beyond the rendered slice.
        body.addEventListener('focusin', function (event) {
          if (!t.classList.contains('windowed') || !event.target.matches(':focus-visible')) return;
          var focused = event.target;
          requestAnimationFrame(function () {
            if (!t.isConnected || document.activeElement !== focused) return;
            allRows.checked = true;
            focused.blur();
            refreshWindow();
            if (focused.isConnected) focused.focus();
          });
        });
        body.addEventListener('focusout', function () { requestAnimationFrame(paint); });
        wrap.addEventListener('scroll',paint,{ passive: true });
        allRows.onchange = refreshWindow;
        refreshWindow();
      });
    }
    function filter() {
      var q = search.value.trim().toLowerCase().replace(/,/g, ''), found = 0;
      sections.forEach(function (g) {
        var matches = 0, groupMatch = g.heading && g.heading.textContent.toLowerCase().includes(q);
        g.rows.forEach(function (row) {
          // grid-excluded: hidden by the page itself (compare: differences only), whatever the search
          row.hidden = row.classList.contains('grid-excluded') || (!!q && !groupMatch && !Array.from(row.cells).some(function (c) {
            return !c.hidden && c.textContent.toLowerCase().replace(/,/g, '').includes(q);
          }));
          if (!row.hidden) matches++;
        });
        if (g.heading) g.heading.hidden = !matches;
        found += matches;
      });
      if (refreshWindow) refreshWindow();
      count.textContent = found ? found + (th ? ' รายการ' : ' rows') : (th ? 'ไม่พบรายการ ลองเปลี่ยนคำค้นหรือกดคืนค่า' : 'No matches. Change the search or reset.');
    }
    function sort(index, dir) {
      current = index; direction = dir;
      headers.forEach(function (cell, i) {
        if (i === current && dir) cell.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending');
        else cell.removeAttribute('aria-sort');
      });
      sections.forEach(function (g) {
        var ordered = g.rows.slice();
        if (dir) {
          var keys = new Map(ordered.map(function (row) { return [row, value(row.cells[index])]; }));
          ordered.sort(function (a, b) {
            var x = keys.get(a), y = keys.get(b);
            if (x === null || y === null) return (x === null) - (y === null);
            return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : collate.compare(x, y));
          });
        }
        g.ordered = ordered;
        if (refreshWindow) { refreshWindow(); return; }
        var fragment = document.createDocumentFragment();
        ordered.forEach(function (row) { fragment.appendChild(row); });
        if (g.heading) g.heading.after(fragment); else g.body.appendChild(fragment);
      });
    }
    headers.forEach(function (cell, i) {
      var localized = cell.querySelector('.locale-copy[lang="' + document.documentElement.lang + '"]');
      var title = (localized || cell).textContent.trim() || '#';
      cell.scope = 'col';
      var input = el('input', { type: 'checkbox' });
      input.checked = true;
      add(columns, add(el('label'), input, document.createTextNode(title)));
      input.onchange = function () {
        if (!columns.querySelector(':checked')) { input.checked = true; return; }
        cell.hidden = !input.checked;
        rows.forEach(function (row) {
          if (row.classList.contains('group')) row.cells[0].colSpan = columns.querySelectorAll(':checked').length;
          else row.cells[i].hidden = cell.hidden;
        });
        if (current === i && cell.hidden) sort(-1, 0);
        filter();
      };
      if (rows.length < 2 || /^(Select|เลือก)$/.test(title)) return;
      var btn = el('button', { class: 'grid-sort', type: 'button', 'aria-label': (th ? 'เรียงตาม ' : 'Sort by ') + title });
      if (!cell.querySelector('a')) while (cell.firstChild) btn.appendChild(cell.firstChild);
      cell.appendChild(btn);
      btn.onclick = function () {
        var first = cell.classList.contains('n') ? -1 : 1;
        sort(i, current !== i || !direction ? first : direction === first ? -first : 0);
      };
    });
    search.oninput = filter;
    clear.onclick = function () {
      search.value = '';
      columns.querySelectorAll('input:not(:checked)').forEach(function (input) { input.click(); });
      sort(-1, 0); filter(); search.focus();
    };
    tools.ontoggle = function () { if (tools.open) filter(); };
    t.refreshGrid = filter;
  }
  window.AutoUI.enhanceTable = enhance;
  document.querySelectorAll('.table-wrap table').forEach(enhance);
})();
