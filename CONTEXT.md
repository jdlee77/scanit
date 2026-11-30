# scanit

A phone-based tool for recording the equipment in a Kit by scanning each Item's UPC or QR code, then handing the record off as an Excel workbook.

## Language

**Kit**:
A named group of Items recorded together, such as "Radio Cache 3", with optional Notes. A Kit stays open for changes until it is deleted.
_Avoid_: group, set, batch

**Item**:
One physical piece of equipment in a Kit, identified by its Serial and described by its Field values. A Serial appears at most once in a Kit, but may appear in more than one Kit.
_Avoid_: scan, entry, record

**Scan**:
The act of reading a UPC or QR code with the phone's camera to capture a Serial.
_Avoid_: using "scan" to mean the Item it produced

**Serial**:
The full contents of the code identifying one unit of equipment, scanned or typed in, which the user may correct before saving. A UPC identifies a product rather than a unit, so it is usually not a Serial.
_Avoid_: barcode, code, ID

**Field**:
A named detail recorded for every Item besides its Serial, such as Make or Model. There is one shared list of Fields for all Kits.
_Avoid_: column, property, attribute

**Pick list**:
The remembered values for one Field, growing each time a new value is entered, offered back as choices later.
_Avoid_: dropdown, options

**Settings**:
The Fields and their Pick lists. Settings can be saved to and loaded from a Settings file; Kits are not part of Settings.

**Phone scanner**:
A phone linked to a computer running scanit, used as its camera and its keypad: each code it reads is sent to the computer, which records it as if it had read it itself, and the form that opens on the computer is shown on the phone to fill in and save there. While linked, the phone keeps nothing and its own records aren't touched. Optional: each device also works on its own.
_Avoid_: remote, paired phone, client, companion

**Link**:
The connection between a computer and its Phone scanner, made by scanning a one-time linking code shown on the computer, and ended with Unlink or when the connection is lost for good.
_Avoid_: pair, sync, session, connection

**Dataset file**:
Everything recorded in scanit (every Kit with its Items and Notes, and the Fields and Pick lists) as one compact .json file, for sharing with someone or moving to another device. Loading one asks whether to add its Kits to this device's (nothing here is removed) or replace them. It isn't an Export: saving one doesn't mark Kits as exported.
_Avoid_: backup, import, database

**Export**:
An Excel workbook holding a Summary sheet listing the included Kits, then one sheet per Kit. The Export (and any Dataset file saved) are the only copies of Kit data that exist off the device.
_Avoid_: backup, report
