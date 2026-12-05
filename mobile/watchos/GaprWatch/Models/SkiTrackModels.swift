import Foundation

/// Core data models for a recorded ski session on Apple Watch, plus a GPX 1.1 serializer that
/// produces exactly the shape Gapr's `/api/uploads` endpoint expects.
///
/// The web/mobile recorder (`src/lib/recorder.ts`) and the Apple Health importer
/// (`src/lib/health.ts`) both emit GPX via `@shared/gpx/fromLocations`. This file mirrors that
/// serializer byte-for-byte so a watch-recorded day lands in the same ingest path as a phone day:
///
///   - `creator="Gapr"`, GPX 1.1, topografix namespace
///   - `lat`/`lon` with 7 decimals, `<ele>` metres with 2 decimals, `<time>` ISO-8601 (UTC, ms)
///   - `<extensions>` carrying `<speed>` (m/s), `<course>` (deg), `<hAcc>`, `<vAcc>` — the keys the
///     Gapr parser reads for device speed / accuracy — plus an optional `<hr>` beats-per-minute.
///
/// Everything stored here is metric (metres, m/s), matching the database and the shared API types;
/// the UI layer formats to imperial (ft / mph) on display per Gapr convention.

// MARK: - TrackPoint

/// One GPS fix, aligned with the shared `RouteLocation` fields so the exported GPX is identical to
/// what the phone produces. Negative `course` / accuracy means "unknown" (CoreLocation convention).
struct TrackPoint: Codable, Equatable, Identifiable {
    var id: UUID = UUID()
    /// degrees
    let latitude: Double
    /// degrees
    let longitude: Double
    /// metres above sea level (fused GPS + barometric where available)
    let altitude: Double
    /// m/s; negative when unknown
    let speed: Double
    /// degrees; negative when unknown
    let course: Double
    /// metres
    let horizontalAccuracy: Double
    /// metres; negative when the altitude is invalid (the fix is dropped from GPX)
    let verticalAccuracy: Double
    /// instantaneous heart rate in bpm at this fix, when a sample was available
    let heartRate: Double?
    let timestamp: Date

    private enum CodingKeys: String, CodingKey {
        case latitude, longitude, altitude, speed, course, horizontalAccuracy, verticalAccuracy, heartRate, timestamp
    }
}

// MARK: - Segment (run vs. lift)

/// How a stretch of the day was spent. Downhill "runs" are what count toward vertical; "lift" is
/// time riding a chairlift/gondola back up (uphill).
enum SegmentKind: String, Codable {
    case run
    case lift
}

/// A single run or lift ride, detected live by `SkiWorkoutManager`.
struct SkiRunSummary: Codable, Equatable, Identifiable {
    var id: UUID = UUID()
    let kind: SegmentKind
    /// 1-based index within its own kind (Run 3, Lift 3 …)
    let ordinal: Int
    let startedAt: Date
    let endedAt: Date
    /// metres descended (runs) or climbed (lifts)
    let verticalM: Double
    let distanceM: Double
    let maxSpeedMps: Double

    var durationS: TimeInterval { endedAt.timeIntervalSince(startedAt) }

    private enum CodingKeys: String, CodingKey {
        case kind, ordinal, startedAt, endedAt, verticalM, distanceM, maxSpeedMps
    }
}

// MARK: - CompletedSkiSession

/// The finished, serializable record handed to `WatchSyncManager` for delivery to the iPhone.
struct CompletedSkiSession: Codable, Equatable, Identifiable {
    var id: UUID = UUID()
    let startedAt: Date
    let endedAt: Date
    let trackPoints: [TrackPoint]
    let runs: [SkiRunSummary]

    // Rolled-up totals (metric), convenient for the summary screen and the live status payload.
    let verticalDescendedM: Double
    let verticalClimbedM: Double
    let distanceM: Double
    let maxSpeedMps: Double

