# Monthly report, EV and regional charts

Goal: Apply the PR #37 chart conventions across the interactive report, EV and regions with mobile-width CSV checks.

Status: Implemented locally on codex/report-ev-regional-charts, based on d0bd584.

Decisions: Use solid current and dashed prior-year lines in reports, fuel-specific colors across EV charts and maps, and a common linear scale for all regional bars. Keep the report print table, raw chart exports, and Bangkok separate from Central.

Checks: Node 16, Python 18, SEO, Playwright 25 routes per language and PWA update/offline. CSV checks passed at 320/390/430 for report, EV, region bars and per-capita rates.

Evidence: [Mobile chart QA](../../qa/report-ev-regions/README.md). Prior work: [[docs/agent-wiki/tasks/qa-pr-36-fixes]].

Next: Check the deployed build on Chrome and validate on physical iOS and Android when available.
