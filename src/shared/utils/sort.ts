export type SortDirection = 'asc' | 'desc'

/**
 * Stable sort by an accessor. Strings compare German-aware and number-aware ("M" < "L" is not
 * attempted, but "9" < "10"); empty values ('' / null / undefined) always sort last, in both
 * directions, so columns like size or pickup location don't bury real values.
 */
export function sortRows<T>(
  rows: T[],
  accessor: (row: T) => string | number | null | undefined,
  direction: SortDirection,
): T[] {
  const factor = direction === 'asc' ? 1 : -1
  const isEmpty = (v: string | number | null | undefined) => v === '' || v === null || v === undefined
  return rows
    .map((row, index) => ({ row, index, value: accessor(row) }))
    .sort((a, b) => {
      const aEmpty = isEmpty(a.value)
      const bEmpty = isEmpty(b.value)
      if (aEmpty || bEmpty) return aEmpty === bEmpty ? a.index - b.index : aEmpty ? 1 : -1
      const result =
        typeof a.value === 'number' && typeof b.value === 'number'
          ? a.value - b.value
          : String(a.value).localeCompare(String(b.value), 'de', { numeric: true, sensitivity: 'base' })
      return result === 0 ? a.index - b.index : result * factor
    })
    .map((entry) => entry.row)
}

/** Next sort state when a column header is clicked: same column flips direction, new column starts ascending. */
export function nextSort(
  current: { key: string; direction: SortDirection },
  clickedKey: string,
): { key: string; direction: SortDirection } {
  if (current.key === clickedKey) return { key: clickedKey, direction: current.direction === 'asc' ? 'desc' : 'asc' }
  return { key: clickedKey, direction: 'asc' }
}
