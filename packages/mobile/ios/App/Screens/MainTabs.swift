import SwiftUI

/// The four places after pairing (phone boards): Chat is the computer's own
/// chat page; Tasks, Approvals and Team are the app's own screens.
struct MainTabs: View {
    enum Place: Hashable { case chat, tasks, approvals, team }

    let computer: PairedComputer
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var bridge: WebBridge
    @EnvironmentObject private var lock: AppLock
    @EnvironmentObject private var push: PushRegistrar
    @StateObject private var data: PhoneData
    @State private var place: Place = .chat
    @State private var settingsOpen = false
    @StateObject private var opening = PageOpening()
    @AppStorage(PhoneLook.languageKey) private var language = "system"

    init(computer: PairedComputer, model: AppModel) {
        self.computer = computer
        _data = StateObject(wrappedValue: PhoneData(model: model))
    }

    var body: some View {
        TabView(selection: $place) {
            WebHostView(computer: computer, bridge: bridge, source: SessionCoreUISource(send: { [model] body, stream in
                try await model.send(body, stream: stream)
            }, terminal: data.terminal, confirm: { [model] reason in
                await model.lock.confirmSensitive(reason: reason) != nil
            }, computerId: computer.computerId), opening: opening, language: language)
            // E (board P54): the internet went while the page is open; what is on screen stays.
            .safeAreaInset(edge: .top, spacing: 0) {
                if opening.phase == .ready && !opening.online {
                    OfflineBar(text: "No internet · reconnecting…")
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(Theme.background)
                }
            }
            .tabItem { Label("Chat", systemImage: "message") }
            .tag(Place.chat)

            TasksScreen(openChat: { place = .chat }, openApprovals: { place = .approvals }, openTerminal: openTerminal)
                .tabItem { Label("Tasks", systemImage: "chart.bar.doc.horizontal") }
                .tag(Place.tasks)

            ApprovalsScreen(openTeam: { place = .team })
                .tabItem { Label("Approvals", systemImage: "tray") }
                .badge(data.approvals.count + data.computers.count)
                .tag(Place.approvals)

            TeamScreen(openChat: { place = .chat })
                .tabItem { Label("Team", systemImage: "person.2") }
                .tag(Place.team)
        }
        .tint(Theme.accent)
        .environmentObject(data)
        // Phone Settings (board P33): from the gear at the foot of the chat drawer, or Team's gear.
        .onReceive(NotificationCenter.default.publisher(for: .girruOpenSettings)) { _ in settingsOpen = true }
        // PHONE-JOIN-01 (board PJ1 · 2): a new computer shows as a banner while the app is open elsewhere.
        .onReceive(NotificationCenter.default.publisher(for: .girruOpenComputerJoin)) { note in
            data.openComputer = note.object as? String
            place = .approvals
        }
        .overlay(alignment: .top) {
            if let fresh = data.freshComputer, place != .approvals {
                Button {
                    data.openComputer = fresh.id
                    data.freshComputer = nil
                    place = .approvals
                } label: { ComputerJoinBanner(request: fresh) }
                .buttonStyle(.plain)
                .padding(.horizontal, 10)
                .transition(.move(edge: .top).combined(with: .opacity))
                // Like an iOS banner: it leaves by itself after a few seconds or with a swipe up,
                // so it never stays over the title bar or the terminal's back button.
                // The request itself stays in Approvals until it is answered.
                .gesture(DragGesture(minimumDistance: 12).onEnded { drag in
                    if drag.translation.height < 0 { withAnimation { data.freshComputer = nil } }
                })
                .task(id: fresh.id) {
                    try? await Task.sleep(for: .seconds(6))
                    if data.freshComputer?.id == fresh.id { withAnimation { data.freshComputer = nil } }
                }
            } else if let fresh = data.freshApproval, place != .approvals {
                // NOTICE-KINDS-01: the newest request in its kind colour; it leaves the same way.
                Button {
                    data.openApproval = fresh.id
                    data.freshApproval = nil
                    place = .approvals
                } label: { ApprovalBanner(card: fresh, agentName: data.name(of: fresh.agentId)) }
                .buttonStyle(.plain)
                .padding(.horizontal, 10)
                .transition(.move(edge: .top).combined(with: .opacity))
                .gesture(DragGesture(minimumDistance: 12).onEnded { drag in
                    if drag.translation.height < 0 { withAnimation { data.freshApproval = nil } }
                })
                .task(id: fresh.id) {
                    try? await Task.sleep(for: .seconds(6))
                    if data.freshApproval?.id == fresh.id { withAnimation { data.freshApproval = nil } }
                }
            }
        }
        // PHONE-OPEN-01 (board P54): the Girru mark until the chat page is ready; never a white page.
        .overlay {
            if opening.phase != .ready {
                OpeningScreen(opening: opening, computerName: computer.computerName)
                    .transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.25), value: opening.phase)
        .sheet(isPresented: $settingsOpen) {
            SettingsScreen(computer: computer, close: { settingsOpen = false })
                .environmentObject(model)
        }
        // Locking forgets every terminal: the next use asks for the check again.
        .onChange(of: lock.state) { _, state in if state != .unlocked { data.terminal.forget() } }
        // The badge stays current while the app is open; nothing is read while it is locked.
        // PUSH-01: once paired, ask for notifications (the system shows its question only once)
        // and give the computer the token, so requests reach the lock screen.
        .task { await push.refresh(ask: true) }
        .onChange(of: push.token, initial: true) { _, token in Task { await data.tellPush(token) } }
        .task {
            while !Task.isCancelled {
                await data.loadApprovals()
                try? await Task.sleep(for: .seconds(20))
            }
        }
    }
}

