#!/bin/bash
# Double-click on macOS to start WhyPen Local Helper & open it in your default browser.
set -e

# Ensure common macOS Node.js locations (Homebrew, Volta, fnm, nvm) are in PATH
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.fnm/current/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  NVM_LATEST=$(ls -1 "$HOME/.nvm/versions/node" 2>/dev/null | sort -V | tail -n 1)
  if [ -n "$NVM_LATEST" ] && [ -d "$HOME/.nvm/versions/node/$NVM_LATEST/bin" ]; then
    export PATH="$HOME/.nvm/versions/node/$NVM_LATEST/bin:$PATH"
  fi
fi

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  WhyPen Local Helper requires Node.js 18+."
  echo "  Install via Homebrew (brew install node) or https://nodejs.org"
  echo ""
  read -r -p "Press Enter to close..."
  exit 1
fi

cd "$(dirname "$0")/.." || exit 1
exec node ./bridge/server.mjs --port 3876
