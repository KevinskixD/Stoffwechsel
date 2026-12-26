import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore'
import { db } from '../../firebase/config'
import { createConverter } from '../../firebase/converters'
import { articleDisplayLabel } from '../../types/article'
import { hasLoanReturnNotification, type Order, type OrderInput } from '../../types/order'
import type { OrderHistoryChange } from '../../types/orderHistory'
import { formatDateDe, formatDateTimeDe, todayISO } from '../../shared/utils/date'
import { logOrderHistory } from '../orderHistory/api'
import { adjustArticleInventory } from '../articles/api'

const orderConverter = createConverter<Order>()
const ordersCollection = collection(db, 'orders')

/** Firestore 'in' queries accept at most 30 values per query. */
const IN_QUERY_CHUNK_SIZE = 30

function buildCreatedChanges(input: OrderInput): OrderHistoryChange[] {
  const changes: OrderHistoryChange[] = [
    { field: 'quantity', label: 'Menge', from: '', to: String(input.quantity) },
    { field: 'status', label: 'Status', from: '', to: input.status },
    {
      field: 'orderDate',
      label: input.isLoanIssue ? 'Ausgabedatum' : 'Datum',
      from: '',
      to: formatDateDe(input.orderDate),
    },
  ]
  if (input.comment) changes.push({ field: 'comment', label: 'Kommentar', from: '', to: input.comment })
  return changes
}

/** A returned loan is already back in stock; all other orders consume stock while they exist. */
function affectsInventory(order: Pick<Order, 'isLoanIssue' | 'returnRequired' | 'returnedDate'>): boolean {
  return !order.isLoanIssue || order.returnRequired === false || !order.returnedDate
}

/** Diffs a full-form edit against the previous document — only changed fields are logged. */
function buildOrderChanges(before: Order, after: OrderInput): OrderHistoryChange[] {
  const changes: OrderHistoryChange[] = []
  if (before.employeeId !== after.employeeId) {
    changes.push({ field: 'employeeName', label: 'Mitarbeiter', from: before.employeeName, to: after.employeeName })
  }
  if (before.articleId !== after.articleId) {
    changes.push({
      field: 'articleName',
      label: 'Artikel',
      from: articleDisplayLabel(before),
      to: articleDisplayLabel(after),
    })
  }
  if (before.quantity !== after.quantity) {
    changes.push({ field: 'quantity', label: 'Menge', from: String(before.quantity), to: String(after.quantity) })
  }
  if (before.statusId !== after.statusId) {
    changes.push({ field: 'status', label: 'Status', from: before.status, to: after.status })
  }
  if (before.orderDate !== after.orderDate) {
    changes.push({
      field: 'orderDate',
      label: before.isLoanIssue ? 'Ausgabedatum' : 'Datum',
      from: formatDateDe(before.orderDate),
      to: formatDateDe(after.orderDate),
    })
  }
  if (before.returnRequired !== after.returnRequired && after.isLoanIssue) {
    changes.push({
      field: 'returnRequired',
      label: 'Rückgabe',
      from: before.returnRequired === false ? 'nicht erforderlich' : 'erforderlich',
      to: after.returnRequired ? 'erforderlich' : 'nicht erforderlich',
    })
  }
  if ((before.comment ?? '') !== after.comment) {
    changes.push({ field: 'comment', label: 'Kommentar', from: before.comment ?? '', to: after.comment })
  }
  return changes
}

type OrderSnapshotFields = Pick<
  Order,
  | 'statusId'
  | 'status'
  | 'employeeName'
  | 'articleName'
  | 'articleId'
  | 'quantity'
  | 'orderDate'
  | 'comment'
  | 'isLoanIssue'
  | 'returnRequired'
  | 'returnedDate'
  | 'loanReturnNotificationAt'
>

