# End-to-end test report: Orbit brand refresh

| | |
| --- | --- |
| Date | 2026-11-28 |
| Commit tested | `3a18dff` on `v4` (Orbit code, the packaging fix and the new tests); later commits on this branch are this report and screenshots only |
| Machine | Mac16,12 (Apple silicon), macOS 27.2.1, Xcode 27.2, Node 26.13, Docker 29.9 |
| Android | emulator AVD `offerlane35` (API 35, arm64) |
| iOS | iPhone simulator, iOS 27.2 |
| Data | every run used a throwaway data folder (`OFFERLANE_HOME` in the Debug build, temp IndexedDB in Playwright, a fresh Postgres volume). The real `~/Library/Application Support/Offerlane`, its Keychain items and preferences were never opened |

Screenshots are in [`docs/v4/e2e/`](e2e/), named by step (`01-…` to `18-…`).

**Result: pass.** Four defects were found and fixed (below). Three checks failed once each and passed on re-runs; they are listed under "Intermittent". What could not be tested, and why, is listed at the end.

## Automated gates (step 3)
| Gate | Result |
| --- | --- |
| `scripts/build.sh Release` | universal (arm64 + x86_64), 0.3.0 (3) |
| brand check, contrast check (`scripts/check_contrast.py`), secret scan | pass, pass, clean (348 commits) |
| privacy gate (Release app) | clean, 398 files |
| Swift core (`OfferlaneCore`) | 377 tests, 6 skipped, 0 failures (includes the new `OrbitMarkTests`) |
| `libs/core` | 71/71 |
| API on Postgres (Docker) | 21 files, 150/150; OpenAPI drift check clean |
| Web unit / extension unit / Windows shell (TS) | 32/32 / 14/14 / 21/21; Windows Rust 10/10 |
| Web e2e with axe (both themes) | 27/27 |
| Extension e2e | 2/2 |
| iOS simulator | 23 + 4 + 5 + 8, 0 failures |
| Android emulator | 7/7; privacy gate on the release APK clean (681 files) |
| Mac UI, every class run alone | 22 classes, 43 tests (42 + the new Reduce Motion and minimum-window test), all passing on their final runs (see the notes on `testAccessibilityAudit` and `testSidebarNavigates`) |