extension MainTabs {
    /// The terminal button: Face ID / Touch ID first, then the chat page opens its terminal full size.
    func openTerminal() {
        Task { @MainActor in
            guard await model.lock.confirmSensitive(reason: "Open the terminal") != nil else { return }
            data.terminal.checked()
            place = .chat
            NotificationCenter.default.post(name: .girruOpenTerminal, object: nil)
        }
    }
}

extension Notification.Name {
    /// Asks the chat page to open its terminal (WebHostView sets #terminal).
    static let girruOpenTerminal = Notification.Name("dev.girru.app.openTerminal")
    /// Opens the app's Settings (the chat page's drawer gear, or Team's gear).
    static let girruOpenSettings = Notification.Name("dev.girru.app.openSettings")
    /// PHONE-JOIN-01: open Approvals with this waiting computer's sheet.
    static let girruOpenComputerJoin = Notification.Name("dev.girru.app.openComputerJoin")
}

/// An agent's round picture: its colour and the person mark from the boards.
struct AgentAvatar: View {
    let id: String
    var size: CGFloat = 40
    @ObservedObject private var faces = AgentFaces.shared

    var body: some View {
        Circle()
            .fill(Theme.avatar(for: id))
            .frame(width: size, height: size)
            .overlay {
                if let picture = faces.pictures[id] {
                    Image(uiImage: picture).resizable().scaledToFill()
                } else {
                    Image(systemName: "person.fill")
                        .font(.system(size: size * 0.5))
                        .foregroundStyle(.white.opacity(0.92))
                        .offset(y: size * 0.08)
                }
            }
            .clipShape(Circle())
            .accessibilityHidden(true)
            .task(id: id) { await faces.load(id) }
    }
}

/// A screen's big title, as on the boards.
struct ScreenTitle<Trailing: View>: View {
    let text: String
    @ViewBuilder var trailing: Trailing

    var body: some View {
        HStack(spacing: 6) {
            Text(text).font(.system(size: 30, weight: .bold)).foregroundStyle(Theme.text)
            Spacer()
            trailing
        }
        .padding(.horizontal, 18)
        .padding(.top, 12)
        .padding(.bottom, 8)
    }
}

extension ScreenTitle where Trailing == EmptyView {
    init(_ text: String) { self.text = text; self.trailing = EmptyView() }
}

/// "Cannot reach your computer" under a title, when it applies.
struct ProblemLine: View {
    let text: String?
    var body: some View {
        if let text {
            Text(text).font(.footnote).foregroundStyle(Theme.secondaryText).padding(.horizontal, 18).padding(.bottom, 6)
        }
    }
}
