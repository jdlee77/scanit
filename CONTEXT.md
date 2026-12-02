# scanit

A phone-based tool for recording the equipment in a Kit by scanning each Item's UPC or QR code, then handing the record off as an Excel workbook.

## Language

**Kit**:
A named group of Items recorded together, such as "Radio Cache 3", with optional Notes. A Kit stays open for changes until it is deleted.
_Avoid_: group, set, batch

**Item**:
One physical piece of equipment in a Kit, identified by its Serial and described by its Model, its Field values and any Photos. A Serial appears at most once in a Kit, but may appear in more than one Kit.
_Avoid_: scan, entry, record

**Scan**:
The act of reading a barcode or QR code with the phone's camera to capture a Model, a Serial or a Scannable Field's value. Recording an Item starts with scanning its Model, then its Serial. Scans read codes, never printed text.
_Avoid_: using "scan" to mean the Item it produced

**Model**:
The product an Item is, such as "XTS 5000", scanned first when recording it, or skipped when there's no code to scan. Every Item has a place for one. Scanning a Model already recorded fills in the new Item's Field values from the last Item with that Model, to change if needed. A scanned Model keeps its **Model code**, the code exactly as read. The first time a code is scanned as a Model in a Kit, it can be given a name (such as "XTS 5000" for "H18UCF9PW6AN"), offering the name last given to it in another Kit, or kept as the code. That Kit then uses the name whenever the code is scanned again, and renaming it there renames it on all that Kit's Items with that code. Filling in Field values matches Items by Model code, or by the typed Model when there's no code.
_Avoid_: product, type, part number

**Serial**:
The full contents of the code identifying one unit of equipment, scanned or typed in, which the user may correct before saving. A UPC identifies a product rather than a unit, so it is usually not a Serial.
_Avoid_: barcode, code, ID

**Field**:
A named detail recorded for every Item, such as Model, Serial, Make or Asset Tag. There is one shared list of Fields for all Kits, set up by the user in Settings; a new install has none. Each Field has a Field type, and options for how it works, such as Scannable (its value can be scanned as well as typed).
_Avoid_: column, property, attribute

**Field type**:
What kind of value a Field holds, which decides how it's entered and how it appears in the Export: Text (one line, with a Pick list), Number, Date, Yes/No, Choice (one of a fixed list of Choices set up in Settings) or Long text (several lines).
_Avoid_: format, kind, input type

**Pick list**:
The remembered values for one Field, growing each time a new value is entered, offered back as choices later.
_Avoid_: dropdown, options

**Photo**:
A picture of an Item or of a whole Kit, taken with the camera or chosen from the device, and shrunk when saved. An Item or Kit holds up to five.
_Avoid_: image, picture, attachment

**Settings**:
The Fields (with which are Scannable) and their Pick lists. Settings can be saved to and loaded from a Settings file; Kits are not part of Settings.

**Phone scanner**:
A phone linked to a computer running scanit, used as its camera and its keypad: each code it reads is sent to the computer, which records it as if it had read it itself, and the form that opens on the computer is shown on the phone to fill in and save there. While linked, the phone keeps nothing and its own records aren't touched. Optional: each device also works on its own.
_Avoid_: remote, paired phone, client, companion

**Link**:
The connection between a computer and its Phone scanner, made by scanning a one-time linking code shown on the computer, and ended with Unlink or when the connection is lost for good.
_Avoid_: pair, sync, session, connection

**Dataset file**:
Everything recorded in scanit (every Kit with its Items, Notes and, if chosen when saving, Photos, and the Fields and Pick lists) as one compact .json file, for sharing with someone or moving to another device. Loading one asks whether to add its Kits to this device's (nothing here is removed) or replace them. It isn't an Export: saving one doesn't mark Kits as exported.
_Avoid_: backup, import, database

**Export**:
An Excel workbook holding a Summary sheet listing the included Kits, then one sheet per Kit, with the Photos shown small beside their Items if chosen when saving. The Export (and any Dataset file saved) are the only copies of Kit data that exist off the device.
_Avoid_: backup, report
