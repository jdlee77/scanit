// App shell: draws the screens and passes every tap to the Kit record,
// then saves the record with the Store after every change.
import { KitRecord, REFUSED, NEEDS_CONFIRMING, NOT_EXPORTED, EXPORTED, CHANGED_SINCE_EXPORT, MAX_PHOTOS } from "./kit-record.js";
import { openStore } from "./store.js";
import { buildExport, encodeXlsx, exportFileName, XLSX_TYPE } from "./export-builder.js";
import { createScanner } from "./scanner.js";
import { formatName, isProductCode } from "./scan-reading.js";
import { settingsScreen } from "./settings-screen.js";
import { shareOrDownload, downloadFile, SHARED, CANCELLED, SHARE_FAILED } from "./files.js";
import { el, messageLine, plural, question } from "./dom.js";
import { startOffline, keepStoredData, UPDATING } from "./offline.js";
import { homeScreenPrompt } from "./install-prompt.js";
import { tourScreen, tourOffer, madeBy } from "./tour.js";
import { phoneScanner } from "./phone-scanner.js";
import { createFrame } from "./layout.js";
import { datasetSection, saveDatasetButton } from "./dataset-screen.js";
import { shrinkPhoto, blobToDataUrl, dataUrlToBlob, photoViewer, photoStrip, includePhotosChoice } from "./photos.js";

const main = document.querySelector("main");

let store;
let record;
let scanner;
let phones; // the Phone scanner (see phone-scanner.js)
let frame; // the band (phone) or sidebar (computer) around every screen (see layout.js)
let photos; // shows kept pictures (see photos.js)
// While adding Items to a Kit: { kitId, by: "scan" | "typing", step, draft, lastItemId }.
// step: "model" or "serial" (the camera looking for that code), or "form" (the Item form).
// draft: what the new Item holds so far (see newDraft). lastItemId: the Item saved last, marked in the scan list.
let adding = null;
// While the camera reads one value for a form (a Scannable Field, the Model or the Serial):
// { kitId, label, take(read) }.
let fieldScan = null;
// While asking what to call a Model code this Kit hasn't seen: { kitId, code, suggestion, done(name) }.
let naming = null;
// The saved Item being edited: { itemId, draft }, so a scan or Photo doesn't lose what's typed.
let editing = null;
// A notice to show on the next screen drawn after leaving this one (e.g. "Deleted the Kit ...").
let nextNotice = null;

// How the Item form differs when scanning and when typing.
const ADDING_BY = {
  scan: { saveAndNext: "Save & scan next", leave: "Back to camera", focusModel: false,
    next: kitId => startScanning(kitId), onLeave: kitId => startScanning(kitId) },
  typing: { saveAndNext: "Save & type next", leave: "Cancel", focusModel: true,
    next: kitId => startTyping(kitId), onLeave: () => { stopAdding(); render(); } },
};

start();

async function start() {
  // A new version waiting from an earlier visit takes over first; the page reloads by itself.
  if (await startOffline({ isSafeToSwitch }) === UPDATING) return;
  try {
    store = await openStore();
    record = KitRecord.fromJSON(await store.load());
    // Pictures left behind (a deleted Item or Photo, a Photo added to an Item that wasn't saved).
    store.keepOnlyPhotos(record.photoIds()).catch(error => console.error(error));
  } catch (error) {
    main.replaceChildren(el("p", { role: "alert", class: "error" },
      "scanit can't use this browser's storage, so nothing could be loaded or saved. "
      + "Try opening it in Safari or Chrome, outside a private window."));
    console.error(error);
    return;
  }
  const camera = createScanner({ onRead });
  phones = phoneScanner({
    app: "scanit", scanner: camera, deliver: handleRead, render,
    target: scanTarget,
    notReady: () => "Open a Kit on the computer and tap Scan.",
    backLink: () => el("a", { href: "#", class: "back" }, "All Kits"),
    preparePhoto: async file => blobToDataUrl((await shrinkPhoto(file)).blob),
  });
  photos = photoViewer(store);
  scanner = phones.scanner; // the camera, or a linked phone standing in for it
  frame = createFrame();
  addEventListener("hashchange", () => {
    stopAdding();
    fieldScan = naming = editing = null;
    render(nextNotice && { notice: nextNotice });
    nextNotice = null;
  });
  // Don't leave the camera running when the phone switches to another app.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && location.hash.startsWith("#phone/")) { render(); scanner.scan(); return; }
    if (!document.hidden || !cameraWanted()) return;
    scanner.stop();
    if (fieldScan) fieldScan = null; // back to the form, which keeps what's typed
    else stopAdding();
    render();
  });
  render();
}

// ---- Screens ---------------------------------------------------------------

