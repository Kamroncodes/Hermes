// Renders the toolbar icons (extension/icons/icon-32|48|96|128.png) from an inline SVG using Playwright + Chromium.
// Usage: node build/make_icons.js   (the PNG files are also included pre-built in extension/icons/)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const n of [32, 48, 96, 128]) {
    const p = await b.newPage({ viewport: { width: n, height: n }, deviceScaleFactor: 1 });
    await p.setContent(`<style>html,body{margin:0;background:transparent}</style>
    <svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}" viewBox="0 0 128 128">
      <rect x="4" y="4" width="120" height="120" rx="26" fill="#261D17" stroke="#C9733B" stroke-width="6"/>
      <text x="64" y="92" font-size="84" text-anchor="middle" fill="#F4EEE8" font-family="'Noto Sans CJK JP','Noto Sans JP','Hiragino Sans','Yu Gothic',sans-serif" font-weight="700">読</text>
      <circle cx="100" cy="28" r="11" fill="#4CAF50"/></svg>`);
    await p.screenshot({ path: `extension/icons/icon-${n}.png`, omitBackground: true, clip: { x: 0, y: 0, width: n, height: n } });
    await p.close();
  }
  await b.close();
})();
