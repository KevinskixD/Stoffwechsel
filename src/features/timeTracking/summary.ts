import { TIME_ENTRY_SOURCE_LABELS, type TimeEntry, type TimeEntrySource } from '../../types/timeTracking'

export const MAX_MINUTES = 1440

export const MONTH_LABELS = [
  'Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
] as const

export interface MonthSummary {
  /** 1-12 */
  month: number
  label: string
  /** Operations that actually count, i.e. entries with more than 0 minutes. */
  count: number
  minutes: number
  entries: TimeEntry[]
}

export function summarizeByMonth(entries: TimeEntry[]): MonthSummary[] {
  return MONTH_LABELS.map((label, index) => {
    const month = index + 1
    const inMonth = entries.filter((e) => Number(e.date.slice(5, 7)) === month)
    return {
      month,
      label,
      count: inMonth.filter((e) => e.minutes > 0).length,
      minutes: inMonth.reduce((sum, e) => sum + e.minutes, 0),
      entries: inMonth,
    }
  })
}

/** Whole minutes as `h:mm` - no rounding, so month totals always add up to the year total. */
export function formatHours(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

export function isValidMinutes(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_MINUTES
}

/** Never includes employee names - the hour list is handed to third parties. */
export function describeOrderEntry(source: TimeEntrySource, articleNames: string[]): string {
  if (source === 'starter_kit') return `${TIME_ENTRY_SOURCE_LABELS[source]} (${articleNames.length} Artikel)`
  return `${TIME_ENTRY_SOURCE_LABELS[source]}: ${articleNames[0] ?? ''}`
}
