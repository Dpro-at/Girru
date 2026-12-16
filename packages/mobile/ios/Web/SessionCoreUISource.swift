import Foundation

/// The computer's chat page through the session (PROTOCOL.md "The computer's
/// pages on the phone"): page files with `ui.get`, the page's requests with
/// `api.call`, a run's live events with `api.stream`. Nothing goes to the
/// network and no token is sent; while the app is locked nothing is signed.
struct SessionCoreUISource: CoreUISource {
    /// Signs one command body behind the app lock and sends it (AppModel.send).
    let send: @Sendable (_ body: String, _ stream: (@Sendable (StreamEvent) -> Void)?) async throws -> CommandReply
    /// The terminal opens only after a fresh Face ID / Touch ID check (the owner's decision).
    let terminal: TerminalGate
    /// P59: live talk (what the owner says is sent to be written out) asks Face ID once, then not again while the talk goes on.
    var liveTalk = TerminalGate()
    /// Asks for that check; true when it passed.
    let confirm: @Sendable (_ reason: String) async -> Bool
    /// The page's own files kept on the phone; never chats or other data.
    var cache: PageCache = .shared
    /// The paired computer: kept files belong to it and its build only.
    var computerId: String = ""

    func fetch(method: String, path: String, headers: [String: String], body: Data?) async throws -> CoreUIResponse {
        switch PageBridge.classify(method: method, path: path) {
        case .refuse(let status):
            return CoreUIResponse(status: status, headers: [:], body: Data())
        case .file(let file):
            return try await page(file)
        case .api(let m, let p):
            guard await terminalAllowed(method: m, path: p) else { return response(PageBridge.json(status: 403, ["code": "forbidden"])) }
            // Approving from the page asks Face ID / Touch ID first, as the app's own approval did.
            if Self.isApprove(method: m, path: p), !(await confirm("Approve the request")) {
                return response(PageBridge.json(status: 403, ["code": "forbidden"]))
            }
            // P59: the first recording of a live talk asks Face ID / Touch ID; each later one keeps it open for 10 minutes.
            if Self.isLiveTalk(method: m, path: p) {
                if !liveTalk.takeFresh(), !(await confirm("Talk live")) {
                    return response(PageBridge.json(status: 403, ["code": "forbidden"]))
                }
                liveTalk.checked(seconds: 600)
            }
            let json: Any?
            do { json = try PageBridge.jsonBody(body) } catch PageError.tooLarge { return response(PageBridge.json(status: 413, ["code": "too_large"])) }
            let r = try await send(try CommandBody.apiCall(method: m, path: p, body: json, ref: Self.ref()), nil)
            // A terminal this phone just opened may be used without asking again.
            if TerminalUse.of(method: m, path: p) == .open, r.ok, let d = r.data as? [String: Any], let body = d["body"] as? [String: Any], let id = body["id"] as? String {
                terminal.add(id)
            }
            return response(PageBridge.apiResponse(ok: r.ok, data: r.data, error: r.error))
        case .stream:
            // Streams go through stream(path:).
            return CoreUIResponse(status: 400, headers: [:], body: Data())
        }
    }

    func stream(path: String) -> AsyncThrowingStream<StreamPiece, Error> {
        AsyncThrowingStream { c in
            // The reply and the stream's frames come in order on the wire, but the
            // reply wakes this task later than the frames reach the handler.
            let gate = StreamGate(c)
            let task = Task {
                do {
                    guard await terminalAllowed(method: "GET", path: path) else {
                        let a = PageBridge.json(status: 403, ["code": "forbidden"])
                        c.yield(.start(status: a.status, headers: a.headers))
                        c.yield(.data(a.body))
                        c.finish()
                        return
                    }
                    let r = try await send(try CommandBody.apiStream(path: path, ref: Self.ref()), { event in
                        switch event {
                        case let .data(d, event): c.yield(.data(PageBridge.sse(d, event: event)))
                        // A dropped stream just ends; the page re-attaches with after=<last seq>.
                        case .end: gate.end()
                        }
                    })
                    if r.ok {
                        gate.start(.start(status: 200, headers: PageBridge.streamHeaders))
                    } else {
                        let a = PageBridge.apiResponse(ok: false, data: nil, error: r.error)
                        c.yield(.start(status: a.status, headers: a.headers))
                        c.yield(.data(a.body))
                        c.finish()
                    }
                } catch { c.finish(throwing: error) }
            }
            c.onTermination = { _ in task.cancel() }
        }
    }

    /// POST /api/chat/transcribe: live talk sends what the owner said to be written out.
    static func isLiveTalk(method: String, path: String) -> Bool { method == "POST" && path == "/api/chat/transcribe" }

