import BackgroundTasks
import Foundation
import OfferlaneCore
import UserNotifications

/// Local notifications (v4 P4.5). APNs push needs the Developer account (HUMAN BLOCKER), so:
/// - quiet roles: one reminder per waiting application, scheduled for the day it goes quiet (fires with the app closed);
/// - new matches: a background app refresh searches the index, ranks here and posts one summary.
/// Lock-screen text names no company: only counts and the searched title.
enum Reminders {
    static let refreshTask = "com.somilmanke.Offerlane.phone.refresh"
    static let quietPrefix = "quiet."
    static let seenKey = "phone.seenMatches", queryKey = "phone.query"
    static var center: UNUserNotificationCenter { .current() }

    /// Asked from Settings, never on first launch.
    static func requestPermission() async -> Bool {
        (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
    }
    static func allowed() async -> Bool {
        let s = await center.notificationSettings().authorizationStatus
        return s == .authorized || s == .provisional
    }

    /// Replace this app's quiet-role reminders with the current set.
    @MainActor static func refresh(_ model: PhoneModel) async {
        guard await allowed() else { return }
        let pending = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(quietPrefix) }
        center.removePendingNotificationRequests(withIdentifiers: pending)
        for r in (try? model.companion.reminders()) ?? [] {
            let c = UNMutableNotificationContent()
            c.title = "An application has gone quiet"
            c.body = "No reply in \(PipelineHints.staleDays) days. A short follow-up often helps."
            let when = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: r.at)
            try? await center.add(UNNotificationRequest(identifier: quietPrefix + r.job.id, content: c,
                                                        trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false)))
        }
    }

    /// Search for the last title, rank here, and announce matches not seen before (one notification).
    @MainActor static func announceNewMatches(_ model: PhoneModel) async {
        let q = UserDefaults.standard.string(forKey: queryKey) ?? ""
        guard !q.isEmpty, await allowed(), let s = model.session, let jobs = try? await model.backend.search(q, s),
              let ranked = try? model.companion.rank(jobs) else { return }
        var seen = Set(UserDefaults.standard.stringArray(forKey: seenKey) ?? [])
        let fresh = Companion.newMatches(ranked, seen: seen)
        guard !fresh.isEmpty else { return }
        markSeen(fresh.map(\.id), into: &seen)
        let c = UNMutableNotificationContent()
        c.title = fresh.count == 1 ? "1 new match" : "\(fresh.count) new matches"
        c.body = "For \u{201c}\(q)\u{201d}. Open Offerlane to approve or decline."
        try? await center.add(UNNotificationRequest(identifier: "matches", content: c, trigger: nil))
    }
    /// What the user saw on Today is never announced again.
    static func markSeen(_ ids: [String], into seen: inout Set<String>) {
        seen.formUnion(ids)
        UserDefaults.standard.set(Array(seen.suffix(2000)), forKey: seenKey)  // bounded; order doesn't matter
    }
    static func markSeen(_ ids: [String]) { var s = Set(UserDefaults.standard.stringArray(forKey: seenKey) ?? []); markSeen(ids, into: &s) }

    static func scheduleBackgroundRefresh() {
        let r = BGAppRefreshTaskRequest(identifier: refreshTask)
        r.earliestBeginDate = Date().addingTimeInterval(6 * 3600)  // iOS decides the real time
        try? BGTaskScheduler.shared.submit(r)
    }

    /// The background run: pull (when sync is on), re-plan reminders, announce new matches, ask for the next run.
    /// With the phone locked the sync file is unreadable (complete file protection) and the run does nothing.
    @MainActor static func backgroundRefresh(_ model: PhoneModel) async {
        scheduleBackgroundRefresh()
        await model.check()  // a background launch hasn't run the first check yet
        if case .ready = model.phase { await model.syncNow() }
        await refresh(model)
        await announceNewMatches(model)
    }
}
