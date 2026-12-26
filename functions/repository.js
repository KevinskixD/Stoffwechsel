import { FieldValue } from 'firebase-admin/firestore'
import { ApiError, buildOrder, employeeNameKey, sha256, viennaDate } from './api.js'

const MAX_ACTIVE = 1000
const resultFor = (id, order, replayed) => ({
  orderId: id, employeeName: order.employeeName, articleName: order.articleName,
  articleNumber: order.articleNumber, articleSize: order.articleSize, quantity: order.quantity,
  status: order.status, orderDate: order.orderDate, replayed,
})

export function createRepository(db, clock = () => new Date()) {
  return {
    async listActive(collection) {
      if (!['employees', 'articles'].includes(collection)) throw new Error('Unsupported collection')
      const snapshot = await db.collection(collection).where('active', '==', true).limit(MAX_ACTIVE + 1).get()
      if (snapshot.size > MAX_ACTIVE) throw new ApiError(503, 'catalog_too_large', 'Suchbestand überschreitet das unterstützte Limit.')
      return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }))
    },

    async createOrder(input, keyHash) {
      // Keep idempotency metadata with the existing immutable history, so backups pick it up.
      // Even if an order is deleted later, the same request cannot recreate it accidentally.
      const id = 'api_' + keyHash
      const orderRef = db.collection('orders').doc(id)
      const historyRef = db.collection('orderHistory').doc(id)
      const employeeRef = db.collection('employees').doc(input.employeeId)
      const articleRef = db.collection('articles').doc(input.articleId)
      const timeSettingsRef = db.collection('timeTrackingSettings').doc('default')
      const statusQuery = db.collection('orderStatuses').where('active', '==', true)
      const activeEmployees = db.collection('employees').where('active', '==', true).limit(MAX_ACTIVE + 1)
      const requestHash = sha256(JSON.stringify(input))
      const orderDate = viennaDate(clock())

      return db.runTransaction(async (tx) => {
        const [historySnapshot, orderSnapshot] = await tx.getAll(historyRef, orderRef)
        if (historySnapshot.exists || orderSnapshot.exists) {
          if (!historySnapshot.exists || historySnapshot.data().apiRequestHash !== requestHash ||
              !orderSnapshot.exists) {
            throw new ApiError(409, 'idempotency_conflict', 'Diese Anfrage-ID wurde bereits anderweitig verwendet oder der Eintrag wurde gelöscht.')
          }
          return resultFor(id, orderSnapshot.data(), true)
        }

        const [employee, article, timeSettings] = await tx.getAll(employeeRef, articleRef, timeSettingsRef)
        // Recheck ambiguity transactionally in case the catalog changed after search.
        // Bound the query just as in listActive; fail closed rather than guess.
        if (employee.exists && employee.data().active === true) {
          const snapshot = await tx.get(activeEmployees)
          if (snapshot.size > MAX_ACTIVE) throw new ApiError(503, 'catalog_too_large', 'Suchbestand überschreitet das unterstützte Limit.')
          const key = employeeNameKey(employee.data())
          if (snapshot.docs.some((doc) => doc.id !== input.employeeId && employeeNameKey(doc.data()) === key)) {
            throw new ApiError(409, 'ambiguous_employee', 'Name ist nicht eindeutig. Bitte im bestehenden Formular zuordnen.')
          }
        }
        const statusSnapshot = await tx.get(statusQuery)
        const { order, changes, stockAfter } = buildOrder(
          input, employee.data(), article.data(),
          statusSnapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id })), orderDate,
        )
        // One atomic transaction: order, history and stock all succeed or none do.
        tx.create(orderRef, { ...order, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
        tx.create(historyRef, {
          orderId: id, employeeName: order.employeeName, articleName: order.articleName,
          action: 'created', changes, source: 'order-api', apiRequestHash: requestHash,
          createdAt: FieldValue.serverTimestamp(),
        })
        if (stockAfter !== null) tx.update(articleRef, {
          inventoryQuantity: stockAfter, updatedAt: FieldValue.serverTimestamp(),
        })
        // Same ID scheme and fields as the web app (src/features/timeTracking/api.ts). A missing or
        // invalid setting only skips tracking. set() so a leftover entry can never block the order.
        const minutes = timeSettings.exists ? timeSettings.data().minutesPerOrder : 0
        if (Number.isSafeInteger(minutes) && minutes > 0 && minutes <= 1440) {
          tx.set(db.collection('timeEntries').doc('order_' + id), {
            date: orderDate, minutes, source: 'api', description: 'Bestell-API: ' + order.articleName,
            orderIds: [id], createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
          })
        }
        return resultFor(id, order, false)
      })
    },
  }
}
