import { createHash, timingSafeEqual } from 'node:crypto'

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

// Only the digest of a random 256-bit bearer token is stored server-side.
export function isAuthorized(authorization, digest) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(authorization ?? '')
  if (!match || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) return false
  return timingSafeEqual(Buffer.from(sha256(match[1]), 'hex'), Buffer.from(digest, 'hex'))
}

function objectWithKeys(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
    Object.keys(body).some((key) => !allowed.includes(key))) {
    throw new ApiError(400, 'invalid_body', 'Ungültige oder unbekannte Eingabefelder.')
  }
}

function string(value, min, max, label) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new ApiError(400, 'invalid_input', label + ' ist ungültig.')
  }
  return value.trim()
}

function id(value, label) {
  const result = string(value, 1, 128, label)
  if (!/^[A-Za-z0-9_-]+$/.test(result) || /^__.*__$/.test(result)) {
    throw new ApiError(400, 'invalid_input', label + ' ist ungültig.')
  }
  return result
}

export function parseOrder(body) {
  objectWithKeys(body, ['employeeId', 'articleId', 'quantity', 'comment', 'confirmNegativeStock'])
  if (!Number.isInteger(body.quantity) || body.quantity < 1 || body.quantity > 100) {
    throw new ApiError(400, 'invalid_quantity', 'Menge muss eine ganze Zahl zwischen 1 und 100 sein.')
  }
  if (body.confirmNegativeStock !== undefined && typeof body.confirmNegativeStock !== 'boolean') {
    throw new ApiError(400, 'invalid_input', 'confirmNegativeStock muss ein Boolean sein.')
  }
  return {
    employeeId: id(body.employeeId, 'employeeId'),
    articleId: id(body.articleId, 'articleId'),
    quantity: body.quantity,
    comment: body.comment === undefined ? '' : string(body.comment, 0, 1000, 'Kommentar'),
    confirmNegativeStock: body.confirmNegativeStock === true,
  }
}

