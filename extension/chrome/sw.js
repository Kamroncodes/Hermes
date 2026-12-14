// Chrome (Manifest V3) background. The tokenizer and dictionary live in an offscreen page so they stay
// loaded: Chrome stops idle service workers, and kuromoji needs XMLHttpRequest, which workers don't have.
let creating = null;
async function ensureOffscreen() {
  if (chrome.offscreen.hasDocument && await chrome.offscreen.hasDocument()) return;
  if (!creating) creating = chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["WORKERS", "CLIPBOARD"], justification: "Keeps the Japanese tokenizer and dictionary loaded between pages, and copies a sentence for Hermes" })
    .catch(e => { if (!/single offscreen|already/i.test(String(e && e.message))) throw e; })
    .finally(() => { creating = null; });
  await creating;
}
chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (!msg || msg.target) return;                       // messages meant for the offscreen page
  if (msg.type === "openOptions") { chrome.runtime.openOptionsPage(); return; }
  if (msg.type === "openImport") { chrome.tabs.create({ url: chrome.runtime.getURL("options.html#import") }); return; }
  if (msg.type === "storageGet") {                      // the offscreen page reading your imported data (it has no chrome.storage)
    if (!sender.url || !sender.url.endsWith("/offscreen.html")) return;
    chrome.storage.local.get(msg.keys).then(data => send({ ok: true, data }), e => send({ ok: false, error: String(e && e.message || e) }));
    return true;
  }
  if (msg.type === "openHermes") {   // copy the sentence (in the offscreen page), then open Hermes on its Breakdown page
    ensureOffscreen().then(() => chrome.runtime.sendMessage({ target: "offscreen", payload: { type: "copy", text: String(msg.text || "").slice(0, 300) } })).catch(() => null)
      .then(r => chrome.tabs.create({ url: "https://claude.ai/artifact/CEpkqQfDXEJSsRCNnag7Az#breakdown" }).then(() => send({ ok: !!(r && r.ok) })))
      .catch(e => send({ ok: false, error: String(e && e.message || e) }));
    return true;
  }
  if (!["tokenize", "define", "audio", "info"].includes(msg.type)) return;
  ensureOffscreen()
    .then(() => chrome.runtime.sendMessage({ target: "offscreen", payload: msg }))
    .then(r => send(r || { ok: false, error: "no answer from the dictionary page" }), e => send({ ok: false, error: String(e && e.message || e) }));
  return true;                                          // answer asynchronously
});
chrome.runtime.onStartup.addListener(() => { ensureOffscreen().catch(() => {}); });
chrome.runtime.onInstalled.addListener(() => { ensureOffscreen().catch(() => {}); });
// Tell the offscreen page when your imported data changes, so your own JLPT levels apply right away
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.data) return;
  chrome.runtime.sendMessage({ target: "offscreen-storage", changes: { data: changes.data } }).catch(() => {});   // no offscreen page yet: nothing to update
});
// The right-click menu: save the sentence (or your selection) for Saved Sentences or the Breakdown in Hermes.
const MENU = [["jls-save", "Save sentence to Hermes", "save"], ["jls-break", "Break down sentence in Hermes", "break"]];
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => { for (const [id, title] of MENU) chrome.contextMenus.create({ id, title, contexts: ["selection", "page"] }); });
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  const it = MENU.find(x => x[0] === info.menuItemId); if (!it || !tab || tab.id < 0) return;
  chrome.tabs.sendMessage(tab.id, { type: "ctxSentence", kind: it[2] }, { frameId: 0 }).catch(() => {});
});
// The toolbar button opens and closes the reader's dock on the page (e.03.000: no separate toolbar popup).
// Pages the reader can't run on (chrome:// pages, the Web Store) open the options instead.
chrome.action.onClicked.addListener((tab) => {
  if (!tab || tab.id < 0) { chrome.runtime.openOptionsPage(); return; }
  chrome.tabs.sendMessage(tab.id, { type: "toggleDock" }, { frameId: 0 }).catch(() => chrome.runtime.openOptionsPage());
});
