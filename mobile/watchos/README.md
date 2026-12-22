# Gapr — Apple Watch companion

A native SwiftUI watchOS app that records a downhill ski day on Apple Watch (vertical, speed, runs,
heart rate, run-vs-lift detection) and delivers a GPX to the paired iPhone Gapr app, which uploads
it through the existing `POST /api/uploads` pipeline.

The GPX it writes is byte-compatible with Gapr's shared serializer (`web/src/lib/gpx/fromLocations.ts`)
— `creator="Gapr"`, GPX 1.1, 7-decimal coordinates, metric elevation/speed, and a `<speed>/<course>/
<hAcc>/<vAcc>` (+ optional `<hr>`) extensions block — so a watch day ingests exactly like a phone or
Apple Health day. Delivered files use `source: "recorder"`.

> This folder is a **scaffold of source files**, not an Xcode project. watchOS apps can't be built by
> Expo/EAS, so the watch app ships as its own target(s) created in Xcode. Steps below.

## Building and connecting to an account

`xcodegen generate` in this folder makes `GaprWatch.xcodeproj` from `project.yml`; CI compiles it on
every change (`.github/workflows/apple.yml`).

No account or token is built into the app, so the same build works for anyone. On the watch, tap
**Connect account** and enter the code it shows in the iPhone app (You) or on the website (Settings,
Adding days). The watch keeps its token in the keychain and uploads straight to `POST /api/uploads`.
Revoking it in Settings signs the watch out; days not uploaded yet stay on the watch. An old
`WatchSecrets.local.swift` is no longer used and can be deleted.

## Contents

```
watchos/
├── GaprWatch/                      # watchOS app target
│   ├── GaprWatchApp.swift          # @main app, routing, Action Button / Siri AppIntent, gapr:// deep link
│   ├── Models/SkiTrackModels.swift # TrackPoint / SkiRunSummary / CompletedSkiSession + GPX 1.1 writer
│   ├── Services/
│   │   ├── SkiWorkoutManager.swift # HKWorkoutSession + HKLiveWorkoutBuilder, GPS, barometer, run/lift detector
│   │   └── WatchSyncManager.swift  # WCSession transferFile + transferUserInfo + offline retry queue
│   ├── Views/
│   │   ├── RecordingView.swift     # glove-friendly dark HUD (vert / mph / runs / HR / lift badge)
│   │   └── SummaryView.swift       # post-session recap + sync status
│   └── Complications/GaprWidgets.swift  # WidgetKit accessoryCircular / accessoryRectangular (widget ext. target)
├── ios-bridge/                     # add these to the Expo iOS target
│   ├── GaprWatchBridge.swift       # iPhone WCSession receiver → writes GPX to WatchInbox, emits RN event
│   └── GaprWatchBridge.m           # RCT_EXTERN_MODULE exposing the bridge to React Native
└── README.md
```

## Xcode target setup

1. **Open the generated iOS project.** With Expo/CNG the native project is generated, so run
   `npx expo prebuild -p ios` (or `npx expo run:ios` once) from `web/mobile/`, then open
   `web/mobile/ios/*.xcworkspace` in Xcode.
