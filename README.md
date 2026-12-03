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
| `/spin off` | Turns it off |

Shapes: `donut`, `cube`, `globe`, `pyramid`, `diamond`, `star`, `knot` (trefoil), `spring`, `klein` (Klein bottle), `knife`, `handgun`.

Your choice, including random mode and its interval, is remembered across sessions.

## Size

The shape fills the space above the prompt, up to 48 rows, and shrinks to fit a short or narrow terminal (it hides below 6 rows). In Claude Code's fullscreen layout that space is capped at half the terminal, so for the biggest shape start Claude Code in the normal layout:

```
CLAUDE_CODE_NO_FLICKER=0 claude
```

`/spin` reports the size it is drawing at and which limit applies.

When the band is wider than a shape needs, the shape repeats side by side to fill it, up to 3 copies. The knife is the exception: it is long and level, so it stretches across the width alone.

While it spins, the spinner takes the whole band, so other mods' bands (atlas, ponytail) are hidden until the turn ends.

## How it works

Every shape is a cloud of surface points with normals. Each frame rotates them, projects them with a depth buffer, and picks a character from `.,-~:;=!*#$@` by how much each point faces the light. Tubes (knot, spring) are wrapped around a curve, and the Klein bottle comes from a formula and is lit from both faces, since it has no single outside. Flat outlines (star, knife) are given thickness with side walls; the handgun is traced from a photo's silhouette, and each of its parts gets its own width and rounded edges.

- `hooks/register.tsx`: the turn hooks, the `/spin` command, and the band above the prompt
- `hooks/shapes.ts`: the shapes and the renderer
- `hooks/palettes.ts`: the 20 gradients
- `hooks/ppk-mask.ts`: the traced handgun silhouette

## Develop

```
claude plugin validate .
claude plugin test .
claude --plugin-dir .
```

## Credits

The handgun silhouette is traced from "Walther PPK-L noBG.png" on Wikimedia Commons, a cut-out of Michael Sullivan's photo "Walther PPK-L.jpg", which is marked public domain there.

## License

MIT
