# Bestellformular: verstecktes Matrix-Blatt

> Aus CLAUDE.md ausgelagert (Text unverändert). Die Kernregeln stehen weiterhin in CLAUDE.md unter "Detail docs".

## Bestellformular template's hidden second sheet (Matrix)

The Bestellformular template has a second sheet (`settings.matrixSheetName`, auto-detected by
`detectMatrixSheet()` in `templateMapping.ts`, default name "Matrix") holding an Artikel-Nr./
Bezeichnung lookup table — the "Bezeichnung" column of the Artikel-Nr. order table on the main
sheet is **never written by the app** (see the `bezeichnungColumn: ''` comment on
`TableMapping`); it's populated by a `VLOOKUP` formula baked into the template itself, reading
from this second sheet. An article whose number isn't present there resolves to `#N/A` in every
generated Bestelldatei — this was originally only discoverable by unzipping the `.xlsx` (OOXML is
a zip) and reading `xl/worksheets/sheet2.xml` directly.

`src/features/bestellFormular/matrixSync.ts` addresses this two ways: `syncArticleToMatrix()` is
called from `createArticle`/`updateArticle` in `articles/api.ts` (cross-feature call, same
direction-reversed precedent as `orders/api.ts` → `adjustArticleInventory`) and best-effort writes
new/changed articles into the Matrix sheet, re-saving the template's `templateBase64` field —
never throws, so a sync failure can't block saving an article. `checkMatrixCoverage()` is called
from `OrderListPage`'s generate-Bestelldatei confirmation step to warn (not block) about orders
whose article number still isn't in the Matrix sheet, **or** is present with a stale Bezeichnung
(e.g. bulk-imported articles, which bypass `createArticle` entirely — see "Optional per-article
inventory tracking" in `docs/claude/orders-inventory-loans.md` for the identical bypass pattern on the order-import side; or an inline
rename via `ArticleListPage`'s `EditableCell`, which goes through `updateArticleField` and — by
deliberate scope decision, to avoid an extra Firestore read in that hot path — never calls
`syncArticleToMatrix`, so this pre-generation check is the only thing that catches it).
**Deliberately never rewrites the VLOOKUP formulas** to extend their range — instead both
functions bound their scan/write to `worksheet.rowCount` after loading, which reflects the
template's actual current sheet dimension (confirmed against the real template:
`dimension ref="A1:B236"` matches the formulas' hardcoded `Matrix!$A$2:$B$236` range exactly). If
there's no empty row left within that range, `syncArticleToMatrix` returns `'matrix_full'` instead
of writing past it — surfaced as a toast telling the user to extend the range in the template
manually, rather than risk corrupting the array formulas programmatically.

`ArticleListPage`'s "Mit Bestellformular abgleichen" button calls `syncAllArticlesToMatrix()`
(`articles/api.ts`) → `syncArticlesToMatrix()` (`matrixSync.ts`) to backfill every article at
once — for articles that predate this feature, were bulk-imported, or were inline-renamed (none of
which go through `createArticle`/`updateArticle`). This bulk path shares the same
`applyArticleToMatrix()` in-memory logic as the single-article sync but loads/saves the template
**once** for the whole batch rather than once per article, to avoid repeatedly re-uploading the
full base64 template to Firestore.
