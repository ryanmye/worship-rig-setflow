#!/usr/bin/env bash
# Release this plugin: a thin wrapper around the plugin SDK's tools/release-plugin.sh.
#
#   scripts/release.sh [--dry-run] <private.pem> [worship-rig checkout] [more release-plugin.sh options]
#
# The SDK is expected beside this repository (../worship-rig-plugin-sdk), or at $RIG_PLUGIN_SDK. The worship-rig
# checkout defaults to ../worship-rig. Bump "version" in plugin/manifest.json, commit and push first.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK="${RIG_PLUGIN_SDK:-$HERE/../worship-rig-plugin-sdk}"
[ -x "$SDK/tools/release-plugin.sh" ] || { echo "no SDK at $SDK (set RIG_PLUGIN_SDK)" >&2; exit 1; }
DRY=()
if [ "${1:-}" = "--dry-run" ]; then DRY=(--dry-run); shift; fi
[ $# -ge 1 ] || { sed -n '4p' "$0" | sed 's/^# //' >&2; exit 2; }
KEY="$1"; shift
CHECKOUT="$HERE/../worship-rig"
if [ $# -ge 1 ] && [ "${1#-}" = "$1" ]; then CHECKOUT="$1"; shift; fi
exec "$SDK/tools/release-plugin.sh" ${DRY[@]+"${DRY[@]}"} --repo ryanmye/worship-rig-setflow "$@" \
  "$HERE/plugin" "$KEY" "$CHECKOUT"
