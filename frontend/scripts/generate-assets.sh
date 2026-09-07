#!/bin/bash
# MemoCurve Asset Generator
# Requires: ImageMagick (brew install imagemagick)
#
# Run: bash scripts/generate-assets.sh

set -e
ASSETS_DIR="assets"
mkdir -p "$ASSETS_DIR"

echo "Generating MemoCurve assets..."

# App icon (1024×1024) — deep blue with brain+curve symbol
magick -size 1024x1024 \
  -define gradient:angle=145 \
  gradient:'#1a1a2e'-'#0f3460' \
  -fill '#007AFF' \
  -draw "roundrectangle 200,200 824,824 120,120" \
  -fill white \
  -font Helvetica-Bold \
  -pointsize 320 \
  -gravity center \
  -annotate 0 "M" \
  "$ASSETS_DIR/icon.png"

echo "✓ icon.png (1024×1024)"

# Splash screen (2048×2048)
magick -size 2048x2048 \
  xc:'#FFFFFF' \
  -fill '#007AFF' \
  -font Helvetica-Bold \
  -pointsize 200 \
  -gravity center \
  -annotate 0 "MemoCurve" \
  "$ASSETS_DIR/splash.png"

echo "✓ splash.png (2048×2048)"

# Adaptive icon (Android) — same as icon
cp "$ASSETS_DIR/icon.png" "$ASSETS_DIR/adaptive-icon.png"
echo "✓ adaptive-icon.png"

# Notification icon (96×96, white on transparent)
magick -size 96x96 \
  xc:transparent \
  -fill white \
  -font Helvetica-Bold \
  -pointsize 60 \
  -gravity center \
  -annotate 0 "M" \
  "$ASSETS_DIR/notification-icon.png"

echo "✓ notification-icon.png"

echo ""
echo "All assets generated in $ASSETS_DIR/"
echo "Next: npx expo start --ios"
