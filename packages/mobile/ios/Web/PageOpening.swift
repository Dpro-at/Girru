import Combine
import Network
import SwiftUI

/// PHONE-OPEN-01 (board P54): what the chat page shows until it is ready, and
/// whether this iPhone is online. The page itself never shows a white screen.
@MainActor
final class PageOpening: ObservableObject {
    enum Phase: Equatable {
        /// A: connecting, the Girru mark with a spinner.
        case opening
        /// The page has loaded.
        case ready
        /// D: online, but the computer has not answered for a while.
        case notAnswering
    }

    /// How long the page may take before the computer counts as not answering.
    static let patience: Duration = .seconds(12)

    @Published private(set) var phase: Phase = .opening
    /// C and E: no internet on this iPhone.
    @Published private(set) var online = true
    /// Bumped to ask the web view to load the page again.
    @Published private(set) var reloads = 0

    private let monitor = NWPathMonitor()
    private var waiting: Task<Void, Never>?

    init() {
        monitor.pathUpdateHandler = { [weak self] path in
            let on = path.status == .satisfied
            Task { @MainActor in self?.setOnline(on) }
        }
        monitor.start(queue: DispatchQueue(label: "dev.girru.app.network"))
        wait()
    }

    deinit { monitor.cancel() }

    /// The web view finished loading the page.
    func loaded() {
        waiting?.cancel()
        phase = .ready
    }

    /// Try again, or the internet came back: load the page now.
    func tryAgain() {
        if phase != .ready { phase = .opening }
        reloads += 1
        wait()
    }

    private func setOnline(_ on: Bool) {
        let was = online
        online = on
        if on && !was && phase != .ready { tryAgain() }
    }

    private func wait() {
        waiting?.cancel()
        waiting = Task { [weak self] in
            try? await Task.sleep(for: Self.patience)
            guard !Task.isCancelled, let self, self.phase == .opening else { return }
            self.phase = .notAnswering
        }
    }
}

/// A, C and D of board P54, drawn over the whole app until the page is ready.
struct OpeningScreen: View {
    @ObservedObject var opening: PageOpening
    let computerName: String?

    var body: some View {
        ZStack(alignment: .top) {
            Theme.background.ignoresSafeArea()
            VStack(spacing: 0) {
                if !opening.online {
                    OfflineBar(text: "No internet connection")
                        .padding(.horizontal, 12)
                        .padding(.top, 8)
                }
                Spacer(minLength: 0)
                mark
                Spacer(minLength: 0)
                footer
                    .padding(.horizontal, 32)
                    .padding(.bottom, 24)
            }
        }
        .accessibilityElement(children: .contain)
    }

    @State private var confirmPairAgain = false

    private var notAnswering: Bool { opening.online && opening.phase == .notAnswering }

    private var mark: some View {
        VStack(spacing: 16) {
            Image("GirruMark")
                .resizable()
                .frame(width: 96, height: 96)
                .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                .accessibilityHidden(true)
            if notAnswering {
                Text(computerName.map { "\($0) is not answering" } ?? "Your computer is not answering")
                    .font(.title2.weight(.bold))
                    .multilineTextAlignment(.center)
                Text("Check that it is on, awake and Girru is open. Girru keeps trying.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.secondaryText)
                    .multilineTextAlignment(.center)
            } else {
                Text("Girru")
                    .font(.title.weight(.bold))
                if !opening.online {
                    Text("Girru opens by itself when this iPhone is back online.")
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                        .multilineTextAlignment(.center)
                }
            }
        }
        .foregroundStyle(Theme.text)
        .padding(.horizontal, 32)
    }

    @ViewBuilder private var footer: some View {
        if opening.online && opening.phase == .opening {
            VStack(spacing: 14) {
                ProgressView().tint(Theme.accent)
                Text("Connecting to \(computerName ?? "your computer")…")
                    .font(.subheadline)
                    .foregroundStyle(Theme.secondaryText)
            }
            .padding(.bottom, 40)
        } else {
            VStack(spacing: 14) {
                Button("Try again") { opening.tryAgain() }
                    .buttonStyle(PrimaryButtonStyle())
                if notAnswering {
                    Button("This phone's settings") {
                        NotificationCenter.default.post(name: .girruOpenSettings, object: nil)
                    }
                    .font(.subheadline)
                    .foregroundStyle(Theme.accent)
                    .frame(minHeight: 44)
                    // A way back that needs no reinstall: scan the computer's code again.
                    Button("Scan a new code") { confirmPairAgain = true }
                        .font(.subheadline)
                        .foregroundStyle(Theme.accent)
                        .frame(minHeight: 44)
                }
            }
            .confirmationDialog("Pair this phone again?", isPresented: $confirmPairAgain, titleVisibility: .visible) {
                Button("Scan a new code") { NotificationCenter.default.post(name: .girruPairAgain, object: nil) }
            } message: {
                Text("This phone forgets \(computerName ?? "this computer") and opens the camera. On the computer, open Settings › Phone › Connect a phone. Your chats stay on the computer.")
            }
        }
    }
}

/// The amber bar for no internet: the only colour on these screens (a warning).
struct OfflineBar: View {
    let text: String

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "wifi.slash").font(.subheadline.weight(.semibold))
            Text(text).font(.subheadline.weight(.semibold))
            Spacer(minLength: 0)
        }
        .foregroundStyle(Theme.waiting)
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .background(Theme.waitingCard, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Theme.waitingBorder, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isStaticText)
    }
}
