// Models (scanned first, named per Kit, filling in Field values), Scannable Fields and Photos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KitRecord, REFUSED, DONE, ADDED, MAX_PHOTOS, EXPORTED, CHANGED_SINCE_EXPORT } from "../../src/kit-record.js";

const NOW = "2026-12-01T17:00:00.000Z";
const LATER = "2026-12-01T18:00:00.000Z";
const CODE = "H18UCF9PW6AN";
const photo = n => ({ id: `photo-${n}`, width: 1600, height: 1200 });

function radios() {
  const record = new KitRecord();
  const { field: make } = record.addField("Make");
  const { kit } = record.createKit("Radio Cache 3", NOW);
  return { record, make, kit };
}

test("an Item keeps its Model and the code it was scanned from; Photos too", () => {
  const { record, make, kit } = radios();
  const result = record.addItem(kit.id, "K9P1", NOW, { model: "XTS 5000", modelCode: CODE, values: { [make.id]: "Motorola" }, photos: [photo(1)] });
  assert.equal(result.outcome, ADDED);
  assert.deepEqual([result.item.model, result.item.modelCode, result.item.photos], ["XTS 5000", CODE, [photo(1)]]);
  // A typed Model has no code; a code with no name shows the code.
  assert.equal(record.addItem(kit.id, "K9P2", NOW, { model: " APX 900 " }).item.modelCode, undefined);
  assert.equal(record.addItem(kit.id, "K9P3", NOW, { modelCode: CODE }).item.model, CODE);
  assert.equal(record.addItem(kit.id, "K9P4", NOW).item.model, undefined);
});

test("the first time a Kit scans a Model code it can name it; renaming fixes every Item in that Kit", () => {
  const { record, kit } = radios();
  assert.equal(record.modelName(kit.id, CODE), undefined, "not asked yet");
  record.nameModel(kit.id, CODE, "XTS 5000");
  assert.equal(record.modelName(kit.id, CODE), "XTS 5000");
  record.addItem(kit.id, "K9P1", NOW, { model: "XTS 5000", modelCode: CODE });
  record.addItem(kit.id, "K9P2", NOW, { model: "XTS 5000", modelCode: CODE });
  record.addItem(kit.id, "K9P3", NOW, { model: "APX 900" });
  record.markExported([kit.id], NOW);

  record.nameModel(kit.id, CODE, "XTS-5000");
  assert.deepEqual(record.kit(kit.id).items.map(i => i.model), ["XTS-5000", "XTS-5000", "APX 900"]);
  assert.equal(record.exportStatus(kit.id).status, CHANGED_SINCE_EXPORT);
  assert.deepEqual(record.modelNames(kit.id), [{ code: CODE, name: "XTS-5000", items: 2 }]);

  // Keep code: the code is its own name, and the Kit isn't asked again.
  record.nameModel(kit.id, "OTHER1", "");
  assert.equal(record.modelName(kit.id, "OTHER1"), "OTHER1");
  assert.equal(record.nameModel(kit.id, "  ", "x").outcome, REFUSED);
});

test("another Kit is asked again, offered the name the code was given last", () => {
  const { record, kit } = radios();
  const { kit: other } = record.createKit("Radio Cache 4", NOW);
  assert.equal(record.suggestedModelName(CODE), "");
  record.nameModel(kit.id, CODE, "XTS 5000");
  assert.equal(record.modelName(other.id, CODE), undefined);
  assert.equal(record.suggestedModelName(CODE), "XTS 5000");
  record.nameModel(other.id, CODE, "");
  assert.equal(record.suggestedModelName(CODE), "XTS 5000", "a code kept as it is isn't a name to offer");
});

test("a known Model's Field values come from its latest Item in any Kit, matched by code, else by the typed Model", () => {
  const { record, make, kit } = radios();
  const { kit: other } = record.createKit("Radio Cache 4", NOW);
  assert.equal(record.valuesForModel({ modelCode: CODE }), null);
  record.addItem(kit.id, "K9P1", NOW, { model: "XTS 5000", modelCode: CODE, values: { [make.id]: "Motorola" } });
  record.addItem(other.id, "K9P2", LATER, { model: "Radio", modelCode: CODE, values: { [make.id]: "Motorola Solutions" } });
  record.addItem(kit.id, "K9P3", NOW, { model: "apx 900", values: { [make.id]: "Motorola" } });
  assert.deepEqual(record.valuesForModel({ model: "XTS 5000", modelCode: CODE }), { [make.id]: "Motorola Solutions" });
  assert.deepEqual(record.valuesForModel({ model: "APX 900" }), { [make.id]: "Motorola" });
  assert.equal(record.valuesForModel({ model: "XTS 5000" }), null, "a typed Model doesn't match scanned codes");
  assert.equal(record.valuesForModel({}), null);
  assert.deepEqual(record.matchingModels(""), ["apx 900", "Radio", "XTS 5000"]);
  assert.deepEqual(record.matchingModels("xt"), ["XTS 5000"]);
});

