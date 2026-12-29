/* Shared shortcuts on the dashboard and static reports. */
(function () {
  'use strict';
  var base = document.currentScript.dataset.root || '';
  var th = document.documentElement.lang === 'th';
  var nav = document.createElement('nav');
  nav.className = 'bottom-nav';
  nav.setAttribute('aria-label', th ? 'ทางลัด' : 'Shortcuts');
  function item(node, label, path) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 24 24');
    var shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', path);
    svg.appendChild(shape);
    node.append(svg, label);
    nav.appendChild(node);
  }
  [
    ['overview', '', 'Home', 'หน้าแรก', 'M3 10l9-8 9 8v11h-6v-7H9v7H3z'],
    ['ranking', 'ranking', 'Ranking', 'อันดับ', 'M3 20V10h6v10m0 0V4h6v16m0 0v-7h6v7H3'],
    ['compare', 'compare/', 'Compare', 'เทียบรถ', 'M3 7h18l-4-4m4 14H3l4 4'],
    ['watchlist', 'watchlist', 'Saved', 'รายการโปรด', 'M12 2.5l3 6.2 6.8 1-4.9 4.8 1.2 6.8-6.1-3.2-6.1 3.2 1.2-6.8-4.9-4.8 6.8-1z']
  ].forEach(function (tab) {
    var a = document.createElement('a');
    a.href = base + '#/' + tab[1];
    a.dataset.tab = tab[0];
    item(a, th ? tab[3] : tab[2], tab[4]);
  });
  var page = document.querySelector('.page');
  if (page) {
    var more = document.createElement('button');
    more.type = 'button';
    more.setAttribute('aria-controls', 'side');
    more.setAttribute('aria-expanded', 'false');
    item(more, th ? 'เมนู' : 'Menu', 'M4 6h16M4 12h16M4 18h16');
    page.appendChild(nav);
  } else document.body.appendChild(nav);
})();
