import Foundation
import LocalAuthentication

/// The required app lock. Locked on every launch and after `LockPolicy`'s delay
/// in the background; there is no setting that turns it off.
@MainActor
final class AppLock: ObservableObject {
    enum State: Equatable {
        case locked
        case unlocking
        case unlocked
        /// The phone has no passcode, so nothing can protect the keys.
        case needsPasscode
        /// Face ID / Touch ID is off, not set up or not allowed for Girru.
        case needsBiometry
    }

    @Published private(set) var state: State = .locked
    @Published private(set) var policy: LockPolicy
    @Published private(set) var lastError: String?

    /// The evaluated context of the current unlock. Keychain and Secure Enclave
    /// reads use it, so one unlock covers them until the next lock.
    private(set) var context: LAContext?
    private var backgroundedAt: Date?
    private let defaults: UserDefaults
    private static let policyKey = "lockPolicy"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        // The policy holds only a delay, clamped on read, so UserDefaults is fine.
        if let data = defaults.data(forKey: Self.policyKey), let p = try? JSONDecoder().decode(LockPolicy.self, from: data) {
            policy = p
        } else {
            policy = LockPolicy()
        }
    }

    var isUnlocked: Bool { state == .unlocked }

    /// What the device offers, for the button title ("Unlock with Face ID").
    var biometryName: String {
        let c = LAContext()
        _ = c.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        switch c.biometryType {
        case .faceID: return "Face ID"
        case .touchID: return "Touch ID"
        case .opticID: return "Optic ID"
        default: return "Face ID"
        }
    }

    func setRelockDelay(_ delay: TimeInterval) {
        guard policy.setRelockDelay(delay), let data = try? JSONEncoder().encode(policy) else { return }
        defaults.set(data, forKey: Self.policyKey)
    }

    /// Face ID / Touch ID only (owner's decision, 2026-12-15): no passcode
    /// button and no passcode fallback. The one exception is iOS's own rule:
    /// after too many failed tries Face ID is locked until the phone passcode
    /// is entered once, so only then does the system ask for it.
    func unlock() async {
        guard state == .locked || state == .needsPasscode || state == .needsBiometry else { return }
        guard let c = await biometricCheck(reason: "Unlock Girru", fresh: false) else { return }
        context = c
        lastError = nil
        state = .unlocked
    }

    /// One biometric check. Sets `state` to explain why it could not run.
    private func biometricCheck(reason: String, fresh: Bool) async -> LAContext? {
        let c = LAContext()
        c.localizedFallbackTitle = ""
        if fresh { c.touchIDAuthenticationAllowableReuseDuration = 0 }
        var error: NSError?
        if !c.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) {
            switch error.flatMap({ LAError.Code(rawValue: $0.code) }) {
            case .passcodeNotSet:
                if !fresh { state = .needsPasscode; lastError = nil }
                return nil
            case .biometryLockout:
                // iOS only re-enables Face ID after the phone passcode.
                if !fresh { state = .unlocking }
                let ok = (try? await c.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) ?? false
                if !fresh { state = ok ? .unlocking : .locked }
                return ok ? c : nil
            default:
                if !fresh { state = .needsBiometry; lastError = nil }
                return nil
            }
        }
        if !fresh { state = .unlocking }
        do {
            if try await c.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { return c }
        } catch {}
        // Cancel and failure both leave the app locked; the button stays.
        if !fresh { state = .locked }
        return nil
    }

    /// Asks again even while unlocked, for terminal and high-risk approvals.
    /// Returns a fresh context to sign with.
    func confirmSensitive(reason: String) async -> LAContext? {
        guard state == .unlocked else { return nil }
        // No reuse of an earlier Face ID match: this must be a new check.
        return await biometricCheck(reason: reason, fresh: true)
    }

    func lock() {
        context?.invalidate()
        context = nil
        state = .locked
    }

    // Scene phase hooks.

    func didEnterBackground(now: Date = Date()) {
        backgroundedAt = now
        // A zero delay locks at once, so the next open never shows content.
        if policy.relockDelay == 0 { lock() }
    }

    /// Only a real trip to the background counts; pulling down Control Center
    /// makes the scene inactive without backgrounding it.
    func willEnterForeground(now: Date = Date()) {
        guard let since = backgroundedAt else { return }
        if state == .unlocked, policy.shouldLock(backgroundedAt: since, now: now) { lock() }
        backgroundedAt = nil
    }
}
