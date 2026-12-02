// Photos on screen: shrinking a picture from the camera or the device to keep, showing kept
// pictures (small, and full size), and the "Add photo" strip used on the Item form and the Kit page.
// Which Photos belong to what is the Kit record's job; the pictures themselves are in the Store.
import { el, plural } from "./dom.js";

/** Pictures are kept no larger than this on their longest side: clear enough to read a label. */
export const LONGEST_SIDE = 1600;
const QUALITY = 0.82;
export const PHOTO_TYPE = "image/jpeg";

/** A picture (File or Blob) made ready to keep: { blob (a JPEG), width, height }. */
export async function shrinkPhoto(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob(b => b ? resolve(b) : reject(new Error("The picture couldn't be made smaller.")), PHOTO_TYPE, QUALITY));
  return { blob, width, height };
}

export const blobToDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** A picture written as a data: address (as a Dataset file or a Phone scanner carries it), or null if it isn't one. */
export function dataUrlToBlob(url) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(url ?? "");
  if (!match) return null;
  const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
  return new Blob([bytes], { type: match[1] });
}

/**
 * Showing kept pictures. store: the app's Store. Pictures are fetched once and remembered.
 * Returns { thumb(photo, label), fill(root) }: thumb makes a small picture to place on screen
 * (filled in when its picture arrives); tapping it shows the picture full size.
 */
export function photoViewer(store) {
  const urls = new Map(); // Photo id -> object URL
  async function urlFor(id) {
    if (!urls.has(id)) {
      const blob = await store.loadPhoto(id).catch(() => undefined);
      urls.set(id, blob ? URL.createObjectURL(blob) : "");
    }
    return urls.get(id);
  }

  function thumb(photo, label, { small = false } = {}) {
    const img = el("img", { alt: label, class: small ? "thumb small" : "thumb", width: String(photo.width), height: String(photo.height) });
    urlFor(photo.id).then(url => { if (url) img.src = url; else img.classList.add("missing"); });
    img.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); showLarge(photo, label); });
    return img;
  }

  async function showLarge(photo, label) {
    const url = await urlFor(photo.id);
    if (!url) return;
    const close = el("button", { type: "button", class: "secondary" }, "Close");
    const dialog = el("dialog", { class: "photo-large", "aria-label": label },
      el("img", { src: url, alt: label }), el("div", { class: "row" }, close));
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    document.body.append(dialog);
    dialog.showModal();
  }

  return { thumb };
}

/**
 * The Photos strip: the Photos so far (each with Delete), and "Add photo", which takes a picture
 * with the camera or chooses one on the device. It updates in place, without redrawing the screen.
 * { photos (to start with), max, label (what they're of, e.g. "K9P2207731"), viewer, keep(file) ->
 *   Promise<photo> (shrinks and stores a picture), onChange(photos), onProblem(text) }
 * Returns { element, photos() }.
 * A linked Phone scanner sees "Add photo" too: what it takes arrives as a "phone-photo" event
 * on the input, carrying the picture as a data: address.
 */
export function photoStrip({ photos: start = [], max, label, viewer, keep, onChange = () => {}, onProblem = () => {} }) {
  let photos = [...start];
  let busy = false;
  const id = `add-photo-${Math.random().toString(36).slice(2, 8)}`;
  const input = el("input", { type: "file", id, accept: "image/*", class: "visually-hidden", "data-phone-photo": "" });
  const addLabel = el("label", { for: id, class: "file-button add-photo" }, "Add photo");
  const list = el("ul", { class: "photos" });
  const count = el("p", { class: "small photo-count" });
  const element = el("div", { class: "photo-strip", role: "group", "aria-label": `Photos of ${label}` }, count, list, addLabel, input);

  async function add(file) {
    if (!file || busy || photos.length >= max) return;
    busy = true;
    draw();
    try {
      photos = [...photos, await keep(file)];
      onChange(photos);
    } catch (error) {
      console.error(error);
      onProblem("That picture couldn't be added. Try another, or take it again.");
    } finally {
      busy = false;
      draw();
    }
  }

  function draw() {
    list.replaceChildren(...photos.map((photo, i) => {
      const remove = el("button", { type: "button", class: "secondary small-button", "aria-label": `Delete photo ${i + 1} of ${label}` }, "Delete");
      remove.addEventListener("click", () => { photos = photos.filter(p => p !== photo); onChange(photos); draw(); });
      return el("li", {}, viewer.thumb(photo, `Photo ${i + 1} of ${label}`), remove);
    }));
    count.textContent = busy ? "Adding the photo…" : photos.length ? `${plural(photos.length, "Photo")} (up to ${max})` : "No Photos yet.";
    const full = photos.length >= max;
    addLabel.hidden = full;
    input.disabled = full || busy;
  }

  input.addEventListener("change", () => { const file = input.files[0]; input.value = ""; add(file); });
  input.addEventListener("phone-photo", event => {
    const blob = dataUrlToBlob(event.detail);
    if (blob) add(blob); else onProblem("The phone's picture didn't arrive whole. Take it again.");
  });
  draw();
  return { element, photos: () => [...photos] };
}

/**
 * "Include photos" for a file about to be saved, ticked to start with, saying roughly how much
 * bigger the file gets; nothing when there are no Photos. Returns { element, chosen() }.
 */
export function includePhotosChoice(count, id, where) {
  if (!count) return { element: "", chosen: () => false };
  const box = el("input", { type: "checkbox", id });
  box.checked = true;
  const megabytes = Math.max(1, Math.round(count * 0.25));
  return {
    element: el("div", { class: "scannable include-photos" }, box,
      el("label", { for: id }, `Include photos in the ${where} (${plural(count, "Photo")}, about ${megabytes} MB more)`)),
    chosen: () => box.checked,
  };
}
