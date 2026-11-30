// The Phone scanner: a phone linked to a computer by its QR code, scanning for it. Both run here as
// two windows of one browser, linked through the stand-in transport instead of PeerJS's server.
import { test, expect, devices } from "@playwright/test";
import { FAKE_CAMERA_ARGS, codePicture, createKit, serialBox } from "./helpers.js";

test.use({ launchOptions: { args: FAKE_CAMERA_ARGS } });
const { viewport, userAgent } = devices["Desktop Chrome"];
const CODE = { file: "Code128-K9P2207731.png", text: "K9P2207731" };

test.describe("on a computer", () => {
  test.use({ viewport, userAgent, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

  /** The computer with a Kit, and a phone linked to it from the computer's QR code. */
  async function computerAndPhone(page, context) {
    await context.addInitScript(() => { window.__phoneLinkTestTransport = true; });
    await page.goto("/");
    await createKit(page, "Radio Cache 3");
    await page.getByRole("link", { name: "All Kits" }).click();
    await page.getByRole("link", { name: "Phone scanner" }).click();
    const qr = page.getByRole("img", { name: "Linking code for your phone" });
    await expect(qr.locator("svg")).toBeVisible();
    const link = await qr.getAttribute("data-link");
    const phone = await context.newPage();
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.goto(link);
    await expect(phone.locator(".phone-bar")).toContainText("Linked to computer · Open a Kit on the computer and tap Scan.");
    await expect(page.getByText("Phone scanner linked.")).toBeVisible();
    return phone;
  }

  test("link a phone by its QR code; its scans open the computer's Item form", async ({ page, context }) => {
    const phone = await computerAndPhone(page, context);
    await page.getByRole("link", { name: "All Kits" }).click();
    await page.locator(".kits a").filter({ hasText: "Radio Cache 3" }).click();
    await page.getByRole("button", { name: "Scan" }).click();
    await expect(page.getByRole("region", { name: "Phone scanner" })).toContainText("Scanning with your phone");
    await expect(phone.locator(".phone-bar")).toHaveText("Linked to computer · scanning into Radio Cache 3");

    await phone.getByLabel("Take a photo").setInputFiles(codePicture(CODE.file));
    await expect(phone.locator(".sent")).toHaveText(`Sent ${CODE.text} ✓`);
    await expect(serialBox(page)).toHaveValue(CODE.text);
    await expect(page.getByText("Read from a Code 128")).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("listitem").filter({ hasText: CODE.text })).toBeVisible();

    // Back on the Kit, not scanning: the phone offers the Kit's Scan button instead of its camera.
    const phoneForm = phone.getByRole("form", { name: "The computer's form" });
    await expect(phoneForm.getByRole("heading", { name: "Radio Cache 3" })).toBeVisible();
    await expect(phone.getByRole("region", { name: "Camera" })).toHaveCount(0);
  });

  test("the phone fills in and saves each Item, seeing the computer's refusals, without touching the computer", async ({ page, context }) => {
    const phone = await computerAndPhone(page, context);
    await page.getByRole("link", { name: "All Kits" }).click();
    await page.locator(".kits a").filter({ hasText: "Radio Cache 3" }).click();
    const phoneForm = phone.getByRole("form", { name: "The computer's form" });
    await phoneForm.getByRole("button", { name: "Scan" }).click();
    await expect(phone.locator(".phone-bar")).toHaveText("Linked to computer · scanning into Radio Cache 3");

    // A scan opens the New Item form on the phone too; saved from there, the phone scans the next.
    await phone.getByLabel("Take a photo").setInputFiles(codePicture(CODE.file));
    await expect(phoneForm.getByRole("heading", { name: "New Item" })).toBeVisible();
    await expect(phoneForm.getByRole("textbox", { name: "Serial" })).toHaveValue(CODE.text);
    await phoneForm.getByRole("button", { name: "Save & scan next" }).click();
    await expect(phone.locator(".sent")).toHaveText("Saved ✓");
    await expect(phone.locator(".phone-bar")).toHaveText("Linked to computer · scanning into Radio Cache 3");
    // The computer lists what's been scanned, newest first, the last one marked.
    const list = page.getByRole("region", { name: "Items in Radio Cache 3" });
    await expect(list.getByRole("heading")).toHaveText("Radio Cache 3 · 1 Item");
    await expect(list.locator("li.latest")).toContainText(CODE.text);

    // The same Serial again: the computer's refusal shows on the phone, with what was typed kept.
    await phone.getByLabel("Take a photo").setInputFiles(codePicture(CODE.file));
    await expect(phoneForm.getByRole("textbox", { name: "Serial" })).toHaveValue(CODE.text);
    await phoneForm.getByRole("button", { name: "Save & scan next" }).click();
    await expect(phoneForm.getByRole("alert")).toContainText("is already in this Kit");
    await phoneForm.getByRole("textbox", { name: "Serial" }).fill("K9P2207732");
    await phoneForm.getByRole("button", { name: "Save & scan next" }).click();
    await expect(phone.locator(".sent")).toHaveText("Saved ✓");
    await expect(list.locator(".serial")).toHaveText(["K9P2207732", CODE.text]);
    await expect(list.locator("li.latest")).toContainText("K9P2207732");

    await page.getByRole("button", { name: "Back to Kit" }).click();
    await expect(page.locator(".items .serial")).toHaveText([CODE.text, "K9P2207732"]);
  });

  test("unlinking from the computer tells the phone, and the computer goes back to its own camera", async ({ page, context }) => {
    const phone = await computerAndPhone(page, context);
    await page.getByRole("link", { name: "All Kits" }).click();
    await page.locator(".kits a").filter({ hasText: "Radio Cache 3" }).click();
    await page.getByRole("button", { name: "Scan" }).click();
    await page.getByRole("button", { name: "Use this computer's camera instead" }).click();
    await expect(page.getByRole("status")).toContainText("using this computer's camera");
    await expect(page.getByRole("region", { name: "Camera" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Use my phone" })).toBeVisible();
    await expect(phone.getByRole("alert")).toContainText("The computer unlinked this phone.");
  });

  test("Stop on the phone unlinks it; the computer offers to link again", async ({ page, context }) => {
    const phone = await computerAndPhone(page, context);
    await phone.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByRole("alert")).toContainText("Phone scanner disconnected. The phone unlinked.");
    await page.getByRole("button", { name: "Link again" }).click();
    await expect(page.getByRole("img", { name: "Linking code for your phone" })).toBeVisible();
  });
});

test.describe("on a phone", () => {
  test("the Phone scanner is only in Settings; a phone can link by typing the code", async ({ page, context }) => {
    await context.addInitScript(() => { window.__phoneLinkTestTransport = true; });
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Phone scanner" })).toHaveCount(0);
    await createKit(page, "Spares");
    await page.getByRole("button", { name: "Scan" }).click();
    await expect(page.getByRole("link", { name: "Use my phone" })).toHaveCount(0);

    // This phone (or tablet) shows a code; a second phone types it in.
    await page.goto("/#settings");
    await expect(page.getByRole("heading", { level: 2, name: "Phone scanner" })).toBeVisible();
    await page.getByRole("link", { name: "Show a linking code" }).click();
    const code = await page.locator(".link-code strong").textContent();
    const phone = await context.newPage();
    await phone.goto("/#settings");
    await phone.getByRole("link", { name: "Scan a computer's code" }).click();
    await phone.getByLabel("Or type the code shown under it").fill(code);
    await phone.getByRole("button", { name: "Link" }).click();
    await expect(phone.locator(".phone-bar")).toContainText("Linked to computer");
    await expect(page.getByText("Phone scanner linked.")).toBeVisible();
  });
});
