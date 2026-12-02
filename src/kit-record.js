// Kit record: every rule about Kits, Items, Fields (their types and options), Code names, Photos
// and Pick lists lives here. Pure: no page, camera or storage access. The caller passes in the time
// ("now"), and the whole record turns into one plain JSON document for the Store.

const newId = () => globalThis.crypto.randomUUID();
const copy = value => structuredClone(value);
const cleanText = value => String(value ?? "").replace(/\r\n?/g, "\n").trim();
const sameText = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
const alphabetical = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

// Outcomes: operations return one of these rather than throwing.
export const ADDED = "added";
export const DONE = "done";
export const REFUSED = "refused";
export const NEEDS_CONFIRMING = "needs confirming";

// Export status of a Kit: see exportStatus().
export const NOT_EXPORTED = "not exported";
export const EXPORTED = "exported";
export const CHANGED_SINCE_EXPORT = "changed since export";
const refused = reason => ({ outcome: REFUSED, reason });
const done = extra => ({ outcome: DONE, ...extra });
const listOf = names => new Intl.ListFormat("en", { type: "conjunction" }).format(names);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The most Photos an Item, or a Kit, can hold. */
export const MAX_PHOTOS = 5;

// ---- Field types and options ---------------------------------------------------------

/** Field types, in the order Settings offers them, with the names people see. */
export const FIELD_TYPES = { text: "Text", number: "Number", date: "Date", yesno: "Yes/No", choice: "Choice", longtext: "Long text" };
// A Field's scan setting.
export const SCAN_OFF = "off";
export const SCAN_BUTTON = "button"; // a Scan button beside it on the Item form
export const SCAN_SEQUENCE = "sequence"; // read in turn when Scan is tapped (and a Scan button too)
const SCAN_SETTINGS = [SCAN_OFF, SCAN_BUTTON, SCAN_SEQUENCE];

/** Which options a Field of this type can have. */
export function optionsFor(type) {
  return {
    scan: type === "text" || type === "number",
    required: type !== "yesno",
    unique: type === "text" || type === "number",
    namesCodes: type === "text",
    fillsIn: type === "text" || type === "number",
  };
}

const NUMBER = /^-?(\d+\.?\d*|\.\d+)$/;
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
  && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const YES = /^(yes|y|true|on|1)$/i, NO = /^(no|n|false|off|0)$/i;

/**
 * A value made ready to keep for a Field of this type: { value } ("" for none) or { problem }.
 * Numbers lose spaces and thousands commas; Dates are YYYY-MM-DD; Yes/No is "yes" or "".
 */
function cleanFor(field, raw) {
  const text = cleanText(raw);
  switch (field.type) {
    case "number": {
      const n = text.replace(/[\s,]/g, "");
      if (!n) return { value: "" };
      return NUMBER.test(n) ? { value: String(Number(n)) } : { problem: `${field.name} must be a number, such as 12 or 4.5.` };
    }
    case "date":
      if (!text) return { value: "" };
      return isDate(text) ? { value: text } : { problem: `${field.name} must be a date.` };
    case "yesno":
      return { value: raw === true || YES.test(text) ? "yes" : "" };
    case "choice": {
      if (!text) return { value: "" };
      const choice = (field.choices ?? []).find(c => sameText(c, text));
      return choice ? { value: choice } : { problem: `${text} isn't one of the ${field.name} Choices.` };
    }
    default:
      return { value: text };
  }
}

/** Whether a saved value would still make sense if its Field became this type. */
function fits(type, value) {
  if (type === "number") return NUMBER.test(value.replace(/[\s,]/g, ""));
  if (type === "date") return isDate(value);
  if (type === "yesno") return YES.test(value) || NO.test(value);
  return true;
}

// ---- Checking a dataset's shape (it may come from a file) ---------------------------
const isText = v => typeof v === "string";
const isFlag = v => v === undefined || typeof v === "boolean";
const isOptional = (v, check) => v === undefined || check(v);
const isTextMap = v => v !== null && typeof v === "object" && !Array.isArray(v) && Object.values(v).every(isText);
const isMapOf = check => v => v !== null && typeof v === "object" && !Array.isArray(v) && Object.values(v).every(check);
const isPhoto = p => p && isText(p.id) && Number.isFinite(p.width) && Number.isFinite(p.height);
const isPhotos = v => Array.isArray(v) && v.length <= MAX_PHOTOS && v.every(isPhoto);
const isKitShape = (k, isItem) => k && isText(k.id) && isText(k.name) && cleanText(k.name) && isText(k.createdAt)
  && isOptional(k.notes, isText) && Array.isArray(k.items) && k.items.every(isItem) && isOptional(k.photos, isPhotos);
// Before Fields had types, every Item had a Serial (and maybe a Model) of its own.
const isOldItem = i => i && isText(i.id) && isText(i.serial) && cleanText(i.serial) && isText(i.scannedAt)
  && isOptional(i.format, isText) && isOptional(i.values, isTextMap)
  && isOptional(i.model, isText) && isOptional(i.modelCode, isText) && isOptional(i.photos, isPhotos);
