import SwiftUI

/// The page and sample company that ship inside the app (packages/mobile/demo). nil when this
/// build was made without them.
struct DemoPage: Sendable {
    let folder: URL
    let script: String

    static let shared: DemoPage? = {
        guard let folder = Bundle.main.url(forResource: "DemoPage", withExtension: nil),
              let script = try? String(contentsOf: folder.appendingPathComponent("demo.js"), encoding: .utf8),
              FileManager.default.fileExists(atPath: folder.appendingPathComponent("index.html").path) else { return nil }
        return DemoPage(folder: folder, script: script)
    }()
}

/// Serves only the demo's own files from the app. The sample company is answered inside the page
/// by demo.js, so nothing here reaches a computer or the internet.
struct DemoCoreUISource: CoreUISource {
    let folder: URL

    private static let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
                                "gif": "image/gif", "webp": "image/webp", "png": "image/png", "svg": "image/svg+xml", "woff2": "font/woff2"]

    func fetch(method: String, path: String, headers: [String: String], body: Data?) async throws -> CoreUIResponse {
        let name = path.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? "/"
        let file = folder.appendingPathComponent(name == "/" ? "index.html" : name).standardizedFileURL
        guard method == "GET", !name.hasPrefix("/api/"), file.path.hasPrefix(folder.standardizedFileURL.path + "/"),
              let type = Self.types[file.pathExtension], let data = try? Data(contentsOf: file) else {
            return CoreUIResponse(status: 404, headers: ["Content-Type": "text/plain"], body: Data())
        }
        return CoreUIResponse(status: 200, headers: ["Content-Type": type], body: data)
    }
}

/// "Try the demo": the same Chat, Approvals, Board and Agents pages on a sample company, for
/// people who have no computer paired yet. A line at the top says so and leads back out.
struct DemoView: View {
    let page: DemoPage
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var bridge: WebBridge
    @StateObject private var opening = PageOpening()
    @State private var settingsAsked = false
    @AppStorage(PhoneLook.languageKey) private var language = "system"

    var body: some View {
        WebHostView(computer: nil, bridge: bridge, source: DemoCoreUISource(folder: page.folder), opening: opening, language: pageLanguage, demoScript: page.script)
            .ignoresSafeArea(.container, edges: .bottom)
            .safeAreaInset(edge: .top, spacing: 0) { strip }
            .background(Theme.background.ignoresSafeArea())
            .overlay {
                if opening.phase != .ready {
                    ZStack {
                        Theme.background.ignoresSafeArea()
                        ProgressView().tint(Theme.accent)
                    }
                }
            }
            .onReceive(NotificationCenter.default.publisher(for: .girruOpenSettings)) { _ in settingsAsked = true }
            .alert("This is the demo", isPresented: $settingsAsked) {
                Button("Leave demo") { model.showsDemo = false }
                Button("Stay in the demo", role: .cancel) {}
            } message: {
                Text("Settings appear here once this phone is paired with your computer.")
            }
    }

    /// The sample company speaks English or German. The page follows it, so the two never mix
    /// (on "system" the page itself skips translations that are not reviewed yet).
    private var pageLanguage: String {
        guard language == "system" else { return language }
        return Bundle.main.preferredLocalizations.first == "de" ? "de" : "en"
    }

    private var strip: some View {
        HStack(spacing: 8) {
            Text("Demo – sample data")
                .foregroundStyle(Theme.secondaryText)
            Spacer(minLength: 0)
            Button("Leave demo") { model.showsDemo = false }
                .foregroundStyle(Theme.accent)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .font(.subheadline)
        .padding(.horizontal, 16)
        .background(Theme.background)
    }
}
