import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ActiveBadge } from '../../shared/components/ActiveBadge'
import { ActiveStatusFilter } from '../../shared/components/ActiveStatusFilter'
import type { ActiveStatus } from '../../shared/utils/activeStatus'
import { ConfirmDialog } from '../../shared/components/ConfirmDialog'
import { DataTable, type DataTableColumn } from '../../shared/components/DataTable'
import { EditableCell } from '../../shared/components/EditableCell'
import { FilterField } from '../../shared/components/FilterField'
import { FilterSelect } from '../../shared/components/FilterSelect'
import { LoanBadge } from '../../shared/components/LoanBadge'
import { ServiceShoeBadge } from '../../shared/components/ServiceShoeBadge'
import { PageHeader, PrimaryLinkButton } from '../../shared/components/PageHeader'
import { SearchInput } from '../../shared/components/SearchInput'
import { useToast } from '../../shared/components/ToastProvider'
import { useRowSelection } from '../../shared/hooks/useRowSelection'
import { useDebouncedUrlText, useUrlFilters } from '../../shared/hooks/useUrlFilters'
import { ResetFiltersButton } from '../../shared/components/ResetFiltersButton'
import { nextSort, sortRows, type SortDirection } from '../../shared/utils/sort'
import { matchesAllTokens } from '../../shared/utils/search'
import type { Article } from '../../types/article'
import { usePickupLocations } from '../pickupLocations/hooks'
import { AssignDeductibleDialog } from './AssignDeductibleDialog'
import { AssignPickupLocationDialog } from './AssignPickupLocationDialog'
import {
  assignDeductibleToArticles,
  assignPickupLocationToArticles,
  backfillArticleSizes,
  deleteAllArticles,
  deleteArticle,
  deleteArticles,
  setArticleActive,
  setArticlesActive,
  setArticlesServiceShoe,
  syncAllArticlesToMatrix,
  updateArticleDeductibleAmount,
  updateArticleField,
  updateArticleInventoryQuantity,
} from './api'
import { useArticles } from './hooks'

type PendingDelete = { kind: 'single'; article: Article } | { kind: 'bulk'; ids: string[] } | { kind: 'all' }

const NO_PICKUP_LOCATION = '__none__'

// Only values that differ from these are written to the URL (see useUrlFilters).
const ARTICLE_FILTER_DEFAULTS = {
  status: 'active',
  q: '',
  pickup: '',
  deductible: '',
  size: '',
  sort: 'articleName',
  dir: 'asc',
}

