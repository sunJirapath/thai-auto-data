/* Apply the saved preference before the stylesheet paints the first frame. */
(function () {
  'use strict';
  const root = document.documentElement;
  const key = 'thai-auto-data.theme';
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
  } catch { /* Storage may be blocked. The switch still works on this page. */ }

  document.addEventListener('DOMContentLoaded', function () {
    const button = document.getElementById('themeToggle');
    const th = root.lang === 'th';
    const moon = '<path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"/>';
    const sun = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>';
    function isDark() {
      return root.dataset.theme ? root.dataset.theme === 'dark' : system.matches;
    }
    function refresh() {
      const dark = isDark();
      button.title = dark ? (th ? 'เปลี่ยนเป็นโหมดสว่าง' : 'Switch to light mode')
                          : (th ? 'เปลี่ยนเป็นโหมดมืด' : 'Switch to dark mode');
      button.setAttribute('aria-label', button.title);
      button.innerHTML = '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">' + (dark ? sun : moon) + '</svg>';
    }
    function apply(theme) {
      if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
      else delete root.dataset.theme;
      refresh();
      window.dispatchEvent(new Event('themechange'));
    }
    button.addEventListener('click', function () {
      const theme = isDark() ? 'light' : 'dark';
      apply(theme);
      try { localStorage.setItem(key, theme); } catch { /* Page-only preference. */ }
    });
    window.addEventListener('storage', function (event) {
      if (event.key === key || event.key === null) apply(event.newValue);
    });
    system.addEventListener('change', function () {
      if (!root.dataset.theme) apply(null);
    });
    refresh();
    button.hidden = false;
  });
})();
