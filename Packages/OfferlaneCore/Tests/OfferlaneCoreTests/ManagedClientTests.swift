import XCTest
@testable import OfferlaneCore

/// Records every request and answers with `reply` (status, body); nil reply = offline.
final class CreditsURL: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var reply: (Int, String)? = (200, "{}")
    nonisolated(unsafe) static var seen: [URLRequest] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        var r = request
        if let s = r.httpBodyStream { s.open(); var d = Data(); var b = [UInt8](repeating: 0, count: 4096)
            while s.hasBytesAvailable { let n = s.read(&b, maxLength: b.count); if n <= 0 { break }; d.append(b, count: n) }; s.close(); r.httpBody = d }
        Self.seen.append(r)
        guard let (code, body) = Self.reply else { client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet)); return }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

final class ManagedClientTests: XCTestCase {
    let api = URL(string: "http://localhost:8787")!
    var session: URLSession {
        let c = URLSessionConfiguration.ephemeral; c.protocolClasses = [CreditsURL.self]
        return URLSession(configuration: c)
    }
    func client(token: String? = "a.b.c") -> ManagedClient {
        ManagedClient(api: api, modelFast: "fast/m", modelSmart: "smart/m", session: session, token: { token })
    }
    override func setUp() { CreditsURL.seen = []; CreditsURL.reply = (200, "{}") }

    func testCompletePostsToTheAPIWithTheBearerAndTheRightModel() async throws {
        CreditsURL.reply = (200, #"{"text":"{\"ok\":true}","costMicroUsd":1500,"balanceMicroUsd":4998500}"#)
        let r = try await client().complete(LLMRequest(prompt: "P", system: "", cache: "CTX", smart: false, maxTokens: 20_000))
        XCTAssertEqual(r.text, #"{"ok":true}"#)
        XCTAssertEqual(r.usd, 0.0015, accuracy: 1e-9)
        let req = try XCTUnwrap(CreditsURL.seen.first)
        XCTAssertEqual(req.url?.absoluteString, "http://localhost:8787/v1/ai/chat")
        XCTAssertEqual(req.value(forHTTPHeaderField: "authorization"), "Bearer a.b.c")
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: req.httpBody ?? Data()) as? [String: Any])
        XCTAssertEqual(body["model"] as? String, "fast/m")
        XCTAssertEqual(body["system"] as? String, LLMRequest.defaultSystem)
        XCTAssertEqual(body["prompt"] as? String, "CTX\n\nP")
        XCTAssertEqual(body["maxTokens"] as? Int, 8000, "capped at the contract's limit")
        XCTAssertEqual(Set(body.keys), ["model", "system", "prompt", "maxTokens"])
    }