const isOldField = f => f && isText(f.id) && isText(f.name) && Array.isArray(f.picks) && f.picks.every(isText) && isFlag(f.scannable);
const isOldDataset = doc => doc && doc.schema === undefined && Array.isArray(doc.kits) && Array.isArray(doc.fields)
  && doc.kits.every(k => isKitShape(k, isOldItem) && isOptional(k.modelNames, isTextMap)) && doc.fields.every(isOldField);
const isItem = i => i && isText(i.id) && isText(i.scannedAt) && isTextMap(i.values)
  && isOptional(i.codes, isTextMap) && isOptional(i.formats, isTextMap) && isOptional(i.photos, isPhotos);
const isField = f => f && isText(f.id) && isText(f.name) && cleanText(f.name) && f.type in FIELD_TYPES
  && Array.isArray(f.picks) && f.picks.every(isText) && isOptional(f.choices, c => Array.isArray(c) && c.every(isText))
  && SCAN_SETTINGS.includes(f.scan) && [f.required, f.unique, f.namesCodes, f.fillsIn].every(isFlag);
const isNewDataset = doc => doc && doc.schema === 2 && Array.isArray(doc.kits) && Array.isArray(doc.fields)
  && doc.kits.every(k => isKitShape(k, isItem) && isOptional(k.codeNames, isMapOf(isTextMap))) && doc.fields.every(isField);
/** Whether doc is a whole record, as toJSON gives it (or as an earlier version of scanit did). */
const isDataset = doc => isNewDataset(doc) || isOldDataset(doc);

export class KitRecord {
  #kits;
  // [{ id, name, type, picks, choices?, scan, required?, unique?, namesCodes?, fillsIn? }], in Settings order
  #fields;
  // A Kit: { id, name, createdAt, notes?, items, codeNames?: { [Field id]: { [code]: name } }, photos?,
  //   exportedAt?, changedSinceExport? }
  // An Item: { id, scannedAt, values: { [Field id]: value }, codes?: { [Field id]: the code a Code name
  //   stands for }, formats?: { [Field id]: the code format a value was read from }, photos? }
  // A Photo (of an Item or Kit): { id, width, height }; the picture itself is kept by the app, by id.

  constructor(doc) {
    this.#kits = copy(doc?.kits ?? []);
    this.#fields = copy(doc?.fields ?? []);
    if (doc && doc.schema !== 2) this.#fromBuiltInModelAndSerial();
  }

  static fromJSON(doc) {
    return new KitRecord(doc);
  }

