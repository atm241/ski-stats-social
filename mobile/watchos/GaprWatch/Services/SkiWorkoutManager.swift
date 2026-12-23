import Foundation
import HealthKit
import CoreLocation
import CoreMotion
import WatchKit
import Combine

/// Drives a Slopes-style downhill-ski workout on Apple Watch end to end:
///
///   - `HKWorkoutSession` + `HKLiveWorkoutBuilder` (`.downhillSkiing`) for live HR, calories,
///     Apple Activity Rings, and persistent background execution while wrist is down.
///   - `HKWorkoutRouteBuilder` attached to the finished `HKWorkout` so Apple Health ALWAYS stores
///     the full GPS route as a zero-data-loss native backup.
///   - `CLLocationManager` (`bestForNavigation`, ~1 Hz, 8 m filter) + `CMAltimeter` relative
///     barometric fusion for accurate vertical even on chairlifts.
///   - Hysteretic run-vs-chairlift detector with subtle haptic taps on run completion + live
///     run-by-run breakdown for checking laps on the lift.
///   - Periodic 60-second checkpoint to disk (`Documents/ActiveSessionBackup.json`) so a dead Watch
///     battery mid-day can still recover & upload your morning laps.
@MainActor
final class SkiWorkoutManager: NSObject, ObservableObject {

    // MARK: Published HUD state

    @Published private(set) var isRunning = false
    @Published private(set) var isPaused = false
    @Published private(set) var elapsed: TimeInterval = 0
    @Published private(set) var verticalDescendedM: Double = 0
    @Published private(set) var verticalClimbedM: Double = 0
    @Published private(set) var distanceM: Double = 0
    @Published private(set) var currentSpeedMps: Double = 0
    @Published private(set) var topSpeedMps: Double = 0
    @Published private(set) var heartRate: Double = 0
    @Published private(set) var runCount = 0
    @Published private(set) var liftCount = 0
    @Published private(set) var segment: SegmentKind = .lift
    @Published private(set) var completedRuns: [SkiRunSummary] = []
    @Published private(set) var currentRunVerticalM: Double = 0
    @Published private(set) var currentRunTopSpeedMps: Double = 0
    @Published private(set) var savedToHealth = false
    @Published private(set) var authorizationFailed = false
    @Published private(set) var hasInterruptedBackup = false
    @Published private(set) var gpsFixCount = 0
    @Published private(set) var gpsAccuracyM: Double?
    @Published private(set) var completedSession: CompletedSkiSession?

    /// Keeps a day that was cut short, e.g. by a dead battery. Returns false if it couldn't be saved.
    var keepInterruptedDay: (@MainActor (CompletedSkiSession) -> Bool)?

    // MARK: Tuning constants

    private enum Tuning {
        static let distanceFilter: CLLocationDistance = 5      // metres — crisp turns, low lift-line chatter
        static let minFixInterval: TimeInterval = 1.0          // ~1 Hz logging cadence
        static let maxHorizontalAccuracy: CLLocationDistance = 50 // allow storm/tree-run fixes up to 50m
        static let maxFixAgeS: TimeInterval = 15.0             // ignore stale cached fixes on session start
        static let plausibleDropPerFix = 0.5 ... 40.0          // metres; matches Gapr phone recorder
        static let plausibleTopSpeedMps = 65.0                 // ~145 mph cap
        static let descendEnter = -0.6                         // m/s vertical velocity => skiing down
        static let climbEnter = 0.25                           // m/s => riding chairlift
        static let runSpeedEnter = 2.2                         // ~5 mph
        static let stateHoldS: TimeInterval = 6.0              // hysteresis hold before flipping state
        static let checkpointIntervalS: TimeInterval = 60.0    // crash-recovery save cadence
    }

    // MARK: HealthKit

    private let healthStore = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var routeBuilder: HKWorkoutRouteBuilder?
    private var routeBuffer: [CLLocation] = []

    // MARK: Location + motion

    private let locationManager = CLLocationManager()
    private let altimeter = CMAltimeter()
    private let motionQueue = OperationQueue()

    // MARK: Session accumulation

    private var startDate: Date?
    private var points: [TrackPoint] = []
    private var allSegments: [SkiRunSummary] = []
    private var ticker: Timer?
    private var lastCheckpointAt: Date = .distantPast

