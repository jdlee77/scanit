// Phone scanner link: lets a phone be a computer's scanner (see "Phone scanner" and "Link" in
// CONTEXT.md, and the decision record in docs/adr). The computer shows a one-time linking code; the
// phone scans it, and the two connect directly (WebRTC), introduced by PeerJS's free public server.
// Only scans, short status messages, and the form a scan opened on the computer (so the phone can
// fill it in and press its buttons) pass between them.
//
// This file is identical in jdlee77/scanit and jdlee77/shelfit: change it in one, copy it to the other.
// It knows nothing about Kits, Books or screens; the caller passes in what to do with a scan.

// Where a link stands, on either side.
export const WAITING = "waiting"; // the computer is showing its code; no phone yet
export const CONNECTING = "connecting"; // the phone is reaching the computer
export const LINKED = "linked";
export const RECONNECTING = "reconnecting"; // the connection dropped; trying again for up to a minute
export const DISCONNECTED = "disconnected"; // ended: unlinked, or lost for good
export const EXPIRED = "expired"; // the code wasn't used in time
export const FAILED = "failed"; // couldn't link at all (no internet, wrong code, or another phone is linked)

const DEFAULTS = { lifetimeMs: 10 * 60 * 1000, reconnectMs: 60 * 1000, heartbeatMs: 4000, silenceMs: 12000, answerMs: 8000, retryMs: 3000 };
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I/L, so a typed code can't be misread
const CODE_LENGTH = 9;

/** A new one-time linking code, such as "K7QM4Z9TA". */
export function newLinkCode() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return [...bytes].map(b => CODE_LETTERS[b % CODE_LETTERS.length]).join("");
}

/** A code as shown to people: "K7Q-M4Z-9TA". */
export const showCode = code => code.match(/.{1,3}/g).join("-");

/** The address a phone opens to link: this page with #phone/<code>. */
export function linkUrl(pageUrl, code) {
  const url = new URL(pageUrl);
  url.hash = `phone/${code}`;
  return url.href;
}

/**
 * The linking code in what a phone scanned or typed: a link address for this app (same site and
 * page), or a typed code with or without dashes and spaces, in any case. null if it's neither.
 */
