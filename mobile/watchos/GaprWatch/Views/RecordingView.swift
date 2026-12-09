import SwiftUI
import WatchKit

/// Slopes-style 3-page watchOS recording experience:
///   - Page 0 (swipe right): Glove-friendly Controls (Pause/Resume, Water Lock, End Day + confirm)
///   - Page 1 (default):     Always-On Ski HUD (state badge, live HR, giant vertical ft, runs/top/now mph)
///   - Page 2 (swipe left):  Live Current Run + Today's Run-by-Run Splits for chairlift review
struct RecordingView: View {
    @EnvironmentObject private var workout: SkiWorkoutManager
    @EnvironmentObject private var sync: WatchSyncManager
    @EnvironmentObject private var uploader: GaprDirectUploader
    @Environment(\.isLuminanceReduced) private var isLuminanceReduced

    @State private var selectedPage = 1
    @State private var confirmEnd = false

    private let statusTimer = Timer.publish(every: 2, on: .main, in: .common).autoconnect()

    var body: some View {
        TabView(selection: $selectedPage) {
            controlsPage.tag(0)
            hudPage.tag(1)
            runsPage.tag(2)
        }
        .tabViewStyle(.page)
        .containerBackground(.black.gradient, for: .navigation)
        .navigationBarBackButtonHidden(true)
        .onReceive(statusTimer) { _ in pushStatus() }
        .confirmationDialog("End Ski Day?", isPresented: $confirmEnd, titleVisibility: .visible) {
            Button("End & Upload to Gapr", role: .destructive) {
                Task {
                    await workout.end()
                    if let session = workout.completedSession {
                        uploader.enqueueAndUpload(session)
                        sync.send(session)
                    }
                }
            }
            Button("Keep Skiing", role: .cancel) {}
        }
    }

    // MARK: - Page 0: Controls (Slopes left-pane)

