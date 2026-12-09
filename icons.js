// Combat Text: skill icon lookup (pure, tested with node). Loaded in a page it sets `combatIcons`;
// under node it is the export.
//
// Skill icons come from the public GW2 API (/v2/skills, no key needed). Ids asked for within
// `waitMs` of each other go out as one request of up to 200 ids. Every id is asked for once a
// session: one the API doesn't know (pet and trait procs, some arcdps-only ids) is remembered as "".
(function (root) {
  "use strict";

  const API = "https://api.guildwars2.com/v2/skills?ids=";
  const PER_REQUEST = 200;
  const RETRY_MS = 60000;

  // `fetchJson(url)` resolves to the parsed body or rejects; `onIcon(id, url)` hears each icon found.
  function create(fetchJson, onIcon, opts) {
    const o = Object.assign({waitMs: 150, setTimeout: (f, ms) => setTimeout(f, ms)}, opts || {});
    const known = new Map();       // id -> url, or "" for none
    const asked = new Set();       // ids sent or waiting to be sent
    let wanted = [], timer = null;

    // The icon's URL, "" for none, or undefined while it isn't known yet (it is then asked for).
    function get(id) {
      id = Number(id);
      if (!(id > 0)) return "";
      if (known.has(id)) return known.get(id);
      if (!asked.has(id)) {
        asked.add(id);
        wanted.push(id);
        if (!timer) timer = o.setTimeout(flush, o.waitMs) || 1;
      }
      return undefined;
    }

    function flush() {
      timer = null;
      const ids = wanted;
      wanted = [];
      for (let i = 0; i < ids.length; i += PER_REQUEST) ask(ids.slice(i, i + PER_REQUEST));
    }

    function ask(ids) {
      const done = list => {
        const got = new Map();
        if (Array.isArray(list)) for (const s of list) {
          if (s && typeof s.id === "number" && typeof s.icon === "string" && /^https:\/\/render\.guildwars2\.com\//.test(s.icon))
            got.set(s.id, s.icon);
        }
        for (const id of ids) {
          const url = got.get(id) || "";
          known.set(id, url);
          if (url) onIcon(id, url);
        }
      };
      let p;
      try { p = fetchJson(API + ids.join(",")); } catch (e) { p = Promise.reject(e); }
      // A failed request (offline, API down) leaves the ids unknown; they're asked for again a
      // minute later, not on every hit.
      Promise.resolve(p).then(done, () => {
        o.setTimeout(() => { for (const id of ids) asked.delete(id); }, RETRY_MS);
      });
    }

    return {get, flush};
  }

  const api = {create, API, PER_REQUEST};
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.combatIcons = api;
})(this);
