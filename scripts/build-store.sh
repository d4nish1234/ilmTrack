#!/bin/sh
# Local store build: sh scripts/build-store.sh ios|android
#
# A local EAS build copies the project as git sees it, so gitignored files
# (.env, google-services.json) are left behind, and EAS "Secret" variables are
# never sent to local builds. This loads them into the environment instead,
# then checks the finished bundle really holds the production Firebase config.
set -eu
cd "$(dirname "$0")/.."

PLATFORM="${1:-}"
case "$PLATFORM" in
  ios) EXT=ipa ;;
  android) EXT=aab ;;
  *) echo "usage: sh scripts/build-store.sh ios|android" >&2; exit 1 ;;
esac

PROD_PROJECT=ilmtrack-f6c8c

[ -f .env ] || { echo ".env is missing" >&2; exit 1; }
set -a
. ./.env
set +a
unset EXPO_PUBLIC_USE_EMULATOR EXPO_PUBLIC_EMULATOR_HOST

if [ "${EXPO_PUBLIC_FIREBASE_PROJECT_ID:-}" != "$PROD_PROJECT" ]; then
  echo "EXPO_PUBLIC_FIREBASE_PROJECT_ID in .env is not $PROD_PROJECT" >&2
  exit 1
fi

if [ "$PLATFORM" = android ]; then
  [ -f google-services.json ] || { echo "google-services.json is missing" >&2; exit 1; }
  export GOOGLE_SERVICES_JSON="$PWD/google-services.json"
fi

# One build at a time: iOS builds share the signing profiles in
# ~/Library/MobileDevice. (An idle GradleDaemon is fine; it lingers for hours.)
if pgrep -f "eas-cli-local-build-plugin" >/dev/null; then
  echo "Another local EAS build is running; wait for it to finish." >&2
  exit 1
fi

VERSION=$(node -p "require('./app.config.js').expo.version")
OUT="builds/ilmtrack-$VERSION-$(date +%Y%m%d-%H%M).$EXT"
mkdir -p builds

eas build --local --non-interactive --profile production --platform "$PLATFORM" --output "$OUT"

# The JS bundle (Hermes bytecode) must contain the production project id.
CHECK=$(mktemp -d)
unzip -q "$OUT" -d "$CHECK"
BUNDLE=$(find "$CHECK" \( -name main.jsbundle -o -name index.android.bundle \) | head -1)
if [ -n "$BUNDLE" ] && LC_ALL=C grep -a -q -F "$PROD_PROJECT" "$BUNDLE"; then
  rm -rf "$CHECK"
  echo "OK: $OUT contains the $PROD_PROJECT Firebase config."
  # Keep the two newest builds for this platform; older ones (and any
  # .BROKEN leftovers) go to the Trash, so they can still be recovered.
  { ls -t builds/*."$EXT" 2>/dev/null | tail -n +3; ls builds/*."$EXT".BROKEN 2>/dev/null; } |
    while IFS= read -r old; do
      trash "$old" && echo "Moved to Trash: $old"
    done
else
  rm -rf "$CHECK"
  mv "$OUT" "$OUT.BROKEN"
  echo "FAILED: the bundle has no Firebase config. Renamed to $OUT.BROKEN; do not upload it." >&2
  exit 1
fi
