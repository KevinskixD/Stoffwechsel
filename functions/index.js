import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { defineSecret, defineString } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { error as logError } from 'firebase-functions/logger'
import { DEDICATED_ACCOUNT_PATTERN, dispatch, isDedicatedServiceAccount, safeErrorDetails } from './api.js'
import { createRepository } from './repository.js'

initializeApp()
const tokenDigest = defineSecret('ORDER_API_TOKEN_SHA256')
const serviceAccount = defineString('ORDER_API_SERVICE_ACCOUNT', {
  description: 'Dedicated service account for the order API (not a default service account).',
  input: { text: {
    validationRegex: DEDICATED_ACCOUNT_PATTERN,
    validationErrorMessage: 'Use stoffwechsel-order-api@<project-id>.iam.gserviceaccount.com',
  } },
})

export const orderApi = onRequest({
  region: 'europe-west1',
  serviceAccount,
  secrets: [tokenDigest],
  invoker: 'public', // API bearer authentication is enforced before any database access.
  cors: false,
  minInstances: 0,
  maxInstances: 1,
  concurrency: 5,
  timeoutSeconds: 30,
  memory: '256MiB',
}, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  res.set('X-Content-Type-Options', 'nosniff')
  let result
  try {
    // Parameter prompt validation does not cover every noninteractive deployment path.
    // Refuse all operations if the runtime configuration is absent or invalid.
    if (!isDedicatedServiceAccount(serviceAccount.value())) {
      logError('Order API configuration invalid', { category: 'service_account' })
      return res.status(503).json({ error: 'configuration_unavailable', message: 'Bestell-API vorübergehend nicht verfügbar.' })
    }
    result = await dispatch({
      method: req.method,
      path: req.path,
      authorization: req.get('Authorization'),
      idempotencyKey: req.get('Idempotency-Key'),
      contentType: req.get('Content-Type'),
      body: req.body,
      rawSize: req.rawBody?.length ?? 0,
    }, tokenDigest.value(), createRepository(getFirestore()), (details) => logError('Order API request failed', details))
  } catch (error) {
    logError('Order API initialization failed', safeErrorDetails(req.path, error))
    result = { status: 500, body: { error: 'internal_error', message: 'Bestell-API vorübergehend nicht verfügbar.' } }
  }
  res.status(result.status).json(result.body)
})
