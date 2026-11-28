import Foundation

/// Offerlane credits (v4 P5.5, H2): AI calls paid from the user's balance on the Offerlane API (POST /v1/ai/chat), the one
/// route where text passes the server (D3, zero-retention routing there). No key: the bearer is the cloud sign-in (Settings →
/// Sync), read from the profile Keychain on every call, so signing in again works without rebuilding the client.
/// The same rules as the web (apps/web/src/ai.ts): plain words for 401/402/404/429/502, curated models only (the server checks).
public struct ManagedClient: LLMClient {
    public let api: URL
    public let modelFast: String
    public let modelSmart: String
    let token: @Sendable () -> String?
    let session: URLSession
    public var displayName: String { "Offerlane credits · \(modelSmart)" }
    public var billed: Bool { true }

    public init(api: URL, modelFast: String, modelSmart: String, session: URLSession = .shared, token: @escaping @Sendable () -> String?) {
        self.api = api; self.modelFast = modelFast; self.modelSmart = modelSmart; self.session = session; self.token = token
    }

    /// The signed-in session's bearer, or nil (signed out or expired).
    public static func token(_ keychain: Keychain) -> String? {
        keychain.get(account: CloudSession.keychainAccount).flatMap { try? JSONDecoder().decode(CloudSession.self, from: Data($0.utf8)) }
            .flatMap { $0.isValid ? $0.token : nil }
    }

    static let offline = "Couldn't reach Offerlane's server. Check your internet connection and try again."
    static func failure(_ code: Int, _ resp: URLResponse?) -> LLMError {
        switch code {
        case 401: .notSignedIn("Your Offerlane sign-in has expired. Sign in again in Settings → Sync to use Offerlane credits.")
        case 402: .other("You're out of Offerlane credits. Buy more in Connect AI.")
        case 404: .other("Offerlane credits aren't offered on this server. Choose another AI in Connect AI.")
        case 429: .rateLimited("Too many AI requests in a short time (error 429). Wait a minute and try again.", retryAfter: (resp as? HTTPURLResponse)?.retryAfter)
        case 502: .http(502, "The AI service behind Offerlane credits failed. Nothing was charged.")
        default: .http(code, "")  // the server's body is an error code only, never the prompt
        }
    }

    /// One authenticated call; nil token = signed out.
    func call(_ method: String, _ path: String, _ body: [String: Any]?, timeout: TimeInterval) async throws -> (Int, Data, URLResponse) {
        guard CloudConfig.allowed(api) else { throw LLMError.other("Offerlane's server isn't using a secure connection, so Offerlane didn't use it.") }
        guard let t = token() else { throw Self.failure(401, nil) }
        var req = URLRequest(url: api.appendingPathComponent(path))
        req.httpMethod = method; req.timeoutInterval = timeout
        req.setValue("Bearer \(t)", forHTTPHeaderField: "authorization")
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "content-type")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        try Task.checkCancellation()
        do { let (d, r) = try await session.data(for: req); return ((r as? HTTPURLResponse)?.statusCode ?? 0, d, r) }
        catch is CancellationError { throw LLMError.cancelled }
        catch let e as URLError where e.code == .cancelled { throw LLMError.cancelled }
        catch { throw LLMError.unreachable(Self.offline) }
    }

    public func complete(_ r: LLMRequest) async throws -> LLMResponse {
        let model = r.smart ? modelSmart : modelFast
        // The server takes one system and one prompt: the cached context goes first in the prompt (no prompt caching here).
        let prompt = r.cache.isEmpty ? r.prompt : r.cache + "\n\n" + r.prompt
        let (code, data, resp) = try await call("POST", "v1/ai/chat", ["model": model, "system": r.system.isEmpty ? LLMRequest.defaultSystem : r.system,
                                                                       "prompt": prompt, "maxTokens": min(8000, max(1, r.maxTokens))], timeout: 300)
        guard code == 200 else { throw Self.failure(code, resp) }
        struct Reply: Decodable { var text: String; var costMicroUsd: Int }
        guard let reply = try? JSONDecoder().decode(Reply.self, from: data) else { throw LLMError.badJSON("managed reply") }
        return LLMResponse(text: reply.text, model: model, usd: Double(reply.costMicroUsd) / 1_000_000)
    }

    // MARK: balance and purchase (Connect AI)

    public struct Credits: Decodable, Sendable, Equatable {
        public var balanceMicroUsd: Int
        public var models: [String]
        public var dollars: String { String(format: "$%.2f", Double(balanceMicroUsd) / 1_000_000) }
    }

    /// The balance, or nil when credits are off on this server (404): then Connect AI doesn't offer them.
    public func credits() async throws -> Credits? {
        let (code, data, resp) = try await call("GET", "v1/ai/credits", nil, timeout: 15)
        if code == 404 { return nil }
        guard code == 200 else { throw Self.failure(code, resp) }
        guard let c = try? JSONDecoder().decode(Credits.self, from: data) else { throw LLMError.badJSON("credits") }
        return c
    }

    /// The OpenRouter curated picks (providers.json) whose smart and fast models the server lists; the server refuses any other.
    public static func picks(_ c: Credits) -> [ProviderSpec.Pick] {
        let all = (try? ProviderRegistry.load())?.first { $0.id == "openrouter" }?.picks ?? []
        return all.filter { c.models.contains($0.id) && c.models.contains($0.fast ?? $0.id) }
    }

    /// Credit packs (libs/contract PACKS); the server sets the price.
    public static let packs: [(id: String, label: String)] = [("usd5", "$5"), ("usd10", "$10"), ("usd20", "$20")]

    /// A Stripe Checkout page for one pack, to open in the browser.
    public func checkout(pack: String) async throws -> URL {
        let (code, data, resp) = try await call("POST", "v1/billing/checkout", ["pack": pack], timeout: 20)
        guard code == 200 else { throw Self.failure(code, resp) }
        struct R: Decodable { var url: String }
        guard let s = try? JSONDecoder().decode(R.self, from: data).url, let u = URL(string: s), u.scheme == "https", u.host == "checkout.stripe.com", u.port == nil, u.user == nil else { throw Self.failure(502, resp) }
        return u
    }
}
