// Phone scanner screens: linking a phone to this computer (the QR code and the link's status),
// the panel that stands in for the camera while a phone is scanning, and the phone's own side
// (scanning a computer's code, then scanning for it, and filling in on the phone the form each scan
// opens on the computer). The link itself is phone-link.js.
//
// This file started out identical in jdlee77/scanit and jdlee77/shelfit. scanit's copy has since
// added camera forms (cameraArea) and Photos from the phone; shelfit's can take this one when it needs them.
// The app passes in everything app-specific (ctx).
import {
  hostLink, phoneLink, newLinkCode, showCode, linkUrl, codeFromText,
  WAITING, CONNECTING, LINKED, RECONNECTING, DISCONNECTED, EXPIRED, FAILED,
} from "./phone-link.js";
import { qrcode } from "../vendor/qrcode-generator-2.0.4.js";
import { createScanner } from "./scanner.js";
import { el, messageLine } from "./dom.js";

/**
 * ctx: {
 *   app: "scanit" | "shelfit", scanner (the app's camera scanner), deliver(read) (record a scan as if
 *   the camera had read it), target() (where a scan would go now, as a phrase such as "scanning into
 *   Box 1" or "lending to Sam", or null),
 *   notReady() (what to tell the phone when target() is null), render(message), backLink() (an element),
 *   preparePhoto(file) (optional: a picture taken on the phone, made ready to send, as a data: address)
 * }
 * Returns { scanner, screenFor, onRead, afterRender, topBarLink, useMyPhoneButton, settingsSection, isLinked, formArea, cameraArea }.
 * Use the returned scanner in place of the app's own: while a phone is linked it shows the phone
 * panel instead of the camera, and doesn't turn the computer's camera on.
 *
 * formArea(...children) wraps the part of a screen a linked phone can fill in and press (a new
 * Item's form, a Collection's Scan button). The phone is shown its headings, notes, boxes, Pick
 * lists and buttons; a button pressed there fills in the computer's boxes with what was typed on
 * the phone and then presses the same button on the computer, so every rule and question is the app's own.
 * cameraArea(...children) is the same for a scanning screen: the phone keeps its camera on, with the
 * area's headings and buttons (such as "Skip Model") below it.
 * A file input marked data-phone-photo is shown on the phone as Take photo and Choose photo buttons;
 * the picture reaches the computer's input as a "phone-photo" event carrying it as a data: address.
 */
