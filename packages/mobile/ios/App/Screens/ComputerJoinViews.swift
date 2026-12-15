import SwiftUI

// PHONE-JOIN-01, boards PJ1–PJ2: a new computer of the owner's account waits
// for a Yes. Approvals shows it on top; the sheet shows the computer, how it
// signed in, when, and three numbers (board NC2): the owner picks the one the
// new computer shows, then Allow asks Face ID; Not me removes it.

/// Board PJ1 · 2: the banner while the app is open on another place.
struct ComputerJoinBanner: View {
    let request: ComputerJoinRequest

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "laptopcomputer").font(.system(size: 18)).foregroundStyle(Theme.waiting)
            VStack(alignment: .leading, spacing: 1) {
                Text("A new computer wants to open your work").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text)
                Text("“\(request.label)” · tap to answer").font(.system(size: 13)).foregroundStyle(Theme.secondaryText)
            }
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .shadow(color: .black.opacity(0.18), radius: 12, y: 6)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens Approvals")
    }
}

/// Board PJ1 · 2: the item at the top of Approvals.
struct ComputerJoinRow: View {
    let request: ComputerJoinRequest

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "laptopcomputer")
                .font(.system(size: 17))
                .foregroundStyle(Theme.waiting)
                .frame(width: 36, height: 36)
                .background(Theme.waitingCard, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text("“\(request.label)” wants to open your work").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text).lineLimit(2)
                Group {
                    // NOTICE-KINDS-01: a new computer is Careful.
                    if let at = request.at {
                        Text("Careful").fontWeight(.semibold).foregroundColor(Theme.waiting) + Text(" · \(request.how) · ") + Text(at, style: .relative) + Text(" ago")
                    } else {
                        Text("Careful").fontWeight(.semibold).foregroundColor(Theme.waiting) + Text(" · \(request.how)")
                    }
                }
                .font(.system(size: 13)).foregroundStyle(Theme.secondaryText)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.secondaryText)
        }
        .padding(.vertical, 14).padding(.horizontal, 16)
        .background(Theme.waitingCard, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Theme.waitingBorder, lineWidth: 1.5))
        .contentShape(Rectangle())
    }
}

