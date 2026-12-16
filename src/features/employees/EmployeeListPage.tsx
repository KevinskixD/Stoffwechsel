import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ActiveBadge } from '../../shared/components/ActiveBadge'
import { ActiveStatusFilter } from '../../shared/components/ActiveStatusFilter'
import type { ActiveStatus } from '../../shared/utils/activeStatus'
import { ConfirmDialog } from '../../shared/components/ConfirmDialog'
import { DataTable, type DataTableColumn } from '../../shared/components/DataTable'
import { EditableCell } from '../../shared/components/EditableCell'
import { FilterSelect } from '../../shared/components/FilterSelect'
import { PageHeader, PrimaryLinkButton } from '../../shared/components/PageHeader'
import { SearchInput } from '../../shared/components/SearchInput'
import { ShoeEntitlementBadge } from '../../shared/components/ShoeEntitlementBadge'
import { useToast } from '../../shared/components/ToastProvider'
import { useRowSelection } from '../../shared/hooks/useRowSelection'
import { useDebouncedUrlText, useUrlFilters } from '../../shared/hooks/useUrlFilters'
import { ResetFiltersButton } from '../../shared/components/ResetFiltersButton'
import { nextSort, sortRows, type SortDirection } from '../../shared/utils/sort'
import { formatDateDe, todayISO } from '../../shared/utils/date'
import { matchesAllTokens } from '../../shared/utils/search'
import type { Employee } from '../../types/employee'
import type { Order } from '../../types/order'
import {
  deleteAllEmployees,
  deleteEmployee,
  deleteEmployees,
  getEmployeeMergeOrders,
  mergeEmployees,
  setEmployeeActive,
  swapEmployeeNames,
  updateEmployeeField,
} from './api'
import { useArticles } from '../articles/hooks'
import { useOrders } from '../orders/hooks'
import { MergeEmployeesDialog } from './MergeEmployeesDialog'
import { useEmployees } from './hooks'
import { buildServiceShoeMap, getEntitlementState } from './serviceShoeEntitlement'

// Only values that differ from these are written to the URL (see useUrlFilters).
const EMPLOYEE_FILTER_DEFAULTS = { status: 'active', q: '', shoe: '', sort: 'name', dir: 'asc' }

type PendingDelete = { kind: 'single'; employee: Employee } | { kind: 'bulk'; ids: string[] } | { kind: 'all' }

