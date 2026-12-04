# Changelog

## 2026-12-04

- Changed: the underlay shape is sized to the window less the band rows (`AbovePromptList`). `/spin` reports the size and the band rows. `claude plugin test .` 29 pass; not yet seen in a live session.
- Added: `/spin game`. While Claude works, the band above the prompt is a small Counter-Strike-style firing range (`hooks/range.tsx`): distant targets, click to shoot, headshots, reloads, a HUD with changing colors. The mode is remembered across sessions and ignores the underlay; a `playing` state atom (`types/index.d.ts`) gates the band, and the score shows in the status line through `ui.message`. Not yet seen in a live session.
- Added: gun models from `.glb` files. Every `.glb` in `models/guns/` loads at session start as a shape named after its file (`hooks/shapes.ts` `parseGlb`, `addGun`; `hooks/register.tsx` `loadGuns`). Six CC BY 4.0 models by blazitt ship with it (`ak47`, `awp`, `deagle`, `m249`, `m4a1s`, `mp5sd`; credits in `models/guns/CREDITS.md`).
- Added: `/spin random base [seconds]` and `/spin random guns [seconds]` pick only from that group; plain `/spin random` still picks from every shape. The group is remembered across sessions.
- Guns spin only about the vertical axis. A gun under 0.5 m is held like the handgun (muzzle up 40 degrees); a longer one lies level like the knife and is drawn once, not tiled.
- Verified: `claude plugin test .` 15 pass, 0 fail (`.atlas/evidence/2026-12-04-glb-guns-tests.txt`); the six real models load and draw at 8-10 ms a frame (Bun check, confirmed by an independent verifier). Not yet seen loading in a live session.
