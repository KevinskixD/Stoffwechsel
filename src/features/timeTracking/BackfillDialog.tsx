import { useEffect, useState } from 'react'
import { ConfirmDialog } from '../../shared/components/ConfirmDialog'
import { useToast } from '../../shared/components/ToastProvider'
import { commitBackfill, loadBackfillPlan } from './backfill'
import type { BackfillPlan } from './backfillPlan'
import { formatHours } from './summary'

interface BackfillDialogProps {
  year: number
  minutesPerOrder: number
  onClose: () => void
}

/** Mounted only while open, so every opening reads the current data again. */
export function BackfillDialog({ year, minutesPerOrder, onClose }: BackfillDialogProps) {
  const [plan, setPlan] = useState<BackfillPlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [includeUntracked, setIncludeUntracked] = useState(false)
  const [busy, setBusy] = useState(false)
  const { showToast } = useToast()

  useEffect(() => {
    loadBackfillPlan(year)
      .then(setPlan)
      .catch(() => setError('Bestellungen konnten nicht geladen werden.'))
  }, [year])

  const entries = plan ? [...plan.tracked, ...(includeUntracked ? plan.untracked : [])] : []

  async function handleConfirm() {
    if (busy || entries.length === 0 || minutesPerOrder === 0) return
    setBusy(true)
    try {
      await commitBackfill(entries, minutesPerOrder)
      showToast(`${entries.length} Vorgänge übernommen.`, 'success')
      onClose()
    } catch {
      setError('Übernahme fehlgeschlagen. Ein erneuter Versuch zählt nichts doppelt.')
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog
      open
      title={`Bestellungen ${year} übernehmen`}
      message="Legt Zeiteinträge für Bestellungen an, die noch nicht gezählt sind. Leihgaben zählen nicht."
      confirmLabel={busy ? 'Wird übernommen…' : 'Übernehmen'}
      onConfirm={() => void handleConfirm()}
      onCancel={() => {
        if (!busy) onClose()
      }}
    >
      <div className="mt-3 space-y-2 text-[13px] text-gray-900">
        {error ? <p className="text-red-600">{error}</p> : null}
        {!plan && !error ? <p className="text-black/45">Bestellungen werden geprüft…</p> : null}
        {plan && minutesPerOrder === 0 ? (
          <p className="text-red-600">Zuerst in den Einstellungen die Minuten pro Vorgang festlegen.</p>
        ) : null}
        {plan ? (
          <>
            {plan.untracked.length > 0 ? (
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={includeUntracked}
                  onChange={(e) => setIncludeUntracked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-brand"
                />
                <span>
                  Auch {plan.untracked.length} Bestellungen ohne Verlaufseintrag (z. B. Excel-Import) nach
                  Bestelldatum zählen
                </span>
              </label>
            ) : null}
            <p className="font-semibold">
              {entries.length} Vorgänge × {minutesPerOrder} Min. = {formatHours(entries.length * minutesPerOrder)} Stunden
            </p>
          </>
        ) : null}
      </div>
    </ConfirmDialog>
  )
}
