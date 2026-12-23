import SwiftUI

/// Shows the code that links this watch to a Gapr account.
struct ConnectView: View {
    @EnvironmentObject private var account: WatchAccount
    @EnvironmentObject private var uploader: GaprDirectUploader
    @Environment(\.dismiss) private var dismiss
    @State private var attempt = 0

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                switch account.state {
                case .connected:
                    Label("Connected", systemImage: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                    Button("Done") { dismiss() }
                case .showingCode(let code):
                    Text(code)
                        .font(.system(size: 34, weight: .black, design: .monospaced))
                        .minimumScaleFactor(0.6)
                        .lineLimit(1)
                        .foregroundStyle(.white)
                    Text("Enter this in Gapr on your iPhone, under You, or on the website under Settings, Adding days.")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                case .starting:
                    ProgressView()
                case .signedOut:
                    if let message = account.message {
                        Text(message)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                    }
                    Button("Get a code") { attempt += 1 }
                        .tint(.green)
                        .buttonStyle(.borderedProminent)
                }
            }
            .padding(.horizontal, 8)
        }
        .navigationTitle("Connect")
        .task(id: attempt) {
            await account.connect()
            if account.isConnected { await uploader.uploadAllPending() }
        }
    }
}
