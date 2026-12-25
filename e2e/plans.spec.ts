import { expect, test } from "@playwright/test";
import { signIn, watchErrors } from "./helpers";

test("marking a day shows it to a friend, who can join, and it can be taken back", async ({ page, browser }) => {
  const errors = watchErrors(page);
  await signIn(page, "Dana");
  await page.goto("/plans?mountain=taos");
  await expect(page.getByRole("combobox", { name: "Mountain" })).toHaveValue("taos");
  await page.getByRole("combobox", { name: "Day" }).selectOption({ index: 5 });
  await page.getByRole("button", { name: "I’m going" }).click();
  await expect(page.getByRole("button", { name: /^Not going to Taos/ })).toBeVisible();

  const other = await browser.newPage();
  await signIn(other, "Priya");
  await expect(other.getByRole("link", { name: "Who's skiing", exact: true })).toBeVisible(); // above the feed
  await other.goto("/plans");
  const row = other.getByRole("listitem").filter({ hasText: "Taos" });
  await expect(row).toContainText("Dana");
  await row.getByRole("button", { name: /^Join at Taos/ }).click();
  await expect(row).toContainText("You and Dana");
  await row.getByRole("button", { name: /^Not going/ }).click();
  await expect(row).not.toContainText("You");
  await other.close();

  await page.getByRole("button", { name: /^Not going to Taos/ }).click();
  await expect(page.getByRole("button", { name: /^Not going to Taos/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});
