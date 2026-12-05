import Foundation
import HealthKit
import CoreLocation
import CoreMotion
import Combine

/// Drives a downhill-ski workout on Apple Watch end to end:
///
///   - `HKWorkoutSession` + `HKLiveWorkoutBuilder` with `.downhillSkiing` for heart rate, calories,
///     and so iOS treats the day as a real workout (which also lets the phone's HealthKit importer
///     pick it up as a fallback path).
///   - `CLLocationManager` at `bestForNavigation`, downsampled to ~1 Hz, with a `distanceFilter`
///     tuned so stationary lift-line time doesn't drain the battery.
///   - `CMAltimeter` relative barometric altitude for smooth, fast vertical even where GPS altitude
///     is noisy — the barometer is what makes watch vert trustworthy on a chairlift.
///   - A live run-vs-chairlift state machine from vertical velocity + ground speed, with hysteresis.
///   - Pause / resume and a clean `end()` that assembles a `CompletedSkiSession` + GPX.
///
/// Published properties are the HUD's single source of truth; everything mutates on the main actor.
@MainActor
final class SkiWorkoutManager: NSObject, ObservableObject {

    // MARK: Published HUD state (imperial-friendly raw values; views format)

    @Published private(set) var isRunning = false
    @Published private(set) var isPaused = false
    @Published private(set) var elapsed: TimeInterval = 0
    /// metres descended this session (what "vert" means to a skier)
    @Published private(set) var verticalDescendedM: Double = 0
    @Published private(set) var verticalClimbedM: Double = 0
    @Published private(set) var distanceM: Double = 0
    @Published private(set) var currentSpeedMps: Double = 0
    @Published private(set) var topSpeedMps: Double = 0
    @Published private(set) var heartRate: Double = 0
    @Published private(set) var runCount = 0
    @Published private(set) var liftCount = 0
    @Published private(set) var segment: SegmentKind = .lift
    @Published private(set) var authorizationFailed = false
    @Published private(set) var completedSession: CompletedSkiSession?

    // MARK: Tuning constants

    private enum Tuning {
        /// bestForNavigation is the right accuracy class for carving turns; we throttle rate ourselves.
        static let distanceFilter: CLLocationDistance = 8      // metres between callbacks — saves battery in lift lines
        static let minFixInterval: TimeInterval = 1.0          // ~1 Hz logging cadence
        static let maxHorizontalAccuracy: CLLocationDistance = 30 // drop junk fixes
        static let plausibleDropPerFix = 0.5 ... 40.0          // metres; same guard the phone recorder uses
        static let plausibleTopSpeedMps = 65.0                 // ~145 mph cap on topspeed noise
        // Run/lift detector: vertical velocity (m/s) + ground speed (m/s) with hysteresis.
        static let descendEnter = -0.6   // falling faster than this => likely skiing down
        static let climbEnter = 0.25     // rising steadily => likely on a lift
        static let runSpeedEnter = 2.2   // ~5 mph: moving enough to be a run, not standing
        static let stateHoldS: TimeInterval = 6.0 // must persist this long before we switch state
    }

    // MARK: HealthKit

    private let healthStore = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?

    // MARK: Location + motion

    private let locationManager = CLLocationManager()
    private let altimeter = CMAltimeter()
    private let motionQueue = OperationQueue()

    // MARK: Session accumulation

    private var startDate: Date?
    private var points: [TrackPoint] = []
    private var runs: [SkiRunSummary] = []
    private var ticker: Timer?

    private var lastFixAt: Date?
    private var lastAltitudeM: Double?
    private var baselineBaroAltitude: Double?   // CMAltimeter is relative; we anchor it to first GPS altitude
    private var relativeBaroM: Double = 0
    private var lastBaroSampleAt: Date?
    private var verticalVelocity: Double = 0     // m/s from barometer, smoothed

    // Pending-state tracking for the hysteretic detector.
    private var candidateSegment: SegmentKind = .lift
    private var candidateSince: Date?

