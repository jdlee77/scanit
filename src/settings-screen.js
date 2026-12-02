// The Settings screen (the Fields in order, the Settings file, and, passed in, the Phone scanner and
// Dataset file sections) and each Field's own page (its name, type, how it works, and its Pick list
// or Choices). Every rule is the Kit record's; this only draws and asks.
import { REFUSED, FIELD_TYPES, SCAN_OFF, SCAN_BUTTON, SCAN_SEQUENCE, optionsFor } from "./kit-record.js";
import { settingsFileText, readSettingsFile, settingsFileName, SETTINGS_TYPE } from "./settings-file.js";
import { downloadFile } from "./files.js";
import { el, messageLine, plural } from "./dom.js";
import { madeBy } from "./tour.js";

const SCAN_TEXT = {
  [SCAN_OFF]: "Typed only",
  [SCAN_BUTTON]: "Scan button on the Item form",
  [SCAN_SEQUENCE]: "In the scan sequence: read when you tap Scan",
};
// How each option reads on a Field's page, and in its summary in the list.
const OPTIONS = [
  { key: "required", label: "Required: every Item must have one", short: "Required" },
  { key: "unique", label: "Unique: never the same twice in a Kit", short: "Unique" },
  { key: "namesCodes", label: "Name its codes: the first time a Kit scans a code, ask what to call it", short: "Names its codes" },
  { key: "fillsIn", label: "Fills in the others: a value recorded before fills in the rest of the Item", short: "Fills in the others" },
];

/** "Text · In the scan sequence · Required · Unique": a Field's type and options, in a few words. */
export function fieldSummary(field) {
  const scan = { [SCAN_BUTTON]: "Scan button", [SCAN_SEQUENCE]: "In the scan sequence" }[field.scan];
  return [FIELD_TYPES[field.type], scan, ...OPTIONS.filter(o => field[o.key]).map(o => o.short)].filter(Boolean).join(" · ");
}

const fieldLink = field => `#settings/field/${encodeURIComponent(field.id)}`;

/**
 * Apply a change, save it, and redraw (with the refusal reason if the record refused it).
 * ctx: { save, render }
 */
async function change(ctx, result, notice) {
  if (result.outcome === REFUSED) return ctx.render(result.reason);
  if (await ctx.save()) ctx.render(notice && { notice });
}

