#!/usr/bin/env bash
# Usage: e2e/run.sh [width]   (needs "npm run preview -- --port 4178" running and browser-harness)
set -euo pipefail
cd "$(dirname "$0")/.."
profile=${E2E_PROFILE:-hardfloor-qa}
bhn "$profile" url >/dev/null
E2E_WIDTH=${1:-1200} BU_NAME=$profile browser-harness -c "$(<e2e/drive.py)"
