# scanit

A phone-based tool for recording the equipment in a Kit by scanning each Item's barcodes and QR codes into the Fields the user sets up, then handing the record off as an Excel workbook.

## Language

**Kit**:
A named group of Items recorded together, such as "Radio Cache 3", with optional Notes. A Kit stays open for changes until it is deleted.
_Avoid_: group, set, batch

**Item**:
One physical piece of equipment in a Kit, described by its Field values and any Photos. An Item needs at least one value.
_Avoid_: scan, entry, record

**Scan**:
The act of reading a barcode or QR code with the phone's camera to capture a Field's value. Scans read codes, never printed text.
_Avoid_: using "scan" to mean the Item it produced

**Scan sequence**:
The Fields read one after another, in Settings order, when the user taps Scan to record an Item; each can be skipped. The Item form opens after the last.
_Avoid_: steps, workflow

**Field**:
A named detail recorded for every Item, such as Model, Serial, Make or Asset Tag. There is one shared list of Fields for all Kits, set up by the user in Settings; a new install has none. Each Field has a Field type and options for how it works:
- its scan setting: Off, Scan button (scanned or typed on the Item form), or in the Scan sequence;
- **Required**: every Item must have a value;
- **Unique**: a value appears at most once in a Kit, and saving one already in another Kit is asked about first;
- **Name its codes**: see Code name;
- **Fills in the others**: recording a value seen before fills in the new Item's other Field values from the last Item with it, to change if needed (matched by code when scanned, else by the value typed).
_Avoid_: column, property, attribute

**Code name**:
The name a Kit gives a code scanned into a Field that names its codes, such as "XTS 5000" for the Model code "H18UCF9PW6AN". The first time a Kit scans a code into that Field it asks for a name, offering the one given last in another Kit, or the code can be kept as it is. The Item keeps both the name and the code. Renaming a Code name in a Kit renames it on all that Kit's Items with that code.
_Avoid_: alias, label, nickname

**Field type**:
What kind of value a Field holds, which decides how it's entered and how it appears in the Export: Text (one line, with a Pick list), Number, Date, Yes/No, Choice (one of a fixed list of Choices set up in Settings) or Long text (several lines). Only Text and Number Fields can be scanned. Renaming a Choice renames it on the Items that have it; removing one leaves those Items as they are.
_Avoid_: format, kind, input type

**Pick list**:
The remembered values for one Text Field, growing each time a new value is entered, offered back as choices later.
_Avoid_: dropdown, options

**Photo**:
A picture of an Item or of a whole Kit, taken with the camera or chosen from the device, and shrunk when saved. An Item or Kit holds up to five.
_Avoid_: image, picture, attachment

**Settings**:
The Fields (with their Field types and options) and their Pick lists and Choices. Settings can be saved to and loaded from a Settings file; Kits are not part of Settings.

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