export function EmployeeListPage() {
  const {
    values: filters,
    setFilters,
    reset: resetFilters,
    activeFilterCount,
    resetCount,
  } = useUrlFilters(EMPLOYEE_FILTER_DEFAULTS)
  const statusFilter: ActiveStatus =
    filters.status === 'inactive' || filters.status === 'all' ? filters.status : 'active'
  const search = filters.q
  const shoeFilter = filters.shoe
  const sortKey = filters.sort
  const sortDirection: SortDirection = filters.dir === 'desc' ? 'desc' : 'asc'
  const setStatusFilter = (value: ActiveStatus) => setFilters({ status: value })
  const setSearch = (value: string) => setFilters({ q: value })
  const setShoeFilter = (value: string) => setFilters({ shoe: value })
  const [searchText, setSearchText] = useDebouncedUrlText(search, setSearch)
  const [pendingDeactivate, setPendingDeactivate] = useState<Employee | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null)
  const [pendingSwap, setPendingSwap] = useState<Employee[] | null>(null)
  const [pendingMerge, setPendingMerge] = useState<Employee[] | null>(null)
  const [mergeTargetId, setMergeTargetId] = useState('')
  const [mergeBusy, setMergeBusy] = useState(false)
  const [mergeError, setMergeError] = useState<string | null>(null)
  const [mergePreviewError, setMergePreviewError] = useState<string | null>(null)
  const [mergeOrders, setMergeOrders] = useState<Order[] | null>(null)
  const { showToast } = useToast()
  const { data: employees, loading } = useEmployees(statusFilter)

  // Dienstschuh entitlement is derived from orders at runtime (nothing stored). Uses ALL articles, including
  // inactive ones, so a since-deactivated shoe article still counts. Orders are capped at FETCH_LIMIT (2000).
  const { data: allOrders } = useOrders({})
  const { data: allArticles } = useArticles('all')
  const shoeMap = useMemo(
    () => buildServiceShoeMap(allOrders, new Set(allArticles.filter((a) => a.isServiceShoe).map((a) => a.id))),
    [allOrders, allArticles],
  )
  const today = todayISO()

  const filtered = employees
    .filter((e) => matchesAllTokens(search, e.firstName, e.lastName, e.personnelNumber))
    .filter((e) => (shoeFilter ? getEntitlementState(shoeMap.get(e.id), today) === shoeFilter : true))
  const sortAccessors: Record<string, (e: Employee) => string | number> = {
    name: (e) => `${e.lastName} ${e.firstName}`,
    personnelNumber: (e) => e.personnelNumber,
    lastShoe: (e) => shoeMap.get(e.id)?.lastOrderDate ?? '',
    nextShoe: (e) => shoeMap.get(e.id)?.nextEligibleDate ?? '',
  }
  const sorted = sortRows(filtered, sortAccessors[sortKey] ?? sortAccessors.name, sortDirection)
  const selection = useRowSelection(sorted)

  function handleSortChange(key: string) {
    const next = nextSort({ key: sortKey, direction: sortDirection }, key)
    setFilters({ sort: next.key, dir: next.direction })
  }

  function openMerge() {
    const selected = filtered.filter((employee) => selection.selectedIds.has(employee.id))
    if (selected.length < 2) return
    setPendingMerge(selected)
    setMergeTargetId(selected[0].id)
    setMergeError(null)
    setMergePreviewError(null)
    setMergeOrders(null)
    void getEmployeeMergeOrders(selected.map((employee) => employee.id))
      .then(setMergeOrders)
      .catch((err) => {
        setMergeOrders([])
        setMergePreviewError(err instanceof Error ? err.message : 'Bestellungen konnten nicht geladen werden.')
      })
  }

  async function confirmMerge() {
    if (!pendingMerge) return
    const target = pendingMerge.find((employee) => employee.id === mergeTargetId)
    if (!target) return
    setMergeBusy(true)
    setMergeError(null)
    try {
      const reassigned = await mergeEmployees(target, pendingMerge.map((employee) => employee.id))
      showToast(`${pendingMerge.length - 1} Duplikat(e) zusammengeführt, ${reassigned} Bestellung(en) übertragen.`, 'success')
      selection.clear()
      setPendingMerge(null)
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : 'Mitarbeiter konnten nicht zusammengeführt werden.')
    } finally {
      setMergeBusy(false)
    }
  }

  const columns: DataTableColumn<Employee>[] = [
    selection.column,
    {
      key: 'name',
      header: 'Name',
      sortable: true,
      render: (e) => (
        <span className="inline-flex items-center gap-1">
          <EditableCell
            value={e.lastName}
            onCommit={(v) => {
              if (v) void updateEmployeeField(e.id, 'lastName', v)
            }}
          />
          <span>,</span>
          <EditableCell
            value={e.firstName}
            onCommit={(v) => {
              if (v) void updateEmployeeField(e.id, 'firstName', v)
            }}
          />
        </span>
      ),
    },
    {
      key: 'personnelNumber',
      header: 'Personalnummer',
      sortable: true,
      render: (e) => (
        <EditableCell value={e.personnelNumber} onCommit={(v) => void updateEmployeeField(e.id, 'personnelNumber', v)} />
      ),
    },
    {
      key: 'lastShoe',
      header: 'Letzte Dienstschuhe',
      sortable: true,
      render: (e) => {
        const entry = shoeMap.get(e.id)
        return entry ? formatDateDe(entry.lastOrderDate) : <span className="text-black/35">–</span>
      },
    },
    {
      key: 'nextShoe',
      header: 'Nächster Anspruch ab',
      sortable: true,
      render: (e) => {
        const entry = shoeMap.get(e.id)
        const state = getEntitlementState(entry, today)
        return (
          <div className="flex items-center gap-2">
            {entry ? <span>{formatDateDe(entry.nextEligibleDate)}</span> : null}
            <ShoeEntitlementBadge state={state} />
          </div>
        )
      },
    },
    { key: 'status', header: 'Status', render: (e) => <ActiveBadge active={e.active} /> },
    {
      key: 'actions',
      header: '',
      render: (e) => (
        <div className="flex gap-4 text-[13px] font-semibold">
          <Link to={`/employees/${e.id}/edit`} className="text-brand hover:underline">
            Bearbeiten
          </Link>
          {e.active ? (
            <button type="button" onClick={() => setPendingDeactivate(e)} className="text-black/45 hover:underline">
              Deaktivieren
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setEmployeeActive(e.id, true)}
              className="text-black/45 hover:underline"
            >
              Reaktivieren
            </button>
          )}
          <button
            type="button"
            onClick={() => setPendingDelete({ kind: 'single', employee: e })}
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
        title="Mitarbeiter"
        subtitle="Stammdaten für die Auswahl im Bestellformular"
        action={
          <>
            <Link
              to="/employees/import"
              className="rounded-lg border border-black/[0.12] px-4 py-2.5 text-[13.5px] font-bold text-gray-900"
            >
              Excel-Import
            </Link>
            <button
              type="button"
              onClick={() => setPendingDelete({ kind: 'all' })}
              className="rounded-lg border border-red-300 px-4 py-2.5 text-[13.5px] font-bold text-red-600"
            >
              Alle löschen
            </button>
            <PrimaryLinkButton to="/employees/new">+ Neuer Mitarbeiter</PrimaryLinkButton>
          </>
        }
      />

      <div className="mb-4.5 flex flex-wrap items-center gap-3">
        <SearchInput value={searchText} onChange={setSearchText} placeholder="Name oder Personalnummer…" />
        <div className="w-44">
          <ActiveStatusFilter value={statusFilter} onChange={setStatusFilter} />
        </div>
        <div className="w-52">
          <FilterSelect label="Dienstschuhe" value={shoeFilter} onChange={setShoeFilter}>
            <option value="">Alle</option>
            <option value="eligible">Anspruch besteht</option>
            <option value="locked">Gesperrt</option>
            <option value="none">Noch nie bestellt</option>
          </FilterSelect>
        </div>
        {selection.selectedCount > 0 && (
          <>
            {selection.selectedCount >= 2 ? (
              <button
                type="button"
                onClick={openMerge}
                className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 text-[13px] font-bold text-gray-900"
              >
                Mitarbeiter zusammenführen
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setPendingSwap(filtered.filter((e) => selection.selectedIds.has(e.id)))}
              className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 text-[13px] font-bold text-gray-900"
            >
              Vor-/Nachname tauschen
            </button>
            <button
              type="button"
              onClick={() => setPendingDelete({ kind: 'bulk', ids: Array.from(selection.selectedIds) })}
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
          rowKey={(e) => e.id}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSortChange={handleSortChange}
          emptyMessage={activeFilterCount > 0 ? 'Keine Mitarbeiter für die aktuellen Filter.' : undefined}
          onRowClick={(e, ev) => selection.toggleRowClick(e.id, ev.shiftKey)}
          isRowSelected={(e) => selection.selectedIds.has(e.id)}
        />
      )}

      <ConfirmDialog
        open={pendingDeactivate !== null}
        title="Mitarbeiter deaktivieren"
        message={
          pendingDeactivate
            ? `"${pendingDeactivate.lastName}, ${pendingDeactivate.firstName}" wird aus der Auswahl im Bestellformular entfernt. Bestehende Bestellungen bleiben erhalten.`
            : ''
        }
        confirmLabel="Deaktivieren"
        onConfirm={() => {
          if (pendingDeactivate) void setEmployeeActive(pendingDeactivate.id, false)
          setPendingDeactivate(null)
        }}
        onCancel={() => setPendingDeactivate(null)}
      />

      <MergeEmployeesDialog
        employees={pendingMerge ?? []}
        targetId={mergeTargetId}
        orders={mergeOrders}
        busy={mergeBusy}
        error={mergeError}
        previewError={mergePreviewError}
        onTargetChange={setMergeTargetId}
        onConfirm={() => void confirmMerge()}
        onCancel={() => {
          if (mergeBusy) return
          setPendingMerge(null)
          setMergeError(null)
          setMergePreviewError(null)
          setMergeOrders(null)
        }}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        title={
          pendingDelete?.kind === 'all'
            ? 'Alle Mitarbeiter löschen'
            : pendingDelete?.kind === 'bulk'
              ? 'Ausgewählte Mitarbeiter löschen'
              : 'Mitarbeiter löschen'
        }
        message={
          pendingDelete?.kind === 'all'
            ? 'Wirklich ALLE Mitarbeiter (aktiv und inaktiv) unwiderruflich löschen? Bestellungen behalten die gespeicherten Mitarbeiterdaten, verweisen aber auf keinen bestehenden Mitarbeiter mehr.'
            : pendingDelete?.kind === 'bulk'
              ? `${pendingDelete.ids.length} ausgewählte Mitarbeiter unwiderruflich löschen? Bestellungen behalten die gespeicherten Mitarbeiterdaten.`
              : pendingDelete?.kind === 'single'
                ? `"${pendingDelete.employee.lastName}, ${pendingDelete.employee.firstName}" unwiderruflich löschen? Bestehende Bestellungen behalten die gespeicherten Mitarbeiterdaten, verweisen aber auf keinen bestehenden Mitarbeiter mehr.`
                : ''
        }
        confirmLabel="Löschen"
        onConfirm={async () => {
          if (!pendingDelete) return
          if (pendingDelete.kind === 'single') await deleteEmployee(pendingDelete.employee.id)
          else if (pendingDelete.kind === 'bulk') {
            await deleteEmployees(pendingDelete.ids)
            selection.clear()
          } else if (pendingDelete.kind === 'all') {
            await deleteAllEmployees()
            selection.clear()
          }
          setPendingDelete(null)
        }}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={pendingSwap !== null}
        title="Vor-/Nachname tauschen"
        message={
          pendingSwap
            ? `Bei ${pendingSwap.length} ausgewählten Mitarbeiter(n) Vor- und Nachname vertauschen?`
            : ''
        }
        confirmLabel="Tauschen"
        onConfirm={async () => {
          if (!pendingSwap) return
          await swapEmployeeNames(pendingSwap)
          selection.clear()
          setPendingSwap(null)
        }}
        onCancel={() => setPendingSwap(null)}
      />
    </div>
  )
}
