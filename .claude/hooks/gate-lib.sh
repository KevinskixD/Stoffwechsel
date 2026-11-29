#!/usr/bin/env bash
# Gemeinsame Funktionen für pre-commit-gate.sh und mark-reviewed.sh.
# Wird per `source` eingebunden, nicht direkt ausgeführt.

# CLAUDE.md-Änderungen fließen NICHT in den Hash ein: Der CLAUDE.md-Check darf
# CLAUDE.md ändern, ohne dass dadurch Code- und Security-Review ungültig werden.
GATE_EXCLUDES=(':(exclude,glob)**/CLAUDE.md')

gate_root() {
  git rev-parse --show-toplevel 2>/dev/null
}

gate_state_dir() {
  printf '%s/.claude/.gate-state' "$(gate_root)"
}

# Hash des Diffs, der committet würde.
#   staged -> `git commit`        (nur Index)
#   all    -> `git commit -a`     (Index + geänderte getrackte Dateien)
gate_diff_hash() {
  local mode="$1" diff
  if [ "$mode" = "all" ] && git rev-parse -q --verify HEAD >/dev/null 2>&1; then
    diff=$(git diff HEAD --binary -- . "${GATE_EXCLUDES[@]}" 2>/dev/null)
  else
    diff=$(git diff --cached --binary -- . "${GATE_EXCLUDES[@]}" 2>/dev/null)
  fi
  [ -z "$diff" ] && return 1   # leerer Diff -> nichts zu prüfen
  printf '%s' "$diff" | git hash-object --stdin
}
