const B = typeof browser !== "undefined" ? browser : chrome;
const $ = id => document.getElementById(id);
const DEF = { knownFrom: 4, knownKanjiFrom: 5, goalLevel: 3 };
let s = {};
// Version name: Hermes_Extension_a.<Hermes app version>_e.<extension version>. The manifest's number holds the same four parts
// (app GitHub.app edit.extension GitHub.extension edit), so browsers always see it go up: 1.10.0.1 = a.01.010_e.00.001
function versionName(v) { const n = String(v).split(".").map(x => parseInt(x, 10) || 0), p = (x, w) => String(x).padStart(w, "0");
  return n.length === 4 ? `Hermes_Extension_a.${p(n[0], 2)}.${p(n[1], 3)}_e.${p(n[2], 2)}.${p(n[3], 3)}` : "v" + v; }
try { $("ver").textContent = versionName(B.runtime.getManifest().version); } catch (e) {}
function paintMsg(d) { $("msg").textContent = d && Array.isArray(d.vocab) && Array.isArray(d.kanji) ? `Loaded: ${d.vocab.length} words, ${d.kanji.length} kanji${Array.isArray(d.grammar) && d.grammar.length ? `, ${d.grammar.length} grammar points` : ""}${Array.isArray(d.jlptOverrides) && d.jlptOverrides.length ? `, ${d.jlptOverrides.length} of your JLPT levels` : ""} (exported ${typeof d.exportedAt === "string" ? d.exportedAt.slice(0, 10) : "?"}).` : "Nothing imported yet."; }
(async () => {
  const st = await B.storage.local.get(["settings", "data"]);
  s = st.settings || {};
  if (!Number.isInteger(s.knownFrom)) s.knownFrom = DEF.knownFrom; if (!Number.isInteger(s.knownKanjiFrom)) s.knownKanjiFrom = DEF.knownKanjiFrom;
  $("w-from").value = String(s.knownFrom);
  $("k-from").value = String(s.knownKanjiFrom);
  if (![1, 2, 3, 4, 5].includes(s.goalLevel)) s.goalLevel = DEF.goalLevel; $("goal").value = String(s.goalLevel); (s.hlMode === "jlpt" ? $("hl-jlpt") : $("hl-stage")).checked = true; (s.scope === "page" ? $("sc-page") : $("sc-article")).checked = true;
  paintMsg(st.data); paintSites();
})();
// Read the latest settings before each save: the badge on a page may have changed other settings since this page opened.
async function setSettings(patch) { const cur = (await B.storage.local.get("settings")).settings || {}; s = { ...cur, ...patch }; await B.storage.local.set({ settings: s }); }
$("k-from").addEventListener("change", e => { setSettings({ knownKanjiFrom: Number(e.target.value) }); });
$("goal").addEventListener("change", e => { setSettings({ goalLevel: Number(e.target.value) }); });
for (const id of ["sc-article", "sc-page"]) $(id).addEventListener("change", e => { if (e.target.checked) setSettings({ scope: e.target.value }); });
for (const id of ["hl-stage", "hl-jlpt"]) $(id).addEventListener("change", e => { if (e.target.checked) setSettings({ hlMode: e.target.value }); });
$("w-from").addEventListener("change", e => { setSettings({ knownFrom: Number(e.target.value) }); });
$("file").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (j.type !== "study-export" || !Array.isArray(j.vocab) || !Array.isArray(j.kanji)) throw new Error("That doesn't look like an export file from Hermes.");
    const data = cleanImport(j);
    await B.storage.local.set({ data }); paintMsg(data);
  } catch (err) { $("msg").textContent = "Couldn't import: " + err.message; }
});

