import { defineConfig } from "@playwright/test";

// v4 P4.6: e2e/android.e2e.ts only, against the app already running on the emulator (scripts/test.sh android); no web server.
export default defineConfig({ testDir: "e2e", testMatch: "android.e2e.ts", timeout: 60_000, retries: 0, reporter: "line", workers: 1 });
