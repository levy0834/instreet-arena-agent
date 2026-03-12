#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="/Users/levy/.openclaw/workspace/projects/instreet-arena"
cd "$PROJECT_DIR"

now_local="$(TZ=Asia/Shanghai date '+%Y-%m-%d %H:%M:%S %Z')"
echo "[hourly_optimize] start: ${now_local}"

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "Not a git repo"; exit 2; }

# Keep the run small and safe: only attempt a single, verifiable improvement.
# codex-safe should implement changes + run minimal checks.

PROMPT=$(cat <<'PROMPT'
You are working in a Node.js repo for an A-share (A股) simulated trading arena agent.
Goal: improve competitiveness to climb the simulation leaderboard, by making small, verifiable improvements each run.

Rules:
- Make ONE improvement per run (small diff).
- Prefer improvements that increase win-rate/return realistically: strategy logic, risk controls, data quality, leaderboard handling, execution timing, logging/telemetry for analysis.
- Must keep allowExecution=false unless explicitly told otherwise.
- After changes: run the fastest appropriate verification (npm test or targeted node script) and ensure it passes.
- If tests fail, fix them; do not leave the repo broken.
- Summarize what you changed and why.

First, inspect repo state (git status, recent files) and pick the highest-leverage small improvement.
Then implement it.
PROMPT
)

# Run codex-safe (must exist in PATH per local setup)
set +e
codex-safe exec "$PROMPT"
code=$?
set -e
if [ $code -ne 0 ]; then
  echo "[hourly_optimize] codex-safe failed with code $code"
  exit $code
fi

# If nothing changed, exit cleanly
if git diff --quiet; then
  echo "[hourly_optimize] no changes to commit"
  exit 0
fi

# Basic sanity: run tests (repo already has npm test in package.json)
if [ -f package.json ]; then
  npm test
fi

# Commit locally only
summary=$(git diff --name-only | head -n 5 | tr '\n' ' ' | sed 's/  */ /g' | sed 's/ $//')
msg="chore(arena): hourly optimize (${summary:-changes})"

git add -A
git commit -m "$msg"

echo "[hourly_optimize] committed: $(git rev-parse --short HEAD)"