export function ArticleListPage() {
  const {
    values: filters,
    setFilters,
    reset: resetFilters,
    activeFilterCount,
    resetCount,
  } = useUrlFilters(ARTICLE_FILTER_DEFAULTS)
  const statusFilter: ActiveStatus =
    filters.status === 'inactive' || filters.status === 'all' ? filters.status : 'active'
  const search = filters.q
  const pickupLocationFilter = filters.pickup
  const deductibleFilter = filters.deductible
  const sizeFilter = filters.size
  const sortKey = filters.sort
  const sortDirection: SortDirection = filters.dir === 'desc' ? 'desc' : 'asc'
  const setStatusFilter = (value: ActiveStatus) => setFilters({ status: value })
  const setSearch = (value: string) => setFilters({ q: value })
  const setPickupLocationFilter = (value: string) => setFilters({ pickup: value })
  const setDeductibleFilter = (value: string) => setFilters({ deductible: value })
  const setSizeFilter = (value: string) => setFilters({ size: value })
  const [searchText, setSearchText] = useDebouncedUrlText(search, setSearch)
  const [pendingDeactivate, setPendingDeactivate] = useState<Article | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null)
  const [assigningPickupLocation, setAssigningPickupLocation] = useState(false)
  const [assigningDeductible, setAssigningDeductible] = useState(false)
  const { showToast } = useToast()
  const { data: articles, loading } = useArticles(statusFilter)
  const { data: pickupLocations } = usePickupLocations(false)

  const sizeOptions = Array.from(new Set(articles.map((a) => a.size).filter(Boolean))).sort()

  const filtered = articles
    .filter((a) => matchesAllTokens(search, a.articleName, a.articleNumber, a.size))
    .filter((a) =>
      pickupLocationFilter
        ? pickupLocationFilter === NO_PICKUP_LOCATION
          ? a.pickupLocationId === ''
          : a.pickupLocationId === pickupLocationFilter
        : true,
    )
    .filter((a) => (deductibleFilter === 'yes' ? a.hasDeductible : deductibleFilter === 'no' ? !a.hasDeductible : true))
    .filter((a) => (sizeFilter ? a.size === sizeFilter : true))
  // Most articles track neither inventory nor a deductible, and the status badge says nothing while only one
  // status is listed — hide such columns instead of filling the table with dashes. Decided on the full
  // (status-scoped) list, not the search result, so columns don't jump while typing.
  const hideInventory = !articles.some((a) => a.trackInventory)
  const hideDeductible = !articles.some((a) => a.hasDeductible)
  const hideStatus = statusFilter !== 'all'

  const sortAccessors: Record<string, (a: Article) => string | number> = {
    articleName: (a) => a.articleName,
    size: (a) => a.size,
    articleNumber: (a) => a.articleNumber,
    pickupLocation: (a) => a.pickupLocationName,
    inventory: (a) => (a.trackInventory ? a.inventoryQuantity : ''),
    deductible: (a) => (a.hasDeductible ? a.deductibleAmount : ''),
  }
  // A sort on a column that is currently hidden (stale URL) would silently order by an invisible key.
  const sortKeyHidden = (sortKey === 'inventory' && hideInventory) || (sortKey === 'deductible' && hideDeductible)
  const effectiveSortKey = sortKeyHidden ? ARTICLE_FILTER_DEFAULTS.sort : sortKey
  const sorted = sortRows(filtered, sortAccessors[effectiveSortKey] ?? sortAccessors.articleName, sortDirection)
  const selection = useRowSelection(sorted)

  function handleSortChange(key: string) {
    const next = nextSort({ key: sortKey, direction: sortDirection }, key)
    setFilters({ sort: next.key, dir: next.direction })
  }

  const columns: DataTableColumn<Article>[] = [
    selection.column,
    {
      key: 'articleName',
      header: 'Artikelbezeichnung',
      sortable: true,
      render: (a) => (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <EditableCell
              value={a.articleName}
              onCommit={(v) => {
                if (v) void updateArticleField(a.id, 'articleName', v)
              }}
            />
          </div>
          {a.isLoanArticle ? <LoanBadge /> : null}
          {a.isServiceShoe ? <ServiceShoeBadge /> : null}
        </div>
      ),
    },
    {
      key: 'size',
      header: 'Größe',
      sortable: true,
      render: (a) => <EditableCell value={a.size} onCommit={(v) => void updateArticleField(a.id, 'size', v)} />,
    },
    {
      key: 'articleNumber',
      header: 'Artikelnummer',
      sortable: true,
      render: (a) => (
        <EditableCell value={a.articleNumber} onCommit={(v) => void updateArticleField(a.id, 'articleNumber', v)} />
      ),
    },
    {
      key: 'pickupLocation',
      header: 'Abholort',
      sortable: true,
      render: (a) => (
        <select
          value={a.pickupLocationId}
          onChange={(e) => {
            const selected = pickupLocations.find((l) => l.id === e.target.value)
            void assignPickupLocationToArticles([a.id], e.target.value, selected?.name ?? '')
          }}
          className="-mx-1.5 appearance-none rounded border-0 bg-transparent px-1.5 py-1 text-[13.5px] hover:bg-black/[0.04] focus:outline-none"
        >
          <option value="">Kein Abholort</option>
          {a.pickupLocationId && !pickupLocations.some((l) => l.id === a.pickupLocationId) && (
            <option value={a.pickupLocationId}>{a.pickupLocationName} (inaktiv)</option>
          )}
          {pickupLocations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      ),
    },
    {
      key: 'inventory',
      header: 'Bestand',
      sortable: true,
      hidden: hideInventory,
      render: (a) =>
        a.trackInventory ? (
          <EditableCell
            type="number"
            step={1}
            value={String(a.inventoryQuantity)}
            onCommit={(v) => {
              const n = Number(v)
              if (Number.isInteger(n)) void updateArticleInventoryQuantity(a.id, n)
            }}
          />
        ) : (
          <span className="text-black/35">–</span>
        ),
    },
    {
      key: 'deductible',
      header: 'Selbstbehalt',
      sortable: true,
      hidden: hideDeductible,
      render: (a) =>
        a.hasDeductible ? (
          <span className="inline-flex items-center gap-1">
            <EditableCell
              type="number"
              min={0}
              step={0.05}
              value={String(a.deductibleAmount)}
              display={`${a.deductibleAmount.toFixed(2)} €`}
              onCommit={(v) => {
                const n = Number(v)
                if (Number.isFinite(n) && n > 0) void updateArticleDeductibleAmount(a.id, n)
              }}
            />
          </span>
        ) : (
          <span className="text-black/35">–</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      hidden: hideStatus,
      render: (a) => <ActiveBadge active={a.active} />,
    },
    {
      key: 'actions',
      header: '',
      render: (a) => (
        <div className="flex gap-4 text-[13px] font-semibold">
          <Link to={`/articles/${a.id}/edit`} className="text-brand hover:underline">
            Bearbeiten
          </Link>
          {a.active ? (
            <button type="button" onClick={() => setPendingDeactivate(a)} className="text-black/45 hover:underline">
              Deaktivieren
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setArticleActive(a.id, true)}
              className="text-black/45 hover:underline"
            >
              Reaktivieren
            </button>
          )}
          <button
            type="button"
            onClick={() => setPendingDelete({ kind: 'single', article: a })}
            className="text-red-600 hover:underline"
          >
            Löschen
          </button>
        </div>
      ),
    },
  ]

  return (
    <div className="px-4 pt-[4.5rem] pb-10 lg:px-11 lg:pt-9 lg:pb-15">
      <PageHeader
        title="Artikel"
        subtitle="Uniformteile im Sortiment"
        action={
          <>
            <Link
              to="/articles/import"
              className="rounded-lg border border-black/[0.12] px-4 py-2.5 text-[13.5px] font-bold text-gray-900"
            >
              Excel-Import
            </Link>
            <button
              type="button"
              onClick={async () => {
                const { updated } = await backfillArticleSizes()
                showToast(`${updated} Artikel aktualisiert.`, 'success')
              }}
              className="rounded-lg border border-black/[0.12] px-4 py-2.5 text-[13.5px] font-bold text-gray-900"
            >
              Größen aus Namen ergänzen
            </button>
            <button
              type="button"
              onClick={async () => {
                const { synced, matrixFull, noTemplate } = await syncAllArticlesToMatrix()
                if (noTemplate) {
                  showToast(
                    'Keine Vorlage/Matrix-Tabelle konfiguriert. Siehe Einstellungen → Bestellformular.',
                    'error',
                  )
                } else {
                  showToast(
                    `${synced} Artikel im Bestellformular ergänzt/aktualisiert.` +
                      (matrixFull > 0 ? ` ${matrixFull} ohne Platz in der Matrix-Tabelle.` : ''),
                    matrixFull > 0 ? 'error' : 'success',
                  )
                }
              }}
              className="rounded-lg border border-black/[0.12] px-4 py-2.5 text-[13.5px] font-bold text-gray-900"
            >
              Mit Bestellformular abgleichen
            </button>
            <button
              type="button"
              onClick={() => setPendingDelete({ kind: 'all' })}
              className="rounded-lg border border-red-300 px-4 py-2.5 text-[13.5px] font-bold text-red-600"
            >
              Alle löschen
            </button>
            <PrimaryLinkButton to="/articles/new">+ Neuer Artikel</PrimaryLinkButton>
          </>
        }
      />

      <div className="mb-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <FilterSelect label="Abholort" value={pickupLocationFilter} onChange={setPickupLocationFilter}>
          <option value="">Alle</option>
          <option value={NO_PICKUP_LOCATION}>Kein Abholort</option>
          {pickupLocations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect label="Selbstbehalt" value={deductibleFilter} onChange={setDeductibleFilter}>
          <option value="">Alle</option>
          <option value="yes">Mit Selbstbehalt</option>
          <option value="no">Ohne Selbstbehalt</option>
        </FilterSelect>
        <FilterSelect label="Größe" value={sizeFilter} onChange={setSizeFilter}>
          <option value="">Alle</option>
          {sizeOptions.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </FilterSelect>
        <ActiveStatusFilter value={statusFilter} onChange={setStatusFilter} />
        <FilterField label="Suche">
          <SearchInput value={searchText} onChange={setSearchText} placeholder="Bezeichnung oder Nummer…" />
        </FilterField>
      </div>

      <div className="mb-4.5 flex flex-wrap items-center gap-3">
        {selection.selectedCount > 0 && (
          <>
            <button
              type="button"
              onClick={() => setAssigningPickupLocation(true)}
              className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 text-[13px] font-bold text-gray-900"
            >
              {selection.selectedCount} ausgewählt: Abholort zuweisen
            </button>
            <button
              type="button"
              onClick={() => setAssigningDeductible(true)}
              className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 text-[13px] font-bold text-gray-900"
            >
              {selection.selectedCount} ausgewählt: Selbstbehalt anpassen
            </button>
            <button
              type="button"
              onClick={() => {
                const ids = Array.from(selection.selectedIds)
                void setArticlesServiceShoe(ids, true).then(() =>
                  showToast(`${ids.length} Artikel als Dienstschuh markiert.`, 'success'),
                )
              }}
              className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 text-[13px] font-bold text-gray-900"
            >
              {selection.selectedCount} ausgewählt: Als Dienstschuh markieren
            </button>
            <button
              type="button"
              onClick={() => {
                const ids = Array.from(selection.selectedIds)
                void setArticlesServiceShoe(ids, false).then(() =>
                  showToast(`${ids.length} Artikel: Dienstschuh-Markierung entfernt.`, 'success'),
                )
              }}
              className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 text-[13px] font-bold text-gray-900"
            >
              {selection.selectedCount} ausgewählt: Dienstschuh-Markierung entfernen
            </button>
            {statusFilter !== 'active' && (
              <button
                type="button"
                onClick={() => {
                  const ids = Array.from(selection.selectedIds)
                  void setArticlesActive(ids, true).then(() => showToast(`${ids.length} Artikel aktiviert.`, 'success'))
                }}
                className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 text-[13px] font-bold text-gray-900"
              >
                {selection.selectedCount} ausgewählt: Aktivieren
              </button>
            )}
            {statusFilter !== 'inactive' && (
              <button
                type="button"
                onClick={() => {
                  const ids = Array.from(selection.selectedIds)
                  void setArticlesActive(ids, false).then(() =>
                    showToast(`${ids.length} Artikel deaktiviert.`, 'success'),
                  )
                }}
                className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 text-[13px] font-bold text-gray-900"
              >
                {selection.selectedCount} ausgewählt: Deaktivieren
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setPendingDelete({
                  kind: 'bulk',
                  ids: Array.from(selection.selectedIds),
                })
              }
              className="rounded-lg border border-red-300 px-3.5 py-1.5 text-[13px] font-bold text-red-600"
            >
              {selection.selectedCount} ausgewählt löschen
            </button>
          </>
        )}
        <ResetFiltersButton count={resetCount} onReset={resetFilters} />
        <span className="ml-auto text-xs font-semibold text-black/45">{filtered.length} Einträge</span>
      </div>

      {loading ? (
        <p className="text-gray-400">Lädt…</p>
      ) : (
        <DataTable
          columns={columns}
          rows={sorted}
          rowKey={(a) => a.id}
          sortKey={effectiveSortKey}
          sortDirection={sortDirection}
          onSortChange={handleSortChange}
          emptyMessage={activeFilterCount > 0 ? 'Keine Artikel für die aktuellen Filter.' : undefined}
          onRowClick={(a, ev) => selection.toggleRowClick(a.id, ev.shiftKey)}
          isRowSelected={(a) => selection.selectedIds.has(a.id)}
        />
      )}

      <ConfirmDialog
        open={pendingDeactivate !== null}
        title="Artikel deaktivieren"
        message={
          pendingDeactivate
            ? `"${pendingDeactivate.articleName}" wird aus der Auswahl im Bestellformular entfernt. Bestehende Bestellungen bleiben erhalten.`
            : ''
        }
        confirmLabel="Deaktivieren"
        onConfirm={() => {
          if (pendingDeactivate) void setArticleActive(pendingDeactivate.id, false)
          setPendingDeactivate(null)
        }}
        onCancel={() => setPendingDeactivate(null)}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        title={
          pendingDelete?.kind === 'all'
            ? 'Alle Artikel löschen'
            : pendingDelete?.kind === 'bulk'
              ? 'Ausgewählte Artikel löschen'
              : 'Artikel löschen'
        }
        message={
          pendingDelete?.kind === 'all'
            ? 'Wirklich ALLE Artikel (aktiv und inaktiv) unwiderruflich löschen? Bestellungen behalten die gespeicherten Artikeldaten, verweisen aber auf keinen bestehenden Artikel mehr.'
            : pendingDelete?.kind === 'bulk'
              ? `${pendingDelete.ids.length} ausgewählte Artikel unwiderruflich löschen? Bestellungen behalten die gespeicherten Artikeldaten.`
              : pendingDelete?.kind === 'single'
                ? `"${pendingDelete.article.articleName}" unwiderruflich löschen? Bestehende Bestellungen behalten die gespeicherten Artikeldaten, verweisen aber auf keinen bestehenden Artikel mehr.`
                : ''
        }
        confirmLabel="Löschen"
        onConfirm={async () => {
          if (!pendingDelete) return
          if (pendingDelete.kind === 'single') await deleteArticle(pendingDelete.article.id)
          else if (pendingDelete.kind === 'bulk') {
            await deleteArticles(pendingDelete.ids)
            selection.clear()
          } else if (pendingDelete.kind === 'all') {
            await deleteAllArticles()
            selection.clear()
          }
          setPendingDelete(null)
        }}
        onCancel={() => setPendingDelete(null)}
      />

      <AssignPickupLocationDialog
        open={assigningPickupLocation}
        count={selection.selectedCount}
        pickupLocations={pickupLocations}
        onConfirm={async (pickupLocationId, pickupLocationName) => {
          await assignPickupLocationToArticles(Array.from(selection.selectedIds), pickupLocationId, pickupLocationName)
          selection.clear()
          setAssigningPickupLocation(false)
        }}
        onCancel={() => setAssigningPickupLocation(false)}
      />

      <AssignDeductibleDialog
        open={assigningDeductible}
        count={selection.selectedCount}
        onConfirm={async (hasDeductible, deductibleAmount) => {
          await assignDeductibleToArticles(Array.from(selection.selectedIds), hasDeductible, deductibleAmount)
          selection.clear()
          setAssigningDeductible(false)
        }}
        onCancel={() => setAssigningDeductible(false)}
      />
    </div>
  )
}
