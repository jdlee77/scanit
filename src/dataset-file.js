// Dataset file: everything in scanit (every Kit with its Items and Notes, and the Fields and Pick
// lists) as one compact JSON file, to share with someone or move to another device. Checking,
// adding and replacing is the Kit record's job (checkDataset, addDataset).
import { dateStamp } from "./files.js";

export const DATASET_TYPE = "application/json";
// Marks the file as a scanit dataset. (version is for telling formats apart if the file ever changes.)
const MARK = { app: "scanit", kind: "dataset", version: 1 };

/** The whole record as compact JSON, with when it was saved. */
export function datasetFileText(record, now) {
  return JSON.stringify({ ...MARK, savedAt: now.toISOString(), ...record.toJSON() });
}

/** The dataset in a file's text, { savedAt, data }; null if it isn't a scanit dataset file. */
export function readDatasetFile(text) {
  let doc;
  try { doc = JSON.parse(text); } catch { return null; }
  if (doc?.app !== MARK.app || doc?.kind !== MARK.kind) return null;
  const { app, kind, version, savedAt, ...data } = doc;
  return { savedAt: typeof savedAt === "string" ? savedAt : null, data };
}

export const datasetFileName = date => `scanit-dataset-${dateStamp(date)}.json`;
