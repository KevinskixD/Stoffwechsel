import test from 'node:test'
import assert from 'node:assert/strict'
import { buildOrder, dispatch, isAuthorized, isDedicatedServiceAccount, parseOrder, searchArticles, searchEmployees, sha256, viennaDate } from '../api.js'

const token = 'a'.repeat(64)
const digest = sha256(token)
const employee = { id: 'one', firstName: 'Max', lastName: 'Müller', active: true }
const article = {
  id: 'article1', articleName: 'Uniformpolo XS', articleNumber: '123', size: 'XS',
  active: true, trackInventory: true, inventoryQuantity: 3, pickupLocationName: 'Kasten',
}
const status = { id: 'start', name: 'Zu Bestellen', semanticKey: 'to_order', active: true }
const input = { employeeId: employee.id, articleId: article.id, quantity: 1 }
const request = {
  method: 'POST', path: '/v1/orders', contentType: 'application/json',
  authorization: 'Bearer ' + token, idempotencyKey: 'unique-request-0001', rawSize: 64, body: input,
}

test('invalid / missing digest or bearer token fail closed', () => {
  assert.equal(isAuthorized(request.authorization, digest), true)
  for (const [auth, secret] of [[undefined, digest], ['Bearer wrong', digest], ['Bearer ' + 'b'.repeat(64), digest],
    [request.authorization, 'bad'], [request.authorization, undefined]]) {
    assert.equal(isAuthorized(auth, secret), false)
  }
})

test('anonymous / malformed requests do not reach the repository', async () => {
  const repository = { createOrder() { assert.fail('database touched') } }
  for (const [patch, code] of [
    [{ authorization: '' }, 401], [{ method: 'GET' }, 405], [{ contentType: 'text/plain' }, 415],
    [{ rawSize: 8193 }, 413], [{ rawSize: -1 }, 413], [{ body: { ...input, status: 'Bestellt' } }, 400],
    [{ body: { ...input, employeeId: '../private' } }, 400], [{ idempotencyKey: '' }, 400],
    [{ body: { ...input, comment: 123 } }, 400], [{ body: { ...input, confirmNegativeStock: 'true' } }, 400], [{ path: '/v1/delete' }, 404], [{ body: { ...input, quantity: 0 } }, 400],
  ]) {
    assert.equal((await dispatch({ ...request, ...patch }, digest, repository)).status, code)
  }
})

test('search returns only active limited fields, supports umlauts and exact size', () => {
  assert.deepEqual(searchEmployees([employee, { ...employee, id: 'off', active: false, personnelNumber: 'hidden' }], 'Mueller Max'),
    { results: [{ id: 'one', name: 'Müller, Max' }], truncated: false })
  assert.equal(searchArticles([article, { ...article, id: 'm', size: 'XXS' }], 'Uniformpolo', 'XS').results.length, 1)
  assert.equal(searchArticles([article], '123', 'S').results.length, 0)
  assert.equal(searchEmployees(Array.from({ length: 21 }, (_, i) => ({ ...employee, id: String(i) })), 'Max').truncated, true)
})

test('build order mirrors regular app order fields and audit trail', () => {
  const result = buildOrder(parseOrder(input), employee, article, [status], '2026-12-24')
  assert.equal(result.order.employeeName, 'Müller, Max')
  assert.equal(result.order.articleSize, 'XS')
  assert.equal(result.order.pickupLocationName, 'Kasten')
  assert.equal(result.order.status, 'Zu Bestellen')
  assert.equal(result.order.isLoanIssue, false)
  assert.equal(result.order.returnRequired, false)
  assert.equal(result.stockAfter, 2)
  assert.equal(result.changes.find((change) => change.field === 'source').to, 'Bestell-API')
  assert.equal(buildOrder(parseOrder(input), employee, article, [{ ...status, name: 'Offen' }], '2026-12-24').order.status, 'Offen')
  assert.equal(buildOrder(parseOrder(input), employee, article, [status], '2026-12-24').changes.find((c) => c.field === 'orderDate').to, '24.12.2026')
  assert.equal(viennaDate(new Date('2026-12-31T23:30:00Z')), '2027-01-01')
})

