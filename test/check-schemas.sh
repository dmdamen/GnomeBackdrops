#!/usr/bin/env bash
# Fail when schemas/gschemas.compiled is missing or does not match the schema XML.
set -euo pipefail
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
glib-compile-schemas --targetdir="$tmp" schemas
fresh=$(sha256sum < "$tmp/gschemas.compiled")
current=$(sha256sum < schemas/gschemas.compiled 2>/dev/null || true)
[ "$fresh" = "$current" ] || { echo "FAIL: schemas/gschemas.compiled is stale or missing; run ./dev schemas"; exit 1; }
echo "Compiled schema is up to date"
