// Export builder: turns the Kit record into workbook content (sheets of rows),
// then encodes that content as .xlsx bytes. Runs offline in the browser and in Node.
// The only library is fflate (vendored), which zips the parts; the workbook XML is written here.
import { zipSync, strToU8 } from "../vendor/fflate-0.8.3.js";
import { dateStamp } from "./files.js";
import { shownValue } from "./kit-record.js";

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const SUMMARY = "Summary";
const MAX_SHEET_NAME = 31;
// Excel won't open a sheet name containing these, or one that starts or ends with an apostrophe.
const FORBIDDEN = /[:\\/?*[\]]/g;
// Names no Kit sheet may take (compared without regard to case):
// our own Summary sheet, and "History", which Excel reserves.
const TAKEN_NAMES = [SUMMARY, "History"];

// Photos in the workbook are shown this tall (in pixels), each in its own cell.
const PHOTO_HEIGHT = 80;
const PHOTO_MAX_WIDTH = 120;
const PHOTO_COLUMN_WIDTH = 18; // characters: room for the widest

/**
 * Workbook content for the Export of the Kits with these ids (all Kits if left out), in Kit order:
 * { sheets: [{ name, rows, headerRow, pictures }] }.
 * Cells are text, numbers or Dates; headerRow is the index of the row shown in bold.
 * A Kit with Notes has them at the top of its sheet, one row per line, then a blank row, then the table.
 * Text with line breaks (Notes in the Summary, multi-line Serials) is set to wrap in Excel.
 * photos: to include the Photos, a Map of Photo id -> the picture's JPEG bytes. Each Kit's own
 * Photos then go above its table (one per row, under "Kit Photos"), and each Item's in Photo
 * columns at the end of its row. pictures: [{ row, col, photo, bytes }] to place on the sheet.
 */
export function buildExport(record, kitIds, { photos } = {}) {
  const included = kitIds && new Set(kitIds);
  const kits = record.kits().filter(k => !included || included.has(k.id));
  const names = sheetNames(kits.map(k => k.name));
  const summary = {
    name: names[0],
    headerRow: 0,
    rows: [["Kit name", "Created", "Item count", "Notes"],
      ...kits.map(k => [k.name, new Date(k.createdAt), k.items.length, k.notes ?? ""])],
  };
  const fields = record.fields();
  // A Field that names its codes has the code beside it, in "<Field> code".
  const header = fields.flatMap(f => f.namesCodes ? [f.name, `${f.name} code`] : [f.name]);
  const withBytes = list => photos ? (list ?? []).filter(p => photos.has(p.id)) : [];
  const kitSheets = kits.map((kit, i) => {
    // Blank lines inside the Notes are left out, so the only blank row is the one before the table.
    const lines = (kit.notes ?? "").split("\n").map(line => line.trim()).filter(Boolean);
    const notes = lines.length ? [...lines.map(line => [line]), []] : [];
    const pictures = [];
    const kitPhotos = withBytes(kit.photos);
    const top = [...notes];
    if (kitPhotos.length) {
      top.push(["Kit Photos"]);
      for (const photo of kitPhotos) {
        pictures.push({ row: top.length, col: 0, photo, bytes: photos.get(photo.id) });
        top.push([]);
      }
      top.push([]);
    }
    const photoColumns = Math.max(0, ...kit.items.map(item => withBytes(item.photos).length));
    const headerRow = top.length;
    const fixed = header.length + 1; // the Fields' columns, then Scanned at
    kit.items.forEach((item, n) => withBytes(item.photos).forEach((photo, p) =>
      pictures.push({ row: headerRow + 1 + n, col: fixed + p, photo, bytes: photos.get(photo.id) })));
    return {
      name: names[i + 1],
      headerRow,
      pictures,
      photoColumns: Array.from({ length: photoColumns }, (_, p) => fixed + p),
      rows: [
        ...top,
        [...header, "Scanned at", ...Array.from({ length: photoColumns }, (_, p) => `Photo ${p + 1}`)],
        ...kit.items.map(item => [...fields.flatMap(f => cellsFor(f, item)), new Date(item.scannedAt)]),
      ],
    };
  });
  return { sheets: [summary, ...kitSheets] };
}

