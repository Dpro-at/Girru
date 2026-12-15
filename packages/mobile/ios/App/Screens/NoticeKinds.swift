import SwiftUI

/// NOTICE-KINDS-01 (phone board P53): one look per kind. Colour only warns: a question stays grey,
/// careful is amber, cannot be undone is red; each kind also has its own icon and word.
extension NoticeLevel {
    var icon: String {
        switch self {
        case .ask: return "bubble.left"
        case .careful: return "exclamationmark.shield"
        case .final: return "trash"
        }
    }
    var tint: Color { self == .final ? Theme.final : self == .careful ? Theme.waiting : Theme.secondaryText }
    var soft: Color { self == .final ? Theme.finalSoft : self == .careful ? Theme.waitingSoft : Theme.segment }
    var card: Color { self == .final ? Theme.finalCard : self == .careful ? Theme.waitingCard : Theme.card }
    var border: Color { self == .final ? Theme.finalBorder : self == .careful ? Theme.waitingBorder : Theme.border }
}

/// The small kind icon on an agent's face (bottom right).
struct KindBadge: View {
    let level: NoticeLevel
    var size: CGFloat = 20
    var ring: Color = Theme.card

    var body: some View {
        Image(systemName: level.icon)
            .font(.system(size: size * 0.5, weight: .semibold))
            .foregroundStyle(level.tint)
            .frame(width: size, height: size)
            .background(level.soft, in: Circle())
            .overlay(Circle().stroke(ring, lineWidth: 2))
            .accessibilityHidden(true)
    }
}

/// A face with its kind badge.
struct AgentKindFace: View {
    let agentId: String?
    let level: NoticeLevel
    var size: CGFloat = 40

    var body: some View {
        AgentAvatar(id: agentId ?? "agent", size: size)
            .overlay(alignment: .bottomTrailing) { KindBadge(level: level, size: size * 0.5, ring: level.card).offset(x: 4, y: 4) }
    }
}

/// The in-app banner for the newest request (board P53 · 2).
struct ApprovalBanner: View {
    let card: ApprovalCard
    let agentName: String?

    var body: some View {
        HStack(spacing: 11) {
            Image(systemName: card.level.icon)
                .font(.system(size: 16, weight: .semibold)).foregroundStyle(card.level.tint)
                .frame(width: 36, height: 36).background(card.level.soft, in: Circle())
            VStack(alignment: .leading, spacing: 1) {
                Text(card.level.word).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text)
                Text(card.title(agentName: agentName)).font(.system(size: 14)).foregroundStyle(Theme.text).lineLimit(2)
            }
            Spacer(minLength: 0)
            Text("Look").font(.system(size: 13, weight: .semibold)).foregroundStyle(card.level == .ask ? Theme.accent : card.level.tint)
        }
        .padding(12)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(card.level.border))
        .shadow(color: .black.opacity(0.18), radius: 12, y: 6)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens Approvals")
    }
}

/// The main button of a request: red and named after the act when it cannot be undone.
struct KindPrimaryButtonStyle: ButtonStyle {
    let level: NoticeLevel
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 16, weight: .semibold)).foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(level == .final ? Theme.final : Theme.accent, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .opacity(configuration.isPressed ? 0.85 : 1)
    }
}
