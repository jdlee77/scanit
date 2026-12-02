// Fields set up by the user: types, options (scan setting, Required, Unique, Name its codes, Fills
// in the others), Choices, Code names, and records from before Fields had types.
process.env.TZ = "UTC";
import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { KitRecord, REFUSED, DONE, ADDED, NEEDS_CONFIRMING, MAX_PHOTOS, EXPORTED, CHANGED_SINCE_EXPORT } from "../../src/kit-record.js";
import { buildExport, encodeXlsx } from "../../src/export-builder.js";

const NOW = "2026-12-02T17:00:00.000Z";
const LATER = "2026-12-02T18:00:00.000Z";
const CODE = "H18UCF9PW6AN";

/** A record with these Fields ({ name: [type, options] }) and a Kit; returns { record, kit, f: { name: id } }. */
function setUp(spec) {
  const record = new KitRecord();
  const f = {};
  for (const [name, [type = "text", options = {}] = []] of Object.entries(spec)) {
    f[name] = record.addField(name, type).field.id;
    assert.equal(record.setFieldOptions(f[name], options).outcome, DONE, name);
  }
  const { kit } = record.createKit("Radio Cache 3", NOW);
  return { record, kit, f };
}

const radios = () => setUp({
  Model: ["text", { scan: "sequence", namesCodes: true, fillsIn: true }],
  Serial: ["text", { scan: "sequence", required: true, unique: true }],
  Make: [],
  "Asset Tag": ["text", { scan: "button", unique: true }],
});

test("a new record has no Fields, and nothing can be recorded until there are some", () => {
  const record = new KitRecord();
  assert.deepEqual(record.fields(), []);
  const { kit } = record.createKit("K", NOW);
  const result = record.addItem(kit.id, NOW, { values: { anything: "x" } });
  assert.equal(result.outcome, REFUSED);
  assert.match(result.reason, /Set up your Fields in Settings first/);
});

