#!/bin/sh
# Moves every remaining hard-coded text of the interface, the desktop and the CLI into the
# language files, lists the server's reply texts, and lowers the CI baseline. Safe to run again:
# text already moved is left alone. Afterwards: type check, tests, and look at the diff.
set -e
cd "$(dirname "$0")/../.."
node scripts/i18n/move-text.cjs --from-areas
files() { node scripts/i18n/find-hardcoded.cjs --json --part "$1" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(Object.keys(JSON.parse(s)).join('\n')))"; }
DESKTOP=$(files desktop); [ -n "$DESKTOP" ] && echo "$DESKTOP" | xargs node scripts/i18n/move-text.cjs --area desktop
CLI=$(files cli); [ -n "$CLI" ] && echo "$CLI" | xargs node scripts/i18n/move-text.cjs --area cli
node scripts/i18n/move-text.cjs --server
node scripts/i18n/find-hardcoded.cjs --update-baseline
