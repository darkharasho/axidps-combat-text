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
    avoided: true, merge: true, min: 0, layout: "sides", gapMs: 170, filters: null,
  };

  // The four kinds of event a skill filter can apply to, and the option that switches each off.
  const CATS = ["in-damage", "out-damage", "heal-in", "heal-out"];
  const OPT = {"in-damage": "inDamage", "out-damage": "outDamage", "heal-in": "healIn", "heal-out": "healOut"};
  const MODES = ["all", "only", "hide"];
  // Per kind of event: skills at most, and characters per name.
  const FILTER_MAX = 30, NAME_MAX = 60;

  // Which kind of event `ev` is for the player `me`, or null when it isn't theirs. Conditions and
  // blocked strikes count as damage. With `pets`, the player's pets and minions count as them.
  function category(ev, agents, me, pets) {
    if (!ev || !me) return null;
    const mine = id => id === me || (pets && id !== 0 && agents && agents[id] && agents[id].master === me);
    if (ev.type === "strike" || ev.type === "condi") {
      if (mine(ev.src) && ev.dst !== me) return "out-damage";
      if (ev.dst === me && !mine(ev.src)) return "in-damage";
      return null;
    }
    if (ev.type === "heal") {
      if (ev.dst === me) return "heal-in";
      if (mine(ev.src)) return "heal-out";
    }
    return null;
  }

  // A skill typed by the player: a number is a skill ID, anything else a name. null if empty.
  function entry(text) {
    const t = String(text == null ? "" : text).trim().slice(0, NAME_MAX);
    if (!t) return null;
    return /^\d{1,9}$/.test(t) ? {id: Number(t)} : {name: t};
  }

  const sameEntry = (a, b) => a.id != null ? a.id === b.id : b.id == null && a.name.toLowerCase() === b.name.toLowerCase();

  // Stored filters made safe: every kind present, a known mode, at most FILTER_MAX skills
  // (no repeats), each an ID or a name, and whether its lines show the skill's icon and name.
  function cleanFilters(raw) {
    const out = {};
    for (const c of CATS) {
      const f = raw && typeof raw === "object" && raw[c] && typeof raw[c] === "object" ? raw[c] : {};
      const skills = [];
      for (const s of Array.isArray(f.skills) ? f.skills : []) {
        if (skills.length >= FILTER_MAX) break;
        const e = s && Number.isInteger(s.id) && s.id > 0 ? {id: s.id}
          : s && typeof s.name === "string" ? entry(s.name) : null;
        if (e && !skills.some(k => sameEntry(k, e))) skills.push(e);
      }
      out[c] = {mode: MODES.includes(f.mode) ? f.mode : "all", skills, icon: f.icon !== false, name: f.name !== false};
    }
    return out;
  }

  // The kind of event a line (from `tick`) belongs to.
  function lineCat(s) {
    return s.kind === "heal" || s.kind === "barrier" ? "heal-" + s.dir : s.dir + "-damage";
  }

  // Whether a skill's events of kind `cat` show under `filters` (cleaned or raw; null shows all).
  function passes(filters, cat, skill, name) {
    const f = filters && filters[cat];
    if (!f || f.mode === "all" || !Array.isArray(f.skills)) return true;
    const n = String(name || "").toLowerCase();
    const hit = f.skills.some(s => s && (s.id != null ? s.id === skill : n !== "" && String(s.name).toLowerCase() === n));
    return f.mode === "only" ? hit : !hit;
  }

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
      const cat = category(ev, agents, me, o.pets);
      if (!cat || !o[OPT[cat]]) return null;
      const dir = cat === "out-damage" || cat === "heal-out" ? "out" : "in";
      const skillName = (skills && skills[ev.skill]) || "";
      if (!passes(o.filters, cat, ev.skill, skillName)) return null;
      const line = (kind, value) => ({dir, kind, value, skill: ev.skill, name: skillName});
      const t = ev.type;
      if (t === "strike") {
        const r = ev.result;
        if (AVOIDED[r]) {
          if (!o.avoided) return null;
          return Object.assign(line("avoided", 0), {word: AVOIDED[r]});
        }
        if (r !== "normal" && r !== "crit" && r !== "glance" && r !== "kill" && r !== "down") return null;
        if (!(ev.value > 0)) return null;
        const l = line(r === "crit" ? "crit" : "hit", ev.value);
        if (r === "kill") l.tag = "Killed";
        if (r === "down") l.tag = "Downed";
        return l;
      }
      if (t === "condi") {
        if (!o.condi || !(ev.value > 0)) return null;
        return line("condi", ev.value);
      }
      // A heal.
      const barrier = Math.max(0, ev.barrier || 0), heal = Math.max(0, (ev.value || 0) - barrier);
      const out = [];
      if (heal > 0) out.push(line("heal", heal));
      if (barrier > 0) out.push(line("barrier", barrier));
      return out.length ? out : null;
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
      if (o.filters) o.filters = cleanFilters(o.filters);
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

  const api = {create, num, text, category, lineCat, entry, cleanFilters, passes, CATS, FILTER_MAX, NAME_MAX, SPREAD_MS, LIVE_MS, QUEUE_MAX};
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.combatText = api;
})(this);
