import SwiftUI

/// Post-session recap showing Apple Health save status and direct cloud upload status to Gapr.
struct SummaryView: View {
    let session: CompletedSkiSession

    @EnvironmentObject private var workout: SkiWorkoutManager
    @EnvironmentObject private var uploader: GaprDirectUploader

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Text("DAY COMPLETE")
                    .font(.system(size: 12, weight: .heavy))
                    .kerning(2)
                    .foregroundStyle(.secondary)

                VStack(spacing: 0) {
                    Text(Format.feet(session.verticalDescendedM))
                        .font(.system(size: 46, weight: .black, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(.white)
                        .minimumScaleFactor(0.5)
                        .lineLimit(1)
                    Text("TOTAL VERT · FT")
                        .font(.system(size: 10, weight: .heavy))
                        .kerning(2)
                        .foregroundStyle(.green)
                }

                HStack(spacing: 6) {
                    stat("\(session.runCount)", "RUNS")
                    stat(Format.mph(session.maxSpeedMps), "TOP MPH")
                }
                HStack(spacing: 6) {
                    stat(Format.clock(session.duration), "TIME")
                    stat(milesText, "MILES")
                }

                if workout.savedToHealth {
                    banner("Saved to Apple Health", systemImage: "heart.fill", color: .pink)
                }

                uploadBanner

                if uploader.pendingCount > 0 && !uploader.isUploading {
                    Button {
                        Task { await uploader.uploadAllPending() }
                    } label: {
                        Label("Retry Upload", systemImage: "arrow.clockwise")
                            .frame(maxWidth: .infinity)
                    }
                    .tint(.orange)
                    .buttonStyle(.borderedProminent)
                }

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

    @ViewBuilder private var uploadBanner: some View {
        switch uploader.state {
        case .uploaded(let summary):
            banner("Gapr: \(summary)", systemImage: "checkmark.circle.fill", color: .green)
        case .uploading:
            banner("Uploading to Gapr…", systemImage: "icloud.and.arrow.up", color: .cyan)
        case .queuedOffline(let msg):
            banner(msg, systemImage: "arrow.triangle.2.circlepath", color: .orange)
        case .failed(let msg):
            banner(msg, systemImage: "exclamationmark.triangle.fill", color: .yellow)
        case .idle:
            EmptyView()
        }
    }

    private func stat(_ value: String, _ unit: String) -> some View {
        VStack(spacing: 1) {
            Text(value)
                .font(.system(size: 20, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(.white)
                .minimumScaleFactor(0.5)
                .lineLimit(1)
            Text(unit)
                .font(.system(size: 9, weight: .heavy))
                .kerning(1)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, minHeight: 46)
        .background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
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
