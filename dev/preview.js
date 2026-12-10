// Writes dev/preview.html: the real window with a stand-in SDK playing a made-up fight, for checking
// the look and taking store screenshots outside the game. `node dev/preview.js`, then open the file.
// Add ?above, ?names=0 (names off everywhere) or ?size=130 to the URL to try settings.
"use strict";
const fs = require("fs"), path = require("path");
const dir = path.join(__dirname, "..");

// The Events page's choices in the store screenshot: damage taken as icons only, Burning left out
// of damage dealt.
const EVENTS = {"in-damage": {mode: "all", skills: [], icon: true, name: false},
  "out-damage": {mode: "hide", skills: [{name: "Burning"}], icon: true, name: true}};

const sdk = `<script>
const EVENTS = ${JSON.stringify(EVENTS)};
const H = {};
const Q = new URLSearchParams(location.search);
const SETTINGS = {layout: Q.has("above") ? "Above" : "Sides", filters: Q.has("events") ? EVENTS : Q.get("names") === "0" ? Object.fromEntries(["in-damage", "out-damage", "heal-in", "heal-out"].map(c => [c, {name: false}])) : null,
  size: Number(Q.get("size") || 100), icons: Q.get("icons") || "Skills and conditions"};
// The condition SVGs AxiDPS ships (from gw2-class-icons in an axidps checkout beside this repo).
const CONDI = {736: "bleeding", 737: "burning", 723: "poisoned", 861: "confusion", 19426: "torment"};
window.axidps = {on(t, f) { (H[t] = H[t] || []).push(f); },
  ready(f) { setTimeout(() => { f({plugin: "darkharasho.combat-text", window: "text", api: 1, permissions: []}); run(); }, 0); },
  events: ["combat", "game", "look"], esc: s => String(s),
  buffIcon: id => CONDI[id] ? "../axidps/node_modules/gw2-class-icons/conditions/svg/" + CONDI[id] + ".svg" : "",
  settings: {get: () => SETTINGS, set() {}}, send() {}, window: {show() {}, hide() {}, place() {}}};
const emit = (t, v) => (H[t] || []).forEach(f => f(v));
function run() {
  emit("settings", SETTINGS);
  const agents = {1: {kind: "squad", name: "Rin", me: true}, 5: {kind: "npc", name: "Juvenile Bear", master: 1},
    20: {kind: "player", team: 5}, 21: {kind: "player", team: 5}, 2: {kind: "squad", name: "Jo", me: false}};
  const skills = {9137: "Strike", 9104: "Zealot's Flame", 9098: "Orb of Wrath", 736: "Bleeding",
    737: "Burning", 9083: "Receive the Light!", 9124: "Banish", 12345: "Fire Rocket", 6666: "Maul",
    9093: "Bane Signet", 5491: "Fireball", 12466: "Ricochet"};
  let t = 0, seq = 0;
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const r = (a, b) => Math.round(a + Math.random() * (b - a));
  setInterval(() => {
    const events = [];
    const e = o => events.push(Object.assign({seq: ++seq, t: t + r(0, 499)}, o));
    for (let i = 0; i < r(2, 4); i++) {
      const crit = Math.random() < 0.35;
      e({type: "strike", src: 1, dst: pick([20, 21]), skill: pick([9137, 9104, 9098]),
        value: crit ? r(2400, 5200) : r(700, 2300), result: crit ? "crit" : "normal"});
    }
    if (Math.random() < 0.5) e({type: "condi", src: 1, dst: 20, skill: 737, value: r(300, 900)});
    if (Math.random() < 0.4) e({type: "strike", src: 5, dst: 21, skill: 6666, value: r(600, 1400), result: "normal"});
    if (Math.random() < 0.6) e({type: "strike", src: pick([20, 21]), dst: 1, skill: pick([12345, 5491, 12466]),
      value: r(400, 2600), result: Math.random() < 0.25 ? "crit" : "normal"});
    if (Math.random() < 0.2) e({type: "strike", src: 20, dst: 1, skill: 5491, value: 0, result: pick(["block", "evade"])});
    if (Math.random() < 0.4) e({type: "condi", src: 20, dst: 1, skill: 736, value: r(80, 260)});
    if (Math.random() < 0.4) e({type: "heal", src: 1, dst: 2, skill: 9093, value: r(800, 2200), barrier: 0});
    if (Math.random() < 0.3) e({type: "heal", src: 2, dst: 1, skill: 9083, value: r(600, 1600), barrier: r(0, 800)});
    if (Math.random() < 0.06) e({type: "strike", src: 1, dst: 21, skill: 9124, value: r(3000, 6000), result: "kill"});
    events.sort((a, b) => a.t - b.t);
    t += 500;
    emit("combat", {agents, skills, missed: 0, events});
  }, 500);
}
</script>`;

// A plain dusk backdrop standing in for the game, with a figure where the character would be.
const stage = `<style>
  html, body.stage { margin: 0; height: 100%; }
  body.stage { background: radial-gradient(ellipse at 50% 85%, #3b4a3a 0%, #1f2a2a 45%, #0e1418 100%);
    font-family: "IBM Plex Sans", sans-serif; display: grid; place-items: center; overflow: hidden; }
  .who { position: fixed; left: 50%; top: 58%; width: 46px; height: 120px; margin-left: -23px;
    background: linear-gradient(#5a6470, #2b3138); border-radius: 23px 23px 8px 8px; opacity: .85; }
</style>`;

