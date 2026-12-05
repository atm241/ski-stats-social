import SwiftUI

/// Post-session recap + live sync status. Shown once `end()` produces a `CompletedSkiSession`.
/// Confirms the day is on its way to the iPhone Gapr app (or queued offline for retry).
struct SummaryView: View {
    let session: CompletedSkiSession

    @EnvironmentObject private var workout: SkiWorkoutManager
    @EnvironmentObject private var sync: WatchSyncManager

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                Text("DAY COMPLETE")
                    .font(.system(size: 14, weight: .heavy)).kerning(2)
                    .foregroundStyle(.secondary)

                VStack(spacing: 0) {
                    Text(Format.feet(session.verticalDescendedM))
                        .font(.system(size: 50, weight: .black, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(.white)
                        .minimumScaleFactor(0.5).lineLimit(1)
                    Text("TOTAL VERT · FT")
                        .font(.system(size: 11, weight: .heavy)).kerning(2)
                        .foregroundStyle(.green)
                }

                HStack(spacing: 8) {
                    stat("\(session.runCount)", "RUNS")
                    stat(Format.mph(session.maxSpeedMps), "TOP MPH")
                }
                HStack(spacing: 8) {
                    stat(Format.clock(session.duration), "DURATION")
                    stat(milesText, "MILES")
                }

                syncStatus

                Button {
                    workout.clearCompleted()
                } label: {
                    Text("Done").frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .padding(.top, 2)
            }
            .padding(.horizontal, 6)
            .padding(.bottom, 8)
        }
        .containerBackground(.black.gradient, for: .navigation)
        .navigationBarBackButtonHidden(true)
    }

    private var milesText: String {
        String(format: "%.1f", session.distanceM / 1609.344)
    }

    @ViewBuilder private var syncStatus: some View {
        switch sync.state {
        case .delivered:
            banner("Synced to iPhone", systemImage: "checkmark.circle.fill", color: .green)
        case .transferring, .queued:
            banner(sync.isReachable ? "Sending to iPhone…" : "Saved — will sync when in range",
                   systemImage: "arrow.triangle.2.circlepath", color: .orange)
        case .failed(let message):
            banner("Will retry: \(message)", systemImage: "exclamationmark.triangle.fill", color: .yellow)
        case .idle:
            EmptyView()
        }
    }

    private func stat(_ value: String, _ unit: String) -> some View {
        VStack(spacing: 1) {
            Text(value)
                .font(.system(size: 22, weight: .bold, design: .rounded))
                .monospacedDigit().foregroundStyle(.white)
                .minimumScaleFactor(0.5).lineLimit(1)
            Text(unit).font(.system(size: 10, weight: .heavy)).kerning(1).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, minHeight: 50)
        .background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
    }

    private func banner(_ text: String, systemImage: String, color: Color) -> some View {
        Label(text, systemImage: systemImage)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(color)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(8)
            .background(color.opacity(0.15), in: RoundedRectangle(cornerRadius: 10))
    }
}
