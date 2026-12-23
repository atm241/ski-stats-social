#!/usr/bin/env bash
# Builds the iPhone app as an archive that App Store Connect signing can finish.
# Usage (on a Mac, from mobile/, after npm ci): scripts/archive-ios.sh <output.xcarchive>
#
# The archive is made without an Apple account, so CI doesn't create a new development certificate on
# every run. Leaving signing out also leaves out the entitlements (HealthKit), and the export step
# reads those from the app itself, so they're put back with a local "ad hoc" signature.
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
codesign --force --sign - --entitlements ios/Gapr/Gapr.entitlements "$APP"
codesign --verify --strict "$APP"

echo "Entitlements in the app:"
codesign --display --entitlements - --xml "$APP" 2>/dev/null | plutil -convert json -o - - && echo
codesign --display --entitlements - --xml "$APP" 2>/dev/null | grep -q com.apple.developer.healthkit
for key in CFBundleIdentifier CFBundleShortVersionString CFBundleVersion ITSAppUsesNonExemptEncryption; do
  echo "$key: $(/usr/libexec/PlistBuddy -c "Print :$key" "$APP/Info.plist")"
done
