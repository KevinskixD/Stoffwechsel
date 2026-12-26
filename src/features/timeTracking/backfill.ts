import { collection, doc, getDocs, serverTimestamp, Timestamp, writeBatch } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { orderTimeEntryId } from './api'
import { planBackfill, type BackfillOrder, type BackfillPlan, type PlannedEntry } from './backfillPlan'

const BATCH_SIZE = 500

/** Reads everything without a query limit - a truncated read would silently miss or double hours. */
export async function loadBackfillPlan(year: number): Promise<BackfillPlan> {
  const [ordersSnap, historySnap, entriesSnap] = await Promise.all([
    getDocs(collection(db, 'orders')),
    getDocs(collection(db, 'orderHistory')),
    getDocs(collection(db, 'timeEntries')),
  ])

  const orders: BackfillOrder[] = ordersSnap.docs.map((snap) => {
    const data = snap.data()
    return {
      id: snap.id,
      employeeId: data.employeeId ?? '',
      articleName: data.articleName ?? '',
      orderDate: data.orderDate ?? '',
      isLoanIssue: data.isLoanIssue ?? false,
      exchangedFromOrderId: data.exchangedFromOrderId ?? '',
      createdAt: data.createdAt instanceof Timestamp ? data.createdAt.toDate() : null,
    }
  })
  const createdOrderIds = new Set<string>(
    historySnap.docs.filter((snap) => snap.data().action === 'created').map((snap) => snap.data().orderId),
  )
  const coveredOrderIds = new Set<string>(entriesSnap.docs.flatMap((snap) => snap.data().orderIds ?? []))

  return planBackfill(orders, createdOrderIds, coveredOrderIds, year)
}

export async function commitBackfill(entries: PlannedEntry[], minutes: number): Promise<void> {
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const batch = writeBatch(db)
    for (const planned of entries.slice(i, i + BATCH_SIZE)) {
      batch.set(doc(db, 'timeEntries', orderTimeEntryId(planned.orderIds[0])), {
        ...planned,
        minutes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    }
    await batch.commit()
  }
}