/// Boards PJ1 · 3 and PJ2: the approve sheet and every state it opens into.
struct ComputerJoinSheet: View {
    let request: ComputerJoinRequest
    /// The picked number for Allow, nil for Not me.
    let decide: (Int?) async -> ComputerJoinResult
    let close: () -> Void
    @State private var picked: Int?
    @State private var sending: Bool? = nil
    @State private var result: ComputerJoinResult?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let result { done(result) } else if sending == true { allowing } else { question }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.background)
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(sending != nil && result == nil)
    }

    private var question: some View {
        Group {
            HStack(spacing: 12) {
                Image(systemName: "laptopcomputer").font(.system(size: 22)).foregroundStyle(Theme.waiting)
                    .frame(width: 44, height: 44)
                    .background(Theme.waitingCard, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    Text(request.title).font(.system(size: 17, weight: .semibold)).foregroundStyle(Theme.text)
                    Text("Only say Allow if you just signed in there.").font(.system(size: 13)).foregroundStyle(Theme.secondaryText)
                }
            }
            VStack(spacing: 0) {
                line("Computer", [request.label, request.osName].compactMap { $0 }.joined(separator: " · "))
                Divider().overlay(Theme.divider)
                line("How", request.how)
                if let at = request.at {
                    Divider().overlay(Theme.divider)
                    line("When", at.formatted(date: .abbreviated, time: .shortened))
                }
            }
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            if let groups = request.checkCodeGroups {
                Text(request.checkHint).font(.system(size: 13)).foregroundStyle(Theme.secondaryText)
                Text(groups)
                    .font(.system(size: 18, weight: .semibold, design: .monospaced))
                    .foregroundStyle(Theme.text)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 10)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(Theme.border))
                    .accessibilityLabel("Check code \(request.checkCode ?? "")")
            }
            Text(request.numberHint).font(.system(size: 13)).foregroundStyle(Theme.secondaryText)
            HStack(spacing: 10) {
                ForEach(request.choices, id: \.self) { n in
                    Button { picked = n } label: {
                        Text("\(n)")
                            .font(.system(size: 24, weight: .semibold, design: .rounded))
                            .foregroundStyle(picked == n ? Theme.accent : Theme.text)
                            .frame(maxWidth: .infinity, minHeight: 56)
                            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(picked == n ? Theme.accent : Theme.border, lineWidth: picked == n ? 2 : 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Number \(n)")
                    .accessibilityAddTraits(picked == n ? .isSelected : [])
                }
            }
            Text("A wrong number stops it. Nothing is sent.").font(.system(size: 12)).foregroundStyle(Theme.secondaryText)
            HStack(spacing: 10) {
                Button("Not me", role: .destructive) { answer(nil) }
                    .font(.system(size: 16, weight: .semibold)).foregroundStyle(.red)
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Theme.border))
                Button("Allow") { if let picked { answer(picked) } }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(picked == nil)
                    .opacity(picked == nil ? 0.45 : 1)
            }
            Label("Allow asks for Face ID first", systemImage: "faceid")
                .font(.system(size: 12)).foregroundStyle(Theme.secondaryText)
                .frame(maxWidth: .infinity)
        }
    }

    private var allowing: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Allowing “\(request.label)”…").font(.system(size: 17, weight: .semibold)).foregroundStyle(Theme.text)
            Text("Telling your computer. This takes a few seconds.").font(.system(size: 14)).foregroundStyle(Theme.secondaryText)
            ProgressView().frame(maxWidth: .infinity)
        }
    }

    @ViewBuilder private func done(_ r: ComputerJoinResult) -> some View {
        let (icon, tint): (String, Color) = {
            switch r {
            case .allowed: return ("checkmark", Theme.done)
            case .removed, .numberWrong: return ("shield.lefthalf.filled", .red)
            case .computerOff, .freshSignIn: return ("exclamationmark.triangle", Theme.waiting)
            default: return ("clock", Theme.secondaryText)
            }
        }()
        VStack(spacing: 12) {
            Image(systemName: icon).font(.system(size: 26, weight: .semibold)).foregroundStyle(tint)
                .frame(width: 56, height: 56).background(tint.opacity(0.12), in: Circle())
            Text(r.headline).font(.system(size: 17, weight: .semibold)).foregroundStyle(Theme.text).multilineTextAlignment(.center)
            Text(r.detail).font(.system(size: 14)).foregroundStyle(Theme.secondaryText).multilineTextAlignment(.center)
            if case .removed = r, let url = URL(string: "https://myaccount.google.com/signinoptions/password") {
                Link("Change Google password", destination: url).buttonStyle(PrimaryButtonStyle())
                Button("Done", action: close).font(.system(size: 15)).foregroundStyle(Theme.accent)
            } else if r == .computerOff || r == .freshSignIn {
                HStack(spacing: 10) {
                    Button("Later", action: close)
                        .font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.text)
                        .frame(maxWidth: .infinity, minHeight: 48)
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    Button("Try again") { result = nil; sending = nil }.buttonStyle(PrimaryButtonStyle())
                }
            } else {
                Button("Done", action: close).buttonStyle(PrimaryButtonStyle())
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func line(_ name: String, _ value: String) -> some View {
        HStack {
            Text(name).foregroundStyle(Theme.secondaryText)
            Spacer()
            Text(value).fontWeight(.semibold).foregroundStyle(Theme.text).lineLimit(1)
        }
        .font(.system(size: 14))
        .padding(.horizontal, 12).padding(.vertical, 10)
    }

    private func answer(_ number: Int?) {
        sending = number != nil
        Task {
            let r = await decide(number)
            if case .cancelled = r { sending = nil; return }
            result = r
        }
    }
}
