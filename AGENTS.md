# Projekt-Regeln für Vibe

## Sicherheit
- Niemals auf main/master pushen, kein force-push, kein --no-verify.
- Vor Session-Start: git status muss sauber sein. Sonst committen/stashen
  und mich fragen, nie "mal eben" weiterarbeiten.
- Jede Aufgabe beginnt in einem eigenen Branch: vibe/<kurzbeschreibung>.
- Vor jedem Commit zeige mir git diff --stat und die kritischen Dateien.
- Keine Änderungen außerhalb des Repos. /mnt/c und Windows-Pfade sind tabu.
- .env, Keys und Secrets nie lesen, kopieren, loggen oder committen.

## Arbeitsweise
- Erst lesen und Plan vorlegen, dann ändern. Bei Unsicherheit fragen.
- Ein Thema pro Session und Branch.
- Nach jeder Änderung die Testsuite laufen lassen. Rote Tests sofort
  melden, nicht weiterbauen.
- Commits klein und beschreibend, ein Thema pro Commit.
- Zerstörungsfreie Befehle zuerst: git show, git log, --dry-run.

## WSL-Umgebung
- Repo liegt in ~/repos/ShiftAware (Linux-Dateisystem, nicht /mnt/c).
- Node läuft über nvm; in nicht-interaktiven Shells zuerst laden:
  export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use default
- Tests: npm test (vitest), Typprüfung: npm run typecheck.
- scripts/migrate-and-generate.ps1 (db:migrate-safe) ist ein
  PowerShell-Skript und läuft nicht nativ in WSL.