/** ctx: { record, save, render, message, phoneSection, datasetSection } from the app shell. */
export function settingsScreen(ctx) {
  const { record, message, phoneSection = [], datasetSection = [] } = ctx;
  const fields = record.fields();

  const fieldList = fields.length
    ? el("ol", { class: "fields" }, ...fields.map((field, i) => fieldRow(field, i)))
    : el("p", { class: "empty" }, "No Fields yet. Add the details you want to record for every Item, "
      + "such as Model, Serial, Asset Tag or Condition.");

  function fieldRow(field, index) {
    const button = (label, ariaLabel, onClick, disabled = false) => {
      const b = el("button", { type: "button", class: "secondary small-button", "aria-label": ariaLabel }, label);
      b.disabled = disabled;
      b.addEventListener("click", onClick);
      return b;
    };
    return el("li", { class: "field-row" },
      el("div", { class: "field-head" },
        el("a", { href: fieldLink(field), class: "name" }, field.name),
        el("span", { class: "actions" },
          button("↑", `Move ${field.name} up`, () => change(ctx, record.moveField(field.id, index - 1)), index === 0),
          button("↓", `Move ${field.name} down`, () => change(ctx, record.moveField(field.id, index + 1)), index === fields.length - 1))),
      el("p", { class: "small field-summary" }, fieldSummary(field)));
  }

  const newField = el("input", { id: "new-field", autocomplete: "off", enterkeyhint: "done" });
  const newType = el("select", { id: "new-field-type" }, ...Object.entries(FIELD_TYPES).map(([v, text]) => el("option", { value: v }, text)));
  const addForm = el("form", { class: "add" },
    el("label", { for: "new-field" }, "New Field"),
    el("div", { class: "row" }, newField),
    el("label", { for: "new-field-type" }, "Type"),
    el("div", { class: "row" }, newType, el("button", { type: "submit" }, "Add Field")));
  addForm.addEventListener("submit", async event => {
    event.preventDefault();
    const result = record.addField(newField.value, newType.value);
    if (result.outcome === REFUSED) return ctx.render(result.reason);
    if (await ctx.save()) location.hash = fieldLink(result.field);
  });

  const saveFile = el("button", { type: "button", class: "secondary" }, "Save Settings file");
  saveFile.addEventListener("click", () =>
    downloadFile(settingsFileText(record), settingsFileName(new Date()), SETTINGS_TYPE));
  const loadInput = el("input", { type: "file", accept: ".json,application/json" });
  loadInput.addEventListener("change", async () => {
    const file = loadInput.files[0];
    loadInput.value = "";
    if (!file) return;
    const result = record.mergeSettings(readSettingsFile(await file.text()));
    const added = result.added && `Settings loaded: added ${plural(result.added.fields, "Field")} `
      + `and ${plural(result.added.values, "Pick list value")} or Choice${result.added.values === 1 ? "" : "s"}.`;
    change(ctx, result, added);
  });

  return [
    el("a", { href: "#", class: "back" }, "All Kits"),
    el("h1", {}, "Settings"),
    messageLine(message),
    el("h2", {}, "Fields"),
    el("p", { class: "small" }, "The details you record for every Item, in every Kit. The Item form and the Export show them in "
      + "this order, and lists show the first two. Tap a Field to change its name, type and how it works. "
      + "Adding, renaming, moving or removing a Field changes every Kit's sheet, so exported Kits will show \"Changed since export\"."),
    fieldList,
    addForm,
    ...phoneSection,
    el("h2", {}, "Settings file"),
    el("p", { class: "small" },
      "Save your Fields (with their types and options), Pick lists and Choices to a file, to keep a copy or load them on another device. "
      + "Loading adds what's missing and never removes anything. Kits are not part of it."),
    el("div", { class: "file-actions" }, saveFile, el("label", { class: "file-button" }, "Load Settings file", loadInput)),
    ...datasetSection,
    madeBy(),
    versionLine(),
  ];
}

/**
 * One Field's page: its name, type, scan setting and options, its Pick list (Text) or Choices
 * (Choice), and Remove. ctx: { record, save, render, message, leave(notice) (back to Settings) }
 */