/** Draw the screen for the current address. message: an error to show, or { notice }. */
function render(message) {
  // #kit/<kit id>, #kit/<kit id>/details, #kit/<kit id>/item/<item id>
  const [, kitId, page, itemId] = location.hash.match(/^#kit\/([^/]+)(?:\/(details|item)(?:\/([^/]+))?)?$/) ?? [];
  const kit = kitId && record.kit(decodeURIComponent(kitId));
  const item = kit && page === "item" && record.item(kit.id, decodeURIComponent(itemId ?? ""));
  const here = kitHere => kit && kitHere === kit.id;
  const tourStep = location.hash.match(/^#help(?:\/(\d+))?$/);
  const phoneScreen = phones.screenFor(location.hash, message);
  const screen = phoneScreen ? phoneScreen
    : tourStep ? tourScreen(Number(tourStep[1] ?? 1))
    : location.hash === "#settings" ? settingsScreen({ record, save, render, message, phoneSection: phones.settingsSection(),
      datasetSection: datasetSection({ record: () => record, save, render, replace: replaceRecord, pictures, keepPictures }) })
    : location.hash === "#export" ? exportScreen(message)
    : !kit ? kitListScreen(message)
    : page === "details" ? kitDetailsScreen(kit, message)
    : here(naming?.kitId) ? nameModelScreen(kit, message)
    : here(fieldScan?.kitId) ? fieldScanScreen(kit, message)
    : item ? itemEditScreen(kit, item, message)
    : adding?.kitId !== kit.id ? kitScreen(kit, message)
    : adding.step === "form" ? itemFormScreen(kit, message)
    : scanScreen(kit, message);
  main.replaceChildren(...screen);
  main.querySelector("[autofocus]")?.focus();
  phones.afterRender();
  frame.update(main, {
    appName: "scanit",
    groupsHeading: "Kits",
    groups: record.kits().map(kit => ({ href: kitLink(kit), name: kit.name, count: kit.items.length })),
    places: [
      { href: "#phone", label: phones.isLinked() ? "Phone scanner · linked" : "Phone scanner" },
      { href: "#export", label: "Export" },
      { href: "#help", label: "Help" },
      { href: "#settings", label: "Settings" },
    ],
  });
}

function kitListScreen(message) {
  const kits = record.kits();
  const nameInput = el("input", { id: "kit-name", name: "name", autocomplete: "off", enterkeyhint: "done" });
  const form = el("form", { class: "add" },
    el("label", { for: "kit-name" }, "Kit name"),
    el("div", { class: "row" }, nameInput, el("button", { type: "submit" }, "Create Kit")));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const result = record.createKit(nameInput.value, new Date().toISOString());
    if (result.outcome === REFUSED) return render(result.reason);
    if (!(await save())) return;
    // Now there's data worth keeping, ask the browser to keep it (asked in answer to a tap, as some
    // browsers want). A refusal is fine: the Export reminder still covers unsent Kits.
    keepStoredData();
    location.hash = kitLink(result.kit);
  });

  const list = kits.length
    ? el("ul", { class: "kits" }, ...kits.map(kit => el("li", {},
      el("a", { href: kitLink(kit) },
        el("span", { class: "name" }, kit.name),
        el("span", { class: "count" }, plural(kit.items.length, "Item")),
        exportStatusLine(kit)))))
    : el("p", { class: "empty" }, "No Kits yet. Create one to start recording Items.");

  // The Export is the only copy off the phone (ADR 0001), so say what still needs sending.
  const needing = record.kitsNeedingExport();
  const reminder = needing > 0 && el("p", { class: "note reminder" },
    `${plural(needing, "Kit")} not exported yet or changed since export. `
    + "The Export is the only copy that leaves this phone.");

  const exportButton = el("button", { type: "button", class: "export" }, "Export");
  exportButton.disabled = kits.length === 0;
  exportButton.addEventListener("click", () => { location.hash = "#export"; });

  return [
    el("nav", { class: "top" }, phones.topBarLink(), el("a", { href: "#help" }, "Help"), el("a", { href: "#settings" }, "Settings")),
    el("h1", {}, "Kits"), messageLine(message), tourOffer(), homeScreenPrompt({ kitCount: kits.length }),
    reminder || "", form, list, exportButton, madeBy(),
  ];
}

