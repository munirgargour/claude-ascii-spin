# ascii-spin

A Claude Code mod that spins a shaded 3D ASCII shape above the prompt while Claude is working, then gets out of the way when the turn ends. Each time it appears it picks one of 20 color gradients at random, and the gradient scrolls down the shape as it turns.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install ascii-spin --marketplace munirgargour/claude-ascii-spin
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```
claude plugin install ascii-spin --marketplace munirgargour/claude-ascii-spin
```

## Use

| Command | What it does |
| --- | --- |
| `/spin` | Shows the current shape, the choices, and how big it is drawing |
| `/spin <shape>` | Switches shape and plays a 3-second preview |
| `/spin random [seconds]` | Switches to a different random shape every so many seconds while Claude works (default 10, from 1 to 3600) |
| `/spin random base [seconds]` / `/spin random guns [seconds]` | The same, picking only from the base shapes or only from the gun models |
| `/spin game` | Opens a first-person firing range in a focused pane that docks as wide as the dock allows (half the window requested). The camera is fixed: the crosshair follows the mouse, a 3D model of a random loaded gun sits at the bottom right and turns to point where you aim, and a click shoots (hold for automatic weapons). Three red-and-white bullseye targets, drawn as flat ASCII art (rings of `o`, `O` and `0`) at one of 4 distances (nearer ones bigger), swing left and right and up and down among the crates; the `@` center counts as BULL. `g` throws a grenade in an arc to the spot under the cursor (keys work after a first click); thrown at a target it leads it and bursts on it, and the 3D fireball kills every target within 3 m. Ammo and grenades are infinite. Esc closes it. A terminal cannot lock or hide the pointer, so it stays visible. It does not change the spinner shape |
| `/spin underlay on` / `off` | In the fullscreen layout, draws the shape across the whole window, behind the conversation, instead of in the band above the prompt (see Size) |
| `/spin off` | Turns it off |

Base shapes: `donut`, `cube`, `globe`, `pyramid`, `diamond`, `star`, `knot` (trefoil), `spring`, `klein` (Klein bottle), `knife`, `handgun`.

Guns: `ak47`, `awp`, `deagle`, `m249`, `m4a1s`, `mp5sd`, one for each `.glb` file in `models/guns/` (the file name is the shape name). They spin only about the vertical axis. A gun shorter than 0.5 m is held like the handgun, muzzle tipped up 40 degrees, while a longer one lies level like the knife and is drawn once across the band. To add a gun, drop an uncompressed `.glb` (no Draco or meshopt compression) into `models/guns/` and start a new session. A file the mod cannot read is skipped, with a log line saying why.

Every long gun (`ak47`, `awp`, `m249`, `m4a1s`, `mp5sd`) fires a 3-round burst every 2 seconds as it spins, one round each 0.2 s: each round kicks it back with the muzzle rising and shows a muzzle flash and a short tracer streak from the barrel, the same look as a shot in `/spin game`. Pistols (the handgun and `deagle`) do not fire. The flash and tracer take the band's gradient color like the rest of the frame.

Your choice, including random mode, its interval and the underlay setting, is remembered across sessions.

## Size

The shape fills the space above the prompt, up to 48 rows, and shrinks to fit a short or narrow terminal (it hides below 6 rows). In Claude Code's fullscreen layout that space is capped at half the terminal, so for the biggest shape start Claude Code in the normal layout:

```
CLAUDE_CODE_NO_FLICKER=0 claude
```

`/spin` reports the size it is drawing at and which limit applies.

When the band is wider than a shape needs, the shape repeats side by side to fill it, up to 3 copies. The knife is the exception: it is long and level, so it stretches across the width alone.

While it spins, the spinner takes the whole band, so other mods' bands (atlas, ponytail) are hidden until the turn ends.

The normal layout lets the shape grow taller, but when it disappears at the end of a turn the terminal cannot scroll back, so the prompt is left near the top with empty space below it. For a big shape with the prompt kept at the bottom, stay in fullscreen and use `/spin underlay on`. The shape then fills the window less the band rows, behind the conversation. Text always draws on top, so the shape shows only through blank space, and the band above the prompt stays free for other mods. The underlay only exists in fullscreen; in the normal layout the shape stays in the band.

## How it works

Every shape is a cloud of surface points with normals. Each frame rotates them, projects them with a depth buffer, and picks a character from `.,-~:;=!*#$@` by how much each point faces the light. Tubes (knot, spring) are wrapped around a curve, and the Klein bottle comes from a formula and is lit from both faces, since it has no single outside. Gun models are read from their `.glb` triangles, every node transform applied, and about 250k points are spread over each surface by area. Flat outlines (star, knife) are given thickness with side walls; the handgun is traced from a photo's silhouette, and each of its parts gets its own width and rounded edges.

- `hooks/register.tsx`: the turn hooks, the `/spin` command, the band above the prompt and the fullscreen underlay
- `hooks/range.tsx`: the first-person firing range (`/spin game`), a surface module shown in a pane
- `hooks/shapes.ts`: the shapes and the renderer
- `hooks/palettes.ts`: the 20 gradients
- `hooks/ppk-mask.ts`: the traced handgun silhouette
- `models/guns/`: the gun models (`.glb`), loaded at session start

## Develop

```
claude plugin validate .
claude plugin test .
claude --plugin-dir .
```

## Credits

The handgun silhouette is traced from "Walther PPK-L noBG.png" on Wikimedia Commons, a cut-out of Michael Sullivan's photo "Walther PPK-L.jpg", which is marked public domain there.

The gun models in `models/guns/` are by blazitt on Sketchfab, used under Creative Commons Attribution 4.0; see `models/guns/CREDITS.md` for each model's title and link.

## License

MIT
