export function HelpPage() {
  return (
    <div className="mx-auto max-w-2xl p-6">
      <h1 className="mb-4 text-xl font-semibold text-gray-900">Hilfe</h1>
      <div className="space-y-4 rounded-xl border border-black/[0.08] bg-surface p-6 text-sm text-gray-700">
        <p>
          <strong>Mitarbeiter</strong> und <strong>Artikel</strong> sind die Stammdaten der App — sie werden im
          Bestellformular per Dropdown ausgewählt, damit keine Tippfehler entstehen. Ein Eintrag kann deaktiviert
          statt gelöscht werden; bestehende Bestellungen bleiben davon unberührt.
        </p>
        <p>
          <strong>Bestellstatus</strong> lässt sich unter „Einstellungen" frei verwalten (umbenennen, sortieren,
          deaktivieren). Neue Bestellungen übernehmen automatisch den aktuellen Status-Namen.
        </p>
        <p>
          <strong>Excel-Import</strong> steht auf jeder Liste zur Verfügung: Datei hochladen, Spalten den Feldern
          zuordnen, Vorschau prüfen, importieren. Fehlerhafte Zeilen werden einzeln ausgewiesen; der Rest wird
          trotzdem übernommen.
        </p>
        <p>
          <strong>Etikettenliste:</strong> In der Bestellliste exportiert „Etikettenliste exportieren“ alle Bestellungen
          mit dem Status „Geliefert“ als Excel – eine Zeile pro Stück mit Name und Artikel. Hat jemand mehrere
          Artikel (oder Menge 2 und mehr), steht sein Name entsprechend oft in der Datei. Die Datei dient als
          Datenquelle für den Etikettendrucker; Leihgaben sind nicht enthalten, der Status bleibt unverändert.
        </p>
        <p>
          <strong>Dienstschuhe:</strong> Artikel mit der Markierung „Dienstschuh“ lösen einen Anspruch von 4 Jahren aus.
          In der Mitarbeiterliste siehst du pro Person die letzte Bestellung und den nächsten Anspruch (Bestelldatum
          + 4 Jahre). Umtausch-Bestellungen zählen nicht. Bestellst du früher, erscheint nur eine Warnung.
        </p>
        <p>
          <strong>Zeiterfassung:</strong> Unter „Einstellungen → Zeiterfassung“ legst du die Minuten pro
          Erfassungsvorgang fest (0 = aus). Jede neue Bestellung, jeder Umtausch und jede Bestellung per Bestell-API
          zählt einmal, eine Basisausrüstung ebenfalls nur einmal. Leihgaben und Excel-Importe zählen nicht
          automatisch. Wird eine bereits erfasste Bestellung gelöscht,
          bleibt ihre Zeit erhalten; vor der Übernahme gelöschte Bestellungen können nicht mehr nachgetragen werden. Unter „Zeiterfassung“ siehst du Monats- und
          Jahressummen, trägst andere Tätigkeiten manuell ein, übernimmst ältere Bestellungen und exportierst die
          Stundenliste als Excel. Automatische Einträge setzt du zum Ausschließen auf 0 Minuten.
        </p>
      </div>
    </div>
  )
}
