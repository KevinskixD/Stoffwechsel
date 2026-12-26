export type ChangeType = 'neu' | 'verbessert' | 'fix' | 'hinweis'

export interface ChangelogChange {
  type: ChangeType
  text: string
}

export interface ChangelogEntry {
  version: string
  date: string // YYYY-MM-DD
  changes: ChangelogChange[]
}

/**
 * Versionshistorie, neueste zuerst. Der erste Eintrag ist die aktuelle Version.
 *
 * Bei jedem Release wird die Version in package.json erhöht und hier ein neuer
 * Eintrag mit den für Anwender relevanten Änderungen vorangestellt.
 */
export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: '0.1.23',
    date: '2026-12-26',
    changes: [
      { type: 'neu', text: 'Zeiterfassung: fixer Minutenwert pro Erfassungsvorgang, Monats- und Jahressummen, manuelle Einträge, Übernahme bestehender Bestellungen und Stundenliste als Excel.' },
      { type: 'hinweis', text: 'Die Erfassung startet erst, wenn unter Einstellungen → Zeiterfassung ein Minutenwert gesetzt ist.' },
      { type: 'verbessert', text: 'Datensicherung enthält jetzt auch die Zeiteinträge und deren Einstellung.' },
    ],
  },
  {
    version: '0.1.22',
    date: '2026-12-24',
    changes: [
      { type: 'fix', text: 'Bestell-API: Deployment-Befehl auf den separaten Firebase-Codebase order-api abgestimmt; Dokumentation korrigiert.' },
    ],
  },
  {
    version: '0.1.21',
    date: '2026-12-24',
    changes: [
      { type: 'hinweis', text: 'Bestell-API: Betriebs-, Sicherheits- und Entwicklerdokumentation aktualisiert; getrennte Bereitstellung im Blaze-Tarif und sichere Anbindung beschrieben.' },
    ],
  },
  {
    version: '0.1.20',
    date: '2026-12-24',
    changes: [
      { type: 'fix', text: 'Bestell-API: Laufzeit auf Node.js 24 LTS abgestimmt, damit alle Firebase-Abhängigkeiten die unterstützte Node-Version verwenden. Strenge Versionsprüfung im API-CI.' },
    ],
  },
  {
    version: '0.1.19',
    date: '2026-12-24',
    changes: [
      { type: 'fix', text: 'Bestell-API: Uneindeutige Mitarbeitenden-Namen und zu kurze Suchbegriffe werden abgewiesen. Dienstkontokonfiguration, datensparsame Fehlerprotokollierung und Ausschluss von Schlüsseldateien wurden abgesichert.' },
      { type: 'verbessert', text: 'Zusätzliche automatisierte Tests für Bestell-API, Lagerbestand und Schutz vor doppelter Bestellung. Die API ist weiterhin nicht produktiv aktiviert.' },
    ],
  },
  {
    version: '0.1.18',
    date: '2026-12-24',
    changes: [
      { type: 'neu', text: 'Vorbereitung einer separat aktivierbaren Bestell-API: aktive Mitarbeiter und Artikel suchen und reguläre Bestellungen mit Verlauf und Lagerbestand erfassen. Die Schnittstelle ist noch nicht produktiv aktiviert.' },
    ],
  },
  {
    version: '0.1.17',
    date: '2026-12-20',
    changes: [
      { type: 'verbessert', text: 'Etikettenliste: Es gibt jetzt eine Zeile pro Stück statt pro Person – hat jemand mehrere Artikel (oder Menge 2 und mehr), steht der Name entsprechend oft in der Datei, damit jeder Artikel einzeln beschriftet werden kann. Die Spalte „Anzahl“ entfällt.' },
    ],
  },
  {
    version: '0.1.16',
    date: '2026-12-20',
    changes: [
      { type: 'neu', text: 'Bestellliste: „Etikettenliste exportieren“ erzeugt eine Excel-Datei mit allen gelieferten Bestellungen – eine Zeile pro Person (Name, Artikel, Anzahl), z. B. als Datenquelle für den Etikettendrucker. Der Button lässt sich unter „Aktionsbuttons“ ausblenden.' },
    ],
  },
  {
    version: '0.1.15',
    date: '2026-12-16',
    changes: [
      { type: 'fix', text: 'Bestellliste: Der Filter nach Mitarbeiter bzw. Artikel funktioniert wieder (fehlende Firestore-Indizes ergänzt). Schlägt eine Abfrage fehl, erscheint ein Hinweis statt einer leeren Liste.' },
      { type: 'fix', text: 'Bestellliste: Der Status-Filter zeigt immer den gewählten Wert, und nach dem Löschen der letzten Bestellung einer Seite bleibt die Anzeige gültig.' },
      { type: 'verbessert', text: 'Bestellliste: Hinweis, wenn nur die neuesten 2000 Bestellungen geladen werden.' },
      { type: 'verbessert', text: 'Suche: „Mueller“ findet „Müller“ (und umgekehrt), „Strasse“ findet „Straße“. Die Suche in Auswahlfeldern und Artikellisten arbeitet wortweise; Personalnummer, Größe, Abholort und Kommentar sind durchsuchbar.' },
      { type: 'neu', text: 'Listen (Bestellungen, Artikel, Mitarbeiter): Spalten sind sortierbar; Filter und Suche bleiben in der Adresse erhalten und nach Speichern/Abbrechen im Formular erhalten; „Filter zurücksetzen“.' },
      { type: 'neu', text: 'Bestellliste: Neue Filter „Abholort“ und „Leihgaben“ sowie Schnellauswahl „Letzte 30 Tage / Dieses Jahr / Letztes Jahr“ (auch im Verlauf).' },
    ],
  },
  {
    version: '0.1.14',
    date: '2026-11-29',
    changes: [
      { type: 'neu', text: 'Dienstschuhe: Artikel können als „Dienstschuh“ markiert werden (Artikelformular oder Sammelaktion in der Artikelliste).' },
      { type: 'neu', text: 'Mitarbeiterliste: Neue Spalten „Letzte Dienstschuhe“ und „Nächster Anspruch ab“ (Bestelldatum + 4 Jahre) mit Filter „Anspruch besteht / Gesperrt / Noch nie bestellt“.' },
      { type: 'neu', text: 'Bestellformular: Warnung, wenn für einen Mitarbeiter noch kein neuer Dienstschuh-Anspruch besteht (Bestellung bleibt trotzdem möglich).' },
      { type: 'hinweis', text: 'Dienstschuhe: Bestehende Schuhartikel einmalig über „Als Dienstschuh markieren“ kennzeichnen. Umtausch-Bestellungen starten den Anspruch nicht neu.' },
    ],
  },
  {
    version: '0.1.13',
    date: '2026-11-12',
    changes: [
      { type: 'fix', text: 'Artikelliste: Die Auswahl enthält nur noch sichtbare Zeilen – ausgeblendete Artikel werden von Sammelaktionen nicht mehr miterfasst.' },
      { type: 'fix', text: 'Artikelliste: Die Spalten Bestand und Selbstbehalt springen beim Suchen nicht mehr ein und aus; das Bearbeitungsfeld der Bezeichnung nutzt wieder die volle Breite.' },
      { type: 'verbessert', text: 'Artikelliste: Die Status-Spalte erscheint nur noch bei „Alle“; „Aktivieren“/„Deaktivieren“ werden nur angeboten, wenn sie etwas bewirken.' },
      { type: 'verbessert', text: 'Mitarbeiterliste: Status-Filter (Aktiv/Inaktiv/Alle) wie in der Artikelliste statt Checkbox.' },
    ],
  },
  {
    version: '0.1.12',
    date: '2026-11-07',
    changes: [
      { type: 'verbessert', text: 'Artikelliste: Größe und Abholort stehen jetzt direkt nach der Bezeichnung; Bestand, Selbstbehalt und Status werden nur angezeigt, wenn sie Informationen enthalten.' },
      { type: 'verbessert', text: 'Artikelliste: Leihgaben sind direkt an der Artikelbezeichnung markiert statt in einer eigenen Spalte.' },
      { type: 'verbessert', text: 'Bestellliste: Lange Kommentare machen die Artikel-Spalte nicht mehr so breit, Menge und Status bleiben besser sichtbar.' },
    ],
  },
  {
    version: '0.1.11',
    date: '2026-11-07',
    changes: [
      { type: 'neu', text: 'In der Artikelliste können mehrere ausgewählte Artikel gemeinsam aktiviert oder deaktiviert werden.' },
      { type: 'verbessert', text: 'Deaktivierte Artikel werden bei der Basisausrüstungs-Bestellung nicht mehr zur Auswahl angeboten.' },
    ],
  },
  {
    version: '0.1.10',
    date: '2026-10-31',
    changes: [
      { type: 'neu', text: 'In der Bestellliste kann der Status mehrerer ausgewählter Bestellungen gemeinsam geändert werden.' },
      { type: 'hinweis', text: 'Leihgaben behalten ihren Status „Ausgegeben“ und werden bei der gemeinsamen Statusänderung übersprungen.' },
    ],
  },
  {
    version: '0.1.9',
    date: '2026-10-31',
    changes: [
      { type: 'neu', text: 'Der Mailtext zur Bestellliste enthält jetzt die Kommentare der Bestellungen als eigenen Abschnitt „Anmerkungen“.' },
      { type: 'fix', text: 'Der Hinweistext „aktive Artikel“ im Dashboard ist im Dark Mode wieder gut lesbar.' },
      { type: 'hinweis', text: 'Die Anwendung ist jetzt auch außerhalb des Heimnetzes erreichbar; der Zugriff bleibt auf das autorisierte Google-Konto beschränkt.' },
    ],
  },
  {
    version: '0.1.8',
    date: '2026-09-27',
    changes: [
      { type: 'neu', text: 'Mitarbeiter mit offenen Leihgaben können mit einer anpassbaren Rückgabebitte informiert werden.' },
      { type: 'verbessert', text: 'Nach dem Informieren verschwindet die Leihgabe aus der Benachrichtigungsliste; die Bestellung zeigt „Erinnert am“ mit Datum.' },
      { type: 'verbessert', text: 'Retourniertes Leihgewand wird in der Bestellübersicht als „Retourniert“ angezeigt.' },
    ],
  },
  {
    version: '0.1.7',
    date: '2026-09-27',
    changes: [
      { type: 'verbessert', text: 'Die Artikelauswahl der Basisausrüstung bleibt auch bei langen Bezeichnungen übersichtlich.' },
    ],
  },
  {
    version: '0.1.6',
    date: '2026-09-18',
    changes: [
      { type: 'verbessert', text: 'Vor dem Zusammenführen zeigt eine Vorschau alle betroffenen Bestellungen und Leihgaben.' },
    ],
  },
  {
    version: '0.1.5',
    date: '2026-09-18',
    changes: [
      { type: 'neu', text: 'Doppelte Mitarbeiter können zusammengeführt werden; Bestellungen und Leihgaben werden übernommen.' },
      { type: 'verbessert', text: 'Der Bestellverlauf dokumentiert die Übernahme bei einer Mitarbeiterzusammenführung.' },
    ],
  },
  {
    version: '0.1.4',
    date: '2026-09-18',
    changes: [
      { type: 'neu', text: 'Leihgaben erhalten automatisch den reservierten Status „Ausgegeben“.' },
      { type: 'neu', text: 'Bei einer Ausgabe kann festgelegt werden, ob eine Rückgabe erforderlich ist.' },
    ],
  },
  {
    version: '0.1.3',
    date: '2026-09-18',
    changes: [
      { type: 'neu', text: 'Artikel können als Leihgewand geführt, ausgegeben und im selben Eintrag retourniert werden.' },
      { type: 'verbessert', text: 'Ausgabe- und Rückgabedatum sowie die Rückgabe sind direkt in der Bestellübersicht sichtbar.' },
    ],
  },
  {
    version: '0.1.2',
    date: '2026-09-18',
    changes: [
      { type: 'neu', text: 'Nach dem Erstellen einer Bestelldatei steht ein kopierfertiger Mailtext bereit.' },
      { type: 'fix', text: 'Umtausche können bereits nach der Information zur Abholung erfasst werden.' },
    ],
  },
  {
    version: '0.1.1',
    date: '2026-09-11',
    changes: [
      { type: 'fix', text: 'Abholbereit-Notifizierungen verwenden nun den aktuell am Artikel hinterlegten Abholort.' },
      { type: 'fix', text: 'Umbenannte Abholorte und Status werden zuverlässig in betroffenen Artikeln und Bestellungen übernommen.' },
      { type: 'fix', text: 'Abgleichaktionen für Bestellungen berücksichtigen nun alle aktiven Filter, einschließlich Status und Suche.' },
      { type: 'verbessert', text: 'Umbenannte Standardstatus behalten ihre Funktion für Bestelldatum, Dashboard und Umtausch.' },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-09-08',
    changes: [
      { type: 'neu', text: 'Versionshistorie zeigt neue Funktionen, Verbesserungen und Hinweise direkt in der Anwendung.' },
      { type: 'verbessert', text: 'Gespeicherte Bestellformular-Vorlagen können wieder heruntergeladen werden.' },
      { type: 'hinweis', text: 'Die Lieferschein-Prüfung steht nicht mehr zur Verfügung.' },
    ],
  },
  {
    version: '0.0.0',
    date: '2026-09-08',
    changes: [
      { type: 'neu', text: 'Neue Versionshistorie mit allen zukünftigen Neuerungen, Verbesserungen und Fehlerbehebungen.' },
      { type: 'hinweis', text: 'Diese erste Entwicklungsversion fasst den bestehenden Funktionsumfang der Uniformverwaltung zusammen.' },
    ],
  },
]
