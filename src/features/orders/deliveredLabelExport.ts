import ExcelJS from 'exceljs'
import { downloadBlob } from '../../shared/utils/file'
import { splitEmployeeName } from '../../shared/utils/notificationTemplate'
import type { Order } from '../../types/order'

export interface LabelRow {
  name: string
  articles: string
  itemCount: number
}

function articleText(order: Order): string {
  const size = (order.articleSize ?? '').trim()
  const label = size && !order.articleName.includes(size) ? `${order.articleName} (${size})` : order.articleName
  return `${order.quantity}× ${label}`
}

/**
 * One row per person (not per order), so the label printer software — which prints one label per
 * Excel row — produces exactly one name label per person. Leihgaben are never part of a delivery.
 * Orders are grouped by employeeId; employeeName is only the fallback for a missing id.
 */
export function buildLabelRows(orders: Order[]): LabelRow[] {
  const byPerson = new Map<string, { displayName: string; sortName: string; orders: Order[] }>()
  for (const order of orders) {
    if (order.isLoanIssue) continue
    const key = order.employeeId || order.employeeName
    const existing = byPerson.get(key)
    if (existing) {
      existing.orders.push(order)
      continue
    }
    const { firstName, lastName } = splitEmployeeName(order.employeeName)
    byPerson.set(key, {
      displayName: `${firstName} ${lastName}`.trim(),
      sortName: order.employeeName,
      orders: [order],
    })
  }
  return Array.from(byPerson.values())
    .sort((a, b) => a.sortName.localeCompare(b.sortName, 'de'))
    .map((person) => ({
      name: person.displayName,
      articles: person.orders.map(articleText).join(', '),
      itemCount: person.orders.reduce((sum, o) => sum + o.quantity, 0),
    }))
}

/** Builds the label list and triggers the browser download; returns how many rows (= people) were written. */
export async function exportDeliveredLabelList(orders: Order[]): Promise<number> {
  const rows = buildLabelRows(orders)
  if (rows.length === 0) return 0

  const workbook = new ExcelJS.Workbook()
  const ws = workbook.addWorksheet('Etiketten')
  // The first row holds the field names the label printer software offers when connecting the file.
  ws.columns = [
    { header: 'Name', key: 'name', width: 32 },
    { header: 'Artikel', key: 'articles', width: 70 },
    { header: 'Anzahl', key: 'itemCount', width: 10 },
  ]
  ws.getRow(1).font = { bold: true }
  ws.views = [{ state: 'frozen', ySplit: 1 }]
  rows.forEach((row) => ws.addRow(row))

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  downloadBlob(blob, `Etiketten-Geliefert-${new Date().toLocaleDateString('sv-SE')}.xlsx`)
  return rows.length
}
