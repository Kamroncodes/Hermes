// Lets the shared background.js (written for Firefox, whose listeners return promises) run in Chrome's offscreen page.
self.browser = { runtime: { onMessage: { addListener(f) {
  chrome.runtime.onMessage.addListener((msg, sender, send) => {
    if (!msg || msg.target !== "offscreen") return;
    let r; try { r = f(msg.payload); } catch (e) { send({ ok: false, error: String(e && e.message || e) }); return; }
    if (r && typeof r.then === "function") { r.then(send, e => send({ ok: false, error: String(e && e.message || e) })); return true; }
    if (r !== undefined) send(r);
  });
} }, openOptionsPage() {} },
  // Offscreen pages can't use chrome.storage, so storage reads go through the service worker,
  // and the service worker tells this page when your imported data changes.
  storage: { local: { get: keys => chrome.runtime.sendMessage({ type: "storageGet", keys }).then(r => (r && r.ok ? r.data : {})) },
    onChanged: { addListener(f) { chrome.runtime.onMessage.addListener(msg => { if (msg && msg.target === "offscreen-storage") f(msg.changes, "local"); }); } } } };
