'use strict';

const cachePrefix = 'thai-auto-data-offline-';
const cacheName = cachePrefix + '28';
const scope = new URL(self.registration.scope);
const chart = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
const shell = [
  './', 'manifest.webmanifest', 'site/icon-192.png?v=2', 'site/icon-512.png?v=2',
  'summaries/areas/all.csv', 'data/prices.csv', 'summaries/model_monthly.csv',
  'site/drive.svg', 'site/favicon.svg?v=2', 'site/style.css', 'site/theme.js', 'site/search.js', 'site/tables.js', 'site/costs.js', 'site/variants.js', 'data/variant_aliases.csv', 'site/th-provinces.geojson', 'summaries/province_bev.csv', 'data/sources.csv', 'site/mobile-nav.js', 'site/app.js', 'site/i18n-th.js', 'site/analytics.js', 'site/analytics.css', 'data/specs.csv', chart,
  'summaries/market_monthly.csv', 'summaries/province_monthly.csv',
  'data/brands.csv', 'data/models.csv', 'data/provinces.csv', 'data/population.csv'
];
// addAll would fail the whole install if one of these were missing
const optional = ['data/price_years.csv', 'data/vehicle_details.csv', 'data/model_lifecycle.csv', 'data/source_review.csv'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName)
    .then(cache => cache.addAll(shell.map(path => new URL(path, scope)))
      .then(() => Promise.all(optional.map(path => cache.add(new URL(path, scope)).catch(() => {}))))));
});

self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET') return;
  const local = url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
  if (!local && url.href !== chart) return;
  const path = url.pathname.slice(scope.pathname.length);
  if (local && !/^(?:$|pages\/(?:brands|models|ev|compare)\/$|index\.html$|manifest\.webmanifest$|(?:site|summaries|data)\/)/.test(path)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(request);
      if (response.ok) event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
      return response;
    } catch (error) {
      const cached = await cache.match(request) || await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === 'navigate' && path === 'index.html') return cache.match(scope);
      throw error;
    }
  })());
});
