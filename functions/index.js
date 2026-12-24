import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { defineSecret, defineString } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { dispatch } from './api.js'
import { createRepository } from './repository.js'

initializeApp()
const tokenDigest = defineSecret('ORDER_API_TOKEN_SHA256')
const serviceAccount = defineString('ORDER_API_SERVICE_ACCOUNT')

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
  const result = await dispatch({
    method: req.method,
    path: req.path,
    authorization: req.get('Authorization'),
    idempotencyKey: req.get('Idempotency-Key'),
    contentType: req.get('Content-Type'),
    body: req.body,
    rawSize: req.rawBody?.length ?? 0,
  }, tokenDigest.value(), createRepository(getFirestore()))
  res.status(result.status).json(result.body)
})
