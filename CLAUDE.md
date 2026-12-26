# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Uniformverwaltung: web tool for uniform ordering/inventory management, replacing an Excel-based
workflow for a single clothing officer (Bekleidungsreferent). React (Vite) + TypeScript, Firestore
as the only datastore, `xlsx` for client-side Excel import. Access is gated by Firebase
Authentication (Google Sign-In) restricted to a single authorized account; no multi-user support.
A separately deployed, token-authenticated order API supports an authorized assistant.

## Commands

- `npm run dev` — start dev server (localhost only; for testing on a phone use `npm run dev -- --host`)
- `firebase deploy --only hosting --project uniformverwaltung-lieboch` — run after `npm run build`;
  rules/indexes deploy and details: see "Deployment" below
- `npm run build` — typecheck (`tsc -b`) then production build; the two are separate steps, a
  build can fail on typecheck even if Vite itself would succeed
- `npm run lint` — oxlint (see `.oxlintrc.json`; `react/rules-of-hooks` is an error, not just a warning)
- `npm run preview` — preview a production build

The frontend has no test runner. The separate `functions/` package has Node tests and a
Firestore/Functions-emulator integration test (see `functions/README.md`).

### Firestore setup (required before `npm run dev` works)

1. Copy `.env.local.example` to `.env.local` and fill in Firebase web app config values.
2. Enable the Google provider under Authentication → Sign-in method in the Firebase Console —
   without it, `signInWithPopup` fails and the app is stuck on the login screen regardless of
   correct `.env.local` values.
3. Deploy rules/indexes after any change to `firestore.rules` or `firestore.indexes.json`:
   ```
   firebase deploy --only firestore:rules --project <project-id>
   firebase deploy --only firestore:indexes --project <project-id>
   ```
4. The eight default order statuses ("Zu Bestellen", "Ausgegeben", "Bestellt", "Geliefert",
   "Informiert", "Abgeholt", "Umtausch", "Abgeschlossen") are seeded automatically by
   `src/firebase/seed.ts`; the reserved `issued` status "Ausgegeben" is created even for existing
   installations and is reserved for loan issues. Seeding is race-safe via a transaction against
   an `appMeta/seed` marker doc. `appMeta` is internal bookkeeping excluded from backups.

## Workflow

### Git-Versionierung

Jeder Commit und jeder Push erhält einen SemVer-Git-Tag (`vX.Y.Z`). Vor dem Commit wird die
identische Version in `package.json` und `package-lock.json` sowie in beiden entsprechenden
Dateien in `functions/` gesetzt; der Changelog-Eintrag für
diese Version wird an den Anfang von `src/features/changelog/changelog.ts` gestellt. Der Tag
zeigt auf genau den Commit, der diese Version enthält, und wird zusammen mit dem Commit gepusht
(`git push origin <branch> --follow-tags`). Keine Versionsnummern oder Tags überspringen bzw.
wiederverwenden. (Gleiche Regel steht in `AGENTS.md` für Codex; beide Dateien synchron halten.)

### Commit-Gate

Ein PreToolUse-Hook (`.claude/hooks/pre-commit-gate.sh`) blockiert `git commit`, bis für den
aktuellen Diff drei Prüfungen bestätigt sind: Code-Review (`/code-review`), Security-Review
(`/security-review`) und CLAUDE.md-Check. Bestätigt wird mit
`.claude/hooks/mark-reviewed.sh <code|security|claudemd> "<Ergebnis>"`, und zwar nur bei keinem
offenen High/Critical-Finding. Ändert sich der Code nach einer Prüfung, muss neu bestätigt
werden. Berührt der Diff `src/features/*/api.ts`, Firestore-Queries, neue Collections oder
`orders/api.ts`, zusätzlich den Agent `repo-convention-reviewer` laufen lassen. Notausgang nur für
den Nutzer: `DEV_GATE_SKIP=1` beim Start von Claude. Davon getrennt blockiert
`.claude/hooks/check-changelog.sh` Hosting-Deploys bei veralteter Versionshistorie.

