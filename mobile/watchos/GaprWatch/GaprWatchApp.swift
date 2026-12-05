import SwiftUI
import AppIntents
import WidgetKit

/// Gapr companion app for Apple Watch. One screen flow: idle → recording HUD → summary → sync.
///
/// The app also vends a `StartSkiWorkoutIntent` so that:
///   - the Apple Watch Ultra **Action Button** can be mapped to "Start Gapr ski workout",
///   - Siri / Shortcuts can start a session hands-free with gloves on,
///   - the watch-face complication can deep-launch straight into recording.
@main
struct GaprWatchApp: App {
    @StateObject private var workout = SkiWorkoutManager()
    @StateObject private var sync = WatchSyncManager()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(workout)
                .environmentObject(sync)
                .onAppear {
                    sync.activate()
                    GaprWatchApp.shared = (workout, sync)
                }
                // Complication quick-launch (gapr://start) begins recording immediately.
                .onOpenURL { url in
                    if url.host == "start", !workout.isRunning {
                        Task { await workout.start() }
                    }
                }
        }
    }

    /// Weakly-held handles so an AppIntent fired from the Action Button / Siri can reach the live
    /// managers. Populated once the scene appears.
    @MainActor static var shared: (workout: SkiWorkoutManager, sync: WatchSyncManager)?
}

// MARK: - Root routing

struct RootView: View {
    @EnvironmentObject private var workout: SkiWorkoutManager
    @EnvironmentObject private var sync: WatchSyncManager

    var body: some View {
        NavigationStack {
            if workout.isRunning {
                RecordingView()
            } else if let session = workout.completedSession {
                SummaryView(session: session)
            } else {
                StartView()
            }
        }
    }
}

// MARK: - Start screen

struct StartView: View {
    @EnvironmentObject private var workout: SkiWorkoutManager
    @EnvironmentObject private var sync: WatchSyncManager

    var body: some View {
        VStack(spacing: 14) {
            Text("GAPR")
                .font(.system(size: 30, weight: .black, design: .rounded))
                .kerning(2)
                .foregroundStyle(.white)

            Text("Record your day")
                .font(.footnote)
                .foregroundStyle(.secondary)

            Button {
                Task { await workout.start() }
            } label: {
                Label("Start Skiing", systemImage: "figure.skiing.downhill")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
            }
            .tint(.green)
            .buttonStyle(.borderedProminent)

            if sync.pendingCount > 0 {
                Label("\(sync.pendingCount) day\(sync.pendingCount == 1 ? "" : "s") waiting to sync",
                      systemImage: "arrow.triangle.2.circlepath")
                    .font(.caption2)
                    .foregroundStyle(.orange)
            }
        }
        .padding()
        .containerBackground(.black.gradient, for: .navigation)
    }
}

// MARK: - App Intent (Action Button / Siri / complication quick-launch)

struct StartSkiWorkoutIntent: AppIntent {
    static var title: LocalizedStringResource = "Start Gapr Ski Workout"
    static var description = IntentDescription("Begin recording a downhill ski session with Gapr.")

    /// Bring the app forward so the HUD is visible when started from the Action Button.
    static var openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        if let workout = GaprWatchApp.shared?.workout {
            await workout.start()
        }
        return .result()
    }
}

/// Exposes the intent to the Action Button (Settings ▸ Action Button ▸ Shortcut) and Siri.
struct GaprShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartSkiWorkoutIntent(),
            phrases: [
                "Start skiing with \(.applicationName)",
                "Record a ski day with \(.applicationName)",
            ],
            shortTitle: "Start Skiing",
            systemImageName: "figure.skiing.downhill"
        )
    }
}
