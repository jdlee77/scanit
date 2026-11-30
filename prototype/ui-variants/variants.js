// PROTOTYPE: three looks for scanit (and shelfit, which shares its layout), on the real app.
// "Three structurally different looks for the main screens, switchable with ?variant=A|B|C on the
// existing app." Loaded only when the address has ?variant=, so the normal app never sees it.
// Each look restyles and rearranges the real screens after they're drawn; every button still works.
// Throwaway: once a look is chosen it's rebuilt properly in both apps and this folder is deleted.

const VARIANTS = {
  A: "Calm cards",
  B: "Thumb bar",
  C: "Workspace",
};
const KEYS = Object.keys(VARIANTS);

export function startVariants({ record, appName }) {
  const params = new URLSearchParams(location.search);
  let key = (params.get("variant") ?? "A").toUpperCase();
  if (!KEYS.includes(key)) key = "A";

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  document.body.classList.add(`v-${key.toLowerCase()}`);

  // ---- The switcher (not part of any design) ----
  const bar = document.createElement("div");
  bar.className = "proto-switcher";
  const go = step => {
    const next = KEYS[(KEYS.indexOf(key) + step + KEYS.length) % KEYS.length];
    const url = new URL(location.href);
    url.searchParams.set("variant", next);
    location.replace(url.href); // reload into the other look, keeping the screen (the #address)
  };
  const button = (text, label, step) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = text; b.setAttribute("aria-label", label);
    b.addEventListener("click", () => go(step));
    return b;
  };
  const name = document.createElement("span");
  name.textContent = `${key} · ${VARIANTS[key]}`;
  bar.append(button("‹", "Previous look", -1), name, button("›", "Next look", 1));
  document.body.append(bar);
  addEventListener("keydown", event => {
    if (event.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if (event.key === "ArrowLeft") go(-1);
    if (event.key === "ArrowRight") go(1);
  });

  // Look C's sidebar (computer) and tab bar (phone), and look A's header band, live outside <main>.
  const extra = document.createElement("div");
  extra.className = "proto-extra";
  document.body.prepend(extra);

  const link = (href, text, current) => {
    const a = document.createElement("a");
    a.href = href; a.textContent = text;
    if (current) a.setAttribute("aria-current", "page");
    return a;
  };

  /** After every screen is drawn. */
  return function afterRender(main) {
    const hash = location.hash || "#";
    extra.replaceChildren();
    if (key === "A") {
      // A header band with the app's name; the screen's own links move into it.
      const header = document.createElement("header");
      header.className = "band";
      const left = document.createElement("div");
      const back = main.querySelector(":scope > a.back, :scope > nav.top a.back");
      left.append(back ? link(back.getAttribute("href"), back.textContent, false) : Object.assign(link("#", appName), { className: "brand" }));
      if (back) left.firstChild.className = "back";
      const right = document.createElement("nav");
      main.querySelectorAll(":scope > nav.top a:not(.back)").forEach(a => right.append(link(a.getAttribute("href"), a.textContent)));
      header.append(left, right);
      extra.append(header);
    }
    if (key === "C") {
      // Sidebar on a computer: every Kit, always in view, and the app's places.
      const aside = document.createElement("aside");
      aside.className = "side";
      const brand = link("#", appName); brand.className = "brand";
      const kits = document.createElement("nav");
      kits.className = "side-kits";
      const h = document.createElement("p"); h.className = "side-head"; h.textContent = appName === "shelfit" ? "Collections" : "Kits";
      kits.append(h);
      const all = record().kits?.() ?? record().collections?.() ?? [];
      for (const k of all) {
        const href = appName === "shelfit" ? `#c/${encodeURIComponent(k.id)}` : `#kit/${encodeURIComponent(k.id)}`;
        const a = link(href, "", hash.startsWith(href));
        const n = document.createElement("span"); n.textContent = k.name;
        const c = document.createElement("span"); c.className = "side-count"; c.textContent = (k.items ?? k.books ?? []).length;
        a.append(n, c);
        kits.append(a);
      }
      const places = document.createElement("nav");
      places.className = "side-places";
      places.append(link("#phone", "Phone scanner", hash === "#phone"), link("#export", "Export", hash === "#export"),
        link("#help", "Help", hash.startsWith("#help")), link("#settings", "Settings", hash === "#settings"));
      aside.append(brand, kits, places);
      // Tab bar on a phone.
      const tabs = document.createElement("nav");
      tabs.className = "tabs";
      tabs.append(link("#", appName === "shelfit" ? "Library" : "Kits", hash === "#" || hash.startsWith("#kit") || hash.startsWith("#c/")),
        link("#export", "Export", hash === "#export"), link("#help", "Help", hash.startsWith("#help")),
        link("#settings", "Settings", hash === "#settings"));
      extra.append(aside, tabs);
    }
  };
}

