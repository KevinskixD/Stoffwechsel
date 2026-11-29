#!/usr/bin/env bash
# Bestätigt eine Prüfung für den aktuellen Diff.
# Aufruf (vom Repo-Root): .claude/hooks/mark-reviewed.sh <code|security|claudemd> ["Notiz"]
set -eu

kind="${1:-}"
note="${2:-}"
case "$kind" in
  code|security|claudemd) ;;
  *) echo "Verwendung: $0 <code|security|claudemd> [\"Notiz\"]" >&2; exit 64 ;;
esac

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=gate-lib.sh
source "$here/gate-lib.sh"

root=$(gate_root) || { echo "Kein Git-Repository." >&2; exit 1; }
cd "$root"
state=$(gate_state_dir)
mkdir -p "$state"
printf '*\n' > "$state/.gitignore"   # State nie versehentlich committen

wrote=0
# Für beide Commit-Varianten markieren (`git commit` und `git commit -a`).
for mode in staged all; do
  if hash=$(gate_diff_hash "$mode"); then
    printf '%s | %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$note" > "$state/$hash.$kind"
    wrote=1
  fi
done

# Alte Markierungen aufräumen.
find "$state" -type f -name '*.*' -not -name '.gitignore' -mtime +7 -delete 2>/dev/null || true

if [ "$wrote" -eq 1 ]; then
  echo "Bestätigt: $kind"
else
  echo "Kein Diff vorhanden (nichts gestaged?). Erst Änderungen stagen, dann bestätigen." >&2
  exit 1
fi
