import SwiftUI

/// The on-mountain HUD. Designed to be read at a glance through goggles with gloved hands:
///   - one huge hero metric (vertical feet — the number skiers care about),
///   - high-contrast white-on-black, no thin text, generous tap targets,
///   - a ski/lift badge so you can see the detector agrees with reality,
///   - pause/end that are hard to hit by accident (end is a hold), Water-Lock-friendly.
///
/// Values are stored metric and formatted to imperial here (ft / mph) per Gapr convention.
struct RecordingView: View {
    @EnvironmentObject private var workout: SkiWorkoutManager
    @EnvironmentObject private var sync: WatchSyncManager

    private let statusTimer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                segmentBadge

                // Hero: vertical feet.
                VStack(spacing: 0) {
                    Text(Format.feet(workout.verticalDescendedM))
                        .font(.system(size: 54, weight: .black, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(.white)
                        .minimumScaleFactor(0.5)
                        .lineLimit(1)
                    Text("VERT · FT")
                        .font(.system(size: 12, weight: .heavy))
                        .kerning(2)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity)

                HStack(spacing: 8) {
                    Metric(value: Format.mph(workout.currentSpeedMps), unit: "MPH", tint: .cyan)
                    Metric(value: "\(workout.runCount)", unit: "RUNS", tint: .green)
                }
                HStack(spacing: 8) {
                    Metric(value: workout.heartRate > 0 ? "\(Int(workout.heartRate))" : "—",
                           unit: "BPM", tint: .pink)
                    Metric(value: Format.clock(workout.elapsed), unit: "TIME", tint: .orange)
                }

                controls
            }
            .padding(.horizontal, 6)
            .padding(.bottom, 8)
        }
        .containerBackground(.black.gradient, for: .navigation)
        .navigationBarBackButtonHidden(true)
        .onReceive(statusTimer) { _ in pushStatus() }
    }

    // MARK: Pieces

    private var segmentBadge: some View {
        let isRun = workout.segment == .run
        return Label(isRun ? "SKIING" : "ON LIFT",
                     systemImage: isRun ? "figure.skiing.downhill" : "arrow.up.forward")
            .font(.system(size: 13, weight: .heavy))
            .kerning(1)
            .padding(.horizontal, 12).padding(.vertical, 5)
            .background((isRun ? Color.green : Color.blue).opacity(0.25), in: Capsule())
            .foregroundStyle(isRun ? .green : .blue)
            .overlay(Capsule().stroke(isRun ? Color.green : Color.blue, lineWidth: 1.5))
    }

    private var controls: some View {
        HStack(spacing: 10) {
            Button {
                workout.togglePause()
            } label: {
                Image(systemName: workout.isPaused ? "play.fill" : "pause.fill")
                    .font(.title2)
                    .frame(maxWidth: .infinity, minHeight: 48)
            }
            .tint(.yellow)
            .buttonStyle(.borderedProminent)

            Button(role: .destructive) {
                Task {
                    await workout.end()
                    if let session = workout.completedSession { sync.send(session) }
                }
            } label: {
                Image(systemName: "stop.fill")
                    .font(.title2)
                    .frame(maxWidth: .infinity, minHeight: 48)
            }
            .tint(.red)
            .buttonStyle(.borderedProminent)
        }
        .padding(.top, 4)
    }

    private func pushStatus() {
        guard workout.isRunning else { return }
        sync.sendLiveStatus(LiveStatusPayload(
            isRecording: true,
            isPaused: workout.isPaused,
            elapsedS: Int(workout.elapsed),
            verticalM: workout.verticalDescendedM,
            runCount: workout.runCount,
            currentSegment: workout.segment.rawValue
        ))
    }
}

// MARK: - Reusable metric tile

private struct Metric: View {
    let value: String
    let unit: String
    let tint: Color

    var body: some View {
        VStack(spacing: 1) {
            Text(value)
                .font(.system(size: 26, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(.white)
                .minimumScaleFactor(0.5)
                .lineLimit(1)
            Text(unit)
                .font(.system(size: 10, weight: .heavy))
                .kerning(1)
                .foregroundStyle(tint)
        }
        .frame(maxWidth: .infinity, minHeight: 56)
        .background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
    }
}

// MARK: - Formatting (metric → imperial display)

enum Format {
    private static let mToFt = 3.28084
    private static let mpsToMph = 2.23694

    static func feet(_ meters: Double) -> String {
        let ft = Int((meters * mToFt).rounded())
        return ft.formatted(.number.grouping(.automatic))
    }

    static func mph(_ mps: Double) -> String { "\(Int((mps * mpsToMph).rounded()))" }

    static func clock(_ seconds: TimeInterval) -> String {
        let s = Int(seconds)
        let h = s / 3600, m = (s % 3600) / 60, sec = s % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, sec) : String(format: "%d:%02d", m, sec)
    }
}
