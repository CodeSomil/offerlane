// README screenshots of the web app (1280 x 800, light and dark) into docs/screenshots/web-*.png.
// Not part of the gate: run with WEB_SCREENSHOTS=1 npx playwright test e2e/screenshots.e2e.ts (from apps/web).
import { expect, test } from "@playwright/test";
import { ANTHROPIC_BASE, OPENROUTER_BASE } from "@offerlane/core";
import { seed } from "./helpers.js";
import { me } from "./fixtures.js";

test.skip(process.env.WEB_SCREENSHOTS !== "1", "set WEB_SCREENSHOTS=1 to retake the README screenshots");
test.use({ viewport: { width: 1280, height: 800 } });

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const app = (id: string, company: string, title: string, status: string, age: number) => {
  const job = { id, company, title, location: "London, UK", url: "", apply_url: "", ats: "greenhouse", ats_slug: "", posted: null,
                description: "", visa: "ok", min_years: null, variant: "main", tailor_note: "" };
  return [id, { job, status, score: 72, created: daysAgo(age), updated: daysAgo(age) }] as const;
};
const VIEWS = [["home", "today"], ["applications", "pipeline"], ["interview", "interview-prep"], ["connectAI", "connect-ai"]] as const;

test("web app screenshots", async ({ page }) => {
  // No real provider is ever reached.
  for (const host of [OPENROUTER_BASE, ANTHROPIC_BASE]) await page.route(`${new URL(host).origin}/**`, (r) => r.fulfill({ status: 500, json: {} }));
  await seed(page, { ...me, applications: Object.fromEntries([
    app("a1", "Northwind", "Senior Data Scientist", "interview", 2), app("a2", "Contoso", "Analytics Lead", "applied", 6),
    app("a3", "Fabrikam", "ML Engineer", "applied", 15), app("a4", "Tailspin", "Pricing Scientist", "ready", 0),
    app("a5", "Litware", "Data Science Manager", "offer", 1)]) });
  for (const theme of ["light", "dark"]) {
    for (const [view, name] of VIEWS) {
      await page.goto(`/#/${view}`);
      await page.reload();
      await page.getByLabel("Appearance").selectOption(theme);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `../../docs/screenshots/web-${name}-${theme}.png` });
    }
  }
  await page.getByLabel("Appearance").selectOption("system");
});