/** Fetches the current status/employeeName/articleName/articleId/quantity/orderDate for each id — used to diff bulk status writes and restore inventory on bulk delete. */
async function fetchOrderSnapshotsByIds(ids: string[]): Promise<Map<string, OrderSnapshotFields>> {
  const result = new Map<string, OrderSnapshotFields>()
  for (let i = 0; i < ids.length; i += IN_QUERY_CHUNK_SIZE) {
    const chunk = ids.slice(i, i + IN_QUERY_CHUNK_SIZE)
    if (chunk.length === 0) continue
    const snapshot = await getDocs(query(ordersCollection.withConverter(orderConverter), where(documentId(), 'in', chunk)))
    snapshot.docs.forEach((docSnap) => {
      const data = docSnap.data()
      result.set(docSnap.id, {
        statusId: data.statusId,
        status: data.status,
        employeeName: data.employeeName,
        articleName: data.articleName,
        articleId: data.articleId,
        quantity: data.quantity,
        orderDate: data.orderDate,
        comment: data.comment ?? '',
        isLoanIssue: data.isLoanIssue ?? false,
        returnRequired: data.returnRequired ?? true,
        returnedDate: data.returnedDate ?? '',
        loanReturnNotificationAt: data.loanReturnNotificationAt ?? '',
      })
    })
  }
  return result
}

/** Firestore batch writes are capped at 500 ops; chunk any bulk write to this size. */
const BATCH_SIZE = 500

/**
 * At the confirmed data volume (low thousands of orders at most), fetching all orders
 * matching the server-side filters and doing text search + pagination client-side is
 * simpler and more robust than cursor pagination, while keeping live onSnapshot updates.
 */
export const FETCH_LIMIT = 2000

export interface OrderServerFilters {
  employeeId?: string
  articleId?: string
  status?: string
  dateFrom?: string
  dateTo?: string
}

export function ordersQuery(filters: OrderServerFilters) {
  const constraints: QueryConstraint[] = []
  if (filters.employeeId) constraints.push(where('employeeId', '==', filters.employeeId))
  if (filters.articleId) constraints.push(where('articleId', '==', filters.articleId))
  if (filters.status) constraints.push(where('status', '==', filters.status))
  if (filters.dateFrom) constraints.push(where('orderDate', '>=', filters.dateFrom))
  if (filters.dateTo) constraints.push(where('orderDate', '<=', filters.dateTo))
  constraints.push(orderBy('orderDate', 'desc'))
  constraints.push(limit(FETCH_LIMIT))
  return query(ordersCollection.withConverter(orderConverter), ...constraints)
}

export async function getOrder(id: string): Promise<Order | null> {
  const snapshot = await getDoc(doc(db, 'orders', id).withConverter(orderConverter))
  return snapshot.exists() ? snapshot.data() : null
}

/** Loads orders for selected employee records so a merge can preview exactly what will move. */
export async function getOrdersForEmployeeIds(employeeIds: string[]): Promise<Order[]> {
  const ids = Array.from(new Set(employeeIds.filter(Boolean)))
  const orders: Order[] = []
  for (let i = 0; i < ids.length; i += IN_QUERY_CHUNK_SIZE) {
    const chunk = ids.slice(i, i + IN_QUERY_CHUNK_SIZE)
    const snapshot = await getDocs(query(ordersCollection.withConverter(orderConverter), where('employeeId', 'in', chunk)))
    snapshot.docs.forEach((docSnap) => orders.push(docSnap.data()))
  }
  return orders.sort((a, b) => b.orderDate.localeCompare(a.orderDate))
}

export interface ExchangeOrderInput {
  oldOrderId: string
  newArticleId: string
  newArticleName: string
  newArticleNumber: string
  newArticleSize: string
  newPickupLocationName: string
  newStatusId: string
  newStatus: string
  /** The resolved "Umtausch" OrderStatus to set on the old order. */
  exchangeStatusId: string
  exchangeStatusName: string
}