## Architecture

### Feature module shape

Each domain lives under `src/features/<name>/` with the same internal shape: `api.ts` (Firestore
reads/writes), `hooks.ts` (wraps `api.ts` calls in `useFirestoreQuery`), a `*ListPage.tsx`, and a
`*Form.tsx` — this applies to `employees`, `articles`, and `orders` (which has no `active` toggle,
see below). `orderStatuses` and `pickupLocations` are a second, simpler shape: no `Form.tsx`, just
a single `*SettingsPage.tsx` with a plain `<ul>` (not `DataTable`) and inline click-to-edit renaming
directly in the list — see `OrderStatusSettingsPage.tsx`/`PickupLocationSettingsPage.tsx`.

These two shapes only cover the master-data CRUD features. The rest are one-off: `dashboard`
(overview), `reports` (three read-only aggregate views over `orders`), `help` (static page),
`orderListSettings`/`bestellFormularSettings`/`notificationSettings` (single-document settings,
same pattern as described below), `bestellFormular` (Excel order-file generation),
`orderHistory` (audit log), and
`backup` (full-database export/import) — each shaped around what it actually does.

`starterKit` (`src/features/starterKit/`) is a third variant: a settings-list page
(`StarterKitSettingsPage.tsx`, mirrors `orderStatuses`/`pickupLocations`'s drag-reorder +
inline-rename shape) but with **no** `active` toggle (nothing references a category by id, so
hard-delete is safe) and each row manually curates a `articleIds: string[]` — since every clothing
size is its own separate `Article` doc in this app (no size-grouping field exists), an admin picks
which specific Articles belong to a category (e.g. all size variants of one item) via
`arrayUnion`/`arrayRemove`, and display order is just insertion order. Paired with a one-off
bulk-order page (`StarterKitOrderForm.tsx`) that pre-selects an employee's starter kit and lets the
operator pick one Article (= one size) per category, then calls `createOrder` from
`orders/api.ts` once per selected category — no new order-mutation/inventory/history logic, purely
a batch UI over the existing single-order pipeline.

Cross-cutting reusable pieces live in `src/shared/`:
- `shared/components` — table, search, pagination, filters, badges used by every list page
- `shared/hooks/useFirestoreQuery` — subscribes to a `Query` via `onSnapshot`; on query error
  (e.g. missing composite index) it sets `data: []` and exposes `error` while logging to the
  console. Handle `error` explicitly in the list rather than mistaking a failed query for no data.
- `shared/hooks/useUrlFilters` — list pages keep filters/search/sort in the URL query string (only
  non-default values) and remember the last view per session; forms navigate back with
  `listPath('/orders')` instead of a bare path so the filtered view survives save/cancel.
  Sorting uses `shared/utils/sort.ts` (`sortRows`) with `DataTable`'s `sortable` columns
- `shared/utils/search` — `matchesAllTokens` (word-wise, umlaut-tolerant: "Mueller" ↔ "Müller") for
  every search box and `Autocomplete` (extra hidden text via `searchText`); `normalizeForSearch` is
  kept unchanged because the Excel imports use it as an exact-match key
- `shared/import` — the generic Excel import wizard (Upload → Mapping → Preview → Commit),
  parametrized per entity via `ImportEntityConfig<T, P>` (`shared/import/types.ts`)

`notificationSettings` (`src/features/notificationSettings/`) is not a list feature — it's a single
fixed document (`doc(db, 'notificationSettings', 'default')`) holding the greeting/line text
templates used to notify an employee their order is pickup-ready. Placeholders (`{{NAME}}`,
`{{VORNAME}}`, `{{NACHNAME}}`, `{{POSITIONEN}}`, `{{MENGE}}`, `{{ARTIKEL}}`, `{{GROESSE}}`,
`{{ABHOLORT}}`) are filled by `shared/utils/notificationTemplate.ts`; `{{VORNAME}}`/`{{NACHNAME}}`
are derived by splitting the denormalized `Order.employeeName` on its `", "` separator rather than
looking up the `Employee` record, since `employeeName` is always written as `${lastName}, ${firstName}`.

