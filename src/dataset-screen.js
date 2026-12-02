// The Dataset file on screen: Save dataset file (in Settings and on the Export screen) and Load
// dataset file (in Settings), which shows what's in the file and asks whether to add it to this
// device's Kits or replace them. Every rule is the Kit record's (checkDataset, addDataset).
import { KitRecord, REFUSED, NOT_EXPORTED, CHANGED_SINCE_EXPORT } from "./kit-record.js";
import { datasetFileText, readDatasetFile, datasetFileName, photoCount, DATASET_TYPE } from "./dataset-file.js";
import { shareOrDownload, downloadFile, SHARED, DOWNLOADED, SHARE_FAILED } from "./files.js";
import { includePhotosChoice } from "./photos.js";
import { el, plural, question } from "./dom.js";

/**
 * "Save dataset file": every Kit, Item, Field and Pick list (and, if ticked, Photo) as one compact
 * .json file, through the Share menu on a phone, or downloaded. Returns the elements to place.
 * ctx: { record() (the current Kit record), render(message), pictures(ids) (resolves to
 * { [Photo id]: the picture as a data: address }) }
 */
export function saveDatasetButton(ctx) {
  const button = el("button", { type: "button", class: "secondary" }, "Save dataset file");
  const slot = el("div", { class: "problem-slot" });
  const include = includePhotosChoice(ctx.record().photoIds().length, `dataset-photos-${Math.random().toString(36).slice(2, 7)}`, "dataset file");
  let sharing = false; // while the Share menu is open, another tap would make a second file
  button.addEventListener("click", async () => {
    if (sharing) return;
    sharing = true;
    const now = new Date();
    const name = datasetFileName(now);
    const record = ctx.record();
    let text;
    try {
      text = datasetFileText(record, now, include.chosen() ? await ctx.pictures(record.photoIds()) : undefined);
    } catch (error) {
      console.error(error);
      sharing = false;
      return ctx.render("The Photos couldn't be read, so no file was made. Try again, or untick Include photos.");
    }
    slot.replaceChildren();
    const outcome = await shareOrDownload(text, name, DATASET_TYPE);
    sharing = false;
    if (outcome === SHARED) return ctx.render({ notice: `Shared ${name}.` });
    if (outcome === DOWNLOADED) return ctx.render({ notice: `Saved ${name} to your downloads.` });
    if (outcome === SHARE_FAILED) {
      slot.replaceChildren(question({
        text: "Share couldn't send the file. Download it instead?", yes: "Download instead", no: "Cancel",
        onYes: () => { downloadFile(text, name, DATASET_TYPE); ctx.render({ notice: `Saved ${name} to your downloads.` }); },
        onNo: () => slot.replaceChildren(),
      }).element);
    }
  });
  return [include.element, button, slot];
}

/**
 * The Dataset file section of Settings.
 * ctx: { record(), save(), render(message), replace(record) (use this record instead; resolves to
 * true once saved), pictures(ids), keepPictures({ [Photo id]: data: address }) (store them) }
 */
