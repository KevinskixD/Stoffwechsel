import { addYearsISO } from '../../shared/utils/date'
import type { Order } from '../../types/order'

/** Years between two Dienstschuh orders an employee is entitled to. */
export const SERVICE_SHOE_INTERVAL_YEARS = 4

export type ShoeEntitlementState = 'none' | 'eligible' | 'locked'

export interface ShoeEntitlement {
  /** `YYYY-MM-DD` of the most recent Dienstschuh order. */
  lastOrderDate: string
  /** `YYYY-MM-DD`: lastOrderDate + 4 years. */
  nextEligibleDate: string
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Derives each employee's Dienstschuh entitlement from their orders at runtime (nothing is stored,
 * so deleting/editing/merging/importing orders can never leave a stale value behind).
 * Exchange orders (`exchangedFromOrderId` set) are skipped: an exchange is not a new entitlement.
 */
export function buildServiceShoeMap(orders: Order[], shoeArticleIds: Set<string>): Map<string, ShoeEntitlement> {
  const lastByEmployee = new Map<string, string>()
  for (const order of orders) {
    if (!order.employeeId || !shoeArticleIds.has(order.articleId)) continue
    if (order.exchangedFromOrderId) continue
    if (!ISO_DATE.test(order.orderDate)) continue
    const current = lastByEmployee.get(order.employeeId)
    if (!current || order.orderDate > current) lastByEmployee.set(order.employeeId, order.orderDate)
  }
  const result = new Map<string, ShoeEntitlement>()
  for (const [employeeId, lastOrderDate] of lastByEmployee) {
    result.set(employeeId, {
      lastOrderDate,
      nextEligibleDate: addYearsISO(lastOrderDate, SERVICE_SHOE_INTERVAL_YEARS),
    })
  }
  return result
}

/** `todayISO` is `YYYY-MM-DD`; lexicographic comparison is correct for that format. */
export function getEntitlementState(entry: ShoeEntitlement | undefined, todayISO: string): ShoeEntitlementState {
  if (!entry) return 'none'
  return entry.nextEligibleDate <= todayISO ? 'eligible' : 'locked'
}