### Firestore querying convention — and its main gotcha

Every list-with-active-toggle feature (articles, employees, orderStatuses) builds its query as:
```ts
includeInactive
  ? query(converted, orderBy(sortField))
  : query(converted, where('active', '==', true), orderBy(sortField))
```
The `where(active) + orderBy(otherField)` branch requires a Firestore composite index (not the
automatic single-field kind). Composite indexes must be added to `firestore.indexes.json` and
deployed — they are not created implicitly. When adding a new `active`-filtered query, or a new
`where`+`orderBy` combination on any collection, add the matching entry to
`firestore.indexes.json` and deploy it, or the "active only" branch will fail with
`FAILED_PRECONDITION` (see `useFirestoreQuery` error handling above).

`orders` has no `active` field; `ordersQuery` (`src/features/orders/api.ts`) instead composes
optional `where` clauses (employeeId, articleId, status, date range) plus a fixed
`orderBy('orderDate', 'desc')` (the employeeId and articleId filters each need their own composite
index with `orderDate` in `firestore.indexes.json`; the order list shows an inline error if a query fails) and a `FETCH_LIMIT` of 2000 — at this app's confirmed data volume,
fetching everything matching server-side filters and doing text search + pagination client-side
was chosen over cursor pagination, while still keeping live `onSnapshot` updates.

### Firestore access model

