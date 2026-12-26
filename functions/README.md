# Stoffwechsel – Bestell-API (v1)

Separater, serverseitiger HTTPS-Endpunkt für einen autorisierten Bestell-Assistenten. Keine Änderung der bestehenden Firebase-Authentifizierung, Firestore-Regeln, Hosting-Seite oder Lieferantenprozesse. **Separat bereitstellbar; den tatsächlichen Deployment-Stand in der Firebase Console prüfen.** Die API kann nur aktive Personen/Artikel suchen und reguläre Bestellungen erfassen. Sie bietet keinen generischen Datenbankzugriff.

## Verwendung

Alle Aufrufe sind HTTPS-POSTs mit `Content-Type: application/json` und `Authorization: Bearer <Token>`. Suchbegriffe stehen im Body (nicht in der URL). Datensparsame Treffer enthalten keine Personalnummern; es werden maximal 20 Treffer pro Suche geliefert. Bei mehreren Treffern oder `truncated: true` muss der Assistent die Auswahl klären oder die Suche verfeinern. Keine automatische Auswahl anhand unsicherer Namensähnlichkeit. Bei gleichlautenden aktiven Namen wird `ambiguous: true` ohne auswählbare ID zurückgegeben; auch die Bestelltransaktion lehnt diese Personen mit `ambiguous_employee` ab. In diesem Fall im bestehenden Formular zuordnen. Suchbegriffe müssen mindestens ein Wort mit zwei Buchstaben/Ziffern enthalten.

| Pfad relativ zur Function-URL | JSON-Body |
| --- | --- |
| `/v1/employees/search` | `{"query":"Max Mustermann"}` |
| `/v1/articles/search` | `{"query":"Uniformpolo","size":"XS"}` (Größe optional, bei Angabe exakt) |
| `/v1/orders` | `{"employeeId":"<Treffer-ID>","articleId":"<Treffer-ID>","quantity":1,"comment":"optional"}` |

Bei Bestellung zusätzlich einen eindeutigen `Idempotency-Key` als Header übergeben (z. B. eine UUID). Bei Netzwerkfehlern denselben Schlüssel und dieselbe Nutzlast wiederverwenden; nicht automatisch eine neue Anfrage-ID erzeugen. Antwort: 201 bei Neuanlage, 200 bei Wiederholung derselben Bestellung. 409 bei geänderter Nutzlast unter gleicher Anfrage-ID oder nach Löschung. Der Server übernimmt Namen, Artikelnummer, Größe, Startstatus und Abholort aus Firestore und setzt das heutige Datum in Europe/Vienna. Bestellung, Bestellverlauf und Bestandsänderung werden atomar geschrieben. Ist in der App unter „Einstellungen → Zeiterfassung“ ein Minutenwert größer 0 gesetzt, entsteht in derselben Transaktion ein Zeiteintrag (`timeEntries/order_<Bestell-ID>`); Wiederholungen zählen nicht doppelt.

- Fehlender/ungültiger Schlüssel: 401. Nie mit einem Backup- oder Dienstkontoschlüssel zugreifen.
- `negative_stock`: Der Assistent muss den drohenden negativen Bestand nennen und die ausdrückliche Bestätigung einholen. Danach mit `confirmNegativeStock: true` erneut aufrufen (gleicher Schlüssel, sofern die unveränderte Anfrage vorher eindeutig mit 409 abgelehnt wurde).
- `special_article`: Leihgaben und Dienstschuhe bleiben in v1 im bestehenden Formular, da dort eigene Rückgabe-/Anspruchslogik besteht.
- Keine Statusänderungen, Löschungen, Nachrichten, Lieferantenbestellungen, Hintergrundjobs oder Datenexporte. Keine Bestandsänderung, falls die Anfrage fehlschlägt. Bestehende Status-Konfiguration wird respektiert (genau ein aktiver semantischer Startstatus `to_order` bzw. Legacy-Status `Zu Bestellen`).

## Lokale Tests

`npm ci --prefix functions` und `npm test --prefix functions` (Node.js 24 LTS, mindestens 24.12). Tests ersetzen Firestore durch Testdaten und berühren keine echten Mitarbeiter-/Bestelldaten. Zusätzlich existiert ein Integrationstest gegen den echten lokalen Firestore- und Functions-Emulator. Nie mit einem Produktivprojekt ausführen. In einem frischen, separaten Checkout (keine bestehenden lokalen Secrets überschreiben), Node 24 (mindestens 24.12) und Java-Version passend zur Firebase CLI nutzen:

```sh
printf '%s\n' 'ORDER_API_SERVICE_ACCOUNT=stoffwechsel-order-api@demo-stoffwechsel-order-api.iam.gserviceaccount.com' > functions/.env.local
printf 'ORDER_API_TOKEN_SHA256=%s\n' "$(node -e "console.log(require('node:crypto').createHash('sha256').update('e'.repeat(64)).digest('hex'))")" > functions/.secret.local
firebase emulators:exec --project demo-stoffwechsel-order-api --config firebase.emulator.json --only firestore,functions "npm run test:emulator --prefix functions"
```

