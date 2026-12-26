import { toISODate } from '../../shared/utils/date'
import type { TimeEntrySource } from '../../types/timeTracking'
import { describeOrderEntry } from './summary'

/** Orders of one starter-kit submit are created one after another, only moments apart. */
const SAME_OPERATION_GAP_MS = 10_000

export interface BackfillOrder {
  id: string
  employeeId: string
  articleName: string
  orderDate: string
  isLoanIssue: boolean
  exchangedFromOrderId: string
  createdAt: Date | null
}

export interface PlannedEntry {
  date: string
  source: Exclude<TimeEntrySource, 'manual'>
  description: string
  orderIds: string[]
}

export interface BackfillPlan {
  /** Operations whose creation is documented in the order history. */
  tracked: PlannedEntry[]
  /** Orders without a history entry (e.g. Excel imports), dated by their order date. */
  untracked: PlannedEntry[]
}

function entry(source: PlannedEntry['source'], date: string, orders: BackfillOrder[]): PlannedEntry {
  return {
    date,
    source,
    description: describeOrderEntry(source, orders.map((o) => o.articleName)),
    orderIds: orders.map((o) => o.id),
  }
}

export function planBackfill(
  orders: BackfillOrder[],
  /** IDs of orders whose creation appears in the order history. */
  createdOrderIds: Set<string>,
  /** IDs of orders already covered by an existing time entry. */
  coveredOrderIds: Set<string>,
  year: number,
): BackfillPlan {
  const tracked: PlannedEntry[] = []
  const untracked: PlannedEntry[] = []
  const manual: (BackfillOrder & { createdAt: Date })[] = []

  for (const order of orders) {
    if (order.isLoanIssue || coveredOrderIds.has(order.id)) continue
    const createdAt = order.createdAt
    const documented = createdOrderIds.has(order.id) || Boolean(order.exchangedFromOrderId)
    if (!documented || !createdAt) {
      untracked.push(entry('order', order.orderDate, [order]))
    } else if (order.id.startsWith('api_')) {
      tracked.push(entry('api', toISODate(createdAt), [order]))
    } else if (order.exchangedFromOrderId) {
      tracked.push(entry('exchange', toISODate(createdAt), [order]))
    } else {
      manual.push({ ...order, createdAt })
    }
  }

  manual.sort((a, b) => a.employeeId.localeCompare(b.employeeId) || a.createdAt.getTime() - b.createdAt.getTime())
  let group: typeof manual = []
  const flush = () => {
    if (group.length === 0) return
    tracked.push(entry(group.length > 1 ? 'starter_kit' : 'order', toISODate(group[0].createdAt), group))
    group = []
  }
  for (const order of manual) {
    const previous = group[group.length - 1]
    if (
      previous &&
      (previous.employeeId !== order.employeeId ||
        order.createdAt.getTime() - previous.createdAt.getTime() > SAME_OPERATION_GAP_MS)
    ) {
      flush()
    }
    group.push(order)
  }
  flush()

  const inYear = (e: PlannedEntry) => e.date.startsWith(`${year}-`)
  return { tracked: tracked.filter(inYear), untracked: untracked.filter(inYear) }
}
