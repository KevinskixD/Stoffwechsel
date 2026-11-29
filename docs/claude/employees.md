# Employees: Zusammenführung und Dienstschuh-Anspruch

> Aus CLAUDE.md ausgelagert (Text unverändert). Die Kernregeln stehen weiterhin in CLAUDE.md unter "Detail docs".

## Employee merge

`mergeEmployees(target, sourceIds)` (`src/features/employees/api.ts`) merges duplicate employee
records: `reassignOrdersEmployee` (chunked `where('employeeId', 'in', …)` queries) rewrites the
denormalized `employeeId`/`employeeName` on every affected order to the target employee, logs one
`orderHistory` entry per reassigned order, then the source employee docs are hard-deleted via the
existing `deleteEmployees`. This is essentially a bulk, cross-employee variant of the
already-existing `updateOrderEmployeeNames` resync helper (see "Orders denormalize employee/article
data" in CLAUDE.md). Loan-issue orders are deliberately not special-cased — only the employee FK/name
changes, loan/return state on the order is untouched. `MergeEmployeesDialog.tsx` fetches a live
preview (`getEmployeeMergeOrders`) of exactly which orders will move before the merge is confirmed.

## Dienstschuh-Anspruch (4 Jahre)

`Article.isServiceShoe` (toggle in `ArticleForm`, bulk via `setArticlesServiceShoe`) marks shoe articles.
The entitlement is **derived at runtime, never stored**: `buildServiceShoeMap`
(`src/features/employees/serviceShoeEntitlement.ts`) takes each employee's max `Order.orderDate` over orders whose
`articleId` is a flagged article, plus `SERVICE_SHOE_INTERVAL_YEARS` (via `addYearsISO`). Because nothing is
persisted, deleting/editing/merging/importing orders can't leave a stale value. Things to know:
- Orders with `exchangedFromOrderId` are skipped (an exchange is not a new entitlement).
- `orderDate` is overwritten with today when an order's status becomes `'ordered'`, so the entitlement date moves with it.
- Flagged articles are looked up via `useArticles('all')` so inactive shoe articles still count; but a **hard-deleted**
  shoe article no longer matches (orders only keep `articleId`), so its orders stop counting.
- Orders come from `useOrders({})` (no `employeeId` filter — that + `orderBy` would need a composite index) and are
  therefore capped at `FETCH_LIMIT`. `EmployeeListPage` shows the columns/filter, `OrderForm` only warns, never blocks.
