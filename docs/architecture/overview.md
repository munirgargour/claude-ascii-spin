# Architecture: ascii-spin

Mapped 2026-12-03 from commit `a90e1b0` (atlas-audit, architecture mode). Every
claim cites file:line in `hooks/` unless it says otherwise.

## What it is

A Claude Code plugin (`.claude-plugin/plugin.json`, name `ascii-spin` 0.1.0)
that draws a rotating, shaded 3D ASCII shape in the band above the prompt while
Claude works. `/spin` picks the shape. The plugin loads one hooks module:
`hooks/hooks.json` -> `register.tsx`.

## Modules

| File | Lines | Role |
|---|---|---|
| `register.tsx` | 137 | Engine glue: event handlers, `/spin` command, timer, band rendering, saved settings |
| `shapes.ts` | 446 | Geometry and renderer: builds point samples per shape, projects and shades them into text rows |
| `ppk-mask.ts` | 108 | Data only: run-length outline grid for the handgun (`PPK_PARTS`, line 5) |
| `palettes.ts` | 43 | 20 colour gradients (`PALETTES`, line 5), `randomPalette` (28), `gradientColor` (35) |
| `types/index.d.ts` | 7 | `Frame = string[]`; declares the plugin's state slot `'ascii-spin': { frame }` |
| `tests/spin.test.tsx` | 137 | 10 tests (see Tests below) |

Dependencies point one way; there are no cycles:

```mermaid
graph TD
  HJ["hooks.json:1 modules"] --> REG["register.tsx:61 register"]
  REG -->|"gradientColor, randomPalette (register.tsx:4)"| PAL["palettes.ts"]
  REG -->|"renderTiled, randomShape, SHAPES, ROWS, MIN_ROWS, COLS (register.tsx:5)"| SH["shapes.ts"]
  SH -->|"PPK_PARTS (shapes.ts:1)"| PPK["ppk-mask.ts:5"]
  T["tests/spin.test.tsx"] --> REG
  T --> SH
  T --> PAL
```

## Runtime flow (register.tsx)

```mermaid
graph TD
  SS["session.start register.tsx:62"] --> LOAD["load saved shape + seconds register.tsx:63-66"]
  LOAD --> CMD["register /spin register.tsx:67"]
  CMD --> CLR["stop: clear frozen frame register.tsx:72"]

  TS["turn.start, main agent only register.tsx:105-109"] --> START["start register.tsx:32"]
  START --> TICK["clock.every 100 ms register.tsx:38"]
  TICK -->|"random mode: new shape every N s register.tsx:40"| TICK
  TICK --> UPD["update frame atom = renderTiled(...) register.tsx:44"]
  UPD --> ATOM["frame atom, plugin state register.tsx:9"]

  UR["ui.render AbovePrompt register.tsx:118"] --> FIT["learn fit rows / cols from band register.tsx:119-121"]
  FIT --> READ["read frame atom register.tsx:122"]
  ATOM --> READ
  READ -->|"empty, survey open, too short, or too tall register.tsx:124"| PASS["next(e): leave band to others register.tsx:125"]
  READ --> DRAW["Box of Text rows, gradient per row register.tsx:128-135"]

  TC["turn.complete, main agent only register.tsx:113-114"] --> STOP["stop: cancel timer, empty frame register.tsx:55-59"]

  SPIN["command.run /spin register.tsx:76"] --> PARSE["parse shape | random [secs] | off register.tsx:77-92"]
  PARSE --> SAVE["store.set shape / every register.tsx:89, 94"]
  SAVE --> PREV["3 s preview: start, then clock.after stop register.tsx:98-100"]
```

Key facts:

- **Draw size is learned from the band.** `ui.render` stores the band's rows
  and columns (`fit`, `fitCols`, register.tsx:119-121); the next tick renders at
  that size (register.tsx:44). The first frame of a turn uses the previous size.
- **Settings persist** through `$.store` keys `shape` and `every`
  (register.tsx:11-12), validated on load (register.tsx:64-66) and on
  `/spin` (register.tsx:85, 90).
