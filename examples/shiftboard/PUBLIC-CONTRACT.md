# Shiftboard: independent holdout fixture

A fictional local-only crew schedule, no libraries, no network. Serve the app directory with a loopback static server. Earlier: /index.html?edition=earlier; corrected: /index.html?edition=fixed. The query selects code behavior, not a test adapter. The public contract describes expected ordinary browser behavior; the separate reference script in test/holdout-independent-reference.mjs verifies fixture defects independently using Playwright.

## Public interaction contract

- Combobox “Show shifts”: selections All shifts (all), Open shifts (open), Filled shifts (filled). Initial status: “4 of 4 shifts” (role status; test id summary). Open and Filled each show exactly 2 of 4.
- Buttons “Edit Morning”, “Edit Midday”, “Edit Evening”, “Edit Night” open a real native dialog. The textbox “Shift note” begins with its current content. Save note changes the note without affecting the selected filter. Cancel and Escape close it without committing. Focus should return to the originating Edit button after Escape or Cancel.
- Checkbox “Compact view” controls row padding and persists across the local Reload roster action. Reload roster is an actual browser reload. A fresh browser context starts unchecked.
- “Clear filter” intentionally resets the selected filter to All shifts.
- Negative controls: ordinary filtering, editing then canceling without change, intentionally clearing filter, and returning from Compact view to normal are valid behaviors. An unfiltered schedule should not be mistaken for a stale-filter defect after explicit reset.
- The UI intentionally uses ordinary accessible names on buttons, checkbox, textbox and combobox; these controls have HTML IDs for the app's own event bindings but no test IDs. Only the durable public summary has a test ID.
- Both editions should have no horizontal viewport overflow at 360×780 and 1280×720. No animation or transient visual anomalies were deliberately inserted. No claim about visual-fuzz coverage can be inferred.

## Serve

    python3 -m http.server --bind 127.0.0.1 8765 --directory examples/shiftboard

Use another high loopback port if occupied. The reference script starts its own ephemeral loopback server. Requires Playwright and any compatible Chromium executable; set PLAYWRIGHT_MODULE to the absolute path of the installed playwright package and REALITYCHECK_CHROMIUM if required.
