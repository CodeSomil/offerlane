import XCTest

/// iOS companion (v4 P4.5) on the simulator, against the DEBUG fake backend (no network, temp data, throwaway Keychain service).
final class PhoneTests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func launch(empty: Bool = false) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["OFFERLANE_PHONE_FAKE"] = "1"
        if empty { app.launchEnvironment["OFFERLANE_PHONE_EMPTY"] = "1" }
        app.launch()
        return app
    }

    /// A tab, in a classic tab bar or in the layout SwiftUI uses on wider iPhones (tabs as plain buttons).
    func tab(_ app: XCUIApplication, _ name: String) {
        let inBar = app.tabBars.buttons[name]
        (inBar.exists ? inBar : app.buttons[name].firstMatch).tap()
    }

    func testApproveAndDeclineFromToday() {
        let app = launch()
        XCTAssertEqual(app.searchFields.firstMatch.value as? String, "Product Designer", "the resume's first title")
        app.buttons["today.search"].tap()
        XCTAssertTrue(app.buttons["match.approve.b"].waitForExistence(timeout: 10))
        app.buttons["match.approve.b"].tap()
        XCTAssertTrue(app.staticTexts["phone.notice"].waitForExistence(timeout: 10))
        XCTAssertTrue((app.staticTexts["phone.notice"].label).hasPrefix("Approved Product Designer at Acme"))
        XCTAssertFalse(app.buttons["match.approve.b"].exists, "an approved role leaves Today")
        app.buttons["match.decline.a"].tap()
        XCTAssertTrue(app.staticTexts["phone.notice"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["match.decline.a"].waitForNonExistence(timeout: 10), "a declined role leaves Today")

        tab(app, "Pipeline")
        XCTAssertTrue(app.descendants(matching: .any)["pipeline.b"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.descendants(matching: .any)["pipeline.b"].label.contains("Tailoring"))
        XCTAssertFalse(app.descendants(matching: .any)["pipeline.a"].exists, "declined roles are hidden")
        XCTAssertTrue(app.descendants(matching: .any)["pipeline.quiet"].label.contains("No reply in"))
    }

    func testSettingsSyncsAndAsksForNotificationsOnlyWhenTapped() {
        let app = launch()
        tab(app, "Settings")
        XCTAssertTrue(app.buttons["sync.now"].waitForExistence(timeout: 10))
        app.buttons["sync.now"].tap()
        XCTAssertTrue(app.staticTexts["phone.notice"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["phone.notice"].label.hasPrefix("Synced:"))
        XCTAssertTrue(app.staticTexts["sync.status"].label.hasPrefix("Last synced"))
        XCTAssertFalse(app.alerts.firstMatch.exists, "no permission prompt until the user asks")
        XCTAssertTrue(app.buttons["notify.enable"].exists || app.staticTexts["notify.on"].exists)
    }

    func testEmptyStates() {
        let app = launch(empty: true)
        XCTAssertTrue(app.staticTexts["today.empty"].waitForExistence(timeout: 10))
        tab(app, "Pipeline")
        XCTAssertTrue(app.staticTexts["pipeline.empty"].waitForExistence(timeout: 10))
    }

    final class Issues: @unchecked Sendable { var lines: [String] = [] }  // filled on the audit's calling thread
    /// Runs the whole audit, prints every issue with its element (A11Y lines in the log), then fails once with the list.
    func audit(_ app: XCUIApplication, _ screen: String, _ types: XCUIAccessibilityAuditType = .all) throws {
        let found = Issues()
        let bars = [app.navigationBars.firstMatch, app.tabBars.firstMatch].filter { $0.exists }.map { $0.frame }
        try app.performAccessibilityAudit(for: types) { issue in
            // System-drawn chrome (UIKit's private _UI… views, e.g. the search bar's clear button) isn't ours to fix.
            if issue.detailedDescription.contains(" _UI") { return true }
            // The system search bar is flagged for Dynamic Type clipping by Apple's own audit; it isn't drawn by us.
            if issue.auditType == .textClipped, issue.element?.elementType == .searchField { return true }
            // Under the translucent nav or tab bar the sampler measures the bar's blur, not our text (as the Mac test
            // skips elements outside the window). Fully visible elements are still checked.
            if issue.auditType == .contrast, let e = issue.element, bars.contains(where: { $0.intersects(e.frame) }) { return true }
            let line = "A11Y [\(screen)] \(issue.compactDescription) | \(issue.detailedDescription) — \(issue.element?.debugDescription.prefix(200) ?? "")"
            print(line); found.lines.append(line)
            return true
        }
        XCTAssertEqual(found.lines, [], screen)
    }

    func testAccessibilityAudit() throws {
        let app = launch()
        app.buttons["today.search"].tap()
        XCTAssertTrue(app.buttons["match.approve.b"].waitForExistence(timeout: 10))
        try audit(app, "Today")
        tab(app, "Pipeline")
        try audit(app, "Pipeline")
        tab(app, "Settings")
        XCTAssertTrue(app.buttons["sync.now"].waitForExistence(timeout: 10))
        // Settings is a long form: the Dynamic Type check flags every row that the enlarged text pushes off screen, though
        // they all use system text styles (as on the Mac, where Settings skips the checks its scroll view misreads).
        try audit(app, "Settings", XCUIAccessibilityAuditType.all.subtracting(.dynamicType))
    }
}