    private var lastFixAt: Date?
    private var lastAltitudeM: Double?
    private var baselineBaroAltitude: Double?
    private var relativeBaroM: Double = 0
    private var lastBaroSampleAt: Date?
    private var verticalVelocity: Double = 0

    private var candidateSegment: SegmentKind = .lift
    private var candidateSince: Date?

    private var segmentStart: Date?
    private var segmentStartAltitude: Double?
    private var segmentVerticalM: Double = 0
    private var segmentDistanceM: Double = 0
    private var segmentMaxSpeed: Double = 0
    private var segmentLastCoord: CLLocation?

    private var backupFileURL: URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory())
        return docs.appendingPathComponent("ActiveSessionBackup.json")
    }

    override init() {
        super.init()
        locationManager.delegate = self
        locationManager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
        locationManager.distanceFilter = Tuning.distanceFilter
        locationManager.activityType = .fitness
        locationManager.allowsBackgroundLocationUpdates = true
        motionQueue.name = "com.gapr.watch.altimeter"
        motionQueue.qualityOfService = .userInitiated
        hasInterruptedBackup = FileManager.default.fileExists(atPath: backupFileURL.path)
    }

    // MARK: - Authorization

    func requestAuthorization() async {
        guard HKHealthStore.isHealthDataAvailable() else { authorizationFailed = true; return }
        let share: Set<HKSampleType> = [
            HKObjectType.workoutType(),
            HKSeriesType.workoutRoute(),
        ]
        let read: Set<HKObjectType> = [
            HKObjectType.workoutType(),
            HKSeriesType.workoutRoute(),
            HKQuantityType.quantityType(forIdentifier: .heartRate)!,
            HKQuantityType.quantityType(forIdentifier: .activeEnergyBurned)!,
            HKQuantityType.quantityType(forIdentifier: .distanceDownhillSnowSports)!,
        ]
        do {
            try await healthStore.requestAuthorization(toShare: share, read: read)
        } catch {
            authorizationFailed = true
        }
        locationManager.requestWhenInUseAuthorization()
    }

    // MARK: - Lifecycle

    func start() async {
        guard !isRunning else { return }
        keepInterruptedBackup()
        await requestAuthorization()
        resetAccumulators()

        let config = HKWorkoutConfiguration()
        config.activityType = .downhillSkiing
        config.locationType = .outdoor

        do {
            let wkSession = try HKWorkoutSession(healthStore: healthStore, configuration: config)
            let wkBuilder = wkSession.associatedWorkoutBuilder()
            wkBuilder.dataSource = HKLiveWorkoutDataSource(healthStore: healthStore, workoutConfiguration: config)
            wkSession.delegate = self
            wkBuilder.delegate = self

            self.session = wkSession
            self.builder = wkBuilder
            self.routeBuilder = HKWorkoutRouteBuilder(healthStore: healthStore, device: .local())

            let begin = Date()
            startDate = begin
            wkSession.startActivity(with: begin)
            try await wkBuilder.beginCollection(at: begin)
        } catch {
            authorizationFailed = true
            return
        }

        startSensors()
        isRunning = true
        isPaused = false
        openSegment(.lift, at: Date())
        startTicker()
        WKInterfaceDevice.current().play(.start)
    }

    func pause() {
        guard isRunning, !isPaused else { return }
        session?.pause()
        locationManager.stopUpdatingLocation()
        altimeter.stopRelativeAltitudeUpdates()
        isPaused = true
        saveCheckpoint()
        WKInterfaceDevice.current().play(.click)
    }

    func resume() {
        guard isRunning, isPaused else { return }
        session?.resume()
        startSensors()
        isPaused = false
        WKInterfaceDevice.current().play(.start)
    }

    func togglePause() { isPaused ? resume() : pause() }

    func clearCompleted() { completedSession = nil }

    /// A new recording overwrites the checkpoint, so an unfinished day has to be put away first.
    private func keepInterruptedBackup() {
        guard hasInterruptedBackup, let keepInterruptedDay,
              let data = try? Data(contentsOf: backupFileURL),
              let earlier = try? JSONDecoder().decode(CompletedSkiSession.self, from: data) else { return }
        if keepInterruptedDay(earlier) { clearCheckpoint() }
    }

    /// Recovers a session checkpoint left behind by an unexpected battery shutdown or crash.
    func recoverInterruptedBackup() -> CompletedSkiSession? {
        guard let data = try? Data(contentsOf: backupFileURL),
              let recovered = try? JSONDecoder().decode(CompletedSkiSession.self, from: data) else {
            clearCheckpoint()
            return nil
        }
        clearCheckpoint()
        completedSession = recovered
        return recovered
    }

    func discardInterruptedBackup() {
        clearCheckpoint()
    }

    /// Ends the workout, attaches the GPS route to Apple Health, and builds the GPX session.
    func end() async {
        guard isRunning else { return }
        let end = Date()
        closeSegment(at: end)
        stopSensors()
        ticker?.invalidate(); ticker = nil
        isRunning = false
        isPaused = false

        WKInterfaceDevice.current().play(.stop)

        session?.end()
        await flushRouteBuffer()

        var healthOk = false
        if let builder {
            try? await builder.endCollection(at: end)
            if let workout = try? await builder.finishWorkout() {
                healthOk = true
                if let routeBuilder, !points.isEmpty {
                    _ = try? await routeBuilder.finishRoute(with: workout, metadata: nil)
                }
            }
        }
        savedToHealth = healthOk
        routeBuilder = nil
        clearCheckpoint()

        let finished = CompletedSkiSession(
            startedAt: startDate ?? end,
            endedAt: end,
            trackPoints: points,
            runs: allSegments,
            verticalDescendedM: verticalDescendedM,
            verticalClimbedM: verticalClimbedM,
            distanceM: distanceM,
            maxSpeedMps: topSpeedMps
        )
        completedSession = finished
    }

    // MARK: - Checkpoint persistence

    private func saveCheckpoint() {
        guard points.count >= 2, let started = startDate else { return }
        let snapshot = CompletedSkiSession(
            startedAt: started,
            endedAt: Date(),
            trackPoints: points,
            runs: allSegments,
            verticalDescendedM: verticalDescendedM,
            verticalClimbedM: verticalClimbedM,
            distanceM: distanceM,
            maxSpeedMps: topSpeedMps
        )
        if let data = try? JSONEncoder().encode(snapshot) {
            try? data.write(to: backupFileURL, options: .atomic)
            hasInterruptedBackup = true
        }
        lastCheckpointAt = Date()
    }

    private func clearCheckpoint() {
        try? FileManager.default.removeItem(at: backupFileURL)
        hasInterruptedBackup = false
    }

    // MARK: - Sensors

    private func startSensors() {
        // The altimeter counts from zero every time it starts, so the height it counted from before a
        // pause no longer applies: take a new one from the next GPS fix.
        baselineBaroAltitude = nil
        relativeBaroM = 0
        lastBaroSampleAt = nil
        verticalVelocity = 0
        lastAltitudeM = nil
        locationManager.startUpdatingLocation()
        if CMAltimeter.isRelativeAltitudeAvailable() {
            altimeter.startRelativeAltitudeUpdates(to: motionQueue) { [weak self] data, _ in
                guard let self, let data else { return }
                let meters = data.relativeAltitude.doubleValue
                Task { @MainActor in self.ingestBarometer(relativeMeters: meters) }
            }
        }
    }

    private func stopSensors() {
        locationManager.stopUpdatingLocation()
        altimeter.stopRelativeAltitudeUpdates()
    }

    private func resetAccumulators() {
        points.removeAll(); allSegments.removeAll(); routeBuffer.removeAll()
        completedRuns.removeAll()
        verticalDescendedM = 0; verticalClimbedM = 0; distanceM = 0
        currentSpeedMps = 0; topSpeedMps = 0; heartRate = 0
        currentRunVerticalM = 0; currentRunTopSpeedMps = 0
        runCount = 0; liftCount = 0; elapsed = 0; savedToHealth = false
        gpsFixCount = 0; gpsAccuracyM = nil
        lastFixAt = nil; lastAltitudeM = nil
        baselineBaroAltitude = nil; relativeBaroM = 0; lastBaroSampleAt = nil; verticalVelocity = 0
        candidateSegment = .lift; candidateSince = nil
        segment = .lift; completedSession = nil
        lastCheckpointAt = Date()
    }

    private func startTicker() {
        ticker?.invalidate()
        ticker = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.tick() }
        }
    }

    private func tick() {
        guard isRunning, !isPaused, let startDate else { return }
        elapsed = Date().timeIntervalSince(startDate)
        if Date().timeIntervalSince(lastCheckpointAt) >= Tuning.checkpointIntervalS {
            saveCheckpoint()
        }
    }

    // MARK: - Barometer → vertical velocity

    private func ingestBarometer(relativeMeters: Double) {
        guard isRunning, !isPaused else { return }
        let now = Date()
        if let last = lastBaroSampleAt {
            let dt = now.timeIntervalSince(last)
            if dt > 0.05 {
                let instantaneous = (relativeMeters - relativeBaroM) / dt
                verticalVelocity = verticalVelocity * 0.7 + instantaneous * 0.3
            }
        }
        relativeBaroM = relativeMeters
        lastBaroSampleAt = now
        updateSegmentState(at: now)
    }

    // MARK: - Run vs. chairlift state machine

    private func updateSegmentState(at now: Date) {
        let desired: SegmentKind
        if verticalVelocity <= Tuning.descendEnter && currentSpeedMps >= Tuning.runSpeedEnter {
            desired = .run
        } else if verticalVelocity >= Tuning.climbEnter {
            desired = .lift
        } else {
            desired = segment
        }

        if desired != segment {
            if candidateSegment != desired {
                candidateSegment = desired
                candidateSince = now
            } else if let since = candidateSince, now.timeIntervalSince(since) >= Tuning.stateHoldS {
                transition(to: desired, at: now)
            }
        } else {
            candidateSince = nil
        }
    }

    private func transition(to kind: SegmentKind, at time: Date) {
        let wasRun = segment == .run
        closeSegment(at: time)
        openSegment(kind, at: time)
        segment = kind
        candidateSince = nil
        if wasRun && kind == .lift {
            WKInterfaceDevice.current().play(.success) // subtle wrist tap when a run completes
        }
    }

    private func openSegment(_ kind: SegmentKind, at time: Date) {
        segmentStart = time
        segmentStartAltitude = lastAltitudeM
        segmentVerticalM = 0
        segmentDistanceM = 0
        segmentMaxSpeed = 0
        segmentLastCoord = nil
        currentRunVerticalM = 0
        currentRunTopSpeedMps = 0
        segment = kind
    }

    private func closeSegment(at time: Date) {
        guard let start = segmentStart, time.timeIntervalSince(start) >= 10 else { return }
        let isRun = segment == .run
        // Ignore tiny bump segments (< 15 m vertical for a run)
        if isRun && segmentVerticalM < 15 { segmentStart = nil; return }

        let ordinal: Int
        if isRun { runCount += 1; ordinal = runCount } else { liftCount += 1; ordinal = liftCount }
        let summary = SkiRunSummary(
            kind: segment,
            ordinal: ordinal,
            startedAt: start,
            endedAt: time,
            verticalM: segmentVerticalM,
            distanceM: segmentDistanceM,
            maxSpeedMps: segmentMaxSpeed
        )
        allSegments.append(summary)
        if isRun {
            completedRuns.insert(summary, at: 0)
        }
        segmentStart = nil
    }

    // MARK: - GPS ingest + HealthKit route buffering

    private func flushRouteBuffer() async {
        guard let routeBuilder, !routeBuffer.isEmpty else { return }
        let batch = routeBuffer
        routeBuffer.removeAll()
        try? await routeBuilder.insertRouteData(batch)
    }

    private func ingest(_ location: CLLocation) {
        guard isRunning, !isPaused else { return }
        guard abs(location.timestamp.timeIntervalSinceNow) <= Tuning.maxFixAgeS else { return }
        guard location.horizontalAccuracy >= 0, location.horizontalAccuracy <= Tuning.maxHorizontalAccuracy else { return }

        let now = location.timestamp
        if let last = lastFixAt, now.timeIntervalSince(last) < Tuning.minFixInterval { return }
        let prevFixAt = lastFixAt
        lastFixAt = now

        if baselineBaroAltitude == nil, location.verticalAccuracy >= 0 {
            baselineBaroAltitude = location.altitude - relativeBaroM
        }
        let fusedAltitude = (baselineBaroAltitude.map { $0 + relativeBaroM }) ?? location.altitude

        if let prev = lastAltitudeM {
            let delta = fusedAltitude - prev
            let drop = -delta
            // Fallback vertical velocity from GPS altitude whenever barometer hasn't ticked in >5s
            let baroStale = lastBaroSampleAt.map { now.timeIntervalSince($0) > 5.0 } ?? true
            if baroStale, let prevFixAt {
                let dt = now.timeIntervalSince(prevFixAt)
                if dt >= 0.5, abs(delta) < 50 {
                    let instV = delta / dt
                    verticalVelocity = verticalVelocity * 0.7 + instV * 0.3
                }
            }
            if Tuning.plausibleDropPerFix.contains(drop) {
                verticalDescendedM += drop
                if segment == .run {
                    segmentVerticalM += drop
                    currentRunVerticalM = segmentVerticalM
                }
            } else if Tuning.plausibleDropPerFix.contains(delta) {
                verticalClimbedM += delta
                if segment == .lift { segmentVerticalM += delta }
            }
        }
        lastAltitudeM = fusedAltitude

        let speed = max(0, location.speed)
        currentSpeedMps = speed
        if speed > topSpeedMps && speed < Tuning.plausibleTopSpeedMps { topSpeedMps = speed }
        if speed > segmentMaxSpeed && speed < Tuning.plausibleTopSpeedMps {
            segmentMaxSpeed = speed
            if segment == .run { currentRunTopSpeedMps = segmentMaxSpeed }
        }

        if let prevCoord = segmentLastCoord {
            let step = location.distance(from: prevCoord)
            if step.isFinite { distanceM += step; segmentDistanceM += step }
        }
        segmentLastCoord = location

        let effectiveVAcc = location.verticalAccuracy >= 0
            ? location.verticalAccuracy
            : (baselineBaroAltitude != nil ? 10.0 : -1.0)

        points.append(TrackPoint(
            latitude: location.coordinate.latitude,
            longitude: location.coordinate.longitude,
            altitude: fusedAltitude,
            speed: location.speed,
            course: location.course,
            horizontalAccuracy: location.horizontalAccuracy,
            verticalAccuracy: effectiveVAcc,
            heartRate: heartRate > 0 ? heartRate : nil,
            timestamp: now
        ))
        gpsFixCount = points.count
        gpsAccuracyM = location.horizontalAccuracy

        routeBuffer.append(location)
        if routeBuffer.count >= 15 {
            Task { await self.flushRouteBuffer() }
        }

        updateSegmentState(at: now)
    }
}

