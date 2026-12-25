#!/usr/bin/env bash
# Builds the watch app and puts it inside an archived, not yet signed iPhone app, so people get both from
# one install. scripts/archive-ios.sh runs this when WATCH_APP is "on". Needs xcodegen.
# Usage (on a Mac, from mobile/): scripts/embed-watch.sh <Gapr.app>
#
# watchos/project.yml makes a watch-only app, for running from Xcode. The copy made here differs in three
# ways Apple requires of a watch app that comes with an iPhone app: its bundle ID starts with the iPhone
# app's, it names that app, and it has the same version and build number.
set -euo pipefail
APP="$(cd "${1:?Usage: scripts/embed-watch.sh <Gapr.app>}" && pwd)"
cd "$(dirname "$0")/.."

plist() { /usr/libexec/PlistBuddy -c "$2" "$1/Info.plist"; }
PHONE_ID="$(plist "$APP" "Print :CFBundleIdentifier")"
BUILD="$(mktemp -d)"
WATCH="$APP/Watch/GaprWatch.app"

xcodegen generate --spec watchos/project.yml
xcodebuild build -project watchos/GaprWatch.xcodeproj -scheme GaprWatch -configuration Release \
  -destination "generic/platform=watchOS" -derivedDataPath "$BUILD" CODE_SIGNING_ALLOWED=NO \
  PRODUCT_BUNDLE_IDENTIFIER="$PHONE_ID.watchkitapp" \
  MARKETING_VERSION="$(plist "$APP" "Print :CFBundleShortVersionString")" \
  CURRENT_PROJECT_VERSION="$(plist "$APP" "Print :CFBundleVersion")" \
  | grep -E "error:|warning: |\*\* BUILD"

mkdir -p "$APP/Watch"
ditto "$BUILD/Build/Products/Release-watchos/GaprWatch.app" "$WATCH"
plist "$WATCH" "Delete :WKWatchOnly"
plist "$WATCH" "Add :WKCompanionAppBundleIdentifier string $PHONE_ID"
plist "$WATCH" "Add :WKRunsIndependentlyOfCompanionApp bool true" # records and uploads with the phone at home

for key in CFBundleIdentifier CFBundleShortVersionString CFBundleVersion WKCompanionAppBundleIdentifier; do
  echo "Watch $key: $(plist "$WATCH" "Print :$key")"
done
for key in CFBundleShortVersionString CFBundleVersion; do
  [[ "$(plist "$WATCH" "Print :$key")" == "$(plist "$APP" "Print :$key")" ]] ||
    { echo "::error::The watch app's $key differs from the iPhone app's, and Apple would refuse the upload."; exit 1; }
done
ARCHS="$(lipo -archs "$WATCH/GaprWatch")"
echo "Watch architectures: $ARCHS"
[[ " $ARCHS " == *" arm64 "* ]] || { echo "::error::The watch app has no arm64 code, which Apple requires."; exit 1; }
