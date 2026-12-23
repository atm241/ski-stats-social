import Foundation
import Combine

/// Direct HTTPS uploader + durable offline disk queue on Apple Watch.
///
/// Every finished ski day is written to `Documents/PendingUploads/*.gpx` BEFORE any network
/// request runs, and removed ONLY on HTTP 200 from `POST <apiBase>/api/uploads`. That way a
/// zero-bar Deer Valley parking lot or mid-canyon drive never loses a single run.
@MainActor
final class GaprDirectUploader: ObservableObject {

    enum UploadState: Equatable {
        case idle
        case uploading
        case uploaded(String) // e.g. "Deer Valley Resort · +14,200 ft"
        case queuedOffline(String)
        case failed(String)
    }

    @Published private(set) var state: UploadState = .idle
    @Published private(set) var pendingCount: Int = 0
    @Published private(set) var isUploading: Bool = false
    @Published private(set) var lastUploadedSummary: String?

    private let fm = FileManager.default
    private let queueDir: URL

    private let account: WatchAccount

    init(account: WatchAccount) {
        self.account = account
        let docs = fm.urls(for: .documentDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory())
        queueDir = docs.appendingPathComponent("PendingUploads", isDirectory: true)
        try? fm.createDirectory(at: queueDir, withIntermediateDirectories: true)
        refreshPendingCount()
    }

    /// Saves a completed session's GPX to disk first, then immediately tries uploading to Gapr.
    /// Returns false if the day couldn't be written to disk.
    @discardableResult
    func enqueueAndUpload(_ session: CompletedSkiSession) -> Bool {
        // Without a track the server has nothing to measure, and would refuse the file every time.
        guard session.trackPoints.count >= 2 else {
            state = .failed("No GPS recorded, so there's nothing to upload. Check that Gapr can use your location.")
            return true
        }
        let name = session.suggestedFileName
        let gpx = session.gpx(name: name)
        return enqueueRawGpx(name: name, gpx: gpx)
    }

    @discardableResult
    func enqueueRawGpx(name: String, gpx: String) -> Bool {
        let safeName = name.hasSuffix(".gpx") ? name : "\(name).gpx"
        let url = queueDir.appendingPathComponent(safeName)
        do {
            try gpx.write(to: url, atomically: true, encoding: .utf8)
            refreshPendingCount()
            state = .queuedOffline("Saved on Watch — uploading…")
            Task { await uploadAllPending() }
            return true
        } catch {
            state = .failed("Could not save GPX locally")
            return false
        }
    }

    func refreshPendingCount() {
        let files = pendingFiles()
        pendingCount = files.count
    }

    /// Uploads every queued `.gpx` file in order. Safe to call repeatedly (server deduplicates).
    func uploadAllPending() async {
        guard !isUploading else { return }
        let files = pendingFiles()
        pendingCount = files.count
        guard !files.isEmpty else { return }

        guard let token = account.token else {
            state = .queuedOffline("Saved on Watch. Connect your account to upload.")
            return
        }

        isUploading = true
        state = .uploading
        defer {
            isUploading = false
            refreshPendingCount()
        }

        var lastSummary: String?
        var lastError: String?
        var refusal: String?

        for fileURL in files {
            do {
                let gpx = try String(contentsOf: fileURL, encoding: .utf8)
                let summary = try await postGpx(name: fileURL.lastPathComponent, gpx: gpx, token: token)
                try? fm.removeItem(at: fileURL)
                lastSummary = summary
                refusal = nil // files go oldest first: the newest day decides what the screen says
            } catch UploadError.signedOut {
                account.tokenRejected()
                lastError = "Connect your account to upload."
                break
            } catch UploadError.refused(let reason) {
                // Sending it again won't help. Keep the file, but out of the queue so other days aren't held up.
                setAside(fileURL)
                refusal = reason
            } catch {
                lastError = error.localizedDescription
            }
        }

        refreshPendingCount()
        if let lastSummary { lastUploadedSummary = lastSummary }
        if let refusal {
            state = .failed("Gapr couldn't use this recording: \(refusal)")
        } else if pendingCount == 0, let lastSummary {
            state = .uploaded(lastSummary)
        } else if let lastError {
            state = .queuedOffline("Saved offline · \(lastError)")
        }
    }

    /// Moves a file the server refused into `Documents/RefusedUploads`.
    private func setAside(_ fileURL: URL) {
        let dir = queueDir.deletingLastPathComponent().appendingPathComponent("RefusedUploads", isDirectory: true)
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let target = dir.appendingPathComponent(fileURL.lastPathComponent)
        try? fm.removeItem(at: target)
        try? fm.moveItem(at: fileURL, to: target)
    }

    private func pendingFiles() -> [URL] {
        (try? fm.contentsOfDirectory(at: queueDir, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension.lowercased() == "gpx" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }) ?? []
    }

    // MARK: - HTTP POST /api/uploads

    private struct UploadRequest: Encodable {
        struct FileItem: Encodable {
            let name: String
            let gpx: String
        }
        let source: String
        let files: [FileItem]
    }

    private struct UploadResponse: Decodable {
        struct SavedDay: Decodable {
            let resortName: String?
            let verticalM: Double?
        }
        struct FileResult: Decodable {
            let saved: [SavedDay]?
            let notes: [String]?
            let error: String?
            /// true when the server had a problem of its own, so the same file is worth sending again
            let retry: Bool?
        }
        let results: [FileResult]?
        let error: String?
    }

    private func postGpx(name: String, gpx: String, token: String) async throws -> String {
        guard let url = URL(string: "\(WatchAccount.apiBase)/api/uploads") else {
            throw UploadError.message("Invalid server URL")
        }

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 30
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.httpBody = try JSONEncoder().encode(
            UploadRequest(source: "recorder", files: [.init(name: name, gpx: gpx)])
        )

        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse else {
            throw UploadError.message("No server response")
        }

        if http.statusCode == 401 { throw UploadError.signedOut }

        let decoded = try? JSONDecoder().decode(UploadResponse.self, from: data)
        guard http.statusCode == 200 else {
            let msg = decoded?.error ?? "HTTP \(http.statusCode)"
            throw UploadError.message(msg)
        }

        if let first = decoded?.results?.first {
            if let err = first.error {
                throw first.retry == true ? UploadError.message(err) : UploadError.refused(err)
            }
            if let day = first.saved?.first {
                let resort = day.resortName ?? "Ski Day"
                if let vertM = day.verticalM {
                    let ft = Int((vertM * 3.28084).rounded())
                    return "\(resort) · +\(ft.formatted()) ft"
                }
                return resort
            }
            if let note = first.notes?.first {
                return note
            }
        }
        return "Uploaded to Gapr"
    }

    private enum UploadError: LocalizedError {
        case message(String)
        case refused(String)
        case signedOut
        var errorDescription: String? {
            switch self {
            case .message(let m), .refused(let m): return m
            case .signedOut: return "Connect your account to upload."
            }
        }
    }
}