// MARK: - HKWorkoutSessionDelegate

extension SkiWorkoutManager: HKWorkoutSessionDelegate {
    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession,
                                    didChangeTo toState: HKWorkoutSessionState,
                                    from fromState: HKWorkoutSessionState,
                                    date: Date) {}

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        Task { @MainActor in self.authorizationFailed = true }
    }
}

// MARK: - HKLiveWorkoutBuilderDelegate

extension SkiWorkoutManager: HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

    nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder,
                                    didCollectDataOf collectedTypes: Set<HKSampleType>) {
        guard let hrType = HKQuantityType.quantityType(forIdentifier: .heartRate),
              collectedTypes.contains(hrType),
              let stats = workoutBuilder.statistics(for: hrType),
              let quantity = stats.mostRecentQuantity() else { return }
        let bpm = quantity.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
        Task { @MainActor in self.heartRate = bpm }
    }
}

// MARK: - CLLocationManagerDelegate

extension SkiWorkoutManager: CLLocationManagerDelegate {
    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let fixes = locations
        Task { @MainActor in for loc in fixes { self.ingest(loc) } }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            if status == .denied || status == .restricted {
                self.authorizationFailed = true
            } else if (status == .authorizedWhenInUse || status == .authorizedAlways),
                      self.isRunning, !self.isPaused {
                self.authorizationFailed = false
                self.locationManager.startUpdatingLocation()
            }
        }
    }
}
