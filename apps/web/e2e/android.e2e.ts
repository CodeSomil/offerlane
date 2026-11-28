// v4 P4.6: the Android build (apps/windows/src-tauri, Tauri 2) on an emulator, driven over the WebView's DevTools socket, which
// only debug builds open (Playwright's _android, over adb). scripts/test.sh android builds, installs and starts it, and sets ANDROID_E2E and ADB.
import { execFileSync } from "node:child_process";
import { _android, expect, test, type AndroidDevice, type Page } from "@playwright/test";
import { axeBoth, seed } from "./helpers.js";
import { me } from "./fixtures.js";
import { ITEMS } from "../src/nav.js";

const RUN = process.env.ANDROID_E2E === "1", ADB = process.env.ADB ?? "adb";
const HOME = "http://tauri.localhost/";
const APP = "com.somilmanke.offerlane";
test.skip(!RUN, "needs the emulator (scripts/test.sh android)");
test.describe.configure({ mode: "serial" });

let device: AndroidDevice, page: Page;
const errors: string[] = [];
test.beforeAll(async () => {
  // Only the gate's emulator (ANDROID_SERIAL, which adb honours too), never a phone that happens to be plugged in.
  const d = (await _android.devices()).find((x) => x.serial() === process.env.ANDROID_SERIAL);
  if (!d) throw new Error(`no emulator ${process.env.ANDROID_SERIAL ?? "(ANDROID_SERIAL unset)"}: run scripts/test.sh android`);
  device = d;
  page = await (await device.webView({ pkg: APP })).page();
  page.on("console", (m) => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
  // A reload the test itself does (seed) can land while the app's startup IPC (loading the saved key) is in flight; Tauri then
  // calls back into the torn-down page. That one message is the test's doing, not the app's.
  page.on("pageerror", (e) => { if (e.message !== "Cannot read properties of undefined (reading 'runCallback')") errors.push(e.message); });
});
test.afterAll(async () => { await device?.close(); });
test.afterEach(() => expect(errors.splice(0)).toEqual([]));

type Ipc = { invoke(cmd: string, args?: object): Promise<unknown> };
const ipc = (cmd: string, args: object) => page.evaluate(([c, a]) => (window as unknown as { __TAURI_INTERNALS__: Ipc }).__TAURI_INTERNALS__.invoke(c as string, a as object), [cmd, args] as const);
const sh = (...args: string[]) => execFileSync(ADB, ["shell", ...args]).toString();
const prefs = () => { try { return execFileSync(ADB, ["exec-out", "run-as", APP, "cat", "shared_prefs/offerlane-secrets.xml"]).toString(); } catch { return ""; } };

test("opens Today from the app's own origin", async () => {
  await expect(page).toHaveTitle("Today · Offerlane");
  expect(page.url()).toBe(HOME);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Today");
});

test("axe: every view at phone width, light and dark", async () => {
  for (const i of ITEMS) {
    await page.evaluate((v) => { location.hash = `#/${v}`; }, i.id);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await axeBoth(page, true);
  }
});

test("Review: no filling on Android (assisted apply only, D4)", async () => {
  const job = { id: "r1", company: "Co r1", title: "Ready Role", location: "London, UK", url: "https://jobs.example.com/r1", apply_url: "", ats: "greenhouse",
                ats_slug: "", posted: null, description: "", visa: "ok", min_years: null, variant: "main", tailor_note: "" };
  const now = new Date().toISOString();
  await seed(page, { ...me, applications: { r1: { job, status: "ready", score: 60, created: now, updated: now } } }, HOME);
  await page.reload();  // the app is already open here, so it must read the seeded store again
  await page.evaluate(() => { location.hash = "#/review"; });
  const ready = page.getByRole("region", { name: /^Ready to apply/ });
  await expect(ready.getByRole("listitem")).toHaveCount(1);
  await expect(ready.getByRole("button", { name: /Fill in application/ })).toHaveCount(0);
  await expect(ready.getByRole("link", { name: "Open the posting for Ready Role at Co r1" })).toBeVisible();
  await seed(page, { applications: {}, resume: undefined, profile: undefined }, HOME);
});

test("no Offerlane credits on Android (H4): signed in, Connect AI never asks the server and offers no third choice", async () => {
  const asked: string[] = [];
  const watch = (r: { url(): string }) => { if (r.url().includes("/v1/ai/") || r.url().includes("/v1/billing/")) asked.push(r.url()); };
  page.on("request", watch);
  await page.evaluate(() => sessionStorage.setItem("offerlane-session", JSON.stringify({ token: "a.b.c", sub: "u1", expires: Date.now() + 3_600_000 })));
  await page.reload();
  await page.evaluate(() => { location.hash = "#/connectAI"; });
  await expect(page.getByLabel("OpenRouter", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Offerlane credits")).toHaveCount(0);
  page.off("request", watch);
  await page.evaluate(() => sessionStorage.removeItem("offerlane-session"));
  expect(asked).toEqual([]);
});

test("the AI key is sealed by the Android Keystore: round trip, ciphertext only on disk, gone after delete", async () => {
  const value = JSON.stringify({ provider: "openrouter", key: `sk-or-android-${crypto.randomUUID()}`, smart: "a/b", fast: "a/c" });
  await ipc("secret_save", { name: "ai", value });
  expect(await ipc("secret_read", { name: "ai" })).toBe(value);
  const disk = prefs();
  expect(disk).toContain("Offerlane/secret/ai");
  expect(disk).not.toContain("sk-or-android");
  await ipc("secret_delete", { name: "ai" });
  expect(await ipc("secret_read", { name: "ai" })).toBeNull();
  await expect(ipc("secret_read", { name: "other" })).rejects.toThrow(/unknown secret/);
});

test("the page can't reach the Kotlin plugin, desktop commands or other windows' pages", async () => {
  await expect(ipc("plugin:offerlane-android|secretRead", { name: "Offerlane/secret/ai" })).rejects.toThrow(/not allowed/i);
  for (const cmd of ["vault_read", "open_page", "selftest_base", "notify"]) await expect(ipc(cmd, { host: "x.invalid" })).rejects.toThrow();
  for (const url of ["file:///system/etc/hosts", "http://localhost:9001/"]) {
    await page.evaluate((u) => { location.href = u; }, url);
    await page.waitForTimeout(1000);
    expect(page.url()).toMatch(/^http:\/\/tauri\.localhost\//);
  }
  expect(errors.splice(0)).toEqual(["Not allowed to load local resource: file:///system/etc/hosts"]);  // the refusal itself
});

test("a web link the window can't show opens in the browser, and the app stays home", async () => {
  await page.evaluate(() => { location.href = "https://example.com/offerlane-e2e"; });
  await expect.poll(() => sh("dumpsys", "activity", "activities").match(/topResumedActivity=.*? ([\w.]+)\//)?.[1], { timeout: 15_000 }).not.toBe(APP);
  expect(page.url()).toMatch(/^http:\/\/tauri\.localhost\//);
  sh("am", "start", "-n", `${APP}/.MainActivity`);
});
