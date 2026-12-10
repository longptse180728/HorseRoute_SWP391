# HorseRoute UI redesign — implementation record

Branch: `redesign/horse-route-ui`

Updated: 2026-12-10

## Delivered scope

Ant Design and its icon package have been removed from the application, test fixtures, package manifest and pnpm lockfile. The former global provider, coordinator theme and vendor reset have been replaced. There is no alias back to the removed packages and no dependency on their runtime or stylesheet classes.

The replacement is a local HorseRoute component system using React, native HTML controls/dialogs and the existing Phosphor Icons package. The visual direction is forest green, warm ivory and leather brown, with consistent spacing, borders, buttons, typography and task-specific layouts for customers, staff and mobile crew.

## Plan status

| Original phase | Result |
| --- | --- |
| 1. Inventory | Completed source/import, component, icon, stylesheet and test inventory. |
| 2. Representative designs | Account-access redesign plus customer, coordinator and driver reference screens implemented; workflow screenshots recorded for visual review. |
| 3. Shared foundation | Implemented inputs, password/search/number controls, searchable/grouped/multiple selection, autocomplete, date/time controls, form validation, tables, pagination, tabs, cards, badges, menus, drawers, tooltips, popovers, notifications and confirmation dialogs. |
| 4. Customer workflows | Migrated customer shell, horse profiles, booking, orders, documents, quotes, payments, tracking and account UI. |
| 5. Staff workflows | Migrated Manager, Specialist, Coordinator and Admin, including pricing, fleet, locations, assignment and incident surfaces. |
| 6. Driver/escort workflows | Migrated current trip, check-in, incidents, photos, care updates, history, crew navigation and notifications. |
| 7. Removal and verification | Removed dependencies with pnpm, regenerated lockfile, migrated stylesheet/test references and added a dependency regression check. |

## Component organization

- `apps/web/src/components/ui/foundation.css`: shared semantic tokens, light/dark account-access theme, buttons, field states, alerts and native dialogs.
- `workspace-ui.css`: controls, tables, pagination, forms, navigation, loading/empty states, overlays and notification surfaces.
- `product-design.css`: consistent customer/staff/crew visual rhythm and responsive refinements.
- `controls.tsx`: text/password/search/number inputs, searchable and grouped Select, multiple selection, autocomplete, checkbox groups, switches, sliders, date/time inputs.
- `form.tsx`: typed form state with field updates, watches, reset, inline errors and synchronous/asynchronous business validation. Existing React Hook Form + Zod remain in the account-access flows.
- `collections.tsx`: semantic tables, client/server pagination, sorting, tabs, menus, responsive layout and supporting presentation components.
- `Dialog.tsx` and `overlays.tsx`: native modal top layer, focus containment/restoration, Escape, scroll locking, asynchronous confirmations, drawers, popovers, tooltips and timed/sticky notifications.
- `icons.tsx`: semantic Phosphor wrappers with consistent sizing and decorative accessibility defaults.
- `UiProvider.tsx` / `useFeedback.tsx`: the local feedback surfaces and stable notification/confirmation API used by all roles.

Some familiar component prop names are retained at the local UI boundary to preserve the existing screen contracts while replacing their implementations. No vendor component implementation is copied or loaded.

## Preserved behavior

- Existing API payloads, permissions, routes, saved booking drafts and pickup scheduling rules.
- Dayjs/ISO date values, min/max and business date validation; the native date/time editor's visible formatting follows the browser locale.
- Pending-request buttons, inline errors, confirmation callbacks and promise-based decisions. Rejected asynchronous confirmations remain open and display an error.
- Manual notification dismissal remains distinct from programmatic removal, so clearing a driver alert does not falsely acknowledge it.
- Maps, route geometry, public/private tracking data boundaries and payment simulation behavior.
- Account-access theme/language preferences and order query handoff.

Browser validation also exposed duplicate handoff lookup requests during React StrictMode effect replay. The public tracking hook now schedules the consumed handoff after replay settles, making exactly one initial request without persisting lookup credentials.

## Verification

From the repository root:

```powershell
pnpm --filter web check:ui
pnpm --filter web build
pnpm --filter web test
```

For browser checks, start web at `http://127.0.0.1:5193` with the intended API URL. `AUTH_UI_TEST_URL` can override the UI-test origin and `PUBLIC_TRACKING_TEST_URL` can override the public-tracking origin. `PLAYWRIGHT_CHANNEL=msedge` selects installed Edge on Windows.

```powershell
pnpm --filter web test:auth-ui
pnpm --filter web test:ui
pnpm --filter web test:browser
node apps/web/test/public-tracking.browser.cjs
pnpm --filter web test:e2e
```

Verified checks:

- Dependency guard: no removed-library import, stylesheet selector or dependency in source, all test fixtures, manifest or lockfile.
- TypeScript and production build. Vite reports one large MapLibre chunk; application chunks are below its default 500 kB warning threshold.
- Existing 11-file logic suite, including booking drafts, pickup slots, route presentation and public tracking.
- Account-access browser suite: validation, role guard, password visibility, registration/verification, recovery, UTF-8 password length, request locks, cooldown, focus, persisted themes/language and 375–1440px layouts.
- Shared UI browser suite: searchable/multiple selection, disabled options, keyboard selection, business form rules/reset, date bounds, table pagination, keyboard tabs, drawer focus restoration, alert acknowledgement and failed confirmations.
- Pricing browser suite: draft/save/publish, immutable versions, public price refresh and mobile layout.
- Public tracking browser suite: actual `/tracking` route, form/Enter behavior, duplicate prevention, WebGL zoom/pan and fallback, stale-account isolation, VI/EN and light/dark modes, server errors, memory handoff and private-route guard.
- Full 23-phase browser E2E with a real API and isolated MySQL database: registration/email verification, recovery/login, horse documents, booking, supplementary information, review, pricing, simulated deposit/final payment, fleet/location creation, route/crew assignment, trip approval, departure/check-ins/delivery, mobile history, cancellation/rejection and administrator account creation/locking.

E2E email transport and map providers are synthetic; bank settlement and a real SMTP service are not exercised. The harness creates and drops its own test database and does not use the user's application database.

## Review artifacts

Generated screenshots are ignored by Git:

- `apps/web/test-results/auth-redesign/`: account access, dark dialogs and mobile registration.
- `apps/web/test-results/ui-workflows/`: customer, Manager, Specialist, Coordinator, driver and account-administration workflow screenshots. Set `E2E_SCREENSHOTS=1` to regenerate, including selected 375px responsive checks.
- `apps/web/test-results/manager-pricing-*.png` and `public-tracking-*.png`: pricing and public journey references.

The existing `test/legacy` suite remains retired as documented in its README. Its imports/selectors were migrated so it retains no dependency on the removed UI library; this does not reactivate those obsolete workflow tests.

## Build review

The workspace build (`pnpm build`) compiles shared types, API and web. After reviewing the chunk warnings:

| Minified JavaScript | Before | After |
| --- | --- | --- |
| Entry bundle | 608 kB | 277 kB |
| Combined role workspace | 534 kB | Separate role bundles, largest 249 kB |
| MapLibre engine | 1,054 kB | 1,054 kB, still loaded only by map components |

Role dashboards now use `React.lazy` and Suspense. Framework, query and network dependencies are separate cacheable chunks. The default warning threshold remains unchanged; the remaining MapLibre warning is visible rather than suppressed. That dependency is distributed as a single prebuilt engine module.

Google Fonts is loaded once through an optional stylesheet link in `index.html`, instead of CSS imports in lazy route stylesheets. Blocking the font service therefore falls back to local fonts without rejecting the route's CSS preload.

Set `E2E_PRODUCTION=1` when running `test:e2e` to build into a temporary directory and run all 23 phases against Vite preview. This verifies minified chunk loading, role transitions and the blocked-font fallback without overwriting the user's `dist` build.

`node apps/web/test/production-map.browser.cjs` checks MapLibre against an existing preview server at `http://127.0.0.1:5195` (override with `PRODUCTION_TEST_URL`). It verifies the engine is requested only after a successful lookup, WebGL renders and zoom controls remain usable without exposing development-only map globals in production.

## Button spacing and typography follow-up

Related actions now use explicit shared groups across customer, manager, specialist, coordinator, driver/escort, administration and document/order workspaces. Groups have equal column widths, matching heights and 12px gutters; long actions stack at 600px and below. Compact table actions preserve readable widths inside the table's scroll area, including tooltip/dropdown wrappers. Driver bottom actions remain side by side. Icon toolbars and navigation retain their own proportions, with matching toolbar heights and spacing.

The Vietnamese authentication story heading uses a local serif that contains the full accented words. This avoids Windows switching between Georgia and a fallback within a word. Login, staff login and registration were checked with web fonts blocked at 375, 1024, 1440 and 1753px.

`pnpm --filter web test:buttons` checks widths, heights, gutters, long labels, disabled/loading states, compact table actions and default/custom modal footers at 320, 375, 600, 768 and 1440px (requires the web dev server on port 5193; override with `AUTH_UI_TEST_URL`). Set `E2E_BUTTON_AUDIT=1` to check visible action groups at 1366px and 375px after every full-flow E2E phase. Optional screenshots are saved under `apps/web/test-results/action-groups/` and `ui-workflows/`.

The first action-group pass missed the coordinator list's search/reset toolbar: its old 330px width squeezed the reset label onto two lines and provided no outer gap. The toolbar now has room for the search field and two equal 128px actions, with 12px gaps; on phones, the field occupies its own row above equal-width actions. `Input.Search` accepts an optional trailing action so both actions participate in the same layout.

The coordinator fleet page also lacked a heading layout: its create action touched the filter row, and an `auto` grid column stretched Refresh across the remaining width. The heading now separates its text and create action with a bottom gutter; the filter gives spare width to the search field and keeps Refresh at its content width.

`pnpm --filter web test:role-pages` visits the active list, filter, notification and account pages for Admin, Manager, Specialist, Coordinator, Customer and both Driver/Escort profiles, using the isolated real-API E2E harness. It checks visible action groups, adjacent button heights/gaps, search controls and page overflow, saves desktop/mobile screenshots under `test-results/role-pages/`, and exercises coordinator search by button/Enter and reset. These page checks complement the populated 23-phase workflow suite; they do not imply that every data-dependent state has been opened.