/** Choose the Kits to include, then hand the workbook off through Share (or download it). */
function exportScreen(message) {
  const kits = record.kits();
  const boxes = kits.map(kit => {
    const box = el("input", { type: "checkbox", id: `export-${kit.id}`, value: kit.id });
    box.checked = true;
    return box;
  });
  const exportButton = el("button", { type: "submit", class: "export" }, "Export");
  const count = el("p", { class: "small" });
  const problemSlot = el("div", { class: "problem-slot" });
  const include = includePhotosChoice(record.photoIds().length, "export-photos", "workbook");
  let sharing = false; // while the Share menu is open, another tap would make a second file
  const chosen = () => boxes.filter(b => b.checked).map(b => b.value);
  const showCount = () => {
    count.textContent = `${chosen().length} of ${plural(kits.length, "Kit")} ticked.`;
    exportButton.disabled = sharing || chosen().length === 0;
  };
  showCount();

  const form = el("form", { class: "stack-form" },
    el("ul", { class: "export-kits" }, ...kits.map((kit, i) => el("li", {},
      boxes[i],
      el("label", { for: boxes[i].id },
        el("span", { class: "name" }, kit.name), " ",
        el("span", { class: "count" }, plural(kit.items.length, "Item")),
        exportStatusLine(kit))))),
    count, include.element, exportButton, problemSlot);
  form.addEventListener("change", showCount);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (sharing) return;
    const kitIds = chosen();
    const now = new Date();
    const name = exportFileName(now);
    sharing = true;
    showCount();
    let bytes;
    try {
      bytes = encodeXlsx(buildExport(record, kitIds, { photos: include.chosen() ? await pictureBytes(record.photoIds()) : undefined }));
    } catch (error) {
      console.error(error);
      sharing = false;
      showCount();
      return render("The Photos couldn't be read, so nothing was exported. Try again, or untick Include photos.");
    }
    problemSlot.replaceChildren();
    // Build and hand off straight away: phones only open Share in answer to a tap.
    const outcome = await shareOrDownload(bytes, name, XLSX_TYPE);
    sharing = false;
    showCount();
    if (outcome === CANCELLED) return render({ notice: "Share was closed, so nothing was sent. The Kits are not marked exported." });
    if (outcome === SHARE_FAILED) {
      // Downloading needs a fresh tap: the phone may silently block one that comes later.
      return problemSlot.replaceChildren(question({
        text: "Share couldn't send the file, so nothing was sent. Download it instead? "
          + "You can then send it from your phone's Files app.",
        yes: "Download instead", no: "Cancel",
        onYes: () => { downloadFile(bytes, name, XLSX_TYPE); recordExport(kitIds, now, name, "Downloaded"); },
        onNo: () => problemSlot.replaceChildren(),
      }).element);
    }
    recordExport(kitIds, now, name, outcome === SHARED ? "Shared" : "Downloaded");
  });

  return [
    el("a", { href: "#", class: "back" }, "All Kits"),
    el("h1", {}, "Export"),
    el("p", { class: "small" }, "Tick the Kits to include. Export makes one Excel workbook and opens your phone's "
      + "Share menu, to send it by email, Teams, Drive and so on. Where Share isn't available, it downloads."),
    messageLine(message),
    kits.length ? form : el("p", { class: "empty" }, "No Kits to export yet."),
    el("h2", {}, "Dataset file"),
    el("p", { class: "small" }, "To share your Kits with someone who uses scanit, or move them to another device, "
      + "save a dataset file: every Kit, Item, Field and Pick list (and the Photos, if ticked) in one .json file. They load it in Settings."),
    ...saveDatasetButton({ record: () => record, render, pictures }),
  ];
}

function kitScreen(kit, message) {
  const scanButton = el("button", { type: "button", class: "scan" }, "Scan");
  scanButton.addEventListener("click", () => startScanning(kit.id));
  const typeButton = el("button", { type: "button", class: "secondary wide" }, "Type a Serial");
  typeButton.addEventListener("click", () => startTyping(kit.id));

  // The Kit's own Photos, saved as soon as they're added or deleted.
  const kitPhotos = photoStrip({
    photos: kit.photos ?? [], max: MAX_PHOTOS, label: kit.name, viewer: photos, keep: keepPhoto,
    onChange: async list => { if (record.setKitPhotos(kit.id, list).outcome !== REFUSED && await save()) render(); },
    onProblem: text => render(text),
  });

  const items = kit.items.length
    ? el("ol", { class: "items" }, ...kit.items.map(item => itemRow(kit, item)))
    : el("p", { class: "empty" }, "No Items yet. Scan one, or type a Serial in.");

  return [
    el("nav", { class: "top split" },
      el("a", { href: "#", class: "back" }, "All Kits"),
      el("a", { href: `${kitLink(kit)}/details` }, "Edit Kit")),
    phones.formArea(
      el("h1", {}, kit.name),
      el("p", { class: "meta" }, `Created ${formatDate(kit.createdAt)} · ${plural(kit.items.length, "Item")}`),
      kit.notes ? el("p", { class: "kit-notes" }, kit.notes) : "",
      messageLine(message),
      scanButton,
      typeButton,
      el("details", { class: "kit-photos", ...(kit.photos?.length && { open: "" }) },
        el("summary", {}, kit.photos?.length ? `Kit Photos (${kit.photos.length})` : "Kit Photos"), kitPhotos.element)),
    items,
    modelNamesSection(kit),
  ];
}

/** The Model codes this Kit has named: rename one to change it on every Item with that code. */
function modelNamesSection(kit) {
  const names = record.modelNames(kit.id);
  if (!names.length) return "";
  return el("details", { class: "model-names" },
    el("summary", {}, `Model names (${names.length})`),
    el("p", { class: "small" }, "Each Model code scanned in this Kit, and the name it shows. Renaming changes every Item in this Kit with that code."),
    el("ul", { class: "picks" }, ...names.map(({ code, name, items }) => {
      const rename = el("button", { type: "button", class: "secondary small-button", "aria-label": `Rename the Model ${name}` }, "Rename");
      rename.addEventListener("click", async () => {
        const next = prompt(`Name for the Model code ${code} (leave blank to show the code):`, name === code ? "" : name);
        if (next === null) return;
        record.nameModel(kit.id, code, next);
        if (await save()) render({ notice: `Renamed: ${plural(items, "Item")} now show ${record.modelName(kit.id, code)}.` });
      });
      return el("li", {}, el("span", { class: "pick" }, name), name !== code ? el("span", { class: "small code" }, code) : "",
        el("span", { class: "count" }, plural(items, "Item")), rename);
    })));
}