/**
 * A Field's cells on an Item's row: Numbers as numbers, Dates as dates (Excel shows them without a
 * time), Yes/No as Yes or No; for a Field naming its codes, also the code (when it isn't the name).
 */
function cellsFor(field, item) {
  const value = item.values?.[field.id];
  let cell = value ?? "";
  if (field.type === "yesno") cell = shownValue(field, value);
  else if (value !== undefined && field.type === "number" && Number.isFinite(Number(value))) cell = Number(value);
  else if (value !== undefined && field.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) cell = new DateOnly(value);
  if (!field.namesCodes) return [cell];
  const code = item.codes?.[field.id];
  return [cell, code && code !== value ? code : ""];
}

/** A date with no time of day (a Date Field's value), for its own cell style. */
export class DateOnly {
  constructor(iso) { this.iso = iso; }
}

// "Summary" followed by a sheet name for each Kit name, cleaned to fit Excel's rules and made unique.
function sheetNames(kitNames) {
  const taken = new Set(TAKEN_NAMES.map(n => n.toLowerCase()));
  const names = [SUMMARY];
  for (const kitName of kitNames) {
    const base = cleanSheetName(kitName);
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      const suffix = ` (${n})`;
      name = base.slice(0, MAX_SHEET_NAME - suffix.length).trimEnd() + suffix;
    }
    taken.add(name.toLowerCase());
    names.push(name);
  }
  return names;
}

function cleanSheetName(name) {
  const clean = String(name).replace(FORBIDDEN, "").replace(/\s+/g, " ").trim()
    .replace(/^'+|'+$/g, "").trim().slice(0, MAX_SHEET_NAME).trim();
  return clean || "Kit";
}

/** File name for an Export made on the given (local) date, e.g. scanit-2026-11-26.xlsx. */
export const exportFileName = date => `scanit-${dateStamp(date)}.xlsx`;

// ---- .xlsx encoding -------------------------------------------------------

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const STYLE = { header: 1, dateTime: 2, wrap: 3, date: 4 }; // indexes into cellXfs in styles(); 0 is plain

/** Encode workbook content as the bytes of an .xlsx file. */
export function encodeXlsx({ sheets }) {
  const strings = new SharedStrings();
  const drawings = sheets.map((s, i) => s.pictures?.length ? i : null).filter(i => i !== null);
  const files = {
    "[Content_Types].xml": contentTypes(sheets.length, drawings),
    "_rels/.rels": rootRels(),
    "docProps/core.xml": coreProps(),
    "docProps/app.xml": appProps(),
    "xl/workbook.xml": workbook(sheets),
    "xl/_rels/workbook.xml.rels": workbookRels(sheets.length),
    "xl/styles.xml": styles(),
  };
  // Each picture is stored once (xl/media), however many sheets show it.
  const media = new Map(); // Photo id -> file name
  const pictureFiles = {};
  sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = worksheet(sheet, strings);
    if (!sheet.pictures?.length) return;
    for (const { photo, bytes } of sheet.pictures) {
      if (media.has(photo.id)) continue;
      const name = `image${media.size + 1}.jpeg`;
      media.set(photo.id, name);
      pictureFiles[`xl/media/${name}`] = bytes;
    }
    files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = `<Relationships xmlns="${NS_PKG_REL}">`
      + `<Relationship Id="rId1" Type="${NS_REL}/drawing" Target="../drawings/drawing${i + 1}.xml"/></Relationships>`;
    files[`xl/drawings/drawing${i + 1}.xml`] = drawing(sheet.pictures);
    files[`xl/drawings/_rels/drawing${i + 1}.xml.rels`] = `<Relationships xmlns="${NS_PKG_REL}">`
      + sheet.pictures.map((p, n) => `<Relationship Id="rId${n + 1}" Type="${NS_REL}/image" Target="../media/${media.get(p.photo.id)}"/>`).join("")
      + "</Relationships>";
  });
  files["xl/sharedStrings.xml"] = strings.xml();
  const zipped = {};
  for (const [path, xml] of Object.entries(files)) zipped[path] = strToU8(XML_HEAD + xml);
  // Pictures are JPEGs already: squeezing them again gains nothing.
  for (const [path, bytes] of Object.entries(pictureFiles)) zipped[path] = [bytes, { level: 0 }];
  return zipSync(zipped, { level: 6 });
}

