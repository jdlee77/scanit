// For the tests written when every Item had a built-in Serial: a Kit record set up with a Serial
// Field (Text, in the Scan sequence, Required and Unique, as an upgraded record has it), and the
// old way of adding and reading Items (addItem(kitId, serial, now, { format, values }), and from kit()
// and item(), item.serial, item.format and values without the Serial). The rules are the real record's.
import { KitRecord } from "../../src/kit-record.js";

export class SerialRecord extends KitRecord {
  constructor(doc) {
    super(doc);
    if (doc) return;
    const { field } = super.addField("Serial");
    super.setFieldOptions(field.id, { scan: "sequence", required: true, unique: true });
  }

  static fromJSON(doc) {
    return new SerialRecord(doc);
  }

  get serialId() {
    return super.fields().find(f => f.name === "Serial").id;
  }

  addItem(kitId, serial, now, { format, values = {}, ...rest } = {}) {
    return this.#shown(super.addItem(kitId, now, {
      values: { ...values, [this.serialId]: serial }, formats: format ? { [this.serialId]: format } : {}, ...rest }));
  }

  editItem(kitId, itemId, serial, { values = {}, ...rest } = {}) {
    const old = super.item(kitId, itemId);
    const format = old.formats?.[this.serialId];
    return this.#shown(super.editItem(kitId, itemId, {
      values: { ...values, [this.serialId]: serial },
      formats: format && old.values[this.serialId] === String(serial).trim() ? { [this.serialId]: format } : {}, ...rest }));
  }

  kit(id) {
    const kit = super.kit(id);
    return kit && { ...kit, items: kit.items.map(i => this.#oldItem(i)) };
  }

  // kits() is left as it is: the Export builder reads Items from it, Serial and all.

  item(kitId, itemId) {
    const item = super.item(kitId, itemId);
    return item && this.#oldItem(item);
  }

  startingValues(kitId) {
    return super.startingValues(kitId);
  }

  #shown(result) {
    return result.item ? { ...result, item: this.#oldItem(result.item) } : result;
  }

  #oldItem(item) {
    const { [this.serialId]: serial, ...values } = item.values;
    return { ...item, serial, format: item.formats?.[this.serialId], values };
  }
}