    var runCount: Int { runs.filter { $0.kind == .run }.count }
    var liftCount: Int { runs.filter { $0.kind == .lift }.count }
    var duration: TimeInterval { endedAt.timeIntervalSince(startedAt) }

    /// Filename in the same family the phone recorder uses (`Gapr-YYYY-MM-DD…`). Includes the local
    /// start time so two sessions on one day don't collide before the server's per-day dedupe runs.
    var suggestedFileName: String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd-HHmm"
        return "Gapr-\(f.string(from: startedAt))-watch.gpx"
    }

    /// GPX 1.1 text, identical in shape to `@shared/gpx/fromLocations`.
    func gpx(name: String? = nil) -> String {
        GPXWriter.string(name: name ?? suggestedFileName, points: trackPoints)
    }
}

// MARK: - GPX 1.1 writer

/// Mirrors `web/src/lib/gpx/fromLocations.ts`. Keep the two in lockstep: the Gapr ingest parser
/// keys off `<speed>` and `<hAcc>` for accurate top speed, so element names/order matter.
enum GPXWriter {
    /// ISO-8601 in UTC with milliseconds + `Z`, matching JavaScript's `Date.toISOString()`.
    private static let isoFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        f.timeZone = TimeZone(identifier: "UTC")
        return f
    }()

    private static func esc(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
    }

    /// Fixed-decimal formatting via POSIX locale so we always get a `.` separator regardless of the
    /// watch's region (matching JS `toFixed`).
    private static func fixed(_ value: Double, _ places: Int) -> String {
        String(format: "%.\(places)f", locale: Locale(identifier: "en_US_POSIX"), value)
    }

    static func string(name: String, points: [TrackPoint]) -> String {
        let body = points
            .filter { $0.verticalAccuracy >= 0 } // no altitude, no vertical: skip the fix
            .sorted { $0.timestamp < $1.timestamp }
            .map { p -> String in
                var ext = ""
                if p.speed >= 0 { ext += "<speed>\(fixed(p.speed, 2))</speed>" }
                if p.course >= 0 { ext += "<course>\(fixed(p.course, 1))</course>" }
                ext += "<hAcc>\(fixed(p.horizontalAccuracy, 1))</hAcc><vAcc>\(fixed(p.verticalAccuracy, 1))</vAcc>"
                if let hr = p.heartRate, hr > 0 { ext += "<hr>\(Int(hr.rounded()))</hr>" }
                let lat = fixed(p.latitude, 7)
                let lon = fixed(p.longitude, 7)
                let ele = fixed(p.altitude, 2)
                let time = isoFormatter.string(from: p.timestamp)
                return "<trkpt lat=\"\(lat)\" lon=\"\(lon)\"><ele>\(ele)</ele><time>\(time)</time><extensions>\(ext)</extensions></trkpt>"
            }
            .joined(separator: "\n")

        return """
        <?xml version="1.0" encoding="UTF-8"?>
        <gpx version="1.1" creator="Gapr" xmlns="http://www.topografix.com/GPX/1/1">
        <trk><name>\(esc(name))</name><trkseg>
        \(body)
        </trkseg></trk></gpx>

        """
    }
}

// MARK: - Live status payload

/// Lightweight dictionary pushed to the phone via `transferUserInfo` so the Gapr app can show a
/// "recording on Watch" banner in near-real-time. Kept plist-serializable (no nested structs).
struct LiveStatusPayload {
    let isRecording: Bool
    let isPaused: Bool
    let elapsedS: Int
    let verticalM: Double
    let runCount: Int
    let currentSegment: String

    var dictionary: [String: Any] {
        [
            "type": "gapr.liveStatus",
            "isRecording": isRecording,
            "isPaused": isPaused,
            "elapsedS": elapsedS,
            "verticalM": verticalM,
            "runCount": runCount,
            "currentSegment": currentSegment,
            "sentAt": Date().timeIntervalSince1970,
        ]
    }
}
