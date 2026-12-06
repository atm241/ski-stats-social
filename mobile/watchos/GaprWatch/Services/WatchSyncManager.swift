import Foundation
import WatchConnectivity
import Combine

/// Gets a finished ski day off the watch and onto the paired iPhone, reliably, even if the phone is
/// in a pocket with no signal on the chairlift.
///
/// Strategy:
///   - `transferFile` for the GPX itself — WatchConnectivity queues file transfers and retries them
///     across app launches and reconnects, which is exactly what we want for guaranteed delivery.
///   - `transferUserInfo` for the lightweight live-status heartbeat (recording / vert / run count)
///     so the Gapr phone app can show a "recording on Watch" banner. These are FIFO and coalescible.
///   - A local retry queue in the watch's Documents directory: every session is written to disk and
///     only removed once WatchConnectivity confirms the file transfer finished. On launch / when the
///     session reactivates we re-enqueue anything still on disk.
///
/// The iPhone side (`ios-bridge/GaprWatchBridge.swift`) receives the file and drops it into Gapr's
/// upload queue, where the existing `/api/uploads` path sends it on.
@MainActor
final class WatchSyncManager: NSObject, ObservableObject {

    enum DeliveryState: Equatable {
        case idle
        case queued
        case transferring
        case delivered
        case failed(String)
    }

    @Published private(set) var state: DeliveryState = .idle
    @Published private(set) var pendingCount = 0
    @Published private(set) var isReachable = false

    private let session: WCSession? = WCSession.isSupported() ? .default : nil

    /// Folder of GPX files still awaiting confirmed delivery.
    private let queueDir: URL = {
        let base = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let dir = base.appendingPathComponent("PendingUploads", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    func activate() {
        guard let session else { return }
        session.delegate = self
        session.activate()
        refreshPendingCount()
    }

    // MARK: - Public API

    /// Persist a finished session and start (or queue) its delivery to the iPhone.
    func send(_ completed: CompletedSkiSession) {
        let fileURL = queueDir.appendingPathComponent(completed.suggestedFileName)
        do {
            try completed.gpx().data(using: .utf8)?.write(to: fileURL, options: .atomic)
        } catch {
            state = .failed("Couldn't save the recording: \(error.localizedDescription)")
            return
        }
        refreshPendingCount()
        state = .queued
        flushQueue()
    }

    /// Fire-and-forget live status heartbeat. Safe to call once per second.
    func sendLiveStatus(_ payload: LiveStatusPayload) {
        guard let session, session.activationState == .activated else { return }
        session.transferUserInfo(payload.dictionary)
    }

    /// Re-enqueue every GPX still on disk. Called on activation, reachability changes, and app launch.
    func flushQueue() {
        guard let session else { return }
        guard session.activationState == .activated else { return }
        let files = (try? FileManager.default.contentsOfDirectory(at: queueDir, includingPropertiesForKeys: nil)) ?? []
        let gpxFiles = files.filter { $0.pathExtension == "gpx" }
        guard !gpxFiles.isEmpty else { refreshPendingCount(); return }

        // Avoid double-queuing files WatchConnectivity is already carrying.
        let inFlight = Set(session.outstandingFileTransfers.map { $0.file.fileURL.lastPathComponent })
        for url in gpxFiles where !inFlight.contains(url.lastPathComponent) {
            session.transferFile(url, metadata: [
                "type": "gapr.gpx",
                "fileName": url.lastPathComponent,
                "source": "recorder", // matches POST /api/uploads { source: "recorder" }
            ])
        }
        state = .transferring
        refreshPendingCount()
    }

    private func refreshPendingCount() {
        let files = (try? FileManager.default.contentsOfDirectory(at: queueDir, includingPropertiesForKeys: nil)) ?? []
        pendingCount = files.filter { $0.pathExtension == "gpx" }.count
    }

    private func removeFromQueue(named fileName: String) {
        let url = queueDir.appendingPathComponent(fileName)
        try? FileManager.default.removeItem(at: url)
        refreshPendingCount()
        if pendingCount == 0 { state = .delivered }
    }
}

// MARK: - WCSessionDelegate

extension WatchSyncManager: WCSessionDelegate {
    nonisolated func session(_ session: WCSession,
                             activationDidCompleteWith activationState: WCSessionActivationState,
                             error: Error?) {
        Task { @MainActor in
            self.isReachable = session.isReachable
            if activationState == .activated { self.flushQueue() }
        }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in
            self.isReachable = session.isReachable
            if session.isReachable { self.flushQueue() }
        }
    }

    nonisolated func session(_ session: WCSession, didFinish fileTransfer: WCSessionFileTransfer, error: Error?) {
        let fileName = fileTransfer.file.metadata?["fileName"] as? String ?? fileTransfer.file.fileURL.lastPathComponent
        Task { @MainActor in
            if let error {
                self.state = .failed(error.localizedDescription) // stays on disk; retried on next flush
            } else {
                self.removeFromQueue(named: fileName)
            }
        }
    }

    // watchOS only needs activation; these are required no-ops on the counterpart platform.
    #if os(iOS)
    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}
    nonisolated func sessionDidDeactivate(_ session: WCSession) { session.activate() }
    #endif
}