/** One Item in a list: its Serial, how it was read and when; opens the Item to edit. latest: marked as the last saved. */
function itemRow(kit, item, latest = false) {
  const [first] = item.photos ?? [];
  return el("li", { class: latest ? "latest" : "" },
    el("a", { href: itemLink(kit, item), "aria-label": `Edit ${item.serial}` },
      first ? photos.thumb(first, `Photo of ${item.serial}`, { small: true }) : "",
      el("span", { class: "serial" }, item.serial),
      item.model ? el("span", { class: "model" }, item.model) : "",
      latest ? el("span", { class: "latest-tag" }, "Latest") : "",
      el("span", { class: "when" }, item.format ? formatName(item.format) : "Typed in", " · ",
        el("time", { datetime: item.scannedAt }, formatDateTime(item.scannedAt)))));
}

/** The camera looking for the new Item's Model (first), or its Serial. */
function scanScreen(kit, message) {
  const onModel = adding.step === "model";
  const back = el("button", { type: "button", class: "secondary" }, "Back to Kit");
  back.addEventListener("click", () => { stopAdding(); render(); });
  const other = el("button", { type: "button", class: "secondary" }, onModel ? "Skip Model" : "Type the Serial");
  other.addEventListener("click", () => onModel ? goToStep("serial") : goToStep("form"));
  const model = adding.draft.model;
  return [
    phones.cameraArea(
      el("p", { class: "meta" }, `Kit: ${kit.name}`),
      el("h1", {}, onModel ? "Scan the Model" : "Scan the Serial"),
      el("p", { class: "small step-hint" }, onModel
        ? "Point the camera at the Model's barcode or QR code. No code? Skip it, and type the Model on the next screen."
        : model ? `Model: ${model}` : "No Model: you can type one on the next screen."),
      messageLine(message),
      el("div", { class: "row step-buttons" }, other, back)),
    scanner.element,
    phones.useMyPhoneButton(),
    phones.isLinked() ? scanList(kit) : "",
  ];
}

/** The camera reading one value for the form (the Model, the Serial or a Scannable Field). */
function fieldScanScreen(kit, message) {
  const back = el("button", { type: "button", class: "secondary" }, "Back to the form");
  back.addEventListener("click", () => { fieldScan = null; scanner.stop(); render(); });
  return [
    phones.cameraArea(
      el("p", { class: "meta" }, `Kit: ${kit.name}`),
      el("h1", {}, `Scan ${fieldScan.label}`),
      messageLine(message),
      el("div", { class: "row step-buttons" }, back)),
    scanner.element,
    phones.useMyPhoneButton(),
  ];
}

/** A Model code this Kit hasn't seen: give it a name its Items show, or keep the code. */
function nameModelScreen(kit, message) {
  const { code, suggestion } = naming;
  const nameBox = el("input", { id: "model-name", autocomplete: "off", enterkeyhint: "done", autofocus: "" });
  nameBox.value = suggestion;
  const useName = el("button", { type: "submit" }, "Use this name");
  const keep = el("button", { type: "button", class: "secondary" }, "Keep code");
  const form = el("form", { class: "stack-form" },
    el("label", { for: "model-name" }, "Name for this Model"), nameBox,
    el("div", { class: "buttons" }, useName, keep));
  async function answer(name) {
    const { kitId, done } = naming;
    record.nameModel(kitId, code, name);
    if (!(await save())) return;
    naming = null;
    done(record.modelName(kitId, code));
  }
  form.addEventListener("submit", event => { event.preventDefault(); answer(nameBox.value); });
  keep.addEventListener("click", () => answer(""));
  return [phones.formArea(
    el("p", { class: "meta" }, `Kit: ${kit.name}`),
    el("h1", {}, "New Model"),
    el("p", {}, "Scanned: ", el("strong", { class: "serial" }, code)),
    el("p", { class: "small" }, suggestion
      ? `Last time this code was named ${suggestion}. Use that, change it, or keep the code as it is.`
      : "Give it a name to show on its Items (such as XTS 5000), or keep the code as it is. "
        + `${kit.name} remembers your answer for every Item scanned with this code.`),
    messageLine(message),
    form,
  )];
}

/** While a phone scans for this computer: the Kit's Items, newest first, with the last one saved marked. */
function scanList(kit) {
  const items = [...kit.items].reverse();
  return el("section", { class: "scan-list", "aria-label": `Items in ${kit.name}` },
    el("h2", {}, `${kit.name} · ${plural(kit.items.length, "Item")}`),
    items.length
      ? el("ol", { class: "items" }, ...items.map(item => itemRow(kit, item, item.id === adding.lastItemId)))
      : el("p", { class: "empty" }, "Nothing scanned yet. Scan with your phone; each Item appears here."));
}

