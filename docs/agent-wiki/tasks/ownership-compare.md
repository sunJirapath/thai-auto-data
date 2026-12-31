# Five-year trim ownership cost comparison

Goal: Compare 2–3 trims with shared assumptions and reuse the existing loan, energy and ownership formulas.

Status: Ready for release. The model comparison has a collapsible cost table. The finder opens it with 2–3 models and the table links to filtered trim price history.

Layout: Results follow the trim selectors. The highlighted five-year total sits beside the pinned trim column, with editable assumptions summarized below the table.

Share: The existing copy-view button includes the open cost comparison's trim slots and assumptions in the URL. Recipients use the current verified list prices.

Specifications: The shortcut opens a compact table for the exact cost comparison slots, including different trims of one model. It uses the main comparison's equality rule and shows only differing specification and equipment rows.

Decisions: Use verified current list prices and the existing calculator defaults. Use a configurable energy cost per kilometer for PHEV, REEV and trims without powertrain data. Include full contract interest and subtract resale value.

Checks: 16 Node tests, 18 Python tests, SEO freshness, 25 browser routes per language, mobile comparison and EV map selection, and PWA update and offline behavior passed. Browser tests verified the pinned column, the live assumptions summary, shared links in a fresh browser context, and differing specification rows for two trims of one model plus a third trim from another model.

Next: Verify the GitHub Pages build for the release revision.