const CSS = `
/* ---------- the switcher: deliberately not part of any design ---------- */
.proto-switcher { position: fixed; left: 50%; transform: translateX(-50%); bottom: calc(12px + var(--proto-lift, 0px));
  z-index: 1000; display: flex; align-items: center; gap: 4px; padding: 4px; border-radius: 999px;
  background: #111; color: #fff; box-shadow: 0 6px 24px rgba(0,0,0,.35); font: 600 14px system-ui, sans-serif; }
.proto-switcher button { min-height: 0; padding: 6px 14px; border-radius: 999px; background: #333; color: #fff; font-size: 18px; line-height: 1; }
.proto-switcher span { padding: 0 8px; white-space: nowrap; }

/* ======================= A · Calm cards =======================
   Same stacked order as today, but calmer: a coloured band with the app's name and links,
   the page sitting on white cards, one clear primary button, softer list rows. */
.v-a .band { position: sticky; top: 0; z-index: 10; display: flex; justify-content: space-between; align-items: center;
  gap: 1rem; padding: max(10px, env(safe-area-inset-top)) 16px 10px; background: var(--accent); color: var(--accent-ink); }
.v-a .band a { color: inherit; text-decoration: none; font-weight: 600; }
.v-a .band .brand { font-size: 1.25rem; font-weight: 800; letter-spacing: -0.01em; }
.v-a .band .back::before { content: "‹ "; }
.v-a .band nav { display: flex; gap: 1rem; font-size: 0.95rem; }
.v-a main > nav.top, .v-a main > a.back { display: none; }
.v-a main { padding-top: 1rem; }
.v-a h1 { font-size: 1.9rem; letter-spacing: -0.02em; margin-top: 0.2rem; }
.v-a .add, .v-a .stack-form, .v-a .scanner, .v-a .phone-panel, .v-a .scan-list {
  background: var(--card); border: 1px solid var(--line); border-radius: 1rem; padding: 1rem; box-shadow: 0 1px 2px rgba(0,0,0,.05); }
.v-a .kits li a, .v-a .items li a { border-radius: 0.9rem; padding: 1rem 1.1rem; box-shadow: 0 1px 2px rgba(0,0,0,.05); }
.v-a button.scan { border-radius: 999px; min-height: 3.6rem; font-size: 1.15rem; }
.v-a button.export { border-radius: 999px; }
.v-a .secondary.wide { border-radius: 999px; }
.v-a .status.unsent { color: var(--warn); }
.v-a main > aside, .v-a main > .reminder { font-size: 0.9rem; padding: 0.6rem 0.8rem; margin: 0.4rem 0; border-radius: 0.7rem; }
.v-a main > aside p { margin: 0 0 0.4rem; }
.v-a main > aside p.small, .v-a main > aside .small { display: none; }
.v-a main > aside button, .v-a main > aside a { min-height: 0; padding: 0.35rem 0.8rem; font-size: 0.85rem; }

/* ======================= B · Thumb bar =======================
   Built for one hand: a slim top bar, a big title, edge-to-edge list rows with dividers,
   and the main actions (Scan, Type, Export, Save) pinned in a bar at the bottom, under the thumb. */
.v-b { --proto-lift: 84px; }
.v-b main { padding-top: 0; padding-bottom: 7rem; }
.v-b main > nav.top, .v-b main > a.back { position: sticky; top: 0; z-index: 10; display: flex; justify-content: space-between;
  margin: 0 -16px; padding: max(8px, env(safe-area-inset-top)) 16px 8px; background: color-mix(in srgb, var(--bg) 88%, transparent);
  backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
.v-b main > nav.top:not(.split) { justify-content: flex-end; gap: 1.2rem; }
.v-b h1 { font-size: 2.1rem; letter-spacing: -0.03em; margin: 0.8rem 0 0.4rem; }
.v-b .kits, .v-b .items { margin: 0 -16px; border-top: 1px solid var(--line); }
.v-b .kits li a, .v-b .items li a { margin: 0; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: transparent; padding: 1rem 16px; }
.v-b .kits .count { background: var(--line); color: var(--ink); border-radius: 999px; padding: 0.1rem 0.6rem; font-weight: 600; }
.v-b .items li.latest a { box-shadow: inset 4px 0 0 var(--accent); }
.v-b button.scan, .v-b button.secondary.wide, .v-b button.export {
  position: fixed; bottom: 0; z-index: 20; margin: 0; border-radius: 0; min-height: 4.2rem;
  padding-bottom: max(0.7rem, env(safe-area-inset-bottom)); font-size: 1.1rem; }
.v-b button.scan { left: 0; width: 60%; }
.v-b button.secondary.wide { right: 0; width: 40%; border: 0; border-top: 1px solid var(--line); }
.v-b button.export { left: 0; right: 0; width: 100%; }
.v-b .stack-form .buttons { position: sticky; bottom: 0; z-index: 20; margin: 1rem -16px 0; padding: 0.7rem 16px max(0.7rem, env(safe-area-inset-bottom));
  background: var(--card); border-top: 1px solid var(--line); display: flex; gap: 0.5rem; flex-wrap: wrap; }
.v-b .stack-form .buttons > * { flex: 1 1 auto; }
.v-b main { display: flex; flex-direction: column; }
.v-b main > aside, .v-b main > .reminder { order: 10; font-size: 0.9rem; margin-top: 1rem; }
.v-b main > .made-by { order: 11; }
.v-b .add label { font-size: 0.85rem; color: var(--muted); }
.v-b .add { order: 2; }
.v-b .kits { order: 3; }
.v-b .add { background: var(--card); margin: 0.5rem -16px 1rem; padding: 0.9rem 16px; border-block: 1px solid var(--line); }

/* ======================= C · Workspace =======================
   On a computer: a sidebar with every Kit always in view and the app's places, the open screen
   beside it, Kits shown as tiles. On a phone: a tab bar along the bottom, and tiles two across. */
.v-c { --proto-lift: 70px; }
.v-c .side { display: none; }
.v-c .tabs { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; display: grid; grid-template-columns: repeat(4, 1fr);
  background: var(--card); border-top: 1px solid var(--line); padding-bottom: env(safe-area-inset-bottom); }
.v-c .tabs a { text-align: center; padding: 0.9rem 0 1rem; text-decoration: none; color: var(--muted); font-weight: 600; font-size: 0.9rem; }
.v-c .tabs a[aria-current] { color: var(--accent); box-shadow: inset 0 3px 0 var(--accent); }
.v-c main { padding-bottom: 6rem; }
.v-c main > nav.top:not(.split) { display: none; }
.v-c .kits { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.6rem; }
.v-c .kits li a { flex-direction: column; align-items: flex-start; justify-content: space-between; min-height: 8rem; margin: 0;
  padding: 0.9rem; border-radius: 0.9rem; }
.v-c .kits .count { order: -1; font-size: 1.8rem; font-weight: 800; color: var(--ink); }
.v-c .kits .status { font-size: 0.8rem; }
.v-c main { display: flex; flex-direction: column; }
.v-c main > aside, .v-c main > .reminder { order: 10; margin-top: 1rem; }
.v-c main > .made-by { order: 11; }
@media (min-width: 900px) {
  .v-c .tabs { display: none; }
  .v-c { --proto-lift: 0px; }
  .v-c .side { display: flex; flex-direction: column; gap: 1.2rem; position: fixed; inset: 0 auto 0 0; width: 17rem; overflow: auto;
    padding: 1.2rem 1rem; background: var(--card); border-right: 1px solid var(--line); }
  .v-c .side a { display: flex; justify-content: space-between; gap: 0.5rem; padding: 0.5rem 0.7rem; border-radius: 0.5rem;
    color: var(--ink); text-decoration: none; }
  .v-c .side a[aria-current] { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); font-weight: 700; }
  .v-c .side .brand { font-size: 1.3rem; font-weight: 800; color: var(--accent); }
  .v-c .side-head { margin: 0 0.7rem 0.3rem; color: var(--muted); font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.06em; }
  .v-c .side-count { color: var(--muted); font-variant-numeric: tabular-nums; }
  .v-c .side-places { margin-top: auto; border-top: 1px solid var(--line); padding-top: 0.8rem; }
  .v-c main { margin-left: 17rem; max-width: 52rem; padding: 2rem 2.5rem 4rem; }
  .v-c main > nav.top.split a.back { display: none; }
  .v-c .kits { grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); }
  .v-c .scan-list { margin-top: 0; }
  /* Tips sit in a narrow column on the right instead of above the Kits. */
  .v-c main { display: block; max-width: 72rem; }
  .v-c main > aside, .v-c main > .reminder { float: right; clear: right; width: 16rem; margin: 0 0 1rem 2rem; font-size: 0.9rem; }
  .v-c main > .add, .v-c main > .kits, .v-c main > .export { display: block; overflow: hidden; }
  .v-c main > .kits { display: grid; }
  .v-c main > aside .small { display: none; }
}
`;
