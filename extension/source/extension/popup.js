const B = typeof browser !== "undefined" ? browser : chrome;
const $ = id => document.getElementById(id);
const getS = async () => ((await B.storage.local.get("settings")).settings || {});
const putS = async patch => B.storage.local.set({ settings: { ...(await getS()), ...patch } });
let tab = null, host = "";
const ask = msg => new Promise(res => { try { B.tabs.sendMessage(tab.id, msg, { frameId: 0 }, r => { void (B.runtime.lastError); res(r || null); }); } catch (e) { res(null); } });
const askP = msg => B.tabs.sendMessage(tab.id, msg, { frameId: 0 }).catch(() => null);
const send = msg => typeof browser !== "undefined" ? askP(msg) : ask(msg);
function show(off, always) {
  $("off").checked = off; $("offBox").hidden = !off; $("always").checked = always;
  $("badgeRow").classList.toggle("dim", off);
  $("note").textContent = always ? "Added to “Sites turned off” in Options." : "Off until you close this tab. Turn the switch back off to bring it back.";
}
(async () => {
  const s = await getS();
  $("badge").checked = s.badge !== false;
  try { [tab] = await B.tabs.query({ active: true, currentWindow: true }); } catch (e) {}
  if (!tab) return;
  const st = await send({ type: "tabState" });   // the page answers with its own host; browser pages don't answer, so there is nothing to turn off
  if (!st || !st.host) return;
  host = st.host; $("host").textContent = host; $("siteBox").hidden = false;
  const always = (s.disabledHosts || []).includes(host);
  show(always || !!st.off, always);
})();
$("badge").addEventListener("change", () => putS({ badge: $("badge").checked }));
$("off").addEventListener("change", async () => {
  const off = $("off").checked;
  if (!off) {   // back on: also drop the site from "Sites turned off"
    const s = await getS(); await putS({ disabledHosts: (s.disabledHosts || []).filter(h => h !== host) });
  }
  await send({ type: "tabOff", off });
  show(off, false);
  B.tabs.reload(tab.id);
});
$("always").addEventListener("change", async () => {
  const s = await getS(), list = (s.disabledHosts || []).filter(h => h !== host);
  if ($("always").checked) list.push(host);
  await putS({ disabledHosts: list });
  show(true, $("always").checked);
});
$("opt").addEventListener("click", () => { B.runtime.openOptionsPage(); window.close(); });
$("imp").addEventListener("click", async () => { await B.tabs.create({ url: B.runtime.getURL("options.html#import") }); window.close(); });
