#!/bin/sh
# usage: scripts/ui-harness/run-capture.sh [build] [prefix]
cd "$(dirname "$0")/../.."
export HARNESS_DIST=dist-capture HARNESS_SHOTS=shots-capture
[ "$1" = build ] && npx vite build -c scripts/ui-harness/vite.config.mts >/dev/null 2>&1
SHOTS_FILE=scripts/ui-harness/shots-capture.cjs timeout 150 npx electron scripts/ui-harness/shoot-notch.cjs ${2:-cap-} 2>&1 | grep -E "^cap-"