  toJSON() {
    return { schema: 2, kits: copy(this.#kits), fields: copy(this.#fields) };
  }

  /**
   * Records from before Fields had types had a built-in Model and Serial on every Item (and, earlier
   * still, maybe a Field called Model). They become ordinary Fields, first in order, working as before:
   * Model in the Scan sequence, naming its codes and filling in the others; Serial in the Scan
   * sequence, Required and Unique. The other Fields become Text, Scannable ones with a Scan button.
   * A record with no Kits and no Fields stays empty.
   */
  #fromBuiltInModelAndSerial() {
    const oldModel = this.#fields.find(f => sameText(cleanText(f.name), "Model"));
    let changed = false;
    if (oldModel) {
      for (const item of this.#kits.flatMap(k => k.items)) {
        const value = cleanText(item.values?.[oldModel.id]);
        if (value && !cleanText(item.model)) item.model = value;
        delete item.values?.[oldModel.id];
      }
      this.#fields = this.#fields.filter(f => f !== oldModel);
      changed = true;
    }
    if (!this.#kits.length && !this.#fields.length) return;
    const fields = this.#fields.map(({ id, name, picks = [], scannable }) => ({ id, name, type: "text", picks, scan: scannable ? SCAN_BUTTON : SCAN_OFF }));
    const items = this.#kits.flatMap(k => k.items);
    const models = [...new Set(items.map(i => cleanText(i.model)).filter(Boolean))];
    const model = { id: newId(), name: "Model", type: "text", picks: models, scan: SCAN_SEQUENCE, namesCodes: true, fillsIn: true };
    const serial = { id: newId(), name: "Serial", type: "text", picks: [], scan: SCAN_SEQUENCE, required: true, unique: true };
    this.#fields = [model, serial, ...fields];
    for (const kit of this.#kits) {
      if (kit.modelNames && Object.keys(kit.modelNames).length) kit.codeNames = { [model.id]: kit.modelNames };
      delete kit.modelNames;
      kit.items = kit.items.map(({ id, serial: s, scannedAt, format, model: m, modelCode, values = {}, photos }) => {
        const item = { id, scannedAt, values: { ...values } };
        if (cleanText(m) || cleanText(modelCode)) item.values[model.id] = cleanText(m) || cleanText(modelCode);
        if (cleanText(modelCode)) item.codes = { [model.id]: cleanText(modelCode) };
        item.values[serial.id] = cleanText(s);
        if (format) item.formats = { [serial.id]: format };
        if (photos?.length) item.photos = photos;
        return item;
      });
    }
    if (changed) this.#markAllChanged();
  }

  // ---- Kits and Items --------------------------------------------------------

  /** All Kits, in the order they were created. */
  kits() {
    return copy(this.#kits);
  }

  /** One Kit, or undefined. */
  kit(id) {
    const kit = this.#findKit(id);
    return kit && copy(kit);
  }

  /** One Item in a Kit, or undefined. */
  item(kitId, itemId) {
    const item = this.#findKit(kitId)?.items.find(i => i.id === itemId);
    return item && copy(item);
  }

  /**
   * Create a Kit: { outcome: "added", kit } or { outcome: "refused", reason }.
   * A reason is a sentence ready to show the user.
   */
  createKit(name, now) {
    const clean = cleanText(name);
    if (!clean) return refused("Give the Kit a name first.");
    const kit = { id: newId(), name: clean, createdAt: now, items: [] };
    this.#kits.push(kit);
    return { outcome: ADDED, kit: copy(kit) };
  }

  /** Rename a Kit: { outcome: "done" } or { outcome: "refused", reason }. */
  renameKit(kitId, name) {
    const kit = this.#kitOrThrow(kitId);
    const clean = cleanText(name);
    if (!clean) return refused("A Kit needs a name.");
    if (clean !== kit.name) this.#markChanged(kit);
    kit.name = clean;
    return done();
  }

  /** Set a Kit's Notes (any number of lines). Blank Notes are removed. */
  setKitNotes(kitId, notes) {
    const kit = this.#kitOrThrow(kitId);
    const clean = cleanText(notes);
    if (clean !== (kit.notes ?? "")) this.#markChanged(kit);
    if (clean) kit.notes = clean;
    else delete kit.notes;
    return done();
  }

  /** Delete a Kit and every Item in it. */
  deleteKit(kitId) {
    this.#kitOrThrow(kitId);
    this.#kits = this.#kits.filter(k => k.id !== kitId);
    return done();
  }

  /**
   * Add an Item to a Kit. Outcomes:
   * - { outcome: "added", item }
   * - { outcome: "refused", reason }: no Fields yet, a value that doesn't suit its Field, a Required
   *   Field left blank, nothing filled in at all, or a Unique Field's value already in this Kit
   * - { outcome: "needs confirming", reason, kitNames }: a Unique Field's value is already in
   *   another Kit; call again with confirmed: true to add it anyway.
   * values: { [Field id]: text }. codes: { [Field id]: code } for a Field that names its codes, the
   * code its value (a Code name) stands for. formats: { [Field id]: code format } for values read
   * from a code (kept for reference, not exported). photos: [{ id, width, height }], up to MAX_PHOTOS.
   * Each new Text value joins its Field's Pick list (except for Unique Fields).
   */
  addItem(kitId, now, { values = {}, codes = {}, formats = {}, photos = [], confirmed = false } = {}) {
    const kit = this.#kitOrThrow(kitId);
    if (!this.#fields.length) return refused("Set up your Fields in Settings first.");
    const checked = this.#checkItem(kit, values, null, confirmed, photos);
    if (checked.outcome) return checked;
    const item = { id: newId(), scannedAt: now, values: checked.values };
    this.#setExtras(item, codes, formats, photos);
    this.#growPickLists(item.values);
    kit.items.push(item);
    this.#markChanged(kit);
    return { outcome: ADDED, item: copy(item) };
  }

  /**
   * Change a saved Item's values, codes, formats and Photos (each replaces the Item's). It keeps its
   * place in scan order and its scanned-at time. Same outcomes and rules as addItem, with "done" for
   * success; a Choice it already had stays allowed even if it has since been removed from the list.
   */
  editItem(kitId, itemId, { values = {}, codes = {}, formats = {}, photos = [], confirmed = false } = {}) {
    const kit = this.#kitOrThrow(kitId);
    const item = this.#itemOrThrow(kit, itemId);
    const checked = this.#checkItem(kit, values, item, confirmed, photos);
    if (checked.outcome) return checked;
    const before = JSON.stringify([item.values, item.codes, item.photos]);
    item.values = checked.values;
    this.#setExtras(item, codes, formats, photos);
    if (JSON.stringify([item.values, item.codes, item.photos]) !== before) this.#markChanged(kit);
    this.#growPickLists(item.values);
    return done({ item: copy(item) });
  }

  /** Delete an Item from its Kit. */
  deleteItem(kitId, itemId) {
    const kit = this.#kitOrThrow(kitId);
    this.#itemOrThrow(kit, itemId);
    kit.items = kit.items.filter(i => i.id !== itemId);
    this.#markChanged(kit);
    return done();
  }

  /** Replace a Kit's own Photos (not its Items'): [{ id, width, height }], up to MAX_PHOTOS. */
  setKitPhotos(kitId, photos) {
    const kit = this.#kitOrThrow(kitId);
    const problem = photosProblem(photos);
    if (problem) return problem;
    if (JSON.stringify(kit.photos ?? []) !== JSON.stringify(photos)) this.#markChanged(kit);
    setPhotos(kit, photos);
    return done();
  }

  /** The id of every Photo of every Kit and Item: the pictures the app must keep. */
  photoIds() {
    return this.#kits.flatMap(k => [...(k.photos ?? []), ...k.items.flatMap(i => i.photos ?? [])]).map(p => p.id);
  }

  /**
   * Field values a new Item in this Kit starts with: the previous Item's, for Fields that still
   * exist, except Unique Fields and Fields in the Scan sequence (different for every Item).
   */
  startingValues(kitId) {
    const last = this.#findKit(kitId)?.items.at(-1);
    const values = this.#keptValues(last?.values ?? {});
    for (const field of this.#fields) if (field.unique || field.scan === SCAN_SEQUENCE) delete values[field.id];
    return values;
  }

  /**
   * For a Field that fills in the others: the other Field values of the latest Item (in any Kit)
   * with this value, or null if there's none. Matched by the code when there is one, else by the
   * value as typed (any case). Unique Fields aren't filled in.
   */
  valuesFilledBy(fieldId, { value, code } = {}) {
    const field = this.#findField(fieldId);
    const cleanCode = cleanText(code), typed = cleanText(value);
    if (!field.fillsIn || (!cleanCode && !typed)) return null;
    const same = i => cleanCode ? i.codes?.[fieldId] === cleanCode
      : !i.codes?.[fieldId] && i.values[fieldId] !== undefined && sameText(i.values[fieldId], typed);
    const latest = this.#kits.flatMap(k => k.items).filter(same).sort((a, b) => a.scannedAt.localeCompare(b.scannedAt)).at(-1);
    if (!latest) return null;
    const values = this.#keptValues(latest.values);
    delete values[fieldId];
    for (const f of this.#fields) if (f.unique) delete values[f.id];
    return values;
  }

  // ---- Code names --------------------------------------------------------------

  /** The name this Kit gives a code scanned into this Field, or undefined if it hasn't been asked yet. */
  codeName(kitId, fieldId, code) {
    return this.#kitOrThrow(kitId).codeNames?.[fieldId]?.[cleanText(code)];
  }

  /** The name a code was given last in this Field, in any Kit (to offer when another Kit first scans it), or "". */
  suggestedCodeName(fieldId, code) {
    const clean = cleanText(code);
    for (const kit of [...this.#kits].reverse()) {
      const name = kit.codeNames?.[fieldId]?.[clean];
      if (name !== undefined && name !== clean) return name;
    }
    return "";
  }

  /**
   * Name a code in this Kit for this Field (blank: keep the code as it is). Every Item in this Kit
   * with that code in that Field takes the name, so a typo is fixed in one place.
   */
  nameCode(kitId, fieldId, code, name) {
    const kit = this.#kitOrThrow(kitId);
    this.#findField(fieldId);
    const cleanCode = cleanText(code);
    if (!cleanCode) return refused("There's no code to name.");
    const cleanName = cleanText(name) || cleanCode;
    if (kit.codeNames?.[fieldId]?.[cleanCode] === cleanName) return done();
    kit.codeNames = { ...kit.codeNames, [fieldId]: { ...kit.codeNames?.[fieldId], [cleanCode]: cleanName } };
    for (const item of kit.items) {
      if (item.codes?.[fieldId] === cleanCode && item.values[fieldId] !== cleanName) {
        item.values[fieldId] = cleanName;
        this.#markChanged(kit);
      }
    }
    const field = this.#findField(fieldId);
    if (field.type === "text" && !field.unique) this.#addPick(field, cleanName);
    return done();
  }

  /** This Kit's named codes: [{ fieldId, field (its name), code, name, items }] for Fields that still name codes. */
  codeNames(kitId) {
    const kit = this.#kitOrThrow(kitId);
    return this.#fields.filter(f => f.namesCodes).flatMap(field => Object.entries(kit.codeNames?.[field.id] ?? {})
      .map(([code, name]) => ({ fieldId: field.id, field: field.name, code, name,
        items: kit.items.filter(i => i.codes?.[field.id] === code).length }))
      .sort((a, b) => alphabetical(a.name, b.name)));
  }

  // ---- Export status ---------------------------------------------------------

  /**
   * A Kit's Export status: { status, exportedAt }. status is "not exported" (never in an Export),
   * "exported" (unchanged since its last Export, at exportedAt) or "changed since export"
   * (its Items, Notes or name changed after that Export, or a Field changed in a way that changes
   * every Kit sheet's columns or values).
   */
  exportStatus(kitId) {
    const kit = this.#kitOrThrow(kitId);
    if (!kit.exportedAt) return { status: NOT_EXPORTED };
    return { status: kit.changedSinceExport ? CHANGED_SINCE_EXPORT : EXPORTED, exportedAt: kit.exportedAt };
  }

  /** How many Kits still need sending: not exported yet, or changed since their last Export. */
  kitsNeedingExport() {
    return this.#kits.filter(k => this.exportStatus(k.id).status !== EXPORTED).length;
  }

  /** Mark these Kits as exported now: they were just included in an Export. */
  markExported(kitIds, now) {
    for (const id of kitIds) {
      const kit = this.#kitOrThrow(id);
      kit.exportedAt = now;
      delete kit.changedSinceExport;
    }
    return done();
  }

  // ---- Fields, Choices and Pick lists ---------------------------------------

  /** The Fields in Settings order, each with its Pick list in alphabetical order (Choices as set). */
  fields() {
    return this.#fields.map(f => ({ ...copy(f), picks: [...f.picks].sort(alphabetical) }));
  }

  /** One Field, or undefined. */
  field(fieldId) {
    return this.fields().find(f => f.id === fieldId);
  }

  /** The Fields read in turn when Scan is tapped, in Settings order. */
  scanSequence() {
    return this.fields().filter(f => f.scan === SCAN_SEQUENCE);
  }

  /** A Text Field's Pick list values to offer: those containing what's typed (any case), not one already chosen. */
  matchingPicks(fieldId, typed) {
    const text = cleanText(typed).toLocaleLowerCase();
    return this.fields().find(f => f.id === fieldId).picks
      .filter(p => p.toLocaleLowerCase().includes(text) && !sameText(p, text));
  }

  /** Add a Field of this type (Text if left out), last in order: { outcome: "added", field } or refused. */
  addField(name, type = "text") {
    const clean = cleanText(name);
    const problem = this.#fieldNameProblem(clean);
    if (problem) return refused(problem);
    if (!(type in FIELD_TYPES)) throw new Error(`No Field type ${type}`);
    const field = { id: newId(), name: clean, type, picks: [], ...(type === "choice" && { choices: [] }), scan: SCAN_OFF };
    this.#fields.push(field);
    this.#markAllChanged();
    return { outcome: ADDED, field: copy(field) };
  }

  renameField(fieldId, name) {
    const field = this.#findField(fieldId);
    const clean = cleanText(name);
    const problem = this.#fieldNameProblem(clean, field);
    if (problem) return refused(problem);
    if (clean !== field.name) this.#markAllChanged();
    field.name = clean;
    return done();
  }

  /** Move a Field to a new position in Settings order (0 is first). */
  moveField(fieldId, toIndex) {
    const field = this.#findField(fieldId);
    const from = this.#fields.indexOf(field);
    this.#fields.splice(from, 1);
    const to = Math.max(0, Math.min(toIndex, this.#fields.length));
    this.#fields.splice(to, 0, field);
    if (to !== from) this.#markAllChanged();
    return done();
  }

  /** How many saved Items have a value for this Field (what removing it would delete). */
  valueCount(fieldId) {
    return this.#kits.flatMap(k => k.items).filter(i => i.values[fieldId] !== undefined).length;
  }

  /** Remove a Field. Its values go from every Item too, so they no longer appear in Exports. */
  removeField(fieldId) {
    this.#fields = this.#fields.filter(f => f.id !== fieldId);
    for (const kit of this.#kits) {
      for (const item of kit.items) {
        delete item.values[fieldId];
        if (item.codes) { delete item.codes[fieldId]; if (!Object.keys(item.codes).length) delete item.codes; }
        if (item.formats) { delete item.formats[fieldId]; if (!Object.keys(item.formats).length) delete item.formats; }
      }
      if (kit.codeNames) { delete kit.codeNames[fieldId]; if (!Object.keys(kit.codeNames).length) delete kit.codeNames; }
    }
    this.#markAllChanged();
    return done();
  }

  /**
   * Change a Field's type. Refused, naming how many saved values wouldn't fit and in which Kits,
   * if any wouldn't (so nothing is lost); Text and Long text always work. Saved values are tidied
   * to suit (a Number "1,200" becomes 1200, Yes/No becomes Yes or No as Text). A Field becoming a
   * Choice gets its saved values as its Choices. Options the new type can't have are turned off.
   */
  setFieldType(fieldId, type) {
    const field = this.#findField(fieldId);
    if (!(type in FIELD_TYPES)) throw new Error(`No Field type ${type}`);
    if (type === field.type) return done();
    const misfits = this.#kits.map(kit => ({ kit, n: kit.items.filter(i => i.values[fieldId] !== undefined && !fits(type, i.values[fieldId])).length }))
      .filter(m => m.n);
    if (misfits.length) {
      const n = misfits.reduce((sum, m) => sum + m.n, 0);
      return refused(`${plural(n, "saved value")} in ${listOf(misfits.map(m => m.kit.name))} ${n === 1 ? "isn't a" : "aren't"} `
        + `${FIELD_TYPES[type]}${n === 1 ? "" : "s"}, so ${field.name} stays ${FIELD_TYPES[field.type]}. Change or remove ${n === 1 ? "it" : "them"} first.`);
    }
    const from = field.type;
    field.type = type;
    if (type === "choice") field.choices = [...(field.choices ?? [])];
    for (const item of this.#kits.flatMap(k => k.items)) {
      const value = item.values[fieldId];
      if (value === undefined) continue;
      let next = value;
      if (type === "number") next = String(Number(value.replace(/[\s,]/g, "")));
      else if (type === "yesno") next = YES.test(value) ? "yes" : "";
      else if (from === "yesno") next = "Yes";
      if (type === "choice" && !field.choices.some(c => sameText(c, next))) field.choices.push(next);
      if (type === "choice") next = field.choices.find(c => sameText(c, next));
      if (next) item.values[fieldId] = next; else delete item.values[fieldId];
    }
    const allowed = optionsFor(type);
    if (!allowed.scan) field.scan = SCAN_OFF;
    for (const option of ["required", "unique", "namesCodes", "fillsIn"]) if (!allowed[option]) delete field[option];
    this.#markAllChanged();
    return done();
  }

  /**
   * Change how a Field works: { scan, required, unique, namesCodes, fillsIn } (any of them).
   * Refused for an option its type can't have. Naming codes changes the Export's columns.
   */
  setFieldOptions(fieldId, options) {
    const field = this.#findField(fieldId);
    const allowed = optionsFor(field.type);
    if ("scan" in options) {
      if (!SCAN_SETTINGS.includes(options.scan)) throw new Error(`No scan setting ${options.scan}`);
      if (options.scan !== SCAN_OFF && !allowed.scan) return refused(`A ${FIELD_TYPES[field.type]} Field can't be scanned.`);
      field.scan = options.scan;
    }
    for (const option of ["required", "unique", "namesCodes", "fillsIn"]) {
      if (!(option in options)) continue;
      if (options[option] && !allowed[option]) return refused(`A ${FIELD_TYPES[field.type]} Field can't have that option.`);
      if (option === "namesCodes" && Boolean(options[option]) !== Boolean(field.namesCodes)) this.#markAllChanged();
      if (options[option]) field[option] = true; else delete field[option];
    }
    return done();
  }

  /** Add a Choice to a Choice Field's list. */
  addChoice(fieldId, value) {
    const field = this.#findField(fieldId);
    const clean = cleanText(value);
    if (!clean) return refused("A Choice can't be blank.");
    if (field.choices.some(c => sameText(c, clean))) return refused(`${clean} is already a Choice.`);
    field.choices.push(clean);
    return done();
  }

  /** Rename a Choice: the Items that have it change too. */
  renameChoice(fieldId, value, newValue) {
    const field = this.#findField(fieldId);
    const clean = cleanText(newValue);
    if (!clean) return refused("A Choice can't be blank.");
    if (field.choices.some(c => c !== value && sameText(c, clean))) return refused(`${clean} is already a Choice.`);
    field.choices = field.choices.map(c => c === value ? clean : c);
    for (const kit of this.#kits) {
      for (const item of kit.items) {
        if (item.values[fieldId] === value && value !== clean) { item.values[fieldId] = clean; this.#markChanged(kit); }
      }
    }
    return done();
  }

  /** Remove a Choice from the list. Items that have it keep it. */
  removeChoice(fieldId, value) {
    const field = this.#findField(fieldId);
    field.choices = field.choices.filter(c => c !== value);
    return done();
  }

  /** Rename a Pick list value. Items already saved keep the old value. */
  renamePick(fieldId, value, newValue) {
    const field = this.#findField(fieldId);
    const clean = cleanText(newValue);
    if (!clean) return refused("A Pick list value can't be blank.");
    const others = field.picks.filter(p => p !== value);
    field.picks = others.some(p => sameText(p, clean)) ? others : [...others, clean];
    return done();
  }

  /** Remove a Pick list value. Items already saved keep it. */
  removePick(fieldId, value) {
    const field = this.#findField(fieldId);
    field.picks = field.picks.filter(p => p !== value);
    return done();
  }

  // ---- Settings ----------------------------------------------------------------

  /** The Settings: Fields (types, options, Pick lists and Choices), by name. Never any Kits. */
  settings() {
    return { fields: this.fields().map(({ id, ...field }) => field) };
  }

  /**
   * Merge loaded Settings into these: Fields are matched by name; missing Fields are added with
   * their type and options, and missing Pick list values and Choices are added. Nothing is removed,
   * a Field here keeps its own type and options, and Kits are never touched. (Settings from before
   * Fields had types are all Text, Scannable ones with a Scan button.)
   * { outcome: "done", added: { fields, values } } or { outcome: "refused", reason }.
   */
  mergeSettings(settings) {
    const incoming = settings?.fields;
    const valid = Array.isArray(incoming) && incoming.every(f => typeof f?.name === "string"
      && (f.type === undefined || f.type in FIELD_TYPES)
      && [f.picks, f.choices].every(list => list === undefined || (Array.isArray(list) && list.every(isText))));
    if (!valid) return refused("That isn't a scanit Settings file.");
    const added = { fields: 0, values: 0 };
    for (const theirs of incoming) {
      const clean = cleanText(theirs.name);
      if (!clean) continue;
      let field = this.#fields.find(f => sameText(f.name, clean));
      if (!field) {
        const type = theirs.type ?? "text";
        const allowed = optionsFor(type);
        const scan = theirs.type === undefined ? (theirs.scannable ? SCAN_BUTTON : SCAN_OFF)
          : SCAN_SETTINGS.includes(theirs.scan) && allowed.scan ? theirs.scan : SCAN_OFF;
        field = { id: newId(), name: clean, type, picks: [], ...(type === "choice" && { choices: [] }), scan };
        for (const option of ["required", "unique", "namesCodes", "fillsIn"]) if (theirs[option] === true && allowed[option]) field[option] = true;
        this.#fields.push(field);
        this.#markAllChanged();
        added.fields++;
      }
      for (const value of theirs.picks ?? []) if (this.#addPick(field, value)) added.values++;
      if (field.type === "choice") {
        for (const value of theirs.choices ?? []) {
          const c = cleanText(value);
          if (c && !field.choices.some(x => sameText(x, c))) { field.choices.push(c); added.values++; }
        }
      }
    }
    return done({ added });
  }

  // ---- Dataset -----------------------------------------------------------------

  /**
   * Check a loaded dataset (every Kit, Item, Field and Pick list, as toJSON gives them, or as an
   * earlier version of scanit did) before it's added or used to replace this record.
   * { outcome: "done", kits, items } (counts) or "refused".
   */
  static checkDataset(doc) {
    if (!isDataset(doc)) return refused("That isn't a scanit dataset file, or it's damaged.");
    return done({ kits: doc.kits.length, items: doc.kits.reduce((n, k) => n + k.items.length, 0) });
  }

  /**
   * Add a checked dataset to this record: its Kits are added as new Kits (one whose name is
   * already used gets "(imported)" after it), with their Items, Notes, Code names and Photos but
   * not their Export marks. Its Fields are matched by name and type; a Field with no match here is
   * added (as "name (imported)" if the name is taken by a Field of another type), and missing Pick
   * list values and Choices are added. Nothing here is removed.
   * { outcome: "done", kits, items, fields, photoIds } (counts added, and { [their Photo id]: new id }
   * for storing the pictures) or "refused".
   */
  addDataset(doc) {
    const check = KitRecord.checkDataset(doc);
    if (check.outcome === REFUSED) return check;
    doc = new KitRecord(doc).toJSON(); // an earlier version's file has a built-in Model and Serial
    const photoIds = {};
    const photos = list => list?.length ? { photos: list.map(p => ({ ...p, id: (photoIds[p.id] ??= newId()) })) } : {};
    // Their Field ids -> ours, adding Fields we don't have.
    const fieldIds = {};
    let fields = 0;
    for (const theirs of doc.fields) {
      const name = cleanText(theirs.name);
      if (!name) continue;
      let mine = this.#fields.find(f => sameText(f.name, name) && f.type === theirs.type);
      if (!mine) {
        const { id, picks, choices, ...rest } = theirs;
        mine = { ...copy(rest), id: newId(), name: this.#fields.some(f => sameText(f.name, name)) ? this.#freeName(`${name} (imported)`) : name,
          picks: [], ...(theirs.type === "choice" && { choices: [] }) };
        this.#fields.push(mine);
        this.#markAllChanged();
        fields++;
      }
      for (const value of theirs.picks) this.#addPick(mine, value);
      for (const value of theirs.choices ?? []) if (mine.choices && !mine.choices.some(c => sameText(c, value))) mine.choices.push(value);
      fieldIds[theirs.id] = mine.id;
    }
    const remap = map => {
      const out = {};
      for (const [id, value] of Object.entries(map ?? {})) if (fieldIds[id]) out[fieldIds[id]] = value;
      return out;
    };
    for (const kit of doc.kits) {
      const codeNames = remap(kit.codeNames);
      this.#kits.push({
        id: newId(), name: this.#importedName(cleanText(kit.name)), createdAt: kit.createdAt,
        ...(cleanText(kit.notes) && { notes: cleanText(kit.notes) }),
        ...(Object.keys(codeNames).length && { codeNames }),
        ...photos(kit.photos),
        items: kit.items.map(item => {
          const values = this.#keptValues(remap(item.values));
          this.#growPickLists(values);
          const added = { id: newId(), scannedAt: item.scannedAt, values };
          const codes = remap(item.codes), formats = remap(item.formats);
          if (Object.keys(codes).length) added.codes = codes;
          if (Object.keys(formats).length) added.formats = formats;
          return { ...added, ...photos(item.photos) };
        }),
      });
    }
    return done({ kits: check.kits, items: check.items, fields, photoIds });
  }

  /** A Kit name not already used: the name itself, else "name (imported)", "name (imported 2)"... */
  #importedName(name) {
    const used = n => this.#kits.some(k => sameText(k.name, n));
    if (!used(name)) return name;
    for (let i = 1; ; i++) {
      const candidate = `${name} (imported${i > 1 ? ` ${i}` : ""})`;
      if (!used(candidate)) return candidate;
    }
  }

  /** A Field name not already used: this one, else with " 2", " 3"... after it. */
  #freeName(name) {
    const used = n => this.#fields.some(f => sameText(f.name, n));
    if (!used(name)) return name;
    for (let i = 2; ; i++) if (!used(`${name} ${i}`)) return `${name} ${i}`;
  }

  // ---- Inside ------------------------------------------------------------------

  #findKit(id) {
    return this.#kits.find(k => k.id === id);
  }

  /** Note that a Kit changed since its Export (if it has one): its next Export would look different. */
  #markChanged(kit) {
    if (kit.exportedAt) kit.changedSinceExport = true;
  }

  /** A change to the Fields alters every Kit sheet's columns, so every Kit has changed. */
  #markAllChanged() {
    for (const kit of this.#kits) this.#markChanged(kit);
  }

  #kitOrThrow(id) {
    const kit = this.#findKit(id);
    if (!kit) throw new Error(`No Kit with id ${id}`);
    return kit;
  }

  #itemOrThrow(kit, id) {
    const item = kit.items.find(i => i.id === id);
    if (!item) throw new Error(`No Item with id ${id} in Kit ${kit.id}`);
    return item;
  }

  /**
   * The values for an Item, checked against every rule: { values } (cleaned, blanks left out), or an
   * outcome to return (refused, or needs confirming). except: the Item being edited.
   */
  #checkItem(kit, raw, except, confirmed, photos) {
    const problem = photosProblem(photos);
    if (problem) return problem;
    const values = {};
    for (const field of this.#fields) {
      const given = raw[field.id];
      if (given === undefined || given === null || given === "" || given === false) continue;
      // A Choice the Item already had stays, even if it's no longer on the list.
      if (field.type === "choice" && except && cleanText(given) === except.values[field.id]) { values[field.id] = except.values[field.id]; continue; }
      const cleaned = cleanFor(field, given);
      if (cleaned.problem) return refused(cleaned.problem);
      if (cleaned.value) values[field.id] = cleaned.value;
    }
    const missing = this.#fields.find(f => f.required && !values[f.id]);
    if (missing) return refused(`${missing.name} is required: fill it in, then Save.`);
    if (!Object.keys(values).length) return refused("Fill in at least one Field, then Save.");
    return this.#uniqueProblem(kit, values, except, confirmed) ?? { values };
  }

  /**
   * Why these values can't be saved to this Kit as they stand (a Unique Field's value already in
   * it, or in another Kit and not yet confirmed), or null if they can. Values match exactly (after
   * trimming): serial numbers can differ by case alone. An Item being edited doesn't count as a
   * duplicate of itself, and a value it already had isn't asked about again.
   */
  #uniqueProblem(kit, values, except, confirmed) {
    const elsewhere = new Set();
    let asked = "";
    for (const field of this.#fields.filter(f => f.unique)) {
      const value = values[field.id];
      if (value === undefined) continue;
      if (kit.items.some(i => i !== except && i.values[field.id] === value)) {
        return refused(`${value} is already in this Kit, so it wasn't saved again.`);
      }
      if (confirmed || except?.values[field.id] === value) continue;
      const kits = this.#kits.filter(k => k !== kit && k.items.some(i => i.values[field.id] === value));
      if (kits.length) { kits.forEach(k => elsewhere.add(k.name)); asked ||= value; }
    }
    if (!elsewhere.size) return null;
    const kitNames = [...elsewhere];
    return { outcome: NEEDS_CONFIRMING, kitNames, reason: `${asked} is already in ${listOf(kitNames)}. Save it in ${kit.name} as well?` };
  }

