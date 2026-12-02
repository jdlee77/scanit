// The dataset file: everything, saved compactly, then added to or used to replace another record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { REFUSED, DONE } from "../../src/kit-record.js";
import { SerialRecord as KitRecord } from "./serial-record.js";
import { datasetFileText, readDatasetFile, datasetFileName, photoCount } from "../../src/dataset-file.js";

const NOW = "2026-11-30T17:00:00.000Z";

/** A record with two Kits, a Field with a Pick list, and an exported Kit. */
function sample() {
  const record = new KitRecord();
  const make = record.addField("Make").field;
  const cache = record.createKit("Radio Cache 3", NOW).kit;
  record.addItem(cache.id, "K9P2207731", NOW, { format: "code_128", values: { [make.id]: "Motorola" } });
  record.addItem(cache.id, "K9P2207732", NOW, { values: { [make.id]: "Kenwood" } });
  record.setKitNotes(cache.id, "Shelf B");
  const north = record.createKit("Go-Kit North", NOW).kit;
  record.addItem(north.id, "SN-44120", NOW);
  record.markExported([north.id], NOW);
  return record;
}

const roundTrip = record => readDatasetFile(datasetFileText(record, new Date(NOW)));

test("a dataset file is compact JSON holding everything, marked as a scanit dataset", () => {
  const text = datasetFileText(sample(), new Date(NOW));
  assert.ok(!text.includes("\n"), "one line, no indenting");
  const doc = JSON.parse(text);
  assert.equal(doc.app, "scanit");
  assert.equal(doc.kind, "dataset");
  assert.equal(doc.savedAt, NOW);
  assert.equal(doc.kits.length, 2);
  assert.deepEqual(doc.fields.map(f => f.name), ["Serial", "Make"]);
  assert.equal(datasetFileName(new Date(2026, 10, 30)), "scanit-dataset-2026-11-30.json");
});

test("replacing with a dataset gives an exact copy, export marks included", () => {
  const original = sample();
  const { data, savedAt } = roundTrip(original);
  assert.equal(savedAt, NOW);
  assert.deepEqual(KitRecord.checkDataset(data), { outcome: DONE, kits: 2, items: 3 });
  assert.deepEqual(KitRecord.fromJSON(data).toJSON(), original.toJSON());
});

test("adding a dataset keeps everything here and adds its Kits, Items, Notes, Fields and Pick lists", () => {
  const mine = new KitRecord();
  const model = mine.addField("Type").field;
  mine.addField("make"); // the same Field, named in another case
  mine.createKit("Radio Cache 3", NOW);
  const result = mine.addDataset(roundTrip(sample()).data);
  assert.deepEqual(result, { outcome: DONE, kits: 2, items: 3, fields: 0, photoIds: {} });

  const kits = mine.kits();
  assert.deepEqual(kits.map(k => k.name), ["Radio Cache 3", "Radio Cache 3 (imported)", "Go-Kit North"]);
  const imported = mine.kit(kits[1].id);
  assert.equal(imported.notes, "Shelf B");
  assert.deepEqual(imported.items.map(i => i.serial), ["K9P2207731", "K9P2207732"]);
  assert.equal(imported.items[0].format, "code_128");
  // Values land on this record's own Make Field, and grow its Pick list.
  const make = mine.fields().find(f => f.name === "make");
  assert.equal(imported.items[0].values[make.id], "Motorola");
  assert.deepEqual(make.picks, ["Kenwood", "Motorola"]);
  assert.ok(mine.fields().some(f => f.id === model.id), "nothing removed");
  // Imported Kits have new ids and no Export marks: they haven't been exported from here.
  assert.equal(mine.exportStatus(kits[2].id).status, "not exported");
  assert.equal(new Set(kits.flatMap(k => [k.id, ...k.items.map(i => i.id)])).size, 3 + 3, "every Kit and Item has its own id");
});

test("adding the same dataset twice numbers the imported names", () => {
  const mine = sample();
  const data = roundTrip(sample()).data;
  mine.addDataset(data);
  mine.addDataset(data);
  assert.deepEqual(mine.kits().map(k => k.name).filter(n => n.startsWith("Go-Kit")),
    ["Go-Kit North", "Go-Kit North (imported)", "Go-Kit North (imported 2)"]);
});

test("a missing Field is added, and a file that isn't a scanit dataset is turned away", () => {
  const mine = new KitRecord();
  assert.equal(mine.addDataset(roundTrip(sample()).data).fields, 1);
  assert.equal(readDatasetFile("not json"), null);
  assert.equal(readDatasetFile(JSON.stringify({ app: "scanit", kind: "settings", fields: [] })), null);
  assert.equal(readDatasetFile(JSON.stringify({ app: "shelfit", kind: "dataset", kits: [] })), null);
  for (const broken of [{}, { kits: "x", fields: [] }, { kits: [{ name: "No id", items: [] }], fields: [] },
    { kits: [{ id: "1", name: "K", createdAt: NOW, items: [{ id: "i", serial: "  ", scannedAt: NOW }] }], fields: [] }]) {
    assert.equal(KitRecord.checkDataset(broken).outcome, REFUSED);
    const before = mine.toJSON();
    assert.equal(mine.addDataset(broken).outcome, REFUSED);
    assert.deepEqual(mine.toJSON(), before, "nothing changed");
  }
});

test("a dataset file holds the Photos' pictures only when asked, and a Photo without its picture doesn't come in", () => {
  const record = new KitRecord();
  const { kit } = record.createKit("Kit A", "2026-12-01T17:00:00.000Z");
  record.addItem(kit.id, "S1", "2026-12-01T17:00:00.000Z", { photos: [{ id: "p1", width: 4, height: 3 }, { id: "p2", width: 4, height: 3 }] });
  record.setKitPhotos(kit.id, [{ id: "p3", width: 4, height: 3 }]);
  const now = new Date("2026-12-01T17:00:00.000Z");

  const without = JSON.parse(datasetFileText(record, now));
  assert.equal(without.pictures, undefined);
  assert.equal(without.kits[0].photos, undefined);
  assert.equal(without.kits[0].items[0].photos, undefined);

  const picture = "data:image/jpeg;base64,/9j/AAAA";
  const text = datasetFileText(record, now, { p1: picture, p3: picture, p2: "not a picture" });
  const { data, pictures } = readDatasetFile(text);
  assert.deepEqual(Object.keys(pictures).sort(), ["p1", "p3"]);
  assert.deepEqual(data.kits[0].items[0].photos.map(p => p.id), ["p1"]);
  assert.deepEqual(data.kits[0].photos.map(p => p.id), ["p3"]);
  assert.equal(photoCount(data), 2);
});
