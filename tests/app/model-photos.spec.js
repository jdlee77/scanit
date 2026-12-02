// Scanning the Model first (named once per Kit), scanning into a Scannable Field, and Photos of
// Items and Kits, on screen and in the Export and Dataset file. The camera is Chromium's fake one;
// codes are read from pictures through "Take a photo".
import { test, expect } from "@playwright/test";
import { FAKE_CAMERA_ARGS, codePicture, createKit, serialBox, downloadExport, openWorkbook, sheetRows } from "./helpers.js";

test.use({ launchOptions: { args: FAKE_CAMERA_ARGS } });

const MODEL = { file: "Code39-CS9921847.png", text: "CS9921847" };
const SERIALS = [{ file: "Code128-K9P2207731.png", text: "K9P2207731" }, { file: "Code128-S-N-20B4471X.png", text: "S/N 20B4471X" }];
const PICTURE = codePicture("QRCode-Make-Motorola-Model-APX-6000-Serial-475C.png"); // any picture will do as a Photo
const modelBox = page => page.getByRole("textbox", { name: "Model", exact: true });
const readCode = (page, code) => page.getByLabel("Take a photo").setInputFiles(codePicture(code.file));

async function addField(page, name, { scannable = false } = {}) {
  await page.goto("/#settings");
  await page.getByLabel("New Field").fill(name);
  await page.getByRole("button", { name: "Add Field" }).click();
  await expect(page.locator(".field-head .name").filter({ hasText: name })).toHaveCount(1);
  if (scannable) {
    await page.getByLabel(`Scannable: ${name} has a barcode or QR code to scan`).check();
    await expect(page.getByRole("status")).toContainText(`${name} is Scannable`);
  }
}

test("the Model is scanned first, named once per Kit, and a known Model fills in the Fields", async ({ page }) => {
  await addField(page, "Make");
  await page.goto("/");
  await createKit(page, "Radio Cache 3");
  await page.getByRole("button", { name: "Scan", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Scan the Model" })).toBeVisible();

  // A Model code this Kit hasn't seen: name it.
  await readCode(page, MODEL);
  await expect(page.getByRole("heading", { level: 1, name: "New Model" })).toBeVisible();
  await expect(page.getByText(`Scanned: ${MODEL.text}`)).toBeVisible();
  await page.getByLabel("Name for this Model").fill("XTS 5000");
  await page.getByRole("button", { name: "Use this name" }).click();

  // Then the Serial, then the form with both.
  await expect(page.getByRole("heading", { level: 1, name: "Scan the Serial" })).toBeVisible();
  await expect(page.getByText("Model: XTS 5000")).toBeVisible();
  await readCode(page, SERIALS[0]);
  await expect(modelBox(page)).toHaveValue("XTS 5000");
  await expect(serialBox(page)).toHaveValue(SERIALS[0].text);
  await page.getByRole("textbox", { name: "Make" }).fill("Motorola");
  await page.getByRole("button", { name: "Save & scan next" }).click();

  // The same Model code again: no question this time, and Make comes from the last XTS 5000.
  await readCode(page, MODEL);
  await expect(page.getByText("Model: XTS 5000")).toBeVisible();
  await readCode(page, SERIALS[1]);
  await expect(modelBox(page)).toHaveValue("XTS 5000");
  await expect(page.getByRole("textbox", { name: "Make" })).toHaveValue("Motorola");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".items .model")).toHaveText(["XTS 5000", "XTS 5000"]);

  // A typo? Rename it once in Model names: every Item with that code follows.
  await page.getByText("Model names (1)").click();
  page.once("dialog", dialog => dialog.accept("XTS-5000"));
  await page.getByRole("button", { name: "Rename the Model XTS 5000" }).click();
  await expect(page.getByRole("status")).toContainText("2 Items now show XTS-5000");
  await expect(page.locator(".items .model")).toHaveText(["XTS-5000", "XTS-5000"]);

  // Another Kit asks again, offering the name used last time; Keep code keeps the code instead.
  await page.goto("/#");
  await createKit(page, "Spares");
  await page.getByRole("button", { name: "Scan", exact: true }).click();
  await readCode(page, MODEL);
  await expect(page.getByLabel("Name for this Model")).toHaveValue("XTS-5000");
  await page.getByRole("button", { name: "Keep code" }).click();
  await expect(page.getByText(`Model: ${MODEL.text}`)).toBeVisible();

  // The Export: Model, the code it was scanned from, then the Serial.
  await page.getByRole("button", { name: "Back to Kit" }).click();
  const book = await openWorkbook(await downloadExport(page));
  expect(sheetRows(book.getWorksheet("Radio Cache 3")).map(r => r.slice(0, 4))).toEqual([
    ["Model", "Model code", "Serial", "Make"],
    ["XTS-5000", MODEL.text, SERIALS[0].text, "Motorola"],
    ["XTS-5000", MODEL.text, SERIALS[1].text, "Motorola"],
  ]);
});

