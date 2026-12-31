# QA PR #36 follow-up and statistics UX

Goal: Fix the three PR #36 QA usability findings and make the dashboard lead with statistics.

Status: Implemented for the PR #36 follow-up. Ownership summary now shows method and annual rate, overflow has a visible cue, and finder shows an accessible inline budget error. EV has a province picker and overview identifies the KPI period.

Chart UX: Prior-year dashed line and concise labeled colors, chart before secondary KPIs, statistics shortcuts, one-period 100% share bar, and rank lines with distinct stroke patterns.

Checks: Node 16, Python 18, SEO, 25 UI routes per language, PWA update/offline and the local Chrome touch matrix at 320/390/430 passed. Monthly totals 52,850 / 43,877 and Toyota share 30.4% were verified.

Report: [QA retest and UX plan](../../qa/pr-36/follow-up/README.md). Scope: [[docs/agent-wiki/tasks/ownership-compare]].

Next: Validate the chart reading tasks with general users, then apply proven chart patterns to reports, EV and regions. Device QA remains open on physical iOS and Android.