  /** Set an Item's codes (for Fields naming codes, with a value), formats (for Fields with a value) and Photos. */
  #setExtras(item, codes, formats, photos) {
    const keep = (map, allowed) => Object.fromEntries(Object.entries(map ?? {})
      .filter(([id, v]) => cleanText(v) && item.values[id] !== undefined && allowed(this.#fields.find(f => f.id === id)))
      .map(([id, v]) => [id, cleanText(v)]));
    const c = keep(codes, f => f?.namesCodes), fm = keep(formats, f => Boolean(f));
    if (Object.keys(c).length) item.codes = c; else delete item.codes;
    if (Object.keys(fm).length) item.formats = fm; else delete item.formats;
    setPhotos(item, photos);
  }

  #findField(id) {
    const field = this.#fields.find(f => f.id === id);
    if (!field) throw new Error(`No Field with id ${id}`);
    return field;
  }

  #fieldNameProblem(name, except) {
    if (!name) return "Give the Field a name first.";
    if (this.#fields.some(f => f !== except && sameText(f.name, name))) return `There's already a Field called ${name}.`;
    return null;
  }

  /** Keep only non-blank values for Fields that exist. */
  #keptValues(values) {
    const kept = {};
    for (const field of this.#fields) if (values[field.id] !== undefined && values[field.id] !== "") kept[field.id] = values[field.id];
    return kept;
  }

