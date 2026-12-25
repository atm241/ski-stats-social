import { expect, test } from "@playwright/test";
import { FEATURES } from "../src/lib/features";
import { signIn } from "./helpers";

test("hidden features show nowhere, and come back when switched on", async ({ page }) => {
  await signIn(page, "Dana");
  const seen = async (feature: keyof typeof FEATURES, what: ReturnType<typeof page.locator>) => expect(what, feature).toHaveCount(FEATURES[feature] ? 1 : 0);

  await page.goto("/settings?section=account");
  await expect(page.getByText("Export your data")).toBeVisible();
  await seen("passes", page.locator('footer a[href="/pricing"]'));
  expect((await page.request.get("/pricing")).status()).toBe(FEATURES.passes ? 200 : 404);

  await page.goto("/u/dana");
  await page.locator('a[href^="/days/"]').first().click();
  await expect(page.getByText("Where the day went")).toBeVisible();
  await seen("keepsakes", page.getByRole("button", { name: /keepsake/i }));

  await page.goto("/mountains/park-city");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Park City/);
  await seen("fieldNotes", page.getByRole("button", { name: "Snow report" }).or(page.getByRole("button", { name: "Add report" })));
  await seen("liftQueues", page.getByText("Lift queues", { exact: true }));
});
