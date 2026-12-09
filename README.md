# Combat Text

An [AxiDPS](https://github.com/darkharasho/axidps) plugin that scrolls your combat numbers up
beside your character: the damage you deal and take, condition ticks, the healing and barrier you
give and get, and the hits that were blocked, evaded or missed.

## What it shows

One pop-up over the game, **Combat Text**. Clicks pass straight through it, and it has no
background, so only the numbers show.

- **Sides** layout (the default): what you take scrolls up on the left of your character, what
  you deal on the right.
- **Above** layout: everything in one column over your character.

| Colour | Line |
| --- | --- |
| White | Your strikes, and your pets' and minions'. |
| Gold, bigger | Your critical hits. |
| Violet | Your condition damage. |
| Red | Damage you take (orange for conditions). |
| Green | Healing, given or received (`+`). |
| Light blue | Barrier, given or received (`+`). |
| Grey | Block, Evade, Miss, Invulnerable or Interrupted. |

Each line shows the skill's icon beside the number and its name after it. Condition ticks use
AxiDPS's own condition icons. A hit that downs or kills its target says
**Downed** or **Killed**. When **Merge repeat hits** is on, quick repeats of one skill join into a
single line, like `2,140 x3`, so a burst of hits stays readable.

### Settings

On the plugin's page in the hub:

- **Damage you deal**, **Damage you take**, **Healing you give**, **Healing you get**,
  **Condition damage**: what to show.
- **Your pets and minions**: count their hits as yours.
- **Blocks, evades and misses**: show strikes that did no damage.
- **Skill names**: the skill's name beside each number.
- **Icons**: **Skills and conditions** (the default), **Conditions** (condition ticks only, with
  AxiDPS's own icons) or **None**.
- **Merge repeat hits**: join quick repeats of one skill into one line.
- **Hide numbers below**: skip small numbers (after merging).
- **Layout**: **Sides** or **Above**.
- **Height**: **Higher**, **Middle** or **Lower** on the screen.
- **Text size (%)**: on top of AxiDPS's own text size.
- **Scroll speed**: **Slow**, **Normal** or **Fast**.

To turn it off, switch the plugin off in the hub, or switch off its pop-up on the window's page.

### Limitations

- **Beside you, not over enemies.** The combat feed carries no positions, so the numbers scroll
  beside your character rather than over whoever you hit.
- **About half a second behind.** AxiDPS hands the feed to plugins about twice a second. The
  plugin spreads each batch over the half second it happened in, so numbers scroll smoothly, but
  they show a moment after the game's own.
- **Busy fights.** Each side shows a new line at most every fraction of a second, so lines never
  overlap. In a big fight, lines waiting their turn merge (when merging is on), and if a side falls
  far behind, the oldest waiting lines are skipped.

## Why it needs `combat` and `game`

- `combat` (shown as "Reads combat events involving your squad (hits, heals, boons, casts)"): the
  hits, condition ticks and heals that involve you, which are the numbers it shows. It never
  includes positions.
- `game` (basic): your screen size, so the text sits centred at the chosen height.

## Network

With **Icons** on **Skills and conditions**, the plugin looks up skill icons in the public GW2 API
(`api.guildwars2.com/v2/skills`, no API key) and loads them from `render.guildwars2.com`. Each skill
is looked up once a session; the request carries only skill ids. **Conditions** and **None** make no
requests. Condition icons ship with AxiDPS (1.1.5 and later).

The plugin stores nothing but its settings.

## License

MIT.
