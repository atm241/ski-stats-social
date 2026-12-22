import { expect, type Page, test } from "@playwright/test";
import { apiToken, signIn } from "./helpers";

const report = (page: Page) => page.getByRole("dialog").filter({ hasText: "Report this" });

test("report a comment", async ({ page, request }) => {
  const headers = { authorization: `Bearer ${await apiToken(request, "dana")}` };
  const feed = await (await request.get("/api/feed", { headers })).json();
  const day = feed.days.find((d: { user: { username: string } }) => d.user.username === "dana");
  const body = `e2e report ${Date.now()}`;
  await request.post(`/api/days/${day.id}/comments`, { headers, data: { body } });

  await signIn(page, "Priya");
  await page.goto(`/days/${day.id}`);
  const comment = page.locator("li", { hasText: body });
  await comment.getByRole("button", { name: "Report", exact: true }).click();
  await report(page).getByLabel("Harassment or hate").check();
  await report(page).getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("dialog")).toContainText("Thanks for telling us");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(comment.getByRole("button", { name: "Reported" })).toBeDisabled();
});

test("block someone, then unblock them in Settings", async ({ page }) => {
  await signIn(page, "Priya");
  await page.goto("/u/maya");
  await page.getByRole("button", { name: "Block @maya" }).click();
  await page.getByRole("button", { name: "Block", exact: true }).click();
  await expect(page).toHaveURL(/localhost:\d+\/$/);
  await page.goto("/u/maya");
  await expect(page.getByRole("heading", { name: "You blocked @maya" })).toBeVisible();

  await page.goto("/settings?section=privacy");
  await page.locator("#blocked").getByRole("button", { name: "Unblock" }).click();
  await expect(page.locator("#blocked")).toContainText("Nobody.");
  await page.goto("/u/maya");
  await expect(page.getByRole("button", { name: "Follow", exact: true })).toBeVisible();
});

test("legal pages open for everyone, reports only for moderators", async ({ page }) => {
  for (const path of ["/privacy", "/terms", "/guidelines", "/support"]) expect((await page.goto(path))?.status(), path).toBe(200);
  await signIn(page, "Priya");
  expect((await page.goto("/moderation"))?.status()).toBe(404);
});
