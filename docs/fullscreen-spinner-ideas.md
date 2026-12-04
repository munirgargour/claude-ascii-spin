# Ideas: a taller spinner with the prompt kept at the bottom

Status: option 1 built as `/spin underlay on` (2026-12-04); option 2 not built. Written 2026-12-03.

## The problem

- **Normal layout** (`CLAUDE_CODE_NO_FLICKER=0`): the spinner band grows to 48 rows while Claude works and the terminal scrolls to fit it. When the turn ends the band is removed, but a terminal cannot scroll back, so the prompt is left near the top with empty space below it. Typing snaps the view back there, so Claude's reply is off screen while you type. No mod API avoids this.
- **Fullscreen layout** (the default): the prompt stays at the bottom with the reply above it, but the `AbovePrompt` band is capped at half the terminal, prompt included (about 30 rows instead of 48).

Current setup: `CLAUDE_CODE_NO_FLICKER` was removed from `~/.claude/settings.json`, so Claude Code runs in fullscreen.

## Option 1: `Underlay` (preferred)

A layer behind the whole fullscreen window (`ui.render` on `{ component: 'Underlay' }`).

- Props: `columns`, `rows` (the whole window), `isWorking`, `view`.
- The interface always wins: the layer shows only in blank cells, never under text, borders or fills. The shape shows through the gaps and the conversation stays readable.
- Not drawn while a dialog, question or picker is open, under reduced motion, or with a screen reader. Terminal fullscreen only.
- Frees the `AbovePrompt` band for the atlas and ponytail bands.
- Sketch: draw the current frame when `e.props.isWorking`, sized to `rows` x `columns`, and `next(e)` otherwise.

## Option 2: floating box from a `BesidePrompt` cell

A `BesidePrompt` cell of width 0 with a child `Box` set to `position: "absolute"` floats up from the prompt row.

- Props: `floatRows` (how far above the prompt it may reach) and `floatColumns`, plus `isWorking`.
- It paints over the transcript and blank space. With a `backgroundColor` it hides what is under it, so the shape is solid at nearly full height.
- The downside is that it covers the streaming reply until the turn ends.

## Not worth doing

- Keeping the spinner's space blank after it stops (normal layout): the prompt stays at the bottom, but the empty space moves between the reply and the prompt, pushing the reply off screen.

## References

The engine's API types, written when the plugin-authoring skill loads (`types/claude-code.d.ts` in the skill folder): search for `Underlay: {`, `BesidePrompt: {` (`floatRows`) and `AbovePrompt: {` (`maxRows`, half-terminal cap).
