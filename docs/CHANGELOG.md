# Changelog

## 0.8.1 - 2026-12-11

- Changed: `/spin game` target drawings use round glyphs: each ring's edge is drawn in `o`, `O` and `0` (outermost) around an `@@@` bullseye, on exactly the cells that score as that ring, replacing the thin `_.-'` line outlines.
- Verified: `claude plugin test .` 87 pass, 0 fail.

## 0.8.0 - 2026-12-07

- Added: long guns in the spinner (`ak47`, `awp`, `m249`, `m4a1s`, `mp5sd` and any `.glb` gun 0.5 m or longer) fire a 3-round burst every 2 seconds, rounds 0.2 s apart, each with a recoil kick back and up, a muzzle flash and a tracer streak, styled after the shot in `/spin game`. Pistols (the handgun, `deagle`, any shorter `.glb`) do not fire. Other shapes are unchanged.
- Changed: `/spin game` targets are flat ASCII-art bullseyes instead of 3D discs, at 4 fixed distances (12, 19, 27, 36 m) with 4 drawings from 17x9 down to 7x3 characters; rings alternate red and white from the `@` bullseye. A hit target flashes and squashes, then is replaced.
- Fixed: grenades thrown at a target now kill it. The arc passed through the floating target and landed metres behind it, out of the blast (5 of 40 throws killed). A throw at a target now leads it to where it will be on arrival and bursts there, a grenade also bursts on contact with a target, and the 3 m blast is measured in 3D (39 of 40 throws kill).
- Changed: the grenade explosion is a 3D fireball in the world instead of flat screen rings: it swells to 2 m in 0.25 s, rises and cools into smoke by 0.9 s, is hidden by crates in front of it, shrinks with distance, and throws out sparks. The scorch mark stays.
- Verified: `claude plugin test .` 87 pass, 0 fail.

## 0.7.0 - 2026-12-04

- Changed: targets float with no post (the wooden base is gone) and swing left-right and up-down at a fixed depth, each on its own track (0.3 to 1 m up and down, edge never below 0.2 m, top kept inside the view).
- Changed: ammo and grenades are infinite. No magazine count, no reload (`r` and right-click do nothing now), no grenade count; the HUD shows `<gun>  ∞` and `G ∞`. A grenade blast still hits targets within 3 m across the ground, at any height.
- Verified: `claude plugin test .` 72 pass, 0 fail (`.atlas/evidence/2026-12-04_float-infinite_tests.txt`). Not yet seen in a live session.

## 0.6.0 - 2026-12-04

- Changed: the people are replaced by classic round bullseye targets: 3D discs with 5 alternating red and white rings on a thin post, shaded in ASCII. Exactly 3 move at all times, each on its own side-to-side and back-and-forth track, clear of crates and each other. The red center counts as BULL (+$100; the HUD stat is now BULL). A hit target flips down and is replaced within 0.5 s.
- Added: grenades. Press G (after a first click gives the range the keys) to throw one in an arc to the spot under the cursor. It bounces off crates, explodes 0.3 s after landing (or 1.8 s after the throw) in an ASCII burst with a scorch mark and a slight view shake, and hits every target within 3 m. 2 per round, shown as `G n` by the ammo.
- Verified: `claude plugin test .` 72 pass, 0 fail (`.atlas/evidence/2026-12-04_bullseye-grenades_tests.txt`); validate passed; tsc clean; `fallow audit` warn only. Not yet seen in a live session.

## 0.5.0 - 2026-12-04

- Changed: the range is drawn entirely in ASCII: one character and one color per cell, shaded by a brightness ramp with texture glyphs for crates, ground and sky (no half-block pixels, no backgroundColor).
- Changed: targets are 3D people built from solids (head sphere, torso, arms, legs) with Lambert shading. Exactly 3 walk around at all times with a stride cycle, steering around crates; a hit one flashes, falls and is replaced within 0.5 s. The head sphere is the headshot zone.
- Fixed: the gun now points where the cursor is. The toe-in offset is gone, the limits are wider, and the barrel line (not the grip) is solved through the aim point; over a 5x5 pointer grid it lands on the crosshair.
- Verified: `claude plugin test .` 62 pass, 0 fail (`.atlas/evidence/2026-12-04_ascii-walkers_tests.txt`); validate passed; tsc clean; `fallow audit` warn only. Frames: 69k chars at 136x59. Not yet seen in a live session.

## 0.4.1 - 2026-12-04

- Fixed: the range pane stayed blank because each frame's tree serialized to more than the engine's 100000-character cap at a real pane size (about 136x59). Every frame now keeps under a 90000-character budget, giving up color depth and then the second pixel per cell only when needed (79k chars at 136x59; 300x90 still fits).
- Fixed: `/spin game` reported "Range open" even when the pane was not placed; it now replies `Range not open: <reason>.`
- Verified: `claude plugin test .` 56 pass, 0 fail (`.atlas/evidence/2026-12-04_range-tree-budget_tests.txt`); validate passed; tsc clean; `fallow audit` warn only.

## 0.4.0 - 2026-12-04

- Verified: `claude plugin test .` 49 pass, 0 fail (`.atlas/evidence/2026-12-04_aim-range_tests.txt`); `claude plugin validate .` passed; tsc 5.7.3 clean; `fallow audit` warn only; the six shipped guns serialize to 53k-72k characters (limit 90k). Not yet seen in a live session.

- Changed: `/spin game` is an aim-and-shoot range with a fixed camera: the crosshair follows the mouse, the gun model at the bottom right turns toward it, a click shoots. The pane opens at half the window's columns (the dock may clamp it). A terminal cannot lock the pointer, so it stays visible.
- Changed: the range gets the gun as a decimated 3D mesh (`gunMesh` in `hooks/shapes.ts`: vertex clustering, 0..1023 quantized, at most 85000 characters) instead of drawn rows; with no gun loaded it falls back to a built-in rifle.

## 0.3.0 - 2026-12-04

- Added: `/spin game` opens a first-person 3D firing range in a focused pane (`hooks/range.tsx`, `hooks/fps.ts`): the gun on the right, boxes and targets ahead, click to shoot, `r` reloads, Esc closes. The command only launches the pane and no longer sets the spinner shape; a `game` value stored by an earlier 0.2.0 build falls back to the default shape. The `playing` atom and the band game are removed. The last score stays on the status line after the pane closes.
- Verified: `claude plugin test .` 42 pass, 0 fail (`.atlas/evidence/2026-12-04_fps-0.3.0_tests.txt`); `claude plugin validate .` passed; tsc 5.7.3 clean; `fallow audit` warn only. Not yet seen in a live session.

## 0.2.0 - 2026-12-04

- Added: `/spin game` as a 2D CS-style range in the band while Claude works (replaced in 0.3.0).
- Changed: the underlay shape is sized to the window less the band rows (`AbovePromptList`). `/spin` reports the size and the band rows.
- Fixed: `claude plugin validate .` (the `Uint8Array` base64 typing moved out of the state contract); `.fallowrc.json` names the engine-loaded entry points.

## 0.1.x - 2026-12-04

- Added: gun models from `.glb` files. Every `.glb` in `models/guns/` loads at session start as a shape named after its file (`hooks/shapes.ts` `parseGlb`, `addGun`; `hooks/register.tsx` `loadGuns`). Six CC BY 4.0 models by blazitt ship with it (`ak47`, `awp`, `deagle`, `m249`, `m4a1s`, `mp5sd`; credits in `models/guns/CREDITS.md`).
- Added: `/spin random base [seconds]` and `/spin random guns [seconds]` pick only from that group; plain `/spin random` still picks from every shape. The group is remembered across sessions.
- Guns spin only about the vertical axis. A gun under 0.5 m is held like the handgun (muzzle up 40 degrees); a longer one lies level like the knife and is drawn once, not tiled.
- Verified: `claude plugin test .` 15 pass, 0 fail (`.atlas/evidence/2026-12-04-glb-guns-tests.txt`); the six real models load and draw at 8-10 ms a frame (Bun check, confirmed by an independent verifier). Not yet seen loading in a live session.