test("a Scannable Field has a Scan button on the Item form; what's typed stays while it scans", async ({ page }) => {
  await addField(page, "Asset Tag", { scannable: true });
  await addField(page, "Condition");
  await page.goto("/");
  await createKit(page, "Laptops");
  await page.getByRole("button", { name: "Type a Serial" }).click();
  await expect(modelBox(page)).toBeFocused();
  await expect(page.getByRole("button", { name: "Scan Condition" })).toHaveCount(0);
  await modelBox(page).fill("Latitude 5440");
  await serialBox(page).fill("LT-1");
  await page.getByRole("textbox", { name: "Condition" }).fill("Good");

  await page.getByRole("button", { name: "Scan Asset Tag" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Scan Asset Tag" })).toBeVisible();
  await readCode(page, MODEL);
  await expect(page.getByRole("textbox", { name: "Asset Tag" })).toHaveValue(MODEL.text);
  await expect(modelBox(page)).toHaveValue("Latitude 5440");
  await expect(serialBox(page)).toHaveValue("LT-1");
  await expect(page.getByRole("textbox", { name: "Condition" })).toHaveValue("Good");

  // Back to the form without scanning changes nothing.
  await page.getByRole("button", { name: "Scan Asset Tag" }).click();
  await page.getByRole("button", { name: "Back to the form" }).click();
  await expect(page.getByRole("textbox", { name: "Asset Tag" })).toHaveValue(MODEL.text);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".items .model")).toHaveText(["Latitude 5440"]);

  // Editing a saved Item can scan too.
  await page.getByRole("link", { name: "Edit LT-1" }).click();
  await page.getByRole("button", { name: "Scan Serial" }).click();
  await readCode(page, SERIALS[0]);
  await expect(serialBox(page)).toHaveValue(SERIALS[0].text);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".items .serial")).toHaveText([SERIALS[0].text]);
});

test("Photos of Items and Kits are kept, shown, and go in the Export and Dataset file when chosen", async ({ page, browser }, testInfo) => {
  await page.goto("/");
  await createKit(page, "Radio Cache 3");

  // The Kit's own Photo, saved straight away.
  await page.getByText("Kit Photos").click();
  await page.getByRole("group", { name: "Photos of Radio Cache 3" }).getByLabel("Choose photo").setInputFiles(PICTURE);
  await expect(page.getByRole("img", { name: "Photo 1 of Radio Cache 3" })).toBeVisible();

  // Two Photos on an Item; one deleted before saving.
  await page.getByRole("button", { name: "Type a Serial" }).click();
  await serialBox(page).fill("SN-1");
  const photos = page.getByRole("group", { name: "Photos of this Item" });
  // Take photo opens the phone's camera straight away; Choose photo picks one already on the phone.
  await expect(photos.getByLabel("Take photo")).toHaveAttribute("capture", "environment");
  await expect(photos.getByLabel("Choose photo")).not.toHaveAttribute("capture");
  await photos.getByLabel("Take photo").setInputFiles(PICTURE);
  await expect(photos.getByRole("img")).toHaveCount(1);
  await photos.getByLabel("Choose photo").setInputFiles(PICTURE);
  await expect(photos.getByText("2 Photos (up to 5)")).toBeVisible();
  await photos.getByRole("button", { name: "Delete photo 2 of this Item" }).click();
  await expect(photos.getByRole("img")).toHaveCount(1);
  // Kept small: no side over 1600 pixels.
  const size = await photos.getByRole("img").first().evaluate(img => [img.naturalWidth, img.naturalHeight]);
  expect(Math.max(...size)).toBeLessThanOrEqual(1600);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".items .serial")).toHaveText(["SN-1"]);

  // Shown small in the list, full size when tapped; still there after a reload.
  await page.reload();
  const thumb = page.getByRole("img", { name: "Photo of SN-1" });
  await expect(thumb).toBeVisible();
  await thumb.click();
  await expect(page.getByRole("dialog", { name: "Photo of SN-1" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  // Export with Photos: the pictures are in the workbook. Without: none.
  await page.goto("/#export");
  await expect(page.getByLabel(/Include photos in the workbook \(2 Photos/)).toBeChecked();
  let [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export" }).click()]);
  await expect(page.getByRole("status")).toContainText("Downloaded"); // recorded, back on the Kit list
  let book = await openWorkbook(download);
  expect(book.getWorksheet("Radio Cache 3").getImages()).toHaveLength(2);
  expect(sheetRows(book.getWorksheet("Radio Cache 3"))[0][0]).toBe("Kit Photos");
  await page.goto("/#export");
  await page.getByLabel(/Include photos in the workbook/).uncheck();
  [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export" }).click()]);
  await expect(page.getByRole("status")).toContainText("Downloaded");
  book = await openWorkbook(download);
  expect(book.getWorksheet("Radio Cache 3").getImages()).toHaveLength(0);

  // A Dataset file with Photos brings them to another device.
  await page.goto("/#settings");
  await expect(page.getByLabel(/Include photos in the dataset file/)).toBeChecked();
  [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save dataset file" }).click()]);
  const file = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(file);
  const other = await (await browser.newContext()).newPage();
  await other.goto("/#settings");
  await other.getByLabel("Load dataset file").setInputFiles(file);
  await expect(other.getByRole("alertdialog", { name: "Load dataset file" })).toContainText("1 Kit with 1 Item and 2 Photos");
  await other.getByRole("button", { name: "Add to mine" }).click();
  await expect(other.getByRole("status")).toContainText("Added 1 Kit");
  await other.goto("/#");
  await other.locator(".kits a").filter({ hasText: "Radio Cache 3" }).click();
  await expect(other.getByRole("img", { name: "Photo of SN-1" })).toHaveJSProperty("complete", true);
  expect(await other.getByRole("img", { name: "Photo of SN-1" }).evaluate(img => img.naturalWidth)).toBeGreaterThan(0);

  // Without Photos, the file has none.
  await page.getByLabel(/Include photos in the dataset file/).uncheck();
  [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save dataset file" }).click()]);
  const text = await (await import("node:fs/promises")).readFile(await download.path(), "utf8");
  expect(text).not.toContain("photos");
  expect(text).not.toContain("data:image");
});
