import Foundation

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
    /// The computer whose sheet Approvals opens (from the banner or a notice).
    @Published var openComputer: String?
    private var seenComputers: Set<String> = []
    /// A plain sentence when the computer could not be reached; nil when fine.
    @Published private(set) var problem: String?

    private let model: AppModel
    /// Terminals this phone opened after a fingerprint / Face ID check.
    let terminal = TerminalGate()

    init(model: AppModel) { self.model = model }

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
        if let a = await load(try CommandBody.approvalList(), ApprovalCard.list) { approvals = a }
        await loadComputers()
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
        seenComputers.formUnion(list.map(\.id))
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
        if let t = await load(try CommandBody.teamList(), TeamMember.list) { team = t }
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
