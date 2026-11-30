// Phone scanner screens: linking a phone to this computer (the QR code and the link's status),
// the panel that stands in for the camera while a phone is scanning, and the phone's own side
// (scanning a computer's code, then scanning for it). The link itself is phone-link.js.
//
// This file is identical in jdlee77/scanit and jdlee77/shelfit: change it in one, copy it to the other.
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
 *   notReady() (what to tell the phone when target() is null), render(message), backLink() (an element)
 * }
 * Returns { scanner, screenFor, onRead, afterRender, topBarLink, useMyPhoneButton, settingsSection, isLinked }.
 * Use the returned scanner in place of the app's own: while a phone is linked it shows the phone
 * panel instead of the camera, and doesn't turn the computer's camera on.
 */
export function phoneScanner(ctx) {
  let host = null; // this device's link, as the computer: { link, code, url, status, detail, lastScan }
  let phone = null; // this device's link, as the phone scanner: { link, code, status, detail, target, lastAnswer }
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

  /** After every screen is drawn: tell the phone where its scans go now. */
  function afterRender() {
    if (isLinked()) host.link.setTarget(ctx.target());
  }

  // ---- The phone's side ---------------------------------------------------------------

  function startPhone(code) {
    phone?.link.stop();
    phone = { code, status: CONNECTING, detail: "", target: null, lastAnswer: null };
    const mine = phone;
    phone.link = phoneLink({
      app: ctx.app, code,
      onStatus(status, detail) {
        if (phone !== mine) return;
        Object.assign(phone, { status, detail: detail ?? "" });
        if (hash() !== `#phone/${code}`) return;
        ctx.render();
        if (status === LINKED) ctx.scanner.scan();
        else ctx.scanner.stop();
      },
      onTarget(label) {
        if (phone !== mine) return;
        phone.target = label;
        if (hash() === `#phone/${code}`) ctx.render();
      },
    });
  }

  /** The phone, linked as a scanner: the camera, where scans are going, and what happened to the last one. */
  function phoneScreen(code) {
    if (phone?.code !== code) startPhone(code);
    const stop = el("button", { type: "button", class: "secondary" }, "Stop");
    stop.addEventListener("click", () => { phone.link.stop(); phone = null; ctx.scanner.stop(); location.hash = "#"; });
    const bar = {
      [CONNECTING]: "Linking to the computer…",
      [LINKED]: `Linked to computer · ${phone.target ?? ctx.notReady()}`,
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
      ended ? "" : ctx.scanner.element,
      el("div", { class: "buttons stack-form" }, ended ? el("a", { href: "#", class: "button" }, "Back to this app") : stop),
      el("p", { class: "small" }, "While linked, this phone only scans for the computer. Nothing is saved on this phone."),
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
    const answer = await phone.link.send(read);
    if (!phone) return true;
    phone.lastAnswer = answer;
    ctx.render();
    if (phone.status === LINKED) ctx.scanner.scan();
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
        + "The computer keeps the records; the phone only scans. Both need internet; the same Wi-Fi works best."),
      el("div", { class: "file-actions" },
        el("a", { href: "#phone-scan", class: "button secondary" }, "Scan a computer's code"),
        el("a", { href: "#phone", class: "button secondary" }, "Show a linking code")),
    ];
  }

  return { scanner, screenFor, onRead, afterRender, topBarLink, useMyPhoneButton, settingsSection, isLinked };
}
