// The dataset file: save everything on one device, then add it to, or replace, another's Kits.
import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { createKit, serialBox } from "./helpers.js";

/** Record a Kit with two Items and a Make Field on this page, then save a dataset file from Settings. */
async function saveDataset(page, testInfo) {
  await page.goto("/#settings");
  await page.getByLabel("New Field").fill("Make");
  await page.getByRole("button", { name: "Add Field" }).click();
  await page.goto("/#");
  await createKit(page, "Radio Cache 3");
  for (const [serial, make] of [["K9P2207731", "Motorola"], ["K9P2207732", "Kenwood"]]) {
    await page.getByRole("button", { name: /Type a Serial|Save & type next/ }).first().click();
    await serialBox(page).fill(serial);
    await page.getByRole("textbox", { name: "Make" }).fill(make);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Radio Cache 3" })).toBeVisible();
  }
  await page.goto("/#settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save dataset file" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^scanit-dataset-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(page.getByRole("status")).toContainText(`Saved ${download.suggestedFilename()}`);
  const path = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  return path;
}

test("a dataset file saved on one device is added to another's Kits, keeping theirs", async ({ page, browser }, testInfo) => {
  const file = await saveDataset(page, testInfo);
  const text = readFileSync(file, "utf8");
  expect(text).not.toContain("\n"); // compact
  expect(JSON.parse(text)).toMatchObject({ app: "scanit", kind: "dataset" });

  const other = await (await browser.newContext()).newPage();
  await other.goto("/");
  await createKit(other, "Radio Cache 3");
  await other.goto("/#settings");
  await other.getByLabel("Load dataset file").setInputFiles(file);
  const ask = other.getByRole("alertdialog", { name: "Load dataset file" });
  await expect(ask).toContainText("This file has 1 Kit with 2 Items");
  await ask.getByRole("button", { name: "Add to mine" }).click();
  await expect(other.getByRole("status")).toContainText("Added 1 Kit with 2 Items from the dataset file.");
  await other.goto("/#");
  await expect(other.locator(".kits .name")).toHaveText(["Radio Cache 3", "Radio Cache 3 (imported)"]);
  await other.locator(".kits a").filter({ hasText: "(imported)" }).click();
  await expect(other.locator(".items .serial")).toHaveText(["K9P2207731", "K9P2207732"]);
  await other.locator(".items a").first().click();
  await expect(other.getByRole("textbox", { name: "Make" })).toHaveValue("Motorola"); // the Field came too
});

test("Replace mine asks first, naming what's lost, then puts the file's Kits in place of these", async ({ page, browser }, testInfo) => {
  const file = await saveDataset(page, testInfo);
  const other = await (await browser.newContext()).newPage();
  await other.goto("/");
  await createKit(other, "Old Kit");
  await other.goto("/#settings");
  await other.getByLabel("Load dataset file").setInputFiles(file);
  await other.getByRole("alertdialog", { name: "Load dataset file" }).getByRole("button", { name: "Replace mine" }).click();
  const sure = other.getByRole("alertdialog", { name: "Replace your Kits?" });
  await expect(sure).toContainText("This deletes your 1 Kit (0 Items) from this device");
  await expect(sure).toContainText("1 Kit hasn't been exported");
  await sure.getByRole("button", { name: "Keep mine" }).click();
  await other.goto("/#");
  await expect(other.locator(".kits .name")).toHaveText(["Old Kit"]);

  await other.goto("/#settings");
  await other.getByLabel("Load dataset file").setInputFiles(file);
  await other.getByRole("button", { name: "Replace mine" }).click();
  await other.getByRole("button", { name: "Yes, replace mine" }).click();
  await expect(other.getByRole("status")).toContainText("Replaced with the dataset file: 1 Kit.");
  await other.goto("/#");
  await expect(other.locator(".kits .name")).toHaveText(["Radio Cache 3"]);
  await other.reload();
  await expect(other.locator(".kits .name")).toHaveText(["Radio Cache 3"]); // saved, not just shown
});

test("the Export screen saves a dataset file too, and a file that isn't one is turned away", async ({ page }, testInfo) => {
  await page.goto("/");
  await createKit(page, "Kit A");
  await page.goto("/#export");
  await expect(page.getByRole("heading", { name: "Dataset file" })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save dataset file" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^scanit-dataset-/);

  const wrong = testInfo.outputPath("settings.json");
  writeFileSync(wrong, JSON.stringify({ app: "scanit", kind: "settings", fields: [] }));
  await page.goto("/#settings");
  await page.getByLabel("Load dataset file").setInputFiles(wrong);
  await expect(page.getByRole("alert")).toContainText("That isn't a scanit dataset file.");
});