function itemFormScreen(kit, message) {
  const mode = ADDING_BY[adding.by];
  const draft = adding.draft;
  const saveAndNext = el("button", { type: "submit" }, mode.saveAndNext);
  const saveOnly = el("button", { type: "button", class: "secondary" }, "Save");
  const leave = el("button", { type: "button", class: "secondary" }, mode.leave);
  const form = itemForm({ kit, draft, focusModel: mode.focusModel, buttons: [saveAndNext, saveOnly, leave] });

  async function saveItem(thenNext, confirmed = false) {
    form.sync();
    // Keep the code format only if the Serial still comes from what was read (e.g. a trimmed prefix);
    // a Serial replaced by hand counts as typed in.
    const serial = draft.serial.trim();
    const format = serial && draft.format && draft.raw?.includes(serial) ? draft.format : undefined;
    const result = record.addItem(kit.id, serial, draft.at ?? new Date().toISOString(),
      { format, values: draft.values, confirmed, model: draft.model, modelCode: draft.modelCode, photos: draft.photos });
    if (form.stopFor(result, () => saveItem(thenNext, true))) return;
    if (!(await save())) return;
    if (adding?.draft !== draft) return; // a second quick tap left the form already
    adding.lastItemId = result.item.id;
    if (!thenNext) { stopAdding(); return render(); }
    mode.next(kit.id);
  }
  form.element.addEventListener("submit", event => { event.preventDefault(); saveItem(true); });
  saveOnly.addEventListener("click", () => saveItem(false));
  leave.addEventListener("click", () => mode.onLeave(kit.id));

  const product = isProductCode(draft.format) && el("p", { class: "note" },
    `This ${formatName(draft.format)} is probably a product code, not a serial number: every unit of a product `
    + "has the same one. If the label also has a serial number, scan or type that instead.");

  return [phones.formArea(
    el("p", { class: "meta" }, `Kit: ${kit.name}`),
    el("h1", {}, "New Item"),
    draft.format ? el("p", { class: "meta" }, `Serial ${readFrom(draft.format, true)}`) : "",
    messageLine(message),
    product || "",
    form.element,
  )];
}

/** Change or delete a saved Item. There's no moving: delete it here and scan it into the other Kit. */
function itemEditScreen(kit, item, message) {
  if (editing?.itemId !== item.id) {
    editing = { itemId: item.id, draft: { model: item.model ?? "", modelCode: item.modelCode, serial: item.serial,
      values: { ...item.values }, photos: item.photos ?? [] } };
  }
  const draft = editing.draft;
  const saveButton = el("button", { type: "submit" }, "Save changes");
  const cancel = el("a", { href: kitLink(kit), class: "button secondary" }, "Cancel");
  const form = itemForm({ kit, draft, buttons: [saveButton, cancel] });

  async function saveChanges(confirmed = false) {
    form.sync();
    const result = record.editItem(kit.id, item.id, draft.serial.trim(),
      { values: draft.values, confirmed, model: draft.model, modelCode: draft.modelCode, photos: draft.photos });
    if (form.stopFor(result, () => saveChanges(true))) return;
    if (await save()) location.hash = kitLink(kit);
  }
  form.element.addEventListener("submit", event => { event.preventDefault(); saveChanges(); });

  const deleteItem = askBeforeDeleting({
    button: "Delete Item",
    text: `This deletes ${item.serial} from ${kit.name}.`,
    yes: "Yes, delete it",
    async onYes() {
      record.deleteItem(kit.id, item.id);
      if (!(await save())) return;
      nextNotice = `Deleted ${item.serial} from ${kit.name}.`;
      location.hash = kitLink(kit);
    },
  });

  return [
    el("p", { class: "meta" }, `Kit: ${kit.name}`),
    el("h1", {}, "Edit Item"),
    el("p", { class: "meta" }, item.format ? `Serial ${readFrom(item.format, true)}` : "Serial typed in", " · ",
      el("time", { datetime: item.scannedAt }, formatDateTime(item.scannedAt))),
    messageLine(message),
    form.element,
    el("h2", {}, "Delete"),
    el("p", { class: "small" }, "To move this Item to another Kit, delete it here, then scan it into that Kit."),
    ...deleteItem,
  ];
}

/** Rename a Kit, edit its Notes, or delete it (after an "Are you sure?" on the page). */
function kitDetailsScreen(kit, message) {
  const nameInput = el("input", { id: "kit-name", autocomplete: "off", enterkeyhint: "done" });
  nameInput.value = kit.name;
  const notesBox = el("textarea", { id: "kit-notes", rows: "4" });
  notesBox.value = kit.notes ?? "";
  const problemSlot = el("div", { class: "problem-slot" });
  const form = el("form", { class: "stack-form" },
    el("label", { for: "kit-name" }, "Kit name"), nameInput,
    el("label", { for: "kit-notes" }, "Notes"),
    el("p", { class: "small" }, "Optional. Notes go at the top of this Kit's sheet in the Export, and in the Summary."),
    notesBox,
    problemSlot,
    el("div", { class: "buttons" },
      el("button", { type: "submit" }, "Save changes"),
      el("a", { href: kitLink(kit), class: "button secondary" }, "Cancel")));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const result = record.renameKit(kit.id, nameInput.value);
    // Show the refusal in place, so the Notes typed so far stay on the form.
    if (result.outcome === REFUSED) return problemSlot.replaceChildren(el("p", { role: "alert", class: "error" }, result.reason));
    record.setKitNotes(kit.id, notesBox.value);
    if (await save()) location.hash = kitLink(kit);
  });
  nameInput.addEventListener("input", () => problemSlot.replaceChildren());

  const deleteKit = askBeforeDeleting({
    button: "Delete Kit",
    text: [`This deletes ${kit.name} and its ${plural(kit.items.length, "Item")} from this phone. `
      + "It can't be undone; Export first if you need a copy.", unsentWarning(kit)],
    yes: `Yes, delete ${kit.name}`,
    async onYes() {
      record.deleteKit(kit.id);
      if (!(await save())) return;
      nextNotice = `Deleted the Kit ${kit.name}.`;
      location.hash = "#";
    },
  });

  return [
    el("a", { href: kitLink(kit), class: "back" }, kit.name),
    el("h1", {}, "Edit Kit"),
    messageLine(message),
    form,
    el("h2", {}, "Delete"),
    ...deleteKit,
  ];
}

