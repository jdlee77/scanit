// The Phone scanner link, checked end to end through the stand-in transport (a BroadcastChannel),
// with the computer's side and the phone's side in one test.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newLinkCode, showCode, linkUrl, codeFromText, hostLink, phoneLink, broadcastTransport,
} from "../../src/phone-link.js";

const PAGE = "https://jdlee77.github.io/app/";
const fast = { heartbeatMs: 50, silenceMs: 400, answerMs: 1000, retryMs: 50, reconnectMs: 300 };
const waitFor = async (check, ms = 2000) => {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise(r => setTimeout(r, 10));
  }
};

/** A computer showing a code and a phone linking to it; resolves once both say linked. */
async function linked({ onScan = async () => ({ ok: true, text: "Sent" }) } = {}) {
  const code = newLinkCode();
  const seen = { host: [], phone: [], targets: [], scans: [], forms: [], presses: [] };
  const host = hostLink({ app: "test", code, transport: broadcastTransport(), options: fast,
    onStatus: s => seen.host.push(s), onScan: read => { seen.scans.push(read); return onScan(read); },
    onPress: press => seen.presses.push(press) });
  const phone = phoneLink({ app: "test", code, transport: broadcastTransport(), options: fast,
    onStatus: s => seen.phone.push(s), onTarget: label => seen.targets.push(label), onForm: form => seen.forms.push(form) });
  await waitFor(() => host.status() === "linked" && phone.status() === "linked");
  return { code, host, phone, seen };
}

test("a linking code is 9 letters and digits that can't be misread, shown in threes", () => {
  const code = newLinkCode();
  assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{9}$/);
  assert.notEqual(newLinkCode(), code);
  assert.equal(showCode("K7QM4Z9TA"), "K7Q-M4Z-9TA");
});

test("the link address is this page with #phone/<code>, and a phone reads the code back from it or from typing", () => {
  const url = linkUrl(`${PAGE}#c/123`, "K7QM4Z9TA");
  assert.equal(url, `${PAGE}#phone/K7QM4Z9TA`);
  assert.equal(codeFromText(url, PAGE), "K7QM4Z9TA");
  assert.equal(codeFromText(" k7q-m4z 9ta ", PAGE), "K7QM4Z9TA");
  for (const wrong of ["https://example.com/app/#phone/K7QM4Z9TA", "https://jdlee77.github.io/other/#phone/K7QM4Z9TA",
    "K7QM4Z9T", "K7QM4Z9T0", "9781416936473", ""]) {
    assert.equal(codeFromText(wrong, PAGE), null, wrong);
  }
});

test("a phone links with the code; scans reach the computer and its answer comes back", async () => {
  const { host, phone, seen } = await linked({ onScan: async read => ({ ok: true, text: `Got ${read.raw}` }) });
  host.setTarget("Box 1");
  await waitFor(() => seen.targets.at(-1) === "Box 1");
  const answer = await phone.send({ raw: "9781416936473", format: "ean_13", at: "2026-12-01T17:00:00.000Z" });
  assert.deepEqual(answer, { ok: true, text: "Got 9781416936473" });
  assert.deepEqual(seen.scans, [{ raw: "9781416936473", format: "ean_13", at: "2026-12-01T17:00:00.000Z" }]);
  assert.deepEqual(seen.host.slice(0, 2), ["waiting", "linked"]);
  assert.deepEqual(seen.phone.slice(0, 2), ["connecting", "linked"]);
  phone.stop();
  await waitFor(() => host.status() === "disconnected");
});

test("the computer's answer can say a scan wasn't taken", async () => {
  const { host, phone } = await linked({ onScan: async () => ({ ok: false, text: "Open a Box on the computer" }) });
  assert.deepEqual(await phone.send({ raw: "x" }), { ok: false, text: "Open a Box on the computer" });
  host.stop();
});

test("only one phone can link with a code", async () => {
  const { code, host, phone } = await linked();
  const other = phoneLink({ app: "test", code, transport: broadcastTransport(), options: fast });
  await waitFor(() => other.status() === "failed");
  assert.equal(phone.status(), "linked", "the first phone stays linked");
  host.stop();
  await waitFor(() => phone.status() === "disconnected");
});