export function phoneScanner(ctx) {
  let host = null; // this device's link, as the computer: { link, code, url, status, detail, lastScan }
  // this device's link, as the phone scanner: { link, code, status, detail, target, lastAnswer, form, edits, pressed, focus }
  // form: the computer's form shown here, or null; edits: what's been typed into it here, by key;
  // pressed: the label of the button pressed and not yet answered; focus: the box to focus after redrawing.
  let phone = null;
  let codeReader = null; // a scanner for reading a computer's QR code, made when first needed
  const hash = () => location.hash;

  const isLinked = () => host?.status === LINKED || host?.status === RECONNECTING;

  // ---- The computer's side ----------------------------------------------------------

  function startHost() {
    host?.link.stop();
    const code = newLinkCode();
    const url = linkUrl(location.href, code);
    host = { code, url, status: WAITING, detail: "", lastScan: null };
    const mine = host;
    host.link = hostLink({
      app: ctx.app, code,
      onStatus(status, detail) {
        if (host !== mine) return;
        Object.assign(host, { status, detail: detail ?? "" });
        // Redraw where it shows: the Phone scanner page, or a scanning screen (nothing being typed there).
        if (hash() === "#phone" || ctx.target()) {
          ctx.render();
          if (!isLinked() && ctx.target()) ctx.scanner.scan(); // back to this computer's camera
        }
      },
      async onScan(read) {
        if (!ctx.target()) return { ok: false, text: ctx.notReady() };
        host.lastScan = read.raw;
        flashPanel();
        await ctx.deliver(read);
        return { ok: true, text: `Sent ${read.raw}` };
      },
      onPress: pressOnComputer,
    });
  }

  function unlink() {
    host?.link.stop();
    host = null;
  }

  /** The Phone scanner page on the computer: the code while waiting, the status once linked. */
  function hostScreen(message) {
    if (!host || [DISCONNECTED, EXPIRED].includes(host.status) && !host.shown) startHost();
    host.shown = true;
    const again = label => {
      const button = el("button", { type: "button" }, label);
      button.addEventListener("click", () => { startHost(); host.shown = true; ctx.render(); });
      return button;
    };
    const unlinkButton = el("button", { type: "button", class: "secondary" }, "Unlink");
    unlinkButton.addEventListener("click", () => { unlink(); ctx.render({ notice: "Phone scanner unlinked." }); });

    let body;
    if (host.status === WAITING) {
      body = [
        el("p", {}, "Scan this code with your phone's camera. It opens this app on the phone as a scanner for this computer."),
        qrPicture(host.url),
        el("p", { class: "link-code" }, "Or open this app on the phone, go to Settings → Phone scanner → Scan a computer's code, "
          + "and type: ", el("strong", {}, showCode(host.code))),
        el("p", { class: "small" }, "Waiting for your phone… The code works once, for 10 minutes. "
          + "Both devices need internet; the same Wi-Fi works best."),
      ];
    } else if (isLinked()) {
      const where = ctx.target();
      body = [
        el("p", { role: "status", class: "notice" }, host.status === LINKED ? "Phone scanner linked." : "Phone scanner reconnecting…"),
        el("p", {}, where ? `Now ${where}.` : ctx.notReady()),
        el("div", { class: "row" }, unlinkButton),
      ];
    } else if (host.status === EXPIRED) {
      body = [el("p", {}, "That code wasn't used in time."), again("Show a new code")];
    } else if (host.status === FAILED) {
      body = [el("p", { role: "alert", class: "error" }, host.detail), again("Try again")];
    } else {
      body = [el("p", { role: "alert", class: "error" }, `Phone scanner disconnected. ${host.detail}`), again("Link again")];
    }
    return [ctx.backLink(), el("h1", {}, "Phone scanner"), messageLine(message), ...body];
  }

  function qrPicture(text) {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const box = el("div", { class: "link-qr", role: "img", "aria-label": "Linking code for your phone" });
    box.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 3, scalable: true });
    box.dataset.link = text; // for the tests, which can't scan a screen
    return box;
  }

  // While linked, the panel that stands in for the camera on the computer's scanning screens.
  const panel = el("div", { class: "phone-panel", role: "region", "aria-label": "Phone scanner" });
  function flashPanel() {
    panel.classList.add("hit");
    setTimeout(() => panel.classList.remove("hit"), 400);
  }
  function panelContents() {
    const useComputer = el("button", { type: "button", class: "secondary small-button" }, "Use this computer's camera instead");
    useComputer.addEventListener("click", () => {
      unlink();
      ctx.render({ notice: "Phone scanner unlinked: using this computer's camera." });
      if (ctx.target()) ctx.scanner.scan();
    });
    panel.replaceChildren(
      el("p", { class: "phone-panel-title" }, host.status === LINKED ? "Scanning with your phone" : "Phone scanner reconnecting…"),
      el("p", { class: "small" }, host.lastScan ? `Last scan: ${host.lastScan}` : "Scan with your phone; each code arrives here."),
      useComputer);
    return panel;
  }

  /** The app's scanner, made link-aware. */
  const scanner = {
    get element() { return isLinked() ? panelContents() : ctx.scanner.element; },
    scan() { if (!isLinked()) ctx.scanner.scan(); },
    stop() { ctx.scanner.stop(); },
  };

  // ---- The form a phone fills in (the computer's side) ---------------------------------

  const formIds = new WeakMap(); // each form area drawn -> its number, so a press meant for an old one is ignored
  let nextFormId = 1;
  let watcher = null, watchTimer = null;

  /** The open form area as plain data for the phone ({ id, items }), and the elements its keys stand for. */
  function readForm() {
    const root = document.querySelector("[data-phone-form]");
    if (!root) return null;
    if (!formIds.has(root)) formIds.set(root, nextFormId++);
    const items = [], controls = [];
    collect(root, items, controls);
    return { id: formIds.get(root), items, controls, camera: root.dataset.phoneForm === "camera" };
  }

  function collect(node, items, controls) {
    for (const child of node.children) {
      if (child.hidden || child.dataset.phoneSkip !== undefined) continue; // data-phone-skip: the phone has its own
      const tag = child.tagName;
      const add = item => items.push({ ...item, key: controls.push(child) - 1 });
      if (child.matches(".choices")) {
        const box = items.findLast(i => i.kind === "input");
        if (box) box.picks = child.dataset.picks ? JSON.parse(child.dataset.picks) : [];
      } else if (child.matches("input[type=checkbox]")) {
        add({ kind: "check", label: labelOf(child), value: child.checked ? "true" : "false" });
      } else if (child.matches("input[type=file][data-phone-photo]")) {
        if (!child.disabled) add({ kind: "photo", label: labelOf(child) || "Add photo" });
      } else if (child.matches("label, nav, a.back")) {
        continue;
      } else if (/^H[1-6]$/.test(tag)) {
        items.push({ kind: "heading", text: child.textContent.trim() });
      } else if (tag === "P") {
        const text = child.textContent.trim();
        if (text) items.push({ kind: "text", text, tone: ["error", "notice", "note", "meta", "small"].find(t => child.classList.contains(t)) ?? "" });
      } else if (tag === "TEXTAREA" || tag === "INPUT" && !["checkbox", "radio", "hidden", "file", "submit", "button"].includes(child.type)) {
        add({ kind: "input", label: labelOf(child), value: child.value, multiline: tag === "TEXTAREA", inputmode: child.getAttribute("inputmode") ?? "",
          ...(child.type === "date" && { date: true }) });
      } else if (tag === "SELECT") {
        add({ kind: "select", label: labelOf(child), value: child.value, options: [...child.options].map(o => ({ value: o.value, text: o.textContent })) });
      } else if (tag === "BUTTON" || child.matches("a.button")) {
        add({ kind: "button", label: child.textContent.trim(), primary: !child.classList.contains("secondary"), danger: child.classList.contains("danger") });
      } else {
        collect(child, items, controls);
      }
    }
  }
  const labelOf = control => (control.id && document.querySelector(`label[for="${CSS.escape(control.id)}"]`)?.textContent.trim())
    || control.getAttribute("aria-label") || "";

  /** Show the phone the form open now (or none). Sent only when something the phone would see changed. */
  function sendForm() {
    if (!isLinked()) return;
    const form = readForm();
    host.link.setForm(form && { id: form.id, items: form.items, ...(form.camera && { camera: true }) });
  }

  /** The phone pressed a button on its copy of the form: fill in the computer's form, then press it here. */
  function pressOnComputer({ formId, key, values }) {
    const form = readForm();
    if (!form || form.id !== formId) return; // the computer moved on; the phone gets the new screen anyway
    for (const [k, value] of Object.entries(values)) {
      const control = form.controls[k];
      if (control?.type === "file") {
        if (Number(k) === key) control.dispatchEvent(new CustomEvent("phone-photo", { detail: value }));
        continue;
      }
      if (control?.type === "checkbox") {
        if (control.checked !== (value === "true")) { control.checked = value === "true"; control.dispatchEvent(new Event("change", { bubbles: true })); }
        continue;
      }
      if (!control || !/^(INPUT|TEXTAREA|SELECT)$/.test(control.tagName) || control.value === value) continue;
      control.value = value;
      control.dispatchEvent(new Event(control.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    }
    const button = form.controls[key];
    if (button && (button.tagName === "BUTTON" || button.tagName === "A")) button.click();
  }

  /** While linked, notice the form changing by itself (a Lookup filling in the title, a "Save anyway?" question). */
  function watchForm() {
    if (watcher || typeof MutationObserver === "undefined") return;
    watcher = new MutationObserver(() => {
      clearTimeout(watchTimer);
      watchTimer = setTimeout(sendForm, 50);
    });
    watcher.observe(document.body, { subtree: true, childList: true, characterData: true });
  }

  /** After every screen is drawn: tell the phone where its scans go now, and what form is open. */
  function afterRender() {
    if (isLinked()) {
      host.link.setTarget(ctx.target());
      sendForm();
      watchForm();
    }
    restorePhoneFocus();
  }

  /** The part of a screen a linked phone can fill in and press. */
  const formArea = (...children) => el("div", { class: "phone-form-area", "data-phone-form": "" }, ...children);
  /** The same, on a scanning screen: the phone shows it under its camera. */
  const cameraArea = (...children) => el("div", { class: "phone-form-area", "data-phone-form": "camera" }, ...children);

  // ---- The phone's side ---------------------------------------------------------------

  function startPhone(code) {
    phone?.link.stop();
    phone = { code, status: CONNECTING, detail: "", target: null, lastAnswer: null, form: null, edits: {}, pressed: null, focus: null };
    const mine = phone;
    phone.link = phoneLink({
      app: ctx.app, code,
      onStatus(status, detail) {
        if (phone !== mine) return;
        Object.assign(phone, { status, detail: detail ?? "" });
        if (hash() !== `#phone/${code}`) return;
        ctx.render();
        cameraOnOrOff();
      },
      onTarget(label) {
        if (phone !== mine) return;
        phone.target = label;
        if (hash() === `#phone/${code}`) ctx.render();
      },
      onForm(form) {
        if (phone !== mine) return;
        const before = phone.form;
        if (form?.id !== before?.id) phone.edits = {};
        // A button pressed here closed the form (back to the camera): it was taken (a refusal or
        // question would keep it open).
        const closed = before && !before.camera && (!form || form.camera);
        if (closed && phone.pressed) phone.lastAnswer = { ok: true, text: /^save/i.test(phone.pressed) ? "Saved" : "Done" };
        else if (form && form.id !== before?.id && phone.pressed) phone.lastAnswer = null;
        phone.pressed = null;
        phone.form = form;
        if (hash() !== `#phone/${code}`) return;
        const active = document.activeElement;
        if (active?.dataset?.key !== undefined) phone.focus = { key: active.dataset.key, start: active.selectionStart, end: active.selectionEnd };
        ctx.render();
        cameraOnOrOff();
      },
    });
  }

  /** The camera runs while linked with no form to fill in (or a camera form); a form on screen takes its place. */
  function cameraOnOrOff() {
    if (phone?.status === LINKED && (!phone.form || phone.form.camera)) ctx.scanner.scan();
    else ctx.scanner.stop();
  }

  function restorePhoneFocus() {
    const focus = phone?.focus;
    if (!focus) return;
    phone.focus = null;
    const box = document.querySelector(`.phone-form [data-key="${focus.key}"]`);
    if (!box) return;
    box.focus();
    try { box.setSelectionRange(focus.start, focus.end); } catch { /* not a text box */ }
  }

  /** The computer's form, on the phone: typed into here, then sent with the button pressed. */
  function phoneFormElement() {
    const form = phone.form;
    const valueOf = item => phone.edits[item.key] ?? item.value;
    const values = () => Object.fromEntries(form.items.filter(i => ["input", "select", "check"].includes(i.kind)).map(i => [i.key, valueOf(i)]));
    const press = (item, extra = {}) => {
      if (phone.pressed) return;
      if (!phone.link.press(form.id, item.key, { ...values(), ...extra })) {
        phone.lastAnswer = { ok: false, text: "Not sent: reconnecting to the computer. Try again once linked." };
        return ctx.render();
      }
      phone.pressed = item.label;
      ctx.render();
    };
    const submitWith = form.camera ? null : form.items.find(i => i.kind === "button" && i.primary);
    const nodes = [];
    let buttons = null; // buttons next to each other share a row
    for (const item of form.items) {
      if (item.kind !== "button") buttons = null;
      const id = `phone-form-${item.key}`;
      if (item.kind === "heading") nodes.push(el("h2", {}, item.text));
      else if (item.kind === "text") nodes.push(el("p", { class: item.tone, ...{ error: { role: "alert" }, notice: { role: "status" } }[item.tone] }, item.text));
      else if (item.kind === "input") {
        const box = el(item.multiline ? "textarea" : "input", {
          id, "data-key": String(item.key), autocomplete: "off", ...(item.inputmode && { inputmode: item.inputmode }),
          ...(item.multiline && { rows: "2" }), ...(!item.multiline && { enterkeyhint: "next" }), ...(item.date && { type: "date" }),
        });
        box.value = valueOf(item);
        const choices = el("div", { class: "choices", role: "group", "aria-label": `${item.label} choices` });
        const showChoices = () => {
          const typed = box.value.trim().toLocaleLowerCase();
          choices.replaceChildren(...(item.picks ?? [])
            .filter(p => p.toLocaleLowerCase().includes(typed) && p.toLocaleLowerCase() !== typed)
            .map(pick => {
              const choice = el("button", { type: "button", class: "choice" }, pick);
              choice.addEventListener("click", () => { box.value = pick; phone.edits[item.key] = pick; showChoices(); });
              return choice;
            }));
        };
        box.addEventListener("input", () => { phone.edits[item.key] = box.value; showChoices(); });
        showChoices();
        let today = "";
        if (item.date) {
          today = el("button", { type: "button", class: "secondary scan-field" }, "Today");
          today.addEventListener("click", () => {
            const d = new Date(), pad = n => String(n).padStart(2, "0");
            box.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
            phone.edits[item.key] = box.value;
          });
        }
        nodes.push(el("div", { class: "field-input" }, el("label", { for: id }, item.label),
          today ? el("div", { class: "row" }, box, today) : box, item.picks ? choices : ""));
      } else if (item.kind === "check") {
        const box = el("input", { type: "checkbox", id, "data-key": String(item.key) });
        box.checked = valueOf(item) === "true";
        box.addEventListener("change", () => { phone.edits[item.key] = box.checked ? "true" : "false"; });
        nodes.push(el("div", { class: "field-input scannable" }, box, el("label", { for: id }, item.label)));
      } else if (item.kind === "select") {
        const select = el("select", { id, "data-key": String(item.key) },
          ...item.options.map(o => el("option", { value: o.value }, o.text)));
        select.value = valueOf(item);
        select.addEventListener("change", () => { phone.edits[item.key] = select.value; });
        nodes.push(el("label", { for: id }, item.label), select);
      } else if (item.kind === "photo") {
        // Take a picture here (or choose one), and send it to the computer's form with what's been typed.
        const row = el("div", { class: "row photo-buttons" });
        for (const [suffix, text, extra] of [["take", "Take photo", { capture: "environment" }], ["choose", "Choose photo", {}]]) {
          const input = el("input", { type: "file", id: `${id}-${suffix}`, accept: "image/*", class: "visually-hidden", ...extra });
          input.disabled = Boolean(phone.pressed);
          input.addEventListener("change", async () => {
            const file = input.files[0];
            input.value = "";
            if (!file || phone.pressed) return;
            let picture;
            try {
              picture = await (ctx.preparePhoto ?? readAsDataUrl)(file);
            } catch (error) {
              console.error(error);
              phone.lastAnswer = { ok: false, text: "That picture couldn't be used. Take it again." };
              return ctx.render();
            }
            press(item, { [item.key]: picture });
          });
          row.append(el("label", { for: input.id, class: `file-button${suffix === "choose" ? " secondary" : ""}` }, text), input);
        }
        nodes.push(row);
        buttons = null;
      } else if (item.kind === "button") {
        const button = el("button", {
          type: item === submitWith ? "submit" : "button",
          class: [item.primary ? "" : "secondary", item.danger ? "danger" : ""].join(" ").trim(),
        }, item.label);
        button.disabled = Boolean(phone.pressed);
        if (item !== submitWith) button.addEventListener("click", () => press(item));
        if (!buttons) { buttons = el("div", { class: "buttons" }); nodes.push(buttons); }
        buttons.append(button);
      }
    }
    const element = el("form", { class: "stack-form phone-form", "aria-label": "The computer's form" }, ...nodes,
      phone.pressed ? el("p", { class: "small", role: "status" }, `${phone.pressed}: sent to the computer…`) : "");
    element.addEventListener("submit", event => { event.preventDefault(); if (submitWith) press(submitWith); });
    return element;
  }

  /** The phone, linked as a scanner: the camera, where scans are going, and what happened to the last one. */
  function phoneScreen(code) {
    if (phone?.code !== code) startPhone(code);
    const stop = el("button", { type: "button", class: "secondary" }, "Stop");
    stop.addEventListener("click", () => { phone.link.stop(); phone = null; ctx.scanner.stop(); location.hash = "#"; });
    const bar = {
      [CONNECTING]: "Linking to the computer…",
      [LINKED]: phone.form && !phone.form.camera ? "Linked to computer" : `Linked to computer · ${phone.target ?? ctx.notReady()}`,
      [RECONNECTING]: "Reconnecting to the computer… Scans aren't sent until it's back.",
    }[phone.status];
    const ended = [FAILED, DISCONNECTED].includes(phone.status);
    const answer = phone.lastAnswer;
    return [
      el("h1", {}, "Phone scanner"),
      ended ? el("p", { role: "alert", class: "error" }, phone.detail)
        : el("p", { class: phone.status === LINKED ? "notice phone-bar" : "note phone-bar", role: "status" }, bar),
      answer ? el("p", { class: answer.ok ? "notice sent" : "error", role: answer.ok ? "status" : "alert" },
        answer.ok ? `${answer.text} ✓` : answer.text) : "",
      ...(ended ? [] : phone.form?.camera ? [ctx.scanner.element, phoneFormElement()] : [phone.form ? phoneFormElement() : ctx.scanner.element]),
      el("div", { class: "buttons stack-form" }, ended ? el("a", { href: "#", class: "button" }, "Back to this app") : stop),
      el("p", { class: "small" }, "While linked, this phone scans and fills in for the computer. Everything is saved on the computer, not this phone."),
    ];
  }

  /** On the phone: read the computer's QR code with the camera, or type the code shown under it. */
  function scanCodeScreen(message) {
    codeReader ??= createScanner({ codes: "link", onRead: read => {
      const code = codeFromText(read.raw, location.href);
      if (code) { codeReader.stop(); location.hash = `#phone/${code}`; }
      else { ctx.render("That isn't a linking code for this app. Scan the code on the computer's Phone scanner page."); codeReader.scan(); }
    } });
    queueMicrotask(() => { if (hash() === "#phone-scan") codeReader.scan(); });
    const typed = el("input", { id: "link-code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false" });
    const form = el("form", { class: "add" },
      el("label", { for: "link-code" }, "Or type the code shown under it"),
      el("div", { class: "row" }, typed, el("button", { type: "submit" }, "Link")));
    form.addEventListener("submit", event => {
      event.preventDefault();
      const code = codeFromText(typed.value, location.href);
      if (!code) return ctx.render("That code isn't right: it's 9 letters and numbers, such as K7Q-M4Z-9TA.");
      codeReader.stop();
      location.hash = `#phone/${code}`;
    });
    return [
      ctx.backLink(),
      el("h1", {}, "Scan a computer's code"),
      el("p", {}, "On the computer, open this app and choose Phone scanner. Point this camera at the code it shows."),
      messageLine(message),
      codeReader.element,
      form,
    ];
  }

  /** A code read by the app's camera: sent to the computer when this phone is linked as its scanner. */
  async function onRead(read) {
    if (!phone || !hash().startsWith("#phone/")) return false;
    if (phone.form && !phone.form.camera) return true; // a form is being filled in: the camera is off, so this was read just before
    const answer = await phone.link.send(read);
    if (!phone) return true;
    phone.lastAnswer = answer;
    ctx.render();
    cameraOnOrOff();
    return true;
  }

  /** The screen for a Phone scanner address, or null. */
  function screenFor(address, message) {
    if (address === "#phone") return hostScreen(message);
    if (address === "#phone-scan") return scanCodeScreen(message);
    const code = address.match(/^#phone\/([A-Za-z0-9]+)$/)?.[1];
    if (code) return phoneScreen(code.toUpperCase());
    if (codeReader && address !== "#phone-scan") codeReader.stop();
    return null;
  }

  // ---- Where the option appears --------------------------------------------------------

  /** A computer's screen: wide, with a mouse. Phones and tablets find the option in Settings. */
  const isDesktop = () => matchMedia("(min-width: 900px) and (pointer: fine)").matches;

  /** "Phone scanner" in the top bar, on a computer only. */
  function topBarLink() {
    if (!isDesktop()) return "";
    return el("a", { href: "#phone" }, isLinked() ? "Phone scanner · linked" : "Phone scanner");
  }

  /** "Use my phone" beside the camera on a scanning screen, on a computer that isn't linked. */
  function useMyPhoneButton() {
    if (!isDesktop() || isLinked()) return "";
    return el("a", { href: "#phone", class: "button secondary use-phone" }, "Use my phone");
  }

  function settingsSection() {
    return [
      el("h2", {}, "Phone scanner"),
      el("p", { class: "small" }, "Optional: use a phone as the scanner for a computer (or a tablet) running this app. "
        + "The computer keeps the records; the phone scans, and fills in and saves each one. Both need internet; the same Wi-Fi works best."),
      el("div", { class: "file-actions" },
        el("a", { href: "#phone-scan", class: "button secondary" }, "Scan a computer's code"),
        el("a", { href: "#phone", class: "button secondary" }, "Show a linking code")),
    ];
  }

  return { scanner, screenFor, onRead, afterRender, topBarLink, useMyPhoneButton, settingsSection, isLinked, formArea, cameraArea };
}

const readAsDataUrl = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
