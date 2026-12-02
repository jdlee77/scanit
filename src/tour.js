// The tour: a short, step-by-step introduction to scanit, offered on the Kit list to people who
// haven't taken it, and always available from Help. Also the author credit shown around the app.
import { el } from "./dom.js";

export const AUTHOR = { name: "Jon Lee", url: "https://jdlee77.github.io/" };

const SEEN_KEY = "scanit.tourOffered";

/**
 * Each step: a title, a sentence or two, a few short points, and optionally a button that opens
 * the screen being described ({ label, href }).
 */
export const TOUR_STEPS = [
  {
    title: "Welcome to scanit",
    intro: "scanit records the equipment in a Kit, such as a radio cache, a laptop cart or a go-bag, "
      + "by scanning each Item's barcode or QR code. When you're done, Export sends it all as one Excel workbook.",
    points: [
      "A Kit is a named group of equipment you record together.",
      "An Item is one piece of equipment, described by the Fields you set up (such as Model and Serial) and any Photos.",
      "Use it on a phone on its own, or on a computer with your phone as the scanner.",
      "Everything stays on this device until you Export it.",
    ],
  },
  {
    title: "Find your way around",
    intro: "scanit is laid out for the screen you're on.",
    points: [
      "On a phone, the bar across the top has Help and Settings on the right, and a back link on the left inside a Kit.",
      "On a computer, the sidebar lists every Kit with its count, and has Phone scanner, Export, Help and Settings.",
      "Settings ends with the version you're running, so you can tell when an update has arrived.",
    ],
  },
  {
    title: "Set up your Fields",
    intro: "Fields are the details you record for every Item, such as Model, Serial, Asset Tag or Condition. "
      + "scanit starts with none: set them up once in Settings and every Kit uses them.",
    points: [
      "Open Settings, type a name under New Field, choose its type, then tap Add Field.",
      "Types: Text, Number, Date (with a Today button), Yes/No (a tick box), Choice (a list you set up) and Long text.",
      "Use ↑ and ↓ to set the order. The Item form and the Export follow it, and lists show the first two Fields.",
      "Tap a Field to rename it, change its type, set how it works, or remove it.",
    ],
    action: { label: "Open Settings", href: "#settings" },
  },
  {
    title: "How each Field works",
    intro: "On a Field's page, choose how it's filled in and what it checks.",
    points: [
      "Scanning: typed only, a Scan button on the Item form, or in the scan sequence (read in turn when you tap Scan).",
      "Required: every Item must have one. Unique: never the same twice in a Kit, and you're asked before saving one already in another Kit.",
      "Name its codes: the first time a Kit scans a code, it asks what to call it (XTS 5000 instead of H18UCF9PW6AN).",
      "Fills in the others: a value recorded before fills in the rest of the Item from its last Item.",
    ],
    action: { label: "Open Settings", href: "#settings" },
  },
  {
    title: "Pick lists and the Settings file",
    intro: "Each Field remembers the values you enter as its Pick list. Next time, tap a value instead of typing it.",
    points: [
      "Pick lists grow by themselves as you record Items.",
      "Fix a typo in Settings: open the Field and tap Rename beside the value in its Pick list.",
      "Save Settings file to share your Fields (types, options, Pick lists and Choices) with a teammate, who taps "
        + "Load Settings file on their device. Kits are never part of it.",
    ],
    action: { label: "Open Settings", href: "#settings" },
  },
  {
    title: "Create a Kit",
    intro: "On the Kit list, type a name such as Radio Cache 3 and tap Create Kit.",
    points: [
      "Tap a Kit to open it.",
      "Inside a Kit, Edit Kit lets you rename it and add Notes: where it's kept, who checked it, what's missing.",
      "Notes appear at the top of that Kit's sheet in the Export.",
    ],
    action: { label: "Go to the Kit list", href: "#" },
  },
  {
    title: "Scan Items",
    intro: "Open a Kit and tap Scan. The camera reads each Field in the scan sequence in turn, such as the Model, then the Serial: "
      + "point it so each code sits inside the white box.",
    points: [
      "Each read beeps, flashes and buzzes, then asks for the next Field, then shows the Item form.",
      "No code for one? Tap Skip, and type it on the form if you know it.",
      "Check the Item form, fill in the Fields, then tap Save & scan next to keep going.",
      "The camera starts on the phone's main back lens at 1.0×. Use the Zoom slider for small labels, "
        + "or choose another lens from the Camera list.",
      "Struggling to read one? Tap the picture for a still shot, turn on the flashlight, or use Take a photo. "
        + "No codes at all? Tap Type an Item.",
      "A UPC or EAN (the shop barcode) identifies the product, not this unit. Scan the serial number label instead if there is one.",
    ],
  },
  {
    title: "Name codes once",
    intro: "For a Field that names its codes, such as Model, the first time a Kit scans a code scanit asks what to call it. "
      + "The Kit remembers, so the next radio is just Model, Serial, Save.",
    points: [
      "Type a name and tap Use this name, or tap Keep code to show the code itself.",
      "Another Kit asks again, offering the name you used last time.",
      "Spotted a typo? Open Code names at the bottom of the Kit and tap Rename: every Item with that code follows.",
      "The Export has the name, and the code it stands for beside it.",
    ],
  },
  {
    title: "Values carry over",
    intro: "A new Item starts with the previous Item's values, except Unique Fields and those in the scan sequence. "
      + "A Field that fills in the others fills them from the last Item with the same value.",
    points: [
      "Change only what's different, then save.",
      "Only Required Fields must be filled in; leave the rest blank if you like.",
    ],
  },
  {
    title: "Add Photos",
    intro: "Add up to five Photos to each Item, and five to the Kit itself: the label, the condition, the whole case.",
    points: [
      "On the Item form, tap Take photo to use the camera, or Choose photo for one already on the device.",
      "For the Kit, open Kit Photos on the Kit's page. They're saved as soon as you add them.",
      "Photos are made smaller to save space, and still clear enough to read a label. Tap one to see it full size.",
      "Export and the Dataset file ask whether to include the Photos. Including them makes the file bigger.",
    ],
  },
  {
    title: "Link your phone to a computer",
    intro: "Working at a computer? Use your phone as its scanner. The computer keeps the records; the phone does the scanning.",
    points: [
      "On the computer, choose Phone scanner in the sidebar. It shows a QR code.",
      "Scan that code with your phone's camera. It opens scanit on the phone, linked to the computer.",
      "Or, in scanit on the phone, go to Settings → Phone scanner → Scan a computer's code, or type the code shown under the QR code.",
      "A code works for one phone, for 10 minutes. Both devices need internet; the same Wi-Fi works best.",
    ],
    action: { label: "Open Phone scanner", href: "#phone" },
  },
  {
    title: "Scan from your phone",
    intro: "Once linked, you can record a whole Kit from the phone without touching the computer.",
    points: [
      "Open a Kit on the computer. The phone shows its Scan button: tap it to start the camera.",
      "The phone scans each Field in the scan sequence, with Skip under its camera. A new code is named on the computer.",
      "The Item form then opens on both screens. Fill it in on the phone, add Photos with its camera, and tap Save & scan next.",
      "The computer lists the Kit's Items as they arrive, newest first, with the latest marked.",
      "Anything the computer won't save, such as a Serial already in the Kit, shows on the phone too.",
      "Tap Stop on the phone, or Use this computer's camera instead on the computer, to unlink. Nothing is kept on the phone.",
    ],
  },
  {
    title: "Fix mistakes",
    intro: "Nothing is final: you can correct a Kit at any time.",
    points: [
      "Tap any Item in a Kit to change its values or Photos, or to delete it.",
      "To move an Item to another Kit, delete it, then scan it into the other Kit.",
      "scanit won't save the same value twice in one Kit for a Unique Field, such as Serial. If it's already in another Kit, "
        + "it tells you which, and you can tap Save anyway.",
      "Delete Kit is under Edit Kit. It asks first, and warns you if the Kit hasn't been exported.",
    ],
  },
  {
    title: "Export and share",
    intro: "The Export is the only copy of your Kits that leaves this device, so send it often.",
    points: [
      "Tap Export. Untick any Kits to leave out, then tap Export again.",
      "On a phone, the Share menu opens: send the workbook by email, Teams, Drive and so on. On a computer, it downloads.",
      "The workbook has a Summary sheet, then one sheet per Kit, with the Photos beside their Items if included.",
      "Each Kit shows Not exported yet, Exported or Changed since export, and a reminder counts the Kits still to send.",
    ],
  },
  {
    title: "Use it anywhere",
    intro: "After your first visit, scanit works with no signal, in cages, basements and trailers.",
    points: [
      "Add scanit to your home screen so it opens like an app. On iPhone: tap Share, then Add to Home Screen.",
      "On iPhone, do that before recording Kits: the Home Screen app keeps its own data, separate from Safari.",
      "Safari can delete a website's saved data after about seven days without a visit. The Home Screen app keeps it.",
      "Updates arrive by themselves: close scanit and open it again to switch. Tap Help to see this tour again.",
    ],
  },
];

