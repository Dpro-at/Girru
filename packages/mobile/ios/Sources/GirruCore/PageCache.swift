import Foundation

/// PHONE-OPEN-01 (board P54): the computer's page files kept on the phone, so
/// the chat page opens at once after the first time.
///
/// Only the built page's own files are kept: `assets/*.js|css|gif`, which carry
/// a content hash in their names, and the notices file. Never `index.html`
/// (asked for on every open, which also tells the phone the computer's build),
/// and never anything under `/api/`: chats, tasks, files and names always come
/// live from the computer.
///
/// Files are kept per build, so a phone never mixes two builds; a new build
/// replaces the old folder. Forgetting the phone or signing out deletes it all.
public final class PageCache: @unchecked Sendable {
    public static let maxFileBytes = 40 * 1024 * 1024
    public static let maxBuildBytes = 80 * 1024 * 1024

    private let root: URL
    private let lock = NSLock()
    /// The build the computer named in its last `index.html` answer.
    private var build: String?

    public init(root: URL) { self.root = root }

    /// The folder name for one computer's build, so two computers never share files.
    public static func key(computer: String, build: String) -> String { "\(computer)~\(build)" }

    /// Whether this page file may be kept on the phone.
    public static func keeps(_ path: String) -> Bool {
        guard path.utf8.count <= 256, !path.contains(".."), !path.contains("?"), !path.contains("\\") else { return false }
        if path == "/THIRD_PARTY_NOTICES.txt" { return true }
        guard path.hasPrefix("/assets/") else { return false }
        let name = path.dropFirst("/assets/".count)
        guard !name.isEmpty, !name.contains("/") else { return false }
        return name.hasSuffix(".js") || name.hasSuffix(".css") || name.hasSuffix(".gif")
    }

    /// A build id is used as a folder name: letters, digits, `.`, `-`, `_` only.
    public static func safeBuild(_ id: String) -> Bool {
        guard (1...200).contains(id.utf8.count), id != ".", id != ".." else { return false }
        return id.unicodeScalars.allSatisfy { c in
            c.isASCII && (CharacterSet.alphanumerics.contains(c) || "._-~".unicodeScalars.contains(c))
        }
    }

    /// The computer answered `index.html` for this build: files of any other build are dropped.
    public func current(build id: String) {
        guard Self.safeBuild(id) else { return }
        lock.lock(); defer { lock.unlock() }
        guard build != id else { return }
        build = id
        let fm = FileManager.default
        if let old = try? fm.contentsOfDirectory(atPath: root.path) {
            for name in old where name != id { try? fm.removeItem(at: root.appendingPathComponent(name)) }
        }
    }

    public var currentBuild: String? {
        lock.lock(); defer { lock.unlock() }
        return build
    }

    /// A kept file of the current build, or nil.
    public func file(_ path: String) -> (type: String, body: Data)? {
        guard Self.keeps(path) else { return nil }
        lock.lock(); defer { lock.unlock() }
        guard let build, let url = fileURL(build, path),
              let body = try? Data(contentsOf: url),
              let type = try? String(contentsOf: url.appendingPathExtension("type"), encoding: .utf8),
              Self.allowedType(type) else { return nil }
        return (type, body)
    }

    /// Keeps a file the computer just sent, if it belongs to the current build.
    public func keep(_ path: String, build id: String, type: String, body: Data) {
        guard Self.keeps(path), Self.allowedType(type), body.count <= Self.maxFileBytes else { return }
        lock.lock(); defer { lock.unlock() }
        guard build == id, let url = fileURL(id, path) else { return }
        let fm = FileManager.default
        let folder = url.deletingLastPathComponent()
        if used(root.appendingPathComponent(id)) + body.count > Self.maxBuildBytes { return }
        do {
            try fm.createDirectory(at: folder, withIntermediateDirectories: true)
            // The type first: a file without its type is never served.
            try Data(type.utf8).write(to: url.appendingPathExtension("type"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            try body.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            try? fm.removeItem(at: url)
        }
    }

    /// Forget this phone, sign out or a fresh install: nothing of the page stays.
    public func clear() {
        lock.lock(); defer { lock.unlock() }
        build = nil
        try? FileManager.default.removeItem(at: root)
    }

    static func allowedType(_ type: String) -> Bool {
        ["text/javascript; charset=utf-8", "text/css; charset=utf-8", "image/gif", "text/plain; charset=utf-8"].contains(type)
    }

    private func fileURL(_ build: String, _ path: String) -> URL? {
        guard Self.safeBuild(build), Self.keeps(path) else { return nil }
        // "/assets/x.js" → <root>/<build>/assets/x.js ; "/THIRD_PARTY_NOTICES.txt" → <root>/<build>/THIRD_PARTY_NOTICES.txt
        return root.appendingPathComponent(build).appendingPathComponent(String(path.dropFirst()))
    }

    private func used(_ folder: URL) -> Int {
        guard let e = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.fileSizeKey]) else { return 0 }
        var total = 0
        for case let url as URL in e { total += (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0 }
        return total
    }
}
