import Foundation
import Security

/// Which Gapr account this watch uploads to.
///
/// Nothing personal is compiled into the app: the watch asks the server for a short code, the skier
/// enters it in the iPhone app or on the website, and the token that comes back is kept in the
/// watch's keychain.
@MainActor
final class WatchAccount: ObservableObject {

    static let apiBase = "https://gapr.tail365bd6.ts.net"

    enum State: Equatable {
        case signedOut
        case starting
        case showingCode(String)
        case connected
    }

    @Published private(set) var state: State
    @Published private(set) var message: String?
    private(set) var token: String?

    private static let pollSeconds: UInt64 = 3

    init() {
        token = Keychain.read()
        state = token == nil ? .signedOut : .connected
    }

    var isConnected: Bool { token != nil }

    /// Gets a code, shows it, and waits until it's entered or runs out. Cancelled with its view.
    func connect() async {
        guard !isConnected else { return }
        state = .starting
        message = nil
        do {
            let pairing: Pairing = try await post("/api/watch/pair", body: [:])
            state = .showingCode(pairing.code)
            let deadline = Date().addingTimeInterval(pairing.expiresInS)
            while Date() < deadline {
                try await Task.sleep(nanoseconds: Self.pollSeconds * 1_000_000_000)
                // A missed check (wrist down, no signal) is fine: ask again until the code runs out.
                guard let claim: Claim = try? await post("/api/watch/claim", body: ["secret": pairing.secret]) else {
                    try Task.checkCancellation()
                    continue
                }
                if claim.status == "connected", let newToken = claim.token {
                    Keychain.write(newToken)
                    token = newToken
                    state = .connected
                    return
                }
                if claim.status == "expired" { break }
            }
            state = .signedOut
            message = "That code ran out. Get a new one."
        } catch is CancellationError {
            state = .signedOut
        } catch {
            state = .signedOut
            message = "Couldn't reach Gapr. Check your connection."
        }
    }

    /// The server no longer accepts this token (it was revoked in Settings). Saved days stay on the watch.
    func tokenRejected() {
        Keychain.delete()
        token = nil
        state = .signedOut
        message = "This watch was signed out. Connect it again."
    }

    // MARK: - Server

    private struct Pairing: Decodable {
        let code: String
        let secret: String
        let expiresInS: Double
    }

    private struct Claim: Decodable {
        let status: String
        let token: String?
    }

    private func post<T: Decodable>(_ path: String, body: [String: String]) async throws -> T {
        guard let url = URL(string: Self.apiBase + path) else { throw URLError(.badURL) }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 15
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(body)
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard (resp as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(T.self, from: data)
    }
}

/// One keychain item. Readable after the first unlock, so uploads work with the wrist down.
private enum Keychain {
    private static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "gapr.watch",
        kSecAttrAccount as String: "token",
    ]

    static func read() -> String? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ value: String) {
        delete()
        var q = query
        q[kSecValueData as String] = Data(value.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(q as CFDictionary, nil)
    }

    static func delete() {
        SecItemDelete(query as CFDictionary)
    }
}