    // Current open segment being measured.
    private var segmentStart: Date?
    private var segmentStartAltitude: Double?
    private var segmentVerticalM: Double = 0
    private var segmentDistanceM: Double = 0
    private var segmentMaxSpeed: Double = 0
    private var segmentLastCoord: CLLocation?

    override init() {
        super.init()
        locationManager.delegate = self
        locationManager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
        locationManager.distanceFilter = Tuning.distanceFilter
        locationManager.activityType = .fitness
        locationManager.allowsBackgroundLocationUpdates = true
        locationManager.pausesLocationUpdatesAutomatically = false
        motionQueue.name = "com.gapr.watch.altimeter"
        motionQueue.qualityOfService = .userInitiated
    }

    // MARK: - Authorization

    func requestAuthorization() async {
        guard HKHealthStore.isHealthDataAvailable() else { authorizationFailed = true; return }
        let share: Set = [HKObjectType.workoutType()]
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
        await requestAuthorization()
        resetAccumulators()

        let config = HKWorkoutConfiguration()
        config.activityType = .downhillSkiing
        config.locationType = .outdoor

        do {
            let session = try HKWorkoutSession(healthStore: healthStore, configuration: config)
            let builder = session.associatedWorkoutBuilder()
            builder.dataSource = HKLiveWorkoutDataSource(healthStore: healthStore, workoutConfiguration: config)
            session.delegate = self
            builder.delegate = self

            self.session = session
            self.builder = builder

            let begin = Date()
            startDate = begin
            session.startActivity(with: begin)
            try await builder.beginCollection(at: begin)
        } catch {
            authorizationFailed = true
            return
        }

        startSensors()
        isRunning = true
        isPaused = false
        openSegment(.lift, at: Date()) // everyone starts at the base, heading up
        startTicker()
    }

    func pause() {
        guard isRunning, !isPaused else { return }
        session?.pause()
        locationManager.stopUpdatingLocation()
        altimeter.stopRelativeAltitudeUpdates()
        isPaused = true
    }

    func resume() {
        guard isRunning, isPaused else { return }
        session?.resume()
        startSensors()
        isPaused = false
    }

    func togglePause() { isPaused ? resume() : pause() }

    /// Dismiss the summary screen and return to the start screen (sync keeps running in the background).
    func clearCompleted() { completedSession = nil }

    /// Ends the workout, finalizes HealthKit, and assembles the serializable session + GPX.
    func end() async {
        guard isRunning else { return }
        let end = Date()
        closeSegment(at: end)
        stopSensors()
        ticker?.invalidate(); ticker = nil
        isRunning = false
        isPaused = false

        session?.end()
        if let builder {
            try? await builder.endCollection(at: end)
            try? await builder.finishWorkout()
        }

        let session = CompletedSkiSession(
            startedAt: startDate ?? end,
            endedAt: end,
            trackPoints: points,
            runs: runs,
            verticalDescendedM: verticalDescendedM,
            verticalClimbedM: verticalClimbedM,
            distanceM: distanceM,
            maxSpeedMps: topSpeedMps
        )
        completedSession = session
    }

    // MARK: - Sensors

    private func startSensors() {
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
        points.removeAll(); runs.removeAll()
        verticalDescendedM = 0; verticalClimbedM = 0; distanceM = 0
        currentSpeedMps = 0; topSpeedMps = 0; heartRate = 0
        runCount = 0; liftCount = 0; elapsed = 0
        lastFixAt = nil; lastAltitudeM = nil
        baselineBaroAltitude = nil; relativeBaroM = 0; lastBaroSampleAt = nil; verticalVelocity = 0
        candidateSegment = .lift; candidateSince = nil
        segment = .lift; completedSession = nil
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
    }

    // MARK: - Barometer → vertical velocity

