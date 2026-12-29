#!/usr/bin/env bash
# Build dist/nscp-<version>.zip, the file Nagios XI's
# Admin > Manage Components > Upload takes: one top-level folder named after the component.
set -euo pipefail
cd "$(dirname "$0")"
version=$(sed -n "s/.*define('NSCP_COMPONENT_VERSION', '\([^']*\)').*/\1/p" nscp/nscp-lib.php)
[ -n "$version" ] || { echo "no NSCP_COMPONENT_VERSION in nscp/nscp-lib.php" >&2; exit 1; }
if command -v php >/dev/null; then
  for f in nscp/*.php; do php -l "$f" >/dev/null; done
else
  echo "php not found: PHP syntax not checked" >&2
fi
if command -v node >/dev/null; then node --check nscp/nscp.js; fi
mkdir -p dist
out="dist/nscp-$version.zip"
rm -f "$out"
zip -q -r -X "$out" nscp
echo "$out"
