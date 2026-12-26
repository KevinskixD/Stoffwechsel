/** Converts a `YYYY-MM-DD` order date string to German `dd.mm.yyyy` display format. */
export function formatDateDe(isoDate: string): string {
  const [year, month, day] = isoDate.split('-')
  if (!year || !month || !day) return isoDate
  return `${day}.${month}.${year}`
}

/** Today as a `YYYY-MM-DD` string, suitable as a default value for `<input type="date">`. */
export function todayISO(): string {
  return toISODate(new Date())
}

/** Local calendar date of a JS Date as `YYYY-MM-DD`. */
export function toISODate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/**
 * Adds whole years to a `YYYY-MM-DD` string. Feb 29 clamps to Feb 28 in non-leap target years
 * (rather than rolling over to Mar 1). Returns the input unchanged if it isn't a valid ISO date.
 */
export function addYearsISO(isoDate: string, years: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  const year = Number(match[1]) + years
  const month = match[2]
  let day = Number(match[3])
  if (month === '02' && day === 29) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    if (!isLeap) day = 28
  }
  return `${String(year).padStart(4, '0')}-${month}-${String(day).padStart(2, '0')}`
}

/** Formats a JS Date as German `dd.mm.yyyy, HH:MM` — used for log/history timestamps. */
export function formatDateTimeDe(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${day}.${month}.${date.getFullYear()}, ${hours}:${minutes}`
}

/** Adds (or subtracts) whole days to a `YYYY-MM-DD` string, using local calendar arithmetic. */
export function addDaysISO(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
