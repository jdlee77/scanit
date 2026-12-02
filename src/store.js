// Store: keeps the Kit record's JSON document in the browser's IndexedDB, and each Photo's picture
// beside it (by Photo id), so saving the record after every change never rewrites the pictures.
// A thin adapter with no rules of its own.

const DB_NAME = "scanit";
const OBJECT_STORE = "documents";
const PHOTOS = "photos";
const KEY = "record";

export async function openStore() {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const names = request.result.objectStoreNames;
      if (!names.contains(OBJECT_STORE)) request.result.createObjectStore(OBJECT_STORE);
      if (!names.contains(PHOTOS)) request.result.createObjectStore(PHOTOS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  const run = (name, mode, act) => new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const request = act(tx.objectStore(name));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });

  return {
    /** The saved document, or undefined on first use. */
    load: async () => {
      const text = await run(OBJECT_STORE, "readonly", objects => objects.get(KEY));
      return text === undefined ? undefined : JSON.parse(text);
    },
    save: doc => run(OBJECT_STORE, "readwrite", objects => objects.put(JSON.stringify(doc), KEY)),
    /** A Photo's picture (a Blob), or undefined. */
    loadPhoto: id => run(PHOTOS, "readonly", photos => photos.get(id)),
    savePhoto: (id, blob) => run(PHOTOS, "readwrite", photos => photos.put(blob, id)),
    /** Delete every stored picture whose id isn't in keep (pictures left by deleted Items, Kits or Photos). */
    async keepOnlyPhotos(keep) {
      const ids = await run(PHOTOS, "readonly", photos => photos.getAllKeys());
      const wanted = new Set(keep);
      const unwanted = ids.filter(id => !wanted.has(id));
      if (unwanted.length) await run(PHOTOS, "readwrite", photos => { unwanted.forEach(id => photos.delete(id)); return photos.count(); });
      return unwanted.length;
    },
  };
}
