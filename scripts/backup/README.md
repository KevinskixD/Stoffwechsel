# Wöchentliches lokales Backup

`backup.mjs` liest per Firebase Admin SDK alle Collections und schreibt eine JSON-Datei im selben
Format wie der Export in der App (`uniformverwaltung-backup-YYYY-MM-DD.json`). Sie lässt sich in der
App über „Backup wiederherstellen" einspielen. Alte Backups werden nie gelöscht.

Ein launchd-Job (`de.stoffwechsel.backup`) startet das Skript täglich um 12:00 und beim Anmelden mit
`--if-due`: es legt nur dann ein Backup an, wenn seit dem letzten Freitag noch keins existiert. Ein
verpasster Freitag (Mac aus/Schlaf) wird dadurch am nächsten Lauf nachgeholt. Der Mac muss laufen.

## Einrichten (einmalig)

1. Firebase Console → Projekteinstellungen → Dienstkonten → „Neuen privaten Schlüssel generieren".
2. Die Datei als `~/Library/Application Support/Stoffwechsel-Backup/service-account.json` ablegen.
   Der Schlüssel umgeht die Firestore-Rules und hat Vollzugriff: nie ins Repo, nie weitergeben.
3. `scripts/backup/install.sh` ausführen (Zielordner per `BACKUP_DIR=…` überschreibbar;
   er bleibt bei späteren Läufen erhalten).
4. Testen: `launchctl kickstart -k gui/$(id -u)/de.stoffwechsel.backup`, dann
   `~/Library/Application Support/Stoffwechsel-Backup/backup.log` prüfen.

Entfernen: `scripts/backup/install.sh uninstall`.

## Pflege

Kommt eine neue Collection hinzu, muss sie in `COLLECTIONS`/`SINGLETONS` in `backup.mjs` **und** in
`src/features/backup/api.ts` ergänzt werden. Das Skript meldet unbekannte Collections per Log und
macOS-Benachrichtigung. Nach Änderungen an `backup.mjs` `install.sh` erneut ausführen (kopiert das Skript).

Die Abhängigkeiten sind über `package-lock.json` fixiert (`npm ci`). Aktualisieren: in `scripts/backup`
`npm update` ausführen, Lockfile committen, `install.sh` erneut ausführen.
