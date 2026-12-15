import Foundation
import UserNotifications

/// What the app's own screens show, read from the computer with signed
/// commands (tasks.list, schedules.list, approval.pending, team.list). Loaded
/// when a screen opens and again every few seconds while it stays open.
@MainActor
final class PhoneData: ObservableObject {
    @Published private(set) var running: [TaskItem] = []
    @Published private(set) var waiting: [TaskItem] = []
    @Published private(set) var finished: [TaskItem] = []
    @Published private(set) var schedules: [ScheduleItem] = []
    @Published private(set) var approvals: [ApprovalCard] = []
    @Published private(set) var team: [TeamMember] = []
    /// PHONE-JOIN-01: new computers waiting for the owner's Yes (top of Approvals).
    @Published private(set) var computers: [ComputerJoinRequest] = []
    /// A computer that appeared while the app was open: shown once as a banner.
    @Published var freshComputer: ComputerJoinRequest?
    /// NOTICE-KINDS-01: the newest request not shown yet, for the banner (board P53 · 2).
    @Published var freshApproval: ApprovalCard?
    /// The request the banner opens in Approvals.
    @Published var openApproval: String?
    /// The computer whose sheet Approvals opens (from the banner or a notice).
    @Published var openComputer: String?
    /// Requests the banner already showed. Kept across launches (opaque ids only, nothing private),
    /// so an old request does not come back as a new banner every time the app opens.
    private var seenComputers: Set<String> = Set(UserDefaults.standard.stringArray(forKey: PhoneData.seenComputersKey) ?? []) {
        didSet { UserDefaults.standard.set(Array(seenComputers), forKey: PhoneData.seenComputersKey) }
    }
    private static let seenComputersKey = "girru.seenComputerRequests"
    /// Approvals the banner already showed (opaque ids, kept across launches like the computers).
    private var seenApprovals: Set<String>? = UserDefaults.standard.stringArray(forKey: PhoneData.seenApprovalsKey).map(Set.init) {
        didSet { UserDefaults.standard.set(Array(seenApprovals ?? []), forKey: PhoneData.seenApprovalsKey) }
    }
    private static let seenApprovalsKey = "girru.seenApprovals"
    /// A plain sentence when the computer could not be reached; nil when fine.
    @Published private(set) var problem: String?

    private let model: AppModel
    /// Terminals this phone opened after a fingerprint / Face ID check.
    let terminal = TerminalGate()

    init(model: AppModel) {
        self.model = model
        AgentFaces.shared.send = { [weak model] body in
            guard let model else { throw AppLocked() }
            return try await model.send(body)
        }
    }

    /// The agents with their status, for the Team screen and for names elsewhere.
    var board: [TeamMember] { TeamBoard.members(team, running: running, approvals: approvals) }

    func name(of agentId: String?) -> String? {
        guard let agentId else { return nil }
        return team.first { $0.id == agentId }?.name
    }

    func loadTasks() async {
        if let r = await load(try CommandBody.tasksList(place: "running"), TaskItem.list) { running = r }
        if let w = await load(try CommandBody.tasksList(place: "waiting"), TaskItem.list) { waiting = w }
    }

    func loadFinished() async {
        if let f = await load(try CommandBody.tasksList(place: "finished"), TaskItem.list) { finished = f }
    }

    func loadSchedules() async {
        if let s = await load(try CommandBody.schedulesList(), ScheduleItem.list) { schedules = s }
    }

    func loadApprovals() async {
        let fresh = await load(try CommandBody.approvalList(), ApprovalCard.list)
        if let a = fresh {
            // Red first, then amber, then grey; the computer's order inside each kind.
            approvals = a.enumerated().sorted { ($0.element.level.order, $0.offset) < ($1.element.level.order, $1.offset) }.map(\.element)
            // The first read after install only remembers what is there: old requests make no banner.
            if let seen = seenApprovals, let new = approvals.first(where: { !seen.contains($0.id) }) { freshApproval = new }
            seenApprovals = Set(a.map(\.id))
            if let f = freshApproval, !a.contains(where: { $0.id == f.id }) { freshApproval = nil }
        }
        await loadComputers()
        // Only tidy up after a good read: a failed read must not clear notices that are still open.
        if fresh != nil { await tidyNotices() }
    }

    /// Notices answered here or on the computer leave Notification Center and the app icon badge,
    /// so nothing stays behind after it is done.
    private func tidyNotices() async {
        let open = Set(approvals.map(\.id)).union(computers.map(\.id))
        let center = UNUserNotificationCenter.current()
        let delivered = await center.deliveredNotifications()
        let done = delivered.filter { note in
            let info = note.request.content.userInfo
            guard let id = (info[NoticeCategory.approvalIdKey] ?? info[NoticeCategory.computerIdKey]) as? String else { return false }
            return !open.contains(id)
        }.map(\.request.identifier)
        if !done.isEmpty { center.removeDeliveredNotifications(withIdentifiers: done) }
        try? await center.setBadgeCount(open.count)
    }

    /// Quiet on purpose: a computer that does not know `computer.pending` yet
    /// (older Girru) or is signed out simply shows no computers.
    func loadComputers() async {
        guard let r = try? await model.send(try CommandBody.computerPending()), r.ok,
              let list = try? ComputerJoinRequest.list(from: r.data) else {
            computers = []
            return
        }
        if let new = list.first(where: { !seenComputers.contains($0.id) }) { freshComputer = new }
        // Forget ids that are no longer pending, so the saved list never grows.
        seenComputers = Set(list.map(\.id))
        if let f = freshComputer, !list.contains(where: { $0.id == f.id }) { freshComputer = nil }
        computers = list
    }

    /// Allow with the picked number (after Face ID), or Not me (`number` nil), for exactly what the sheet showed.
    func decideComputer(_ request: ComputerJoinRequest, number: Int?) async -> ComputerJoinResult {
        let result = await model.decideComputer(request, number: number)
        await loadComputers()
        return result
    }

    func loadTeam() async {
        if let t = await load(try CommandBody.teamList(), TeamMember.list) { team = t; AgentFaces.shared.update(t) }
    }

    /// PUSH-01: the token this launch already gave the computer (sent again after every launch, once).
    private var toldPush: String?

    /// PUSH-01: tells the computer where Apple reaches this phone, so notices arrive while Girru is closed.
    func tellPush(_ token: String?) async {
        guard let token, token != toldPush else { return }
        #if DEBUG
        let via = "apns-dev"
        #else
        let via = "apns"
        #endif
        if let r = try? await model.send(try CommandBody.pushSet(via: via, token: token)), r.ok { toldPush = token }
    }

    func loadAll() async {
        await loadTeam()
        await loadApprovals()
        await loadTasks()
    }

    func decide(_ card: ApprovalCard, approve: Bool) async {
        await model.decide(card.summary, approve: approve)
        await loadApprovals()
    }

    private func load<T>(_ body: @autoclosure () throws -> String, _ parse: (Any?) throws -> T) async -> T? {
        do {
            let r = try await model.send(try body())
            guard r.ok else { problem = CommandFailure.message(for: r.error ?? "internal_error"); return nil }
            problem = nil
            return try parse(r.data)
        } catch is AppLocked {
            return nil
        } catch {
            problem = "Cannot reach your computer. Is Girru open there?"
            return nil
        }
    }
}
