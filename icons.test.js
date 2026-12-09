const test = require("node:test");
const assert = require("node:assert");
const I = require("./icons.js");

// A lookup with a hand-run timer and a fake API that answers with `table` (id -> icon URL).
function setup(table, fail = false) {
  const urls = [], heard = [], timers = [];
  const fetchJson = url => {
    urls.push(url);
    if (fail) return Promise.reject(new Error("offline"));
    const ids = url.slice(I.API.length).split(",").map(Number);
    return Promise.resolve(ids.filter(id => table[id]).map(id => ({id, name: "x", icon: table[id]})));
  };
  const L = I.create(fetchJson, (id, url) => heard.push([id, url]), {setTimeout: (f, ms) => { timers.push({f, ms}); return timers.length; }});
  const fire = async () => { const t = timers.splice(0); t.forEach(x => x.f()); await new Promise(r => setImmediate(r)); };
  return {L, urls, heard, fire, timers};
}

const R = "https://render.guildwars2.com/file/";

test("ids asked for together go out as one request, and icons come back", async () => {
  const s = setup({9137: R + "a.png", 9104: R + "b.png"});
  assert.strictEqual(s.L.get(9137), undefined);
  assert.strictEqual(s.L.get(9104), undefined);
  assert.strictEqual(s.L.get(9137), undefined);
  await s.fire();
  assert.deepStrictEqual(s.urls, [I.API + "9137,9104"]);
  assert.deepStrictEqual(s.heard, [[9137, R + "a.png"], [9104, R + "b.png"]]);
  assert.strictEqual(s.L.get(9137), R + "a.png");
});

test("an id the API doesn't know is remembered as none and not asked again", async () => {
  const s = setup({});
  s.L.get(55);
  await s.fire();
  assert.strictEqual(s.L.get(55), "");
  await s.fire();
  assert.strictEqual(s.urls.length, 1);
  assert.deepStrictEqual(s.heard, []);
});

test("no id, zero or junk needs no request", () => {
  const s = setup({});
  assert.strictEqual(s.L.get(0), "");
  assert.strictEqual(s.L.get(undefined), "");
  assert.strictEqual(s.timers.length, 0);
});

test("icons from anywhere but the render service are ignored", async () => {
  const s = setup({1: "https://evil.example/x.png"});
  s.L.get(1);
  await s.fire();
  assert.strictEqual(s.L.get(1), "");
});

test("more than 200 ids split into requests of 200", async () => {
  const s = setup({});
  for (let i = 1; i <= 450; i++) s.L.get(i);
  await s.fire();
  assert.deepStrictEqual(s.urls.map(u => u.slice(I.API.length).split(",").length), [200, 200, 50]);
});

test("a failed request is retried a minute later, not on every hit", async () => {
  const s = setup({}, true);
  s.L.get(7);
  await s.fire();                       // the request fails, a retry timer is set
  assert.strictEqual(s.urls.length, 1);
  assert.deepStrictEqual(s.timers.map(t => t.ms), [60000]);
  assert.strictEqual(s.L.get(7), undefined);
  assert.strictEqual(s.timers.length, 1);  // still waiting: not asked again yet
  await s.fire();                       // the minute passes
  s.L.get(7);
  await s.fire();
  assert.strictEqual(s.urls.length, 2);
});