## Mac app journey
| # | Step | Result | How / evidence |
| --- | --- | --- | --- |
| 1 | First run on a clean profile: splash once, Setup Center checks, no error banners | Pass | `LaunchTests.testSplash`, `AuthTests`, `SetupCenterTests` (5). `01-splash`, `01-welcome-light`, `01-setup-center-dark` |
| 2 | Connect AI: privacy note before connecting; refused case | Pass, with a gap | `OnboardingTests`, `SetupCenterTests.testKeyProviderWalkthrough`, `HelpTourTests.testAIPrivacySummary`; free models for résumé text refused in `OpenRouterTests` / `ProviderAdapterTests` (core). Gap: the UI used the built-in fake AI (`OFFERLANE_FAKE_AI`), not a mock HTTP provider or Ollama. `02-*` |
| 3 | Résumé (PDF and DOCX), profile, goals | Pass | `OnboardingTests.testWizardForwardBackAndUploads` uploads PDF and DOCX; `GoalsTests`, `ProfileOptimizerTests`, `ResumeHealthTests`. `03-*` |
| 4 | Discover: scores, match ring, why it fits, J/K/A/D, decline stays hidden | Pass | `MatchesTests` (4: tabs and filter, keyboard triage, approve/decline/undo, Adzuna attribution). `04-*` |
| 5 | Approve, tailor, review: invented numbers blocked, edit, approve, PDF preview | Pass | `ReviewTests.testTailorReviewEditApprove`; the screenshot shows "1 invented claim blocked" (`999` rejected) and the PDF preview. `05-*` |
| 6 | Apply self-test on the mock career sites, stops before Submit | Pass | `scripts/test.sh apply`: 14/14, including "agent did NOT submit" and "stopped on Review before Submit" |
| 7 | Pipeline: card moves, email reply moves it, quiet-role reminder, undo | Pass | `ApplicationsTests` (board drag and remove, company brief, interview date); email reply moves the card in `TrackingTests` (core); follow-up and reminder hero in `HomeTests`; undo in `MatchesTests`. `07-*` |
| 8 | Insights, Skills, Goals, Interview prep with voice, Offers, contacts and referrals, weekly review, .ics | Pass, with a gap | `InsightsTests`, `SkillsTests`, `GoalsTests`, `InterviewTests`, `OffersTests`, `ContactsTests`, `NetworkingTests`, `HomeTests.testFollowUpHeroAndCalendarExport` (.ics). Voice: `DictationTests` (core) covers permission refused, granted, stop during the prompt and double click; the UI uses a fake recognizer. Gap: real microphone dictation needs a signed build. `08-*` |
| 9 | Settings: encrypted backup and restore, crash reports off by default, About | Pass, with a gap | `SettingsTests` (3); backup round trip, wrong passphrase, tampering and half-finished restore in `BackupTests`; consent before any crash report in `CrashReportsTests`. About uses the app icon (Orbit, from the asset pack). Gap: About was not screenshotted (see "Not tested"). `09-*` |
| 10 | Quit and relaunch: data persists, database encrypted, no stray network calls | Pass | Persistence across sign-out and sign-in in `AuthTests`. A database written by the UI tests is not readable SQLite: the header is random bytes, `sqlite3` says "file is not a database", and no plaintext strings are found. The Debug app launched in a temp home with the fake AI had no open sockets (`lsof -i`) |
| 11 | Light and dark, Reduce Motion, VoiceOver labels, minimum size | Pass | `ShellTests` (every screen in light, dark and Reduce Transparency, contrast measured); `HelpTourTests.testAccessibilityAudit` (element descriptions and contrast); new `LaunchTests.testReduceMotionSplashAndMinimumWindow`. `11-*` |
| 12 | Dock icon, menu bar, DMG, PKG | Pass after two fixes | `scripts/package.sh` (ad hoc): the DMG holds `Offerlane.app` and an Applications link; the PKG payload installs to `/Applications`; the packaged app now passes a launch check and runs from `/Applications`. Gatekeeper rejects the unsigned build, so the first launch shows the "cannot be opened" warning (open with right-click > Open) until a Developer ID build is notarised. Menu bar: the template geometry is tested in `OrbitMarkTests`. Gap: the Dock icon and menu bar were not checked by eye (see "Not tested"). **Defects 1 and 4 found here.** An earlier version of this report marked step 12 a pass before anyone launched the package. That was wrong: see defect 4 |

## Cloud and cross-device journey
| # | Step | Result | How / evidence |
| --- | --- | --- | --- |
| 13 | Compose stack, migrations, health, drift | Pass | `compose.preview.yml` + `compose.dev.yml`: db, migrate (through `1731800000000_credit_ledger_no_delete`), api and worker healthy; `/healthz` and `/readyz` 200; `/v1/me` 401 without a token, 200 with a dev token; contract drift clean |
| 14 | Web app: sign in, résumé, discover, approve, tailor, assisted apply, both themes, axe, zero console errors | Pass | Web e2e 27/27 (stubbed hosts, axe in both themes, every test fails on a console error); new `e2e/live.e2e.ts` against the real API and dev sign-in. `14-web-signed-in` |
| 15 | Sync: a second device restores with the recovery key; the database holds ciphertext only | Pass | `live.e2e.ts`: device A turns on sync, device B restores with the recovery key and sees the canary role. Postgres afterwards: `sync_blobs` holds applications, keyring, profile and résumés; a scan of every text, json and bytea column found 0 matches for the canary, the résumé name, the job title or the company. `15-*` |
| 16 | Extension: save a job, assisted apply, permissions | Pass | Extension e2e 2/2 (save from a posting, copy-ready answers, nothing typed into the form, other origins refused) and unit 14/14 (the manifest has no host permissions) |
| 17 | Mac and web sync both ways; a conflict without data loss | Pass, with a gap | `SyncLiveTests` (opt-in) against the dev stack: real sign-in, two Macs, the server's 409 on a stale write. Mac ↔ web format: each opens the other's sealed blobs (`Fixtures/sync`, in the core gate). Gap: no single live run had a Mac and a browser on the same account |
| 18 | Windows apply self-test, Android launch with the adaptive icon, iOS triage and reminder | Pass | Windows: CI job `spike-windows` on the pushed commit (release exe self-test). Android: 7/7, and the Orbit adaptive icon in the launcher (`18-android-app-drawer`). iOS: simulator UI and companion tests (triage, reminders) |
| 19 | Load check and the old logo anywhere | Pass | `scripts/load_test.sh`: 3,000 requests at 50 req/s, p50 4 ms, p95 8.4 ms, p99 11.3 ms, 0 errors (api peak 43 % of one CPU, 118 MiB). Old mark: no `M 300 700`, `C 300 520`, `LaneMotif` or `road.lanes` in the repo, the web build or the app bundle. The web app has no separate 404 page (unknown routes show Today), sends no email, and its PDFs carry no logo |

