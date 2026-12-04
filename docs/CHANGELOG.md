# Changelog

## 2026-12-04

- Added: gun models from `.glb` files. Every `.glb` in `models/guns/` loads at session start as a shape named after its file (`hooks/shapes.ts` `parseGlb`, `addGun`; `hooks/register.tsx` `loadGuns`). Six CC BY 4.0 models by blazitt ship with it (`ak47`, `awp`, `deagle`, `m249`, `m4a1s`, `mp5sd`; credits in `models/guns/CREDITS.md`).
- Added: `/spin random base [seconds]` and `/spin random guns [seconds]` pick only from that group; plain `/spin random` still picks from every shape. The group is remembered across sessions.
- Guns spin only about the vertical axis. A gun under 0.5 m is held like the handgun (muzzle up 40 degrees); a longer one lies level like the knife and is drawn once, not tiled.
- Verified: `claude plugin test .` 15 pass, 0 fail (`.atlas/evidence/2026-12-04-glb-guns-tests.txt`); the six real models load and draw at 8-10 ms a frame (Bun check, confirmed by an independent verifier). Not yet seen loading in a live session.
