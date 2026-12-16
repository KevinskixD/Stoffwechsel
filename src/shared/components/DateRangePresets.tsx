import { addDaysISO, todayISO } from '../utils/date'

interface DateRangePresetsProps {
  from: string
  to: string
  onChange: (from: string, to: string) => void
}

const presetClass = 'text-[13px] font-semibold text-brand hover:underline'

/** Quick ranges next to a Von/Bis pair, plus a warning when "Von" lies after "Bis" (which can only yield nothing). */
export function DateRangePresets({ from, to, onChange }: DateRangePresetsProps) {
  const today = todayISO()
  const year = Number(today.slice(0, 4))
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="text-xs font-semibold text-black/45">Zeitraum:</span>
      <button type="button" className={presetClass} onClick={() => onChange(addDaysISO(today, -30), '')}>
        Letzte 30 Tage
      </button>
      <button type="button" className={presetClass} onClick={() => onChange(`${year}-01-01`, '')}>
        Dieses Jahr
      </button>
      <button type="button" className={presetClass} onClick={() => onChange(`${year - 1}-01-01`, `${year - 1}-12-31`)}>
        Letztes Jahr
      </button>
      {from || to ? (
        <button type="button" className="text-[13px] font-semibold text-black/45 hover:underline" onClick={() => onChange('', '')}>
          Alle
        </button>
      ) : null}
      {from && to && from > to ? (
        <span role="alert" className="text-xs font-semibold text-red-600">
          „Von“ liegt nach „Bis“ – es gibt keine Treffer.
        </span>
      ) : null}
    </div>
  )
}