/** "scanit by Jon Lee", linking to Jon's contact page. */
export function madeBy() {
  return el("p", { class: "made-by" }, "scanit by ",
    el("a", { href: AUTHOR.url, target: "_blank", rel: "noopener" }, AUTHOR.name));
}

const tourLink = n => `#help/${n}`;

/** Step n (1 to the number of steps) of the tour. */
export function tourScreen(n) {
  rememberOffered(); // opening the tour answers the offer on the Kit list
  const total = TOUR_STEPS.length;
  const step = TOUR_STEPS[Math.min(Math.max(n, 1), total) - 1];
  const number = TOUR_STEPS.indexOf(step) + 1;
  const isLast = number === total;

  const nav = el("div", { class: "tour-nav" },
    number > 1 ? el("a", { href: tourLink(number - 1), class: "button secondary" }, "Back") : el("span"),
    isLast ? el("a", { href: "#", class: "button" }, "Start using scanit")
      : el("a", { href: tourLink(number + 1), class: "button" }, "Next"));

  return [
    el("nav", { class: "top split" },
      el("a", { href: "#", class: "back" }, "All Kits"),
      isLast ? el("span") : el("a", { href: "#" }, "Skip tour")),
    el("p", { class: "meta tour-progress" }, `Step ${number} of ${total}`),
    el("div", { class: "tour-dots", "aria-hidden": "true" },
      ...TOUR_STEPS.map((_, i) => el("span", { class: i + 1 === number ? "on" : "" }))),
    el("h1", {}, step.title),
    el("p", { class: "tour-intro" }, step.intro),
    el("ul", { class: "tour-points" }, ...step.points.map(point => el("li", {}, point))),
    step.action ? el("a", { href: step.action.href, class: "button secondary tour-action" }, step.action.label) : "",
    nav,
    isLast ? madeBy() : "",
  ];
}

function wasOffered() {
  try { return localStorage.getItem(SEEN_KEY) === "yes"; } catch { return false; }
}
function rememberOffered() {
  try { localStorage.setItem(SEEN_KEY, "yes"); } catch { /* offered again next time; harmless */ }
}

/** The "New to scanit?" offer for the Kit list, or "" once the tour was taken or the offer turned down. */
export function tourOffer() {
  if (wasOffered()) return "";
  const notNow = el("button", { type: "button", class: "secondary small-button" }, "Not now");
  const box = el("aside", { class: "tour-offer", "aria-label": "Take the tour" },
    el("p", {}, el("strong", {}, "New to scanit? "),
      "A short tour shows how to set up Fields, scan Items, use your phone as a computer's scanner, fix mistakes and Export."),
    el("div", { class: "row" }, el("a", { href: tourLink(1), class: "button small-button" }, "Take the tour"), notNow));
  notNow.addEventListener("click", () => { rememberOffered(); box.remove(); });
  return box;
}