## Defects found and fixed
1. **The packaged app lost the microphone entitlement** (step 12). `scripts/package.sh` re-signed the app without `--entitlements` and then required it to have none. A DMG or PKG build therefore ran under the hardened runtime without `com.apple.security.device.audio-input`, so dictation would be refused. Fix (`57d7dcc`): sign with `App/Offerlane.entitlements` and check that the signed set equals exactly that file. The dry-run test now requires it on both the signed and ad-hoc paths, and the real package was rebuilt and checked.
2. **No test covered Reduce Motion or the minimum window** (step 11). Added `LaunchTests.testReduceMotionSplashAndMinimumWindow` (`3a18dff`), with test hooks `OFFERLANE_REDUCE_MOTION` and `OFFERLANE_WINDOW=min` (Debug only).

3. **The minimum-window test left a small saved window size behind.** The Debug app shares its bundle id (and so its preferences domain) with a real install, and the window frame autosave kept the 1000 x 692 size. The next README screenshot run then opened small, and the Setup Center cards fell below the fold (6 UI failures). Fix (`d580cee`): the test hook switches the frame autosave off before resizing. The one saved key was deleted with the owner's approval. Re-run: the test leaves the saved frame at the default 1240 x 820, and the screenshot run passed.

4. **Every ad-hoc package crashed at launch** (step 12, found while installing the keeper). dyld refused `SQLCipher.framework`: "mapping process and mapped file (non-platform) have different Team IDs". Under the hardened runtime each ad-hoc piece is its own signer, and library validation rejects the prebuilt framework. A test app holding the real framework loads it only without the hardened runtime, with or without entitlements. The package gate never launched the app, so this went unseen (`codesign --verify --deep --strict` passes). Fix (`2a1419e`, the owner chose this option): the hardened runtime is used only with a Developer ID, and notarised builds keep it and its check. Every embedded framework and dylib is re-signed with the app. A new launch check runs the signed app for 4 s in a sandbox that can't reach the user's data, Keychains, preferences or the network, and fails on any dyld error. It catches the broken build and passes the fixed one. Defect 1's fix (`57d7dcc`) did not cause this; it was already there.

Also fixed while replacing the mark: the Orbit geometry test showed the first clear-space box let the anti-aliased ring touch the edge at 16 px. The box was widened before commit.

## Intermittent, not code defects
- `HelpTourTests.testAccessibilityAudit` failed once in four runs with "Contrast failed". Three re-runs passed. Every flagged element measured 5.4:1 or better from pixels, and the Orbit mark was never among them. This is the pixel sampler misreading, which the test already works around for glass backgrounds.
- `LaunchTests.testSidebarNavigates` failed once: the app was stuck in the dynamic loader waiting for a macOS sandbox approval (spindump: `__WAITING_ON_APPROVAL_FROM_SANDBOXD__`). It passed on re-run and in every later run.
- Android `the AI key is sealed by the Android Keystore` timed out once earlier today (60 s), then passed in the next two full runs (7/7). Not reproduced.

## Not tested, and why
- **Driving the built app by hand and screenshots outside XCUITest.** This terminal has no Screen Recording permission (`screencapture`: "could not create image from display"). So the About window, the Dock icon and the menu bar item were not checked by eye. Every Mac screenshot here comes from XCUITest.
- **The Release app with a test profile.** The data-folder override is compiled out of Release builds by design, so running the Release app would have opened the real data folder. Journeys ran on the Debug build of the same commit. The Release build was checked by packaging, signature, entitlements and the privacy gate.
- **Real dictation, Developer ID signing, notarisation, real Stripe payments, a real phone.** These need human accounts or devices (see `OFFERLANE_V4.md` human blockers).
- **Rendering the five README mermaid diagrams locally.** Running the mermaid CLI was not allowed in this session. They are unchanged from the last review, and GitHub renders them on the pull request page.
- **Connect AI against a mock HTTP provider or Ollama on the Mac.** The UI tests use the built-in fake AI. Provider request shapes are tested in core.