- **Subagent turns are ignored** (`e.agentId === undefined`, register.tsx:106, 114).
- **Module state is in-file `let`s** (register.tsx:19-30); a reload resets it
  and `session.start` clears any frame left over (register.tsx:72).

## Render pipeline (shapes.ts)

```mermaid
graph TD
  RT["renderTiled shapes.ts:443"] -->|"tile count: 1 for knife, else up to MAX_TILES=3 shapes.ts:439-444"| RF["renderFrame shapes.ts:409"]
  RF --> SM["samples(name), cached shapes.ts:371"]
  SM --> B["BUILDERS table shapes.ts:358"]
  RF --> RE["reach(name), cached scale bound shapes.ts:391"]
  RF --> ROT["rotate x, y, z shapes.ts:377"]
  RF --> ZB["z-buffer + luminance -> SHADES chars shapes.ts:420-434"]

  B --> TOR["donut = torus shapes.ts:31"]
  B --> GLO["globe shapes.ts:45"]
  B --> POLY["cube 83 / pyramid 94 / diamond 99 -> poly shapes.ts:59"]
  B --> EXT["star 277 / knife 171 -> extrude shapes.ts:120"]
  B --> HG["handgun shapes.ts:263 -> tiltZ 184 -> extrudeParts 194"]
  HG --> PPK["PPK_PARTS ppk-mask.ts:5"]
  B --> PAR["knot / spring -> tube 316; klein -> surface 300; all via unit 290 shapes.ts:336-356"]
```

- A shape is a list of samples: point, normal, tint, and an optional
  two-sided flag (shapes.ts:7). Samples are built once per shape and cached
  (shapes.ts:370-375).
- `knife` and `handgun` turn only about Y (`Y_ONLY`, shapes.ts:368), so
  `reach` measures their real extent and the knife can fill the full width
  (shapes.ts:398-404). Other shapes use the radius-1 sphere bound.
- Terminal cells are about twice as tall as wide, so X scale is 2x Y scale
  (shapes.ts:416-417).
- `renderTiled` repeats a frame side by side when the band is wide; the knife
  never tiles (shapes.ts:439-445).

## Duplication check

- **`extrude` (shapes.ts:120) vs `extrudeParts` (shapes.ts:194): not a copy.**
  Both emit front/back faces and side walls, but `extrude` fills a polygon
  outline (shapes.ts:144-146) while `extrudeParts` expands a run-length grid
  with a chamfer distance field for rounded parts (shapes.ts:195-220). Normals
  and side walls are computed differently (shapes.ts:151-164 vs 248-256). Only
  the centre-and-scale step is shared in spirit (shapes.ts:123-130 vs
  236-240). Merging them is not worth it: `extrudeParts` has one caller
  (handgun) and needs per-part rounding that `extrude` does not have.
- No duplication across modules: each concern (glue, geometry, palette, mask
  data) lives in one file.

## Tests (tests/spin.test.tsx)

Covered: every shape renders a full, changing frame (6); smaller slot gives a
smaller frame (17); `/spin` rejects unknown shapes and stores known ones (24);
band is left to the engine while idle (61); palettes are 20 valid hex
gradients (84); `gradientColor` blending and looping (94); Y-only turning for
handgun/knife (104); knife fills full width (111); tiling cap of 3, knife once
(122); `randomShape` avoids the given shape (131).

Not covered by a named test: `/spin random <seconds>` validation
(register.tsx:84-89), the 3 s preview timer (register.tsx:98-100), and the
subagent-turn filter (register.tsx:106, 114).

## Notes for changes

- Add a shape: write a builder returning `Sample[]` and add it to `BUILDERS`
  (shapes.ts:358). `SHAPES`, `/spin` validation and the test at line 6 pick it
  up automatically.
- `.gitignore` is deny-by-default and does not allowlist `package.json`; add
  `!package.json` before adding one, or git will silently ignore it.
