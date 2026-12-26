import ExcelJS from 'exceljs'
import { formatDateDe } from '../../shared/utils/date'
import { downloadBlob } from '../../shared/utils/file'
import { TIME_ENTRY_SOURCE_LABELS, type TimeEntry } from '../../types/timeTracking'
import { summarizeByMonth } from './summary'

const HOURS_FORMAT = '[h]:mm'
const MINUTES_PER_DAY = 24 * 60

/** Excel stores durations as fractions of a day, so the hour cells stay summable. */
const asDuration = (minutes: number) => minutes / MINUTES_PER_DAY

export async function exportHourList(year: number, entries: TimeEntry[]): Promise<void> {
  const workbook = new ExcelJS.Workbook()
  const months = summarizeByMonth(entries)

  const overview = workbook.addWorksheet('Monatsübersicht')
  overview.columns = [
    { header: `Monat ${year}`, key: 'month', width: 22 },
    { header: 'Vorgänge', key: 'count', width: 14 },
    { header: 'Stunden', key: 'hours', width: 14, style: { numFmt: HOURS_FORMAT } },
  ]
  overview.getRow(1).font = { bold: true }
  for (const m of months) overview.addRow({ month: m.label, count: m.count, hours: asDuration(m.minutes) })
  const total = overview.addRow({
    month: 'Jahressumme',
    count: months.reduce((sum, m) => sum + m.count, 0),
    hours: asDuration(months.reduce((sum, m) => sum + m.minutes, 0)),
  })
  total.font = { bold: true }

  const details = workbook.addWorksheet('Einzelnachweis')
  details.columns = [
    { header: 'Datum', key: 'date', width: 14 },
    { header: 'Art', key: 'source', width: 20 },
    { header: 'Tätigkeit', key: 'description', width: 60 },
    { header: 'Stunden', key: 'hours', width: 12, style: { numFmt: HOURS_FORMAT } },
  ]
  details.getRow(1).font = { bold: true }
  details.views = [{ state: 'frozen', ySplit: 1 }]
  for (const e of entries.filter((e) => e.minutes > 0)) {
    details.addRow({
      date: formatDateDe(e.date),
      source: TIME_ENTRY_SOURCE_LABELS[e.source],
      description: e.description,
      hours: asDuration(e.minutes),
    })
  }

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  downloadBlob(blob, `Stundenliste-Bekleidungsreferat-${year}.xlsx`)
}
