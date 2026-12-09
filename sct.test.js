const test = require("node:test");
const assert = require("node:assert");
const CT = require("./sct.js");

const agents = {
  1: {kind: "squad", name: "Rin", me: true},
  2: {kind: "squad", name: "Jo", me: false},
  5: {kind: "npc", name: "Bear", master: 1},
  20: {kind: "player", team: 5},
};
const skills = {100: "Sword Strike", 200: "Bleeding", 300: "Heal Burst", 400: "Big Hit"};
let seq = 0;
const ev = o => Object.assign({seq: ++seq, t: 1000, src: 0, dst: 0}, o);
const batch = events => ({events, agents, skills, missed: 0});

// Everything that spawns by `until`, ticking every 10 ms.
function run(ct, until, from = 0) {
  const spawn = [], update = [];
  for (let now = from; now <= until; now += 10) {
    const r = ct.tick(now);
    spawn.push(...r.spawn); update.push(...r.update);
  }
  return {spawn, update};
}

test("outgoing and incoming strikes go to their lanes with names", () => {
  const ct = CT.create();
  ct.ingest(batch([
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 1234, result: "normal"}),
    ev({type: "strike", src: 20, dst: 1, skill: 400, value: 900, result: "crit"}),
  ]), 0);
  const {spawn} = run(ct, 1000);
  assert.deepStrictEqual(spawn.map(s => [s.lane, s.dir, s.kind, s.value, s.name]), [
    ["out", "out", "hit", 1234, "Sword Strike"],
    ["in", "in", "crit", 900, "Big Hit"],
  ]);
});

test("a batch is spread over half a second, last event last", () => {
  const ct = CT.create({merge: false});
  ct.ingest(batch([
    ev({t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 1, result: "normal"}),
    ev({t: 1300, type: "strike", src: 1, dst: 20, skill: 400, value: 2, result: "normal"}),
  ]), 0);
  assert.strictEqual(ct.tick(0).spawn.length, 0);
  assert.deepStrictEqual(ct.tick(200).spawn.map(s => s.value), [1]);
  assert.deepStrictEqual(ct.tick(499).spawn.length, 0);
  assert.deepStrictEqual(ct.tick(500).spawn.map(s => s.value), [2]);
});

test("old events in a batch show at once", () => {
  const ct = CT.create();
  ct.ingest(batch([
    ev({t: 0, type: "strike", src: 1, dst: 20, skill: 100, value: 1, result: "normal"}),
    ev({t: 5000, type: "strike", src: 1, dst: 20, skill: 400, value: 2, result: "normal"}),
  ]), 0);
  assert.deepStrictEqual(ct.tick(0).spawn.map(s => s.value), [1]);
});

test("pets count as yours unless pets is off; squad mates never", () => {
  const e = [
    ev({type: "strike", src: 5, dst: 20, skill: 100, value: 10, result: "normal"}),
    ev({type: "strike", src: 2, dst: 20, skill: 100, value: 99, result: "normal"}),
  ];
  let ct = CT.create();
  ct.ingest(batch(e), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn.map(s => s.value), [10]);
  ct = CT.create({pets: false});
  ct.ingest(batch(e), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn, []);
});

test("your pet hitting you and you hitting yourself show nothing", () => {
  const ct = CT.create();
  ct.ingest(batch([
    ev({type: "strike", src: 5, dst: 1, skill: 100, value: 10, result: "normal"}),
    ev({type: "strike", src: 1, dst: 1, skill: 100, value: 10, result: "normal"}),
  ]), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn, []);
});

test("avoided strikes are words; breakbar and cc are skipped", () => {
  const ct = CT.create({merge: false});
  ct.ingest(batch([
    ev({type: "strike", src: 20, dst: 1, skill: 100, value: 0, result: "block"}),
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 0, result: "evade"}),
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 0, result: "absorb"}),
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 50, result: "breakbar"}),
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 0, result: "cc"}),
  ]), 0);
  const {spawn} = run(ct, 2000);
  assert.deepStrictEqual(spawn.map(s => [s.dir, s.word]), [["in", "Block"], ["out", "Evade"], ["out", "Invulnerable"]]);
  assert.deepStrictEqual(spawn.map(s => CT.text(s)), ["Block", "Evade", "Invulnerable"]);
});

test("the avoided setting hides avoided strikes", () => {
  const ct = CT.create({avoided: false});
  ct.ingest(batch([ev({type: "strike", src: 20, dst: 1, skill: 100, value: 0, result: "miss"})]), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn, []);
});

