// The right-click menu: save the sentence (or your selection) for Saved Sentences or the Breakdown in Hermes.
(function () {
  const M = browser.menus || browser.contextMenus;
  const items = [["jls-save", "Save sentence to Hermes", "save"], ["jls-break", "Break down sentence in Hermes", "break"]];
  const make = () => M.removeAll().then(() => { for (const [id, title] of items) M.create({ id, title, contexts: ["selection", "page"] }); });
  browser.runtime.onInstalled.addListener(make);
  browser.runtime.onStartup.addListener(make);
  M.onClicked.addListener((info, tab) => {
    const it = items.find(x => x[0] === info.menuItemId); if (!it || !tab || tab.id < 0) return;
    browser.tabs.sendMessage(tab.id, { type: "ctxSentence", kind: it[2] }, { frameId: 0 }).catch(() => {});
  });
})();
