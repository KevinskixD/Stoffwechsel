import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'
import { db } from '../../firebase/config'
import { createConverter } from '../../firebase/converters'
import { todayISO } from '../../shared/utils/date'
import {
  TIME_TRACKING_SETTINGS_DOC_ID,
  type TimeEntry,
  type TimeEntrySource,
  type TimeTrackingSettings,
} from '../../types/timeTracking'
import { describeOrderEntry, isValidMinutes } from './summary'

const timeEntryConverter = createConverter<TimeEntry>()
const timeEntriesCollection = collection(db, 'timeEntries')
const settingsRef = () => doc(db, 'timeTrackingSettings', TIME_TRACKING_SETTINGS_DOC_ID)

/** Fixed ID per first order, so a retry or double submit can never count an order twice. */
export const orderTimeEntryId = (firstOrderId: string) => `order_${firstOrderId}`

function settingsFrom(data: Record<string, unknown> | undefined): TimeTrackingSettings {
  const minutes = Number(data?.minutesPerOrder ?? 0)
  return {
    id: TIME_TRACKING_SETTINGS_DOC_ID,
    minutesPerOrder: isValidMinutes(minutes) ? minutes : 0,
    updatedAt: new Date(),
  }
}

export function subscribeTimeTrackingSettings(
  onChange: (settings: TimeTrackingSettings) => void,
  onError: (error: Error) => void,
): () => void {
  return onSnapshot(settingsRef(), (snap) => onChange(settingsFrom(snap.data())), onError)
}

export async function getTimeTrackingSettings(): Promise<TimeTrackingSettings> {
  return settingsFrom((await getDoc(settingsRef())).data())
}

export async function saveTimeTrackingSettings(minutesPerOrder: number): Promise<void> {
  await setDoc(settingsRef(), { minutesPerOrder, updatedAt: serverTimestamp() }, { merge: true })
}

export function timeEntriesQuery(year: number) {
  return query(
    timeEntriesCollection.withConverter(timeEntryConverter),
    where('date', '>=', `${year}-01-01`),
    where('date', '<=', `${year}-12-31`),
    orderBy('date'),
  )
}

/**
 * Credits one operation for the just-created order(s). Returns false instead of throwing: the
 * orders are already saved at this point, and an error would invite the user to submit them again.
 * Missing entries can be added later via the backfill.
 */
export async function recordOrderTime(
  orders: { id: string; articleName: string }[],
  source: Exclude<TimeEntrySource, 'manual' | 'api'>,
): Promise<boolean> {
  if (orders.length === 0) return true
  try {
    const { minutesPerOrder } = await getTimeTrackingSettings()
    if (minutesPerOrder === 0) return true
    await setDoc(doc(db, 'timeEntries', orderTimeEntryId(orders[0].id)), {
      date: todayISO(),
      minutes: minutesPerOrder,
      source,
      description: describeOrderEntry(source, orders.map((o) => o.articleName)),
      orderIds: orders.map((o) => o.id),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
    return true
  } catch (error) {
    console.error('Time tracking failed:', error)
    return false
  }
}

export const TIME_TRACKING_FAILED_MESSAGE =
  'Bestellung gespeichert, aber die Zeit wurde nicht erfasst. Unter Zeiterfassung → „Bestellungen übernehmen“ nachholen.'

export async function createManualTimeEntry(input: {
  date: string
  minutes: number
  description: string
}): Promise<void> {
  await addDoc(timeEntriesCollection, {
    ...input,
    source: 'manual',
    orderIds: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
}

export async function updateTimeEntryMinutes(id: string, minutes: number): Promise<void> {
  await updateDoc(doc(db, 'timeEntries', id), { minutes, updatedAt: serverTimestamp() })
}

export async function deleteTimeEntry(id: string): Promise<void> {
  await deleteDoc(doc(db, 'timeEntries', id))
}
