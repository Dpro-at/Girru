import Foundation

// PHONE-JOIN-01 (boards PJ1–PJ2): a new computer of the owner's account waits
// for a Yes. The phone lists them with `computer.pending` (three numbers and the
// key, never the code) and answers with a signed `computer.decide {id, allow,
// number?, publicKey}`: the computer it is paired with then runs the same
// Allow / Not me as its Computers card. Allow carries the number the owner
// picked (board NC2); a wrong one stops the new computer.

/// One computer waiting for the owner's Yes.
public struct ComputerJoinRequest: Equatable, Sendable, Identifiable {
    public enum Kind: String, Sendable {
        /// Signed in with the owner's Google account ("joined your account").
        case joined
        /// Asked to join with the comparison code ("Add this computer?").
        case add
    }

    public var id: String
    public var label: String
    public var os: String?
    public var kind: Kind
    /// Three numbers (10–99); one is the number the new computer shows.
    public var choices: [Int]
    public var publicKey: String
    public var at: Date?

    /// Device ids are lower-case UUIDs.
    public static func isDeviceId(_ s: String) -> Bool {
        s.utf8.count == 36 && s.utf8.allSatisfy { (0x30...0x39).contains($0) || (0x61...0x66).contains($0) || $0 == 0x2D }
    }

    public init(id: String, label: String, os: String?, kind: Kind, choices: [Int], publicKey: String, at: Date?) {
        self.id = id
        self.label = label
        self.os = os
        self.kind = kind
        self.choices = choices
        self.publicKey = publicKey
        self.at = at
    }

    public init(json: [String: Any]) throws {
        guard let id = json["id"] as? String, Self.isDeviceId(id),
              let kindText = json["kind"] as? String, let kind = Kind(rawValue: kindText),
              let raw = json["choices"] as? [Any], raw.count == 3,
              let key = json["publicKey"] as? String, (1...4096).contains(key.count) else { throw ProtocolError.badFormat }
        var choices: [Int] = []
        for n in raw {
            // JSON numbers only (a Bool also bridges to NSNumber), whole and two digits.
            guard let v = n as? NSNumber, CFGetTypeID(v) != CFBooleanGetTypeID(), let i = Int(exactly: v.doubleValue), (10...99).contains(i), !choices.contains(i) else { throw ProtocolError.badFormat }
            choices.append(i)
        }
        var label = ""
        if let raw = json["label"] as? String {
            label = String(String.UnicodeScalarView(raw.unicodeScalars.filter { $0.value >= 0x20 && $0.value != 0x7F }.prefix(64)))
        }
        let at = (json["at"] as? String).flatMap { ISO8601DateFormatter.girru.date(from: $0) ?? ISO8601DateFormatter().date(from: $0) }
        self.init(id: id, label: label.isEmpty ? "A new computer" : label, os: json["os"] as? String, kind: kind, choices: choices, publicKey: key, at: at)
    }

    /// The `computers` array of a `computer.pending` reply.
    public static func list(from data: Any?) throws -> [ComputerJoinRequest] {
        guard let d = data as? [String: Any], let items = d["computers"] as? [[String: Any]] else { throw ProtocolError.badFormat }
        return try items.map(ComputerJoinRequest.init(json:))
    }

    /// "Mac" / "Windows" / "Linux" for the sheet's Computer line.
    public var osName: String? {
        switch os?.lowercased() {
        case "macos", "mac", "darwin": return "macOS"
        case "windows", "win32": return "Windows"
        case "linux": return "Linux"
        default: return nil
        }
    }

    public var title: String { "Open your work on “\(label)”?" }
    public var how: String { kind == .joined ? "Your Google account" : "Asked to join your account" }
    public var numberHint: String { "Pick the number “\(label)” shows:" }
}

extension ISO8601DateFormatter {
    static let girru: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
}

extension CommandBody {
    /// Waiting computers; the computer records each as shown to this phone.
    public static func computerPending(ref: String? = nil) throws -> String { try make("computer.pending", ref: ref) }

    /// Allow with the picked number, or Not me (`number` nil), for exactly the computer and key that were shown.
    public static func computerDecide(_ r: ComputerJoinRequest, number: Int?, ref: String? = nil) throws -> String {
        guard ComputerJoinRequest.isDeviceId(r.id) else { throw ProtocolError.badFormat }
        guard let number else { return try make("computer.decide", ["id": r.id, "allow": false, "publicKey": r.publicKey], ref: ref) }
        guard r.choices.contains(number) else { throw ProtocolError.badFormat }
        return try make("computer.decide", ["id": r.id, "allow": true, "number": number, "publicKey": r.publicKey], ref: ref)
    }
}

/// What the sheet shows after an answer (board PJ2).
public enum ComputerJoinResult: Equatable, Sendable {
    case allowed(label: String)
    case removed(label: String)
    /// Answered on a computer or another phone, or the request ended.
    case elsewhere
    /// The request changed (another key or code): start again on the new computer.
    case changed
    /// The paired computer is off, not reachable or not signed in.
    case computerOff
    /// The picked number was not the one the new computer shows: it was stopped and gets nothing.
    case numberWrong(label: String)
    /// The owner has a second sign-in check: allow it on one of the computers.
    case secondCheck
    /// Face ID was cancelled: nothing was sent.
    case cancelled
    case failed(String)

    public static func from(ok: Bool, error: String?, request r: ComputerJoinRequest, allow: Bool) -> ComputerJoinResult {
        if ok { return allow ? .allowed(label: r.label) : .removed(label: r.label) }
        switch error {
        case "not_pending": return .elsewhere
        case "changed": return .changed
        case "computer_signed_out": return .computerOff
        case "verification_required": return .secondCheck
        case "number_wrong": return .numberWrong(label: r.label)
        default: return .failed(CommandFailure.message(for: error ?? "internal_error"))
        }
    }

    public var headline: String {
        switch self {
        case .allowed: return "Allowed"
        case .removed(let l): return "“\(l)” was removed"
        case .elsewhere: return "Already answered"
        case .changed: return "This request changed"
        case .computerOff: return "Your computer is not on"
        case .secondCheck: return "Allow it on your computer"
        case .numberWrong(let l): return "“\(l)” was stopped"
        case .cancelled: return "Not allowed"
        case .failed: return "Could not send"
        }
    }

    public var detail: String {
        switch self {
        case .allowed(let l): return "“\(l)” is opening your work from your server now. It needs to stay on for about 10 minutes."
        case .removed: return "It is cut off and gets nothing. Someone may know your Google password: change it now."
        case .elsewhere: return "It was answered on one of your computers or another phone, or it ended. Nothing more to do."
        case .changed: return "It stopped for safety. Start again on the new computer."
        case .computerOff: return "Your paired computer answers for the phone. Turn it on and open Girru, or type your recovery key on the new computer."
        case .numberWrong: return "The number did not match, so it was removed and gets nothing. If it was you, start again on that computer."
        case .secondCheck: return "Your account asks for a second check. Allow the new computer on one of your computers; Not me still works here."
        case .cancelled: return "Face ID was cancelled, so nothing was sent."
        case .failed(let m): return m
        }
    }
}
