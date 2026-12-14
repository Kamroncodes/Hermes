// Japanese Study Reader: Netflix page hook (runs in the page itself, not the extension's sandbox).
// Netflix's player asks its server for a "manifest" listing every subtitle track. This file:
//  1. adds the plain-text subtitle formats to that request, so text (not image) subtitles come back for every language,
//  2. reads the subtitle track list out of the answer and passes it to the extension (netflix.js),
//  3. downloads a track when the extension asks (from the page, so Netflix's own CORS rules apply),
//  4. seeks the player when the extension asks (previous / next / repeat line).
// Netflix changed its manifest in 2026 (v4: textTracks / downloadables, only the selected track hydrated); both shapes are read.
// It only talks through window.postMessage with { jsrNf: ... } messages, and only accepts messages from this same window.
(() => {
  if (window.__jsrNfHook) return;
  window.__jsrNfHook = true;
  const TAG = "jsrNf";
  const WANT = ["webvtt-lssdh-ios8", "imsc1.1", "dfxp-ls-sdh", "simplesdh", "nflx-cmisc"];
  const post = (type, data) => window.postMessage(Object.assign({ [TAG]: type }, data), location.origin);

  // ---- 1. ask for text subtitle formats
  const origStringify = JSON.stringify;
  JSON.stringify = function (value, ...rest) {
    try {
      const p = value && (value.params || value);
      if (p && Array.isArray(p.profiles) && p.profiles.some(x => typeof x === "string" && /(^|-)(h264|vp9|av1|heaac|ddplus|playready|xheaac)/.test(x))) {
        for (const w of WANT) if (!p.profiles.includes(w)) p.profiles.push(w);
        if ("showAllSubDubTracks" in p || p.manifestVersion) p.showAllSubDubTracks = true;
        if ("supportsPartialHydration" in p || p.manifestVersion) p.supportsPartialHydration = false;   // every language with its file links, not only the one selected
      }
    } catch (e) {}
    return origStringify.call(this, value, ...rest);
  };

  // ---- 2. read the track list from the manifest
  const pickUrl = d => {
    if (!d) return "";
    if (Array.isArray(d.urls) && d.urls.length) return d.urls[0].url || d.urls[0];
    if (d.downloadUrls) { const v = Object.values(d.downloadUrls); if (v.length) return v[0]; }
    return "";
  };
  const seen = new Set();
  const readManifest = m => {
    const r = m && (m.result || m);
    const list = r && (r.timedtexttracks || r.textTracks);   // manifest v2 / v4 (cadmium 6, 2026)
    if (!Array.isArray(list)) return;
    const movieId = String(r.movieId || (r.video_tracks && r.video_tracks[0] && r.video_tracks[0].movieId) || "");
    const tracks = [];
    for (const t of list) {
      const dl = t && (t.ttDownloadables || t.downloadables);
      if (!t || t.isNoneTrack || !dl) continue;
      const urls = {};
      for (const [prof, d] of Object.entries(dl)) {
        if (d && d.isImage) continue;                       // picture subtitles: no text to read
        const u = pickUrl(d); if (u) urls[prof] = u;
      }
      if (!Object.keys(urls).length) continue;
      tracks.push({
        id: t.new_track_id || t.id || "",
        lang: t.language || "",
        label: t.languageDescription || t.language || "",
        cc: t.rawTrackType === "closedcaptions" || /CLOSEDCAPTIONS|ASSISTIVE/i.test(t.trackType || "") || /\[CC\]|SDH/.test(t.languageDescription || ""),
        forced: !!t.isForcedNarrative,
        urls
      });
    }
    const key = movieId + ":" + tracks.map(t => t.id).join(",");
    if (seen.has(key)) return; seen.add(key);
    post("tracks", { movieId, tracks });
  };
  const origParse = JSON.parse;
  JSON.parse = function (text, ...rest) {
    const v = origParse.call(this, text, ...rest);
    try { if (typeof text === "string" && text.length > 200 && (text.includes("timedtexttracks") || text.includes("textTracks"))) readManifest(v); } catch (e) {}
    return v;
  };

  // ---- 3 + 4. requests from the extension
  const player = () => {
    try {
      const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
      const ids = vp.getAllPlayerSessionIds();
      return vp.getVideoPlayerBySessionId(ids[ids.length - 1]);
    } catch (e) { return null; }
  };
  window.addEventListener("message", async ev => {
    if (ev.source !== window || !ev.data || typeof ev.data[TAG] !== "string") return;
    const d = ev.data;
    if (d[TAG] === "fetch") {
      try {
        const res = await fetch(d.url, { credentials: "omit" });
        post("file", { req: d.req, ok: res.ok, text: res.ok ? await res.text() : "" });
      } catch (e) { post("file", { req: d.req, ok: false, text: "", error: String(e) }); }
    } else if (d[TAG] === "seek") {
      const p = player();
      if (p) p.seek(Math.max(0, Math.round(d.ms)));
      else { const v = document.querySelector("video"); if (v) v.currentTime = d.ms / 1000; }   // fallback; Netflix may refuse this
    }
  });
  post("ready", {});
})();
