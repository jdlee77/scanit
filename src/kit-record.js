// Kit record: every rule about Kits, Items, Models, Photos, Fields and Pick lists lives here.
// Pure: no page, camera or storage access. The caller passes in the time ("now"),
// and the whole record turns into one plain JSON document for the Store.

const newId = () => globalThis.crypto.randomUUID();
const copy = value => structuredClone(value);
const cleanText = value => String(value ?? "").trim();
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

/** The most Photos an Item, or a Kit, can hold. */
export const MAX_PHOTOS = 5;
// Model and Serial are part of every Item, so no Field may take their names.
const BUILT_IN = ["Model", "Model code", "Serial"];

// ---- Checking a dataset's shape (it may come from a file) ---------------------------
const isText = v => typeof v === "string";
const isOptional = (v, check) => v === undefined || check(v);
const isTextMap = v => v !== null && typeof v === "object" && !Array.isArray(v) && Object.values(v).every(isText);
const isPhoto = p => p && isText(p.id) && Number.isFinite(p.width) && Number.isFinite(p.height);
const isPhotos = v => Array.isArray(v) && v.length <= MAX_PHOTOS && v.every(isPhoto);
const isItem = i => i && isText(i.id) && isText(i.serial) && cleanText(i.serial) && isText(i.scannedAt)
  && isOptional(i.format, isText) && isOptional(i.values, isTextMap)
  && isOptional(i.model, isText) && isOptional(i.modelCode, isText) && isOptional(i.photos, isPhotos);
const isKit = k => k && isText(k.id) && isText(k.name) && cleanText(k.name) && isText(k.createdAt)
  && isOptional(k.notes, isText) && Array.isArray(k.items) && k.items.every(isItem)
  && isOptional(k.modelNames, isTextMap) && isOptional(k.photos, isPhotos);
const isField = f => f && isText(f.id) && isText(f.name) && Array.isArray(f.picks) && f.picks.every(isText)
  && isOptional(f.scannable, v => typeof v === "boolean");
/** Whether doc is a whole record, as toJSON gives it. */
const isDataset = doc => doc && Array.isArray(doc.kits) && doc.kits.every(isKit) && Array.isArray(doc.fields) && doc.fields.every(isField);

export class KitRecord {
  #kits;
  #fields; // [{ id, name, picks: [value], scannable? }], in Settings order
  // A Kit: { id, name, createdAt, notes?, items, modelNames?: { [Model code]: name }, photos?, exportedAt?, changedSinceExport? }
  // An Item: { id, serial, scannedAt, format?, model?, modelCode?, values, photos? }
  // A Photo (of an Item or Kit): { id, width, height }; the picture itself is kept by the app, by id.

  constructor(doc) {
    this.#kits = copy(doc?.kits ?? []);
    this.#fields = copy(doc?.fields ?? []);
    this.#modelFieldToModel();
  }