    func testErrorsInPlainWords() async {
        for (code, want) in [(401, "sign-in has expired"), (402, "out of Offerlane credits"), (404, "aren't offered"), (429, "Too many"), (502, "Nothing was charged")] {
            CreditsURL.reply = (code, #"{"error":"x"}"#)
            do { _ = try await client().complete(LLMRequest(prompt: "P")); XCTFail("\(code) should throw") }
            catch { XCTAssertTrue(error.localizedDescription.contains(want), "\(code): \(error.localizedDescription)") }
        }
        CreditsURL.reply = nil
        do { _ = try await client().complete(LLMRequest(prompt: "P")); XCTFail() } catch { XCTAssertEqual(error as? LLMError, .unreachable(ManagedClient.offline)) }
    }

    func testSignedOutSendsNothing() async {
        do { _ = try await client(token: nil).complete(LLMRequest(prompt: "P")); XCTFail() }
        catch { XCTAssertTrue(error.localizedDescription.contains("sign-in has expired")) }
        XCTAssertTrue(CreditsURL.seen.isEmpty)
    }

    func testPlainHTTPToARemoteHostIsRefused() async {
        let c = ManagedClient(api: URL(string: "http://example.com")!, modelFast: "f", modelSmart: "s", session: session, token: { "t" })
        do { _ = try await c.complete(LLMRequest(prompt: "P")); XCTFail() } catch { XCTAssertTrue(error.localizedDescription.contains("secure connection")) }
        XCTAssertTrue(CreditsURL.seen.isEmpty, "the bearer never goes over cleartext")
    }

    func testCreditsAndCheckout() async throws {
        CreditsURL.reply = (404, #"{"error":"not_enabled"}"#)
        let off = try await client().credits()
        XCTAssertNil(off, "off on this server: not offered")
        CreditsURL.reply = (200, #"{"balanceMicroUsd":5000000,"models":["a","b"]}"#)
        let on = try await client().credits()
        XCTAssertEqual(on, .init(balanceMicroUsd: 5_000_000, models: ["a", "b"]))
        XCTAssertEqual(on?.dollars, "$5.00")

        CreditsURL.reply = (200, #"{"url":"https://checkout.stripe.com/c/pay/cs_test_1"}"#)
        let url = try await client().checkout(pack: "usd10")
        XCTAssertEqual(url.absoluteString, "https://checkout.stripe.com/c/pay/cs_test_1")
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: CreditsURL.seen.last?.httpBody ?? Data()) as? [String: String])
        XCTAssertEqual(body, ["pack": "usd10"], "the client never sends an amount")
        for bad in ["javascript:alert(1)", "https://checkout.stripe.com.evil.example/c/pay/cs_test_1", "https://evil.example/checkout.stripe.com", "http://checkout.stripe.com/c/pay/cs_test_1", "https://checkout.stripe.com:8443/c/pay/cs_test_1", "https://user@checkout.stripe.com/c/pay/cs_test_1"] {
            CreditsURL.reply = (200, #"{"url":""# + bad + #""}"#)
            do { _ = try await client().checkout(pack: "usd5"); XCTFail("only Stripe's Checkout page is opened: \(bad)") } catch {}
        }
    }

    func testFactoryNeedsAValidSignIn() throws {
        let kc = Keychain(service: "test.\(UUID().uuidString)")
        defer { kc.delete(account: CloudSession.keychainAccount) }
        var s = AppSettings(); s.provider = .managed; s.modelSmart = "smart/m"; s.modelFast = "fast/m"
        XCTAssertNil(AIFactory.single(s, keychain: kc), "never signed in: not connected")
        let expired = CloudSession(token: "old", sub: "u", expires: Date().addingTimeInterval(-10))
        try kc.set(String(decoding: try JSONEncoder().encode(expired), as: UTF8.self), account: CloudSession.keychainAccount)
        XCTAssertNil(AIFactory.single(s, keychain: kc), "expired: not connected")
        let live = CloudSession(token: "new", sub: "u", expires: Date().addingTimeInterval(3600))
        try kc.set(String(decoding: try JSONEncoder().encode(live), as: UTF8.self), account: CloudSession.keychainAccount)
        let c = try XCTUnwrap(AIFactory.single(s, keychain: kc) as? ManagedClient)
        XCTAssertEqual(c.displayName, "Offerlane credits · smart/m")
        XCTAssertEqual(c.token(), "new")
        XCTAssertEqual(AppSettings.Connection(provider: .managed, modelSmart: "smart/m").label, "Offerlane credits · smart/m")
        XCTAssertNil(AppSettings.Connection(provider: .managed).keychainAccount, "removing it never deletes the sign-in")
    }

    func testOnlyCuratedPicksTheServerListsAreOffered() throws {
        let all = try XCTUnwrap(try ProviderRegistry.load().first { $0.id == "openrouter" }?.picks)
        let ids = all.flatMap { [$0.id, $0.fast ?? $0.id] }
        XCTAssertEqual(ManagedClient.picks(.init(balanceMicroUsd: 0, models: ids)), all)
        let first = all[0]
        XCTAssertEqual(ManagedClient.picks(.init(balanceMicroUsd: 0, models: [first.id, first.fast ?? first.id])).map(\.id), [first.id])
        XCTAssertEqual(ManagedClient.picks(.init(balanceMicroUsd: 0, models: [first.id])).count, first.fast == nil ? 1 : 0, "a pick needs its fast model too")
    }

    func testHealthSaysWhenSignedOut() {
        var f = Health.Facts(); f.provider = .managed
        XCTAssertEqual(Health.ai(f).status, .problem)
        f.apiKeySaved = true
        XCTAssertEqual(Health.ai(f).status, .ok)
    }
}
