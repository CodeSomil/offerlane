import OfferlaneCore
import SwiftUI
import UIKit

struct RootTabs: View {
    var body: some View {
        TabView {
            NavigationStack { TodayView() }.tabItem { Label("Today", systemImage: "sun.max") }
            NavigationStack { PipelineView() }.tabItem { Label("Pipeline", systemImage: "list.bullet.rectangle") }
            NavigationStack { SettingsView() }.tabItem { Label("Settings", systemImage: "gearshape") }
        }
        .tint(DS.Palette.accent)
    }
}

/// Matches ranked on this phone, approve or decline each. Approved roles are tailored and sent from the Mac or the web.
struct TodayView: View {
    @Environment(PhoneModel.self) private var model

    var body: some View {
        @Bindable var model = model
        List {
            Section {
                Button("Search for \u{201c}\(model.query)\u{201d}") { Task { await model.search() } }
                    .disabled(model.busy || model.query.isEmpty).accessibilityIdentifier("today.search")
            } footer: {
                Text("Ranked on this phone from your resume. Only the title is sent with the search.").foregroundStyle(DS.Palette.textSecondary)
            }
            Banner()
            if model.matches.isEmpty {
                Text(model.session == nil ? "Sign in under Settings to search for roles." : "No matches yet. Search for a title to see roles ranked for you.")
                    .foregroundStyle(DS.Palette.textSecondary).accessibilityIdentifier("today.empty")
            }
            ForEach(model.matches) { m in MatchRow(match: m) }
        }
        .navigationTitle("Today")
        .searchable(text: $model.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Job title")
        .onSubmit(of: .search) { Task { await model.search() } }
        .refreshable { await model.search() }
    }
}

struct MatchRow: View {
    @Environment(PhoneModel.self) private var model
    let match: Companion.Match

    var body: some View {
        VStack(alignment: .leading, spacing: DS.Space.s) {
            HStack(alignment: .firstTextBaseline) {
                Text(match.job.title).font(DS.Font.headline)
                Spacer()
                Text("\(Int(match.score.rounded()))").font(DS.Font.metric).foregroundStyle(DS.Palette.accent)
                    .accessibilityLabel("Score \(Int(match.score.rounded()))")
            }
            Text([match.job.company, match.job.location].filter { !$0.isEmpty }.joined(separator: " · ")).foregroundStyle(DS.Palette.textSecondary)
            if !match.why.isEmpty { Text("Matches: " + match.why.joined(separator: ", ")).font(DS.Font.caption).foregroundStyle(DS.Palette.textSecondary) }
            HStack {
                Button("Approve") { Task { await model.triage(match, approve: true) } }.buttonStyle(.borderedProminent)
                    .accessibilityLabel("Approve \(match.job.title) at \(match.job.company)").accessibilityIdentifier("match.approve.\(match.id)")
                Button("Decline") { Task { await model.triage(match, approve: false) } }.buttonStyle(.bordered)
                    .accessibilityLabel("Decline \(match.job.title) at \(match.job.company)").accessibilityIdentifier("match.decline.\(match.id)")
            }
            .controlSize(.large)  // 44 pt touch targets
            .disabled(model.busy)
            if let u = URL(string: match.job.url), !match.job.url.isEmpty {
                Link("Open the posting", destination: u).buttonStyle(.borderless).controlSize(.large).frame(minHeight: 44).contentShape(Rectangle())
            }
        }
        .padding(.vertical, DS.Space.xs)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("match.\(match.id)")
    }
}

/// Every synced role with its stage; quiet applications are flagged.
struct PipelineView: View {
    @Environment(PhoneModel.self) private var model

    var body: some View {
        List {
            if model.saved.isEmpty {
                Text("Roles you approve, here or on your Mac or the web, appear here.").foregroundStyle(DS.Palette.textSecondary)
                    .accessibilityIdentifier("pipeline.empty")
            }
            ForEach(model.saved, id: \.id) { j in
                VStack(alignment: .leading, spacing: DS.Space.xs) {
                    Text(j.title).font(DS.Font.headline)
                    Text(j.company).foregroundStyle(DS.Palette.textSecondary)
                    HStack {
                        Text(j.status.title).font(DS.Font.caption.weight(.semibold))
                        if PipelineHints.isStale(j) {
                            Text("No reply in \(PipelineHints.age(j)) days").font(DS.Font.caption).foregroundStyle(DS.Palette.warning)
                        }
                    }
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("pipeline.\(j.id)")
            }
        }
        .navigationTitle("Pipeline")
        .refreshable { if case .ready = model.phase { await model.syncNow() } else { model.reload() } }
    }
}

/// Status line for the last action or error.
struct Banner: View {
    @Environment(PhoneModel.self) private var model
    var body: some View {
        if let e = model.error {
            Text(e).foregroundStyle(DS.Palette.danger).accessibilityIdentifier("phone.error")
        } else if let n = model.notice {
            Text(n).foregroundStyle(DS.Palette.textSecondary).accessibilityIdentifier("phone.notice")
        }
    }
}

/// Sign in, turn sync on or unlock it with the recovery key, Sync now, sign out. Same states and words as the Mac.
struct SettingsView: View {
    @Environment(PhoneModel.self) private var model
    @State private var key = ""