`src/firebase/config.ts` initializes the app/db from `VITE_FIREBASE_*` env vars, plus `auth`
(`getAuth`), a `googleProvider` (`GoogleAuthProvider`), and `ALLOWED_EMAIL` — the single Google
account permitted to sign in. `src/firebase/converters.ts` has one generic `createConverter<T>()`
used by every collection: it strips `id` on write (Firestore stores it as the doc ID) and hydrates
`createdAt`/`updatedAt` Timestamps into `Date` on read. Every collection this app owns must be
individually allow-listed in `firestore.rules` (currently 13 collections/singletons); all other
paths are denied by the top-level catch-all. `src/features/backup/api.ts` doubles as the
authoritative list — it enumerates every collection/singleton for export/restore, so a newly added
collection needs an entry there too, or it's silently excluded from backups.
`firestore.rules` is real access control: every collection's `allow read, write` calls a shared
`isAuthorized()` function that checks `request.auth.token.email` against a literal email address.
**That literal must match `ALLOWED_EMAIL` in `src/firebase/config.ts` exactly** — the two are not
derived from a single source (Firestore rules can't read app env vars), so changing one without the
other silently breaks either the sign-in UX (client accepts, server rejects every read/write) or
the access boundary (client blocks an account the rules would actually still deny — less risky, but
still a drift bug worth avoiding).

### Assistant order API (Firebase Cloud Functions v2)

`functions/` is a separate Node.js 24 LTS service (minimum 24.12 for dependencies), not part
of the Vite bundle. See `functions/README.md` for the HTTP contract, emulator fixtures and
deployment / credential rotation runbook.

- `functions/index.js` exposes `orderApi` in `europe-west1`; `api.js` validates/authenticates
  requests and `repository.js` owns the Admin SDK Firestore transaction. Only three POST routes:
  `/v1/employees/search`, `/v1/articles/search`, `/v1/orders`. No arbitrary Firestore access,
  updates/deletes, emails or supplier submissions.
- Every caller uses HTTPS and a 256-bit bearer token (64 lowercase hex characters); the server
  gets **only its SHA-256 digest** from Secret Manager (`ORDER_API_TOKEN_SHA256`). Never put a
  raw token or credential in Git, Vite, URLs, chat, logs or shell history. Keep it in the authorized
  server-side client's secret store; no token in browser code.
- The Function is publicly reachable at the network layer, but authenticates every request before
  data access. Its dedicated `stoffwechsel-order-api@<project-id>.iam.gserviceaccount.com` account
  must use `roles/datastore.user` (database-wide; Admin SDK bypasses Firestore rules) and Secret
  Accessor **only for its digest secret**. No downloadable service-account keys or default account.
  Keep CORS off and errors sanitized; don't log request data, tokens, or employee information.
- Active people/articles only; ambiguous employee names have no selectable ID and are rejected
  even if an ID is supplied. Refine searches or use the manual form when uncertain. Exact size when
  supplied; never choose uncertain matches automatically. Loan issues and Dienstschuhe stay manual.
- Creation writes the order, audit entry and inventory adjustment together in one transaction
  (no standalone client-side increment). Server resolves snapshots/status/pickup location and
  uses today's date in Europe/Vienna. Negative stock requires explicit confirmation. Use stable
  `Idempotency-Key` on retries with the same payload; metadata resides in order history, so backups
  include it. Preserve this on history/backup schema changes. Keep both order creation paths
  consistent on status semantics, stock and snapshots; test both when these contracts change.
- Separate Firebase config: `firebase.api.json` (production), `firebase.emulator.json` (local only,
  deploy blocked). Keep normal Hosting deployment unchanged. Use Node 24 for
  `npm ci --prefix functions --engine-strict`, `npm test --prefix functions`; integration testing
  uses only the `demo-stoffwechsel-order-api` emulator project per runbook.
- Production requires Blaze, dedicated IAM/Secret configuration and explicit owner approval.
  Deploy only with `firebase deploy --config firebase.api.json --only functions:order-api:orderApi --project uniformverwaltung-lieboch`.
  Verify deployed runtime/account, restricted secret access, 401 without a valid token and a
  non-mutating authorized request before offering access. Never create real test orders without
  explicit approval. `minInstances: 0`, `maxInstances: 1`, concurrency 5, timeout 30s and memory
  256MiB limit resource use, not spend; monitor billing/budget alerts.
- Security maintenance: review API/frontend dependency advisories, tests, Firestore rules, IAM
  (including secret access and absence of key files), runtime/resource configuration, sanitized logs,
  and auth rejection periodically and after changes. Report meaningful findings without including
  credentials or personal data; rotate token/redeploy or disable access if compromised, with owner
  approval. Do not blanket-run `npm audit fix --force`.

### Authentication gate

`src/shared/hooks/useAuth.ts` wraps `onAuthStateChanged` and exposes `user`/`loading`/`error` plus
`signIn`/`signOutUser`; called directly wherever needed (in `App.tsx` and in `Sidebar.tsx`) rather
than through a context, mirroring the existing `useTheme()` pattern. If a signed-in Google account's
email doesn't match `ALLOWED_EMAIL` or isn't verified (mirrors `email_verified` in
`isAuthorized()`), the hook immediately calls `signOut` and surfaces an inline
error — this is a UX convenience only, not the real security boundary (see "Firestore access model"
above). `App.tsx`'s gate order matters: auth must resolve (and the user must be signed in) *before*
`ensureSeedData()` fires, since seeding writes to Firestore and would fail under `firestore.rules`
if unauthenticated — the `useEffect` that triggers seeding depends on `[user]`, not `[]`.

### Orders denormalize employee/article data

`Order` (`src/types/order.ts`) stores `employeeName`, `articleName`, and `articleNumber` directly
on the order document, snapshotted at order-creation time, rather than joining against
`employees`/`articles` at read time. This is intentional: it preserves historical accuracy if an
employee or article is later renamed or deactivated, and it's what makes the reports
(`src/features/reports/reportQueries.ts`) able to aggregate from `orders` alone. Don't
"normalize" this by replacing the denormalized fields with live lookups.

### Two edit paths: full form vs. inline table cell

Every `*ListPage.tsx` table still has a "Bearbeiten" link to the full `*Form.tsx` route — that
remains the only way to change fields that touch more than one denormalized value at once (e.g.
Employee/Article on an Order, which also rewrites `employeeName`/`articleName`/etc.). Simple
scalar fields (text, number, date) are additionally editable inline, directly in the table cell,
via `shared/components/EditableCell.tsx` (click reveals an input; Enter/blur commits; Escape
cancels). Each editable column commits through a small, typed per-field patch function added to
the feature's `api.ts` (e.g. `updateEmployeeField`, `updateArticleDeductibleAmount`,
`updateOrderQuantity`) rather than the full-object `update*` function — this follows the
already-established `setXActive`/`renameX`/`updateOrderStatus` precedent. FK/select fields (e.g.
Article's `pickupLocationId`) reuse the same idiom as an inline `<select>` instead of `EditableCell`.

### Order history (audit log)

`src/features/orderHistory/` logs every order create/edit/status-change as an application-level
append-only entry
(`OrderHistoryEntry`) in its own `orderHistory` collection — shown at `/orders/history`. Each
order-mutating function in `orders/api.ts` fetches its own "before" snapshot internally (via
`getOrder`/`getDocs`) rather than requiring callers to pass prior state, so adding a new mutation
path doesn't require touching call sites. A change is tagged `'status_changed'` only when the
status is the *sole* changed field; otherwise it's `'updated'` with a per-field diff. Deletes and
the denormalized-field resync helpers (`updateOrderEmployeeNames` etc.) are intentionally not
logged — this log covers order content, not housekeeping. `exchangeOrder` is the one exception to
the field-count tagging rule: it always logs `'exchanged'` (never `'status_changed'`/`'updated'`),
once on each of the two linked orders — see "Order-to-order exchange" in `docs/claude/orders-inventory-loans.md`.
The current Firestore rules still allow the authorized single account to modify or delete history
documents, so this is not a revisionssicheres, unveränderliches Audit-Protokoll.

### Zeiterfassung (`src/features/timeTracking/`)

Hour tracking for the yearly hour list. `timeTrackingSettings/default.minutesPerOrder` (0 = off) is
copied into each `timeEntries` doc at creation, so changing it never alters old totals. One entry per
entry *operation*, not per order: a starter-kit submit counts once; loan issues and the Excel import
don't count. Automatic entries use the fixed ID `order_<first order id>` and list their `orderIds`, which
is what keeps the backfill (`backfill.ts`/`backfillPlan.ts`) from double counting. Recording happens in
the UI call sites (`OrderForm`, `StarterKitOrderForm`, `ExchangeOrderDialog`) and atomically in
`functions/repository.js` — a new order-creation path must do one of these. A failed recording never
fails the order. Deleting an order keeps its time; automatic entries are excluded by setting 0 minutes,
not deleted. The export must not contain employee names.

### Detail docs (read before touching these areas)

Long topic docs live in `docs/claude/`. Read the matching file before changing that area; the key
rules are repeated here so they are never missed.

- `docs/claude/orders-inventory-loans.md` — inventory tracking, loan issue/return (Leihgabe),
  order-to-order exchange (Umtausch), Bestellmail text.
  - Frontend mutations in `orders/api.ts` call `adjustArticleInventory`; the assistant API updates
    stock in its own atomic transaction. The Excel order import bypasses stock changes on purpose.
  - `affectsInventory(order)` gates every restock; `returnLoanOrder()` is the only place that sets
    `returnedDate`. The "Retourniert" badge is client-side only, not a stored status.
  - `exchangeOrder` is the only order-to-order FK; `OrderForm` must resubmit the four exchange
    fields unchanged.
- `docs/claude/employees.md` — employee merge, Dienstschuh entitlement (4 years).
  - The Dienstschuh entitlement is derived at runtime and never stored.
  - `mergeEmployees` rewrites denormalized order fields and logs one `orderHistory` entry per order.
- `docs/claude/bestellformular-matrix.md` — hidden "Matrix" sheet in the Bestellformular template.
  - The Bezeichnung column is filled by a template `VLOOKUP`; the app never rewrites those
    formulas and returns `'matrix_full'` instead of writing past the sheet range.
  - `syncArticleToMatrix` is best-effort and must never block saving an article.
- `docs/claude/ui-theming-toasts.md` — light/dark theming and toast vs. inline messages.
  - New panel/card backgrounds use `bg-surface`, never `bg-white`; never override `--color-white`.
  - Transient, non-actionable messages → toast; messages needed to act (validation) → inline.

### Import wizard

`shared/import/ImportWizard.tsx` drives a 4-step flow (`upload` → `mapping` → `preview` →
`commit`) that is entirely generic; per-entity behavior is injected via `ImportEntityConfig<T, P>`:
- `uniqueKeyFields` + `fetchExistingKeys` define duplicate detection (composite key match,
  AND-combined across fields — see `articleImportConfig.ts` for the canonical example)
- `prefetch`/`resolveRow` let an entity resolve foreign keys during import (e.g. orders resolving
  an employee's personnel number to an `employeeId`) using data fetched once per import run, not
  per row
- `mapRowToDoc` maps a validated row to the Firestore document shape

### Lokales Wochen-Backup (`scripts/backup/`)

Eigenständiges Node-Skript mit eigener `package.json` (`firebase-admin` bewusst **nicht** in der
App-`package.json`), das per launchd freitags ein Backup im App-Exportformat in einen lokalen
OneDrive-Ordner schreibt. Neue Collections müssen dort zusätzlich zu `backup/api.ts` ergänzt werden;
Details und Einrichtung in `scripts/backup/README.md`.

### Known accepted risk

The `xlsx` (SheetJS) dependency has two unpatched advisories (prototype pollution, ReDoS) with no
npm fix available. Accepted because Excel files are only ever uploaded by the trusted single
operator of this tool — but re-evaluate if that trust boundary ever changes.

Further `npm audit --omit=dev` findings, assessed as not exploitable here (re-check on dependency
upgrades; do **not** run `npm audit fix --force`, its suggested fixes are major downgrades of
`firebase`/`exceljs`):
- `@grpc/grpc-js` (via `firebase` → `@firebase/firestore`): affects Node gRPC servers/TLS contexts.
  The browser build uses WebChannel; the production bundle contains no `grpc-js` (checked in `dist/`).
- `uuid` < 11.1.1 (via `exceljs`): the bounds-check bug affects v3/v5/v6 with a caller-supplied
  buffer; `exceljs` only calls `uuid.v4()` without a buffer.
- `unzipper` via `exceljs`: Zip Slip on Node filesystem extraction; the frontend uses browser
  workbook load/writeBuffer, never filesystem extraction.
- `websocket-driver` via the Firebase Database dependency: issues in the Node WebSocket server;
  the app is a Firestore browser client, not a WebSocket server.
- API package: `npm audit --prefix functions --omit=dev` reports a moderate UUID dependency
  chain (no high/critical findings as of 2026-12-24); recheck affected call sites and supported
  Firebase Admin upgrades on recurring security reviews.


### Two Excel libraries, different jobs

`xlsx` (SheetJS) reads/imports arbitrary user-supplied `.xlsx` files (`shared/import`). `exceljs`
writes into the fixed Bestellformular template (`features/bestellFormular/generate.ts`),
preserving the template's existing cell formatting/merges while only touching specific mapped
cells — not interchangeable with `xlsx` for that job.

### Deployment (Firebase Hosting)

Live unter `https://uniformverwaltung-lieboch.web.app` (Blaze-Tarif). Normaler Hosting-Deploy
(ohne Bestell-API):
```
npm run build
firebase deploy --only firestore:rules,firestore:indexes,hosting --project uniformverwaltung-lieboch
```
`firebase.json` setzt einen SPA-Rewrite und Security-Header inkl. strikter CSP (kein
`'unsafe-inline'` für Skripte — deshalb liegt das Theme-Init-Skript als `public/theme-init.js`
statt inline in `index.html`). Wird eine neue externe Domain angesprochen (Skripte, Bilder,
`connect-src`), muss die CSP dort ergänzt werden, sonst blockiert der Browser die Anfrage.
