import { expect, type Page, test } from "@playwright/test";
import { apiToken, watchErrors } from "./helpers";

const PAGES: [string, RegExp][] = [
  ["/", /Recent days/i],
  ["/leaderboard", /leaderboard/i],
  ["/mountains", /mountains/i],
  ["/mountains/park-city", /Park City/],
  ["/mountains/park-city/runs/McConkey's%20Bowl", /McConkey's Bowl/],
  ["/u/dana", /Dana/],
];

for (const [path, heading] of PAGES) {
  test(`${path} renders without errors`, async ({ page }) => {
    const errors = watchErrors(page);
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1, h2, h3").filter({ hasText: heading }).first()).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("a day page shows named runs and the 3D replay loads", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/u/dana");
  await page.locator('a[href^="/days/"]').first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Comments")).toBeVisible();
  await page.getByRole("link", { name: /replay/i }).first().click();
  await expect(page.locator("[data-replay] canvas")).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

test("mountains can be sorted by snow, or listed by name when there's no snow data", async ({ page }) => {
  await page.goto("/mountains");
  const byName = page.getByRole("button", { name: "A–Z" });
  await expect(byName.or(page.getByText("Snow totals aren't available right now."))).toBeVisible({ timeout: 30_000 });
  if (await byName.isVisible()) {
    await expect(page.getByRole("button", { name: "Next 3 days" })).toHaveAttribute("aria-pressed", "true");
    await byName.click();
  }
  await expect(page.locator('main a[href="/mountains/alyeska"], main a[href="/mountains/a-basin"]').first()).toHaveAttribute("href", "/mountains/alyeska");
});

test("unknown pages get the 404", async ({ page }) => {
  const res = await page.goto("/u/nobody-at-all");
  expect(res?.status()).toBe(404);
  await expect(page.getByText("Off the map")).toBeVisible();
});

test.describe("inside the phone app's web view", () => {
  // The app sends its token as a header with the first page only, so headers go on that request alone.
  const openInApp = async (page: Page, path: string, token: string | null) => {
    await page.route(`**${path}`, (route) => route.continue({ headers: { ...route.request().headers(), "x-gapr-app": "1", ...(token ? { authorization: `Bearer ${token}` } : {}) } }), { times: 1 });
    await page.goto(path);
  };

  test("Fit Studio opens signed in and stays signed in on later pages", async ({ page, request }) => {
    const token = await apiToken(request, "priya");
    await openInApp(page, "/fit", token);
    await expect(page.getByRole("heading", { name: "3D replay figure" })).toBeVisible();
    await page.reload(); // no header this time
    await expect(page.getByRole("heading", { name: "3D replay figure" })).toBeVisible();
    expect((await page.request.get("/api/me")).ok()).toBe(true); // the page's own API calls work too
    const cookie = (await page.context().cookies()).find((c) => c.name === "pp_app");
    expect(cookie?.httpOnly).toBe(true);

    // signing out of the app revokes the token, and so the web view
    await request.post("/api/auth/sign-out", { headers: { authorization: `Bearer ${token}` } });
    await page.goto("/fit");
    await expect(page).toHaveURL(/\/login/);
  });

  test("a signed-out app clears the last person's sign-in", async ({ page, request }) => {
    await openInApp(page, "/fit", await apiToken(request, "priya"));
    await openInApp(page, "/fit", null);
    await expect(page).toHaveURL(/\/login/);
    expect((await page.context().cookies()).some((c) => c.name === "pp_app")).toBe(false);
  });
});