const html = fs.readFileSync(path.join(dir, "window.html"), "utf8")
  .replace(`<script src="/_sdk/axidps.js"></script>`, sdk + stage)
  .replace(`<meta charset="utf-8">`, `<meta charset="utf-8"><base href="../">`)
  .replace(`<div id="root"></div>`, `<div class="who"></div><div id="frame" style="position:fixed;left:50%;top:62%;transform:translate(-50%,-100%)"><div id="root"></div></div>`)
  // The page sizes <body>; in the preview the frame stands in for it.
  .replace(`document.body.style.width`, `document.getElementById("frame").style.width`)
  .replace(`document.body.style.height`, `document.getElementById("frame").style.height`)
  .replace(`document.body.style.setProperty`, `document.getElementById("frame").style.setProperty`)
  .replace(`<div class="who">`, `<body class="stage"><div class="who">`);
fs.writeFileSync(path.join(__dirname, "preview.html"), html);
console.log("wrote dev/preview.html");

// The Events page as the hub shows it, with the same choices and a few skills seen lately.
const FONTS = "../axidps/apps/axidps-overlay/page/fonts/";
const page = fs.readFileSync(path.join(dir, "filters.html"), "utf8")
  .replace(`<meta charset="utf-8">`, `<meta charset="utf-8"><base href="../">`)
  .replace(`<script src="/_sdk/axidps.js"></script>`, `<style>
  @font-face { font-family: "IBM Plex Sans"; src: url(${FONTS}IBMPlexSans-Regular.ttf); font-weight: 400; }
  @font-face { font-family: "IBM Plex Sans"; src: url(${FONTS}IBMPlexSans-SemiBold.ttf); font-weight: 600 700; }
  :root { --bg: #12151b; --raise: #1a1e26; --line: #242a34; --line-hi: #343c49; --text: #e8eaee; --title: #f2f4f7;
    --dim: #8d96a5; --faint: #646d7a; --accent: #7aa2f7; --accent-soft: rgba(122,162,247,.13);
    --fs: 12px; --rs: 6px; --bw: 1px; --text-scale: 1; }
  * { user-select: none; box-sizing: border-box; }
  html, body { margin: 0; background: var(--bg); color: var(--text); font: var(--fs)/1.3 "IBM Plex Sans", sans-serif; }
  /* The SDK's own frame rule: a body as wide as its content, until the hub says it is a page. */
  body { display: inline-block; width: max-content; vertical-align: top; }
</style>
<script>
const H = {}, EVENTS = ${JSON.stringify(EVENTS)};
let stored = {filters: EVENTS};
window.axidps = {on(t, f) { (H[t] = H[t] || []).push(f); },
  ready(f) { setTimeout(() => { f({plugin: "darkharasho.combat-text", window: "filters"}); run(); }, 0); },
  send() {}, settings: {get: () => stored, set(o) { stored = o; }}};
const emit = (t, v) => (H[t] || []).forEach(f => f(v));
function run() {
  emit("settings", stored);
  const skills = {9137: "Strike", 9104: "Zealot's Flame", 9098: "Orb of Wrath", 737: "Burning", 12345: "Fire Rocket",
    5491: "Fireball", 736: "Bleeding", 9083: "Receive the Light!", 9093: "Bane Signet"};
  const ev = (type, src, dst, skill) => ({type, src, dst, skill, value: 500, result: "normal", barrier: 0});
  emit("combat", {agents: {1: {me: true}, 2: {}, 20: {}}, skills, events: [ev("strike", 1, 20, 9137),
    ev("strike", 1, 20, 9104), ev("condi", 1, 20, 737), ev("strike", 1, 20, 9098), ev("strike", 20, 1, 12345),
    ev("strike", 20, 1, 5491), ev("condi", 20, 1, 736), ev("heal", 2, 1, 9083), ev("heal", 1, 2, 9093)]});
}
</script>`);
fs.writeFileSync(path.join(__dirname, "events-page.html"), page);

// The store shot: the pop-up following those choices, with the Events page beside it.
fs.writeFileSync(path.join(__dirname, "events.html"), `<!doctype html>
<meta charset="utf-8">
<style>
  html, body { margin: 0; height: 100%; background: #0e1418; overflow: hidden; }
  .game { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; }
  .hub { position: fixed; right: 32px; top: 120px; height: 470px; width: 430px; background: #12151b;
    border: 1px solid #343c49; border-radius: 10px; box-shadow: 0 12px 40px rgba(0,0,0,.55); overflow: hidden;
    display: flex; flex-direction: column; font: 12px/1.3 "IBM Plex Sans", sans-serif; }
  .hub h1 { margin: 0; padding: 12px 16px 10px; font-size: 14px; font-weight: 600; color: #f2f4f7; }
  .hub iframe { flex: 1; border: 0; padding: 0 16px; width: 100%; box-sizing: border-box; }
</style>
<iframe class="game" src="preview.html?events" style="left: -520px; width: calc(100% + 520px)"></iframe>
<div class="hub"><h1>Combat Text · Events</h1><iframe src="events-page.html"></iframe></div>
`);
console.log("wrote dev/events-page.html and dev/events.html");