test("downs and kills carry a tag and never merge", () => {
  const ct = CT.create();
  ct.ingest(batch([
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 500, result: "normal"}),
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 700, result: "down"}),
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 300, result: "kill"}),
  ]), 0);
  const {spawn} = run(ct, 2000);
  assert.deepStrictEqual(spawn.map(s => [s.value, s.tag]), [[500, undefined], [700, "Downed"], [300, "Killed"]]);
});

test("condition ticks: yours out, on you in; setting turns them off", () => {
  const e = [
    ev({type: "condi", src: 1, dst: 20, skill: 200, value: 120, barrier: 0}),
    ev({type: "condi", src: 20, dst: 1, skill: 200, value: 80, barrier: 0}),
  ];
  let ct = CT.create();
  ct.ingest(batch(e), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn.map(s => [s.dir, s.kind, s.value, s.name]),
    [["out", "condi", 120, "Bleeding"], ["in", "condi", 80, "Bleeding"]]);
  ct = CT.create({condi: false});
  ct.ingest(batch(e), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn, []);
});

test("heals split into healing and barrier; self heals are incoming", () => {
  const ct = CT.create({merge: false});
  ct.ingest(batch([
    ev({type: "heal", src: 1, dst: 2, skill: 300, value: 1000, barrier: 400}),
    ev({type: "heal", src: 1, dst: 1, skill: 300, value: 500, barrier: 0}),
    ev({type: "heal", src: 2, dst: 1, skill: 300, value: 300, barrier: 300}),
    ev({type: "heal", src: 2, dst: 20, skill: 300, value: 999, barrier: 0}),
  ]), 0);
  const {spawn} = run(ct, 2000);
  const byDir = d => spawn.filter(s => s.dir === d).map(s => [s.kind, s.value, CT.text(s)]);
  assert.deepStrictEqual(byDir("out"), [["heal", 600, "+600"], ["barrier", 400, "+400"]]);
  assert.deepStrictEqual(byDir("in"), [["heal", 500, "+500"], ["barrier", 300, "+300"]]);
});

test("healing settings work per direction", () => {
  const e = [
    ev({type: "heal", src: 1, dst: 2, skill: 300, value: 100, barrier: 0}),
    ev({type: "heal", src: 2, dst: 1, skill: 300, value: 200, barrier: 0}),
  ];
  let ct = CT.create({healOut: false});
  ct.ingest(batch(e), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn.map(s => s.value), [200]);
  ct = CT.create({healIn: false});
  ct.ingest(batch(e), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn.map(s => s.value), [100]);
});

test("damage settings work per direction", () => {
  const e = [
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 10, result: "normal"}),
    ev({type: "strike", src: 20, dst: 1, skill: 100, value: 20, result: "normal"}),
  ];
  let ct = CT.create({outDamage: false});
  ct.ingest(batch(e), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn.map(s => s.value), [20]);
  ct = CT.create({inDamage: false});
  ct.ingest(batch(e), 0);
  assert.deepStrictEqual(run(ct, 1000).spawn.map(s => s.value), [10]);
});

test("repeats of a skill merge into one line, crits apart", () => {
  const ct = CT.create();
  const e = [];
  for (let i = 0; i < 5; i++) e.push(ev({t: 1000 + i, type: "strike", src: 1, dst: 20, skill: 100, value: 100, result: "normal"}));
  e.push(ev({t: 1006, type: "strike", src: 1, dst: 20, skill: 100, value: 300, result: "crit"}));
  ct.ingest(batch(e), 0);
  const {spawn, update} = run(ct, 2000);
  const all = spawn.map(s => Object.assign({}, s));
  for (const u of update) Object.assign(all.find(s => s.id === u.id), u);
  assert.deepStrictEqual(all.map(s => [s.kind, s.value, s.count]), [["hit", 500, 5], ["crit", 300, 1]]);
  assert.strictEqual(CT.text(all[0]), "500 x5");
});

test("a line still young takes in a repeat as an update", () => {
  const ct = CT.create();
  ct.ingest(batch([
    ev({t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 100, result: "normal"}),
    ev({t: 1200, type: "strike", src: 1, dst: 20, skill: 100, value: 50, result: "normal"}),
  ]), 0);
  const a = run(ct, 400);
  assert.strictEqual(a.spawn.length, 1);
  const b = run(ct, 1300, 410);
  assert.deepStrictEqual(b.spawn, []);
  assert.deepStrictEqual(b.update, [{id: a.spawn[0].id, value: 150, count: 2}]);
});

