#!/usr/bin/env bash
# Logic tests for package/contents/ui/BrowserLogic.js. Needs: node >= 18.
set -euo pipefail
cd "$(dirname "$0")/.."
node --test tests/logic/