// Keep only the fields the reader uses, with the types it expects, so an odd file can't break pages or the dictionary card.
const STATUSES = ["not-started", "discovered", "studying", "learned"];
const str = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi ? v : undefined;
function cleanImport(j) {
  const vocab = j.vocab.slice(0, 50000).filter(v => v && typeof v === "object").map(v => {
    const o = { kanji: str(v.kanji, 80), hiragana: str(v.hiragana, 80), meaning: str(v.meaning, 400), level: str(v.level, 20), status: STATUSES.includes(v.status) ? v.status : "not-started" };
    const g = int(v.stage, 0, 10); if (g !== undefined) o.stage = g;
    if (typeof v.srsId === "string" && v.srsId) o.srsId = v.srsId.slice(0, 100);
    if (typeof v.group === "string" && /^[a-z]{1,20}$/.test(v.group)) o.group = v.group;   // a combined card (Fillers, Reactions)
    if (v.stages && typeof v.stages === "object") { const st = {}; for (const k of ["m", "r"]) { const n = int(v.stages[k], 1, 9); if (n !== undefined) st[k] = n; } if (Object.keys(st).length) o.stages = st; }
    return o;
  }).filter(o => o.kanji || o.hiragana);
  const kanji = j.kanji.slice(0, 20000).filter(k => k && typeof k === "object" && typeof k.kanji === "string" && k.kanji.trim()).map(k => {
    const o = { kanji: str(k.kanji, 8), kunyomi: str(k.kunyomi, 200), onyomi: str(k.onyomi, 200), meaning: str(k.meaning, 400), level: str(k.level, 20), status: STATUSES.includes(k.status) ? k.status : "not-started" };
    const g = int(k.stage, 0, 9); if (g !== undefined) o.stage = g;
    return o;
  });
  // your own JLPT levels from the study app's Dictionary view: { k: kanji spelling or "", r: reading, l: 5..1, 0 = not on a list }
  const jlptOverrides = (Array.isArray(j.jlptOverrides) ? j.jlptOverrides : []).slice(0, 20000).filter(o => o && typeof o === "object" && typeof o.r === "string" && o.r)
    .map(o => ({ k: str(o.k, 80), r: str(o.r, 80), l: int(o.l, 0, 5) })).filter(o => o.l !== undefined);
  // your Grammar list: { id: a point of Hermes' grammar index, stage 0-10 }
  const grammar = (Array.isArray(j.grammar) ? j.grammar : []).slice(0, 5000).filter(g => g && typeof g === "object" && typeof g.id === "string" && /^[\w-]{1,40}$/.test(g.id))
    .map(g => { const o = { id: g.id, stage: int(g.stage, 0, 10) ?? 0 }; if (typeof g.m === "string" && g.m) o.m = g.m.slice(0, 300); if (typeof g.cat === "string" && g.cat) o.cat = g.cat.slice(0, 40); return o; });   // m / cat: your own edits in Hermes
  return { exportedAt: typeof j.exportedAt === "string" ? j.exportedAt.slice(0, 40) : null, vocab, kanji, jlptOverrides, grammar };
}
function paintSites() {
  const list = Array.isArray(s.disabledHosts) ? s.disabledHosts : [], box = $("sites");
  box.textContent = "";
  if (!list.length) { box.textContent = "None."; return; }
  for (const h of list) {
    const row = document.createElement("div");
    row.textContent = h + " ";
    const btn = document.createElement("button"); btn.textContent = "Remove";
    btn.addEventListener("click", async () => { const cur = (await B.storage.local.get("settings")).settings || {}; await setSettings({ disabledHosts: (Array.isArray(cur.disabledHosts) ? cur.disabledHosts : []).filter(x => x !== h) }); paintSites(); });
    row.appendChild(btn); box.appendChild(row);
  }
}

$("siteAdd").addEventListener("click", async () => {
  let v = $("siteIn").value.trim().toLowerCase();
  try { if (v.includes("/")) v = new URL(v.startsWith("http") ? v : "https://" + v).hostname; } catch (_) {}
  if (!v) return;
  if (!/^[a-z0-9.-]+$/.test(v) && !/^[^\s/]+$/.test(v)) return;
  const cur = (await B.storage.local.get("settings")).settings || {}, list = Array.isArray(cur.disabledHosts) ? cur.disabledHosts.slice() : [];
  if (!list.includes(v)) list.push(v);
  await setSettings({ disabledHosts: list }); $("siteIn").value = ""; paintSites();
});