Falls die Functions-Emulator-Runtime aufgrund eingeschränkter Unix-Sockets nicht starten kann, lässt sich derselbe HTTP-Handler lokal via Express gegen den Firestore-Emulator prüfen (keine Prüfung des Firebase-Runtime-Wrappers):

```sh
firebase emulators:exec --project demo-stoffwechsel-order-api --config firebase.emulator.json --only firestore "ORDER_API_TEST_HTTP_HARNESS=1 npm run test:emulator --prefix functions"
```

Der Token und die Kontoadresse sind ausschließlich synthetische Fixtures; der Test verweigert andere Projekt-IDs und Emulator-Adressen. Die lokale Konfiguration ist nicht für Deployments vorgesehen. Vor Produktivfreigabe zusätzlich tatsächliche IAM- und Secret-Konfiguration in einem separaten Testprojekt verifizieren. Einen echten Testauftrag nur mit ausdrücklicher Freigabe erstellen.

## Bewusste Freigabe / Deployment (nicht Teil des normalen Hosting-Deployments)

Die Cloud Functions benötigen den [Blaze-Tarif](https://firebase.google.com/docs/functions/get-started); beim kleinen Volumen kann die Nutzung im kostenlosen Kontingent liegen, aber ein Null-Euro-Betrieb ist nicht garantiert. Die Funktion skaliert auf 0, ist auf eine Instanz begrenzt und hat keine automatischen Trigger. Instanzlimit ist kein Kostenlimit; vor Freigabe Budgetwarnungen und Monitoring konfigurieren. Die folgenden Schritte erst nach Freigabe durch den Projektinhaber.

1. Eigenes Dienstkonto mit dem Kontonamen `stoffwechsel-order-api` in Google Cloud für diese Function erstellen (nur Firestore-Lese-/Schreibzugriff, z. B. `roles/datastore.user`, sowie Zugriff auf genau das benötigte Secret). Keine JSON-Dienstkontoschlüssel erzeugen. Beim Deployment die E-Mail `stoffwechsel-order-api@<project-id>.iam.gserviceaccount.com` des dedizierten Kontos als Parameter `ORDER_API_SERVICE_ACCOUNT` angeben. Admin SDK umgeht Firestore-Regeln; die API-Validierung und abgesicherte App-Berechtigung sind daher zwingend. Firestore-IAM ist datenbankweit; externe Clients erhalten nie Zugriff auf das Dienstkonto.
2. Kryptografisch zufälligen 256-Bit-Token (64 kleine Hex-Zeichen) im sicheren Passwort-/Secret-Speicher anlegen. Nur SHA-256-Digest des Tokens (64 kleine Hex-Zeichen, ohne Zeilenumbruch des Tokens) in Cloud Secret Manager als `ORDER_API_TOKEN_SHA256` hinterlegen, z. B. mit `firebase functions:secrets:set ORDER_API_TOKEN_SHA256 --project <test-project>`. Kein Token in Chat, Git, Vite-Variablen, URL oder Shell-Historie; niemals in den Client ausliefern. Rotation: neuen zufälligen Token/Digest hinterlegen, Function neu bereitstellen, alten Client-Key entfernen. Bei Verlust sofort Function sperren bzw. Secret rotieren und neu bereitstellen.
3. Separat deployen: `firebase deploy --config firebase.api.json --only functions:order-api:orderApi --project <test-project>`. Die bestehende `firebase.json` enthält absichtlich keine Functions, damit normale Hosting-Deployments diese Schnittstelle nicht automatisch freigeben. Die Function ist auf HTTPS erreichbar, authentifiziert jedoch jede Anfrage vor Datenbankoperationen selbst. Fehlkonfigurationen des Dienstkontos werden abgewiesen; unerwartete Fehler werden ausschließlich mit festen Routen und numerischen Fehlercodes protokolliert, ohne personenbezogene Daten, Schlüssel oder Rohfehler. Kein CORS für Browserclients.
4. Eine tatsächliche Integration benötigt zusätzlich einen sicheren serverseitigen HTTP-/MCP-Client, der den eingeschränkten Token aus einem Secret-Speicher verwendet. Die API selbst ist keine direkt installierbare ChatGPT-Integration; weder ein ChatGPT-Abonnement noch die Browser-Anmeldung stellen diesen Client automatisch bereit. Bis dies verfügbar ist, weiter das bestehende Formular verwenden.

Dokumentation: [HTTP Functions](https://firebase.google.com/docs/functions/http-events), [Secrets](https://firebase.google.com/docs/functions/config-env), [Transaktionen](https://firebase.google.com/docs/firestore/manage-data/transactions).
