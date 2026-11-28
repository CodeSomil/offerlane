// Live journey against the real dev stack (docs/v4/E2E_REPORT.md steps 14 and 15): the built web app, the real API and the
// dev sign-in (`docker compose -f compose.preview.yml -f compose.dev.yml up -d` on the default ports 8787/9000).
// Not part of the gate (it needs the stack): LIVE_E2E=1 npx playwright test e2e/live.e2e.ts. The canary it writes is checked
// against Postgres afterwards by the report's psql query (only ciphertext may be stored).
import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { axeBoth, seed } from "./helpers.js";
import { me } from "./fixtures.js";

test.skip(process.env.LIVE_E2E !== "1", "set LIVE_E2E=1 with the dev stack up");
const CANARY = process.env.LIVE_CANARY ?? "LiveCanary Example";
const SHOTS = "../../docs/v4/e2e/web";
const now = new Date().toISOString();
const job = { id: "live1", company: "Initech", title: `${CANARY} Analyst`, location: "London, UK", url: "", apply_url: "", ats: "greenhouse", ats_slug: "",
  posted: null, description: "", visa: "ok", min_years: null, variant: "main", tailor_note: "" };

test("real API: sign in, turn on sync, a second device restores with the recovery key; zero console errors", async ({ page, browser }) => {
  const errors: string[] = [];
  const watch = (p: typeof page) => {
    p.on("console", (m) => { if (m.type() === "error" && !/status of 404/.test(m.text())) errors.push(m.text()); });
    p.on("pageerror", (e) => errors.push(e.message));
  };
  watch(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await seed(page, { ...me, profile: { ...me.profile, personal: { ...me.profile.personal, name: CANARY } },
    applications: { live1: { job, status: "applied", score: 70, created: now, updated: now } } });
  await page.goto("/#/settings");
  await page.getByRole("button", { name: "Sign in" }).click();  // the dev issuer consents for "dev-user" and redirects back
  await expect(page.getByRole("status")).toHaveText("Signed in.");
  await page.screenshot({ path: `${SHOTS}/14-signed-in.png` });
  const on = page.getByRole("button", { name: "Turn on sync" });
  if (await on.isVisible()) {
    await on.click();
    const rk = (await page.locator(".rk code").textContent())!;
    writeFileSync("test-results/live-recovery-key.txt", rk);  // the second device needs it; test-results is gitignored
    await page.getByLabel("I've saved my recovery key somewhere safe").check();
    await page.getByRole("button", { name: "Continue and sync" }).click();
  }
  await expect(page.getByRole("status")).toHaveText(/^Synced: |^Sync is on\./);
  await axeBoth(page);
  await page.screenshot({ path: `${SHOTS}/15-synced.png` });

  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4173", viewport: { width: 1280, height: 800 } });
  const b = await ctx.newPage();
  watch(b);
  await b.goto("/#/settings");
  await b.getByRole("button", { name: "Sign in" }).click();
  await expect(b.getByText("This account already syncs from another device.")).toBeVisible();
  const { readFileSync } = await import("node:fs");
  await b.getByLabel("Recovery key").fill(readFileSync("test-results/live-recovery-key.txt", "utf8"));
  await b.getByRole("button", { name: "Use recovery key" }).click();
  await expect(b.getByRole("status")).toHaveText(/^Sync is on\./);
  await b.goto("/#/applications");
  await expect(b.getByText(`${CANARY} Analyst`, { exact: true })).toBeVisible();
  await b.screenshot({ path: `${SHOTS}/15-second-device.png` });
  await ctx.close();
  expect(errors).toEqual([]);
});
