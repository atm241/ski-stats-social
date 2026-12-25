#!/usr/bin/env bash
# Builds the iPhone app as an archive that App Store Connect signing can finish.
# Usage (on a Mac, from mobile/, after npm ci): scripts/archive-ios.sh <output.xcarchive>
#
# The archive is made without an Apple account, so CI doesn't create a new development certificate on
# every run. Leaving signing out also leaves out the entitlements, and the export step reads those from
# the app itself, so they're put back with a local "ad hoc" signature: HealthKit and push from the project, plus
# the app and team identifiers Xcode normally adds. Without an identifier iOS gives the app no keychain,
# and it can't remember the sign-in or theme.
#
# With WATCH_APP=on the watch app goes inside (scripts/embed-watch.sh), so people get both from one install.
#
# APPLE_TEAM_ID must be the real team for a build that gets uploaded; a compile check can leave it out.
set -euo pipefail
ARCHIVE="${1:?Usage: scripts/archive-ios.sh <output.xcarchive>}"
cd "$(dirname "$0")/.."

npx expo prebuild -p ios --clean
xcodebuild archive -workspace ios/Gapr.xcworkspace -scheme Gapr -configuration Release \
  -destination "generic/platform=iOS" -archivePath "$ARCHIVE" CODE_SIGNING_ALLOWED=NO \
  | grep -E "error:|\*\* ARCHIVE"

APP="$ARCHIVE/Products/Applications/Gapr.app"
if [[ -d "$APP/Frameworks" ]]; then
  find "$APP/Frameworks" -maxdepth 1 \( -name "*.framework" -o -name "*.dylib" \) -exec codesign --force --sign - {} \;
fi
TEAM="${APPLE_TEAM_ID:-0000000000}"
# sign_app <app> <entitlements>
sign_app() {
  local id entitlements
  id="$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$1/Info.plist")"
  entitlements="$(mktemp -d)/app.entitlements"
  cp "$2" "$entitlements"
  /usr/libexec/PlistBuddy -c "Add :application-identifier string $TEAM.$id" \
    -c "Add :com.apple.developer.team-identifier string $TEAM" "$entitlements"
  codesign --force --sign - --entitlements "$entitlements" "$1"
}
if [[ "${WATCH_APP:-}" == on ]]; then
  scripts/embed-watch.sh "$APP"
  # before the iPhone app: its signature covers everything inside it
  sign_app "$APP/Watch/GaprWatch.app" watchos/GaprWatch/GaprWatch.entitlements
  scripts/check-entitlements.sh "$APP/Watch/GaprWatch.app" none
fi
sign_app "$APP" ios/Gapr/Gapr.entitlements
codesign --verify --strict "$APP"

echo "Entitlements in the app:"
codesign --display --entitlements - --xml "$APP" 2>/dev/null | plutil -convert json -o - - && echo
scripts/check-entitlements.sh "$APP" development
# the icons src/lib/appIcon.ts switches to
for icon in AlpineSlate Alpenglow; do
  /usr/libexec/PlistBuddy -c "Print :CFBundleIcons:CFBundleAlternateIcons:$icon" "$APP/Info.plist" > /dev/null
done
for key in CFBundleIdentifier CFBundleShortVersionString CFBundleVersion ITSAppUsesNonExemptEncryption; do
  echo "$key: $(/usr/libexec/PlistBuddy -c "Print :$key" "$APP/Info.plist")"
done
