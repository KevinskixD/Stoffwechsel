// Firestore-Backup ohne Browser: schreibt dieselbe JSON-Struktur wie der Export in der App
// (src/features/backup/api.ts, BackupData / BACKUP_SCHEMA_VERSION), sodass die Datei über
// "Backup wiederherstellen" in der App wieder eingespielt werden kann.
//
// Aufruf:
//   node backup.mjs             -> Backup jetzt erstellen (überschreibt nur die Datei des heutigen Tages)
//   node backup.mjs --if-due    -> nur erstellen, wenn seit dem letzten Freitag noch keins existiert
//
// Konfiguration über Umgebungsvariablen (setzt scripts/backup/install.sh in den launchd-Job):
//   BACKUP_DIR            Zielordner (Pflicht)
//   SERVICE_ACCOUNT_FILE  Pfad zum Service-Account-Schlüssel (Default: neben diesem Skript)
//
// Es werden niemals alte Backups gelöscht.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cert, initializeApp } from 'firebase-admin/app'
import { Timestamp, getFirestore } from 'firebase-admin/firestore'

// MUSS mit src/types/backup.ts (BACKUP_SCHEMA_VERSION) und COLLECTION_KEYS in
// src/features/backup/api.ts übereinstimmen.
const SCHEMA_VERSION = 3
const COLLECTIONS = [
  'employees',
  'articles',
  'orderStatuses',
  'orders',
  'orderHistory',
  'pickupLocations',
  'starterKitCategories',
  'timeEntries',
]
const SINGLETONS = ['notificationSettings', 'bestellFormularSettings', 'orderListSettings', 'timeTrackingSettings']
const SINGLETON_DOC_ID = 'default'
// Interne Verwaltungs-Collection, bewusst nicht Teil von Backups.
const IGNORED_COLLECTIONS = new Set(['appMeta'])

const FILE_PREFIX = 'uniformverwaltung-backup-'
const FILE_PATTERN = /^uniformverwaltung-backup-(\d{4}-\d{2}-\d{2})\.json$/

const here = path.dirname(fileURLToPath(import.meta.url))

function notify(message) {
  try {
    execFileSync('osascript', [
      '-e',
      `display notification ${JSON.stringify(message)} with title "Stoffwechsel-Backup"`,
    ])
  } catch {
    // Benachrichtigung ist nur Komfort
  }
}

function localDateString(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Datum (YYYY-MM-DD) des jüngsten Freitags, heute eingeschlossen. */
function mostRecentFriday(now) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  d.setDate(d.getDate() - ((d.getDay() - 5 + 7) % 7))
  return localDateString(d)
}

function newestBackupDate(dir) {
  if (!existsSync(dir)) return null
  const dates = readdirSync(dir)
    .map((name) => FILE_PATTERN.exec(name)?.[1])
    .filter(Boolean)
    .sort()
  return dates.length > 0 ? dates[dates.length - 1] : null
}

/** Spiegelt docToRecord() aus der App: nur createdAt/updatedAt sind Timestamps -> ISO-String. */
function toRecord(id, data) {
  const record = { id, ...data }
  for (const key of ['createdAt', 'updatedAt']) {
    if (record[key] instanceof Timestamp) record[key] = record[key].toDate().toISOString()
  }
  return record
}

async function main() {
  const backupDir = process.env.BACKUP_DIR
  if (!backupDir) throw new Error('BACKUP_DIR ist nicht gesetzt.')
  const keyFile = process.env.SERVICE_ACCOUNT_FILE ?? path.join(here, 'service-account.json')
  if (!existsSync(keyFile)) throw new Error(`Service-Account-Schlüssel fehlt: ${keyFile}`)
  // Zielordner muss bereits existieren (z. B. OneDrive noch nicht eingehängt -> lieber Fehler
  // als ein Backup an einem Ort, der nie synchronisiert wird).
  if (!existsSync(backupDir)) throw new Error(`Zielordner existiert nicht: ${backupDir}`)

  const now = new Date()
  if (process.argv.includes('--if-due')) {
    const newest = newestBackupDate(backupDir)
    const due = mostRecentFriday(now)
    if (newest !== null && newest >= due) {
      console.log(`[${now.toISOString()}] Nicht fällig (neuestes Backup: ${newest}, letzter Freitag: ${due}).`)
      return
    }
  }

  initializeApp({ credential: cert(JSON.parse(readFileSync(keyFile, 'utf8'))) })
  const db = getFirestore()

  const unknown = (await db.listCollections()).map((c) => c.id).filter((id) => !COLLECTIONS.includes(id) && !SINGLETONS.includes(id) && !IGNORED_COLLECTIONS.has(id))

  // Nur-Lese-Transaktion: alle Collections stammen vom selben Zeitpunkt, auch wenn währenddessen
  // in der App gearbeitet wird (sonst passen z. B. Bestellungen und Lagerbestand nicht zusammen).
  const { collections, singletons } = await db.runTransaction(
    async (tx) => {
      const collections = {}
      for (const name of COLLECTIONS) {
        const snapshot = await tx.get(db.collection(name))
        collections[name] = snapshot.docs.map((d) => toRecord(d.id, d.data()))
      }
      const singletons = {}
      for (const name of SINGLETONS) {
        const snap = await tx.get(db.collection(name).doc(SINGLETON_DOC_ID))
        singletons[name] = snap.exists ? toRecord(snap.id, snap.data()) : null
      }
      return { collections, singletons }
    },
    { readOnly: true },
  )

  const data = { schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), collections, singletons }
  const target = path.join(backupDir, `${FILE_PREFIX}${localDateString(now)}.json`)
  const tmp = `${target}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  renameSync(tmp, target) // atomar: OneDrive sieht nie eine halbe Datei

  const counts = COLLECTIONS.map((n) => `${n}: ${collections[n].length}`).join(', ')
  console.log(`[${now.toISOString()}] Backup geschrieben: ${target} (${counts})`)
  if (unknown.length > 0) {
    const msg = `Collections nicht im Backup enthalten: ${unknown.join(', ')} - backup.mjs und backup/api.ts ergänzen!`
    console.warn(msg)
    notify(msg)
  }
}

main().catch((error) => {
  console.error(`[${new Date().toISOString()}] FEHLER:`, error)
  notify(`Backup fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
