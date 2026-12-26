export const TIME_TRACKING_SETTINGS_DOC_ID = 'default'

export interface TimeTrackingSettings {
  id: string
  /** Minutes credited per order-entry operation; 0 turns automatic tracking off. */
  minutesPerOrder: number
  updatedAt: Date
}

export type TimeEntrySource = 'order' | 'starter_kit' | 'exchange' | 'api' | 'manual'

export const TIME_ENTRY_SOURCE_LABELS: Record<TimeEntrySource, string> = {
  order: 'Bestellung',
  starter_kit: 'Basisausrüstung',
  exchange: 'Umtausch',
  api: 'Bestell-API',
  manual: 'Manuell',
}

export interface TimeEntry {
  id: string
  /** ISO date (YYYY-MM-DD) the work was done; determines month and year of the totals. */
  date: string
  /** Whole minutes, snapshotted at creation so later setting changes don't alter old totals. */
  minutes: number
  source: TimeEntrySource
  description: string
  /** Orders covered by this entry; empty for manual entries. Used to avoid counting an order twice. */
  orderIds: string[]
  createdAt: Date
  updatedAt: Date
}