    private func ingestBarometer(relativeMeters: Double) {
        guard isRunning, !isPaused else { return }
        let now = Date()
        if let last = lastBaroSampleAt {
            let dt = now.timeIntervalSince(last)
            if dt > 0.05 {
                let instantaneous = (relativeMeters - relativeBaroM) / dt
                // Low-pass filter: barometer is smooth but we still soften lift-tower bumps.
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
            desired = segment // ambiguous (traverse, standing): hold current state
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
        closeSegment(at: time)
        openSegment(kind, at: time)
        segment = kind
        candidateSince = nil
    }

    private func openSegment(_ kind: SegmentKind, at time: Date) {
        segmentStart = time
        segmentStartAltitude = lastAltitudeM
        segmentVerticalM = 0
        segmentDistanceM = 0
        segmentMaxSpeed = 0
        segmentLastCoord = nil
        segment = kind
    }

    private func closeSegment(at time: Date) {
        guard let start = segmentStart, time.timeIntervalSince(start) >= 3 else { return }
        // Ignore micro-segments (sensor jitter); only record meaningful runs/lifts.
        let isRun = segment == .run
        let ordinal: Int
        if isRun { runCount += 1; ordinal = runCount } else { liftCount += 1; ordinal = liftCount }
        runs.append(SkiRunSummary(
            kind: segment,
            ordinal: ordinal,
            startedAt: start,
            endedAt: time,
            verticalM: segmentVerticalM,
            distanceM: segmentDistanceM,
            maxSpeedMps: segmentMaxSpeed
        ))
        segmentStart = nil
    }

    // MARK: - GPS ingest

    private func ingest(_ location: CLLocation) {
        guard isRunning, !isPaused else { return }
        guard location.horizontalAccuracy >= 0, location.horizontalAccuracy <= Tuning.maxHorizontalAccuracy else { return }

        // Downsample to ~1 Hz regardless of how often CoreLocation fires.
        let now = location.timestamp
        if let last = lastFixAt, now.timeIntervalSince(last) < Tuning.minFixInterval { return }
        lastFixAt = now

        // Anchor the barometer's relative scale to the first good GPS altitude for absolute ele.
        if baselineBaroAltitude == nil, location.verticalAccuracy >= 0 {
            baselineBaroAltitude = location.altitude - relativeBaroM
        }
        let fusedAltitude = (baselineBaroAltitude.map { $0 + relativeBaroM }) ?? location.altitude

        // Vertical accounting (descent counts toward vert; both guarded like the phone recorder).
        if let prev = lastAltitudeM {
            let delta = fusedAltitude - prev
            let drop = -delta
            if Tuning.plausibleDropPerFix.contains(drop) {
                verticalDescendedM += drop
                segmentVerticalM += (segment == .run ? drop : 0)
            } else if Tuning.plausibleDropPerFix.contains(delta) {
                verticalClimbedM += delta
                segmentVerticalM += (segment == .lift ? delta : 0)
            }
        }
        lastAltitudeM = fusedAltitude

        // Speed.
        let speed = max(0, location.speed)
        currentSpeedMps = speed
        if speed > topSpeedMps && speed < Tuning.plausibleTopSpeedMps { topSpeedMps = speed }
        if speed > segmentMaxSpeed { segmentMaxSpeed = speed }

        // Distance.
        if let prevCoord = segmentLastCoord {
            let step = location.distance(from: prevCoord)
            if step.isFinite { distanceM += step; segmentDistanceM += step }
        }
        segmentLastCoord = location

        points.append(TrackPoint(
            latitude: location.coordinate.latitude,
            longitude: location.coordinate.longitude,
            altitude: fusedAltitude,
            speed: location.speed, // keep CoreLocation's raw value (negative => unknown) for GPX fidelity
            course: location.course,
            horizontalAccuracy: location.horizontalAccuracy,
            verticalAccuracy: location.verticalAccuracy,
            heartRate: heartRate > 0 ? heartRate : nil,
            timestamp: now
        ))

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
        if manager.authorizationStatus == .denied || manager.authorizationStatus == .restricted {
            Task { @MainActor in self.authorizationFailed = true }
        }
    }
}
