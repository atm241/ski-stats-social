#!/usr/bin/env bash
# Fails if a signed Gapr.app lacks what it needs from iOS: an identifier (which gives it a keychain, where
# the sign-in and theme are kept), HealthKit and push notifications.
# Usage (on a Mac): scripts/check-entitlements.sh <Gapr.app> <development|production>
# The archive says "development"; App Store signing changes it to "production", where the server sends.
set -euo pipefail
APP="${1:?Usage: scripts/check-entitlements.sh <Gapr.app> <development|production>}"
PUSH="${2:?Say which push environment to expect: development or production}"
BUNDLE_ID="$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$APP/Info.plist")"
PLIST="$(mktemp)"
codesign --display --entitlements - --xml "$APP" > "$PLIST" 2>/dev/null

APP_ID="$(/usr/libexec/PlistBuddy -c "Print :application-identifier" "$PLIST" 2>/dev/null || true)"
if [[ "$APP_ID" != *".$BUNDLE_ID" ]]; then
  echo "::error::The app has no application identifier (found '${APP_ID:-nothing}'), so it can't use the keychain."
  exit 1
fi
if [[ "$(/usr/libexec/PlistBuddy -c "Print :com.apple.developer.healthkit" "$PLIST" 2>/dev/null || true)" != true ]]; then
  echo "::error::The app is missing the HealthKit entitlement."
  exit 1
fi
APS="$(/usr/libexec/PlistBuddy -c "Print :aps-environment" "$PLIST" 2>/dev/null || true)"
if [[ "$APS" != "$PUSH" ]]; then
  echo "::error::Push notifications are set to '${APS:-nothing}' instead of '$PUSH'. If it's nothing, turn on Push Notifications for $BUNDLE_ID at https://developer.apple.com/account/resources/identifiers/list and run this again."
  exit 1
fi
echo "Entitlements OK: $APP_ID, HealthKit, push ($APS)"
