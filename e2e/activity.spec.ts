import { expect, test } from "@playwright/test";
import { apiToken, signIn } from "./helpers";

test("a comment shows up in Activity until it's read, and kinds can be turned off", async ({ page, request }) => {
  const headers = { authorization: `Bearer ${await apiToken(request, "priya")}` };
  const feed = await (await request.get("/api/feed", { headers })).json();
  const day = feed.days.find((d: { user: { username: string } }) => d.user.username === "dana");
  const body = `e2e activity ${Date.now()}`;
  await request.post(`/api/days/${day.id}/comments`, { headers, data: { body } });

  await signIn(page, "Dana");
  const seen = page.waitForResponse((r) => r.url().endsWith("/api/activity") && r.request().method() === "POST");
  await page.getByRole("link", { name: /^Activity, \d+ new$/ }).click();
  const entry = page.getByRole("link", { name: body });
  await expect(entry).toContainText("commented on your");
  await seen;
  await page.goto("/leaderboard");
  await expect(page.getByRole("link", { name: "Activity", exact: true })).toBeVisible();

  await page.goto("/settings?section=notifications");
  const comments = page.getByRole("switch", { name: "Comments" });
  const saved = () => page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/settings"));
  await Promise.all([saved(), page.locator("label", { hasText: "Comments" }).click()]);
  await expect(comments).not.toBeChecked();
  await page.goto("/activity");
  await expect(entry).toHaveCount(0);

  await page.goto("/settings?section=notifications");
  await Promise.all([saved(), page.locator("label", { hasText: "Comments" }).click()]);
  await expect(comments).toBeChecked();
  await page.goto("/activity");
  await entry.click();
  await expect(page).toHaveURL(new RegExp(`/days/${day.id}$`));
});