test("with merging off every hit is its own line, one gap apart", () => {
  const ct = CT.create({merge: false, gapMs: 100});
  const e = [];
  for (let i = 0; i < 3; i++) e.push(ev({t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 100, result: "normal"}));
  ct.ingest(batch(e), 0);
  const times = [];
  for (let now = 0; now <= 1500; now += 10) for (const s of ct.tick(now).spawn) times.push(now);
  assert.deepStrictEqual(times, [500, 600, 700]);
});

test("a lane that falls behind keeps only the newest lines", () => {
  const ct = CT.create({merge: false, gapMs: 1000});
  const e = [];
  for (let i = 0; i < 40; i++) e.push(ev({t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: i + 1, result: "normal"}));
  ct.ingest(batch(e), 0);
  const {spawn} = run(ct, 30000);
  assert.strictEqual(spawn.length, CT.QUEUE_MAX);
  assert.strictEqual(spawn[spawn.length - 1].value, 40);
});

test("numbers below the minimum are hidden, after merging", () => {
  const ct = CT.create({min: 250});
  const e = [];
  for (let i = 0; i < 3; i++) e.push(ev({t: 1000, type: "condi", src: 1, dst: 20, skill: 200, value: 100}));
  e.push(ev({t: 1000, type: "strike", src: 1, dst: 20, skill: 100, value: 200, result: "normal"}));
  e.push(ev({t: 1000, type: "strike", src: 20, dst: 1, skill: 100, value: 0, result: "block"}));
  ct.ingest(batch(e), 0);
  assert.deepStrictEqual(run(ct, 2000).spawn.map(s => [s.kind, s.value]), [["condi", 300], ["avoided", 0]]);
});

test("the above layout puts everything in one lane", () => {
  const ct = CT.create({layout: "above", merge: false});
  ct.ingest(batch([
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 1, result: "normal"}),
    ev({type: "strike", src: 20, dst: 1, skill: 100, value: 2, result: "normal"}),
  ]), 0);
  const {spawn} = run(ct, 2000);
  assert.deepStrictEqual(spawn.map(s => [s.lane, s.dir]), [["all", "out"], ["all", "in"]]);
});

test("no me in the batch, an empty batch or junk shows nothing", () => {
  const ct = CT.create();
  ct.ingest({events: [ev({type: "strike", src: 1, dst: 20, skill: 100, value: 1, result: "normal"})], agents: {1: {kind: "squad"}}}, 0);
  ct.ingest({events: []}, 0);
  ct.ingest(null, 0);
  ct.ingest({}, 0);
  assert.deepStrictEqual(run(ct, 1000).spawn, []);
  assert.strictEqual(ct.busy(), false);
});

test("changing the layout drops what was waiting", () => {
  const ct = CT.create();
  ct.ingest(batch([ev({type: "strike", src: 1, dst: 20, skill: 100, value: 1, result: "normal"})]), 0);
  assert.strictEqual(ct.busy(), true);
  ct.set({layout: "above"});
  assert.strictEqual(ct.busy(), false);
});

test("text and numbers", () => {
  assert.strictEqual(CT.num(1234567), "1,234,567");
  assert.strictEqual(CT.num(12), "12");
  assert.strictEqual(CT.text({kind: "hit", dir: "in", value: 1234, count: 1}), "-1,234");
  assert.strictEqual(CT.text({kind: "crit", dir: "out", value: 2140, count: 3}), "2,140 x3");
  assert.strictEqual(CT.text({kind: "avoided", word: "Block", count: 2}), "Block x2");
});

test("skill filters: only these, all but these, by name or ID, per kind of event", () => {
  const filters = {
    "in-damage": {mode: "only", skills: [{name: "big hit"}]},
    "out-damage": {mode: "hide", skills: [{id: 100}]},
    "heal-out": {mode: "only", skills: [{name: "Nothing Like It"}]},
  };
  const ct = CT.create({filters});
  ct.ingest(batch([
    ev({type: "strike", src: 20, dst: 1, skill: 400, value: 900, result: "normal"}),
    ev({type: "strike", src: 20, dst: 1, skill: 100, value: 50, result: "normal"}),
    ev({type: "strike", src: 1, dst: 20, skill: 100, value: 1234, result: "normal"}),
    ev({type: "condi", src: 1, dst: 20, skill: 200, value: 77}),
    ev({type: "heal", src: 1, dst: 2, skill: 300, value: 500}),
    ev({type: "heal", src: 2, dst: 1, skill: 300, value: 400}),
  ]), 0);
  const {spawn} = run(ct, 2000);
  assert.deepStrictEqual(spawn.map(s => [s.dir, s.kind, s.name]).sort(), [
    ["in", "heal", "Heal Burst"],
    ["in", "hit", "Big Hit"],
    ["out", "condi", "Bleeding"],
  ]);
});

