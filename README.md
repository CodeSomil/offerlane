<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Branding/offerlane-wordmark-dark.svg">
    <img alt="Offerlane" src="Branding/offerlane-wordmark-light.svg" width="460">
  </picture>
</p>

<p align="center">
  <b>Your lane to what's next.</b><br>
  Offerlane helps you grow your career, not just land the next job. It reads your résumé and goals, finds roles worth
  your time, shows which skills stand between you and the ones you want, and tailors each application without inventing
  anything. It prepares you for interviews, tracks every reply, and helps you compare and negotiate offers. Your data
  stays yours, and Offerlane never submits anything until you do.
</p>

<p align="center">
  <a href="https://github.com/CodeSomil/offerlane/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/CodeSomil/offerlane/actions/workflows/ci.yml/badge.svg?branch=v4"></a>
  <img alt="macOS 14+" src="https://img.shields.io/badge/macOS-14%2B-111827?logo=apple">
  <img alt="Web, Windows, Android, iOS companion" src="https://img.shields.io/badge/Web%20%C2%B7%20Windows%20%C2%B7%20Android%20%C2%B7%20iOS-v4-4F46E5">
  <img alt="Local first" src="https://img.shields.io/badge/data-local%20first-34D399">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-6B7280">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme-today-dark.png">
    <img alt="Today: one next step, setup readiness, this week's funnel and upcoming interviews" src="docs/screenshots/readme-today-light.png" width="860">
  </picture>
</p>

