#!/usr/bin/env bash
set -euo pipefail

echo "=== OmniCapture Studio Ubuntu Packaging ==="
test -f packaging/omnicapture-studio.desktop
test -f packaging/icons/omnicapture.svg
test -f packaging/icons/256x256.png
test -f electron-builder.yml

npm run lint
npm run build
npm run build:electron

if npx --no-install electron-builder --version >/dev/null 2>&1; then
  echo "Building Ubuntu .deb package..."
  npx --no-install electron-builder --linux deb
  ls -lh release/*.deb
else
  echo "Production dist/ and dist-electron/ built cleanly."
  echo "Note: install 'electron' and 'electron-builder' locally on Ubuntu to emit .deb artifacts."
fi
