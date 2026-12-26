import { useEffect, useState, type FormEvent } from 'react'
import { FormField, formInputClass } from '../../shared/components/FormField'
import { PageHeader } from '../../shared/components/PageHeader'
import { useToast } from '../../shared/components/ToastProvider'
import { saveTimeTrackingSettings } from './api'
import { useTimeTrackingSettings } from './hooks'
import { isValidMinutes, MAX_MINUTES } from './summary'

export function TimeTrackingSettingsPage() {
  const { data: settings, loading, error: loadError } = useTimeTrackingSettings()
  const [value, setValue] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { showToast } = useToast()

  useEffect(() => {
    if (settings && value === null) setValue(String(settings.minutesPerOrder))
  }, [settings, value])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const minutes = Number(value)
    if (value === null || value.trim() === '' || !isValidMinutes(minutes)) {
      setError(`Bitte eine ganze Zahl von 0 bis ${MAX_MINUTES} eingeben.`)
      return
    }
    setError(null)
    try {
      await saveTimeTrackingSettings(minutes)
      showToast('Gespeichert.', 'success')
    } catch {
      showToast('Speichern fehlgeschlagen.', 'error')
    }
  }

  if (loading) return <p className="p-6 text-gray-400">Lädt…</p>

  return (
    <div className="px-4 pt-[4.5rem] pb-10 lg:px-11 lg:pt-9 lg:pb-15">
      <PageHeader title="Zeiterfassung" subtitle="Fixer Zeitwert für das Erfassen einer Bestellung" />

      {loadError ? (
        <p className="text-[13px] text-red-600">Die Einstellung konnte nicht geladen werden.</p>
      ) : (
        <form onSubmit={handleSubmit} className="max-w-[420px] space-y-3.5">
          <FormField label="Minuten pro Erfassungsvorgang">
            <input
              type="number"
              min={0}
              max={MAX_MINUTES}
              step={1}
              value={value ?? ''}
              onChange={(e) => setValue(e.target.value)}
              className={formInputClass}
            />
          </FormField>
          <p className="text-[12.5px] text-black/45">
            Gilt für neu erfasste Vorgänge; eine Basisausrüstung zählt einmal. Bereits erfasste Zeiten bleiben
            unverändert. 0 schaltet die automatische Erfassung aus.
          </p>
          {error ? <p className="text-[13px] text-red-600">{error}</p> : null}
          <button
            type="submit"
            className="rounded-lg bg-brand px-4.5 py-2.5 text-[13.5px] font-bold text-white hover:bg-brand-dark"
          >
            Speichern
          </button>
        </form>
      )}
    </div>
  )
}
