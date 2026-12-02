// The frame around the screens: a band across the top on a phone, a sidebar on a computer.
import { test, expect, devices } from "@playwright/test";
import { createKit, start, serialBox } from "./helpers.js";

test("on a phone, a band shows the app's name, or the back link, and the screen's links", async ({ page }) => {
  await page.goto("/");
  const band = page.getByRole("banner");
  await expect(band.getByRole("link", { name: "scanit" })).toBeVisible();
  await expect(band.getByRole("link", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Places" })).toBeHidden();
  await createKit(page, "Radio Cache 3");
  await expect(band.getByRole("link", { name: "All Kits" })).toBeVisible();
  await band.getByRole("link", { name: "Edit Kit" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit Kit" })).toBeVisible();
});

test.describe("on a computer", () => {
  const { viewport, userAgent } = devices["Desktop Chrome"];
  test.use({ viewport, userAgent, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

  test("a sidebar lists every Kit with its count, marks the open one, and has the app's places", async ({ page }) => {
    await start(page);
    const side = page.getByRole("complementary", { name: "Places" });
    await expect(side.getByText("None yet")).toBeVisible();
    await expect(page.getByRole("banner")).toBeHidden();
    await createKit(page, "Radio Cache 3");
    await page.getByRole("button", { name: "Type an Item" }).click();
    await serialBox(page).fill("K9P2207731");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const kit = side.getByRole("link", { name: "Radio Cache 3 1" });
    await expect(kit).toHaveAttribute("aria-current", "page");
    for (const place of ["Phone scanner", "Export", "Help", "Settings"]) await expect(side.getByRole("link", { name: place })).toBeVisible();
    await side.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expect(side.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
    await expect(kit).not.toHaveAttribute("aria-current", "page");
  });
});
