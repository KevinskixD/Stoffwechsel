import ExcelJS from 'exceljs'
import { downloadBlob } from '../../shared/utils/file'
import { splitEmployeeName } from '../../shared/utils/notificationTemplate'
import type { Order } from '../../types/order'

export interface LabelRow {
  name: string
  article: string
}

function articleText(order: Order): string {
  const size = (order.articleSize ?? '').trim()
  return size && !order.articleName.includes(size) ? `${order.articleName} (${size})` : order.articleName
}

/**
 * One row per physical item (an order with quantity 3 yields 3 identical rows), because every
 * piece gets its own name label and the label printer software prints one label per Excel row.
 * Sorted by person, then article, so a person's labels are printed together.
 * Leihgaben are never part of a delivery.
 */
export function buildLabelRows(orders: Order[]): LabelRow[] {
  const entries: { sortName: string; row: LabelRow; count: number }[] = []
  for (const order of orders) {
    if (order.isLoanIssue) continue
    const { firstName, lastName } = splitEmployeeName(order.employeeName)
    entries.push({
      sortName: order.employeeName,
      row: { name: `${firstName} ${lastName}`.trim(), article: articleText(order) },
      count: Math.max(0, Math.floor(order.quantity)),
    })
  }
  entries.sort(
    (a, b) => a.sortName.localeCompare(b.sortName, 'de') || a.row.article.localeCompare(b.row.article, 'de'),
  )
  return entries.flatMap((entry) => Array.from({ length: entry.count }, () => entry.row))
}

export interface LabelExportResult {
  labelCount: number
  personCount: number
}

/** Builds the label list and triggers the browser download; writes nothing if there is no label. */
export async function exportDeliveredLabelList(orders: Order[]): Promise<LabelExportResult> {
  const rows = buildLabelRows(orders)
  if (rows.length === 0) return { labelCount: 0, personCount: 0 }

  const workbook = new ExcelJS.Workbook()
  const ws = workbook.addWorksheet('Etiketten')
  // The first row holds the field names the label printer software offers when connecting the file.
  ws.columns = [
    { header: 'Name', key: 'name', width: 32 },
    { header: 'Artikel', key: 'article', width: 50 },
  ]
  ws.getRow(1).font = { bold: true }
  ws.views = [{ state: 'frozen', ySplit: 1 }]
  rows.forEach((row) => ws.addRow(row))

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  downloadBlob(blob, `Etiketten-Geliefert-${new Date().toLocaleDateString('sv-SE')}.xlsx`)
  return { labelCount: rows.length, personCount: new Set(rows.map((r) => r.name)).size }
}
