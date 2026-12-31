#!/bin/bash
# Double-click on macOS to start WhyPen Local Helper & open it in your default browser.
cd "$(dirname "$0")/.." || exit 1
node ./bridge/server.mjs --port 3876
