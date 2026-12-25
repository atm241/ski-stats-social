# Gapr for Apple Watch

A SwiftUI app that records a ski day on the watch (vertical, speed, runs, heart rate) and uploads it straight to
`POST /api/uploads`, with no phone needed. It also saves the workout and route to Apple Health.

## Two builds of the same app

| | Friends' build | Built from Xcode |
|---|---|---|
| How | Inside the iPhone app, from TestFlight (`scripts/embed-watch.sh`) | `xcodegen generate` here, open `GaprWatch.xcodeproj`, run |
| Bundle ID | `app.gapr.mobile.watchkitapp` | `app.gapr.mobile.pierce.watchkitapp` |
| Kind | Comes with the iPhone app, works without it nearby | Watch-only |

The watch treats them as two apps, so installing one never replaces the other or touches its saved days. Before
deleting either, open it and check that no days are waiting to upload: deleting an app deletes them.

Setup for TestFlight is in `../TESTFLIGHT.md`. CI compiles the friends' build on every change
(`.github/workflows/apple.yml`).

## Accounts

No account or token is built in. On the watch, tap **Connect account** and enter the code it shows in the iPhone app
(You) or on the website (Settings, Adding days). The token is kept in the watch's keychain. Revoking it in Settings
signs the watch out; days not uploaded yet stay on the watch.

## How a day is kept safe

- While recording, a checkpoint is written every minute, so a dead battery loses at most the last minute.
- A finished day is written to `Documents/PendingUploads` before anything is sent, and removed only once the server
  has accepted it. A file the server refuses moves to `Documents/RefusedUploads`.
- Nothing else may send or delete those files. In particular, don't hand them to the iPhone over WatchConnectivity
  unless the iPhone app saves what it receives: the watch would count them as delivered and delete them.

The GPX matches `src/lib/gpx/fromLocations.ts`, so a watch day is read exactly like a phone day. Keep the two in step.

## Not built yet

`GaprWatch/Complications` holds watch face complications that no target compiles.