test('negative stock, missing records, special items and invalid statuses fail closed', () => {
  const run = (p, e, a, sts) => buildOrder(parseOrder(p), e, a, sts, '2026-12-24')
  assert.throws(() => run(input, null, article, [status]), { code: 'employee_unavailable' })
  assert.throws(() => run(input, employee, { ...article, active: false }, [status]), { code: 'article_unavailable' })
  for (const flag of ['isLoanArticle', 'isServiceShoe']) {
    assert.throws(() => run(input, employee, { ...article, [flag]: true }, [status]), { code: 'special_article' })
  }
  assert.throws(() => run(input, employee, article, [status, { ...status, id: 'duplicate' }]), { code: 'status_unavailable' })
  assert.throws(() => run(input, employee, article, [{ ...status, semanticKey: null }]), { code: 'status_unavailable' })
  assert.throws(() => run({ ...input, quantity: 4 }, employee, article, [status]), { code: 'negative_stock' })
  assert.equal(run({ ...input, quantity: 4, confirmNegativeStock: true }, employee, article, [status]).stockAfter, -1)
  assert.equal(run(input, employee, { ...article, trackInventory: false }, [status]).stockAfter, null)
})

test('authorized lookup and create request use only narrow repository methods', async () => {
  const repository = {
    async listActive(collection) { assert.equal(collection, 'employees'); return [employee] },
    async createOrder(p, keyHash) { assert.deepEqual(p, parseOrder(input)); assert.equal(keyHash, sha256(request.idempotencyKey)); return { orderId: 'demo', replayed: false } },
  }
  assert.equal((await dispatch({ ...request, path: '/v1/employees/search', body: { query: 'Max' } }, digest, repository)).body.results[0].name, 'Müller, Max')
  assert.equal((await dispatch(request, digest, repository)).status, 201)
})

test('identical and normalized duplicate names never expose a selectable ID', () => {
  const other = { ...employee, id: 'two', lastName: 'Mueller', personnelNumber: 'private' }
  const found = searchEmployees([employee, other], 'Max')
  assert.deepEqual(found.results, [
    { name: 'Müller, Max', ambiguous: true },
    { name: 'Mueller, Max', ambiguous: true },
  ])
  assert.equal(searchEmployees([employee, { ...other, active: false }], 'Max').results[0].id, 'one')
})

test('search rejects punctuation and one-character query bypasses before reading data', async () => {
  const repository = { listActive() { assert.fail('database touched') } }
  for (const path of ['/v1/employees/search', '/v1/articles/search']) {
    for (const query of ['a,', '(1)', 'a b', '?!', 'é-']) {
      const result = await dispatch({ ...request, path, body: { query } }, digest, repository)
      assert.equal(result.status, 400, query)
    }
  }
})

test('search and errors use narrow paths with sanitized diagnostic logging', async () => {
  const repository = { async listActive(name) {
    assert.equal(name, 'articles')
    return [article]
  } }
  const response = await dispatch({ ...request, path: '/v1/articles/search', body: { query: 'Uniformpolo', size: 'XS' } }, digest, repository)
  assert.equal(response.body.results[0].id, article.id)
  const diagnostics = []
  const sensitive = 'private name and token'
  const broken = { async createOrder() { throw Object.assign(new Error(sensitive), { code: 14 }) } }
  const failure = await dispatch(request, digest, broken, (entry) => diagnostics.push(entry))
  assert.equal(failure.status, 500)
  assert.deepEqual(diagnostics, [{ route: '/v1/orders', category: 'firestore', code: 14 }])
  assert.equal(JSON.stringify(failure).includes(sensitive), false)
  const arbitrary = { async createOrder() { throw Object.assign(new Error(sensitive), { code: sensitive }) } }
  await dispatch(request, digest, arbitrary, (entry) => diagnostics.push(entry))
  assert.deepEqual(diagnostics[1], { route: '/v1/orders', category: 'internal' })
})

test('only dedicated service-account email configuration is accepted', () => {
  assert.equal(isDedicatedServiceAccount('stoffwechsel-order-api@demo-stoffwechsel.iam.gserviceaccount.com'), true)
  for (const value of ['', undefined, 'default', '123-compute@developer.gserviceaccount.com',
    'firebase-adminsdk-test@demo-stoffwechsel.iam.gserviceaccount.com',
    'stoffwechsel-order-api@demo-stoffwechsel.iam.gserviceaccount.com.evil.example']) {
    assert.equal(isDedicatedServiceAccount(value), false)
  }
})
