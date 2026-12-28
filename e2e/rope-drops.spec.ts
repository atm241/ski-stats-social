import { expect, test } from "@playwright/test";
import { apiToken, signIn } from "./helpers";

test("someone on the mountain reports a rope drop, a friend hears about it, and it can be undone", async ({ page, request }) => {
  const headers = { authorization: `Bearer ${await apiToken(request, "priya")}` };
  const heard = async () => ((await (await request.get("/api/activity", { headers })).json()).items as { action: string }[]).filter((n) => n.action === "opened Alf's High Rustler").length;

  await signIn(page, "Dana");
  await page.goto("/mountains/snowbird-alta");
  const section = page.locator("#openings");
  await section.getByRole("button", { name: "Report a rope drop" }).click();
  await section.getByLabel("Which run opened?").fill("alfs high");
  await section.getByRole("button", { name: /Alf's High Rustler/ }).click();
  await expect(section.getByText(/^Reported by/)).toContainText("Dana");
  await expect.poll(heard).toBe(1);

  await section.getByRole("button", { name: "Undo" }).click();
  await expect(section.getByText(/^Reported by/)).toHaveCount(0);
  expect(await heard()).toBe(0);
});