test("a filter also hides blocks of a filtered skill, and pets follow the player's filter", () => {
  const ct = CT.create({filters: {"out-damage": {mode: "only", skills: [{name: "Sword Strike"}]}}});
  ct.ingest(batch([
    ev({type: "strike", src: 5, dst: 20, skill: 400, value: 10, result: "block"}),
    ev({type: "strike", src: 5, dst: 20, skill: 100, value: 10, result: "block"}),
  ]), 0);
  assert.deepStrictEqual(run(ct, 2000).spawn.map(s => [s.word, s.name]), [["Block", "Sword Strike"]]);
});

test("category sorts events by who they're for", () => {
  assert.strictEqual(CT.category({type: "strike", src: 1, dst: 20}, agents, 1, true), "out-damage");
  assert.strictEqual(CT.category({type: "strike", src: 5, dst: 20}, agents, 1, false), null);
  assert.strictEqual(CT.category({type: "condi", src: 20, dst: 1}, agents, 1, true), "in-damage");
  assert.strictEqual(CT.category({type: "heal", src: 1, dst: 1}, agents, 1, true), "heal-in");
  assert.strictEqual(CT.category({type: "heal", src: 5, dst: 2}, agents, 1, true), "heal-out");
  assert.strictEqual(CT.category({type: "heal", src: 2, dst: 20}, agents, 1, true), null);
  assert.strictEqual(CT.category({type: "buff", src: 1, dst: 20}, agents, 1, true), null);
});

test("entry reads a typed skill: digits are an ID, the rest a name", () => {
  assert.deepStrictEqual(CT.entry(" 10545 "), {id: 10545});
  assert.deepStrictEqual(CT.entry("Well of Suffering"), {name: "Well of Suffering"});
  assert.strictEqual(CT.entry("   "), null);
  assert.strictEqual(CT.entry("x".repeat(99)).name.length, CT.NAME_MAX);
});

test("cleanFilters fills every kind, drops junk and repeats, and caps the list", () => {
  const many = Array.from({length: 80}, (_, i) => ({id: i + 1}));
  const f = CT.cleanFilters({
    "in-damage": {mode: "only", skills: [{name: "Well"}, {name: "WELL"}, {id: 7}, {id: 7}, {id: -1}, null, {name: ""}]},
    "heal-in": {mode: "weird", skills: many},
  });
  assert.deepStrictEqual(Object.keys(f).sort(), [...CT.CATS].sort());
  assert.deepStrictEqual(f["in-damage"], {mode: "only", skills: [{name: "Well"}, {id: 7}], icon: true, name: true});
  assert.strictEqual(f["heal-in"].mode, "all");
  assert.strictEqual(f["heal-in"].skills.length, CT.FILTER_MAX);
  assert.deepStrictEqual(f["out-damage"], {mode: "all", skills: [], icon: true, name: true});
  assert.deepStrictEqual(CT.cleanFilters({"heal-out": {icon: false}})["heal-out"], {mode: "all", skills: [], icon: false, name: true});
});

test("passes: an empty 'only' list shows nothing; no filter shows everything", () => {
  assert.strictEqual(CT.passes(null, "in-damage", 1, "x"), true);
  assert.strictEqual(CT.passes({"in-damage": {mode: "only", skills: []}}, "in-damage", 1, "x"), false);
  assert.strictEqual(CT.passes({"in-damage": {mode: "hide", skills: [{name: "x"}]}}, "in-damage", 1, ""), true);
});

test("lineCat puts a line back under its kind of event", () => {
  assert.strictEqual(CT.lineCat({dir: "in", kind: "crit"}), "in-damage");
  assert.strictEqual(CT.lineCat({dir: "out", kind: "condi"}), "out-damage");
  assert.strictEqual(CT.lineCat({dir: "out", kind: "avoided"}), "out-damage");
  assert.strictEqual(CT.lineCat({dir: "in", kind: "barrier"}), "heal-in");
  assert.strictEqual(CT.lineCat({dir: "out", kind: "heal"}), "heal-out");
});