    var body: some View {
        Form {
            Section {
                content
                Banner()
            } header: { Text("Sync").foregroundStyle(DS.Palette.textSecondary) } footer: {
                Text("Encrypted on this phone before it leaves. Offerlane's servers can't read it.").foregroundStyle(DS.Palette.textSecondary)
            }
            .disabled(model.busy)
            NotificationsSection()
            Section { Text(Brand.tagline).foregroundStyle(DS.Palette.textSecondary) }
        }
        .navigationTitle("Settings")
    }

    @ViewBuilder private var content: some View {
        switch model.phase {
        case .signedOut:
            Wordmark(size: 24, tagline: true).padding(.vertical, 6)
            note("Sign in to sync your profile, resume and applications with Offerlane on your Mac and the web.")
            Button("Sign In to Sync") { Task { await model.signIn() } }.accessibilityIdentifier("sync.signIn")
        case .checking:
            ProgressView()
        case .newAccount:
            note("Turning sync on makes a recovery key. You need it to open your synced data on another device.")
            Button("Turn On Sync") { Task { await model.create() } }.accessibilityIdentifier("sync.create")
            signOut
        case .needsKey:
            note("This account already syncs from another device. Enter the recovery key you saved when you turned sync on.")
            TextField("Recovery key", text: $key).textInputAutocapitalization(.characters).autocorrectionDisabled().accessibilityIdentifier("sync.key")
            Button("Unlock") { Task { await model.restore(key); key = "" } }.disabled(key.isEmpty).accessibilityIdentifier("sync.restore")
            signOut
        case .otherAccount:
            note("This phone syncs with a different account. Turn sync off here to use this one.")
            turnOff; signOut
        case .showKey(let rk):
            Text("Your recovery key").font(DS.Font.headline)
            Text(rk).font(.system(.title3, design: .monospaced)).textSelection(.enabled).accessibilityIdentifier("sync.recoveryKey")
            note("Write it down and keep it somewhere safe. It's shown only once. If you lose every device and this key, your synced data can't be recovered, by you or by us.")
            // Local only and expiring: never offered to other devices through Universal Clipboard.
            Button("Copy") { UIPasteboard.general.setItems([["public.utf8-plain-text": rk]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)]) }
            Button("I've Saved It") { model.phase = .checking; Task { await model.check() } }.accessibilityIdentifier("sync.saved")
        case .ready(let last):
            Text(last.map { "Last synced \(Self.when($0))." } ?? "Not synced from this phone yet.").accessibilityIdentifier("sync.status")
            Button("Sync Now") { Task { await model.syncNow() } }.accessibilityIdentifier("sync.now")
            turnOff; signOut
        }
    }
    private var signOut: some View { Button("Sign Out of Sync", role: .destructive) { model.signOut() }.foregroundStyle(DS.Palette.danger).accessibilityIdentifier("sync.signOut") }
    private var turnOff: some View { Button("Turn Off Sync on This Phone") { Task { await model.turnOff() } }.accessibilityIdentifier("sync.turnOff") }
    static func when(_ iso: String) -> String {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: iso).map { $0.formatted(date: .abbreviated, time: .shortened) } ?? iso
    }
}

/// Reminders for quiet roles and new matches. Asked for here, never at first launch.
struct NotificationsSection: View {
    @Environment(PhoneModel.self) private var model
    @State private var allowed: Bool?

    var body: some View {
        Section {
            switch allowed {
            case .some(true):
                note("On. You get a reminder when an application goes \(PipelineHints.staleDays) days without a reply, and a note when new matches turn up.")
                    .accessibilityIdentifier("notify.on")
            case .some(false):
                note("Get a reminder when an application goes quiet, and a note when new matches turn up. Notifications never name the company.")
                Button("Turn On Notifications") {
                    Task { allowed = await Reminders.requestPermission(); await Reminders.refresh(model) }
                }.accessibilityIdentifier("notify.enable")
            case .none:
                ProgressView()
            }
        } header: { Text("Notifications").foregroundStyle(DS.Palette.textSecondary) }
        .task { allowed = await Reminders.allowed() }
    }
}

/// A paragraph that wraps and grows with Dynamic Type (rows otherwise keep a fixed height).
func note(_ s: String) -> some View { Text(s).fixedSize(horizontal: false, vertical: true) }
