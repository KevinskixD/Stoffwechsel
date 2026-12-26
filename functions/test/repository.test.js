import assert from 'node:assert/strict'
import test from 'node:test'
import { createRepository } from '../repository.js'
import { dispatch, sha256 } from '../api.js'

// Transaction fake deliberately stages changes until the entire callback succeeds.
// These tests exercise the production repository and HTTP dispatcher, never live data.
function fixture() {
  const records = new Map([
    ['employees/person', { active: true, firstName: 'Max', lastName: 'Mustermann' }],
    ['articles/polo', { active: true, articleName: 'Polo XS', articleNumber: '1', size: 'XS', trackInventory: true, inventoryQuantity: 2 }],
    ['orderStatuses/start', { active: true, name: 'Zu Bestellen', semanticKey: 'to_order' }],
  ])
  const snap = (ref) => ({ id: ref.split('/')[1], exists: records.has(ref), data: () => records.get(ref) })
  const db = {
    collection(path) {
      return {
        doc: (id) => path + '/' + id,
        where: () => ({ path, limit: () => ({ path, get: async () => list(path) }) }),
      }
    },
    async runTransaction(fn) {
      const writes = []
      const result = await fn({
        getAll: async (...refs) => refs.map(snap),
        get: async (query) => list(query.path),
        create: (ref, data) => writes.push(() => records.set(ref, data)),
        set: (ref, data) => writes.push(() => records.set(ref, data)),
        update: (ref, data) => writes.push(() => records.set(ref, { ...records.get(ref), ...data })),
      })
      writes.forEach((write) => write())
      return result
    },
  }
  function list(path) {
    const docs = [...records.keys()].filter((k) => k.startsWith(path + '/') && records.get(k).active === true).map(snap)
    return { docs, size: docs.length }
  }
  return { records, repository: createRepository(db, () => new Date('2026-12-24T11:00:00Z')) }
}
const token = 'c'.repeat(64)
const digest = sha256(token)
const request = {
  method: 'POST', path: '/v1/orders', authorization: 'Bearer ' + token, contentType: 'application/json',
  idempotencyKey: 'same-request-00001', rawSize: 64,
  body: { employeeId: 'person', articleId: 'polo', quantity: 1 },
}
test('end-to-end dispatch creates one order, audit and stock change, with safe replay', async () => {
  const { records, repository } = fixture()
  const first = await dispatch(request, digest, repository)
  assert.equal(first.status, 201)
  const id = first.body.orderId
  assert.equal(records.get('orders/' + id).status, 'Zu Bestellen')
  assert.equal(records.get('orderHistory/' + id).action, 'created')
  assert.equal(records.get('articles/polo').inventoryQuantity, 1)
  const replay = await dispatch(request, digest, repository)
  assert.equal(replay.status, 200)
  assert.equal(replay.body.orderId, id)
  assert.equal(records.get('articles/polo').inventoryQuantity, 1)
  assert.equal((await dispatch({ ...request, body: { ...request.body, quantity: 2 } }, digest, repository)).status, 409)
  records.delete('orders/' + id)
  assert.equal((await dispatch(request, digest, repository)).status, 409)
  assert.equal(records.get('articles/polo').inventoryQuantity, 1)
})

test('failed validation creates no order or audit and cannot consume stock', async () => {
  const { records, repository } = fixture()
  const result = await dispatch({ ...request, body: { ...request.body, quantity: 3 } }, digest, repository)
  assert.equal(result.status, 409)
  assert.equal(result.body.error, 'negative_stock')
  assert.equal(records.size, 3)
  assert.equal(records.get('articles/polo').inventoryQuantity, 2)
  const next = await dispatch({ ...request, body: { ...request.body, quantity: 3, confirmNegativeStock: true } }, digest, repository)
  assert.equal(next.status, 201)
  assert.equal(records.get('articles/polo').inventoryQuantity, -1)
})

test('duplicate active names reject even an explicitly supplied employee ID', async () => {
  const { records, repository } = fixture()
  records.set('employees/duplicate', { ...records.get('employees/person'), personnelNumber: 'private' })
  const result = await dispatch(request, digest, repository)
  assert.equal(result.status, 409)
  assert.equal(result.body.error, 'ambiguous_employee')
  assert.equal(records.size, 4)
  assert.equal(records.get('articles/polo').inventoryQuantity, 2)
})

test('tracks the configured minutes once per order, not on replay', async () => {
  const { records, repository } = fixture()
  records.set('timeTrackingSettings/default', { minutesPerOrder: 5 })
  const first = await dispatch(request, digest, repository)
  const id = first.body.orderId
  const entry = records.get('timeEntries/order_' + id)
  assert.equal(entry.minutes, 5)
  assert.equal(entry.date, '2026-12-24')
  assert.equal(entry.source, 'api')
  assert.equal(entry.description, 'Bestell-API: Polo XS')
  assert.deepEqual(entry.orderIds, [id])
  records.set('timeTrackingSettings/default', { minutesPerOrder: 9 })
  assert.equal((await dispatch(request, digest, repository)).status, 200)
  assert.equal(records.get('timeEntries/order_' + id).minutes, 5)
})

test('a missing, zero or invalid minute value creates the order without a time entry', async () => {
  for (const setting of [undefined, { minutesPerOrder: 0 }, { minutesPerOrder: -5 }, { minutesPerOrder: '5' }, {}]) {
    const { records, repository } = fixture()
    if (setting) records.set('timeTrackingSettings/default', setting)
    assert.equal((await dispatch(request, digest, repository)).status, 201)
    assert.ok(![...records.keys()].some((key) => key.startsWith('timeEntries/')))
  }
})