    /// POST /api/approvals/<id>/approve: the one page request that says Yes to an agent.
    static func isApprove(method: String, path: String) -> Bool {
        guard method == "POST", path.hasPrefix("/api/approvals/"), path.hasSuffix("/approve") else { return false }
        let id = path.dropFirst("/api/approvals/".count).dropLast("/approve".count)
        return !id.isEmpty && !id.contains("/") && !id.contains("?")
    }

    private func terminalAllowed(method: String, path: String) async -> Bool {
        switch TerminalUse.of(method: method, path: path) {
        case .none:
            return true
        case .open:
            if terminal.takeFresh() { return true }
            return await confirm("Open the terminal")
        case .session(let id):
            if terminal.knows(id) || terminal.takeFresh() { terminal.add(id); return true }
            guard await confirm("Open the terminal") else { return false }
            terminal.add(id)
            return true
        }
    }

    /// Every part of one file, of one build. The page's own files of the current
    /// build come from the phone's saved copy (PHONE-OPEN-01); `index.html` is
    /// always asked for, and names the build.
    private func page(_ path: String) async throws -> CoreUIResponse {
        if let kept = cache.file(path) {
            return CoreUIResponse(status: 200, headers: ["Content-Type": kept.type, "Cache-Control": "no-store"], body: kept.body)
        }
        var parts: [PageBridge.FilePart] = []
        repeat {
            let r = try await send(try CommandBody.uiGet(path: path, part: parts.count, ref: Self.ref()), nil)
            // The computer did not answer: the web view retries and the opening screen stays.
            guard r.ok else { throw PageLoadError.refused(r.error ?? "internal_error") }
            let part = try PageBridge.filePart(r.data)
            parts.append(part)
            if part.status != 200 { break }
        } while parts.count < parts[0].parts
        let page = try PageBridge.assemble(parts)
        if let first = parts.first, first.status == 200 {
            let key = PageCache.key(computer: computerId, build: first.build)
            if PageCache.keeps(path) {
                cache.keep(path, build: key, type: first.type, body: page.body)
            } else if first.type.hasPrefix("text/html") {
                cache.current(build: key)
            }
        }
        return response(page)
    }

    private func response(_ r: PageResponse) -> CoreUIResponse {
        CoreUIResponse(status: r.status, headers: r.headers, body: r.body)
    }

    private static func ref() -> String { "p" + UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(20) }
}

/// A page file the computer refused to send (for example the session dropped).
enum PageLoadError: Error {
    case refused(String)
}

extension PageCache {
    /// Library/Caches/girru-page: the system may empty it when space is short.
    static let shared = PageCache(root: (FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
        ?? FileManager.default.temporaryDirectory).appendingPathComponent("girru-page", isDirectory: true))
}

/// Finishes the page's stream only after it started, whichever comes first.
private final class StreamGate: @unchecked Sendable {
    private let c: AsyncThrowingStream<StreamPiece, Error>.Continuation
    private let lock = NSLock()
    private var started = false
    private var ended = false

    init(_ c: AsyncThrowingStream<StreamPiece, Error>.Continuation) { self.c = c }

    func start(_ piece: StreamPiece) {
        lock.lock(); defer { lock.unlock() }
        started = true
        c.yield(piece)
        if ended { c.finish() }
    }

    func end() {
        lock.lock(); defer { lock.unlock() }
        ended = true
        if started { c.finish() }
    }
}

/// Which terminals this phone may use without asking again: the ones opened or
/// joined after a check, and anything asked for within a short time after the
/// check the terminal button made. Memory only: a new launch asks again.
final class TerminalGate: @unchecked Sendable {
    private let lock = NSLock()
    private var ids = Set<String>()
    private var freshUntil = Date.distantPast

    /// The terminal button passed its check: the page's next terminal request does not ask again.
    func checked(now: Date = Date(), seconds: TimeInterval = 30) {
        lock.lock(); defer { lock.unlock() }
        freshUntil = now.addingTimeInterval(seconds)
    }

    func takeFresh(now: Date = Date()) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard now < freshUntil else { return false }
        return true
    }

    func knows(_ id: String) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return ids.contains(id)
    }

    func add(_ id: String) {
        lock.lock(); defer { lock.unlock() }
        if ids.count < 32 { ids.insert(id) }
    }

    /// Locking the app forgets every terminal: the next use asks again.
    func forget() {
        lock.lock(); defer { lock.unlock() }
        ids.removeAll()
        freshUntil = .distantPast
    }
}
