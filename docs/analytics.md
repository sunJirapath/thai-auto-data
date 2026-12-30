# Website analytics / สถิติการใช้งานเว็บไซต์

`site/analytics.js` (+ `analytics.css`, loaded by the script) is included on every page with `<script src="…/site/analytics.js" defer></script>`. It adds a **"Privacy and stats / ความเป็นส่วนตัวและสถิติ"** button to the footer.

## Local stats (no network)
- Stored in this browser's `localStorage` (`thai-auto-data.analytics`): page-view counts per page name, action counts, days active. **This device only.**
- Independent of the GA4 choice. The dialog has **Reset** and an opt-out switch (`…analytics.optout`).

## Google Analytics 4 (opt-in)
- Measurement ID `G-RVH036K4X6` (public), set as `GA_ID` in `site/analytics.js`. Set `''` to turn GA4 off.
- First visit shows an inline Allow / Decline notice. Nothing loads from Google before Allow. The choice is kept in `…analytics.ga-consent`; after Decline it does not ask again. Change it from the footer button.
- With Do Not Track or Global Privacy Control: no notice, Google is never loaded, and the checkbox is disabled.
- This is **not anonymous**. GA4 sets `_ga` cookies and receives standard browser and device details and the IP address.
- Turning it off sets `ga-disable-G-RVH036K4X6`, also in other open tabs. Existing cookies stay until site data is cleared.
- If storage is blocked, the choice cannot be saved, so GA4 stays off.

## What is sent
- Page fields are replaced: location `<origin>/<page name>`, title `<page name>`, referrer `<origin>/`, content group `app` or `archive`.
- Events: `page_view`, `share`, `download` (`format`: CSV/PNG/JSON, buttons only), `chart_export` (`format`: CSV/PNG), `lang_switch`, `theme_toggle`, `filter_change`, `price_history_filter`, `search`, `search_select`, `finder_submit`, `compare_diff` (`state`: on/off).
- No model IDs, search text, filter values or form values are put in events.

## Required GA4 property setting
**Turn off Enhanced measurement** on the web data stream (Admin → Data streams). If on, gtag.js records outbound links, file downloads, site search and history changes on its own, which can include real URLs. The site code cannot switch this off.

## Check after deploy (DevTools → Network)
1. Before a choice, and after Decline: no requests to `googletagmanager.com` or `google-analytics.com`.
2. After Allow: every `collect` request has sanitized `dl`, `dt` and `dr`.
3. Turn it off in a second tab: the first tab stops sending.

## Limitations
- Local counts are per browser; there is no cross-device or total-visitor view.
- GA4 numbers undercount (opt-in only, blockers).
- `search` is counted when a search box loses focus or Enter commits its value.
- A Content-Security-Policy, if added, must allow `googletagmanager.com` and `google-analytics.com`.