  /** Each new Text value joins its Field's Pick list, except a Unique Field's (no use offering a Serial again). */
  #growPickLists(values) {
    for (const field of this.#fields) if (field.type === "text" && !field.unique && values[field.id]) this.#addPick(field, values[field.id]);
  }

  /** Add a value to a Field's Pick list unless it's already there (ignoring case). True if added. */
  #addPick(field, value) {
    const clean = cleanText(value);
    if (!clean || field.picks.some(p => sameText(p, clean))) return false;
    field.picks.push(clean);
    return true;
  }
}

// ---- Helpers ----------------------------------------------------------------------

function setPhotos(holder, photos) {
  if (photos.length) holder.photos = photos.map(({ id, width, height }) => ({ id, width, height }));
  else delete holder.photos;
}

function photosProblem(photos) {
  if (!Array.isArray(photos) || !photos.every(isPhoto)) throw new Error("Photos must be [{ id, width, height }]");
  return photos.length > MAX_PHOTOS ? refused(`Up to ${MAX_PHOTOS} Photos fit. Delete one to add another.`) : null;
}

/** A value as people see it: Yes or No for a Yes/No Field, the value itself otherwise. */
export function shownValue(field, value) {
  if (field.type === "yesno") return value === "yes" ? "Yes" : "No";
  return value ?? "";
}