test("each Field type cleans and checks its values", () => {
  const { record, kit, f } = setUp({ Count: ["number"], Bought: ["date"], Charged: ["yesno"], Condition: ["choice"], Notes: ["longtext"], Tag: [] });
  record.addChoice(f.Condition, "Good");
  record.addChoice(f.Condition, "Broken");
  const { item } = record.addItem(kit.id, NOW, { values: {
    [f.Count]: " 1,200 ", [f.Bought]: "2026-03-01", [f.Charged]: true, [f.Condition]: "broken", [f.Notes]: " Cracked\r\nscreen ", [f.Tag]: " A1 " } });
  assert.deepEqual(item.values, { [f.Count]: "1200", [f.Bought]: "2026-03-01", [f.Charged]: "yes", [f.Condition]: "Broken", [f.Notes]: "Cracked\nscreen", [f.Tag]: "A1" });

  for (const [values, reason] of [
    [{ [f.Count]: "twelve" }, /Count must be a number/],
    [{ [f.Count]: "-3.5", [f.Bought]: "2026-02-30" }, /Bought must be a date/],
    [{ [f.Condition]: "Lost" }, /Lost isn't one of the Condition Choices/],
  ]) {
    const result = record.addItem(kit.id, NOW, { values });
    assert.equal(result.outcome, REFUSED);
    assert.match(result.reason, reason);
  }
  assert.equal(record.addItem(kit.id, NOW, { values: { [f.Count]: "-3.5", [f.Charged]: false } }).item.values[f.Count], "-3.5");
  assert.equal(record.addItem(kit.id, NOW, { values: { [f.Charged]: "no" } }).outcome, REFUSED, "an unticked Yes/No alone is nothing filled in");
});

test("Required Fields must be filled in, and an Item needs at least one value", () => {
  const { record, kit, f } = radios();
  let result = record.addItem(kit.id, NOW, { values: { [f.Make]: "Motorola" } });
  assert.equal(result.outcome, REFUSED);
  assert.match(result.reason, /Serial is required/);
  record.setFieldOptions(f.Serial, { required: false });
  result = record.addItem(kit.id, NOW, { values: { [f.Make]: "  " }, photos: [{ id: "p", width: 1, height: 1 }] });
  assert.match(result.reason, /Fill in at least one Field/);
  assert.equal(record.addItem(kit.id, NOW, { values: { [f.Make]: "Motorola" } }).outcome, ADDED);
});

test("every Unique Field is checked: refused in this Kit, asked about in another", () => {
  const { record, kit, f } = radios();
  const { kit: other } = record.createKit("Spares", NOW);
  record.addItem(kit.id, NOW, { values: { [f.Serial]: "S1", [f.Make]: "Motorola", [f["Asset Tag"]]: "OEM-7" } });
  assert.match(record.addItem(kit.id, NOW, { values: { [f.Serial]: "S2", [f["Asset Tag"]]: "OEM-7" } }).reason, /OEM-7 is already in this Kit/);
  assert.equal(record.addItem(kit.id, NOW, { values: { [f.Serial]: "s1" } }).outcome, ADDED, "case counts");
  assert.equal(record.addItem(kit.id, NOW, { values: { [f.Serial]: "S3", [f.Make]: "Motorola" } }).outcome, ADDED, "Make isn't Unique");
  const asked = record.addItem(other.id, NOW, { values: { [f.Serial]: "S9", [f["Asset Tag"]]: "OEM-7" } });
  assert.equal(asked.outcome, NEEDS_CONFIRMING);
  assert.equal(asked.reason, "OEM-7 is already in Radio Cache 3. Save it in Spares as well?");
  assert.equal(record.addItem(other.id, NOW, { values: { [f.Serial]: "S9", [f["Asset Tag"]]: "OEM-7" }, confirmed: true }).outcome, ADDED);
  // A Unique Field's values don't fill its Pick list.
  assert.deepEqual(record.field(f.Serial).picks, []);
  assert.deepEqual(record.field(f.Make).picks, ["Motorola"]);
});

test("only some types can be scanned, Unique, or name codes", () => {
  const { record, f } = setUp({ Bought: ["date"], Charged: ["yesno"], Count: ["number"] });
  assert.equal(record.setFieldOptions(f.Bought, { scan: "button" }).outcome, REFUSED);
  assert.equal(record.setFieldOptions(f.Charged, { required: true }).outcome, REFUSED);
  assert.equal(record.setFieldOptions(f.Count, { namesCodes: true }).outcome, REFUSED);
  assert.equal(record.setFieldOptions(f.Count, { scan: "sequence", unique: true }).outcome, DONE);
  assert.deepEqual(record.scanSequence().map(x => x.name), ["Count"]);
});

test("a Field's type can change when its saved values fit; otherwise it says how many don't, and where", () => {
  const { record, kit, f } = radios();
  const { kit: other } = record.createKit("Spares", NOW);
  record.addItem(kit.id, NOW, { values: { [f.Serial]: "S1", [f.Make]: "1,200" } });
  record.addItem(kit.id, NOW, { values: { [f.Serial]: "S2", [f.Make]: "Motorola" } });
  record.addItem(other.id, NOW, { values: { [f.Serial]: "S3", [f.Make]: "Kenwood" } });
  const result = record.setFieldType(f.Make, "number");
  assert.equal(result.reason, "2 saved values in Radio Cache 3 and Spares aren't Numbers, so Make stays Text. Change or remove them first.");

  // To Choice: the saved values become the Choices.
  assert.equal(record.setFieldType(f.Make, "choice").outcome, DONE);
  assert.deepEqual(record.field(f.Make).choices, ["1,200", "Motorola", "Kenwood"]);
  // Options the new type can't have are turned off.
  record.setFieldType(f.Model, "date");
  assert.deepEqual([record.field(f.Model).scan, record.field(f.Model).namesCodes, record.field(f.Model).fillsIn], ["off", undefined, undefined]);
  // Numbers are tidied; Yes/No to Text reads Yes.
  const n = setUp({ Count: [], Ok: ["yesno"] });
  n.record.addItem(n.kit.id, NOW, { values: { [n.f.Count]: " 1,200", [n.f.Ok]: true } });
  n.record.setFieldType(n.f.Count, "number");
  n.record.setFieldType(n.f.Ok, "text");
  assert.deepEqual(n.record.kit(n.kit.id).items[0].values, { [n.f.Count]: "1200", [n.f.Ok]: "Yes" });
});

test("renaming a Choice renames it on saved Items; a removed Choice stays on the Items that have it", () => {
  const { record, kit, f } = setUp({ Condition: ["choice"] });
  record.addChoice(f.Condition, "Broken");
  assert.equal(record.addChoice(f.Condition, "broken").outcome, REFUSED);
  const { item } = record.addItem(kit.id, NOW, { values: { [f.Condition]: "Broken" } });
  record.markExported([kit.id], NOW);
  record.renameChoice(f.Condition, "Broken", "Damaged");
  assert.equal(record.item(kit.id, item.id).values[f.Condition], "Damaged");
  assert.equal(record.exportStatus(kit.id).status, CHANGED_SINCE_EXPORT);
  record.removeChoice(f.Condition, "Damaged");
  assert.equal(record.item(kit.id, item.id).values[f.Condition], "Damaged");
  assert.equal(record.editItem(kit.id, item.id, { values: { [f.Condition]: "Damaged" } }).outcome, DONE, "it can keep it");
  assert.equal(record.addItem(kit.id, NOW, { values: { [f.Condition]: "Damaged" } }).outcome, REFUSED, "a new Item can't pick it");
});

test("a Field that names its codes: named once per Kit, offered to other Kits, renamed everywhere in the Kit", () => {
  const { record, kit, f } = radios();
  const { kit: other } = record.createKit("Spares", NOW);
  assert.equal(record.codeName(kit.id, f.Model, CODE), undefined);
  record.nameCode(kit.id, f.Model, CODE, "XTS 5000");
  record.addItem(kit.id, NOW, { values: { [f.Model]: "XTS 5000", [f.Serial]: "S1" }, codes: { [f.Model]: CODE } });
  record.addItem(kit.id, NOW, { values: { [f.Model]: "XTS 5000", [f.Serial]: "S2" }, codes: { [f.Model]: CODE, [f.Make]: "ignored" } });
  assert.equal(record.kit(kit.id).items[1].codes[f.Make], undefined, "codes only for Fields that name them");
  assert.equal(record.suggestedCodeName(f.Model, CODE), "XTS 5000");
  assert.equal(record.codeName(other.id, f.Model, CODE), undefined, "each Kit is asked");

  record.markExported([kit.id], NOW);
  record.nameCode(kit.id, f.Model, CODE, "XTS-5000");
  assert.deepEqual(record.kit(kit.id).items.map(i => i.values[f.Model]), ["XTS-5000", "XTS-5000"]);
  assert.equal(record.exportStatus(kit.id).status, CHANGED_SINCE_EXPORT);
  assert.deepEqual(record.codeNames(kit.id), [{ fieldId: f.Model, field: "Model", code: CODE, name: "XTS-5000", items: 2 }]);
  record.nameCode(other.id, f.Model, CODE, "");
  assert.equal(record.codeName(other.id, f.Model, CODE), CODE, "Keep code");
});

test("a Field that fills in the others: the latest Item with that value, by code or as typed; Unique Fields aren't filled", () => {
  const { record, kit, f } = radios();
  const { kit: other } = record.createKit("Spares", NOW);
  record.addItem(kit.id, NOW, { values: { [f.Model]: "XTS 5000", [f.Serial]: "S1", [f.Make]: "Motorola", [f["Asset Tag"]]: "A1" }, codes: { [f.Model]: CODE } });
  record.addItem(other.id, LATER, { values: { [f.Model]: "Radio", [f.Serial]: "S2", [f.Make]: "Motorola Solutions" }, codes: { [f.Model]: CODE } });
  record.addItem(kit.id, NOW, { values: { [f.Model]: "apx 900", [f.Serial]: "S3", [f.Make]: "Motorola" } });
  assert.deepEqual(record.valuesFilledBy(f.Model, { value: "XTS 5000", code: CODE }), { [f.Make]: "Motorola Solutions" });
  assert.deepEqual(record.valuesFilledBy(f.Model, { value: "APX 900" }), { [f.Make]: "Motorola" });
  assert.equal(record.valuesFilledBy(f.Model, { value: "XTS 5000" }), null, "typed doesn't match scanned codes");
  assert.equal(record.valuesFilledBy(f.Make, { value: "Motorola" }), null, "Make doesn't fill in");
});

test("a new Item starts with the previous Item's values, except Unique Fields and the Scan sequence", () => {
  const { record, kit, f } = radios();
  record.addItem(kit.id, NOW, { values: { [f.Model]: "XTS", [f.Serial]: "S1", [f.Make]: "Motorola", [f["Asset Tag"]]: "A1" } });
  assert.deepEqual(record.startingValues(kit.id), { [f.Make]: "Motorola" });
});

test("removing a Field says how many values go, and takes its codes and Code names too", () => {
  const { record, kit, f } = radios();
  record.nameCode(kit.id, f.Model, CODE, "XTS");
  record.addItem(kit.id, NOW, { values: { [f.Model]: "XTS", [f.Serial]: "S1" }, codes: { [f.Model]: CODE }, formats: { [f.Model]: "code_128" } });
  record.addItem(kit.id, NOW, { values: { [f.Serial]: "S2" } });
  assert.equal(record.valueCount(f.Model), 1);
  record.removeField(f.Model);
  const [item] = record.kit(kit.id).items;
  assert.deepEqual([item.codes, item.formats, record.kit(kit.id).codeNames], [undefined, undefined, undefined]);
});

test("Settings carry each Field's type and options; loaded Settings add Fields as they were", () => {
  const { record, f } = radios();
  record.addField("Condition", "choice");
  record.addChoice(record.fields().at(-1).id, "Good");
  const other = new KitRecord();
  other.mergeSettings(JSON.parse(JSON.stringify(record.settings())));
  assert.deepEqual(other.settings(), record.settings());
  assert.equal(other.fields()[1].unique, true);
  // Settings from before Fields had types: Text, Scannable ones with a Scan button.
  const old = new KitRecord();
  old.mergeSettings({ fields: [{ name: "Asset Tag", picks: [], scannable: true }, { name: "Make", picks: ["Motorola"] }] });
  assert.deepEqual(old.fields().map(x => [x.name, x.type, x.scan]), [["Asset Tag", "text", "button"], ["Make", "text", "off"]]);
  assert.ok(f);
});

test("a record from before Fields had types: Model and Serial become Fields working as they did", () => {
  const old = {
    fields: [{ id: "make", name: "Make", picks: ["Motorola"] }, { id: "tag", name: "Asset Tag", picks: [], scannable: true }],
    kits: [{ id: "kit", name: "Radio Cache 3", createdAt: NOW, exportedAt: NOW, modelNames: { [CODE]: "XTS 5000" },
      items: [
        { id: "1", serial: "S1", scannedAt: NOW, format: "code_128", model: "XTS 5000", modelCode: CODE, values: { make: "Motorola" }, photos: [{ id: "p", width: 4, height: 3 }] },
        { id: "2", serial: "S2", scannedAt: NOW, values: {} }] }],
  };
  const record = KitRecord.fromJSON(old);
  const [model, serial, make, tag] = record.fields();
  assert.deepEqual([model.name, model.scan, model.namesCodes, model.fillsIn, model.picks], ["Model", "sequence", true, true, ["XTS 5000"]]);
  assert.deepEqual([serial.name, serial.scan, serial.required, serial.unique], ["Serial", "sequence", true, true]);
  assert.deepEqual([make.type, make.scan, tag.scan], ["text", "off", "button"]);
  const [one, two] = record.kit("kit").items;
  assert.deepEqual(one, { id: "1", scannedAt: NOW, values: { make: "Motorola", [model.id]: "XTS 5000", [serial.id]: "S1" },
    codes: { [model.id]: CODE }, formats: { [serial.id]: "code_128" }, photos: [{ id: "p", width: 4, height: 3 }] });
  assert.deepEqual(two.values, { [serial.id]: "S2" });
  assert.equal(record.codeName("kit", model.id, CODE), "XTS 5000");
  assert.equal(record.exportStatus("kit").status, EXPORTED, "the Export looks the same, so it's still exported");
  assert.deepEqual(KitRecord.fromJSON(record.toJSON()).toJSON(), record.toJSON(), "only once");
  assert.deepEqual(new KitRecord({ kits: [], fields: [] }).fields(), [], "an empty record stays empty");
  // Earlier still: a Field called Model.
  const older = KitRecord.fromJSON({ fields: [{ id: "m", name: "Model", picks: [] }], kits: [{ id: "k", name: "K", createdAt: NOW,
    items: [{ id: "1", serial: "S1", scannedAt: NOW, values: { m: "APX" } }] }] });
  assert.deepEqual(older.fields().map(x => x.name), ["Model", "Serial"]);
  assert.equal(older.kit("k").items[0].values[older.fields()[0].id], "APX");
});

test("a dataset file from before Fields had types can be added", () => {
  const old = { fields: [], kits: [{ id: "k", name: "Old", createdAt: NOW, items: [{ id: "1", serial: "S1", scannedAt: NOW }] }] };
  assert.equal(KitRecord.checkDataset(old).outcome, DONE);
  const { record } = radios();
  const result = record.addDataset(old);
  assert.equal(result.fields, 0, "Model and Serial match the Fields here");
  const added = record.kits().at(-1);
  const serial = record.fields().find(x => x.name === "Serial");
  assert.equal(added.items[0].values[serial.id], "S1");
  // A Field with the same name but another type comes in alongside.
  const mine = setUp({ Serial: ["number"] }).record;
  mine.addDataset(old);
  assert.deepEqual(mine.fields().map(x => x.name), ["Serial", "Model", "Serial (imported)"]);
});

test("an Item or Kit holds up to five Photos", () => {
  const { record, kit, f } = radios();
  const photo = n => ({ id: `photo-${n}`, width: 1600, height: 1200 });
  const six = Array.from({ length: MAX_PHOTOS + 1 }, (_, i) => photo(i));
  assert.equal(record.addItem(kit.id, NOW, { values: { [f.Serial]: "S1" }, photos: six }).outcome, REFUSED);
  record.addItem(kit.id, NOW, { values: { [f.Serial]: "S1" }, photos: six.slice(0, 2) });
  assert.equal(record.setKitPhotos(kit.id, six).outcome, REFUSED);
  record.setKitPhotos(kit.id, [photo(9)]);
  assert.deepEqual(record.photoIds().sort(), ["photo-0", "photo-1", "photo-9"]);
});

test("the Export follows the Fields: Numbers and Dates as real ones, Yes/No as words, codes beside their names", async () => {
  const { record, kit, f } = setUp({ Model: ["text", { namesCodes: true }], Count: ["number"], Bought: ["date"], Charged: ["yesno"] });
  record.addItem(kit.id, NOW, { values: { [f.Model]: "XTS 5000", [f.Count]: "1200", [f.Bought]: "2026-03-01", [f.Charged]: "yes" }, codes: { [f.Model]: CODE } });
  record.addItem(kit.id, NOW, { values: { [f.Model]: "APX", [f.Count]: "2" } });
  const content = buildExport(record);
  assert.deepEqual(content.sheets[1].rows[0], ["Model", "Model code", "Count", "Bought", "Charged", "Scanned at"]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(encodeXlsx(content));
  const sheet = book.getWorksheet("Radio Cache 3");
  assert.deepEqual(sheet.getRow(2).values.slice(1, 6), ["XTS 5000", CODE, 1200, new Date("2026-03-01T00:00:00.000Z"), "Yes"]);
  assert.match(sheet.getCell("D2").numFmt, /^yyyy-mm-dd$/);
  assert.deepEqual(["A3", "B3", "C3", "D3", "E3"].map(c => sheet.getCell(c).value), ["APX", null, 2, null, "No"]);
});
