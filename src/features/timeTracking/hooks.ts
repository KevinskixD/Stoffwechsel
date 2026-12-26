import { useEffect, useState } from 'react'
import { useFirestoreQuery } from '../../shared/hooks/useFirestoreQuery'
import type { TimeEntry, TimeTrackingSettings } from '../../types/timeTracking'
import { subscribeTimeTrackingSettings, timeEntriesQuery } from './api'

export function useTimeEntries(year: number) {
  return useFirestoreQuery<TimeEntry>(() => timeEntriesQuery(year), [year])
}

export function useTimeTrackingSettings(): { data: TimeTrackingSettings | null; loading: boolean; error: Error | null } {
  const [data, setData] = useState<TimeTrackingSettings | null>(null)
  const [error, setError] = useState<Error | null>(null)

  useEffect(
    () =>
      subscribeTimeTrackingSettings(setData, (err) => {
        console.error('Firestore query failed:', err)
        setError(err)
      }),
    [],
  )

  return { data, loading: data === null && error === null, error }
}