test("unlinking on either side ends the link on both", async () => {
  const first = await linked();
  first.host.stop();
  await waitFor(() => first.phone.status() === "disconnected");
  assert.match(first.seen.phone.join(), /disconnected/);

  const second = await linked();
  second.phone.stop();
  await waitFor(() => second.host.status() === "disconnected");
});

test("a code nobody uses expires; a phone with a code no computer is showing fails", async () => {
  const host = hostLink({ app: "test", code: newLinkCode(), transport: broadcastTransport(), options: { ...fast, lifetimeMs: 100 }, onScan: async () => ({}) });
  await waitFor(() => host.status() === "expired");
  const phone = phoneLink({ app: "test", code: newLinkCode(), transport: broadcastTransport(), options: fast });
  await waitFor(() => phone.status() === "failed", 4000);
});

test("a phone that isn't linked doesn't send, and says why", async () => {
  const phone = phoneLink({ app: "test", code: newLinkCode(), transport: broadcastTransport(), options: fast });
  assert.deepEqual(await phone.send({ raw: "x" }), { ok: false, text: "Not sent: not linked." });
  phone.stop();
});

test("after a brief drop the phone reconnects by itself and stays the linked phone", async () => {
  const code = newLinkCode();
  // The computer never sends pings here, so the phone soon thinks the link dropped and reconnects.
  const host = hostLink({ app: "test", code, transport: broadcastTransport(), options: { ...fast, heartbeatMs: 1e6 }, onScan: async () => ({ ok: true, text: "ok" }) });
  const seen = [];
  const phone = phoneLink({ app: "test", code, transport: broadcastTransport(), options: fast, onStatus: s => seen.push(s) });
  await waitFor(() => seen.includes("reconnecting") && phone.status() === "linked", 3000);
  assert.deepEqual(await phone.send({ raw: "x" }), { ok: true, text: "ok" });
  phone.stop();
  host.stop();
});

test("when the computer is gone for good, the phone gives up after the reconnect window", async () => {
  const code = newLinkCode();
  let listening;
  const base = broadcastTransport();
  const transport = { ...base, listen: (...args) => (listening = base.listen(...args)) };
  const host = hostLink({ app: "test", code, transport, options: { ...fast, heartbeatMs: 1e6 }, onScan: async () => ({}) });
  const phone = phoneLink({ app: "test", code, transport: broadcastTransport(), options: { ...fast, retryMs: 2500 } });
  await waitFor(() => phone.status() === "linked");
  listening.close(); // the computer's page is gone: nothing answers any more
  await waitFor(() => phone.status() === "disconnected", 5000);
  assert.deepEqual(await phone.send({ raw: "x" }), { ok: false, text: "Not sent: not linked." });
  host.stop();
});

test("the computer shows the phone its form; the phone's button press comes back with what was typed", async () => {
  const { host, phone, seen } = await linked();
  await waitFor(() => seen.forms.length === 1);
  assert.equal(seen.forms[0], null, "no form open when linked");
  const form = { id: 1, items: [{ kind: "input", key: 0, label: "Condition", value: "" }, { kind: "button", key: 1, label: "Save" }] };
  host.setForm(form);
  host.setForm(structuredClone(form)); // unchanged: not sent again
  await waitFor(() => seen.forms.length === 2);
  assert.deepEqual(seen.forms[1], form);
  assert.equal(phone.press(1, 1, { 0: "Good" }), true);
  await waitFor(() => seen.presses.length === 1);
  assert.deepEqual(seen.presses[0], { formId: 1, key: 1, values: { 0: "Good" } });
  host.setForm(null);
  await waitFor(() => seen.forms.length === 3);
  assert.equal(seen.forms[2], null);
  assert.equal(seen.forms.length, 3);
  host.stop();
  await waitFor(() => phone.status() === "disconnected");
  assert.equal(phone.press(1, 1, {}), false, "nothing is sent once unlinked");
});