/**
 * A delete button that first asks "Are you sure?" on the page, with "Keep it" to back out.
 * Returns the elements to place on the screen.
 */
function askBeforeDeleting({ button, text, yes, onYes }) {
  const deleteButton = el("button", { type: "button", class: "danger" }, button);
  const slot = el("div", {});
  deleteButton.addEventListener("click", () => {
    const ask = question({
      label: "Are you sure?", text: [el("strong", {}, "Are you sure? "), text], yes, no: "Keep it", onYes,
      onNo: () => { slot.replaceChildren(); deleteButton.hidden = false; deleteButton.focus(); },
    });
    ask.yesButton.classList.add("danger");
    deleteButton.hidden = true;
    slot.replaceChildren(ask.element);
    ask.noButton.focus();
  });
  return [deleteButton, slot];
}

/**
 * The Item form shared by new and saved Items: the Model, the Serial, then each Field, then the
 * Photos and the buttons, with room above the buttons for a refusal or a "Save anyway?" question.
 * draft: { model, modelCode, serial, format?, raw?, values, photos } (kept up to date by sync(), and
 * before each scan from the form, so leaving to scan loses nothing).
 */
function itemForm({ kit, draft, buttons, focusModel = false }) {
  const modelBox = el("input", { id: "item-model", autocomplete: "off", autocapitalize: "characters", enterkeyhint: "next",
    ...(focusModel && { autofocus: "" }) });
  modelBox.value = draft.model ?? "";
  const modelChoices = choicesFor(modelBox, "Model", typed => record.matchingModels(typed));
  const modelCodeLine = el("p", { class: "small model-code" });
  const showCode = () => {
    modelCodeLine.textContent = draft.modelCode && draft.modelCode !== modelBox.value.trim() ? `Model code ${draft.modelCode}` : "";
    modelCodeLine.hidden = !modelCodeLine.textContent;
  };
  showCode();
  // A Model changed by hand isn't the scanned code any more; a known Model fills in the Fields.
  modelBox.addEventListener("input", () => { draft.modelCode = undefined; showCode(); });
  modelBox.addEventListener("change", () => fillIn(record.valuesForModel({ model: modelBox.value })));
  modelChoices.onPick = pick => fillIn(record.valuesForModel({ model: pick }));

  const serial = draft.serial ?? "";
  const serialBox = el("textarea", {
    id: "item-serial", rows: String(Math.min(8, serial.split("\n").length + 1)),
    autocomplete: "off", autocapitalize: "characters", spellcheck: "false",
  });
  serialBox.value = serial;
  const fieldInputs = record.fields().map(field => fieldInput(field, draft.values?.[field.id] ?? ""));
  const strip = photoStrip({
    photos: draft.photos ?? [], max: MAX_PHOTOS, label: draft.serial || "this Item", viewer: photos, keep: keepPhoto,
    onChange: list => { draft.photos = list; },
    onProblem: text => show(el("p", { role: "alert", class: "error" }, text)),
  });
  const problemSlot = el("div", { class: "problem-slot" });
  const element = el("form", { class: "stack-form" },
    el("div", { class: "field-input" }, el("label", { for: "item-model" }, "Model"),
      el("div", { class: "row" }, modelBox, scanFor("Model", read => {
        sync();
        askModelName(kit.id, read.raw.trim(), name => { useModel(draft, name, read.raw.trim()); render(); });
      })),
      modelChoices.element, modelCodeLine),
    el("div", { class: "field-input" }, el("label", { for: "item-serial" }, "Serial"),
      el("div", { class: "row" }, serialBox, scanFor("Serial", read => {
        sync();
        Object.assign(draft, { serial: read.raw, raw: read.raw, format: read.format });
      }))),
    ...fieldInputs.map(f => f.element),
    el("h2", { class: "small-heading" }, "Photos"),
    strip.element,
    problemSlot,
    el("div", { class: "buttons" }, ...buttons));
  // Changing the Serial answers the question, so it goes away.
  serialBox.addEventListener("input", () => problemSlot.replaceChildren());

  function show(...content) {
    problemSlot.replaceChildren(...content);
    problemSlot.scrollIntoView?.({ block: "center" });
  }

  /** Put known Field values into the boxes. */
  function fillIn(values) {
    if (!values) return;
    for (const f of fieldInputs) { f.input.value = values[f.fieldId] ?? ""; f.input.dispatchEvent(new Event("input")); }
  }

  /** Copy what's on the form into the draft. */
  function sync() {
    draft.model = modelBox.value.trim();
    draft.serial = serialBox.value;
    draft.values = Object.fromEntries(fieldInputs.map(f => [f.fieldId, f.input.value]));
    draft.photos = strip.photos();
  }

  /** A Scan button beside a box: the camera reads the value, then the form comes back with it. */
  function scanFor(label, take) {
    const button = el("button", { type: "button", class: "secondary scan-field" }, "Scan", el("span", { class: "visually-hidden" }, ` ${label}`));
    button.addEventListener("click", () => {
      sync();
      fieldScan = { kitId: kit.id, label, take };
      render();
      scanner.scan();
    });
    return button;
  }

  function fieldInput(field, value) {
    const id = `field-${field.id}`;
    const input = el("input", { id, autocomplete: "off", enterkeyhint: "next" });
    input.value = value;
    const choices = choicesFor(input, field.name, typed => record.matchingPicks(field.id, typed));
    const box = field.scannable
      ? el("div", { class: "row" }, input, scanFor(field.name, read => { sync(); draft.values[field.id] = read.raw.trim(); }))
      : input;
    return { fieldId: field.id, input, element: el("div", { class: "field-input" }, el("label", { for: id }, field.name), box, choices.element) };
  }

  return {
    element,
    sync,
    /**
     * If the Kit record didn't save, show why (or ask to save anyway, calling saveAnyway on yes)
     * and return true. Everything typed stays on the form.
     */
    stopFor(result, saveAnyway) {
      if (result.outcome === REFUSED) {
        show(el("p", { role: "alert", class: "error" }, result.reason));
        return true;
      }
      if (result.outcome === NEEDS_CONFIRMING) {
        show(question({
          text: result.reason, yes: "Save anyway", no: "Change the Serial", onYes: saveAnyway,
          onNo: () => { problemSlot.replaceChildren(); serialBox.focus(); },
        }).element);
        return true;
      }
      return false;
    },
  };
}