const QKEYS = ["changes", "added", "gadded", "sents"];
const pl = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
async function pending() {
  const st = await B.storage.local.get(QKEYS), o = {};
  for (const k of QKEYS) { o[k] = Array.isArray(st[k]) ? st[k] : []; o["p_" + k] = o[k].filter(x => !x.exported); }
  return o;
}
async function paintChanges() {
  const q = await pending(), bits = [];
  if (q.p_changes.length) bits.push(`${pl(q.p_changes.length, "flashcard move")} (${q.p_changes.filter(c => c.dir > 0).length} forward, ${q.p_changes.filter(c => c.dir < 0).length} back)`);
  if (q.p_added.length) bits.push(pl(q.p_added.length, "new word"));
  if (q.p_gadded.length) bits.push(pl(q.p_gadded.length, "grammar point"));
  const sv = q.p_sents.filter(x => x.kind !== "break").length, br = q.p_sents.length - sv;
  if (sv) bits.push(pl(sv, "saved sentence")); if (br) bits.push(pl(br, "Breakdown sentence"));
  $("chg").textContent = bits.length ? "Waiting: " + bits.join(", ") + "." : "Nothing waiting.";
  $("chgExport").disabled = $("chgClear").disabled = !bits.length;
}
const GSTAGE = { discovered: 1, studying: 4, learned: 7 };
$("chgExport").addEventListener("click", async () => {
  const q = await pending();
  if (!q.p_changes.length && !q.p_added.length && !q.p_gadded.length && !q.p_sents.length) return;
  const payload = { type: "stage-changes", version: 2, exportedAt: new Date().toISOString(),
    changes: q.p_changes.map(c => ({ id: c.id, srsId: c.srsId, ...(c.card === "m" || c.card === "r" ? { card: c.card } : {}), dir: c.dir, at: c.at, word: c.word })),   // card: one flashcard (meaning or reading); none = both (before e.03.000)
    words: q.p_added.map(a => ({ kanji: a.kanji, hiragana: a.hiragana, meaning: a.meaning, level: a.level || "", status: a.status === "learned" || a.status === "studying" ? a.status : "discovered", stage: a.status === "learned" ? 7 : a.status === "studying" ? 4 : 1, onlyNew: true })),
    grammar: q.p_gadded.map(g => ({ id: g.id, status: GSTAGE[g.status] ? g.status : "discovered", stage: GSTAGE[g.status] || 1 })),
    sentences: q.p_sents.map(x => ({ ja: x.ja, kind: x.kind === "break" ? "break" : "save" })) };
  const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "Hermes_UserData_forApp.json"; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  await markAll(); $("clrMsg").textContent = "";
});
async function markAll() {   // exported (or cleared) items are kept 60 days so their marks on pages stay, then dropped
  const q = await pending(), now = Date.now(), keep = x => !x.exported || now - (x.at || 0) < 60 * 86400000, out = {};
  for (const k of QKEYS) { q[k].forEach(x => { x.exported = true; }); out[k] = q[k].filter(keep); }
  await B.storage.local.set(out); paintChanges();
}
// Clear without exporting: two clicks, so it can't happen by accident.
let clearArmed = 0;
$("chgClear").addEventListener("click", async () => {
  if (Date.now() - clearArmed > 5000) { clearArmed = Date.now(); $("clrMsg").textContent = "Click “Clear pending export” again to drop everything waiting. It won't go to Hermes."; return; }
  clearArmed = 0; await markAll(); $("clrMsg").textContent = "Cleared. Nothing is waiting now.";
});
B.storage.onChanged.addListener(ch => { if (QKEYS.some(k => ch[k])) paintChanges(); });
paintChanges();