    private var controlsPage: some View {
        VStack(spacing: 10) {
            HStack(spacing: 10) {
                Button {
                    workout.togglePause()
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: workout.isPaused ? "play.fill" : "pause.fill")
                            .font(.title3)
                        Text(workout.isPaused ? "Resume" : "Pause")
                            .font(.caption2.weight(.semibold))
                    }
                    .frame(maxWidth: .infinity, minHeight: 54)
                }
                .tint(workout.isPaused ? .green : .yellow)
                .buttonStyle(.borderedProminent)

                Button {
                    WKInterfaceDevice.current().enableWaterLock()
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: "drop.fill")
                            .font(.title3)
                        Text("Lock")
                            .font(.caption2.weight(.semibold))
                    }
                    .frame(maxWidth: .infinity, minHeight: 54)
                }
                .tint(.cyan)
                .buttonStyle(.borderedProminent)
            }

            Button(role: .destructive) {
                confirmEnd = true
            } label: {
                Label("End Ski Day", systemImage: "stop.fill")
                    .font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .tint(.red)
            .buttonStyle(.borderedProminent)
        }
        .padding(.horizontal, 6)
    }

    // MARK: - Page 1: Main Ski HUD (Always-On aware)

    private var hudPage: some View {
        VStack(spacing: 6) {
            // Top bar: SKIING / ON LIFT / PAUSED pill + HR
            HStack {
                segmentBadge
                Spacer()
                if workout.heartRate > 0 {
                    HStack(spacing: 3) {
                        Image(systemName: "heart.fill")
                            .font(.caption2)
                            .foregroundStyle(isLuminanceReduced ? Color.gray : Color.pink)
                        Text("\(Int(workout.heartRate))")
                            .font(.system(size: 14, weight: .bold, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(isLuminanceReduced ? Color.gray : Color.white)
                    }
                }
            }
            .padding(.horizontal, 4)

            // Hero vertical feet
            VStack(spacing: -2) {
                Text(Format.feet(workout.verticalDescendedM))
                    .font(.system(size: 52, weight: .black, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(isLuminanceReduced ? .white.opacity(0.75) : .white)
                    .minimumScaleFactor(0.45)
                    .lineLimit(1)
                Text("VERT FT")
                    .font(.system(size: 10, weight: .heavy))
                    .kerning(2)
                    .foregroundStyle(isLuminanceReduced ? Color.gray : Color.cyan)
            }

            // 3-column Slopes-style bar: RUNS · TOP MPH · NOW MPH
            HStack(spacing: 5) {
                MiniTile(value: "\(workout.runCount)", label: "RUNS", tint: .green, dimmed: isLuminanceReduced)
                MiniTile(value: Format.mph(workout.topSpeedMps), label: "TOP", tint: .orange, dimmed: isLuminanceReduced)
                MiniTile(value: Format.mph(workout.currentSpeedMps), label: "MPH", tint: .cyan, dimmed: isLuminanceReduced)
            }

            HStack(spacing: 6) {
                Text(Format.clock(workout.elapsed))
                    .font(.system(size: 13, weight: .semibold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
                if !isLuminanceReduced {
                    HStack(spacing: 3) {
                        Circle()
                            .fill(workout.gpsFixCount > 0 ? Color.green : Color.orange)
                            .frame(width: 5, height: 5)
                        Text(workout.gpsAccuracyM.map { "GPS ±\(Int($0.rounded()))m" } ?? "GPS…")
                            .font(.system(size: 10, weight: .semibold, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
        .padding(.horizontal, 4)
    }

    // MARK: - Page 2: Runs Breakdown (Chairlift review)

    private var runsPage: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                Text("TODAY'S RUNS")
                    .font(.system(size: 11, weight: .heavy))
                    .kerning(1.5)
                    .foregroundStyle(.secondary)

                if workout.segment == .run && workout.currentRunVerticalM > 0 {
                    HStack {
                        VStack(alignment: .leading, spacing: 1) {
                            Text("LIVE RUN")
                                .font(.system(size: 10, weight: .heavy))
                                .foregroundStyle(.green)
                            Text("\(Format.feet(workout.currentRunVerticalM)) ft")
                                .font(.system(size: 18, weight: .bold, design: .rounded))
                                .monospacedDigit()
                        }
                        Spacer()
                        Text("\(Format.mph(workout.currentRunTopSpeedMps)) mph")
                            .font(.system(size: 15, weight: .bold, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(.cyan)
                    }
                    .padding(8)
                    .background(.green.opacity(0.16), in: RoundedRectangle(cornerRadius: 10))
                }

                if workout.completedRuns.isEmpty {
                    Text("Complete your first run to see lap vert & top speed here.")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .padding(.top, 4)
                } else {
                    ForEach(workout.completedRuns) { run in
                        HStack {
                            VStack(alignment: .leading, spacing: 1) {
                                Text("Run \(run.ordinal)")
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(.white)
                                Text(Format.clock(run.durationS))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            VStack(alignment: .trailing, spacing: 1) {
                                Text("\(Format.feet(run.verticalM)) ft")
                                    .font(.caption.weight(.bold))
                                    .monospacedDigit()
                                    .foregroundStyle(.green)
                                Text("\(Format.mph(run.maxSpeedMps)) mph")
                                    .font(.caption2.weight(.semibold))
                                    .monospacedDigit()
                                    .foregroundStyle(.cyan)
                            }
                        }
                        .padding(8)
                        .background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
                    }
                }
            }
            .padding(.horizontal, 6)
        }
    }

    // MARK: - Helpers

    private var segmentBadge: some View {
        let (label, icon, color): (String, String, Color) = {
            if workout.isPaused { return ("PAUSED", "pause.fill", .yellow) }
            if workout.segment == .run { return ("SKIING", "figure.skiing.downhill", .green) }
            return ("ON LIFT", "arrow.up.forward", .cyan)
        }()

        return Label(label, systemImage: icon)
            .font(.system(size: 11, weight: .heavy))
            .kerning(0.8)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(color.opacity(isLuminanceReduced ? 0.1 : 0.22), in: Capsule())
            .foregroundStyle(isLuminanceReduced ? Color.gray : color)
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

// MARK: - Compact metric tile

private struct MiniTile: View {
    let value: String
    let label: String
    let tint: Color
    let dimmed: Bool

    var body: some View {
        VStack(spacing: 1) {
            Text(value)
                .font(.system(size: 20, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(dimmed ? .white.opacity(0.7) : .white)
                .minimumScaleFactor(0.5)
                .lineLimit(1)
            Text(label)
                .font(.system(size: 9, weight: .heavy))
                .kerning(0.8)
                .foregroundStyle(dimmed ? Color.gray : tint)
        }
        .frame(maxWidth: .infinity, minHeight: 46)
        .background(.white.opacity(dimmed ? 0.03 : 0.07), in: RoundedRectangle(cornerRadius: 10))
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
        let s = max(0, Int(seconds))
        let h = s / 3600, m = (s % 3600) / 60, sec = s % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, sec) : String(format: "%d:%02d", m, sec)
    }
}