/**
 * A box's remembered values, below it as choices to tap, in alphabetical order, narrowed to those
 * matching what's typed. matching(typed) gives them. Set onPick to hear of a choice tapped.
 */
function choicesFor(input, name, matching) {
  const element = el("div", { class: "choices", role: "group", "aria-label": `${name} choices` });
  element.dataset.picks = JSON.stringify(matching("")); // the whole list, for a Phone scanner
  const result = { element, onPick: null };
  function show() {
    element.replaceChildren(...matching(input.value).map(pick => {
      const button = el("button", { type: "button", class: "choice" }, pick);
      button.addEventListener("click", () => { input.value = pick; input.dispatchEvent(new Event("input")); result.onPick?.(pick); });
      return button;
    }));
  }
  input.addEventListener("input", show);
  show();
  return result;
}

// ---- Actions ---------------------------------------------------------------

/**
 * Mark the Kits in an Export as exported. The marks are made on a copy and kept only once stored,
 * so a Kit never looks sent unless the phone has recorded it. how: "Shared" or "Downloaded".
 */
async function recordExport(kitIds, now, name, how) {
  const next = KitRecord.fromJSON(record.toJSON());
  next.markExported(kitIds, now.toISOString());
  try {
    await store.save(next.toJSON());
  } catch (error) {
    console.error(error);
    return render(`${how} ${name}, but this phone couldn't record that, so these Kits still show as `
      + "not sent. If you're not sure the file arrived, Export them again.");
  }
  record = next;
  nextNotice = `${how} ${name} with ${plural(kitIds.length, "Kit")}.`;
  location.hash = "#";
}

/** What a new Item in this Kit starts with: no Model or Serial, and the previous Item's Field values. */
const newDraft = kitId => ({ model: "", modelCode: undefined, serial: "", values: record.startingValues(kitId), photos: [] });

/** Scan a new Item into this Kit: its Model first, then its Serial, then the Item form. */
function startScanning(kitId) {
  adding = { kitId, by: "scan", step: "model", draft: newDraft(kitId), lastItemId: adding?.kitId === kitId ? adding.lastItemId : undefined };
  render();
  scanner.scan();
}

function startTyping(kitId) {
  adding = { kitId, by: "typing", step: "form", draft: newDraft(kitId), lastItemId: adding?.kitId === kitId ? adding.lastItemId : undefined };
  scanner.stop();
  render();
}

/**
 * Move the new Item on to a step: the camera looks for its code, or the form opens. (The camera
 * stays open behind the form, paused, so the next Item's scan starts straight away.)
 */
function goToStep(step) {
  adding.step = step;
  render();
  if (step !== "form") scanner.scan();
}

/** The Model as named, from this code, and the Field values its latest Item had (if known). */
function useModel(draft, name, code) {
  draft.model = name;
  draft.modelCode = code;
  const known = record.valuesForModel({ model: name, modelCode: code });
  if (known) draft.values = known;
}

/** Call done(name) with this Kit's name for a Model code, asking for one first if the Kit hasn't seen it. */
function askModelName(kitId, code, done) {
  const known = record.modelName(kitId, code);
  if (known !== undefined) return done(known);
  naming = { kitId, code, suggestion: record.suggestedModelName(code), done };
  render();
}

/** The stored pictures of these Photos, as data: addresses (for a Dataset file): { [id]: address }. */
async function pictures(ids) {
  const found = {};
  for (const id of ids) {
    const blob = await store.loadPhoto(id);
    if (blob) found[id] = await blobToDataUrl(blob);
  }
  return found;
}

/** The stored pictures of these Photos, as bytes (for the Export): a Map of id -> Uint8Array. */
async function pictureBytes(ids) {
  const found = new Map();
  for (const id of ids) {
    const blob = await store.loadPhoto(id);
    if (blob) found.set(id, new Uint8Array(await blob.arrayBuffer()));
  }
  return found;
}

/** Store pictures from a Dataset file: { [Photo id]: data: address }. */
async function keepPictures(given) {
  for (const [id, url] of Object.entries(given)) {
    const blob = dataUrlToBlob(url);
    if (blob) await store.savePhoto(id, blob);
  }
}

