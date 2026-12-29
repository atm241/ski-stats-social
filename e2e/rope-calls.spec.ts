import { expect, test } from "@playwright/test";
import { signIn, watchErrors } from "./helpers";

test("someone watches a run we can't follow, then stops", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/mountains");
  await page.getByRole("link", { name: "Rope drops" }).click();
  await expect(page.getByRole("heading", { name: "How the calls have done" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Watch a run" })).toHaveCount(0);

  await signIn(page, "Dana");
  await page.goto("/mountains/rope-drops");
  await page.getByRole("button", { name: "Watch a run" }).click();
  await page.getByLabel("Mountain", { exact: true }).selectOption("deer-valley");
  await page.getByLabel("Run", { exact: true }).fill("Daly Chute 99");
  await page.getByRole("button", { name: "Watch", exact: true }).click();
  await expect(page.locator("form [role=alert]")).toContainText("Pick a run from the list");
  await page.getByLabel("Run", { exact: true }).fill("Daly Chute 5");
  await page.getByRole("button", { name: "Watch", exact: true }).click();
  const stop = page.getByRole("button", { name: "Stop watching Daly Chute 5" });
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(stop).toHaveCount(0);
  expect(errors).toEqual([]);
});
