#!/usr/bin/env bash
# Claude-Code-Hook (PreToolUse, Matcher "Bash").
# Blockiert `git commit`, bis für den aktuellen Diff bestätigt wurde:
#   1. Code-Review          (/code-review)
#   2. Security-Review      (/security-review)
#   3. CLAUDE.md-Check      (prüfen, ggf. aktualisieren)
# Bestätigung erfolgt über .claude/hooks/mark-reviewed.sh.
# Exit 2 = blockieren, stderr geht an Claude. Exit 0 = durchlassen.
#
# Notausgang (nur für den Menschen): `DEV_GATE_SKIP=1 claude` setzen.
# Der Hook liest die Variable aus der Umgebung des Claude-Prozesses, Claude
# selbst kann sie also nicht innerhalb eines Befehls setzen.

set -u
[ "${DEV_GATE_SKIP:-}" = "1" ] && exit 0
input=$(cat)
if ! command -v jq >/dev/null 2>&1; then
  # Ohne jq kann der Befehl nicht sauber geparst werden. Nicht stillschweigend öffnen:
  # sieht der Roh-Input nach einem Commit aus, blockieren, sonst durchlassen.
  if printf '%s' "$input" | grep -Eq 'git[^"]*commit'; then
    echo "COMMIT-GATE: jq fehlt (brew install jq). Commit blockiert, bis jq installiert ist." >&2
    exit 2
  fi
  exit 0
fi
cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty' 2>/dev/null)
cwd=$(printf '%s' "$input" | jq -r '.cwd // empty' 2>/dev/null)
[ -z "$cmd" ] && exit 0

# `git commit` an beliebiger Befehlsposition (nach ; && | ( { then do else env sudo bash -c "...").
# `git` darf nur von einem Nicht-Wortzeichen eingeleitet werden; danach folgen optionale
# git-Optionen (-C <dir>, -c k=v, --opt, -p) und dann `commit`. `git log --grep commit` matcht nicht.
commit_re='(^|[^[:alnum:]_./-])git([[:space:]]+(-[cC][[:space:]]+[^[:space:]]+|-[a-zA-Z-]+))*[[:space:]]+commit([[:space:]]|$|["'"'"'])'
printf '%s' "$cmd" | grep -Eq "$commit_re" || exit 0

[ -n "$cwd" ] && cd "$cwd" 2>/dev/null
# `git -C <dir> commit`: das Repo des Zielverzeichnisses prüfen, nicht das der Session.
cdir=$(printf '%s' "$cmd" | sed -nE 's/.*git[[:space:]]+-C[[:space:]]+(("([^"]+)")|('"'"'([^'"'"']+)'"'"')|([^[:space:]]+)).*/\3\5\6/p')
[ -n "$cdir" ] && cd "$cdir" 2>/dev/null
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=gate-lib.sh
source "$here/gate-lib.sh"
root=$(gate_root) || exit 0
[ -z "$root" ] && exit 0
cd "$root" || exit 0

mode=staged
printf '%s' "$cmd" | grep -Eq '(^|[[:space:]])(-[a-zA-Z]*a[a-zA-Z]*|--all)([[:space:]]|$)' && mode=all

hash=$(gate_diff_hash "$mode") || exit 0   # leerer Diff (auch reiner CLAUDE.md-Commit: der ist selbst der CLAUDE.md-Check)
state=$(gate_state_dir)

missing=()
for kind in code security claudemd; do
  [ -f "$state/$hash.$kind" ] || missing+=("$kind")
done
[ -f "$root/CLAUDE.md" ] || [ -f "$root/.claude/CLAUDE.md" ] || missing+=("claudemd")

[ ${#missing[@]} -eq 0 ] && exit 0

{
  echo "COMMIT-GATE: Commit blockiert. Folgende Prüfungen fehlen für den aktuellen Diff: ${missing[*]}"
  echo
  echo "Vorgehen (in dieser Reihenfolge, dann Commit erneut versuchen):"
  echo "  1. code:      Skill 'code-review' auf die zu committenden Änderungen ausführen (Effort medium)."
  echo "                Echte Fehler beheben und die Änderungen erneut stagen."
  echo "  2. security:  Skill 'security-review' auf dieselben Änderungen ausführen."
  echo "                High/Critical-Findings beheben. Nicht behebbare Findings: STOPP und den Nutzer fragen."
  echo "  3. claudemd:  CLAUDE.md gegen die Änderungen prüfen (Befehle, Architektur, Konventionen,"
  echo "                Stolperfallen). Bei Bedarf gezielt aktualisieren und mitstagen."
  echo "                Fehlt CLAUDE.md ganz, mit dem Skill 'init' anlegen."
  echo "  4. Jede erfolgreiche Prüfung bestätigen, vom Repo-Root aus:"
  echo "       .claude/hooks/mark-reviewed.sh <code|security|claudemd> \"<Ergebnis in einem Satz>\""
  echo
  echo "Regeln: Bestätigung NUR, wenn die Prüfung wirklich gelaufen ist und kein offenes High/Critical-Finding"
  echo "bleibt. Änderst du nach einer Prüfung den Code (Fixes), ändert sich der Diff, und code/security"
  echo "müssen für den neuen Stand erneut bestätigt werden (Änderungen an CLAUDE.md zählen nicht)."
  echo "Gate nie umgehen (kein --no-verify-Trick, keine Skip-Variable). Das ist allein Sache des Nutzers."
} >&2
exit 2
