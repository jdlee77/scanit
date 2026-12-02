// Fields set up in Settings: none to start with; added with a type, moved, renamed and removed;
// how each works (scanning, Required, Unique) on its own page; Pick lists and Choices; every type
// on the Item form and in the Export; and the Settings file.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createKit, exportWorkbook, sheetRows, start, field, SERIAL } from "./helpers.js";

const fieldNames = page => page.locator(".field-head .name");
const box = (page, name) => page.getByRole("textbox", { name, exact: true });
const choices = (page, name) => page.getByRole("group", { name: `${name} choices` }).getByRole("button");

async function openSettings(page) {
  await page.goto("/#settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
}

/** Add a Field of this type in Settings; its own page opens. */
async function addField(page, name, type = "Text") {
  await openSettings(page);
  await page.getByLabel("New Field").fill(name);
  await page.getByLabel("Type", { exact: true }).selectOption({ label: type });
  await page.getByRole("button", { name: "Add Field" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function newKit(page, name) {
  await page.goto("/#");
  await createKit(page, name);
}

/** Type an Item in, filling these boxes, and save. */
async function typeItem(page, values, button = "Save") {
  if (await page.getByRole("button", { name: "Type an Item" }).isVisible()) await page.getByRole("button", { name: "Type an Item" }).click();
  for (const [name, value] of Object.entries(values)) await box(page, name).fill(value);
  await page.getByRole("button", { name: button, exact: true }).click();
}

test("a new install has no Fields: Settings says to add some, and a Kit points there", async ({ page }) => {
  await start(page, []);
  await openSettings(page);
  await expect(page.getByText("No Fields yet.")).toBeVisible();
  await newKit(page, "Radio Cache 3");
  await expect(page.getByRole("button", { name: "Scan", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Type an Item" })).toHaveCount(0);
  await page.getByRole("link", { name: "Open Settings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();

  // With a Field that isn't in the scan sequence, there's typing but no Scan.
  await addField(page, "Asset Tag");
  await newKit(page, "Spares");
  await expect(page.getByRole("button", { name: "Type an Item" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Scan", exact: true })).toHaveCount(0);
});

test("set up Fields in Settings: type, how each works, and order; the Item form and lists follow", async ({ page }) => {
  await start(page, []);
  await addField(page, "Serial");
  await page.getByLabel("In the scan sequence: read when you tap Scan").check();
  await expect(page.getByRole("status")).toContainText("Serial: In the scan sequence");
  await page.getByLabel("Required: every Item must have one").check();
  await page.getByLabel("Unique: never the same twice in a Kit").check();
  await expect(page.locator(".meta")).toHaveText("Text · In the scan sequence · Required · Unique");
  // A Date can't be scanned, Unique or name its codes; a Yes/No can't be Required.
  await addField(page, "Bought", "Date");
  await expect(page.getByRole("group", { name: "Scanning" })).toHaveCount(0);
  await expect(page.getByLabel(/^Unique/)).toHaveCount(0);
  await addField(page, "Charged", "Yes/No");
  await expect(page.getByLabel(/^Required/)).toHaveCount(0);
  await addField(page, "Make");

  await openSettings(page);
  await expect(fieldNames(page)).toHaveText(["Serial", "Bought", "Charged", "Make"]);
  await expect(page.locator(".field-summary").first()).toHaveText("Text · In the scan sequence · Required · Unique");
  await page.getByRole("button", { name: "Move Make up" }).click();
  await page.getByRole("button", { name: "Move Make up" }).click();
  await expect(fieldNames(page)).toHaveText(["Serial", "Make", "Bought", "Charged"]);

  await newKit(page, "Radios");
  await page.getByRole("button", { name: "Type an Item" }).click();
  await expect(page.locator(".field-input label")).toHaveText(["Serial", "Make", "Bought", "Charged"]);
  // Required: Serial left blank isn't saved.
  await box(page, "Make").fill("Motorola");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Serial is required");
  await box(page, "Serial").fill("SN-1");
  await page.getByRole("button", { name: "Today" }).click();
  await page.getByLabel("Charged").check();
  await page.getByRole("button", { name: "Save & type next" }).click();
  // The next Item keeps Make, Bought and Charged (not Serial, which is Unique and in the scan sequence).
  await expect(box(page, "Serial")).toHaveValue("");
  await expect(box(page, "Make")).toHaveValue("Motorola");
  await box(page, "Serial").fill("SN-1");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("SN-1 is already in this Kit");
  await box(page, "Serial").fill("SN-2");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  // Lists show the first Field large and the second beside it.
  await expect(page.locator(".items .item-title")).toHaveText(["SN-1", "SN-2"]);
  await expect(page.locator(".items .item-detail")).toHaveText(["Motorola", "Motorola"]);

  const rows = sheetRows((await exportWorkbook(page)).getWorksheet("Radios"));
  expect(rows[0]).toEqual(["Serial", "Make", "Bought", "Charged", "Scanned at"]);
  expect(rows[1].slice(0, 4)).toEqual(["SN-1", "Motorola", expect.any(Date), "Yes"]);
  expect(rows[2].slice(0, 4)).toEqual(["SN-2", "Motorola", expect.any(Date), "Yes"]); // carried over from SN-1
});

test("Number, Choice and Long text Fields; Choices are set up on the Field's page, and renaming one renames it on Items", async ({ page }) => {
  await start(page, [SERIAL, field("Count", { type: "number" }), field("Condition", { type: "choice", choices: ["Good"] }), field("Notes", { type: "longtext" })]);
  await page.goto("/#settings");
  await page.getByRole("link", { name: "Condition" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Condition" })).toBeVisible();
  await page.getByLabel("New Choice").fill("Broken");
  await page.getByRole("button", { name: "Add Choice" }).click();
  await expect(page.locator(".pick")).toHaveText(["Good", "Broken"]);

  await newKit(page, "Spares");
  await page.getByRole("button", { name: "Type an Item" }).click();
  await box(page, "Serial").fill("SN-1");
  await box(page, "Count").fill("twelve");
  await page.getByLabel("Condition").selectOption("Broken");
  await box(page, "Notes").fill("Cracked screen\nNo battery");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Count must be a number");
  await box(page, "Count").fill("1,200");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".items .item-detail")).toHaveText(["1200"]);

  await page.goto("/#settings");
  await page.getByRole("link", { name: "Condition" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Condition" })).toBeVisible();
  page.once("dialog", dialog => dialog.accept("Damaged"));
  await page.getByRole("button", { name: "Rename the Choice Broken" }).click();
  await expect(page.locator(".pick")).toHaveText(["Good", "Damaged"]);

  const rows = sheetRows((await exportWorkbook(page)).getWorksheet("Spares"));
  expect(rows[1].slice(0, 4)).toEqual(["SN-1", 1200, "Damaged", "Cracked screen\nNo battery"]);
});

test("a Field's type changes only when its values fit; renaming, Pick lists and removing are on its page", async ({ page }) => {
  await start(page, [SERIAL, field("Make")]);
  await newKit(page, "Radios");
  await typeItem(page, { Serial: "SN-1", Make: "Motorlla" });
  await expect(page.locator(".items .item-title")).toHaveText(["SN-1"]);

  await page.goto("/#settings");
  await page.getByRole("link", { name: "Make" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Make" })).toBeVisible();
  await page.getByLabel("Type", { exact: true }).selectOption({ label: "Number" });
  await expect(page.getByRole("alert")).toContainText("1 saved value in Radios isn't a Number, so Make stays Text");
  await expect(page.getByLabel("Type", { exact: true })).toHaveValue("text");

  // Fix the typo in the Pick list: saved Items keep what they had.
  await expect(page.getByRole("heading", { name: "Pick list (1 value)" })).toBeVisible();
  page.once("dialog", dialog => dialog.accept("Motorola"));
  await page.getByRole("button", { name: "Rename Motorlla in Make" }).click();
  await expect(page.locator(".pick")).toHaveText(["Motorola"]);
  await page.getByLabel("Name", { exact: true }).fill("Manufacturer");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Manufacturer" })).toBeVisible();

  let book = await exportWorkbook(page);
  expect(sheetRows(book.getWorksheet("Radios"))[0]).toEqual(["Serial", "Manufacturer", "Scanned at"]);
  expect(sheetRows(book.getWorksheet("Radios"))[1][1]).toBe("Motorlla");
  await expect(page.locator(".kits li").filter({ hasText: "Radios" })).toContainText("Exported");

  // Removing asks first, saying how many saved values go.
  await page.goto("/#settings");
  await page.getByRole("link", { name: "Manufacturer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Manufacturer" })).toBeVisible();
  let question = "";
  page.once("dialog", dialog => { question = dialog.message(); dialog.dismiss(); });
  await page.getByRole("button", { name: "Remove this Field" }).click();
  expect(question).toContain("This deletes 1 saved value");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Remove this Field" }).click();
  await expect(page.getByRole("status")).toContainText("Removed the Field Manufacturer.");
  await expect(fieldNames(page)).toHaveText(["Serial"]);
  await page.goto("/#");
  await expect(page.locator(".kits li").filter({ hasText: "Radios" })).toContainText("Changed since export");
  book = await exportWorkbook(page);
  expect(sheetRows(book.getWorksheet("Radios"))).toEqual([["Serial", "Scanned at"], ["SN-1", expect.any(Date)]]);
});

test("a blank or repeated Field name is refused", async ({ page }) => {
  await start(page, [field("Make")]);
  await openSettings(page);
  await page.getByLabel("New Field").fill("make");
  await page.getByRole("button", { name: "Add Field" }).click();
  await expect(page.getByRole("alert")).toContainText("already a Field called make");
  await page.getByLabel("New Field").fill("  ");
  await page.getByRole("button", { name: "Add Field" }).click();
  await expect(page.getByRole("alert")).toContainText("Give the Field a name first");
  await expect(fieldNames(page)).toHaveText(["Make"]);
});

test("a Settings file carries the Fields' types and options to another device", async ({ page, browser }) => {
  await start(page, [SERIAL, field("Make"), field("Condition", { type: "choice", choices: ["Good", "Broken"] })]);
  await newKit(page, "Radio Cache 3");
  await typeItem(page, { Serial: "SN-1", Make: "Motorola" });

  await openSettings(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save Settings file" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^scanit-settings-\d{4}-\d\d-\d\d\.json$/);
  const file = await download.path();
  const text = readFileSync(file, "utf8");
  expect(JSON.parse(text).fields).toEqual([SERIAL, field("Make", { picks: ["Motorola"] }), field("Condition", { type: "choice", choices: ["Good", "Broken"] })]);
  expect(text).not.toContain("Radio Cache 3");
  expect(text).not.toContain("SN-1");

  // The other device: a Field of its own, then the file.
  const other = await (await browser.newContext({ ...test.info().project.use })).newPage();
  await start(other, [field("Notes", { type: "longtext" })]);
  await openSettings(other);
  await other.getByLabel("Load Settings file").setInputFiles(file);
  await expect(other.getByRole("status")).toContainText("added 3 Fields and 3 Pick list values or Choices");
  await expect(fieldNames(other)).toHaveText(["Notes", "Serial", "Make", "Condition"]);
  await expect(other.locator(".field-summary")).toHaveText(["Long text", "Text · In the scan sequence · Required · Unique", "Text", "Choice"]);
  await other.goto("/#");
  await expect(other.getByText("No Kits yet")).toBeVisible();
  await createKit(other, "Spares");
  await other.getByRole("button", { name: "Type an Item" }).click();
  await expect(choices(other, "Make")).toHaveText(["Motorola"]);

  // Something that isn't a Settings file is turned away.
  await openSettings(other);
  await other.getByLabel("Load Settings file").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(other.getByRole("alert")).toContainText("isn't a scanit Settings file");
});