/** A picture's size on the sheet, in pixels: PHOTO_HEIGHT tall (less if it's very wide). */
function shownSize({ width, height }) {
  const w = Math.min(PHOTO_MAX_WIDTH, Math.round(PHOTO_HEIGHT * width / height));
  return { w, h: Math.round(w * height / width) };
}

// Each picture sits in its cell's top left corner, at its shown size (pixels -> EMUs: 9525 each).
function drawing(pictures) {
  const anchors = pictures.map(({ row, col, photo }, n) => {
    const { w, h } = shownSize(photo);
    const cx = w * 9525, cy = h * 9525;
    return `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>19050</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>19050</xdr:rowOff></xdr:from>`
      + `<xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${n + 2}" name="Photo ${n + 1}"/>`
      + '<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>'
      + `<xdr:blipFill><a:blip r:embed="rId${n + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
      + `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>`
      + "</xdr:pic><xdr:clientData/></xdr:oneCellAnchor>";
  }).join("");
  return '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" '
    + `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${NS_REL}">${anchors}</xdr:wsDr>`;
}

function worksheet({ rows, headerRow = 0, pictures = [], photoColumns = [] }, strings) {
  const widths = [];
  // Rows holding a picture are tall enough to show it.
  const tall = new Set(pictures.map(p => p.row));
  const rowHeight = `${Math.round((PHOTO_HEIGHT + 6) * 0.75)}`; // points
  const rowXml = rows.map((row, r) => {
    const cells = row.map((value, c) => {
      // Notes lines run across the top; they shouldn't stretch the table's first column.
      if (r >= headerRow) widths[c] = Math.max(widths[c] ?? 8, displayLength(value));
      // A blank stays a truly empty cell, so Excel's filters see it as blank.
      return value === "" || value == null ? "" : cell(`${columnLetter(c)}${r + 1}`, value, r === headerRow, strings);
    }).join("");
    return `<row r="${r + 1}"${tall.has(r) ? ` ht="${rowHeight}" customHeight="1"` : ""}>${cells}</row>`;
  }).join("");
  for (const c of photoColumns) widths[c] = PHOTO_COLUMN_WIDTH - 2;
  if (pictures.some(p => p.col === 0 && p.row < headerRow)) widths[0] = Math.max(widths[0] ?? 8, PHOTO_COLUMN_WIDTH - 2);
  const cols = [...widths].map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${Math.min((w ?? 8) + 2, 60)}" customWidth="1"/>`).join("");
  return `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${rowXml}</sheetData>`
    + `${pictures.length ? '<drawing r:id="rId1"/>' : ""}</worksheet>`;
}

function cell(ref, value, isHeader, strings) {
  if (value instanceof DateOnly) {
    const [y, m, d] = value.iso.split("-").map(Number);
    return `<c r="${ref}" s="${STYLE.date}"><v>${Date.UTC(y, m - 1, d) / 86400000 + 25569}</v></c>`;
  }
  if (value instanceof Date) return `<c r="${ref}" s="${STYLE.dateTime}"><v>${excelSerial(value)}</v></c>`;
  if (typeof value === "number") return `<c r="${ref}"${isHeader ? ` s="${STYLE.header}"` : ""}><v>${value}</v></c>`;
  const text = String(value ?? "");
  const style = isHeader ? STYLE.header : text.includes("\n") ? STYLE.wrap : 0;
  return `<c r="${ref}" t="s"${style ? ` s="${style}"` : ""}><v>${strings.index(text)}</v></c>`;
}

function displayLength(value) {
  if (value instanceof Date) return 16;
  if (value instanceof DateOnly) return 10;
  return Math.max(...String(value ?? "").split("\n").map(line => line.length));
}

// Excel stores a date as days since 30 Dec 1899, with no time zone: use the phone's local time.
function excelSerial(date) {
  const localMs = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(),
    date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
  return localMs / 86400000 + 25569;
}

function columnLetter(index) {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

class SharedStrings {
  #list = [];
  #index = new Map();
  index(text) {
    if (!this.#index.has(text)) { this.#index.set(text, this.#list.length); this.#list.push(text); }
    return this.#index.get(text);
  }
  xml() {
    const items = this.#list.map(t => `<si><t xml:space="preserve">${escapeText(t)}</t></si>`).join("");
    return `<sst xmlns="${NS_MAIN}" count="${this.#list.length}" uniqueCount="${this.#list.length}">${items}</sst>`;
  }
}

// XML-escape text. Control characters (such as the separator inside some Data Matrix codes)
// aren't allowed in XML, so they use Excel's _xHHHH_ form; a literal "_x" is protected the same way.
function escapeText(text) {
  return text
    .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, "_x005F_")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/g, ch => `_x${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}_`)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const escapeAttr = text => escapeText(text).replace(/"/g, "&quot;");

function workbook(sheets) {
  const list = sheets.map((s, i) => `<sheet name="${escapeAttr(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
  return `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><bookViews><workbookView activeTab="0"/></bookViews>`
    + `<sheets>${list}</sheets></workbook>`;
}

function workbookRels(sheetCount) {
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="${NS_REL}/${type}" Target="${target}"/>`;
  const sheetRels = Array.from({ length: sheetCount }, (_, i) => rel(`rId${i + 1}`, "worksheet", `worksheets/sheet${i + 1}.xml`));
  return `<Relationships xmlns="${NS_PKG_REL}">${sheetRels.join("")}`
    + rel(`rId${sheetCount + 1}`, "styles", "styles.xml")
    + rel(`rId${sheetCount + 2}`, "sharedStrings", "sharedStrings.xml")
    + "</Relationships>";
}

function rootRels() {
  return `<Relationships xmlns="${NS_PKG_REL}">`
    + `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>`
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
    + `<Relationship Id="rId3" Type="${NS_REL}/extended-properties" Target="docProps/app.xml"/>`
    + "</Relationships>";
}

// Document properties: optional in the format, but some spreadsheet apps expect them.
function coreProps() {
  return '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
    + 'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>scanit</dc:creator></cp:coreProperties>';
}

function appProps() {
  return '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">'
    + "<Application>scanit</Application></Properties>";
}

function contentTypes(sheetCount, drawings = []) {
  const ct = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const sheetsXml = Array.from({ length: sheetCount }, (_, i) =>
    `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${ct}.worksheet+xml"/>`).join("");
  return '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + (drawings.length ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : "")
    + `<Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/>`
    + `<Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/>`
    + `<Override PartName="/xl/sharedStrings.xml" ContentType="${ct}.sharedStrings+xml"/>`
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
    + sheetsXml
    + drawings.map(i => `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join("")
    + "</Types>";
}

// Cell styles, in STYLE order: normal, bold header, date and time, wrapped text, date.
function styles() {
  return `<styleSheet xmlns="${NS_MAIN}">`
    + '<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts>'
    + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="5">'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
    + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
    + '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
    + "</cellXfs>"
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + "</styleSheet>";
}
