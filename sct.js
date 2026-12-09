// Combat Text: turns the combat feed into lines of scrolling combat text (pure, tested with node).
// Loaded in a page it sets `combatText`; under node it is the export.
//
// The feed comes in batches about twice a second. A batch's events are spread back out over the
// half second they happened in, so the text flows instead of arriving in bursts. Each lane spawns
// one line at a time, at most one per `gapMs`, so lines never overlap; lines waiting for their turn
// merge with a waiting line of the same skill (when merging is on), and a lane that falls too far
// behind drops its oldest waiting lines.
(function (root) {
  "use strict";

  // A batch's last event shows this long after the batch arrives; earlier ones before it, in step.
  const SPREAD_MS = 500;
  // A line this young still takes in repeats of its skill instead of a new line spawning.
  const LIVE_MS = 350;
  // Lines waiting per lane before the oldest are dropped.
  const QUEUE_MAX = 16;

  const AVOIDED = {block: "Block", evade: "Evade", miss: "Miss", absorb: "Invulnerable", interrupt: "Interrupted"};

  const DEFAULTS = {
    outDamage: true, inDamage: true, healOut: true, healIn: true, condi: true, pets: true,
    avoided: true, merge: true, min: 0, layout: "sides", gapMs: 170,
  };

  function create(opts) {
    let o = Object.assign({}, DEFAULTS, opts || {});
    let pending = [];           // {at, line} not yet due, oldest first
    let lanes = {};             // lane -> {queue: [line], next: ms, live: Map key -> {line, at}}
    let ids = 0;

    function lane(name) {
      return lanes[name] || (lanes[name] = {queue: [], next: 0, live: new Map()});
    }
    // "sides" keeps incoming on the left and outgoing on the right; "above" is one lane.
    const laneOf = dir => o.layout === "above" ? "all" : dir;

    // One event as a line, or null. `me` is the player's agent id.
    function classify(ev, agents, skills, me) {
      const mine = id => id === me || (o.pets && id !== 0 && agents[id] && agents[id].master === me);
      const name = id => (skills && skills[id]) || "";
      const t = ev.type;
      if (t === "strike") {
        const r = ev.result;
        let dir;
        if (mine(ev.src) && ev.dst !== me) dir = "out";
        else if (ev.dst === me && !mine(ev.src)) dir = "in";
        else return null;
        if (dir === "out" ? !o.outDamage : !o.inDamage) return null;
        if (AVOIDED[r]) {
          if (!o.avoided) return null;
          return {dir, kind: "avoided", value: 0, word: AVOIDED[r], skill: ev.skill, name: name(ev.skill)};
        }
        if (r !== "normal" && r !== "crit" && r !== "glance" && r !== "kill" && r !== "down") return null;
        if (!(ev.value > 0)) return null;
        const line = {dir, kind: r === "crit" ? "crit" : "hit", value: ev.value, skill: ev.skill, name: name(ev.skill)};
        if (r === "kill") line.tag = "Killed";
        if (r === "down") line.tag = "Downed";
        return line;
      }
      if (t === "condi") {
        if (!o.condi || !(ev.value > 0)) return null;
        let dir;
        if (mine(ev.src) && ev.dst !== me) dir = "out";
        else if (ev.dst === me && !mine(ev.src)) dir = "in";
        else return null;
        if (dir === "out" ? !o.outDamage : !o.inDamage) return null;
        return {dir, kind: "condi", value: ev.value, skill: ev.skill, name: name(ev.skill)};
      }
      if (t === "heal") {
        let dir;
        if (ev.dst === me) dir = "in";
        else if (mine(ev.src)) dir = "out";
        else return null;
        if (dir === "out" ? !o.healOut : !o.healIn) return null;
        const barrier = Math.max(0, ev.barrier || 0), heal = Math.max(0, (ev.value || 0) - barrier);
        const out = [];
        if (heal > 0) out.push({dir, kind: "heal", value: heal, skill: ev.skill, name: name(ev.skill)});
        if (barrier > 0) out.push({dir, kind: "barrier", value: barrier, skill: ev.skill, name: name(ev.skill)});
        return out.length ? out : null;
      }
      return null;
    }

    // A batch of the combat feed, arriving at `now` (page ms).
    function ingest(batch, now) {
      if (!batch || !Array.isArray(batch.events) || !batch.events.length) return;
      const agents = batch.agents || {};
      let me = 0;
      for (const id in agents) if (agents[id] && agents[id].me) { me = Number(id); break; }
      if (!me) return;
      let last = -Infinity;
      for (const ev of batch.events) if (typeof ev.t === "number" && ev.t > last) last = ev.t;
      for (const ev of batch.events) {
        let lines = classify(ev, agents, batch.skills, me);
        if (!lines) continue;
        if (!Array.isArray(lines)) lines = [lines];
        const delay = typeof ev.t === "number" ? Math.min(SPREAD_MS, Math.max(0, ev.t - last + SPREAD_MS)) : SPREAD_MS;
        for (const line of lines) {
          line.lane = laneOf(line.dir);
          line.key = line.lane + "|" + line.dir + "|" + line.kind + "|" + line.skill + "|" + (line.word || "");
          line.count = 1;
          pending.push({at: now + delay, line});
        }
      }
      pending.sort((a, b) => a.at - b.at);
    }

    // What changes at `now`: lines to spawn ({id, lane, dir, kind, value, count, name, skill, word, tag})
    // and lines already showing that took in a repeat ({id, value, count}).
    function tick(now) {
      const spawn = [], update = [];
      let n = 0;
      while (n < pending.length && pending[n].at <= now) n++;
      const due = pending.splice(0, n);
      for (const {line} of due) {
        const L = lane(line.lane);
        if (o.merge && !line.tag) {
          const live = L.live.get(line.key);
          if (live && now - live.at < LIVE_MS) {
            live.line.value += line.value; live.line.count += line.count;
            update.push({id: live.line.id, value: live.line.value, count: live.line.count});
            continue;
          }
          const q = L.queue.find(w => w.key === line.key && !w.tag);
          if (q) { q.value += line.value; q.count += line.count; continue; }
        }
        L.queue.push(line);
        if (L.queue.length > QUEUE_MAX) L.queue.splice(0, L.queue.length - QUEUE_MAX);
      }
      for (const name in lanes) {
        const L = lanes[name];
        for (const [k, v] of L.live) if (now - v.at >= LIVE_MS) L.live.delete(k);
        while (L.queue.length && now >= L.next) {
          const line = L.queue.shift();
          if (line.kind !== "avoided" && line.value < o.min) continue;
          line.id = ++ids;
          L.next = now + o.gapMs;
          L.live.set(line.key, {line, at: now});
          const s = {id: line.id, lane: line.lane, dir: line.dir, kind: line.kind, value: line.value,
            count: line.count, name: line.name, skill: line.skill};
          if (line.word) s.word = line.word;
          if (line.tag) s.tag = line.tag;
          spawn.push(s);
        }
      }
      return {spawn, update};
    }

    // Whether anything is still waiting to show.
    function busy() {
      if (pending.length) return true;
      for (const name in lanes) if (lanes[name].queue.length) return true;
      return false;
    }

    function set(next) {
      const layout = o.layout;
      o = Object.assign({}, DEFAULTS, next || {});
      if (o.layout !== layout) reset();
    }

    function reset() { pending = []; lanes = {}; }

    return {ingest, tick, busy, set, reset};
  }

  // 12345 -> "12,345".
  function num(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  // The text of a line: "-1,234", "+800", "2,140 x3", "Block".
  function text(s) {
    if (s.kind === "avoided") return s.word + (s.count > 1 ? " x" + s.count : "");
    const sign = s.kind === "heal" || s.kind === "barrier" ? "+" : s.dir === "in" ? "-" : "";
    return sign + num(s.value) + (s.count > 1 ? " x" + s.count : "");
  }

  const api = {create, num, text, SPREAD_MS, LIVE_MS, QUEUE_MAX};
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.combatText = api;
})(this);