export function codeFromText(text, pageUrl) {
  const clean = String(text ?? "").trim();
  try {
    const url = new URL(clean);
    const page = new URL(pageUrl);
    const code = url.hash.match(/^#phone\/([A-Za-z0-9]+)$/)?.[1];
    return url.origin === page.origin && url.pathname === page.pathname && isCode(code) ? code.toUpperCase() : null;
  } catch {
    const code = clean.replace(/[\s-]/g, "").toUpperCase();
    return isCode(code) ? code : null;
  }
}
const isCode = code => typeof code === "string" && code.length === CODE_LENGTH && [...code.toUpperCase()].every(c => CODE_LETTERS.includes(c));

const linkId = (app, code) => `${app}-link-${code}`;

/**
 * The computer's side. Listens for one phone with this code, for lifetimeMs.
 * onScan(read) handles a scan from the phone and resolves to { ok, text } to show on the phone.
 * onStatus(status, detail) reports each change. setTarget(label) tells the phone where its scans
 * are going ("Box 1"), or null when the computer isn't on a scanning screen. setForm(form) shows the
 * phone the form open on the computer (any plain data), or null; onPress(press) gets what the phone
 * did with it: { formId, key, values }.
 */
export function hostLink({ app, code, transport = defaultTransport(), onScan, onPress = () => {}, onStatus = () => {}, options = {} }) {
  const o = { ...DEFAULTS, ...options };
  let status;
  let phoneId = null; // the one phone allowed to link (and to reconnect)
  let conn = null;
  let target = null;
  let form = null;
  let lastHeard = 0;
  let expiry, giveUp, heartbeat;
  const setStatus = (next, detail) => { status = next; onStatus(next, detail); };

  setStatus(WAITING);
  const listener = transport.listen(linkId(app, code), accept, error => {
    if (status === WAITING) { stopTimers(); setStatus(FAILED, "Couldn't reach the linking service. Check this computer is online, then try again."); }
    else console.warn("Phone scanner link:", error);
  });
  expiry = setTimeout(() => { if (status === WAITING) { end(); setStatus(EXPIRED); } }, o.lifetimeMs);

  function accept(incoming) {
    let greeted = false;
    incoming.onMessage(async message => {
      if (!greeted) {
        if (message?.type !== "hello" || (phoneId && message.phone !== phoneId)) {
          incoming.send({ type: "busy" });
          return setTimeout(() => incoming.close(), 200);
        }
        greeted = true;
        phoneId = message.phone;
        if (conn && conn !== incoming) conn.close();
        conn = incoming;
        lastHeard = Date.now();
        clearTimeout(expiry); clearTimeout(giveUp);
        startHeartbeat();
        setStatus(LINKED);
        conn.send({ type: "target", label: target });
        conn.send({ type: "form", form });
        return;
      }
      if (incoming !== conn) return;
      lastHeard = Date.now();
      if (message?.type === "scan") {
        let reply;
        try { reply = await onScan({ raw: message.raw, format: message.format, at: message.at }); }
        catch (error) { console.error(error); reply = { ok: false, text: "The computer couldn't take that scan." }; }
        incoming.send({ type: "answer", id: message.id, ...reply });
      } else if (message?.type === "press") {
        try { onPress({ formId: message.formId, key: message.key, values: message.values ?? {} }); }
        catch (error) { console.error(error); }
      } else if (message?.type === "bye") {
        lost(true);
      }
    });
    incoming.onClose(() => { if (incoming === conn) lost(false); });
  }

  function startHeartbeat() {
    clearInterval(heartbeat);
    heartbeat = setInterval(() => {
      if (!conn) return;
      if (Date.now() - lastHeard > o.silenceMs) return lost(false);
      try { conn.send({ type: "ping" }); } catch { lost(false); }
    }, o.heartbeatMs);
  }

  /** The phone went away: for good if it said bye, otherwise wait a minute for it to come back. */
  function lost(forGood) {
    if (status !== LINKED) return;
    try { conn?.close(); } catch { /* already closed */ }
    conn = null;
    clearInterval(heartbeat);
    if (forGood) { end(); return setStatus(DISCONNECTED, "The phone unlinked."); }
    setStatus(RECONNECTING);
    giveUp = setTimeout(() => { if (status === RECONNECTING) { end(); setStatus(DISCONNECTED, "The phone scanner was disconnected."); } }, o.reconnectMs);
  }

  function stopTimers() {
    clearTimeout(expiry); clearTimeout(giveUp); clearInterval(heartbeat);
  }

  function end() {
    stopTimers();
    try { conn?.close(); } catch { /* already closed */ }
    conn = null;
    listener.close();
  }

  return {
    code,
    status: () => status,
    setTarget(label) {
      if (label === target) return;
      target = label;
      if (status === LINKED) try { conn.send({ type: "target", label }); } catch { /* reconnecting */ }
    },
    setForm(next) {
      if (JSON.stringify(next ?? null) === JSON.stringify(form)) return;
      form = next ?? null;
      if (status === LINKED) try { conn.send({ type: "form", form }); } catch { /* reconnecting */ }
    },
    /** Unlink: tell the phone, then close everything. */
    stop() {
      if (status === LINKED) try { conn.send({ type: "bye" }); } catch { /* gone already */ }
      const wasEnded = [DISCONNECTED, EXPIRED, FAILED].includes(status);
      end();
      if (!wasEnded) setStatus(DISCONNECTED, "Unlinked.");
    },
  };
}

/**
 * The phone's side. Connects to the computer showing this code. send(read) passes a scan to the
 * computer and resolves to its answer { ok, text }. onTarget(label) reports where scans are going;
 * onForm(form) the form open on the computer, or null. press(formId, key, values) acts on that form.
 */
export function phoneLink({ app, code, transport = defaultTransport(), onStatus = () => {}, onTarget = () => {}, onForm = () => {}, options = {} }) {
  const o = { ...DEFAULTS, ...options };
  const me = newLinkCode() + newLinkCode();
  let status;
  let conn = null;
  let lastHeard = 0;
  let nextId = 1;
  let heartbeat, retry, giveUp;
  let stopped = false;
  const waiting = new Map(); // scan id -> resolve, for answers
  const setStatus = (next, detail) => { status = next; onStatus(next, detail); };

  setStatus(CONNECTING);
  connect(true);

  async function connect(first) {
    try {
      const c = await transport.connect(linkId(app, code));
      if (stopped) return c.close();
      conn = c;
      lastHeard = Date.now();
      c.onMessage(message => {
        lastHeard = Date.now();
        if (message?.type === "target") onTarget(message.label ?? null);
        else if (message?.type === "form") onForm(message.form ?? null);
        else if (message?.type === "answer") { waiting.get(message.id)?.({ ok: Boolean(message.ok), text: message.text ?? "" }); waiting.delete(message.id); }
        else if (message?.type === "busy") { finish(FAILED, "Another phone is already linked to that computer."); }
        else if (message?.type === "bye") { finish(DISCONNECTED, "The computer unlinked this phone."); }
      });
      c.onClose(() => { if (c === conn) lost(); });
      c.send({ type: "hello", phone: me });
      clearTimeout(giveUp); clearTimeout(retry);
      startHeartbeat();
      setStatus(LINKED);
    } catch {
      if (stopped) return;
      if (first) return finish(FAILED, "Couldn't reach the computer. Check that its code is still showing (codes last 10 minutes) "
        + "and that both devices are online, ideally on the same Wi-Fi.");
      retry = setTimeout(() => connect(false), o.retryMs);
    }
  }

  function startHeartbeat() {
    clearInterval(heartbeat);
    heartbeat = setInterval(() => {
      if (!conn) return;
      if (Date.now() - lastHeard > o.silenceMs) return lost();
      try { conn.send({ type: "ping" }); } catch { lost(); }
    }, o.heartbeatMs);
  }

  function lost() {
    if (status !== LINKED || stopped) return;
    try { conn?.close(); } catch { /* already closed */ }
    conn = null;
    clearInterval(heartbeat);
    for (const resolve of waiting.values()) resolve({ ok: false, text: "The link dropped before the computer answered. Scan it again once linked." });
    waiting.clear();
    setStatus(RECONNECTING);
    giveUp = setTimeout(() => finish(DISCONNECTED, "Lost the link to the computer. Show a new code on the computer to link again."), o.reconnectMs);
    retry = setTimeout(() => connect(false), o.retryMs);
  }

  function finish(next, detail) {
    stopped = true;
    clearInterval(heartbeat); clearTimeout(retry); clearTimeout(giveUp);
    for (const resolve of waiting.values()) resolve({ ok: false, text: detail });
    waiting.clear();
    try { conn?.close(); } catch { /* already closed */ }
    conn = null;
    setStatus(next, detail);
  }

  return {
    status: () => status,
    /** Send a scan; resolves to the computer's answer, or a reason it wasn't sent. Never throws. */
    send(read) {
      if (status !== LINKED || !conn) {
        return Promise.resolve({ ok: false, text: status === RECONNECTING ? "Not sent: reconnecting to the computer." : "Not sent: not linked." });
      }
      const id = nextId++;
      return new Promise(resolve => {
        waiting.set(id, resolve);
        setTimeout(() => { if (waiting.has(id)) { waiting.delete(id); resolve({ ok: false, text: "The computer didn't answer. Scan it again." }); } }, o.answerMs);
        try { conn.send({ type: "scan", id, raw: read.raw, format: read.format, at: read.at }); }
        catch { waiting.delete(id); resolve({ ok: false, text: "Not sent: the link dropped." }); }
      });
    },
    /** Press a button (key) on the computer's form, after filling it in with values. false if not sent. */
    press(formId, key, values) {
      if (status !== LINKED || !conn) return false;
      try { conn.send({ type: "press", formId, key, values }); return true; } catch { return false; }
    },
    /** Unlink: tell the computer, then close. */
    stop() {
      if (status === LINKED) try { conn.send({ type: "bye" }); } catch { /* gone already */ }
      if (!stopped) finish(DISCONNECTED, "Unlinked.");
    },
  };
}

// ---- Transports: how the two pages reach each other ----------------------------------------
// A transport has listen(id, onConnection, onError) -> { close() } and connect(id) -> Promise<connection>;
// a connection has send(message), onMessage(fn), onClose(fn) and close().

/** PeerJS (vendored), unless a test asked for the stand-in. */
export function defaultTransport() {
  return globalThis.__phoneLinkTestTransport ? broadcastTransport() : peerTransport();
}

let peerReady;
/** Load the vendored PeerJS library once, when a link is first made. */
function loadPeer() {
  peerReady ??= new Promise((resolve, reject) => {
    if (globalThis.Peer) return resolve(globalThis.Peer);
    const script = Object.assign(document.createElement("script"), { src: new URL("../vendor/peerjs-1.5.5.min.js", import.meta.url).href });
    script.onload = () => resolve(globalThis.Peer);
    script.onerror = () => { peerReady = null; reject(new Error("Couldn't load the linking library.")); };
    document.head.append(script);
  });
  return peerReady;
}

const wrapPeerConnection = (c, peer) => ({
  send: message => c.send(message),
  onMessage: fn => c.on("data", fn),
  onClose: fn => { c.on("close", fn); c.on("error", fn); },
  close: () => { try { c.close(); } catch { /* closed */ } peer?.destroy(); },
});

export function peerTransport() {
  return {
    listen(id, onConnection, onError) {
      let peer;
      let closed = false;
      loadPeer().then(Peer => {
        if (closed) return;
        peer = new Peer(id);
        peer.on("connection", c => c.on("open", () => onConnection(wrapPeerConnection(c))));
        peer.on("disconnected", () => { if (!closed) try { peer.reconnect(); } catch { /* destroyed */ } });
        peer.on("error", error => onError?.(error));
      }, error => onError?.(error));
      return { close() { closed = true; peer?.destroy(); } };
    },
    async connect(id) {
      const Peer = await loadPeer();
      return new Promise((resolve, reject) => {
        const peer = new Peer();
        const timer = setTimeout(() => { peer.destroy(); reject(new Error("timed out")); }, 15000);
        peer.on("error", error => { clearTimeout(timer); peer.destroy(); reject(error); });
        peer.on("open", () => {
          const c = peer.connect(id, { reliable: true });
          c.on("open", () => { clearTimeout(timer); resolve(wrapPeerConnection(c, peer)); });
        });
      });
    },
  };
}

/**
 * A stand-in for tests: two pages of the same site in one browser reach each other through a
 * BroadcastChannel, so tests needn't reach PeerJS's server. Same behaviour as far as the link can tell.
 */
export function broadcastTransport() {
  const me = newLinkCode();
  // Node (the unit tests) would otherwise stay running while a channel is open.
  const open = name => { const channel = new BroadcastChannel(name); channel.unref?.(); return channel; };
  const connection = (channel, other, ownsChannel) => {
    const messageFns = [], closeFns = [];
    const listen = event => {
      const { from, to, kind, data } = event.data ?? {};
      if (from !== other || to !== me) return;
      if (kind === "msg") messageFns.forEach(fn => fn(data));
      if (kind === "close") { channel.removeEventListener("message", listen); if (ownsChannel) channel.close(); closeFns.forEach(fn => fn()); }
    };
    channel.addEventListener("message", listen);
    return {
      send: data => channel.postMessage({ from: me, to: other, kind: "msg", data }),
      onMessage: fn => messageFns.push(fn),
      onClose: fn => closeFns.push(fn),
      close: () => {
        try { channel.postMessage({ from: me, to: other, kind: "close" }); } catch { /* channel closed */ }
        channel.removeEventListener("message", listen);
        if (ownsChannel) channel.close();
      },
    };
  };
  return {
    listen(id, onConnection) {
      const channel = open(`phone-link:${id}`);
      channel.addEventListener("message", event => {
        const { from, kind } = event.data ?? {};
        if (kind !== "open") return;
        channel.postMessage({ from: me, to: from, kind: "accept" });
        onConnection(connection(channel, from, false));
      });
      return { close() { channel.close(); } };
    },
    connect(id) {
      const channel = open(`phone-link:${id}`);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { channel.close(); reject(new Error("no computer")); }, 2000);
        channel.addEventListener("message", function accepted(event) {
          const { from, to, kind } = event.data ?? {};
          if (kind !== "accept" || to !== me) return;
          clearTimeout(timer);
          channel.removeEventListener("message", accepted);
          resolve(connection(channel, from, true));
        });
        channel.postMessage({ from: me, kind: "open" });
      });
    },
  };
}
