#!/usr/bin/env bash
# Copies the files the public site needs into _site/, the only folder that
# gets deployed. Anything else in the repo (CLAUDE.md, plans/, docs/,
# .github/, worker/, ...) stays private. New public files must be added here.
#
# Pages Functions are not copied: wrangler compiles functions/ from the folder
# it runs in (the repo root), not from the deployed folder.
set -euo pipefail

cd "$(dirname "$0")/.."
OUT=_site

PUBLIC=(
  index.html
  404.html
  _headers
  css
  js
  assets
)
# The niche survey (ATS-113); listed ahead so it ships as soon as it lands.
OPTIONAL=(
  encuesta
  survey
)

rm -rf "$OUT"
mkdir -p "$OUT"
for path in "${PUBLIC[@]}"; do
  cp -R "$path" "$OUT/"
done
for path in "${OPTIONAL[@]}"; do
  if [ -e "$path" ]; then cp -R "$path" "$OUT/"; fi
done

echo "Built $OUT/ with: $(ls -A "$OUT" | tr '\n' ' ')"