  /**
   * Before Model was built in, it could be a Field called Model: move its values into each Item's
   * Model (where the Item has none) and remove the Field, so Model never shows twice.
   */
  #modelFieldToModel() {
    const old = this.#fields.find(f => sameText(cleanText(f.name), "Model"));
    if (!old) return;
    for (const kit of this.#kits) {
      for (const item of kit.items) {
        const value = cleanText(item.values?.[old.id]);
        if (value && !cleanText(item.model)) item.model = value;
        delete item.values?.[old.id];
      }
    }
    this.#fields = this.#fields.filter(f => f !== old);
    this.#markAllChanged();
  }

  static fromJSON(doc) {
    return new KitRecord(doc);
  }

  toJSON() {
    return { kits: copy(this.#kits), fields: copy(this.#fields) };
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
   * - { outcome: "refused", reason }: no Serial, or the Serial is already in this Kit
   * - { outcome: "needs confirming", reason, kitNames }: the Serial is already in another Kit;
   *   call again with confirmed: true to add it anyway.
   * format: the code format the Serial was read from (kept for reference, not exported);
   * leave it out for a typed Serial. values: { [fieldId]: text }; only the Serial is required.
   * model: the Model as shown; modelCode: the code it was scanned from, if it was (see nameModel).
   * photos: [{ id, width, height }], up to MAX_PHOTOS.
   * Each new value joins its Field's Pick list.
   */
  addItem(kitId, serial, now, { format, values = {}, confirmed = false, model, modelCode, photos = [] } = {}) {
    const kit = this.#kitOrThrow(kitId);
    const clean = cleanText(serial);
    const problem = this.#serialProblem(kit, clean, null, confirmed) ?? photosProblem(photos);
    if (problem) return problem;
    const item = { id: newId(), serial: clean, scannedAt: now, values: this.#cleanValues(values), ...(format && { format }) };
    setModel(item, model, modelCode);
    setPhotos(item, photos);
    this.#growPickLists(item.values);
    kit.items.push(item);
    this.#markChanged(kit);
    return { outcome: ADDED, item: copy(item) };
  }

  /**
   * Change a saved Item's Serial and Field values. It keeps its place in scan order and its
   * scanned-at time. Same outcomes and duplicate rules as addItem, with "done" for success.
   * A changed Serial no longer counts as read from a code, so its format is dropped.
   * model, modelCode and photos replace the Item's (left out: none).
   */
  editItem(kitId, itemId, serial, { values = {}, confirmed = false, model, modelCode, photos = [] } = {}) {
    const kit = this.#kitOrThrow(kitId);
    const item = this.#itemOrThrow(kit, itemId);
    const clean = cleanText(serial);
    const problem = this.#serialProblem(kit, clean, item, confirmed) ?? photosProblem(photos);
    if (problem) return problem;
    const newValues = this.#cleanValues(values);
    const before = JSON.stringify([item.model, item.modelCode, item.photos ?? []]);
    setModel(item, model, modelCode);
    setPhotos(item, photos);
    if (clean !== item.serial || JSON.stringify(newValues) !== JSON.stringify(this.#cleanValues(item.values ?? {}))
      || JSON.stringify([item.model, item.modelCode, item.photos ?? []]) !== before) {
      this.#markChanged(kit);
    }
    if (clean !== item.serial) delete item.format;
    item.serial = clean;
    item.values = newValues;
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

  // ---- Models ------------------------------------------------------------------

  /**
   * The name this Kit gives a scanned Model code, or undefined if it hasn't been asked yet.
   * (A code kept as it is has itself as its name.)
   */
  modelName(kitId, code) {
    return this.#kitOrThrow(kitId).modelNames?.[cleanText(code)];
  }

  /** The name a Model code was given last, in any Kit (to offer when another Kit first scans it), or "". */
  suggestedModelName(code) {
    const clean = cleanText(code);
    for (const kit of [...this.#kits].reverse()) {
      const name = kit.modelNames?.[clean];
      if (name !== undefined && name !== clean) return name;
    }
    return "";
  }

  /**
   * Name a Model code in this Kit (blank: keep the code as the name). Every Item in this Kit
   * scanned with that code takes the name, so a typo is fixed in one place.
   */
  nameModel(kitId, code, name) {
    const kit = this.#kitOrThrow(kitId);
    const cleanCode = cleanText(code);
    if (!cleanCode) return refused("There's no Model code to name.");
    const cleanName = cleanText(name) || cleanCode;
    if (kit.modelNames?.[cleanCode] === cleanName) return done();
    kit.modelNames = { ...kit.modelNames, [cleanCode]: cleanName };
    for (const item of kit.items) {
      if (item.modelCode === cleanCode && item.model !== cleanName) { item.model = cleanName; this.#markChanged(kit); }
    }
    return done();
  }

  /** This Kit's named Model codes: [{ code, name, items }] (items: how many of its Items have it), by name. */
  modelNames(kitId) {
    const kit = this.#kitOrThrow(kitId);
    return Object.entries(kit.modelNames ?? {})
      .map(([code, name]) => ({ code, name, items: kit.items.filter(i => i.modelCode === code).length }))
      .sort((a, b) => alphabetical(a.name, b.name));
  }

  /**
   * The Field values of the latest Item (in any Kit) with this Model, for a new Item to start with,
   * or null if there's none. Matched by Model code when there is one, else by the Model as typed (any case).
   */
  valuesForModel({ model, modelCode } = {}) {
    const code = cleanText(modelCode), typed = cleanText(model);
    if (!code && !typed) return null;
    const same = i => code ? i.modelCode === code : !i.modelCode && sameText(cleanText(i.model), typed);
    const latest = this.#kits.flatMap(k => k.items).filter(same)
      .sort((a, b) => a.scannedAt.localeCompare(b.scannedAt)).at(-1);
    return latest ? this.#cleanValues(latest.values ?? {}) : null;
  }

  /** Models recorded before to offer while one is typed: those containing what's typed, alphabetical. */
  matchingModels(typed) {
    const text = cleanText(typed);
    const models = new Map();
    for (const kit of this.#kits) for (const item of kit.items) {
      const model = cleanText(item.model);
      if (model) models.set(model.toLocaleLowerCase(), model);
    }
    return [...models.values()]
      .filter(m => m.toLocaleLowerCase().includes(text.toLocaleLowerCase()) && !sameText(m, text))
      .sort(alphabetical);
  }

  // ---- Export status ---------------------------------------------------------

  /**
   * A Kit's Export status: { status, exportedAt }. status is "not exported" (never in an Export),
   * "exported" (unchanged since its last Export, at exportedAt) or "changed since export"
   * (its Items, Notes or name changed after that Export, or a Field was added, renamed, moved or
   * removed, which changes every Kit sheet's columns).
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

  /** Field values a new Item in this Kit starts with: the previous Item's, for Fields that still exist. */
  startingValues(kitId) {
    const last = this.#findKit(kitId)?.items.at(-1);
    return this.#cleanValues(last?.values ?? {});
  }

  // ---- Fields and Pick lists -----------------------------------------------

  /** The Fields in Settings order, each with its Pick list in alphabetical order. */
  fields() {
    return this.#fields.map(f => ({ ...copy(f), picks: [...f.picks].sort(alphabetical) }));
  }

  /** A Field's Pick list values to offer: those containing what's typed (any case), not one already chosen. */
  matchingPicks(fieldId, typed) {
    const text = cleanText(typed).toLocaleLowerCase();
    return this.fields().find(f => f.id === fieldId).picks
      .filter(p => p.toLocaleLowerCase().includes(text) && !sameText(p, text));
  }

  addField(name) {
    const clean = cleanText(name);
    const problem = this.#fieldNameProblem(clean);
    if (problem) return refused(problem);
    const field = { id: newId(), name: clean, picks: [] };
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

  /** Mark a Field Scannable (its value can be scanned as well as typed), or not. */
  setScannable(fieldId, scannable) {
    const field = this.#findField(fieldId);
    if (scannable) field.scannable = true;
    else delete field.scannable;
    return done();
  }

  /** Remove a Field. Its values go from every Item too, so they no longer appear in Exports. */
  removeField(fieldId) {
    this.#fields = this.#fields.filter(f => f.id !== fieldId);
    for (const kit of this.#kits) for (const item of kit.items) delete item.values?.[fieldId];
    this.#markAllChanged();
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

  /** The Settings: Fields (and which are Scannable) and their Pick lists, by name. Never any Kits. */
  settings() {
    return { fields: this.fields().map(({ name, picks, scannable }) => ({ name, picks, ...(scannable && { scannable }) })) };
  }

  /**
   * Merge loaded Settings into these: Fields are matched by name; missing Fields and Pick list
   * values are added, and a Field Scannable there becomes Scannable here; nothing is removed, and
   * Kits are never touched. (A Field called Model, from before Model was built in, is skipped.)
   * { outcome: "done", added: { fields, values } } or { outcome: "refused", reason }.
   */
  mergeSettings(settings) {
    const incoming = settings?.fields;
    const valid = Array.isArray(incoming) && incoming.every(f =>
      typeof f?.name === "string" && (f.picks === undefined || (Array.isArray(f.picks) && f.picks.every(p => typeof p === "string"))));
    if (!valid) return refused("That isn't a scanit Settings file.");
    const added = { fields: 0, values: 0 };
    for (const { name, picks = [], scannable } of incoming) {
      const clean = cleanText(name);
      if (!clean || BUILT_IN.some(b => sameText(b, clean))) continue;
      let field = this.#fields.find(f => sameText(f.name, clean));
      if (!field) {
        field = { id: newId(), name: clean, picks: [] };
        this.#fields.push(field);
        this.#markAllChanged();
        added.fields++;
      }
      for (const value of picks) if (this.#addPick(field, value)) added.values++;
      if (scannable === true) field.scannable = true;
    }
    return done({ added });
  }

  // ---- Dataset -----------------------------------------------------------------

  /**
   * Check a loaded dataset (every Kit, Item, Field and Pick list, as toJSON gives them) before it's
   * added or used to replace this record. { outcome: "done", kits, items } (counts) or "refused".
   */
  static checkDataset(doc) {
    if (!isDataset(doc)) return refused("That isn't a scanit dataset file, or it's damaged.");
    return done({ kits: doc.kits.length, items: doc.kits.reduce((n, k) => n + k.items.length, 0) });
  }

  /**
   * Add a checked dataset to this record: its Kits are added as new Kits (one whose name is
   * already used gets "(imported)" after it), with their Items and Notes but not their Export
   * marks; its Fields are matched by name, and missing Fields and Pick list values are added.
   * Nothing here is removed. { outcome: "done", kits, items, fields, photoIds } (counts added, and
   * { [their Photo id]: new id } for storing the pictures) or "refused".
   */
  addDataset(doc) {
    const check = KitRecord.checkDataset(doc);
    if (check.outcome === REFUSED) return check;
    doc = new KitRecord(doc).toJSON(); // a file from before Model was built in may have a Model Field
    // Their Photo ids -> new ones, so each added Photo is a picture of its own (photoIds in the result).
    const photoIds = {};
    const photos = list => list?.length ? { photos: list.map(p => ({ ...p, id: (photoIds[p.id] ??= newId()) })) } : {};
    // Their Field ids -> ours, adding Fields we don't have.
    const fieldIds = {};
    let fields = 0;
    for (const theirs of doc.fields) {
      const name = cleanText(theirs.name);
      if (!name) continue;
      let mine = this.#fields.find(f => sameText(f.name, name));
      if (!mine) {
        mine = { id: newId(), name, picks: [], ...(theirs.scannable && { scannable: true }) };
        this.#fields.push(mine);
        this.#markAllChanged();
        fields++;
      }
      for (const value of theirs.picks) this.#addPick(mine, value);
      fieldIds[theirs.id] = mine.id;
    }
    for (const kit of doc.kits) {
      this.#kits.push({
        id: newId(), name: this.#importedName(cleanText(kit.name)), createdAt: kit.createdAt,
        ...(cleanText(kit.notes) && { notes: cleanText(kit.notes) }),
        ...(kit.modelNames && Object.keys(kit.modelNames).length && { modelNames: { ...kit.modelNames } }),
        ...photos(kit.photos),
        items: kit.items.map(item => {
          const values = {};
          for (const [id, value] of Object.entries(item.values ?? {})) if (fieldIds[id] && cleanText(value)) values[fieldIds[id]] = cleanText(value);
          this.#growPickLists(values);
          const added = { id: newId(), serial: item.serial, scannedAt: item.scannedAt, ...(item.format && { format: item.format }), values };
          setModel(added, item.model, item.modelCode);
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
   * Why this Serial can't be saved to this Kit as it stands, or null if it can.
   * A Serial matches only exactly (after trimming): serial numbers can differ by case alone.
   * except: the Item being edited, which doesn't count as a duplicate of itself, and whose
   * unchanged Serial isn't asked about again.
   */
  #serialProblem(kit, serial, except, confirmed) {
    if (!serial) return refused("A Serial is required: type one in, then Save.");
    if (kit.items.some(i => i !== except && i.serial === serial)) {
      return refused(`${serial} is already in this Kit, so it wasn't saved again.`);
    }
    // An Item whose Serial isn't changing was already confirmed (or wasn't a duplicate) when saved.
    if (confirmed || except?.serial === serial) return null;
    const kitNames = this.#kits.filter(k => k !== kit && k.items.some(i => i.serial === serial)).map(k => k.name);
    if (kitNames.length) {
      return { outcome: NEEDS_CONFIRMING, kitNames,
        reason: `${serial} is already in ${listOf(kitNames)}. Save it in ${kit.name} as well?` };
    }
    return null;
  }

  #findField(id) {
    const field = this.#fields.find(f => f.id === id);
    if (!field) throw new Error(`No Field with id ${id}`);
    return field;
  }

  #fieldNameProblem(name, except) {
    if (!name) return "Give the Field a name first.";
    const builtIn = BUILT_IN.find(b => sameText(b, name));
    if (builtIn) return `Every Item already has a ${builtIn}, so it can't be a Field too.`;
    if (this.#fields.some(f => f !== except && sameText(f.name, name))) return `There's already a Field called ${name}.`;
    return null;
  }

  /** Keep only non-blank values for Fields that exist, trimmed. */
  #cleanValues(values) {
    const clean = {};
    for (const field of this.#fields) {
      const value = cleanText(values[field.id]);
      if (value) clean[field.id] = value;
    }
    return clean;
  }

  #growPickLists(values) {
    for (const field of this.#fields) if (values[field.id]) this.#addPick(field, values[field.id]);
  }

  /** Add a value to a Field's Pick list unless it's already there (ignoring case). True if added. */
  #addPick(field, value) {
    const clean = cleanText(value);
    if (!clean || field.picks.some(p => sameText(p, clean))) return false;
    field.picks.push(clean);
    return true;
  }
}

// ---- Item and Kit helpers --------------------------------------------------------

/** Set (or, if blank, remove) an Item's Model, and the code it was scanned from. */
function setModel(item, model, modelCode) {
  const name = cleanText(model), code = cleanText(modelCode);
  if (name || code) item.model = name || code; else delete item.model;
  if (code) item.modelCode = code; else delete item.modelCode;
}

function setPhotos(holder, photos) {
  if (photos.length) holder.photos = photos.map(({ id, width, height }) => ({ id, width, height }));
  else delete holder.photos;
}

function photosProblem(photos) {
  if (!Array.isArray(photos) || !photos.every(isPhoto)) throw new Error("Photos must be [{ id, width, height }]");
  return photos.length > MAX_PHOTOS ? refused(`Up to ${MAX_PHOTOS} Photos fit. Delete one to add another.`) : null;
}