## Contents
[What's new in v4](#whats-new-in-v4) · [Platforms and status](#platforms-and-status) · [How it works](#how-it-works) · [A tour of the app](#a-tour-of-the-app) · [Install](#install) · [Choose your AI](#choose-your-ai) · [Privacy and security](#privacy-and-security) · [Quality](#quality) · [Repository map](#repository-map) · [Known limits](#known-limits) · [Brand](#brand)

## What's new in v4

v3 was a Mac app that helped you apply. v4 is a career companion: a new look, new tools for growing and not just applying, and the same engine on more devices.

| Area | What changed |
|---|---|
| **Look and feel** | A new logo and brand. Navigation is now five groups: **Today, Find, Pipeline, Grow, Profile**. **Today** shows one next step, a setup ring, this week's funnel and upcoming interviews. **Discover** has match rings, a one-line "why it fits", pay and visa chips, and keyboard triage (J and K to move, A to approve, D to decline). **Pipeline** shows how long each role has been quiet and what to do next. |
| **AI** | One recommended AI on first run, the rest under "More options". OpenRouter models are three curated picks (no 300-model list), always sent with privacy settings that exclude providers that keep or train on your data. Free models are never used for résumé text. A model checker (`offerlane-modelcheck`) tests a model before it is recommended. |
| **Claude Pro and Max** | Offerlane can't sign in with a Claude account (Anthropic doesn't allow that in third-party apps), so there are two allowed routes. **Use with Claude** runs a local connector (`offerlane-mcp`) that lets *your own* Claude app read your matches and save drafts to your review queue. **Copy to Claude** builds a prompt, you paste Claude's reply back, and the same checks run on it. |
| **Career tools** | A contact and referral tracker with follow-up reminders, a company brief for each role, a weekly review, interview dates with calendar export (.ics), voice mock interviews (the question read aloud, your answer dictated on your device), regional pay formats, and Adzuna as an extra job source with your own key. |
| **More platforms** | A **web app**, a **Chrome extension** (save a job, assisted apply), a **Windows app** and an **Android app** (both Tauri), and an **iOS companion** for quick triage and reminders. |
| **Cloud (optional)** | A small TypeScript API with a shared job index, sign-in, and **end-to-end encrypted sync**: the server stores only ciphertext and can't read your résumé. Optional "Offerlane credits" and billing exist but are off until the legal text is approved. |
| **Security** | The Mac database is encrypted with SQLCipher, with a key in your Keychain. Encrypted backup and restore, opt-in local crash reports, and a signed-update path. |
| **Quality** | One command runs every check across Swift, TypeScript, the browser, iOS and Android (see [Quality](#quality)). |

Earlier releases: [release notes](docs/RELEASE_NOTES.md).

## Platforms and status

| Platform | Built with | Status today |
|---|---|---|
| **Mac app** | SwiftUI, Swift 6, GRDB + SQLCipher | Release 0.3.0 is on [Releases](../../releases). v4 builds from source on the `v4` branch |
| **Web app** | React 19, Vite, IndexedDB | Runs locally. Not hosted yet |
| **Chrome extension** | Manifest V3, React | Load unpacked. Store listing not submitted yet |
| **Windows app** | Tauri 2, WebView2 | Unsigned installer built by CI. Passes the full apply self-test on Windows |
| **Android app** | The same Tauri shell | Tested on an emulator. Release build is unsigned. Assisted apply only |
| **iOS companion** | SwiftUI | Tested on a simulator. Needs an Apple Developer ID for TestFlight |
| **Cloud API** | Fastify, Postgres, pg-boss, OIDC | Runs locally in Docker. Not deployed yet |

The apply browser that fills forms for you runs on **desktop only** (Mac and Windows). On the web and on phones you get *assisted apply*: your tailored answers are ready to copy, and you fill the form yourself.

## How it works

Offerlane covers the whole search: set goals, find roles, close skill gaps, apply, prepare and track. You decide at every 👤 step.

```mermaid
flowchart LR
    S["🔌 Connect an AI<br/>one recommended option"] --> A["🔎 Find<br/>career sites, shared job index,<br/>Remotive and Adzuna"]
    A --> B["Free local pre-score<br/>title, skills, location,<br/>seniority, visa"]
    B --> C["🤖 AI scores the best roles<br/>in one batched call"]
    C --> D{"👤 Approve<br/>or decline"}
    D -- declined --> X["Never shown again"]
    D -- approved --> E["🤖 Tailor<br/>your own bullets only;<br/>invented numbers blocked"]
    E --> F{"👤 Review<br/>every change"}
    F -- redo or edit --> E
    F -- approve --> G["🖥️ Apply<br/>desktop fills the form;<br/>web and phone: copy-ready answers"]
    G --> H["👤 You click Submit"]
    H --> I["📬 Pipeline<br/>email replies move cards;<br/>reminders for quiet roles"]
    I --> J["🎤 Interview prep<br/>STAR stories from your résumé,<br/>voice mock interviews"]
    J --> K["💼 Offers<br/>compare and negotiate"]
    A -. postings .-> L["📈 Skill gaps<br/>what employers ask for"]
    L --> M["🎯 Goals and learning plan<br/>verified links only"]
    M -. new targets .-> A
```

Nothing is tailored, applied for or created without your say-so. Offerlane never presses Submit, never solves CAPTCHAs and never logs in to LinkedIn.

### How the pieces fit together

```mermaid
flowchart TB
    subgraph Devices["Your devices (your data lives here)"]
        MAC["Mac app<br/>SwiftUI · encrypted database"]
        WIN["Windows app<br/>Tauri"]
        WEB["Web app"]
        EXT["Chrome extension"]
        AND["Android app"]
        IOS["iOS companion"]
    end
    subgraph Cloud["Optional cloud (TypeScript)"]
        API["API<br/>sign-in · sync · job index"]
        WRK["Worker<br/>crawls career sites on a schedule"]
        DB[("Postgres<br/>ciphertext and public jobs")]
    end
    AI["Your AI<br/>Ollama · OpenRouter · Gemini · Groq ·<br/>Cloudflare · Claude API · your endpoint"]
    CL["Your Claude app<br/>via the local connector"]
    ATS["Public career-site feeds<br/>Greenhouse · Lever · Ashby ·<br/>Workable · SmartRecruiters · Workday"]
    MAC & WIN & WEB & AND & IOS -- "encrypted sync" --> API
    EXT -- "bridge" --> WEB
    API --> DB
    WRK --> DB
    WRK --> ATS
    MAC & WIN & WEB & AND -- "your key,<br/>résumé text only" --> AI
    CL -- "reads matches,<br/>saves drafts" --> MAC
```

The cloud is optional. Without it the Mac app works exactly as in v3, and nothing leaves your Mac except the text you send to the AI you chose.

### Choosing and protecting your AI

```mermaid
flowchart TD
    Q{"Which AI?"} --> L["Ollama<br/>runs on your Mac"]
    Q --> O["OpenRouter<br/>three curated picks"]
    Q --> K["Gemini · Groq · Cloudflare ·<br/>Claude API key · your endpoint"]
    Q --> P["Claude Pro or Max"]
    O --> LOCK["Every request carries<br/>privacy settings: no provider that<br/>collects or retains your data;<br/>free models refused"]
    P --> R1["Use with Claude<br/>your Claude app calls the local<br/>connector; it can read and save drafts,<br/>never approve or apply"]
    P --> R2["Copy to Claude<br/>copy a prompt, paste the reply back"]
    R1 --> G["Same checks on every text:<br/>no invented numbers, no links"]
    R2 --> G
    L --> G
    LOCK --> G
    K --> G
    G --> REV{"👤 Review queue"}
```

### Sync that the server can't read

```mermaid
sequenceDiagram
    participant A as Your first device
    participant S as Offerlane API
    participant B as Your second device
    A->>A: Encrypt profile, résumés and settings with your key
    A->>S: Upload ciphertext and a version number
    Note over S: Stores bytes only. No readable résumé text
    B->>S: Ask for changes since my last version
    S-->>B: Ciphertext
    B->>B: Decrypt with the same key (recovery key if needed)
```

### Where a role goes

```mermaid
stateDiagram-v2
    [*] --> Discovered
    Discovered --> Declined: you decline
    Discovered --> Approved: you approve
    Approved --> Tailoring
    Tailoring --> Review
    Review --> Tailoring: redo
    Review --> ReadyToApply: you approve
    ReadyToApply --> Applied: you click Submit
    Applied --> Acknowledged: email receipt
    Acknowledged --> Assessment
    Assessment --> Screen
    Screen --> Interview
    Interview --> Offer
    Offer --> [*]
    Applied --> Rejected
    Interview --> Rejected
    Applied --> Withdrawn
```

A simplified view. Email replies move cards for you, and every move can be undone from the board.

## A tour of the app

| | |
|---|---|
| <img src="docs/screenshots/readme-discover-light.png" alt="Discover" width="420"><br>**Discover.** Roles scored for you, each with a match ring, why it fits, and pay and visa chips. Triage from the keyboard. | <img src="docs/screenshots/review-light.png" alt="Reviewing a tailored résumé" width="420"><br>**Review every change.** Your original beside the tailored text, with a live PDF preview. Claims not in your résumé are blocked. |
| <img src="docs/screenshots/readme-pipeline-light.png" alt="Pipeline board" width="420"><br>**Pipeline.** Every application on one board, with age, quiet-role warnings and a next step. Replies in your inbox move cards by themselves. | <img src="docs/screenshots/readme-insights-light.png" alt="Application insights" width="420"><br>**Insights.** Reply and interview rates by résumé version, source and role type. |
| <img src="docs/screenshots/readme-skills-light.png" alt="Skill gaps" width="420"><br>**Skill gaps.** Which skills the roles you want ask for, counted from real postings, with a learning plan from verified links. | <img src="docs/screenshots/readme-goals-light.png" alt="Goals and career paths" width="420"><br>**Goals.** One-, three- and five-year paths and pivot options, with readiness for each. |
| <img src="docs/screenshots/readme-interview-prep-light.png" alt="Interview prep" width="420"><br>**Interview prep.** Questions for the role, a STAR story bank built only from your résumé, and a mock interviewer you can speak to. | <img src="docs/screenshots/readme-resumes-light.png" alt="Résumés and résumé health" width="420"><br>**Résumés.** Several versions, a health and ATS check per role, and LinkedIn and portfolio tips. |
| <img src="docs/screenshots/readme-connect-ai-light.png" alt="Connect AI" width="420"><br>**Connect AI.** One recommended option, more under "More options". Each says what it does with your data before you connect. | <img src="docs/screenshots/setup-center-dark.png" alt="Setup Center" width="420"><br>**Setup Center.** Checks your AI, internet, storage and Mac, and fixes problems with one click. |
| <img src="docs/screenshots/web-pipeline-light.png" alt="Web app Pipeline" width="420"><br>**Web app.** Today, Discover, Pipeline and Interview Prep in any browser, with the same rules as the Mac app. Sign in to sync, end-to-end encrypted. | <img src="docs/screenshots/readme-splash-dark.png" alt="The Orbit splash" width="420"><br>**Orbit.** The ring draws itself and the offer dot settles into the opening when the app starts; with Reduce Motion on it shows the finished mark at once. |

## Install

Pick what you need. Most people only need the Mac app.

### Mac app (release 0.3.0)
1. Download **Offerlane-0.3.0.dmg** (or the .pkg) from [Releases](../../releases). Check it against `SHA256SUMS.txt` if you like.
2. Open the DMG and drag **Offerlane** into **Applications**.
3. First time only: Offerlane isn't notarized by Apple yet, so macOS says it can't check it. Control-click Offerlane in Applications, choose **Open**, then **Open** again. On macOS 15 or later, go to **System Settings → Privacy & Security** and click **Open Anyway**.
4. Open Offerlane and follow the first-run steps: sign in, connect an AI, add your résumé, find jobs.

Needs macOS 14 (Sonoma) or later, on Apple silicon or Intel.

### Mac app from source (v4)
```sh
git clone https://github.com/CodeSomil/offerlane.git
cd offerlane && git checkout v4
brew install xcodegen          # once
scripts/build.sh Release       # builds build/DerivedData/Build/Products/Release/Offerlane.app
```
You need Xcode with the macOS 14 SDK or later. `scripts/package.sh` makes the DMG and PKG (signing and notarization need an Apple Developer ID, see [docs/DEVELOPING.md](docs/DEVELOPING.md)).

### Web app, API and cloud, locally
You need Node 22 or later and Docker Desktop.
```sh
npx -y pnpm@11.28.9 install
docker compose up -d db                                   # local Postgres on 127.0.0.1:54329
docker compose -f compose.preview.yml -f compose.dev.yml up --build   # API on :8787 and a dev sign-in service on :9000
npx -y pnpm@11.28.9 --filter @offerlane/web dev           # the web app on http://localhost:5173
```
The dev sign-in service is for local use only and must never be deployed. Environment variables, migrations, backups and recovery are in [docs/v4/RUNBOOK.md](docs/v4/RUNBOOK.md); the sync design is in [docs/v4/SYNC_CRYPTO.md](docs/v4/SYNC_CRYPTO.md).

### Chrome extension
```sh
npx -y pnpm@11.28.9 --filter @offerlane/extension build
```
Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select `apps/extension/dist`. Read what it can and can't see in [docs/v4/EXTENSION_REVIEW.md](docs/v4/EXTENSION_REVIEW.md).

### Windows app
Download the unsigned installer from the `offerlane-windows-unsigned` artifact of the latest CI run, or build it yourself: see [apps/windows/README.md](apps/windows/README.md). Windows SmartScreen will warn about an unsigned app until a signing certificate is added.

### Android and iOS
Both are developer builds for now. Android: `scripts/test.sh android` builds the debug app and runs it on an emulator ([apps/windows/README.md](apps/windows/README.md) explains the shared Tauri project). iOS: open `Offerlane.xcodeproj`, choose the **OfferlanePhone** scheme and run it on a simulator.

### Use Offerlane with your Claude app
In Offerlane, open **Settings → Use with Claude** and follow the steps shown. The skill that teaches Claude the workflow is in [docs/claude-skill/SKILL.md](docs/claude-skill/SKILL.md).

## Choose your AI

Offerlane suggests one option for your Mac and keeps the rest under **More options**. The easiest is **Sign in with OpenRouter**: one click, no key to copy.

| | Cost | What happens to your data |
|---|---|---|
| **Ollama** | Free; runs on your Mac | Everything stays on your Mac. Slower, and needs a few GB of disk |
| **OpenRouter** (sign in) | Pay per use with OpenRouter credit, from three curated picks | Requests are limited to providers that don't collect or retain your data. Free models are not used for résumé text |
| **Google Gemini** | Free key; limits shown in Google AI Studio | On the free tier Google may use your prompts to improve its products, and human reviewers may read them. Not offered in the EEA, Switzerland or the UK |
| **Groq** | Free plan, no card; limits shown in the Groq console | Doesn't train on your inputs or keep inference data by default (abuse logs up to 30 days) |
| **Cloudflare Workers AI** | Free key; 10,000 Neurons a day | Doesn't train on your content or keep standard requests |
| **Claude API key** | Pay per use | Anthropic doesn't train on paid API content |
| **Claude Pro or Max** | Your own subscription | Through your own Claude app and the local connector, or copy and paste. See [What's new](#whats-new-in-v4) |
| **Your own endpoint** | Depends on the endpoint | Goes to the endpoint you enter; check its terms |

The same notes appear in the app before you connect, and **Help → What does each AI do with my data?** lists them for every option. Terms and limits change, so the app keeps them in an updatable list. Details and sources: [docs/PROVIDERS.md](docs/PROVIDERS.md).

## Privacy and security
- **Local first.** On the Mac your data lives in an encrypted database (SQLCipher) whose key is in your Keychain. Passwords and API keys stay in the Keychain. There is no telemetry; crash reports are off by default and stay on your Mac unless you send one.
- **The server can't read your data.** If you turn on sync, your devices encrypt before upload, and the server keeps only ciphertext. A recovery key lets you restore on a new device.
- **Only what's needed leaves your device.** Résumé text and job descriptions go to the AI you choose; form answers go to the career sites you apply to.
- **Guards on every AI text.** No invented numbers, no links, and nothing that isn't in your résumé. Posting text is treated as untrusted input.
- **You stay in control.** Nothing is submitted until you click Submit. Backups are encrypted with your passphrase.
- **Checked in CI.** A secret scan over the whole history and a privacy gate on the built app run on every push.

Read the [privacy policy](docs/PRIVACY.md), the [terms](docs/TERMS.md) (both still need legal review) and [SECURITY.md](SECURITY.md).

## Quality

`scripts/test.sh all` runs every suite. Latest run, 2026-11-28 (each suite on its own), plus a full end-to-end pass from a clean state in [`docs/v4/E2E_REPORT.md`](docs/v4/E2E_REPORT.md):

| Suite | Result |
|---|---|
| Swift engine (OfferlaneCore) | 377 tests passed, 6 opt-in tests skipped |
| Shared TypeScript core (`libs/core`) | 71 passed, with the same fixtures as the Swift engine |
| API (`apps/api`) against real Postgres | 150 passed, contract drift check clean |
| Web app unit and end-to-end, with accessibility checks | 32 and 27 passed, no serious or critical findings |
| Extension, Windows shell | 14 and 21 passed, 2 extension browser tests, 10 Rust tests |
| Mac app UI tests, each class on its own | 43 passed in 22 classes |
| Apply self-test on mock career sites | 14 of 14, and it never submits |
| iOS companion on a simulator | 23 engine tests and 4 UI tests passed |
| Android shell on an emulator | 7 passed, with the privacy gate on the release build |
| Load test, one vCPU, 20,000 jobs | 50 requests a second for 60 seconds, 95th percentile 8 ms, 99th 11 ms, no errors |
| Also on every run | colour contrast, secret scan, brand check, privacy gate, package dry run |

[`docs/TESTING.md`](docs/TESTING.md) has the clean-machine checklist.

## Repository map
```text
App/ and Packages/OfferlaneCore   Mac app and the Swift engine
iOS/                              iOS companion
apps/web, apps/extension          Web app and Chrome extension
apps/windows                      Windows and Android shell (Tauri 2)
apps/api                          Cloud API and worker
libs/core, libs/contract          Shared TypeScript logic and the API contract
Branding/                         Logo, wordmarks, icons and brand guide
docs/                             Guides, policies, plans and screenshots
scripts/                          Build, test, package and screenshot scripts
```

## Known limits
- Mac, Windows and Android builds are **not code-signed or notarized** yet. They need an Apple Developer ID, a Windows signing option and a Play Console account.
- There is **no hosted service** yet: the web app and API run locally until hosting is set up.
- **Credits and billing** are built and tested but stay off. A live payment key is refused until the legal text is approved.
- The privacy policy and terms are drafts that need legal review.
- Job sources follow each site's terms; [docs/SOURCES.md](docs/SOURCES.md) lists what is allowed for each.

## Brand
The mark is Orbit: a ring that opens toward what's next, and the offer dot waiting just past the gap. Logo files, colours and usage rules are in [Branding/README.md](Branding/README.md).

## Help and feedback
- **In the app:** Help → Offerlane Help (⌘?).
- **Online:** the [user guide](docs/USER_GUIDE.md).
- **Bugs:** [open an issue](../../issues/new/choose) and attach a report from Help → Send Diagnostics….
- **Security issues:** see [SECURITY.md](SECURITY.md).
- **Contributing:** see [CONTRIBUTING.md](CONTRIBUTING.md).

## License
[MIT](LICENSE)