test("Fields can be marked Scannable, and that travels in the Settings", () => {
  const { record, make } = radios();
  record.setScannable(make.id, true);
  assert.equal(record.fields()[0].scannable, true);
  assert.deepEqual(record.settings(), { fields: [{ name: "Make", picks: [], scannable: true }] });
  const other = new KitRecord();
  other.addField("make");
  other.mergeSettings(record.settings());
  assert.equal(other.fields()[0].scannable, true);
  record.setScannable(make.id, false);
  assert.equal(record.fields()[0].scannable, undefined);
});

test("Model and Serial are built in, so no Field can take their names", () => {
  const record = new KitRecord();
  for (const name of ["model", "Serial", "Model Code"]) assert.equal(record.addField(name).outcome, REFUSED);
  record.mergeSettings({ fields: [{ name: "Model", picks: ["XTS"] }, { name: "Make" }] });
  assert.deepEqual(record.fields().map(f => f.name), ["Make"]);
});

test("a Field called Model, from before Model was built in, becomes each Item's Model", () => {
  const old = {
    fields: [{ id: "make", name: "Make", picks: ["Motorola"] }, { id: "model", name: "Model", picks: ["XTS 5000"] }],
    kits: [{ id: "kit", name: "Kit A", createdAt: NOW, exportedAt: NOW, items: [
      { id: "1", serial: "S1", scannedAt: NOW, values: { make: "Motorola", model: "XTS 5000" } },
      { id: "2", serial: "S2", scannedAt: NOW, values: { make: "Kenwood" } }] }],
  };
  const moved = KitRecord.fromJSON(old);
  assert.deepEqual(moved.fields().map(f => f.name), ["Make"]);
  assert.deepEqual(moved.kit("kit").items.map(i => [i.model, i.values]),
    [["XTS 5000", { make: "Motorola" }], [undefined, { make: "Kenwood" }]]);
  assert.equal(moved.exportStatus("kit").status, CHANGED_SINCE_EXPORT, "the Export's columns changed");
  const again = KitRecord.fromJSON(moved.toJSON());
  assert.deepEqual(again.toJSON(), moved.toJSON(), "only once");
});

test("an Item or Kit holds up to five Photos", () => {
  const { record, kit } = radios();
  const six = Array.from({ length: MAX_PHOTOS + 1 }, (_, i) => photo(i));
  assert.equal(record.addItem(kit.id, "S1", NOW, { photos: six }).outcome, REFUSED);
  const { item } = record.addItem(kit.id, "S1", NOW, { photos: six.slice(0, 2) });
  assert.equal(record.setKitPhotos(kit.id, six).outcome, REFUSED);
  assert.equal(record.setKitPhotos(kit.id, [photo(9)]).outcome, DONE);
  assert.deepEqual(record.photoIds().sort(), ["photo-0", "photo-1", "photo-9"]);

  record.markExported([kit.id], NOW);
  record.editItem(kit.id, item.id, "S1", { photos: [photo(0)] });
  assert.equal(record.exportStatus(kit.id).status, CHANGED_SINCE_EXPORT);
  record.markExported([kit.id], NOW);
  record.editItem(kit.id, item.id, "S1", { photos: [photo(0)] });
  assert.equal(record.exportStatus(kit.id).status, EXPORTED, "nothing changed");
  record.setKitPhotos(kit.id, []);
  assert.equal(record.kit(kit.id).photos, undefined);
  assert.deepEqual(record.photoIds(), ["photo-0"]);
});

test("an added dataset brings Models, Model names and Photos, with Photos given new ids", () => {
  const { record, kit } = radios();
  record.nameModel(kit.id, CODE, "XTS 5000");
  record.addItem(kit.id, "S1", NOW, { model: "XTS 5000", modelCode: CODE, photos: [photo(1)] });
  record.setKitPhotos(kit.id, [photo(2)]);
  const mine = new KitRecord();
  const result = mine.addDataset(record.toJSON());
  assert.equal(result.outcome, DONE);
  const [added] = mine.kits();
  assert.equal(added.items[0].model, "XTS 5000");
  assert.equal(mine.modelName(added.id, CODE), "XTS 5000");
  assert.deepEqual(Object.keys(result.photoIds).sort(), ["photo-1", "photo-2"]);
  assert.equal(added.items[0].photos[0].id, result.photoIds["photo-1"]);
  assert.equal(added.photos[0].id, result.photoIds["photo-2"]);
  assert.equal(KitRecord.checkDataset({ kits: [{ ...added, photos: [{ id: 1 }] }], fields: [] }).outcome, REFUSED);
});
