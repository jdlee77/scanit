// The frame around every screen: on a phone, a coloured band across the top with the app's name
// (or the screen's back link) and the screen's links; on a computer, a sidebar with every Kit (or
// Collection) and the app's places. CSS shows the one that fits (see "Frame" in app.css), using the
// same "is this a computer?" test as the Phone scanner: a wide screen with a mouse.
//
// This file is identical in jdlee77/scanit and jdlee77/shelfit: change it in one, copy it to the other.
import { el } from "./dom.js";

/**
 * Create the frame once; call update(main, ...) after every screen is drawn.
 * update(main, { appName, groupsHeading, groups: [{ href, name, count }], places: [{ href, label }] })
 */
export function createFrame() {
  const band = el("header", { class: "band" });
  const side = el("aside", { class: "side", "aria-label": "Places" });
  document.body.prepend(band, side);

  /** Is this link where we are now? A group link matches its screens too (#kit/1/details). */
  const isHere = (href, hash, exact) => (exact ? hash === href : hash === href || hash.startsWith(`${href}/`));

  function update(main, { appName, groupsHeading, groups, places }) {
    const hash = location.hash || "#";

    // Phone: the screen's back link (or the app's name) on the left, its other links on the right.
    // The screen keeps its own links for computers; on phones CSS hides them in favour of these.
    const back = main.querySelector(":scope > a.back, :scope > nav.top a.back");
    const left = back
      ? el("a", { href: back.getAttribute("href"), class: "back" }, back.textContent)
      : el("a", { href: "#", class: "brand" }, appName);
    const links = [...main.querySelectorAll(":scope > nav.top a:not(.back)")]
      .map(a => el("a", { href: a.getAttribute("href") }, a.textContent));
    band.replaceChildren(left, el("nav", { "aria-label": "This screen" }, ...links));

    // Computer: the app's name, every group with its count, then the app's places.
    const groupLink = g => {
      const a = el("a", { href: g.href }, el("span", { class: "side-name" }, g.name), el("span", { class: "side-count" }, String(g.count)));
      if (isHere(g.href, hash)) a.setAttribute("aria-current", "page");
      return a;
    };
    const placeLink = p => {
      const a = el("a", { href: p.href }, p.label);
      if (isHere(p.href, hash, p.href === "#")) a.setAttribute("aria-current", "page");
      return a;
    };
    side.replaceChildren(
      el("a", { href: "#", class: "brand" }, appName),
      el("nav", { class: "side-groups", "aria-label": groupsHeading },
        el("p", { class: "side-head" }, groupsHeading),
        ...(groups.length ? groups.map(groupLink) : [el("p", { class: "side-empty" }, "None yet")])),
      el("nav", { class: "side-places", "aria-label": "App" }, ...places.map(placeLink)));
  }

  return { update };
}
