import SwiftUI
import AppIntents

/// Gapr standalone watchOS app: idle → Slopes-style 3-page recording HUD → summary → direct Gapr upload.
@main
struct GaprWatchApp: App {
    @StateObject private var workout = SkiWorkoutManager()
    @StateObject private var sync = WatchSyncManager()
    @StateObject private var account: WatchAccount
    @StateObject private var uploader: GaprDirectUploader

    init() {
        let account = WatchAccount()
        _account = StateObject(wrappedValue: account)
        _uploader = StateObject(wrappedValue: GaprDirectUploader(account: account))
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(workout)
                .environmentObject(sync)
                .environmentObject(account)
                .environmentObject(uploader)
                .onAppear {
                    sync.activate()
                    uploader.refreshPendingCount()
                    GaprWatchApp.shared = (workout, sync, uploader)
                    workout.keepInterruptedDay = { uploader.enqueueAndUpload($0) }
                    if uploader.pendingCount > 0 {
                        Task { await uploader.uploadAllPending() }
                    }
                }
                .onOpenURL { url in
                    if url.host == "start", !workout.isRunning {
                        // a complication can open the app straight into this, before onAppear
                        workout.keepInterruptedDay = { uploader.enqueueAndUpload($0) }
                        Task { await workout.start() }
                    }
                }
        }
    }

    @MainActor static var shared: (workout: SkiWorkoutManager, sync: WatchSyncManager, uploader: GaprDirectUploader)?
}

// MARK: - Root routing

struct RootView: View {
    @EnvironmentObject private var workout: SkiWorkoutManager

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
    @EnvironmentObject private var uploader: GaprDirectUploader
    @EnvironmentObject private var account: WatchAccount

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                Text("GAPR")
                    .font(.system(size: 28, weight: .black, design: .rounded))
                    .kerning(2.5)
                    .foregroundStyle(.white)

                Button {
                    Task { await workout.start() }
                } label: {
                    Label("Start Skiing", systemImage: "figure.skiing.downhill")
                        .font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 46)
                }
                .tint(.green)
                .buttonStyle(.borderedProminent)

                if workout.hasInterruptedBackup {
                    Button {
                        if let recovered = workout.recoverInterruptedBackup() {
                            uploader.enqueueAndUpload(recovered)
                        }
                    } label: {
                        Label("Recover Unsaved Day", systemImage: "arrow.counterclockwise")
                            .font(.caption.weight(.semibold))
                            .frame(maxWidth: .infinity)
                    }
                    .tint(.yellow)
                    .buttonStyle(.borderedProminent)
                }

                if !account.isConnected {
                    NavigationLink {
                        ConnectView()
                    } label: {
                        Label("Connect account", systemImage: "link")
                            .font(.caption.weight(.semibold))
                            .frame(maxWidth: .infinity)
                    }
                    if uploader.pendingCount > 0 {
                        Text("\(uploader.pendingCount) saved on this watch, waiting to upload")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                    }
                } else if uploader.pendingCount > 0 {
                    Button {
                        Task { await uploader.uploadAllPending() }
                    } label: {
                        Label(
                            uploader.isUploading
                                ? "Uploading…"
                                : "Upload \(uploader.pendingCount) Saved Day\(uploader.pendingCount == 1 ? "" : "s")",
                            systemImage: "icloud.and.arrow.up"
                        )
                        .font(.caption.weight(.semibold))
                        .frame(maxWidth: .infinity)
                    }
                    .tint(.orange)
                    .buttonStyle(.borderedProminent)
                    .disabled(uploader.isUploading)
                } else {
                    Label("Connected to Gapr", systemImage: "link")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }

                if let last = uploader.lastUploadedSummary, uploader.pendingCount == 0 {
                    Label(last, systemImage: "checkmark.circle.fill")
                        .font(.caption2)
                        .foregroundStyle(.green)
                        .lineLimit(2)
                        .multilineTextAlignment(.center)
                }

                if workout.authorizationFailed {
                    Text("Enable Health & Location in Watch Settings")
                        .font(.caption2)
                        .foregroundStyle(.red)
                        .multilineTextAlignment(.center)
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
        }
        .containerBackground(.black.gradient, for: .navigation)
    }
}

// MARK: - App Intent (Action Button / Siri / complication quick-launch)

struct StartSkiWorkoutIntent: AppIntent {
    static var title: LocalizedStringResource = "Start Gapr Ski Workout"
    static var description = IntentDescription("Begin recording a downhill ski session with Gapr.")
    static var openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        if let workout = GaprWatchApp.shared?.workout {
            await workout.start()
        }
        return .result()
    }
}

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
