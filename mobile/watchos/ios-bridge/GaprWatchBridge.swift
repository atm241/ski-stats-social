import Foundation
import WatchConnectivity
import React

/// iPhone-side receiver for files the Apple Watch sends via WatchConnectivity.
///
/// Drop this (and its `.m`) into the Expo iOS target. It owns the phone's `WCSession`, catches the
/// GPX files the watch transfers with `transferFile`, copies them into a well-known "watch inbox"
/// folder inside the app's Documents, and emits a React Native event so the JS layer can enqueue
/// them for `POST /api/uploads` using the same path as `src/lib/health.ts`.
///
/// ## Wiring into the Expo app (JS side)
/// ```ts
/// import { NativeEventEmitter, NativeModules } from "react-native";
/// import { File } from "expo-file-system";
/// import { api } from "./api";
///
/// const { GaprWatchBridge } = NativeModules;
/// const emitter = new NativeEventEmitter(GaprWatchBridge);
///
/// // Replay anything delivered while JS was asleep, then listen for new arrivals.
/// export function watchWatch(token: string) {
///   const push = async (path: string, name: string) => {
///     const gpx = new File(path).textSync();
///     await api("/api/uploads", {
///       method: "POST", token,
///       body: JSON.stringify({ source: "recorder", files: [{ name, gpx }] }),
///     });
///     GaprWatchBridge.markConsumed(path);
///   };
///   GaprWatchBridge.drainPending().then((files: { path: string; name: string }[]) =>
///     files.forEach((f) => push(f.path, f.name)),
///   );
///   const sub = emitter.addListener("GaprWatchGPXReceived", (f) => push(f.path, f.name));
///   return () => sub.remove();
/// }
/// ```
@objc(GaprWatchBridge)
final class GaprWatchBridge: RCTEventEmitter {

    private var hasListeners = false

    /// Where received GPX files land until JS confirms the upload.
    private static var inboxDir: URL {
        let base = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let dir = base.appendingPathComponent("WatchInbox", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    override init() {
        super.init()
        if WCSession.isSupported() {
            let session = WCSession.default
            session.delegate = self
            session.activate()
        }
    }

    // MARK: RCTEventEmitter

    override static func requiresMainQueueSetup() -> Bool { false }

    override func supportedEvents() -> [String]! { ["GaprWatchGPXReceived", "GaprWatchLiveStatus"] }

    override func startObserving() { hasListeners = true }
    override func stopObserving() { hasListeners = false }

    // MARK: Exposed to JS

    /// Returns every GPX currently sitting in the inbox (delivered while JS wasn't listening).
    @objc(drainPending:rejecter:)
    func drainPending(resolve: RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
        let files = (try? FileManager.default.contentsOfDirectory(at: Self.inboxDir, includingPropertiesForKeys: nil)) ?? []
        let payload = files
            .filter { $0.pathExtension == "gpx" }
            .map { ["path": $0.path, "name": $0.lastPathComponent] }
        resolve(payload)
    }

    /// JS calls this once a file has been uploaded, so we can delete it.
    @objc(markConsumed:)
    func markConsumed(_ path: String) {
        try? FileManager.default.removeItem(atPath: path)
    }

    // MARK: Helpers

    private func emit(_ name: String, _ body: [String: Any]) {
        guard hasListeners else { return }
        sendEvent(withName: name, body: body)
    }
}

// MARK: - WCSessionDelegate

extension GaprWatchBridge: WCSessionDelegate {
    func session(_ session: WCSession, activationDidComplete activationState: WCSessionActivationState, error: Error?) {}
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() } // re-activate for watch swaps

    /// A GPX file arrived from the watch. Copy it into the inbox and notify JS.
    func session(_ session: WCSession, didReceive file: WCSessionFile) {
        let suggestedName = (file.metadata?["fileName"] as? String) ?? file.fileURL.lastPathComponent
        let dest = Self.inboxDir.appendingPathComponent(suggestedName)
        try? FileManager.default.removeItem(at: dest)
        do {
            // The URL in `file` is temporary; it must be moved/copied synchronously in this callback.
            try FileManager.default.copyItem(at: file.fileURL, to: dest)
            DispatchQueue.main.async { self.emit("GaprWatchGPXReceived", ["path": dest.path, "name": suggestedName]) }
        } catch {
            NSLog("GaprWatchBridge: failed to copy received GPX: \(error.localizedDescription)")
        }
    }

    /// Lightweight live status heartbeat from the watch (recording / vert / run count).
    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        guard userInfo["type"] as? String == "gapr.liveStatus" else { return }
        DispatchQueue.main.async { self.emit("GaprWatchLiveStatus", userInfo) }
    }
}
