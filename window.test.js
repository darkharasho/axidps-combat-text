// Runs the page's own script against a stand-in SDK and a tiny DOM.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), path = require("path"), vm = require("vm");

function node(tag) {
  const n = {tag, className: "", children: [], parent: null, _text: "", _style: {},
    style: null,
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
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
    combatText: require("./sct.js")};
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

test("skill names can be turned off", () => {
  const w = load({names: false});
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
