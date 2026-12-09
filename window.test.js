// Runs the page's own script against a stand-in SDK and a tiny DOM.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), path = require("path"), vm = require("vm");

function node(tag) {
  const n = {tag, className: "", children: [], parent: null, _text: "", _style: {},
    style: null,
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    insertBefore(c, ref) { c.parent = this; const i = this.children.indexOf(ref);
      this.children.splice(i < 0 ? this.children.length : i, 0, c); return c; },
    remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; },
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); },
    set textContent(v) { this._text = String(v); this.children = []; },
    set innerHTML(v) { this._text = String(v).replace(/<[^>]+>/g, ""); this.children = []; },
    get innerHTML() { return this._text; }};
  n.style = Object.assign(n._style, {setProperty(k, v) { this[k] = v; }});
  return n;
}

function load(stored, look = 1, extra = {}) {
  const html = fs.readFileSync(path.join(__dirname, "window.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const H = {}, calls = [];
  let readyFn = null, now = 0, frames = [];
  const root = node("div"), body = node("body");
  const axidps = Object.assign({
    on(t, f) { (H[t] = H[t] || []).push(f); },
    ready(f) { readyFn = f; },
    events: ["combat", "game", "look"],
    window: {show() { calls.push(["show"]); }, hide() {}, place(x, y) { calls.push(["place", x, y]); }},
  }, extra.axidps || {});
  const ctx = {axidps, console, Math, Number, String, JSON, Object, Array, Date: {now: () => now},
    setTimeout, document: {getElementById: () => root, createElement: node, body},
    requestAnimationFrame: f => { frames.push(f); return frames.length; },
    combatText: require("./sct.js"), combatIcons: require("./icons.js"),
    fetch: extra.fetch || (() => new Promise(() => {}))};
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of scripts) vm.runInContext(s, ctx);
  const emit = (t, v) => (H[t] || []).forEach(f => f(v));
  return {
    root, body, calls, emit,
    start() { readyFn({plugin: "darkharasho.combat-text", window: "text", api: 1, permissions: []});
      emit("look", {textScale: look}); emit("settings", stored); },
    // Run animation frames up to `ms`.
    run(ms) { while (now < ms) { now += 16; const f = frames; frames = []; f.forEach(fn => fn()); } },
    lines() { return root.children.flatMap(l => l.children.map(c => [l.className, c.className, c.textContent])); },
    // Each line's parts: an icon as "img:<src>", text as itself.
    parts() { return root.children.flatMap(l => l.children.map(c => c.children.map(p => p.tag === "img" ? "img:" + p.src : p.textContent))); },
  };
}

const agents = {1: {kind: "squad", name: "Rin", me: true}, 20: {kind: "player", team: 5}};
const batch = events => ({agents, skills: {100: "Sword Strike"}, missed: 0, events});

test("shows itself, then places itself centred at the chosen height", () => {
  const w = load({height: "Middle"});
  w.start();
  w.emit("game", {screen: {w: 2560, h: 1440}});
  assert.deepStrictEqual(w.calls[0], ["show"]);
  const W = parseInt(w.body.style.width), H = parseInt(w.body.style.height);
  assert.deepStrictEqual(w.calls[1], ["place", Math.round((2560 - W) / 2), Math.round(1440 * 0.55 - H)]);
  w.emit("settings", {height: "Lower"});
  assert.deepStrictEqual(w.calls[2], ["place", Math.round((2560 - W) / 2), Math.round(1440 * 0.65 - H)]);
});

test("outgoing hits show in the right lane with the skill name; incoming on the left", () => {
  const w = load({});
  w.start();
  w.emit("combat", batch([
    {seq: 1, t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 2140, result: "crit"},
    {seq: 2, t: 1000, type: "strike", src: 20, dst: 1, skill: 100, value: 900, result: "normal"},
  ]));
  w.run(700);
  assert.deepStrictEqual(w.lines().sort(), [
    ["lane side-in", "l in hit", "Sword Strike-900"],
    ["lane side-out", "l out crit", "2,140Sword Strike"],
  ]);
});

test("skill names can be turned off for one kind of event", () => {
  const w = load({filters: {"out-damage": {name: false}}});
  w.start();
  w.emit("combat", batch([{seq: 1, t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 5, result: "normal"}]));
  w.run(700);
  assert.deepStrictEqual(w.lines(), [["lane side-out", "l out hit", "5"]]);
});

test("lines scroll up and are gone after the scroll time", () => {
  const w = load({speed: "Fast"});
  w.start();
  w.emit("combat", batch([{seq: 1, t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 5, result: "normal"}]));
  w.run(600);
  const el = w.root.children[1].children[0];
  w.run(1200);
  assert.match(el.style.transform, /translateY\(-\d+px\)/);
  assert.ok(parseInt(el.style.transform.match(/-(\d+)px/)[1]) > 0);
  w.run(2200);
  assert.deepStrictEqual(w.lines(), []);
});

test("the above layout has one lane", () => {
  const w = load({layout: "Above"});
  w.start();
  assert.deepStrictEqual(w.root.children.map(c => c.className), ["lane side-all"]);
});

test("text size grows the window, capped at 1000 px", () => {
  const a = load({size: 100}); a.start();
  const b = load({size: 200}, 1.5); b.start();
  assert.ok(parseInt(b.body.style.width) > parseInt(a.body.style.width));
  assert.strictEqual(parseInt(b.body.style.width), 1000);
});

test("an older AxiDPS without combat says so", () => {
  const w = load({}, 1, {axidps: {events: ["fight"]}});
  w.start();
  assert.match(w.root.innerHTML, /needs a newer AxiDPS/);
  assert.deepStrictEqual(w.calls, []);
});

const R = "https://render.guildwars2.com/file/";
const buffIcon = id => Number(id) === 736 ? "/_sdk/icons/buffs/bleeding.svg" : "";
// A GW2 API stand-in that knows skill 100's icon; `urls` collects the requests.
function api(urls) {
  return url => { urls.push(url); return Promise.resolve({status: 200, ok: true,
    json: () => Promise.resolve(url.includes("100") ? [{id: 100, name: "Sword Strike", icon: R + "sword.png"}] : [])}); };
}
const settle = () => new Promise(r => setImmediate(r));

test("condition ticks show our condition icon beside the number", () => {
  const w = load({icons: "Conditions"}, 1, {axidps: {buffIcon}});
  w.start();
  w.emit("combat", {agents, skills: {736: "Bleeding"}, missed: 0,
    events: [{seq: 1, t: 1000, type: "condi", src: 1, dst: 20, skill: 736, value: 120}]});
  w.run(700);
  assert.deepStrictEqual(w.parts(), [["img:/_sdk/icons/buffs/bleeding.svg", "120", "Bleeding"]]);
});

test("Conditions leaves strikes without icons and asks the API nothing", async () => {
  const urls = [];
  const w = load({icons: "Conditions"}, 1, {axidps: {buffIcon}, fetch: api(urls)});
  w.start();
  w.emit("combat", batch([{seq: 1, t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 5, result: "normal"}]));
  w.run(700);
  await settle();
  assert.deepStrictEqual(w.parts(), [["5", "Sword Strike"]]);
  assert.deepStrictEqual(urls, []);
});

test("skill icons load from the GW2 API and join lines already showing", async () => {
  const urls = [];
  const w = load({}, 1, {axidps: {buffIcon}, fetch: api(urls)});
  w.start();
  w.emit("combat", batch([
    {seq: 1, t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 5, result: "normal"},
    {seq: 2, t: 1000, type: "strike", src: 20, dst: 1, skill: 100, value: 7, result: "normal"},
  ]));
  w.run(700);                                // spawns, and the lookup waits its 150 ms
  await new Promise(r => setTimeout(r, 200));
  await settle();
  assert.deepStrictEqual(urls, ["https://api.guildwars2.com/v2/skills?ids=100"]);
  // The icon sits by the number: before it on the right, after it on the left.
  assert.deepStrictEqual(w.parts().sort(), [
    ["Sword Strike", "-7", "img:" + R + "sword.png"],
    ["img:" + R + "sword.png", "5", "Sword Strike"],
  ]);
  // Known now, so the next line gets it straight away.
  w.emit("combat", batch([{seq: 3, t: 2000, type: "strike", src: 1, dst: 20, skill: 100, value: 9, result: "normal"}]));
  w.run(1400);
  assert.ok(w.parts().some(p => p[0] === "img:" + R + "sword.png" && p[1] === "9"));
  assert.strictEqual(urls.length, 1);
});

test("icons can be turned off", async () => {
  const urls = [];
  const w = load({icons: "None"}, 1, {axidps: {buffIcon}, fetch: api(urls)});
  w.start();
  w.emit("combat", {agents, skills: {736: "Bleeding", 100: "Sword Strike"}, missed: 0, events: [
    {seq: 1, t: 1000, type: "condi", src: 1, dst: 20, skill: 736, value: 120},
    {seq: 2, t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 5, result: "normal"}]});
  w.run(700);
  await new Promise(r => setTimeout(r, 200));
  assert.ok(w.parts().every(p => !p.some(x => x.startsWith("img:"))));
  assert.deepStrictEqual(urls, []);
});

test("an older AxiDPS without condition icons still shows the text", () => {
  const w = load({icons: "Conditions"});
  w.start();
  w.emit("combat", {agents, skills: {736: "Bleeding"}, missed: 0,
    events: [{seq: 1, t: 1000, type: "condi", src: 1, dst: 20, skill: 736, value: 120}]});
  w.run(700);
  assert.deepStrictEqual(w.parts(), [["120", "Bleeding"]]);
});

test("asks the filters page for the filters, then applies and keeps what comes back", () => {
  const sent = [], saved = [];
  let store = {};
  const w = load({}, 1, {axidps: {
    send(c, d) { sent.push([c, d]); },
    settings: {get: () => Object.assign({}, store), set(o) { store = o; saved.push(o); }},
  }});
  w.start();
  assert.strictEqual(JSON.stringify(sent), JSON.stringify([["darkharasho.combat-text", {want: true}]]));
  const filters = {"out-damage": {mode: "hide", skills: [{id: 100}]}};
  w.emit("channel", {channel: "darkharasho.combat-text", from: "darkharasho.combat-text", data: {filters}});
  assert.strictEqual(saved.length, 1);
  assert.strictEqual(JSON.stringify(saved[0].filters["out-damage"]), JSON.stringify({mode: "hide", skills: [{id: 100}], icon: true, name: true}));
  // The same filters again change nothing.
  w.emit("settings", store);
  w.emit("channel", {channel: "darkharasho.combat-text", data: {filters}});
  assert.strictEqual(saved.length, 1);
  w.emit("combat", batch([
    {type: "strike", src: 1, dst: 20, skill: 100, value: 500, result: "normal", t: 0},
    {type: "strike", src: 1, dst: 20, skill: 101, value: 700, result: "normal", t: 0},
  ]));
  w.run(1500);
  assert.deepStrictEqual(w.lines().map(l => l[2].replace(/\D/g, "")), ["700"]);
});

test("per kind of event: incoming damage with the icon only, outgoing heals with icon and name", () => {
  const w = load({icons: "Conditions", filters: {"in-damage": {name: false}, "heal-out": {icon: true, name: true}}},
    1, {axidps: {buffIcon}});
  w.start();
  w.emit("combat", {agents: {1: {me: true}, 2: {kind: "squad"}, 20: {kind: "player", team: 5}},
    skills: {736: "Bleeding", 300: "Heal Burst"}, missed: 0, events: [
      {seq: 1, t: 1000, type: "condi", src: 20, dst: 1, skill: 736, value: 120},
      {seq: 2, t: 1000, type: "heal", src: 1, dst: 2, skill: 300, value: 400}]});
  w.run(1500);
  assert.deepStrictEqual(w.parts().sort(), [["+400", "Heal Burst"], ["-120", "img:/_sdk/icons/buffs/bleeding.svg"]].sort());
});