export function fieldScreen(ctx, field) {
  const { record, message } = ctx;
  const allowed = optionsFor(field.type);
  const small = (label, ariaLabel, onClick) => {
    const b = el("button", { type: "button", class: "secondary small-button", "aria-label": ariaLabel }, label);
    b.addEventListener("click", onClick);
    return b;
  };

  const nameBox = el("input", { id: "field-name", autocomplete: "off", enterkeyhint: "done" });
  nameBox.value = field.name;
  const nameForm = el("form", { class: "add" },
    el("label", { for: "field-name" }, "Name"),
    el("div", { class: "row" }, nameBox, el("button", { type: "submit" }, "Save name")));
  nameForm.addEventListener("submit", event => {
    event.preventDefault();
    change(ctx, record.renameField(field.id, nameBox.value), `Renamed the Field ${cleanName(nameBox.value)}.`);
  });

  const typeSelect = el("select", { id: "field-type" }, ...Object.entries(FIELD_TYPES).map(([v, text]) => el("option", { value: v }, text)));
  typeSelect.value = field.type;
  typeSelect.addEventListener("change", () =>
    change(ctx, record.setFieldType(field.id, typeSelect.value), `${field.name} is now ${FIELD_TYPES[typeSelect.value]}.`));

  const howItWorks = [];
  if (allowed.scan) {
    howItWorks.push(el("fieldset", { class: "scan-setting" }, el("legend", {}, "Scanning"),
      ...Object.entries(SCAN_TEXT).map(([value, text]) => {
        const radio = el("input", { type: "radio", name: "scan", id: `scan-${value}`, value });
        radio.checked = field.scan === value;
        radio.addEventListener("change", () => change(ctx, record.setFieldOptions(field.id, { scan: value }), `${field.name}: ${text}.`));
        return el("div", { class: "scannable" }, radio, el("label", { for: radio.id }, text));
      })));
  }
  for (const option of OPTIONS.filter(o => allowed[o.key])) {
    const box = el("input", { type: "checkbox", id: `option-${option.key}` });
    box.checked = Boolean(field[option.key]);
    box.addEventListener("change", () => change(ctx, record.setFieldOptions(field.id, { [option.key]: box.checked }),
      `${field.name}: ${option.short} ${box.checked ? "on" : "off"}.`));
    howItWorks.push(el("div", { class: "scannable" }, box, el("label", { for: box.id }, option.label)));
  }

  const values = [];
  if (field.type === "choice") {
    const newChoice = el("input", { id: "new-choice", autocomplete: "off", enterkeyhint: "done" });
    const addChoice = el("form", { class: "add" }, el("label", { for: "new-choice" }, "New Choice"),
      el("div", { class: "row" }, newChoice, el("button", { type: "submit" }, "Add Choice")));
    addChoice.addEventListener("submit", event => { event.preventDefault(); change(ctx, record.addChoice(field.id, newChoice.value)); });
    values.push(el("h2", {}, "Choices"),
      el("p", { class: "small" }, "The Item form offers only these. Renaming one changes it on every Item that has it; "
        + "removing one leaves those Items as they are."),
      field.choices.length
        ? el("ul", { class: "picks" }, ...field.choices.map(value => el("li", {}, el("span", { class: "pick" }, value),
          small("Rename", `Rename the Choice ${value}`, () => {
            const next = prompt(`Rename the Choice "${value}" to:`, value);
            if (next !== null) change(ctx, record.renameChoice(field.id, value, next));
          }),
          small("Remove", `Remove the Choice ${value}`, () => change(ctx, record.removeChoice(field.id, value))))))
        : el("p", { class: "empty" }, "No Choices yet. Add the values to pick from, such as Good, Fair and Broken."),
      addChoice);
  } else if (field.type === "text") {
    values.push(el("h2", {}, `Pick list (${plural(field.picks.length, "value")})`),
      el("p", { class: "small" }, field.unique ? "A Unique Field's values aren't offered again, so its Pick list doesn't grow."
        : "Values entered on the Item form are remembered here and offered next time. Renaming or removing one leaves saved Items as they are."),
      field.picks.length
        ? el("ul", { class: "picks" }, ...field.picks.map(value => el("li", {}, el("span", { class: "pick" }, value),
          small("Rename", `Rename ${value} in ${field.name}`, () => {
            const next = prompt(`Rename "${value}" to:`, value);
            if (next !== null) change(ctx, record.renamePick(field.id, value, next));
          }),
          small("Remove", `Remove ${value} from ${field.name}`, () => change(ctx, record.removePick(field.id, value))))))
        : el("p", { class: "small" }, "Empty."));
  }

  const remove = el("button", { type: "button", class: "danger" }, "Remove this Field");
  remove.addEventListener("click", async () => {
    const n = record.valueCount(field.id);
    if (!confirm(`Remove the Field "${field.name}"? ${n ? `This deletes ${plural(n, "saved value")} from your Items. ` : ""}`
      + "It will no longer appear in Items or Exports.")) return;
    record.removeField(field.id);
    if (await ctx.save()) ctx.leave(`Removed the Field ${field.name}.`);
  });

  return [
    el("a", { href: "#settings", class: "back" }, "Settings"),
    el("h1", {}, field.name),
    el("p", { class: "meta" }, fieldSummary(field)),
    messageLine(message),
    nameForm,
    el("div", { class: "add" }, el("label", { for: "field-type" }, "Type"), typeSelect,
      el("p", { class: "small" }, "Changing the type tidies the saved values to suit, and is refused if some wouldn't fit.")),
    howItWorks.length ? el("h2", {}, "How it works") : "",
    ...howItWorks,
    ...values,
    el("h2", {}, "Remove"),
    remove,
  ];
}

const cleanName = name => String(name).trim();

/**
 * "Version ad48ee38b0bf": the fingerprint of the copy of the app this phone is running (from the
 * saved app-files.js), so you can tell when an update has arrived.
 */
function versionLine() {
  const line = el("p", { class: "version" });
  fetch("app-files.js")
    .then(response => response.text())
    .then(text => { line.textContent = `Version ${text.match(/APP_VERSION = "(\w+)"/)?.[1] ?? "unknown"}`; })
    .catch(() => {});
  return line;
}
