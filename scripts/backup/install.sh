#!/bin/zsh
# Richtet das wöchentliche Backup als macOS-launchd-Job ein (idempotent, kann erneut ausgeführt werden).
#   scripts/backup/install.sh            -> installieren/aktualisieren
#   scripts/backup/install.sh uninstall  -> Job entfernen (Backups und Schlüssel bleiben)
set -euo pipefail

SRC="${0:A:h}"
APP_DIR="$HOME/Library/Application Support/Stoffwechsel-Backup"
LABEL="de.stoffwechsel.backup"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DEFAULT_BACKUP_DIR="$HOME/Library/CloudStorage/OneDrive-Persönlich/Dokumente/11_Rotes Kreuz/Bekleidungsreferat/Backup-Stoffwechsel"
DOMAIN="gui/$(id -u)"

xml_escape() {
  print -rn -- "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'
}

# bootout kehrt zurück, bevor ein laufender Job beendet ist; ein sofortiges bootstrap würde dann scheitern.
unload_job() {
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  for _ in {1..60}; do
    launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1 || return 0
    sleep 0.5
  done
  echo "Der laufende Job ließ sich nicht beenden. Bitte install.sh später erneut ausführen."
  return 1
}

if [[ "${1:-}" == "uninstall" ]]; then
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Job entfernt. Skript, Schlüssel und Backups bleiben erhalten."
  exit 0
fi

NODE="$(command -v node)" || { echo "node nicht gefunden"; exit 1; }
# Zielordner: Umgebungsvariable, sonst der bereits eingerichtete, sonst der Standard.
if [[ -z "${BACKUP_DIR:-}" && -f "$PLIST" ]]; then
  BACKUP_DIR="$(/usr/libexec/PlistBuddy -c 'Print :EnvironmentVariables:BACKUP_DIR' "$PLIST" 2>/dev/null)" || BACKUP_DIR=""
fi
BACKUP_DIR="${BACKUP_DIR:-$DEFAULT_BACKUP_DIR}"
[[ -d "$BACKUP_DIR" ]] || { echo "Zielordner existiert nicht: $BACKUP_DIR"; exit 1; }

# Skript außerhalb von ~/Documents ablegen: launchd-Jobs dürfen dort ohne Sonderfreigabe nicht lesen.
mkdir -p "$APP_DIR"
chmod 700 "$APP_DIR"
cp "$SRC/backup.mjs" "$SRC/package.json" "$SRC/package-lock.json" "$APP_DIR/"
(cd "$APP_DIR" && npm ci --omit=dev --no-audit --no-fund --silent)

mkdir -p "$HOME/Library/LaunchAgents"
X_NODE="$(xml_escape "$NODE")"
X_APP_DIR="$(xml_escape "$APP_DIR")"
X_BACKUP_DIR="$(xml_escape "$BACKUP_DIR")"
# Erst prüfen, dann ersetzen: eine ungültige Datei darf die funktionierende Einrichtung nicht überschreiben.
PLIST_TMP="$(mktemp)"
trap 'rm -f "$PLIST_TMP"' EXIT
cat > "$PLIST_TMP" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$X_NODE</string>
    <string>$X_APP_DIR/backup.mjs</string>
    <string>--if-due</string>
  </array>
  <key>WorkingDirectory</key><string>$X_APP_DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>BACKUP_DIR</key><string>$X_BACKUP_DIR</string>
    <key>SERVICE_ACCOUNT_FILE</key><string>$X_APP_DIR/service-account.json</string>
  </dict>
  <!-- Täglich 12:00 + beim Anmelden: das Skript entscheidet selbst, ob seit dem letzten Freitag
       ein Backup fehlt (--if-due). So wird ein verpasster Freitag am nächsten Tag nachgeholt. -->
  <key>RunAtLoad</key><true/>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>0</integer></dict>
  <key>StandardOutPath</key><string>$X_APP_DIR/backup.log</string>
  <key>StandardErrorPath</key><string>$X_APP_DIR/backup.log</string>
</dict>
</plist>
PLISTEOF
plutil -lint -s "$PLIST_TMP"
cp "$PLIST_TMP" "$PLIST"

unload_job
if [[ -f "$APP_DIR/service-account.json" ]]; then
  chmod 600 "$APP_DIR/service-account.json"
  launchctl bootstrap "$DOMAIN" "$PLIST"
  echo "Job aktiv. Zielordner: $BACKUP_DIR"
  echo "Log: $APP_DIR/backup.log"
else
  echo "Skript installiert, Job noch NICHT aktiv: Service-Account-Schlüssel fehlt."
  echo "Als $APP_DIR/service-account.json ablegen und install.sh erneut ausführen."
fi
