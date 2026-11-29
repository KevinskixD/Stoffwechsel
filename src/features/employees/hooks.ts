import { useFirestoreQuery } from '../../shared/hooks/useFirestoreQuery'
import type { Employee } from '../../types/employee'
import type { ActiveStatus } from '../../shared/utils/activeStatus'
import { employeesQuery } from './api'

export function useEmployees(status: boolean | ActiveStatus) {
  return useFirestoreQuery<Employee>(() => employeesQuery(status), [status])
}