/** Shrink a picture and keep it in the Store: { id, width, height } for the Kit record. */
async function keepPhoto(file) {
  const { blob, width, height } = await shrinkPhoto(file);
  const id = globalThis.crypto.randomUUID();
  await store.savePhoto(id, blob);
  return { id, width, height };
}

/** Whether reloading into a new version now would lose nothing: on the Kit list, nothing typed, no camera. */
function isSafeToSwitch() {
  const onKitList = location.hash === "" || location.hash === "#";
  return onKitList && !adding && !document.querySelector("#kit-name")?.value && !phones?.isLinked();
}

/** A code read by this device's camera: for a linked computer (when this is its Phone scanner), or for this app. */
async function onRead(read) {
  if (await phones.onRead(read)) return;
  handleRead(read);
}

/** A code read by the camera, or sent by a linked Phone scanner: for the value being scanned. */
function handleRead(read) {
  if (fieldScan) {
    const { take } = fieldScan;
    fieldScan = null;
    scanner.stop();
    take(read);
    return render();
  }
  if (!adding || naming) return; // scanning was stopped while this code was being read
  const draft = adding.draft;
  if (adding.step === "model") {
    const code = read.raw.trim();
    return askModelName(adding.kitId, code, name => {
      if (adding?.draft !== draft) return;
      useModel(draft, name, code);
      goToStep("serial");
    });
  }
  if (adding.step === "serial") {
    Object.assign(draft, { serial: read.raw, raw: read.raw, format: read.format, at: read.at });
    goToStep("form");
  }
}

/** Whether a screen with the camera looking for a code is showing. */
const cameraWanted = () => Boolean(fieldScan) || (adding?.by === "scan" && ["model", "serial"].includes(adding.step) && !naming);

/** Where a scan would go now, for a linked Phone scanner ("scanning the Model for Radio Cache 3"), or null if nowhere. */
function scanTarget() {
  if (!cameraWanted()) return null;
  if (fieldScan) return `scanning ${fieldScan.label}`;
  return `scanning the ${adding.step === "model" ? "Model" : "Serial"} for ${record.kit(adding.kitId)?.name ?? ""}`;
}

function stopAdding() {
  adding = null;
  scanner?.stop();
}

/** Use another Kit record instead of this one (a dataset file replacing everything): true once saved. */
async function replaceRecord(next) {
  const before = record;
  record = next;
  if (!(await save())) { record = before; return false; }
  store.keepOnlyPhotos(record.photoIds()).catch(error => console.error(error)); // the replaced Kits' pictures
  return true;
}

async function save() {
  try {
    await store.save(record.toJSON());
    return true;
  } catch (error) {
    console.error(error);
    // Go back to what's stored, so the screen never shows a change the phone doesn't have.
    try { record = KitRecord.fromJSON(await store.load()); } catch (loadError) { console.error(loadError); }
    editing = null;
    render("That change could not be saved on this phone. Try again; if it keeps failing, Export now.");
    return false;
  }
}

// ---- Helpers ---------------------------------------------------------------

// How each Export status reads: on a Kit row, and as a warning when deleting the Kit (none if sent).
const EXPORT_STATUS_TEXT = {
  [NOT_EXPORTED]: {
    line: () => "Not exported yet",
    deleteWarning: () => "This Kit has never been exported, so no copy of it exists anywhere else.",
  },
  [EXPORTED]: {
    line: at => `Exported ${formatDateTime(at)}`,
    deleteWarning: null,
  },
  [CHANGED_SINCE_EXPORT]: {
    line: () => "Changed since export",
    deleteWarning: at => `This Kit has changed since its last Export (${formatDateTime(at)}), `
      + "so those changes exist only on this phone.",
  },
};

/** "Not exported yet", "Exported (date)" or "Changed since export", for a Kit row. */
function exportStatusLine(kit) {
  const { status, exportedAt } = record.exportStatus(kit.id);
  return el("span", { class: status === EXPORTED ? "status" : "status unsent" }, EXPORT_STATUS_TEXT[status].line(exportedAt));
}

/** The warning for deleting a Kit whose latest contents have never left the phone, or "". */
function unsentWarning(kit) {
  const { status, exportedAt } = record.exportStatus(kit.id);
  const warning = EXPORT_STATUS_TEXT[status].deleteWarning;
  return warning ? el("strong", { class: "unsent-warning" }, " ", warning(exportedAt)) : "";
}

// "a Code 128", "an EAN-13" (UPC is said "you-pee-see", so it takes "a").
const withArticle = name => `${/^[AEIO]/i.test(name) ? "an" : "a"} ${name}`;
const readFrom = (format, midSentence = false) => `${midSentence ? "read" : "Read"} from ${withArticle(formatName(format))}`;
const kitLink = kit => `#kit/${encodeURIComponent(kit.id)}`;
const itemLink = (kit, item) => `${kitLink(kit)}/item/${encodeURIComponent(item.id)}`;
const DATE = { year: "numeric", month: "short", day: "numeric" };
const formatDate = iso => new Date(iso).toLocaleDateString(undefined, DATE);
const formatDateTime = iso => new Date(iso).toLocaleString(undefined, { ...DATE, hour: "numeric", minute: "2-digit" });
