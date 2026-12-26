import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ConfirmDialog } from '../../shared/components/ConfirmDialog'
import { DataTable, type DataTableColumn } from '../../shared/components/DataTable'
import { EditableCell } from '../../shared/components/EditableCell'
import { FormField, formInputClass } from '../../shared/components/FormField'
import { PageHeader } from '../../shared/components/PageHeader'
import { useToast } from '../../shared/components/ToastProvider'
import { formatDateDe, todayISO } from '../../shared/utils/date'
import { TIME_ENTRY_SOURCE_LABELS, type TimeEntry } from '../../types/timeTracking'
import { createManualTimeEntry, deleteTimeEntry, updateTimeEntryMinutes } from './api'
import { BackfillDialog } from './BackfillDialog'
import { exportHourList } from './exportHours'
import { useTimeEntries, useTimeTrackingSettings } from './hooks'
import { formatHours, isValidMinutes, MAX_MINUTES, summarizeByMonth, type MonthSummary } from './summary'

const YEARS_BACK = 4

const secondaryButtonClass =
  'rounded-lg border border-black/[0.12] bg-surface px-4.5 py-2.5 text-[13.5px] font-bold text-gray-900 hover:bg-brand-tint disabled:opacity-50'

export function TimeTrackingPage() {
  const currentYear = Number(todayISO().slice(0, 4))
  const minDate = `${currentYear - YEARS_BACK}-01-01`
  const [year, setYear] = useState(currentYear)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [date, setDate] = useState(todayISO())
  const [minutes, setMinutes] = useState('')
  const [description, setDescription] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [backfillOpen, setBackfillOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<TimeEntry | null>(null)
  const { data: entries, loading, error } = useTimeEntries(year)
  const { data: settings, error: settingsError } = useTimeTrackingSettings()
  const { showToast } = useToast()

  const months = summarizeByMonth(entries)
  const totalMinutes = months.reduce((sum, m) => sum + m.minutes, 0)
  const totalCount = months.reduce((sum, m) => sum + m.count, 0)
  const toggle = (month: number) => setExpanded((open) => (open === String(month) ? null : String(month)))

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const value = Number(minutes)
    if (!date || date < minDate || date > todayISO()) {
      setFormError(`Bitte ein Datum zwischen ${formatDateDe(minDate)} und heute wählen.`)
      return
    }
    if (!isValidMinutes(value) || value === 0) {
      setFormError(`Minuten müssen eine ganze Zahl von 1 bis ${MAX_MINUTES} sein.`)
      return
    }
    if (!description.trim()) {
      setFormError('Bitte die Tätigkeit angeben.')
      return
    }
    setFormError(null)
    setSaving(true)
    try {
      await createManualTimeEntry({ date, minutes: value, description: description.trim() })
      setMinutes('')
      setDescription('')
      setYear(Number(date.slice(0, 4)))
      showToast('Zeit erfasst.', 'success')
    } catch {
      showToast('Speichern fehlgeschlagen.', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function commitMinutes(entry: TimeEntry, raw: string) {
    const value = Number(raw)
    if (raw.trim() === '' || !isValidMinutes(value)) {
      showToast(`Minuten müssen eine ganze Zahl von 0 bis ${MAX_MINUTES} sein.`, 'error')
      return
    }
    try {
      await updateTimeEntryMinutes(entry.id, value)
    } catch {
      showToast('Speichern fehlgeschlagen.', 'error')
    }
  }

  async function handleDelete(entry: TimeEntry) {
    try {
      await deleteTimeEntry(entry.id)
    } catch {
      showToast('Löschen fehlgeschlagen.', 'error')
    }
  }

  async function handleExport() {
    try {
      await exportHourList(year, entries)
    } catch {
      showToast('Export fehlgeschlagen.', 'error')
    }
  }

  const columns: DataTableColumn<MonthSummary>[] = [
    {
      key: 'month',
      header: 'Monat',
      render: (m) => (
        <button
          type="button"
          onClick={() => toggle(m.month)}
          aria-expanded={expanded === String(m.month)}
          className="font-semibold hover:text-brand"
        >
          {expanded === String(m.month) ? '▾' : '▸'} {m.label}
        </button>
      ),
    },
    { key: 'count', header: 'Vorgänge', align: 'right', render: (m) => m.count },
    { key: 'minutes', header: 'Stunden', align: 'right', render: (m) => formatHours(m.minutes) },
  ]

  return (
    <div className="px-4 pt-[4.5rem] pb-10 lg:px-11 lg:pt-9 lg:pb-15">
      <PageHeader title="Zeiterfassung" subtitle="Geleistete Stunden pro Monat und Jahr" />

      {settings?.minutesPerOrder === 0 ? (
        <p className="mb-4 rounded-lg border border-black/[0.12] bg-surface px-4 py-3 text-[13.5px] text-gray-900">
          Die automatische Erfassung ist ausgeschaltet.{' '}
          <Link to="/settings/time-tracking" className="font-bold text-brand">
            Minuten pro Vorgang festlegen
          </Link>
        </p>
      ) : null}

      <div className="mb-4.5 flex flex-wrap items-end gap-3">
        <div className="w-32">
          <FormField label="Jahr">
            <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={formInputClass}>
              {Array.from({ length: YEARS_BACK + 1 }, (_, i) => currentYear - i).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </FormField>
        </div>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={loading || Boolean(error)}
          className={secondaryButtonClass}
        >
          Stundenliste exportieren
        </button>
        <button type="button" onClick={() => setBackfillOpen(true)} disabled={!settings} className={secondaryButtonClass}>
          Bestellungen übernehmen
        </button>
      </div>

      {settingsError ? (
        <p className="mb-4 text-[13px] text-red-600">
          Die Einstellung konnte nicht geladen werden; „Bestellungen übernehmen“ ist deshalb gesperrt.
        </p>
      ) : null}

      {loading ? (
        <p className="text-gray-400">Lädt…</p>
      ) : error ? (
        <p className="text-[13px] text-red-600">Die Zeiteinträge konnten nicht geladen werden.</p>
      ) : (
        <>
          <p className="mb-3 text-[15px] font-extrabold text-gray-900">
            Jahressumme {year}: {formatHours(totalMinutes)} Stunden
            <span className="ml-2 text-[13px] font-semibold text-black/45">{totalCount} Vorgänge</span>
          </p>
          <DataTable
            columns={columns}
            rows={months}
            rowKey={(m) => String(m.month)}
            onRowClick={(m) => toggle(m.month)}
            expandedRowId={expanded}
            renderExpandedRow={(m) =>
              m.entries.length === 0 ? (
                <p className="text-[13px] text-black/45">Keine Einträge.</p>
              ) : (
                <ul className="divide-y divide-black/[0.06] text-[13px] text-gray-900">
                  {m.entries.map((e) => (
                    <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                      <span className="w-20 text-black/55">{formatDateDe(e.date)}</span>
                      <span className="min-w-0 flex-1">
                        {e.source === 'manual' ? `${TIME_ENTRY_SOURCE_LABELS.manual}: ${e.description}` : e.description}
                      </span>
                      <span className="w-20 text-right">
                        <EditableCell
                          type="number"
                          min={0}
                          step={1}
                          value={String(e.minutes)}
                          display={`${e.minutes} Min.`}
                          onCommit={(v) => commitMinutes(e, v)}
                        />
                      </span>
                      <span className="w-16 text-right">
                        {e.source === 'manual' ? (
                          <button type="button" onClick={() => setPendingDelete(e)} className="font-bold text-red-600">
                            Löschen
                          </button>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )
            }
          />
        </>
      )}

      <form onSubmit={handleSubmit} className="mt-6 max-w-[640px] rounded-xl border border-black/[0.08] bg-surface p-5">
        <h2 className="mb-3 text-[15px] font-extrabold text-gray-900">Andere Tätigkeit eintragen</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Datum">
            <input
              type="date"
              min={minDate}
              max={todayISO()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={formInputClass}
            />
          </FormField>
          <FormField label="Minuten">
            <input
              type="number"
              min={1}
              max={MAX_MINUTES}
              step={1}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              className={formInputClass}
            />
          </FormField>
        </div>
        <div className="mt-3">
          <FormField label="Tätigkeit">
            <input
              type="text"
              maxLength={200}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="z. B. Inventur im Lager"
              className={formInputClass}
            />
          </FormField>
        </div>
        {formError ? <p className="mt-2.5 text-[13px] text-red-600">{formError}</p> : null}
        <button
          type="submit"
          disabled={saving}
          className="mt-3.5 rounded-lg bg-brand px-4.5 py-2.5 text-[13.5px] font-bold text-white hover:bg-brand-dark disabled:opacity-50"
        >
          Eintragen
        </button>
      </form>

      {backfillOpen && settings ? (
        <BackfillDialog year={year} minutesPerOrder={settings.minutesPerOrder} onClose={() => setBackfillOpen(false)} />
      ) : null}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Eintrag löschen?"
        message={pendingDelete ? `${formatDateDe(pendingDelete.date)}: ${pendingDelete.description}` : ''}
        confirmLabel="Löschen"
        onConfirm={() => {
          if (pendingDelete) void handleDelete(pendingDelete)
          setPendingDelete(null)
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}