function normalize(value, expanded = false) {
  const lower = String(value ?? '').toLowerCase().replace(/ß/g, 'ss')
  return (expanded ? lower.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue') : lower)
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
}

function matches(query, ...fields) {
  return query.split(/[\s,()]+/).filter(Boolean).every((token) =>
    [false, true].some((expanded) =>
      fields.some((field) => normalize(field, expanded).includes(normalize(token, expanded))),
    ),
  )
}

const RESULT_LIMIT = 20

// One meaningful token of at least two letters/digits, not just punctuation.
function parseQuery(value) {
  const query = string(value, 2, 120, 'Suchbegriff')
  if (!query.split(/[\s,()]+/).some((term) => (term.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2)) {
    throw new ApiError(400, 'invalid_input', 'Suchbegriff ist ungültig.')
  }
  return query
}

export function employeeNameKey({ firstName, lastName }) {
  return JSON.stringify([normalize(firstName, true).trim(), normalize(lastName, true).trim()])
}

export const DEDICATED_ACCOUNT_PATTERN = /^stoffwechsel-order-api@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/

export function isDedicatedServiceAccount(value) {
  return typeof value === 'string' && DEDICATED_ACCOUNT_PATTERN.test(value)
}

const KNOWN_PATHS = new Set(['/v1/employees/search', '/v1/articles/search', '/v1/orders'])
// Whitelist gRPC status codes: do not log error messages, stack traces, IDs, or arbitrary request paths.
export function safeErrorDetails(path, error) {
  const code = error?.code
  return {
    route: KNOWN_PATHS.has(path) ? path : 'unknown',
    category: Number.isInteger(code) && code >= 1 && code <= 16 ? 'firestore' : 'internal',
    ...(Number.isInteger(code) && code >= 1 && code <= 16 ? { code } : {}),
  }
}

function results(items, query, test, project) {
  const found = items.filter((item) => item.active === true && test(item, query))
  return { results: found.slice(0, RESULT_LIMIT).map(project), truncated: found.length > RESULT_LIMIT }
}

export function searchEmployees(items, query) {
  const counts = new Map()
  for (const employee of items.filter((e) => e.active === true)) {
    const key = employeeNameKey(employee)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return results(items, query, (e, term) => matches(term, e.firstName, e.lastName), (e) => {
    const name = e.lastName + ', ' + e.firstName
    // Do not hand out an arbitrary selection ID for an indistinguishable name.
    return counts.get(employeeNameKey(e)) > 1 ? { name, ambiguous: true } : { id: e.id, name }
  })
}

export function searchArticles(items, query, size) {
  return results(items, query, (a, term) =>
    matches(term, a.articleName, a.articleNumber, a.size) &&
    (!size || String(a.size ?? '').trim().toUpperCase() === size.toUpperCase()),
  (a) => ({
    id: a.id, name: a.articleName, articleNumber: a.articleNumber ?? '', size: a.size ?? '',
    isLoanArticle: a.isLoanArticle === true, isServiceShoe: a.isServiceShoe === true,
    inventoryQuantity: a.trackInventory === true ? a.inventoryQuantity ?? 0 : null,
  }))
}

// Pure request dispatcher; authentication always precedes database access.
export async function dispatch({ method, path, authorization, idempotencyKey, contentType, body, rawSize }, digest, repository, reportError = () => {}) {
  try {
    if (!isAuthorized(authorization, digest)) throw new ApiError(401, 'unauthorized', 'Zugriff verweigert.')
    if (method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Nur POST ist erlaubt.')
    if (!/^application\/json(?:\s*;|$)/i.test(contentType ?? '')) {
      throw new ApiError(415, 'unsupported_media_type', 'JSON erforderlich.')
    }
    if (!Number.isSafeInteger(rawSize) || rawSize < 0 || rawSize > 8192) {
      throw new ApiError(413, 'body_too_large', 'Anfrage zu groß.')
    }
    if (path === '/v1/employees/search') {
      objectWithKeys(body, ['query'])
      const query = parseQuery(body.query)
      return { status: 200, body: searchEmployees(await repository.listActive('employees'), query) }
    }
    if (path === '/v1/articles/search') {
      objectWithKeys(body, ['query', 'size'])
      const query = parseQuery(body.query)
      const size = body.size === undefined ? '' : string(body.size, 1, 32, 'Größe')
      return { status: 200, body: searchArticles(await repository.listActive('articles'), query, size) }
    }
    if (path === '/v1/orders') {
      const input = parseOrder(body)
      if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) {
        throw new ApiError(400, 'idempotency_key_required', 'Eindeutiger Idempotency-Key erforderlich.')
      }
      const result = await repository.createOrder(input, sha256(idempotencyKey))
      return { status: result.replayed ? 200 : 201, body: result }
    }
    throw new ApiError(404, 'not_found', 'Unbekannter Endpunkt.')
  } catch (error) {
    if (error instanceof ApiError) return { status: error.status, body: { error: error.code, message: error.message } }
    // Log only whitelisted diagnostics, even if a logger itself fails.
    try { reportError(safeErrorDetails(path, error)) } catch { /* fail closed */ }
    return { status: 500, body: { error: 'internal_error', message: 'Bestell-API vorübergehend nicht verfügbar.' } }
  }
}

export function viennaDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const part = (type) => parts.find((p) => p.type === type).value
  return part('year') + '-' + part('month') + '-' + part('day')
}

export function buildOrder(input, employee, article, statuses, orderDate) {
  if (!employee || employee.active !== true) throw new ApiError(404, 'employee_unavailable', 'Mitarbeiter nicht aktiv oder nicht gefunden.')
  if (!article || article.active !== true) throw new ApiError(404, 'article_unavailable', 'Artikel nicht aktiv oder nicht gefunden.')
  if (article.isLoanArticle || article.isServiceShoe) {
    throw new ApiError(409, 'special_article', 'Leihgaben und Dienstschuhe müssen über das bestehende Formular erfasst werden.')
  }
  const matches = statuses.filter((s) => s.active === true &&
    (s.semanticKey === 'to_order' || (s.semanticKey === undefined && s.name === 'Zu Bestellen')))
  if (matches.length !== 1) throw new ApiError(409, 'status_unavailable', 'Ein eindeutiger aktiver Startstatus fehlt.')
  const status = matches[0]
  let stockAfter = null
  if (article.trackInventory === true) {
    if (!Number.isSafeInteger(article.inventoryQuantity)) {
      throw new ApiError(409, 'inventory_invalid', 'Lagerbestand ist ungültig.')
    }
    stockAfter = article.inventoryQuantity - input.quantity
    if (!Number.isSafeInteger(stockAfter)) throw new ApiError(409, 'inventory_invalid', 'Lagerbestand ist ungültig.')
    if (stockAfter < 0 && !input.confirmNegativeStock) {
      throw new ApiError(409, 'negative_stock', 'Der Lagerbestand würde auf ' + stockAfter + ' sinken. Bitte ausdrücklich bestätigen.')
    }
  }
  const order = {
    employeeId: input.employeeId, employeeName: employee.lastName + ', ' + employee.firstName,
    articleId: input.articleId, articleName: article.articleName, articleNumber: article.articleNumber ?? '',
    articleSize: article.size ?? '', pickupLocationName: article.pickupLocationName ?? '',
    quantity: input.quantity, comment: input.comment, statusId: status.id, status: status.name,
    orderDate, isLoanIssue: false, issuedDate: '', returnedDate: '', returnRequired: false,
    exchangedFromOrderId: '', exchangedFromArticleName: '', exchangedToOrderId: '', exchangedToArticleName: '',
  }
  const [year, month, day] = orderDate.split('-')
  const change = (field, label, to) => ({ field, label, from: '', to })
  const changes = [
    change('quantity', 'Menge', String(order.quantity)),
    change('status', 'Status', order.status),
    change('orderDate', 'Datum', day + '.' + month + '.' + year),
    change('source', 'Erfasst über', 'Bestell-API'),
  ]
  if (order.comment) changes.push(change('comment', 'Kommentar', order.comment))
  return { order, changes, stockAfter }
}