2. **Add a watchOS app target:** File ▸ New ▸ Target ▸ *Watch App* (watchOS 10+, SwiftUI, "Current
   project"). Name it `GaprWatch`. Delete the stub files Xcode generates.
3. **Add the source files:** drag `GaprWatch/` (minus `Complications/`) into the watch app target.
   Set the SwiftUI lifecycle; make sure only `GaprWatchApp.swift` has `@main` in that target.
4. **Add a widget extension target** (File ▸ New ▸ Target ▸ *Widget Extension*, watchOS, name
   `GaprWatchWidgets`). Add `Complications/GaprWidgets.swift` to **that** target only (it has its own
   `@main GaprWidgetBundle`). Remove the extension's generated boilerplate widget.
5. **Add the iOS bridge:** drag `ios-bridge/GaprWatchBridge.swift` and `GaprWatchBridge.m` into the
   main iOS app target. Expo already generates a bridging header; accept Xcode's prompt if asked.
6. **Set deployment targets:** watch app + widget ext → watchOS 10.0, Swift 5.9+.

> Because the iOS project is generated, re-running `expo prebuild` can overwrite it. For a durable
> setup, move steps 2–5 into an Expo **config plugin** (recommended) so the targets are re-created on
> every prebuild, or keep the Xcode project out of CNG. See
> https://docs.expo.dev/config-plugins/introduction/.

## Capabilities & Info.plist

### Watch app target
- **HealthKit** capability (Signing & Capabilities ▸ + HealthKit). Add *Background Delivery* if you
  want post-end finalization.
- **Background Modes:** `Workout Processing` and `Location updates`.
- **App Groups:** `group.com.gapr.shared` (shared with the widget extension) for season-vert.
- Info.plist usage strings:
  - `NSHealthShareUsageDescription` — "Gapr reads your heart rate and workout to track your ski day."
  - `NSHealthUpdateUsageDescription` — "Gapr saves your ski runs as a workout."
  - `NSLocationWhenInUseUsageDescription` — "Gapr uses GPS to map your runs and measure vertical."
  - `NSLocationAlwaysAndWhenInUseUsageDescription` — same, for background recording on the lift.
  - `NSMotionUsageDescription` — "Gapr uses the barometric altimeter for accurate vertical."
- `WKBackgroundModes` array includes `workout-processing` and `location`.

### Widget extension target
- **App Groups:** `group.com.gapr.shared` (same group as the watch app).

### iOS app target (Expo)
- **Background Modes:** `Location updates`, `Remote notifications` (if used elsewhere) — plus the
  WatchConnectivity receiver works in the background automatically.
- WatchConnectivity needs no entitlement; it activates when a paired watch app exists.

Configure the Info.plist keys and background modes in **`app.json`** (`ios.infoPlist`,
`UIBackgroundModes`) rather than editing `Info.plist` by hand, since it's generated.

## Data flow

```
Apple Watch                                  iPhone (Expo Gapr app)              Server
───────────                                  ──────────────────────             ──────
SkiWorkoutManager  ──end()──►  CompletedSkiSession
        │                              │ .gpx()  (source: recorder)
        ▼                              ▼
WatchSyncManager.send() ──transferFile──►  GaprWatchBridge (WCSession)
   (Documents/PendingUploads             → Documents/WatchInbox/*.gpx
    retry queue; survives offline)       → emits "GaprWatchGPXReceived"
                                               │
                                               ▼
                                         JS listener ──POST /api/uploads──►  ingestFile
                                         { source:"recorder", files:[{name,gpx}] }
                                         then GaprWatchBridge.markConsumed()
```

Live status (`transferUserInfo`, once/sec while recording) flows the same way and surfaces as a
`GaprWatchLiveStatus` RN event for an optional "recording on Watch" banner.

## Action Button (Apple Watch Ultra)

`StartSkiWorkoutIntent` (in `GaprWatchApp.swift`) is exposed via `GaprShortcuts`. Users map it under
**Settings ▸ Action Button ▸ Shortcut ▸ Start Skiing** (or say "Start skiing with Gapr"). The
accessoryCircular complication (`gapr://start`) does the same on non-Ultra watches.

## App Store review checklist

- [ ] HealthKit usage strings are specific and truthful; no health data leaves the device except the
      GPX route the user explicitly records (document this in review notes).
- [ ] Location "Always" is justified by background recording while the watch is wrist-down / on a
      lift; include a note and a screenshot of the in-session HUD.
- [ ] The app does not start a workout without an explicit user action (button, Action Button, Siri,
      or complication tap) — required for background location approval.
- [ ] Background Modes limited to `workout-processing` + `location`; no idle background location.
- [ ] Privacy Nutrition Label declares Health & Fitness + Precise Location, linked to the account.
- [ ] Barometer/Motion usage string present (`NSMotionUsageDescription`).
- [ ] Graceful behavior when HealthKit/location permission is denied (handled via
      `authorizationFailed`).
- [ ] No private API; `distanceDownhillSnowSports` and `.downhillSkiing` are public.
- [ ] Complications render in placeholder/redacted state (they do — static glyph + grouping-safe
      number).

## Notes on tuning

`SkiWorkoutManager.Tuning` centralizes the ski-specific knobs: `bestForNavigation` accuracy with an
8 m `distanceFilter` and 1 Hz downsampling (battery vs. carve fidelity), plausibility guards on
per-fix vertical drop (0.5–40 m) and top speed (65 m/s) matching the phone recorder, and a
hysteretic run/lift detector (barometric vertical velocity + ground speed, 6 s hold) so a traverse or
a lift-line stop doesn't flip the counter.
