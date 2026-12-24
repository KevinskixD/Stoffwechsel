import { FieldValue } from 'firebase-admin/firestore'
import { ApiError, buildOrder, sha256, viennaDate } from './api.js'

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
      const statusQuery = db.collection('orderStatuses').where('active', '==', true)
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

        const [employee, article] = await tx.getAll(employeeRef, articleRef)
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
        return resultFor(id, order, false)
      })
    },
  }
}
