#!/bin/sh
# Local Firebase: Auth, Firestore and Cloud Functions, with this repo's rules.
#
#   npm run emulators       then, in another terminal:
#   npm run emulators:seed  load the demo school
#   npm run start:local     the app, connected to these emulators
#
# Always project "demo-ilmtrack", never the .firebaserc default (production).
# A demo- project has no cloud side, so anything not emulated fails instead of
# reaching prod. Email is blanked by functions/.env.local (see that file).
#
# Data is saved to .emulator-data/ when you stop with Ctrl+C, and loaded again
# on the next start. `npm run emulators:seed` resets it.
set -e
cd "$(dirname "$0")/.."

if [ ! -f functions/.env.local ]; then
  echo "functions/.env.local is missing. It blanks the Resend key so the emulator" >&2
  echo "cannot send real email. Restore it before starting (see the README)." >&2
  exit 1
fi

# firebase-tools needs Java 21+; the java on PATH is often older.
if JDK=$(/usr/libexec/java_home -v 21+ 2>/dev/null); then
  export JAVA_HOME="$JDK"
  export PATH="$JDK/bin:$PATH"
fi

# The emulator runs the compiled functions, which deploy's predeploy step
# would normally build. functions/lib/ is gitignored.
npm --prefix functions run build

IMPORT=""
[ -f .emulator-data/firebase-export-metadata.json ] && IMPORT="--import=.emulator-data"

exec firebase emulators:start --only auth,firestore,functions --project demo-ilmtrack \
  $IMPORT --export-on-exit=.emulator-data
