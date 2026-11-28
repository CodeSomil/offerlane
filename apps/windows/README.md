# Offerlane for Windows (v4 P4.2 spike)

A Tauri 2 shell. The page (`src/`) runs `libs/core`'s apply engine. Rust (`src-tauri/`) only does what needs Windows:
- the apply window: a second WebView2 window that `cdp.ts` drives over the DevTools protocol;
- the navigation allowlist and new windows loaded in place;
- Credential Manager for apply-account passwords.

## Build and run (Windows)

You need Node 22, rustup (the toolchain is pinned in `src-tauri/rust-toolchain.toml`) and the WebView2 runtime (part of Windows 11).

```sh
npx -y pnpm@11.28.9 install --filter "@offerlane/windows..."
npx -y pnpm@11.28.9 --filter @offerlane/windows build
cd apps/windows/src-tauri
cargo test --locked
cargo build --locked --features tauri/custom-protocol
./target/debug/offerlane.exe --selftest
```

`--selftest` prints 14 `PASS`/`FAIL` apply lines, then the Credential Manager line, then three shell security lines (no IPC from a career page, no file://, no tauri.localhost), then the app's own "Fill in application" path filling a form without submitting it, then `SELFTEST PASSED 19/19`. It exits non-zero if any check fails. The CI job `spike-windows` runs exactly these steps.

## On the Mac

`cargo test` runs the platform-neutral tests (nav allowlist, self-test server, vault names). To type-check the Windows-only code without a Windows machine:

```sh
rustup target add x86_64-pc-windows-msvc
cargo check --target x86_64-pc-windows-msvc
```

This needs an `llvm-rc` on `PATH` for tauri-build's resource step. A stub that writes an empty `.res` is enough for `check`, because nothing is linked.

## Android (v4 P4.6)

The same crate is the Android app (`src-tauri/src/lib.rs` `mobile()`, project in `src-tauri/gen/android`). It shows apps/web with
`src/platform.android.ts`: the remembered AI key goes to the Android Keystore (`ShellPlugin.kt`, AES-GCM under a non-exportable
AndroidKeyStore key, ciphertext in app-private prefs). There's no apply window (D4: assisted apply only), and no tray, toasts or site accounts.
Backup and device transfer are off (the WebView's IndexedDB holds the profile).

Toolchain (installed 2026-11-27, each at least 14 days old except where noted):
- Temurin JDK 17.0.21+9 (tarball in `~/Library/Android/jdk-17.0.21+9`; the brew cask was too new)
- cmdline-tools 15859902, platform-tools 37.0.1 (37.0.3 was too new), build-tools 35.0.1 + 36.0.0, platforms 35 / 36 / 37.0, NDK 27.3.13750724
- emulator 37.3.10: **8 days old, a one-off exception the human approved** (a local test tool, never shipped); image android-35 google_apis arm64-v8a r9, AVD `offerlane35`
- Rust target aarch64-linux-android on the pinned 1.99.0
- Gradle 9.6.1 (wrapper jar and distribution checksums pinned), AGP 9.3.1, Kotlin 2.2.10 (from `tauri android init`)

The human accepts the SDK licenses (`sdkmanager --licenses`). Then:

```sh
scripts/test.sh android   # debug APK (arm64), boots the AVD headless if none is running, fresh install, e2e/android.e2e.ts
```

The e2e runs in apps/web via Playwright's `_android`, which needs the WebView's debug socket, so it works on debug builds only. It covers:
Today, axe on every view in both themes, no "Fill in application", the Keystore round trip with only ciphertext on disk, the page
unable to reach the Kotlin plugin or desktop commands, and file:// and other origins refused. A release build
(`RUSTFLAGS="--remap-path-prefix=$HOME=~" tauri android build --target aarch64 --apk`) is unsigned. The remap is required: without it
the .so carries this Mac's home paths, and the gate's privacy check on the unpacked APK fails. Signing and Play upload are human blockers.
