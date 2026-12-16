import SwiftUI

/// After pairing the app is the computer's own page: Chat, Approvals, Board and Agents
/// are its pages, chosen from the bar at the page's foot (the app has no tab bar of its
/// own). What stays native: request banners, a new computer's Yes (PHONE-JOIN-01),
/// Settings, notifications and the opening screen.
struct MainTabs: View {
    let computer: PairedComputer
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var bridge: WebBridge
    @EnvironmentObject private var lock: AppLock
    @EnvironmentObject private var push: PushRegistrar
    @StateObject private var data: PhoneData
    @State private var settingsOpen = false
    @State private var computerSheet: ComputerJoinRequest?
    @StateObject private var opening = PageOpening()
    @AppStorage(PhoneLook.languageKey) private var language = "system"

    init(computer: PairedComputer, model: AppModel) {
        self.computer = computer
        _data = StateObject(wrappedValue: PhoneData(model: model))
    }

    /// A waiting computer's sheet, once it is asked for and still waiting.
    private func pickComputer() {
        guard computerSheet == nil, let id = data.openComputer, let r = data.computers.first(where: { $0.id == id }) else { return }
        computerSheet = r
    }

    /// The page opens one of its own places (the hash is read by the page).
    private func openPage(_ name: String) {
        NotificationCenter.default.post(name: .girruOpenPage, object: name)
    }

    var body: some View {
        WebHostView(computer: computer, bridge: bridge, source: SessionCoreUISource(send: { [model] body, stream in
            try await model.send(body, stream: stream)
        }, terminal: data.terminal, confirm: { [model] reason in
            await model.lock.confirmSensitive(reason: reason) != nil
        }, computerId: computer.computerId), opening: opening, language: language)
        // The page reaches the screen's top and foot in its own colour; it keeps clear of the status bar and the
        // home indicator itself. While offline the top stays in place so the offline line shows above the page.
        .ignoresSafeArea(.container, edges: opening.phase == .ready && !opening.online ? .bottom : [.top, .bottom])
        // E (board P54): the internet went while the page is open; what is on screen stays.
        .safeAreaInset(edge: .top, spacing: 0) {
            if opening.phase == .ready && !opening.online {
                OfflineBar(text: "No internet · reconnecting…")
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Theme.background)
            }
        }
        .environmentObject(data)
        // Phone Settings (board P33): from the gear at the foot of the chat drawer.
        .onReceive(NotificationCenter.default.publisher(for: .girruOpenSettings)) { _ in settingsOpen = true }
        // "Scan a new code" on the not-answering screen: the computer cannot be told, so only this phone forgets.
        .onReceive(NotificationCenter.default.publisher(for: .girruPairAgain)) { _ in model.unpairThisPhone() }
        // PHONE-JOIN-01 (board PJ1 · 2): a notification for a new computer opens its sheet.
        .onReceive(NotificationCenter.default.publisher(for: .girruOpenComputerJoin)) { note in
            data.openComputer = note.object as? String
            Task { await data.loadApprovals(); pickComputer() }
        }
        .onChange(of: data.openComputer) { _, _ in pickComputer() }
        .onChange(of: data.computers) { _, _ in pickComputer() }
        .overlay(alignment: .top) {
            if let fresh = data.freshComputer {
                Button {
                    data.openComputer = fresh.id
                    data.freshComputer = nil
                } label: { ComputerJoinBanner(request: fresh) }
                .buttonStyle(.plain)
                .padding(.horizontal, 10)
                .transition(.move(edge: .top).combined(with: .opacity))
                // Like an iOS banner: it leaves by itself after a few seconds or with a swipe up,
                // so it never stays over the title bar or the terminal's back button.
                .gesture(DragGesture(minimumDistance: 12).onEnded { drag in
                    if drag.translation.height < 0 { withAnimation { data.freshComputer = nil } }
                })
                .task(id: fresh.id) {
                    try? await Task.sleep(for: .seconds(6))
                    if data.freshComputer?.id == fresh.id { withAnimation { data.freshComputer = nil } }
                }
            } else if let fresh = data.freshApproval {
                // NOTICE-KINDS-01: the newest request in its kind colour; tapping opens the page's Approvals.
                Button {
                    data.freshApproval = nil
                    openPage("approvals")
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
        // A computer still waiting for a Yes after its banner left: a small pill at the foot opens it.
        .overlay(alignment: .bottom) {
            if computerSheet == nil, data.freshComputer == nil, let waiting = data.computers.first {
                Button { data.openComputer = waiting.id } label: { ComputerJoinRow(request: waiting) }
                    .buttonStyle(.plain)
                    .padding(.horizontal, 12)
                    .padding(.bottom, 72)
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
        // Held apart from the list: after Allow the computer leaves the list, the sheet stays to say so.
        .sheet(item: $computerSheet, onDismiss: { data.openComputer = nil }) { request in
            ComputerJoinSheet(request: request, decide: { number in await data.decideComputer(request, number: number) },
                              close: { computerSheet = nil })
        }
        .sheet(isPresented: $settingsOpen) {
            SettingsScreen(computer: computer, close: { settingsOpen = false })
                .environmentObject(model)
        }
        // Locking forgets every terminal: the next use asks for the check again.
        .onChange(of: lock.state) { _, state in if state != .unlocked { data.terminal.forget() } }
        // PUSH-01: once paired, ask for notifications (the system shows its question only once)
        // and give the computer the token, so requests reach the lock screen.
        .task { await push.refresh(ask: true) }
        .onChange(of: push.token, initial: true) { _, token in Task { await data.tellPush(token) } }
        // Banners and the waiting computer stay current while the app is open; nothing is read while it is locked.
        .task {
            await data.loadTeam()
            while !Task.isCancelled {
                await data.loadApprovals()
                try? await Task.sleep(for: .seconds(20))
            }
        }
    }
}

extension Notification.Name {
    /// Asks the page to open one of its places: "approvals", "board", "agents" or "chat" (WebHostView sets the hash).
    static let girruOpenPage = Notification.Name("dev.girru.app.openPage")
    /// Opens the app's Settings (the chat page's drawer gear).
    static let girruOpenSettings = Notification.Name("dev.girru.app.openSettings")
    /// PHONE-JOIN-01: open this waiting computer's sheet.
    static let girruOpenComputerJoin = Notification.Name("dev.girru.app.openComputerJoin")
    /// The not-answering screen's "Scan a new code": forget the pairing here and show the pairing screen.
    static let girruPairAgain = Notification.Name("dev.girru.app.pairAgain")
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
