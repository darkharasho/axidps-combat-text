// Runs the filters page's own script against a stand-in SDK and a tiny DOM.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), path = require("path"), vm = require("vm");

function node(tag) {
  return {tag, className: "", children: [], parent: null, _text: "", hidden: false, value: "", on: {}, attrs: {},
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); },
    fire(t, e = {}) { (this.on[t] || []).forEach(f => f(e)); },
    get textContent() { return this._text + this.children.map(c => c.textContent).join(""); },
    set textContent(v) { this._text = String(v); this.children = []; }};
}

const all = (n, out = []) => { out.push(n); n.children.forEach(c => all(c, out)); return out; };

function load(stored = {}) {
  const html = fs.readFileSync(path.join(__dirname, "filters.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const H = {}, sent = [], timers = [];
  let readyFn = null, store = JSON.parse(JSON.stringify(stored));
  const els = {cats: node("div"), intro: node("p")};
  const axidps = {
    on(t, f) { (H[t] = H[t] || []).push(f); },
    ready(f) { readyFn = f; },
    send(c, d) { sent.push([c, JSON.parse(JSON.stringify(d))]); },
    settings: {get: () => JSON.parse(JSON.stringify(store)), set(o) { store = JSON.parse(JSON.stringify(o)); }},
  };
  const ctx = {axidps, console, Math, Number, String, JSON, Object, Array, Map, Date,
    setTimeout: f => { timers.push(f); return timers.length; },
    document: {getElementById: id => els[id], createElement: node},
    combatText: require("./sct.js")};
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of scripts) vm.runInContext(s, ctx);
  const emit = (t, v) => (H[t] || []).forEach(f => f(v));
  // The section for one kind of event, by its title.
  const cat = title => els.cats.children.find(c => c.children[0].children[0].textContent === title);
  const buttons = (n, text) => all(n).filter(e => e.tag === "button" && e.textContent === text);
  return {
    els, sent, emit, cat, buttons,
    store: () => store,
    start() { readyFn({plugin: "darkharasho.combat-text", window: "filters"}); emit("settings", store); },
    flush() { const t = timers.splice(0); t.forEach(f => f()); },
    click(n, text) { buttons(n, text)[0].fire("click"); },
    type(n, text) { const i = all(n).find(e => e.tag === "input"); i.value = text; i.fire("keydown", {key: "Enter"}); return i; },
    chips(n, cls) { return all(n).filter(e => e.className.includes(cls)).flatMap(e => e.children.filter(c => c.tag === "button").map(c => c.textContent)); },
  };
}

const CH = "darkharasho.combat-text";

test("shows the four kinds of event, all skills to start, and shares the filters on load", () => {
  const p = load();
  p.start();
  assert.deepStrictEqual(p.els.cats.children.map(c => c.children[0].children[0].textContent),
    ["Damage you take", "Damage you deal", "Healing you get", "Healing you give"]);
  const take = p.cat("Damage you take");
  assert.strictEqual(p.buttons(take, "All skills")[0].className, "on");
  assert.strictEqual(take.children[2].hidden, true);
  assert.strictEqual(p.sent[0][0], CH);
  assert.strictEqual(p.sent[0][1].filters["in-damage"].mode, "all");
});

test("picking Only these, then typing names and IDs, saves and shares each change", () => {
  const p = load();
  p.start();
  const take = p.cat("Damage you take");
  p.click(take, "Only these");
  assert.strictEqual(take.children[2].hidden, false);
  assert.ok(take.textContent.includes("Nothing shows here until you add a skill."));
  const input = p.type(take, "Well of Suffering");
  assert.strictEqual(input.value, "");
  p.type(take, "10545");
  p.type(take, "well of suffering");   // already there
  assert.deepStrictEqual(p.store().filters["in-damage"], {mode: "only", skills: [{name: "Well of Suffering"}, {id: 10545}], icon: true, name: true});
  assert.deepStrictEqual(p.chips(take, "list"), ["Well of Suffering ×", "Skill 10545 ×"]);
  assert.deepStrictEqual(p.sent.at(-1)[1].filters["in-damage"].skills.length, 2);
  p.click(take, "Well of Suffering ×");
  assert.deepStrictEqual(p.store().filters["in-damage"].skills, [{id: 10545}]);
});

test("answers the pop-up's request and picks up stored filters", () => {
  const p = load({filters: {"heal-out": {mode: "hide", skills: [{name: "Regeneration"}]}}});
  p.start();
  const give = p.cat("Healing you give");
  assert.strictEqual(p.buttons(give, "All but these")[0].className, "on");
  assert.deepStrictEqual(p.chips(give, "list"), ["Regeneration ×"]);
  const n = p.sent.length;
  p.emit("channel", {channel: CH, from: "darkharasho.combat-text", data: {want: true}});
  p.emit("channel", {channel: "other", data: {want: true}});
  assert.strictEqual(p.sent.length, n + 1);
});

test("skills seen lately can be added with a click", () => {
  const p = load();
  p.start();
  const deal = p.cat("Damage you deal");
  p.click(deal, "Only these");
  p.emit("combat", {agents: {1: {me: true}, 20: {}}, skills: {100: "Sword Strike", 200: "Bleeding"},
    events: [{type: "strike", src: 1, dst: 20, skill: 100, value: 5, result: "normal"},
      {type: "condi", src: 1, dst: 20, skill: 200, value: 5},
      {type: "strike", src: 20, dst: 1, skill: 300, value: 5, result: "normal"}]});
  assert.deepStrictEqual(p.chips(deal, "seen"), []);   // redrawn at most once a second
  p.flush();
  assert.deepStrictEqual(p.chips(deal, "seen"), ["+ Bleeding", "+ Sword Strike"]);
  p.click(deal, "+ Bleeding");
  assert.deepStrictEqual(p.store().filters["out-damage"].skills, [{name: "Bleeding"}]);
  assert.deepStrictEqual(p.chips(deal, "seen"), ["+ Sword Strike"]);
});

test("each kind of event can show the icon, the name, both or neither", () => {
  const p = load();
  p.start();
  const take = p.cat("Damage you take"), give = p.cat("Healing you give");
  assert.strictEqual(p.buttons(take, "Icon")[0].className, "on");
  assert.strictEqual(p.buttons(take, "Name")[0].className, "on");
  p.click(take, "Name");
  p.click(give, "Icon");
  const f = p.store().filters;
  assert.deepStrictEqual([f["in-damage"].icon, f["in-damage"].name, f["heal-out"].icon, f["heal-out"].name], [true, false, false, true]);
  assert.strictEqual(p.buttons(take, "Name")[0].className, "");
  assert.strictEqual(p.sent.at(-1)[1].filters["heal-out"].icon, false);
});
