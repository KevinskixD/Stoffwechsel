export type ActiveStatus = 'active' | 'inactive' | 'all'

/** Maps the legacy `includeInactive` boolean used by some callers onto the three-way status. */
export function toActiveStatus(value: boolean | ActiveStatus): ActiveStatus {
  if (typeof value === 'boolean') return value ? 'all' : 'active'
  return value
}
