import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { sha256 } from '../api.js'

const projectId = 'demo-stoffwechsel-order-api'
const host = '127.0.0.1:8089'
const base = 'http://127.0.0.1:5009/' + projectId + '/europe-west1/orderApi'
const token = 'e'.repeat(64)
// Never touch a real project or accept an arbitrary Firestore emulator address.
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, host, 'Start the dedicated local emulator first.')
assert.equal(process.env.GCLOUD_PROJECT, projectId, 'Use only the demo project.')
// Some restricted sandboxes cannot use the Functions emulator's Unix sockets.
// In that case run the actual exported HTTP function through a loopback Express server.
let server
if (process.env.ORDER_API_TEST_HTTP_HARNESS === '1') {
  before(async () => {
    process.env.FIREBASE_CONFIG = JSON.stringify({ projectId })
    process.env.ORDER_API_SERVICE_ACCOUNT = 'stoffwechsel-order-api@' + projectId + '.iam.gserviceaccount.com'
    process.env.ORDER_API_TOKEN_SHA256 = sha256(token)
    const { default: express } = await import('express')
    const { orderApi } = await import('../index.js')
    const http = express()
    http.use(express.json({ verify(req, _res, buffer) { req.rawBody = buffer } }))
    http.use('/' + projectId + '/europe-west1/orderApi', orderApi)
    await new Promise((resolve, reject) => {
      server = http.listen(5009, '127.0.0.1', resolve)
      server.once('error', reject)
    })
  })
  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve))
  })
}
const app = initializeApp({ projectId }, 'order-api-integration')
const db = getFirestore(app)
after(() => deleteApp(app))

const employee = db.collection('employees').doc('synthetic-person')
const article = db.collection('articles').doc('synthetic-polo')
const status = db.collection('orderStatuses').doc('synthetic-start')
const duplicate = db.collection('employees').doc('synthetic-duplicate')
const body = { employeeId: employee.id, articleId: article.id, quantity: 1 }

async function call(path, payload, key, authorization = 'Bearer ' + token) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: {
      authorization,
      'content-type': 'application/json',
      ...(key ? { 'idempotency-key': key } : {}),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60000),
  })
  assert.equal(response.headers.get('cache-control'), 'no-store')
  return { status: response.status, body: await response.json() }
}

test('real HTTP handler and Firestore: validation, concurrent replays, stock, audit and name ambiguity', { timeout: 120000 }, async () => {
  // Synthetic fixtures only, in the non-persistent demo emulator.
  await Promise.all([
    employee.set({ firstName: 'Demo', lastName: 'Muster', active: true }),
    article.set({ articleName: 'Testpolo', articleNumber: '000', size: 'XS', active: true, trackInventory: true, inventoryQuantity: 3 }),
    status.set({ name: 'Zu Bestellen', semanticKey: 'to_order', active: true }),
    db.collection('timeTrackingSettings').doc('default').set({ minutesPerOrder: 5 }),
  ])
  assert.equal((await call('/v1/employees/search', { query: 'Demo' }, null, 'Bearer invalid')).status, 401)
  assert.equal((await call('/v1/employees/search', { query: 'D,' })).status, 400)
  assert.equal((await call('/v1/employees/search', { query: 'Demo Muster' })).body.results[0].id, employee.id)
  assert.equal((await call('/v1/articles/search', { query: 'Testpolo', size: 'XS' })).body.results[0].id, article.id)

  const key = 'synthetic-repeat-key'
  const first = await Promise.all([
    call('/v1/orders', body, key),
    call('/v1/orders', body, key),
  ])
  assert.deepEqual(first.map((r) => r.status).sort(), [200, 201])
  const orderId = 'api_' + sha256(key)
  assert.ok(first.every((r) => r.body.orderId === orderId))
  assert.equal((await article.get()).data().inventoryQuantity, 2)
  assert.equal((await db.collection('orders').doc(orderId).get()).data().employeeId, employee.id)
  assert.equal((await db.collection('orderHistory').doc(orderId).get()).data().action, 'created')
  assert.equal((await call('/v1/orders', { ...body, quantity: 2 }, key)).status, 409)
  assert.equal((await db.collection('timeEntries').doc('order_' + orderId).get()).data().minutes, 5)
  assert.equal((await db.collection('timeEntries').get()).size, 1)

  // Two independent orders and a competing atomic stock decrement like the web app.
  const concurrent = await Promise.all([
    call('/v1/orders', body, 'synthetic-other-key-1'),
    call('/v1/orders', body, 'synthetic-other-key-2'),
    article.update({ inventoryQuantity: FieldValue.increment(-1) }),
  ])
  const successes = concurrent.slice(0, 2).filter((r) => r.status === 201).length
  assert.ok(concurrent.slice(0, 2).every((r) => [201, 409].includes(r.status)))
  assert.equal((await article.get()).data().inventoryQuantity, 1 - successes)
  // The legacy UI can independently allow a negative deficit. API must preserve every delta.
  const negative = await call('/v1/orders', { ...body, quantity: 3 }, 'synthetic-negative-key')
  assert.equal(negative.status, 409)
  assert.equal(negative.body.error, 'negative_stock')
  assert.equal((await db.collection('orders').get()).size, 1 + successes)
  assert.equal((await db.collection('orderHistory').get()).size, 1 + successes)

  await duplicate.set({ firstName: 'Demo', lastName: 'Muster', active: true, personnelNumber: 'synthetic-private' })
  const hits = (await call('/v1/employees/search', { query: 'Demo' })).body.results
  assert.equal(hits.length, 2)
  assert.ok(hits.every((hit) => hit.ambiguous && !('id' in hit) && !('personnelNumber' in hit)))
  assert.equal((await call('/v1/orders', { ...body, confirmNegativeStock: true }, 'synthetic-ambiguous-key')).body.error, 'ambiguous_employee')
  assert.equal((await db.collection('orders').get()).size, 1 + successes)
})
