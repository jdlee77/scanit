// The Phone scanner: a phone linked to a computer by its QR code, scanning for it. Both run here as
// two windows of one browser, linked through the stand-in transport instead of PeerJS's server.
import { test, expect, devices } from "@playwright/test";
import { FAKE_CAMERA_ARGS, codePicture, createKit, serialBox, start, RADIO_FIELDS, SERIAL, field } from "./helpers.js";

test.use({ launchOptions: { args: FAKE_CAMERA_ARGS } });
const { viewport, userAgent } = devices["Desktop Chrome"];
const CODE = { file: "Code128-K9P2207731.png", text: "K9P2207731" };
const MODEL = { file: "Code39-CS9921847.png", text: "CS9921847" };

test.describe("on a computer", () => {
  test.use({ viewport, userAgent, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

  /** The computer with a Kit, and a phone linked to it from the computer's QR code. */
  async function computerAndPhone(page, context, fields = RADIO_FIELDS) {
    await context.addInitScript(() => { window.__phoneLinkTestTransport = true; });
    await start(page, fields);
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

  test("link a phone by its QR code; its scans give the computer the Model, then the Serial", async ({ page, context }) => {
    const phone = await computerAndPhone(page, context);
    await page.getByRole("link", { name: "All Kits" }).click();
    await page.locator(".kits a").filter({ hasText: "Radio Cache 3" }).click();
    await page.getByRole("button", { name: "Scan", exact: true }).click();
    await expect(page.getByRole("region", { name: "Phone scanner" })).toContainText("Scanning with your phone");
    await expect(phone.locator(".phone-bar")).toHaveText("Linked to computer · scanning the Model for Radio Cache 3");

    // The Model: a code this Kit hasn't seen, so the computer asks what to call it.
    await phone.getByLabel("Take a photo").setInputFiles(codePicture(MODEL.file));
    await expect(phone.locator(".sent")).toHaveText(`Sent ${MODEL.text} ✓`);
    await expect(page.getByRole("heading", { level: 1, name: "New Model" })).toBeVisible();
    await page.getByLabel("Name for this Model").fill("XTS 5000");
    await page.getByRole("button", { name: "Use this name" }).click();

    // Then the Serial.
    await expect(phone.locator(".phone-bar")).toHaveText("Linked to computer · scanning the Serial for Radio Cache 3");
    await phone.getByLabel("Take a photo").setInputFiles(codePicture(CODE.file));
    await expect(serialBox(page)).toHaveValue(CODE.text);
    await expect(page.getByRole("textbox", { name: "Model", exact: true })).toHaveValue("XTS 5000");
    await expect(page.getByText("Model code CS9921847")).toBeVisible();
    await expect(page.getByText("Serial read from a Code 128")).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("listitem").filter({ hasText: CODE.text })).toContainText("XTS 5000");

    // Back on the Kit, not scanning: the phone offers the Kit's Scan button instead of its camera.
    const phoneForm = phone.getByRole("form", { name: "The computer's form" });
    await expect(phoneForm.getByRole("heading", { name: "Radio Cache 3" })).toBeVisible();
    await expect(phone.getByRole("region", { name: "Camera" })).toHaveCount(0);
  });

  test("the phone scans, fills in, adds Photos and saves each Item, seeing the computer's refusals, without touching the computer", async ({ page, context }) => {
    const phone = await computerAndPhone(page, context);
    await page.getByRole("link", { name: "All Kits" }).click();
    await page.locator(".kits a").filter({ hasText: "Radio Cache 3" }).click();
    const phoneForm = phone.getByRole("form", { name: "The computer's form" });
    await phoneForm.getByRole("button", { name: "Scan", exact: true }).click();
    await expect(phone.locator(".phone-bar")).toHaveText("Linked to computer · scanning the Model for Radio Cache 3");

    // No Model code on this one: Skip Model, under the phone's camera.
    await expect(phone.getByRole("region", { name: "Camera" })).toBeVisible();
    await phoneForm.getByRole("button", { name: "Skip Model" }).click();
    await expect(phone.locator(".phone-bar")).toHaveText("Linked to computer · scanning the Serial for Radio Cache 3");

    // A scan opens the New Item form on the phone too; a Photo taken there goes to the computer.
    await phone.getByLabel("Take a photo").setInputFiles(codePicture(CODE.file));
    await expect(phoneForm.getByRole("heading", { name: "New Item" })).toBeVisible();
    await expect(phoneForm.getByRole("textbox", { name: "Serial" })).toHaveValue(CODE.text);
    await phoneForm.getByRole("textbox", { name: "Model" }).fill("APX 900");
    // The computer offers only Choose photo; the phone, linked, can take one with its camera.
    await expect(page.getByRole("group", { name: `Photos of ${CODE.text}` }).getByText("Take photo")).toHaveCount(0);
    await expect(phoneForm.getByLabel("Take photo")).toHaveAttribute("capture", "environment");
    await phoneForm.getByLabel("Take photo").setInputFiles(codePicture(MODEL.file));
    await expect(page.getByRole("group", { name: `Photos of ${CODE.text}` }).getByRole("img")).toHaveCount(1);
    await expect(phoneForm.getByText("1 Photo (up to 5)")).toBeVisible();
    await expect(phoneForm.getByRole("textbox", { name: "Model" })).toHaveValue("APX 900"); // kept while the Photo went over
    await phoneForm.getByRole("button", { name: "Save & scan next" }).click();
    await expect(phone.locator(".sent")).toHaveText("Saved ✓");
    await expect(phone.locator(".phone-bar")).toHaveText("Linked to computer · scanning the Model for Radio Cache 3");
    // The computer lists what's been scanned, newest first, the last one marked, with its Photo.
    const list = page.getByRole("region", { name: "Items in Radio Cache 3" });
    await expect(list.getByRole("heading")).toHaveText("Radio Cache 3 · 1 Item");
    await expect(list.locator("li.latest")).toContainText(CODE.text);
    await expect(list.locator("li.latest")).toContainText("APX 900");
    await expect(list.getByRole("img", { name: "Photo of APX 900" })).toBeVisible(); // named by its first value, the Model

    // The same Serial again: the computer's refusal shows on the phone, with what was typed kept.
    await phoneForm.getByRole("button", { name: "Skip Model" }).click();
    await phone.getByLabel("Take a photo").setInputFiles(codePicture(CODE.file));
    await expect(phoneForm.getByRole("textbox", { name: "Serial" })).toHaveValue(CODE.text);
    await phoneForm.getByRole("button", { name: "Save & scan next" }).click();
    await expect(phoneForm.getByRole("alert")).toContainText("is already in this Kit");
    await phoneForm.getByRole("textbox", { name: "Serial" }).fill("K9P2207732");
    await phoneForm.getByRole("button", { name: "Save & scan next" }).click();
    await expect(phone.locator(".sent")).toHaveText("Saved ✓");
    await expect(list.locator(".item-title")).toHaveText(["K9P2207732", "APX 900"]);
    await expect(list.locator("li.latest")).toContainText("K9P2207732");

    await page.getByRole("button", { name: "Back to Kit" }).click();
    await expect(page.locator(".items .item-title")).toHaveText(["APX 900", "K9P2207732"]);
  });

  test("the phone shows each kind of Field: a date with its own Today button, a tick box and a Choice list", async ({ page, context }) => {
    const phone = await computerAndPhone(page, context, [SERIAL, field("Bought", { type: "date" }), field("Charged", { type: "yesno" }),
      field("Condition", { type: "choice", choices: ["Good", "Broken"] })]);
    await page.getByRole("link", { name: "All Kits" }).click();
    await page.locator(".kits a").filter({ hasText: "Radio Cache 3" }).click();
    const phoneForm = phone.getByRole("form", { name: "The computer's form" });
    await phoneForm.getByRole("button", { name: "Type an Item" }).click();
    await phoneForm.getByRole("textbox", { name: "Serial" }).fill("SN-1");
    await phoneForm.getByRole("button", { name: "Today" }).click();
    await expect(phoneForm.getByLabel("Bought")).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
    await phoneForm.getByLabel("Charged").check();
    await phoneForm.getByLabel("Condition").selectOption("Broken");
    await phoneForm.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".items .item-title")).toHaveText(["SN-1"]);
    await page.getByRole("link", { name: "Edit SN-1" }).click();
    await expect(page.getByLabel("Bought")).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
    await expect(page.getByLabel("Charged")).toBeChecked();
    await expect(page.getByLabel("Condition")).toHaveValue("Broken");
  });

  test("unlinking from the computer tells the phone, and the computer goes back to its own camera", async ({ page, context }) => {
    const phone = await computerAndPhone(page, context);
    await page.getByRole("link", { name: "All Kits" }).click();
    await page.locator(".kits a").filter({ hasText: "Radio Cache 3" }).click();
    await page.getByRole("button", { name: "Scan", exact: true }).click();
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
    await start(page);
    await expect(page.getByRole("link", { name: "Phone scanner" })).toHaveCount(0);
    await createKit(page, "Spares");
    await page.getByRole("button", { name: "Scan", exact: true }).click();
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