/**
 * Marks a picked-up order as exchanged (status → "Umtausch", restocks its article) and creates
 * a new, linked order for the replacement article (same employee/quantity, consumes its stock).
 * Not wrapped in a transaction — same "sequential awaits" style as updateOrder's article-change
 * inventory reconciliation.
 */
export async function exchangeOrder(input: ExchangeOrderInput): Promise<string> {
  const before = await getOrder(input.oldOrderId)
  if (!before) throw new Error('Bestellung nicht gefunden.')

  const newOrderInput: OrderInput = {
    employeeId: before.employeeId,
    employeeName: before.employeeName,
    articleId: input.newArticleId,
    articleName: input.newArticleName,
    articleNumber: input.newArticleNumber,
    comment: '',
    articleSize: input.newArticleSize,
    pickupLocationName: input.newPickupLocationName,
    quantity: before.quantity,
    statusId: input.newStatusId,
    status: input.newStatus,
    orderDate: todayISO(),
    isLoanIssue: false,
    issuedDate: '',
    returnedDate: '',
    returnRequired: false,
    exchangedFromOrderId: before.id,
    exchangedFromArticleName: articleDisplayLabel(before),
    exchangedToOrderId: '',
    exchangedToArticleName: '',
  }
  const newDocRef = await addDoc(ordersCollection, {
    ...newOrderInput,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  await adjustArticleInventory(newOrderInput.articleId, -newOrderInput.quantity)

  const newArticleLabel = articleDisplayLabel(newOrderInput)
  await updateDoc(doc(db, 'orders', input.oldOrderId), {
    statusId: input.exchangeStatusId,
    status: input.exchangeStatusName,
    exchangedToOrderId: newDocRef.id,
    exchangedToArticleName: newArticleLabel,
    updatedAt: serverTimestamp(),
  })
  await adjustArticleInventory(before.articleId, before.quantity)

  await logOrderHistory({
    orderId: input.oldOrderId,
    employeeName: before.employeeName,
    articleName: before.articleName,
    action: 'exchanged',
    changes: [
      { field: 'status', label: 'Status', from: before.status, to: input.exchangeStatusName },
      { field: 'exchangedToArticleName', label: 'Umgetauscht zu', from: '', to: newArticleLabel },
    ],
  })
  await logOrderHistory({
    orderId: newDocRef.id,
    employeeName: before.employeeName,
    articleName: newOrderInput.articleName,
    action: 'exchanged',
    changes: [
      { field: 'quantity', label: 'Menge', from: '', to: String(newOrderInput.quantity) },
      { field: 'status', label: 'Status', from: '', to: newOrderInput.status },
      { field: 'exchangedFromArticleName', label: 'Umgetauscht von', from: '', to: articleDisplayLabel(before) },
    ],
  })

  return newDocRef.id
}

export async function createOrder(input: OrderInput): Promise<string> {
  const docRef = await addDoc(ordersCollection, {
    ...input,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  await logOrderHistory({
    orderId: docRef.id,
    employeeName: input.employeeName,
    articleName: input.articleName,
    action: 'created',
    changes: buildCreatedChanges(input),
  })
  await adjustArticleInventory(input.articleId, -input.quantity)
  return docRef.id
}

export async function updateOrder(id: string, input: OrderInput): Promise<void> {
  const before = await getOrder(id)
  await updateDoc(doc(db, 'orders', id), {
    ...input,
    updatedAt: serverTimestamp(),
  })
  if (!before) return
  const beforeAffectsInventory = affectsInventory(before)
  const afterAffectsInventory = affectsInventory(input)
  if (before.articleId !== input.articleId) {
    if (beforeAffectsInventory) await adjustArticleInventory(before.articleId, before.quantity)
    if (afterAffectsInventory) await adjustArticleInventory(input.articleId, -input.quantity)
  } else if (before.quantity !== input.quantity && (beforeAffectsInventory || afterAffectsInventory)) {
    await adjustArticleInventory(input.articleId, (beforeAffectsInventory ? before.quantity : 0) - (afterAffectsInventory ? input.quantity : 0))
  }
  const changes = buildOrderChanges(before, input)
  if (changes.length === 0) return
  // A full-form edit that only touched the status is still a status transition — badge it as such.
  const action = changes.length === 1 && changes[0].field === 'status' ? 'status_changed' : 'updated'
  await logOrderHistory({ orderId: id, employeeName: input.employeeName, articleName: input.articleName, action, changes })
}

/** Marks an outstanding loan as returned on the existing order and restores its stock. */
export async function returnLoanOrder(id: string): Promise<void> {
  const before = await getOrder(id)
  if (!before) throw new Error('Leihgabe nicht gefunden.')
  if (!before.isLoanIssue || before.returnRequired === false) throw new Error('Für diese Ausgabe ist keine Rückgabe vorgesehen.')
  if (before.returnedDate) throw new Error('Diese Leihgabe wurde bereits retourniert.')

  const returnedDate = todayISO()
  await updateDoc(doc(db, 'orders', id), { returnedDate, updatedAt: serverTimestamp() })
  await adjustArticleInventory(before.articleId, before.quantity)
  await logOrderHistory({
    orderId: id,
    employeeName: before.employeeName,
    articleName: before.articleName,
    action: 'returned',
    changes: [{ field: 'returnedDate', label: 'Rückgabedatum', from: '', to: formatDateDe(returnedDate) }],
  })
}

export async function updateOrderStatus(
  id: string,
  statusId: string,
  status: string,
  isOrderedStatus: boolean,
): Promise<void> {
  const before = await getOrder(id)
  const becomesOrdered = isOrderedStatus && before?.statusId !== statusId
  const orderDate = becomesOrdered ? todayISO() : undefined
  await updateDoc(doc(db, 'orders', id), {
    statusId,
    status,
    ...(orderDate ? { orderDate } : {}),
    updatedAt: serverTimestamp(),
  })
  if (!before || before.statusId === statusId) return
  const changes: OrderHistoryChange[] = [{ field: 'status', label: 'Status', from: before.status, to: status }]
  if (orderDate) {
    changes.push({ field: 'orderDate', label: 'Datum', from: formatDateDe(before.orderDate), to: formatDateDe(orderDate) })
  }
  await logOrderHistory({
    orderId: id,
    employeeName: before.employeeName,
    articleName: before.articleName,
    action: changes.length === 1 ? 'status_changed' : 'updated',
    changes,
  })
}

export async function updateOrderQuantity(id: string, quantity: number): Promise<void> {
  const before = await getOrder(id)
  await updateDoc(doc(db, 'orders', id), {
    quantity,
    updatedAt: serverTimestamp(),
  })
  if (!before || before.quantity === quantity) return
  if (affectsInventory(before)) await adjustArticleInventory(before.articleId, before.quantity - quantity)
  await logOrderHistory({
    orderId: id,
    employeeName: before.employeeName,
    articleName: before.articleName,
    action: 'updated',
    changes: [{ field: 'quantity', label: 'Menge', from: String(before.quantity), to: String(quantity) }],
  })
}

export async function updateOrderDate(id: string, orderDate: string): Promise<void> {
  const before = await getOrder(id)
  await updateDoc(doc(db, 'orders', id), {
    orderDate,
    updatedAt: serverTimestamp(),
  })
  if (!before || before.orderDate === orderDate) return
  await logOrderHistory({
    orderId: id,
    employeeName: before.employeeName,
    articleName: before.articleName,
    action: 'updated',
    changes: [{ field: 'orderDate', label: 'Datum', from: formatDateDe(before.orderDate), to: formatDateDe(orderDate) }],
  })
}

/** Updates an order note without touching its status or any of its denormalized article data. */
export async function updateOrderComment(id: string, comment: string): Promise<void> {
  const before = await getOrder(id)
  await updateDoc(doc(db, 'orders', id), {
    comment,
    updatedAt: serverTimestamp(),
  })
  if (!before || (before.comment ?? '') === comment) return
  await logOrderHistory({
    orderId: id,
    employeeName: before.employeeName,
    articleName: before.articleName,
    action: 'updated',
    changes: [{ field: 'comment', label: 'Kommentar', from: before.comment ?? '', to: comment }],
  })
}

export async function deleteOrder(id: string): Promise<void> {
  const order = await getOrder(id)
  await deleteDoc(doc(db, 'orders', id))
  if (order && affectsInventory(order)) await adjustArticleInventory(order.articleId, order.quantity)
}

export async function deleteOrders(ids: string[]): Promise<void> {
  const before = await fetchOrderSnapshotsByIds(ids)
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const chunk = ids.slice(i, i + BATCH_SIZE)
    const batch = writeBatch(db)
    chunk.forEach((id) => batch.delete(doc(db, 'orders', id)))
    await batch.commit()
  }
  const restockByArticle = new Map<string, number>()
  before.forEach(({ articleId, quantity, isLoanIssue, returnRequired, returnedDate }) => {
    if (affectsInventory({ isLoanIssue: isLoanIssue ?? false, returnRequired: returnRequired ?? true, returnedDate: returnedDate ?? '' })) {
      restockByArticle.set(articleId, (restockByArticle.get(articleId) ?? 0) + quantity)
    }
  })
  await Promise.all(
    Array.from(restockByArticle.entries()).map(([articleId, quantity]) => adjustArticleInventory(articleId, quantity)),
  )
}

export async function deleteAllOrders(): Promise<void> {
  const snapshot = await getDocs(ordersCollection)
  await deleteOrders(snapshot.docs.map((docSnap) => docSnap.id))
}

export async function updateOrdersStatus(
  ids: string[],
  statusId: string,
  status: string,
  isOrderedStatus: boolean,
): Promise<void> {
  const before = await fetchOrderSnapshotsByIds(ids)
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const chunk = ids.slice(i, i + BATCH_SIZE)
    const batch = writeBatch(db)
    chunk.forEach((id) => {
      const becomesOrdered = isOrderedStatus && before.get(id)?.statusId !== statusId
      batch.update(doc(db, 'orders', id), {
        statusId,
        status,
        ...(becomesOrdered ? { orderDate: todayISO() } : {}),
        updatedAt: serverTimestamp(),
      })
    })
    await batch.commit()
  }
  await Promise.all(
    ids.map((id) => {
      const snap = before.get(id)
      if (!snap || snap.statusId === statusId) return Promise.resolve()
      const changes: OrderHistoryChange[] = [{ field: 'status', label: 'Status', from: snap.status, to: status }]
      if (isOrderedStatus) {
        const orderDate = todayISO()
        changes.push({ field: 'orderDate', label: 'Datum', from: formatDateDe(snap.orderDate), to: formatDateDe(orderDate) })
      }
      return logOrderHistory({
        orderId: id,
        employeeName: snap.employeeName,
        articleName: snap.articleName,
        action: changes.length === 1 ? 'status_changed' : 'updated',
        changes,
      })
    }),
  )
}

/**
 * Completes the pickup-notification action: changes the target status and appends the dated
 * notification note to every affected order without discarding an existing comment.
 */
export async function markOrdersAsNotified(
  ids: string[],
  statusId: string,
  status: string,
  notificationNote: string,
): Promise<void> {
  const before = await fetchOrderSnapshotsByIds(ids)
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const chunk = ids.slice(i, i + BATCH_SIZE)
    const batch = writeBatch(db)
    chunk.forEach((id) => {
      const previousComment = before.get(id)?.comment ?? ''
      const comment = previousComment ? `${notificationNote}\n${previousComment}` : notificationNote
      batch.update(doc(db, 'orders', id), { statusId, status, comment, updatedAt: serverTimestamp() })
    })
    await batch.commit()
  }

  await Promise.all(
    ids.map((id) => {
      const snap = before.get(id)
      if (!snap) return Promise.resolve()
      const changes: OrderHistoryChange[] = []
      if (snap.status !== status) {
        changes.push({ field: 'status', label: 'Status', from: snap.status, to: status })
      }
      changes.push({
        field: 'comment',
        label: 'Kommentar',
        from: snap.comment,
        to: snap.comment ? `${notificationNote}\n${snap.comment}` : notificationNote,
      })
      return logOrderHistory({
        orderId: id,
        employeeName: snap.employeeName,
        articleName: snap.articleName,
        action: snap.status === status ? 'updated' : 'status_changed',
        changes,
      })
    }),
  )
}

/** Records a return reminder on the original outstanding loan orders without changing their status. */
export async function markLoanOrdersAsNotified(ids: string[], employeeName: string): Promise<void> {
  const before = await fetchOrderSnapshotsByIds(ids)
  const invalid = ids.some((id) => {
    const order = before.get(id)
    return !order || !order.isLoanIssue || order.returnRequired === false || !!order.returnedDate ||
      hasLoanReturnNotification(order) || order.employeeName !== employeeName
  })
  if (invalid) throw new Error('Die Leihgaben haben sich geändert. Bitte die Seite prüfen und erneut öffnen.')

  const notifiedAt = new Date()
  const notificationNote = `${employeeName} am ${formatDateTimeDe(notifiedAt)} über die Rückgabe der Leihgabe informiert.`
  // Each order update and its history entry commit together (two writes per order).
  for (let i = 0; i < ids.length; i += BATCH_SIZE / 2) {
    const batch = writeBatch(db)
    ids.slice(i, i + BATCH_SIZE / 2).forEach((id) => {
      const order = before.get(id)!
      const previousComment = order.comment
      const comment = previousComment ? `${notificationNote}\n${previousComment}` : notificationNote
      batch.update(doc(db, 'orders', id), {
        comment,
        loanReturnNotificationAt: notifiedAt.toISOString(),
        updatedAt: serverTimestamp(),
      })
      batch.set(doc(collection(db, 'orderHistory')), {
        orderId: id,
        employeeName: order.employeeName,
        articleName: order.articleName,
        action: 'updated',
        changes: [{ field: 'comment', label: 'Kommentar', from: previousComment, to: comment }],
        createdAt: serverTimestamp(),
      })
    })
    await batch.commit()
  }
}

/**
 * Overwrites the denormalized `employeeName` on each given order — for re-syncing orders whose
 * snapshot went stale (e.g. an employee's first/last name was corrected after the order was placed).
 */
export async function updateOrderEmployeeNames(updates: { id: string; employeeName: string }[]): Promise<void> {
  for (let i = 0; i < updates.length; i += BATCH_SIZE) {
    const chunk = updates.slice(i, i + BATCH_SIZE)
    const batch = writeBatch(db)
    chunk.forEach(({ id, employeeName }) => batch.update(doc(db, 'orders', id), { employeeName, updatedAt: serverTimestamp() }))
    await batch.commit()
  }
}

/**
 * Reassigns all orders of duplicate employee records to their surviving record. Order content,
 * including loan issue/return state, remains untouched; only the employee FK and its snapshot
 * name change. Every reassigned order receives an appended audit entry.
 */
export async function reassignOrdersEmployee(
  fromEmployeeIds: string[],
  toEmployeeId: string,
  toEmployeeName: string,
): Promise<number> {
  const sourceIds = fromEmployeeIds.filter((id) => id && id !== toEmployeeId)
  if (sourceIds.length === 0) return 0

  const affected: Pick<Order, 'id' | 'employeeName' | 'articleName'>[] = []
  for (let i = 0; i < sourceIds.length; i += IN_QUERY_CHUNK_SIZE) {
    const chunk = sourceIds.slice(i, i + IN_QUERY_CHUNK_SIZE)
    const snapshot = await getDocs(query(ordersCollection.withConverter(orderConverter), where('employeeId', 'in', chunk)))
    snapshot.docs.forEach((docSnap) => affected.push(docSnap.data()))
  }

  for (let i = 0; i < affected.length; i += BATCH_SIZE) {
    const batch = writeBatch(db)
    affected.slice(i, i + BATCH_SIZE).forEach((order) => {
      batch.update(doc(db, 'orders', order.id), {
        employeeId: toEmployeeId,
        employeeName: toEmployeeName,
        updatedAt: serverTimestamp(),
      })
    })
    await batch.commit()
  }

  for (let i = 0; i < affected.length; i += BATCH_SIZE) {
    await Promise.all(
      affected.slice(i, i + BATCH_SIZE).map((order) =>
        logOrderHistory({
          orderId: order.id,
          employeeName: toEmployeeName,
          articleName: order.articleName,
          action: 'updated',
          changes: [{ field: 'employeeName', label: 'Mitarbeiter', from: order.employeeName, to: toEmployeeName }],
        }),
      ),
    )
  }
  return affected.length
}

/**
 * Overwrites the denormalized `articleName`/`articleNumber` on each given order — for re-syncing
 * orders whose snapshot went stale (e.g. an article's number was corrected after the order was placed).
 */
export async function updateOrderArticleNames(
  updates: { id: string; articleName: string; articleNumber: string }[],
): Promise<void> {
  for (let i = 0; i < updates.length; i += BATCH_SIZE) {
    const chunk = updates.slice(i, i + BATCH_SIZE)
    const batch = writeBatch(db)
    chunk.forEach(({ id, articleName, articleNumber }) =>
      batch.update(doc(db, 'orders', id), { articleName, articleNumber, updatedAt: serverTimestamp() }),
    )
    await batch.commit()
  }
}

/**
 * Overwrites the denormalized `pickupLocationName` on each given order — for re-syncing orders
 * whose snapshot went stale (e.g. a pickup location was renamed/merged after the order was placed).
 */
export async function updateOrderPickupLocationNames(updates: { id: string; pickupLocationName: string }[]): Promise<void> {
  for (let i = 0; i < updates.length; i += BATCH_SIZE) {
    const chunk = updates.slice(i, i + BATCH_SIZE)
    const batch = writeBatch(db)
    chunk.forEach(({ id, pickupLocationName }) =>
      batch.update(doc(db, 'orders', id), { pickupLocationName, updatedAt: serverTimestamp() }),
    )
    await batch.commit()
  }
}

/** Repoints every order referencing one of `fromStatusIds` (e.g. statuses being merged) to `toStatusId`/`toStatusName`. */
export async function reassignOrdersStatus(
  fromStatusIds: string[],
  toStatusId: string,
  toStatusName: string,
): Promise<void> {
  const snapshot = await getDocs(query(ordersCollection, where('statusId', 'in', fromStatusIds)))
  const affected = snapshot.docs.map((docSnap) => {
    const data = docSnap.data()
    return {
      id: docSnap.id,
      status: data.status as string,
      employeeName: data.employeeName as string,
      articleName: data.articleName as string,
    }
  })
  const ids = affected.map((o) => o.id)
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const chunk = ids.slice(i, i + BATCH_SIZE)
    const batch = writeBatch(db)
    chunk.forEach((id) =>
      batch.update(doc(db, 'orders', id), {
        statusId: toStatusId,
        status: toStatusName,
        updatedAt: serverTimestamp(),
      }),
    )
    await batch.commit()
  }
  await Promise.all(
    affected
      .filter((o) => o.status !== toStatusName)
      .map((o) =>
        logOrderHistory({
          orderId: o.id,
          employeeName: o.employeeName,
          articleName: o.articleName,
          action: 'status_changed',
          changes: [{ field: 'status', label: 'Status', from: o.status, to: toStatusName }],
        }),
      ),
  )
}
