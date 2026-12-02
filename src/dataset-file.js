// Dataset file: everything in scanit (every Kit with its Items, Notes and Model names, the Fields
// and Pick lists, and if chosen the Photos) as one compact JSON file, to share with someone or move
// to another device. Checking, adding and replacing is the Kit record's job (checkDataset, addDataset).
import { dateStamp } from "./files.js";

export const DATASET_TYPE = "application/json";
// Marks the file as a scanit dataset. (version is for telling formats apart if the file ever changes.)
const MARK = { app: "scanit", kind: "dataset", version: 1 };
const PICTURE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/**
 * The whole record as compact JSON, with when it was saved. pictures: to include the Photos,
 * { [Photo id]: the picture as a data: address }; left out, the file has no Photos at all.
 */
export function datasetFileText(record, now, pictures) {
  const data = record.toJSON();
  if (!pictures) withoutPhotos(data, () => false);
  return JSON.stringify({ ...MARK, savedAt: now.toISOString(), ...data, ...(pictures && { pictures }) });
}

/**
 * The dataset in a file's text: { savedAt, data, pictures } (pictures: { [Photo id]: data: address },
 * every Photo in data having one); null if it isn't a scanit dataset file.
 */
export function readDatasetFile(text) {
  let doc;
  try { doc = JSON.parse(text); } catch { return null; }
  if (doc?.app !== MARK.app || doc?.kind !== MARK.kind) return null;
  const { app, kind, version, savedAt, pictures: given, ...data } = doc;
  const pictures = {};
  for (const [id, picture] of Object.entries(given && typeof given === "object" ? given : {})) {
    if (typeof picture === "string" && PICTURE.test(picture)) pictures[id] = picture;
  }
  // A Photo whose picture isn't in the file can't be shown, so it doesn't come in.
  withoutPhotos(data, id => id in pictures);
  return { savedAt: typeof savedAt === "string" ? savedAt : null, data, pictures };
}

/** How many Photos a record's data holds (its Kits' and Items'). */
export const photoCount = data => (data.kits ?? []).reduce((n, k) =>
  n + (k.photos?.length ?? 0) + (k.items ?? []).reduce((m, i) => m + (i.photos?.length ?? 0), 0), 0);

/** Take out of the data every Photo whose id doesn't pass keep. */
function withoutPhotos(data, keep) {
  const trim = holder => {
    if (!holder || !Array.isArray(holder.photos)) return;
    holder.photos = holder.photos.filter(p => keep(p?.id));
    if (!holder.photos.length) delete holder.photos;
  };
  for (const kit of Array.isArray(data.kits) ? data.kits : []) {
    trim(kit);
    for (const item of Array.isArray(kit?.items) ? kit.items : []) trim(item);
  }
}

export const datasetFileName = date => `scanit-dataset-${dateStamp(date)}.json`;