export function datasetSection(ctx) {
  const [include, saveButton, saveSlot] = saveDatasetButton(ctx);
  const loadInput = el("input", { type: "file", accept: ".json,application/json" });
  const slot = el("div", { class: "problem-slot" });

  loadInput.addEventListener("change", async () => {
    const file = loadInput.files[0];
    loadInput.value = "";
    if (!file) return;
    const loaded = readDatasetFile(await file.text());
    if (!loaded) return ctx.render("That isn't a scanit dataset file. Choose a file saved with Save dataset file.");
    const check = KitRecord.checkDataset(loaded.data);
    if (check.outcome === REFUSED) return ctx.render(check.reason);
    askAddOrReplace(loaded, check);
  });

  /** Say what's in the file, then Add to mine, Replace mine or Cancel. */
  function askAddOrReplace({ data, savedAt, pictures }, { kits, items }) {
    const mine = ctx.record().kits();
    const saved = savedAt ? `, saved ${new Date(savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : "";
    const photos = photoCount(data);
    const add = el("button", { type: "button" }, "Add to mine");
    const replace = el("button", { type: "button", class: "secondary" }, "Replace mine");
    const cancel = el("button", { type: "button", class: "secondary" }, "Cancel");
    const box = el("div", { class: "problem", role: "alertdialog", "aria-label": "Load dataset file" },
      el("p", {}, el("strong", {}, `This file has ${plural(kits, "Kit")} with ${plural(items, "Item")}`
        + `${photos ? ` and ${plural(photos, "Photo")}` : ""}${saved}.`)),
      el("p", { class: "small" }, "Add to mine puts them alongside your Kits and keeps everything here. "
        + "Replace mine deletes your Kits from this device and puts the file's in their place."),
      el("div", { class: "row" }, add, replace, cancel));
    slot.replaceChildren(box);
    add.focus();
    cancel.addEventListener("click", () => slot.replaceChildren());
    add.addEventListener("click", async () => {
      // The pictures go in first, under the ids the added Photos will have.
      const check = KitRecord.checkDataset(data);
      if (check.outcome === REFUSED) return ctx.render(check.reason);
      const trial = KitRecord.fromJSON(ctx.record().toJSON());
      const result = trial.addDataset(data);
      if (!(await storePictures(Object.fromEntries(Object.entries(result.photoIds).map(([theirs, ours]) => [ours, pictures[theirs]]))))) return;
      if (await ctx.replace(trial)) ctx.render({ notice: `Added ${plural(result.kits, "Kit")} with ${plural(result.items, "Item")} from the dataset file.` });
    });
    replace.addEventListener("click", () => {
      if (!mine.length) return replaceWith(data, kits, pictures);
      // Say exactly what would be lost, and what has never left this device.
      const unsent = mine.filter(k => [NOT_EXPORTED, CHANGED_SINCE_EXPORT].includes(ctx.record().exportStatus(k.id).status)).length;
      const sure = question({
        label: "Replace your Kits?",
        text: [el("strong", {}, "Are you sure? "), `This deletes your ${plural(mine.length, "Kit")} `
          + `(${plural(mine.reduce((n, k) => n + k.items.length, 0), "Item")}) from this device, and your Fields are replaced by the file's.`,
        unsent ? el("strong", { class: "unsent-warning" }, ` ${plural(unsent, "Kit")} ${unsent === 1 ? "hasn't" : "haven't"} been exported since `
          + `${unsent === 1 ? "it" : "they"} last changed, so ${unsent === 1 ? "it exists" : "they exist"} only here.`) : ""],
        yes: "Yes, replace mine", no: "Keep mine",
        onYes: () => replaceWith(data, kits, pictures),
        onNo: () => slot.replaceChildren(),
      });
      sure.yesButton.classList.add("danger");
      slot.replaceChildren(sure.element);
      sure.noButton.focus();
    });
  }

  async function replaceWith(data, kits, pictures) {
    if (!(await storePictures(pictures))) return;
    if (await ctx.replace(KitRecord.fromJSON(data))) ctx.render({ notice: `Replaced with the dataset file: ${plural(kits, "Kit")}.` });
  }

  async function storePictures(pictures) {
    try {
      await ctx.keepPictures(pictures);
      return true;
    } catch (error) {
      console.error(error);
      ctx.render("The file's Photos couldn't be stored on this device (it may be full), so nothing was loaded.");
      return false;
    }
  }

  return [
    el("h2", {}, "Dataset file"),
    el("p", { class: "small" }, "Save every Kit, Item, Field and Pick list as one .json file, with or without the Photos, "
      + "to share with someone or move to another device. Loading one asks whether to add it to your Kits or replace them."),
    include,
    el("div", { class: "file-actions" }, saveButton, el("label", { class: "file-button" }, "Load dataset file", loadInput)),
    saveSlot, slot,
  ];
}
