import type { ActiveStatus } from '../utils/activeStatus'
import { FilterSelect } from './FilterSelect'

interface ActiveStatusFilterProps {
  value: ActiveStatus
  onChange: (value: ActiveStatus) => void
}

export function ActiveStatusFilter({ value, onChange }: ActiveStatusFilterProps) {
  return (
    <FilterSelect label="Status" value={value} onChange={(v) => onChange(v as ActiveStatus)}>
      <option value="active">Aktiv</option>
      <option value="inactive">Inaktiv</option>
      <option value="all">Alle</option>
    </FilterSelect>
  )
}
