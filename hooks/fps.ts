import { gradientColor, PALETTES } from './palettes'

// The pure side of the `/spin game` range: a fixed eye at 1.6 m looking down +z (a little downward), over
// crates and flat ASCII bullseyes (4 distance tiers) moving on Lissajous tracks, ray-cast per pixel (two per cell row) and drawn in ASCII: each cell is one character
// (a brightness ramp, or a texture glyph by surface) in one foreground color, no backgroundColor. Randomness is a
// parameter, so tests drive it without mounting. The surface module (range.tsx) adds input, the gun, the HUD and
// the composition.

export type Rng = () => number
/** The gun model the hooks module sends: `v` is x,y,z ints 0..1023 quantized within min..max, +x is the muzzle. */
export type GunMesh = { name: string; lengthM: number; min: number[]; max: number[]; v: number[]; t: number[] }
/** `gap`: ms between shots; `auto`: holding the button keeps firing. */
export type Weapon = { name: string; mag: number; reserve: number; gap: number; auto: boolean }
export type Crate = { x0: number; x1: number; z0: number; z1: number; h: number; hue: number }
/**
 * A floating bullseye at depth `z` (one of TIER_Z, drawn as SPRITES[tier]), swinging left-right and up-down on its own track:
 * x = cx + ax*sin(wx*age + px), y likewise (w in rad/ms, `age` in ms); `box` [x0, x1, z0, z1] is its floor footprint. `sx`, `sy`, `zc`:
 * the sprite's centre pixel and camera depth this frame (see `layout`). `dead`: ms since it was hit (it flashes and squashes).
 */
export type Target = {
  id: number; tier: number; x: number; y: number; z: number; cx: number; cy: number; ax: number; ay: number; wx: number; wy: number; px: number; py: number
  age: number; sx: number; sy: number; zc: number; box: number[]; dead?: number
}
/** `hit`: a marker at pixel (x, y); `dust`: a puff at the world point `w`, re-projected each frame. */
export type Mark = { kind: 'hit' | 'dust'; x: number; y: number; ttl: number; w?: [number, number, number] }
/** A thrown grenade: `p`/`v` in world metres and m/s; `t` ms since the throw; `rest` ms since it came to rest (-1 = in the air); `air`: the flight time (ms) at which it bursts in the air, at a target. */
export type Nade = { p: [number, number, number]; v: [number, number, number]; t: number; rest: number; spin: number; bounced: boolean; air?: number }
/** An explosion at the world point `w`, `age` ms ago: the fireball and sparks, then the scorch mark. */
export type Blast = { w: [number, number, number]; age: number }
export type Frame = {
  cols: number
  rows: number
  w: number // pixels across: one per cell
  h: number // pixels down: two per cell row
  pix: Int32Array // quantized color of each pixel
  gl: Uint8Array // the ASCII character code each pixel would draw
  pri: Uint8Array // what is in the pixel: 0 sky, 1 ground, 2 crate, 3 target, 4 gun, 5 effect; the cell takes the higher one
  depth: Float32Array // camera depth of the nearest crate or target in the pixel; Infinity = none
  id: Int32Array // 0 = nothing hittable, 1.. = crate index + 1, TARGET_ID + n = target n
  bull: Uint8Array // 1 = the pixel is a target's bullseye
  gun: Uint8Array // 1 = the pixel belongs to the gun
  gz: Float32Array // the gun's z-buffer
  ch: string[] // per cell
  col: string[]
}
export type Game = {
  cols: number
  rows: number
  t: number // ms since the round began
  stops: string[] // this round's palette
  fog: number[] // rgb: the distance fog, tinted by the palette
  horizon: number[] // rgb of the sky at the horizon
  woods: number[][] // HUES crate colors: wood tinted by the palette
  weapon: Weapon
  gun: GunMesh | null // null = the built-in rifle
  kick: number // ms of recoil left
  cooldown: number // ms until the weapon can fire again
  held: boolean // the fire button is down
  nextId: number
  still: boolean // motion reduced
  crates: Crate[]
  targets: Target[]
  marks: Mark[]
  nades: Nade[]
  blasts: Blast[]
  shake: number // ms of view shake left
  tracer?:{ w: [number, number, number]; ttl: number }
  feed: string[]
  cross?: { x: number; y: number } // the pointer's cell; absent while it is outside
  aim?: { x: number; y: number } // the pointer in pixels
  frame?: Frame
  kills: number
  hs: number
  shots: number
  hits: number
  money: number
}
export type Shot = 'hit' | 'miss' | 'idle'
export type Hit = {
  kind: 'none' | 'ground' | 'crate' | 'target'
  crate?: Crate
  target?: Target
  ring: number // the ring of the sprite cell hit, 0 = the bullseye, more = further out; -1 = no target
  t: number // ray parameter (= camera depth) of the hit, or FAR_T when it hits nothing
  w: [number, number, number] // the world point
}

const WEAPONS: Record<string, Weapon> = {
  ak47: { name: 'AK-47', mag: 30, reserve: 90, gap: 100, auto: true },
  m4a1s: { name: 'M4A1-S', mag: 20, reserve: 80, gap: 90, auto: true },
  mp5sd: { name: 'MP5-SD', mag: 30, reserve: 120, gap: 75, auto: true },
  m249: { name: 'M249', mag: 100, reserve: 200, gap: 80, auto: true },
  awp: { name: 'AWP', mag: 5, reserve: 30, gap: 1450, auto: false },
  deagle: { name: 'Desert Eagle', mag: 7, reserve: 35, gap: 250, auto: false },
}

export const ROUND_MS = 115_000 // the round clock starts at 1:55
export const KICK_MS = 150
const DROP_MS = 400 // a hit target flashes and squashes for this long, then is replaced
export const MAX_TARGETS = 3 // always this many alive
const BLAST_R = 3 // m
export const BURST_MS = 900 // the fireball: it swells for 250 ms, then rises and cools into smoke
export const SCORCH_MS = 1500
const SHAKE_MS = 200
const FUSE_LAND = 300 // ms from coming to rest to the blast
const FUSE_MAX = 1800 // ms from the throw
const GRAV = 9.8
const NADE_R = 0.12
const NADE_FROM: [number, number, number] = [0.35, 1, 0.6] // lower right, a bit left of the gun
const SPIN = 14 // rad/s of tumble in the air
const SUB = 8 // ms per physics substep: a crate is never skipped over
const EYE = 1.6
const FAR_T = 30 // where an aim ray that hits nothing is taken to end
const TARGET_ID = 100
const PITCH = (4 * Math.PI) / 180 // the view looks a little downward
const SP = Math.sin(PITCH)
const CP = Math.cos(PITCH)
const LOW = 0.2 // the lowest a target's sprite edge swings above the ground
const FIRE_R = 2 // m: the fireball's radius once it has swelled
const SWELL_MS = 250
const VIEW = 0.6 // a track stays within +/- this times its distance across: inside the view
const HUES = 8
const QB = 5 // bits per channel kept: same-color runs merge into one Text
const SH = 8 - QB

const pick = <T,>(list: T[], rng: Rng): T => list[Math.floor(rng() * list.length)]!
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

// --- colors

const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const mix = (a: number[], b: number[], k: number) => a.map((c, i) => c + (b[i]! - c) * k)
const c8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0)

/** Quantizes a color (channels 0-255) to a small integer; hex() gives it back. */
export const pack = (r: number, g: number, b: number) => ((c8(r) >> SH) << (2 * QB)) | ((c8(g) >> SH) << QB) | (c8(b) >> SH)

const hexes: string[][] = [] // per bits kept
const full = (v: number, bits: number) => Math.round((v * 255) / ((1 << bits) - 1)).toString(16).padStart(2, '0')
/** A packed color as '#rrggbb', keeping only `bits` (<= QB) bits per channel. */
function hexAt(q: number, bits: number): string {
  const d = QB - bits
  const m = (1 << QB) - 1
  const r = (q >> (2 * QB)) >> d
  const g = ((q >> QB) & m) >> d
  const b = (q & m) >> d
  return ((hexes[bits] ??= [])[(r << (2 * bits)) | (g << bits) | b] ??= `#${full(r, bits)}${full(g, bits)}${full(b, bits)}`)
}

// --- the round

function makeCrates(rng: Rng): Crate[] {
  const n = 6 + Math.floor(rng() * 5)
  const out: Crate[] = []
  for (let tries = 0; out.length < n && tries < 400; tries++) {
    const z0 = 6 + rng() * 34
    const w = 1 + rng() * 2
    const x0 = (rng() * 2 - 1) * z0 * 0.55 - w / 2
    const c: Crate = { x0, x1: x0 + w, z0, z1: z0 + 1 + rng() * 2, h: 0.8 + rng() * 1.8, hue: Math.floor(rng() * HUES) }
    // shortcut: overlaps are only refused for the first 100 tries so a degenerate rng still yields n crates
    if (tries >= 100 || !out.some(o => c.x0 < o.x1 + 0.5 && c.x1 > o.x0 - 0.5 && c.z0 < o.z1 + 0.5 && c.z1 > o.z0 - 0.5)) out.push(c)
  }
  return out
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The weapon a gun model is, by its name; an unknown name is a semi-automatic. No model: the built-in AK-47. */
function weaponFor(name: string | undefined): Weapon {
  const k = norm(name ?? 'ak47')
  const key = Object.keys(WEAPONS).find(w => k.includes(w))
  return key ? { ...WEAPONS[key]! } : { name: name ?? 'ak47', mag: 20, reserve: 60, gap: 200, auto: false }
}

/** What a round resets: the clock, the world, the palette. */
function freshRound(rng: Rng, gun: GunMesh | null) {
  const weapon = weaponFor(gun?.name)
  const stops = pick(PALETTES, rng).stops
  const woods = Array.from({ length: HUES }, (_, i) => mix([158, 106, 60], channels(gradientColor(stops, i / HUES)), 0.22))
  const fog = mix(channels(gradientColor(stops, 0.15)), [218, 218, 228], 0.55)
  return {
    t: 0, stops, woods, fog, horizon: mix(fog, [255, 255, 255], 0.12), weapon,
    kick: 0, cooldown: 0, crates: makeCrates(rng), targets: [] as Target[],
    marks: [] as Mark[], tracer: undefined, nades: [] as Nade[], blasts: [] as Blast[], shake: 0,
  }
}

export function newGame(rng: Rng = Math.random, cols = 80, rows = 24, gun: GunMesh | null = null): Game {
  const g: Game = { cols, rows, gun, held: false, nextId: 1, still: false, ...freshRound(rng, gun), feed: [], kills: 0, hs: 0, shots: 0, hits: 0, money: 800 }
  refill(g, rng)
  return g
}

/** Kill money by distance: 300 at 8 m up to 600 at 45 m, rounded to 10. */
export const bounty = (z: number) => Math.round((300 + 300 * clamp((z - 8) / 37, 0, 1)) / 10) * 10

// --- camera: pixels; the eye is at (0, EYE, 0)

/** Focal length (about 70 degrees across) and the centre in pixels. */
export const camera = (g: Pick<Game, 'cols' | 'rows'>) => ({ f: g.cols * 0.72, cx: g.cols / 2, cy: g.rows })

/** A world point on screen in pixels, with camera depth and pixels per metre; null if behind the eye. */
export function project(g: Pick<Game, 'cols' | 'rows'>, x: number, y: number, z: number) {
  const k = camera(g)
  const ry = y - EYE
  const zc = -SP * ry + CP * z
  if (zc < 0.1) return null
  return { x: k.cx + (x / zc) * k.f, y: k.cy - ((CP * ry + SP * z) / zc) * k.f, z: zc, scale: k.f / zc }
}

/** The world ray through a pixel position; its parameter is the camera depth. */
function rayAt(g: Pick<Game, 'cols' | 'rows'>, px: number, py: number): [number, number, number] {
  const k = camera(g)
  const u = (px - k.cx) / k.f
  const v = -(py - k.cy) / k.f
  return [u, v * CP - SP, v * SP + CP]
}

// --- the ray cast: one nearest hit, no allocation

const NONE = 0
const GROUND = 1
const CRATE = 2
const TARGET = 3
const NADE = 4
const H = { kind: NONE, t: Infinity, ci: -1, ti: -1, part: 0, nx: 0, ny: 1, nz: 0 } // the last trace's nearest hit
const D = { x: 0, y: 0, z: 0, ix: 0, iy: 0, iz: 0 } // the ray being traced
const slabs = { tn: 0, tf: 0, face: 0 } // the running entry/exit of the box being tested, and its entry face

const setRay = (dx: number, dy: number, dz: number) => {
  D.x = dx; D.y = dy; D.z = dz
  D.ix = 1 / (dx || 1e-9); D.iy = 1 / (dy || 1e-9); D.iz = 1 / (dz || 1e-9)
}

/** Narrows the running interval by one axis' pair of plane hits; a later entry becomes the face. */
function slab(a: number, b: number, face: number) {
  const lo = a < b ? a : b
  const hi = a < b ? b : a
  if (lo > slabs.tn) { slabs.tn = lo; slabs.face = face }
  if (hi < slabs.tf) slabs.tf = hi
}

/** Does the ray meet the box before the current nearest hit? Sets slabs.tn / slabs.face. */
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): boolean {
  slabs.tn = -Infinity
  slabs.tf = Infinity
  slabs.face = 0
  slab(x0 * D.ix, x1 * D.ix, 0)
  slab((y0 - EYE) * D.iy, (y1 - EYE) * D.iy, 1)
  slab(z0 * D.iz, z1 * D.iz, 2)
  return slabs.tn <= slabs.tf && slabs.tn > 0 && slabs.tn < H.t
}

/** Records the box hit just found as the nearest, with its face normal. */
function takeBox(kind: number, ci: number, ti: number) {
  H.kind = kind; H.t = slabs.tn; H.ci = ci; H.ti = ti
  H.nx = slabs.face === 0 ? -Math.sign(D.x) : 0
  H.ny = slabs.face === 1 ? -Math.sign(D.y) : 0
  H.nz = slabs.face === 2 ? -Math.sign(D.z) : 0
}

function castCrates(crates: Crate[]) {
  for (let i = 0; i < crates.length; i++) {
    const c = crates[i]!
    if (box(c.x0, c.x1, 0, c.h, c.z0, c.z1)) takeBox(CRATE, i, -1)
  }
}

// --- the target sprites: flat, camera-facing ASCII bullseyes in 4 distance tiers

/** `art`: the drawing; `ring`: per cell 0 = the bullseye, 1.. = rings out, -1 = outside (transparent; every cell inside the outline is opaque, blank or not). */
export type Sprite = { w: number; h: number; art: string[]; ring: Int8Array }

/** The ring map of a drawing: a cell's ring is how many of the `edges` its normalized elliptical radius is past; past 1 it is outside. */
function sprite(art: string[], edges: number[]): Sprite {
  const [h, w] = [art.length, art[0]!.length]
  const ring = new Int8Array(w * h)
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const r = Math.hypot((i + 0.5 - w / 2) / (w / 2), (j + 0.5 - h / 2) / (h / 2))
      ring[j * w + i] = r > 1 ? -1 : edges.filter(e => r > e).length
    }
  }
  return { w, h, art, ring }
}

/** Camera depth of each tier, nearest first. */
export const TIER_Z = [12, 19, 27, 36]
/** The sprite of each tier: 3 rings and a bullseye (17x9), 2 (13x7), 1 (9x5), 1 (7x3). */
export const SPRITES: Sprite[] = [
  // each ring's outer edge drawn in round glyphs (o, O, 0 outermost) on the cells of the ring map, so glyph and color agree
  sprite([
    "     0000000     ",
    "  000       000  ",
    " 0  OOOOOOOOO  0 ",
    "0  O  ooooo  O  0",
    "0  O o @@@ o O  0",
    "0  O  ooooo  O  0",
    " 0  OOOOOOOOO  0 ",
    "  000       000  ",
    "     0000000     ",
  ], [0.17, 0.38, 0.66]),
  sprite([
    "   0000000   ",
    " 00       00 ",
    "0   ooooo   0",
    "0  o @@@ o  0",
    "0   ooooo   0",
    " 00       00 ",
    "   0000000   ",
  ], [0.2, 0.52]),
  sprite([
    "  00000  ",
    "00     00",
    "0  @@@  0",
    "00     00",
    "  00000  ",
  ], [0.3]),
  sprite([
    " 00000 ",
    "0 @@@ 0",
    " 00000 ",
  ], [0.35]),
]

/** A target's half size in metres (across, up): its sprite's cells at its depth. */
const extent = (g: Pick<Game, 'cols' | 'rows'>, t: Pick<Target, 'z' | 'tier'>) => {
  const k = t.z / camera(g).f
  return [(SPRITES[t.tier]!.w / 2) * k, SPRITES[t.tier]!.h * k] as const
}

/** Puts each target's sprite on screen: its centre pixel and camera depth. */
function layout(g: Game) {
  for (const t of g.targets) {
    const p = project(g, t.x, t.y, t.z)
    t.sx = p ? p.x : -1e6
    t.sy = p ? p.y : -1e6
    t.zc = p ? p.z : Infinity
  }
}

let GLY = 32 // the character code of the last sprite cell found

/** The ring of target `t`'s sprite at screen cell (cu, cv), or -1 where it is transparent; sets GLY. A hit one squashes toward its bottom edge. */
function spriteCell(t: Target, cu: number, cv: number): number {
  const sp = SPRITES[t.tier]!
  const s = standing(t)
  const i = cu - Math.round(t.sx - sp.w / 2)
  if (s < 0.05 || i < 0 || i >= sp.w) return -1
  const j = Math.floor((cv + 0.5 - (Math.round(t.sy / 2 + sp.h / 2) - sp.h * s)) / s)
  if (j < 0 || j >= sp.h) return -1
  GLY = sp.art[j]!.charCodeAt(i)
  return sp.ring[j * sp.w + i]!
}

/** A target's cell takes the hit where the world behind it is farther than its depth (a crate in front hides it). */
function castTargets(targets: Target[], cu: number, cv: number) {
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!
    if (t.zc >= H.t) continue
    const ring = spriteCell(t, cu, cv)
    if (ring < 0) continue
    H.kind = TARGET; H.t = t.zc; H.ci = -1; H.ti = i; H.part = ring
  }
}

// A grenade: a sphere of NADE_R with a small flat lever on top, tumbling about the x axis by `spin`.
const LEVER = [0.015, 0.1, 0.04, 0.17] // in the grenade's own frame: half width (x), y from, half depth (z), y to

/** Rotates (y, z) about x by `a`: the grenade's frame to the world (a) or back (-a). */
const turn = (y: number, z: number, a: number): [number, number] => [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]

function castNade(n: Nade, ni: number) {
  const [ox, oy, oz] = [-n.p[0], EYE - n.p[1], -n.p[2]]
  const a = D.x * D.x + D.y * D.y + D.z * D.z
  const b = ox * D.x + oy * D.y + oz * D.z
  if (ox * ox + oy * oy + oz * oz - (b * b) / a > 0.04) return // the ray misses the grenade's bounding ball (0.2 m)
  const disc = b * b - a * (ox * ox + oy * oy + oz * oz - NADE_R * NADE_R)
  const tt = (-b - Math.sqrt(Math.max(0, disc))) / a
  if (disc >= 0 && tt > 0 && tt < H.t) {
    H.kind = NADE; H.t = tt; H.ci = ni; H.part = 0
    H.nx = (ox + tt * D.x) / NADE_R; H.ny = (oy + tt * D.y) / NADE_R; H.nz = (oz + tt * D.z) / NADE_R
  }
  // the lever: the ray in the grenade's frame against a box
  const [qy, qz] = turn(oy, oz, -n.spin)
  const [vy, vz] = turn(D.y, D.z, -n.spin)
  const q = [ox, qy, qz]
  const d = [D.x, vy, vz]
  const lo = [-LEVER[0]!, LEVER[1]!, -LEVER[2]!]
  const hi = [LEVER[0]!, LEVER[3]!, LEVER[2]!]
  let [tn, tf, face] = [-Infinity, Infinity, 0]
  for (let k = 0; k < 3; k++) {
    const e = 1 / (d[k]! || 1e-9)
    const [s0, s1] = [(lo[k]! - q[k]!) * e, (hi[k]! - q[k]!) * e]
    if (Math.min(s0, s1) > tn) { tn = Math.min(s0, s1); face = k }
    tf = Math.min(tf, Math.max(s0, s1))
  }
  if (tn > tf || tn <= 0 || tn >= H.t) return
  const nl = [0, 0, 0]
  nl[face] = -Math.sign(d[face]!)
  const [wy, wz] = turn(nl[1]!, nl[2]!, n.spin)
  H.kind = NADE; H.t = tn; H.ci = ni; H.part = 1; H.nx = nl[0]!; H.ny = wy; H.nz = wz
}

/** The ray at screen cell (cu, cv); `nades`: draw the grenades too (a shot or an aim ray passes through them). */
function trace(g: Game, dx: number, dy: number, dz: number, cu: number, cv: number, nades = false) {
  setRay(dx, dy, dz)
  H.kind = NONE; H.t = Infinity; H.ci = -1; H.ti = -1
  if (dy < 0) { H.kind = GROUND; H.t = -EYE / dy; H.nx = 0; H.ny = 1; H.nz = 0 }
  castCrates(g.crates)
  castTargets(g.targets, cu, cv)
  if (nades) g.nades.forEach(castNade)
}

/** What the ray through a pixel position meets, nearest first. */
export function hitAt(g: Game, px: number, py: number): Hit {
  const [dx, dy, dz] = rayAt(g, px, py)
  layout(g)
  trace(g, dx, dy, dz, Math.floor(px), Math.floor(py / 2))
  const t = H.kind === NONE ? FAR_T : Math.min(H.t, 80)
  const kinds = ['none', 'ground', 'crate', 'target'] as const
  return {
    kind: kinds[H.kind]!, crate: g.crates[H.ci], target: g.targets[H.ti], ring: H.kind === TARGET ? H.part : -1, t, w: [dx * t, EYE + dy * t, dz * t],
  }
}

// --- targets

export const alive = (t: Target) => t.dead === undefined

/** How much of the target is still up: 1, then it squashes flat to 0 over DROP_MS once hit. */
function standing(t: Target): number {
  return t.dead === undefined ? 1 : clamp(1 - t.dead / DROP_MS, 0, 1)
}

const frac = (v: number) => v - Math.floor(v)

/** Where a target's track has it at `age`. */
const along = (t: Target, age: number) => [t.cx + t.ax * Math.sin(t.wx * age + t.px), t.cy + t.ay * Math.sin(t.wy * age + t.py)] as const

/** Puts the target where its track has it at its age. */
function place(t: Target) {
  ;[t.x, t.y] = along(t, t.age)
}

/** Is box a clear of box b ([x0, x1, z0, z1]) by `pad`? */
const apart = (a: number[], b: number[], pad: number) => a[0]! > b[1]! + pad || a[1]! < b[0]! - pad || a[2]! > b[3]! + pad || a[3]! < b[2]! - pad

/** Is the world point hidden from the eye by a crate? */
function hidden(g: Game, x: number, y: number, z: number) {
  setRay(x, y - EYE, z)
  H.kind = NONE; H.t = 1
  castCrates(g.crates)
  return H.kind === CRATE
}

/** A new target on a random track (x +/-2..6 m, y +/-0.3..1 m with its sprite's edge at least LOW off the ground, at one of the 4 TIER_Z; periods 3..9 s) inside the view, clear of the crates and the other targets' tracks. */
export function spawn(g: Game, rng: Rng = Math.random): void {
  let n = 0
  const r = () => frac(rng() + n++ * 0.618) // the n keeps a constant rng from trying one track every time
  for (let i = 0; i < 600; i++) {
    const k = i < 300 ? 1 : 1 - (i - 300) / 310 // shortcut: a crowded range gets a smaller track after 300 tries
    const ax = (2 + r() * 4) * k
    const ay = 0.3 + r() * 0.7
    const tier = Math.floor(r() * SPRITES.length)
    const z = TIER_Z[tier]!
    const [rx, ry] = extent(g, { z, tier })
    const cx = (r() * 2 - 1) * z * 0.4
    const box = [cx - ax, cx + ax, z, z]
    if (Math.abs(cx) + ax + rx > VIEW * z) continue
    if (!g.crates.every(c => apart(box, [c.x0, c.x1, c.z0, c.z1], rx + 0.3)) || !g.targets.every(o => apart(box, o.box, 2 * rx + 0.3))) continue
    // shortcut: a track whose points are hidden behind a crate is refused for the first 400 tries only, so a crowded range still spawns
    if (i < 400 && [-1, -0.5, 0, 0.5, 1].some(f => hidden(g, cx + f * ax, LOW + ry + ay, z))) continue
    const w = () => (2 * Math.PI) / ((3 + r() * 6) * 1000)
    const t: Target = {
      id: g.nextId++, tier, x: 0, y: 0, z, cx, cy: LOW + ry + ay, ax, ay, wx: w(), wy: w(), px: r() * 2 * Math.PI, py: r() * 2 * Math.PI, age: 0, sx: 0, sy: 0, zc: z, box,
    }
    place(t)
    g.targets.push(t)
    return
  }
}

/** Spawns until there are MAX_TARGETS (a target that was hit counts until it is gone). */
function refill(g: Game, rng: Rng) {
  for (let n = g.targets.length; n < MAX_TARGETS; n++) {
    const before = g.targets.length
    spawn(g, rng)
    if (g.targets.length === before) return
  }
}

// --- shading: each sets R, G, B (0-255)

let R = 0
let G = 0
let B = 0
let GL = 32 // the character code the last shade() picked
let CELL = 0 // the pixel being shaded, for stable noise

/** The brightness ramp, dark to light. */
export const RAMP = ' .:-=+*#%@'
/** The ramp character code for a brightness 0..1, never the blank: a solid surface is always drawn. */
export const inkCode = (l: number) => RAMP.charCodeAt(1 + Math.floor(clamp(l, 0, 0.999) * (RAMP.length - 1)))
const code = (c: string) => c.charCodeAt(0)
const SUN = (() => { const l = Math.hypot(-0.35, 0.35, 0.87); return { x: -0.35 / l, y: 0.35 / l, z: 0.87 / l } })()
const SOFT = [[0, 0, 0], [0.07, 0.02, -0.07], [-0.07, -0.02, 0.07]] as const // light directions for the soft shadow

function hash(a: number, b = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function skyColor(g: Game, dx: number, dy: number, dz: number) {
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
  const k = Math.sqrt(clamp((dy / len) * 2.4, 0, 1))
  GL = hash(CELL) < 0.35 * (1 - k) ** 2 ? 46 : 32 // mostly blank, light dots near the horizon
  const [fr, fg, fb] = g.horizon
  R = fr! + (58 - fr!) * k
  G = fg! + (104 - fg!) * k
  B = fb! + (190 - fb!) * k
  const c = (dx * SUN.x + dy * SUN.y + dz * SUN.z) / len
  if (c > 0.9993) { R = 255; G = 246; B = 214; GL = code('@') } else if (c > 0.998) { R = 255; G = 236; B = 170; GL = code('O') } else if (c > 0.97) {
    const w = ((c - 0.97) / 0.03) ** 2 * 70
    R += w; G += w * 0.8; B += w * 0.5
  }
}

/** Can a ground point be in a crate's shadow at all? The sun is up-left in front, so shadows fall right and toward the eye. */
const mayShade = (c: Crate, x: number, z: number) => x > c.x0 - 0.5 && x < c.x1 + c.h * 1.1 + 0.5 && z < c.z1 + 0.5 && z > c.z0 - c.h * 2.6 - 0.5

/** Does a ray from a ground point along (sx, sy, sz) meet the crate? */
function blocks(c: Crate, x: number, z: number, sx: number, sy: number, sz: number) {
  const ix = 1 / (sx || 1e-9)
  const iz = 1 / (sz || 1e-9)
  const a = (c.x0 - x) * ix
  const b = (c.x1 - x) * ix
  const e = (c.z0 - z) * iz
  const f = (c.z1 - z) * iz
  const out = Math.min(Math.max(a, b), Math.max(e, f), c.h / sy)
  return Math.max(Math.min(a, b), Math.min(e, f)) <= out && out > 0
}

/** The fraction of the sun that reaches a ground point: 3 light directions against the crates. */
function sunReach(g: Game, x: number, z: number) {
  let lit = 3
  let mask = 0
  for (const c of g.crates) {
    if (!mayShade(c, x, z)) continue
    for (let k = 0; k < 3; k++) {
      if (mask & (1 << k) || !blocks(c, x, z, SUN.x + SOFT[k]![0], SUN.y + SOFT[k]![1], SUN.z + SOFT[k]![2])) continue
      mask |= 1 << k
      lit -= 1
    }
  }
  return lit / 3
}

/** Ground texture: ',' '.' '_' thinning to nothing with distance; ':' in a crate's shadow. */
function groundGlyph(t: number, x: number, z: number, lit: number) {
  const h = hash(Math.floor(x * 4), Math.floor(z * 4))
  if (h < clamp((t - 8) / 40, 0, 1) * 0.75) return 32
  if (lit < 0.7) return code(':')
  const k = hash(Math.floor(x * 4) + 7, Math.floor(z * 4))
  return code(t > 25 ? (k < 0.6 ? '.' : '_') : k < 0.4 ? ',' : k < 0.75 ? '.' : '_')
}

function groundColor(g: Game, x: number, z: number, t: number) {
  const n = 0.92 + 0.1 * hash(Math.floor(x * 2), Math.floor(z * 2)) + 0.06 * hash(Math.floor(x / 5), Math.floor(z / 5))
  const lit = sunReach(g, x, z)
  const l = (0.38 + SUN.y * 0.6 * lit) * n
  R = 192 * l; G = 174 * l; B = 141 * l
  GL = groundGlyph(t, x, z, lit)
}

/** Edge distance of a crate face point: planks have a darker frame. */
function nearEdge(c: Crate, face: number, u: number, v: number) {
  const eu = face === 0 ? Math.min(u - c.z0, c.z1 - u) : Math.min(u - c.x0, c.x1 - u)
  const ev = face === 1 ? Math.min(v - c.z0, c.z1 - v) : Math.min(v, c.h - v)
  return Math.min(eu, ev) < 0.07
}

/** Wood planks: a horizontal board every 0.22 m with seams, grain, per-board tone and a frame. */
function crateColor(g: Game, ci: number, face: number, x: number, y: number, z: number) {
  const c = g.crates[ci]!
  const u = face === 0 ? z : x
  const v = face === 1 ? z : y
  const pv = v / 0.22
  const k = Math.floor(pv)
  const f = pv - k
  const tone = (0.86 + 0.28 * hash(k, ci)) * (1 + 0.06 * Math.sin(u * 9 + k * 5.3)) * (f < 0.07 ? 0.55 : 1) * (nearEdge(c, face, u, v) ? 0.72 : 1)
  const wood = g.woods[c.hue]!
  const diffuse = Math.max(0, H.nx * SUN.x + H.ny * SUN.y + H.nz * SUN.z)
  const l = (0.42 + 0.16 * Math.max(0, H.ny) + 0.62 * diffuse) * tone
  R = wood[0]! * l; G = wood[1]! * l; B = wood[2]! * l
  GL = code(nearEdge(c, face, u, v) ? (face === 1 ? '+' : '|') : f < 0.07 ? '-' : '=') // frame, seams, boards
}

const RED = [214, 40, 40]
const WHITE = [238, 238, 238]
const FLASH = [255, 232, 96]

/** Target colors: the ring's red or white (rings alternate from a red bullseye), bright, with a flash once hit; the sprite's own character. */
function targetColor(g: Game) {
  const t = g.targets[H.ti]!
  let rgb = H.part % 2 === 0 ? RED : WHITE
  if (t.dead !== undefined && Math.floor(t.dead / 60) % 2 === 0) rgb = mix(rgb, FLASH, 0.7)
  R = rgb[0]!; G = rgb[1]!; B = rgb[2]!
  GL = GLY
}

/** A grenade: olive under the sun (Lambert), its lever bare metal. */
function nadeColor() {
  const diffuse = Math.max(0, H.nx * SUN.x + H.ny * SUN.y + H.nz * SUN.z)
  const l = 0.4 + 0.8 * diffuse
  const rgb = H.part === 1 ? [168, 168, 156] : [78, 104, 36]
  R = rgb[0]! * l; G = rgb[1]! * l; B = rgb[2]! * l
  GL = inkCode(0.15 + 0.85 * diffuse)
}

/** The color of the last trace's hit (or the sky), fogged by distance. */
function shade(g: Game, dx: number, dy: number, dz: number) {
  if (H.kind === NONE) return skyColor(g, dx, dy, dz)
  const t = H.t
  if (H.kind === GROUND) groundColor(g, t * dx, t * dz, t)
  else if (H.kind === CRATE) crateColor(g, H.ci, H.nx ? 0 : H.ny ? 1 : 2, t * dx, EYE + t * dy, t * dz)
  else if (H.kind === NADE) nadeColor()
  else targetColor(g)
  const k = 1 - Math.exp(-t * (H.kind === TARGET ? 0.006 : 0.02)) // a target is mostly clear of the fog: it must stay legible
  R += (g.fog[0]! - R) * k; G += (g.fog[1]! - G) * k; B += (g.fog[2]! - B) * k
  if (g.blasts.length && (H.kind === GROUND || H.kind === CRATE)) blastLight(g, t, dx, dy, dz)
}

// --- the explosion: a fireball volume ray-cast with the world, a flash of light, and flying sparks

const FIRE = [[84, 80, 76], [200, 45, 20], [255, 120, 25], [255, 205, 60], [255, 250, 200]] // smoke, red, orange, yellow, white
const LIGHT_MS = 300
const SPARKS = 20

/** The fireball's radius: it swells to FIRE_R over SWELL_MS (fast at first), then grows a little more as it rises. */
const fireR = (age: number) => (age < SWELL_MS ? FIRE_R * (1 - (1 - age / SWELL_MS) ** 2) : FIRE_R * (1 + (0.2 * (age - SWELL_MS)) / (BURST_MS - SWELL_MS)))

/** A fire temperature 0..1 as a color: smoke, red, orange, yellow, white. */
function ember(k: number) {
  const x = clamp(k, 0, 1) * 4
  const i = Math.min(3, Math.floor(x))
  return mix(FIRE[i]!, FIRE[i + 1]!, x - i)
}

/** One fireball against the ray: the density from the chord through the sphere (clipped by the world in front) and 3D noise, then its color blended over the pixel. True if it shows. */
function puff(b: Blast, dx: number, dy: number, dz: number): boolean {
  const r = fireR(b.age)
  const [cx, cy, cz] = [b.w[0], b.w[1] - EYE + 0.5 * r + b.age / BURST_MS, b.w[2]] // it rises as it ages
  const a = dx * dx + dy * dy + dz * dz
  const m = cx * dx + cy * dy + cz * dz
  const disc = m * m - a * (cx * cx + cy * cy + cz * cz - r * r)
  if (disc <= 0) return false
  const sq = Math.sqrt(disc)
  const t0 = Math.max(0, (m - sq) / a)
  const t1 = Math.min((m + sq) / a, H.t) // a crate in front hides it; the ground or a crate inside it cuts it
  if (t1 <= t0) return false
  const mid = (t0 + t1) / 2
  const [px, py, pz] = [mid * dx, EYE + mid * dy, mid * dz]
  const tick = Math.floor(b.age / 110) // the surface boils
  const noise = 0.6 * hash(Math.floor(px * 2.2) + Math.floor(pz * 2.2) * 131, Math.floor(py * 2.2) + tick * 977) +
    0.4 * hash(Math.floor(px * 5) + Math.floor(pz * 5) * 131 + 7, Math.floor(py * 5) + tick * 61)
  const dens = Math.min(1, (((t1 - t0) * Math.sqrt(a)) / (2 * r)) ** 0.6 * (0.55 + 0.9 * noise))
  const body = dens * (1 - clamp((b.age - SWELL_MS) / (BURST_MS - SWELL_MS), 0, 1)) // it thins out as smoke
  if (body < 0.18) return false
  const rgb = ember(dens * clamp(1 - b.age / 650, 0, 1)) // hot core, cooling to smoke by ~650 ms and toward the edge
  const k = clamp(body * 1.6, 0, 1)
  R += (rgb[0]! - R) * k; G += (rgb[1]! - G) * k; B += (rgb[2]! - B) * k
  GL = inkCode(body)
  return true
}

/** Does any live fireball show in this pixel (it has been shaded already)? */
function fireball(g: Game, dx: number, dy: number, dz: number): boolean {
  let on = false
  for (const b of g.blasts) if (b.age < BURST_MS && puff(b, dx, dy, dz)) on = true
  return on
}

/** A blast lights the ground and crates near it orange for its first LIGHT_MS. */
function blastLight(g: Game, t: number, dx: number, dy: number, dz: number) {
  for (const b of g.blasts) {
    if (b.age >= LIGHT_MS) continue
    const d = Math.hypot(t * dx - b.w[0], EYE + t * dy - b.w[1], t * dz - b.w[2])
    const l = (1 - b.age / LIGHT_MS) * clamp(1 - d / 7, 0, 1) ** 2 * 170
    R += l; G += l * 0.55; B += l * 0.15
  }
}

/** A blast's debris: SPARKS points thrown out ballistically from the blast point, `k` going 1 -> 0 as each fades (0.5 to 0.9 s). */
export function sparks(b: Blast): { x: number; y: number; z: number; k: number }[] {
  const seed = Math.floor(b.w[0] * 97) + Math.floor(b.w[2] * 131) * 7
  const t = b.age / 1000
  const out: { x: number; y: number; z: number; k: number }[] = []
  for (let i = 0; i < SPARKS; i++) {
    const [az, up, speed, life] = [hash(seed, i * 4) * 2 * Math.PI, hash(seed, i * 4 + 1), 4 + 6 * hash(seed, i * 4 + 2), 0.5 + 0.4 * hash(seed, i * 4 + 3)]
    const k = 1 - t / life
    if (k <= 0) continue
    out.push({
      x: b.w[0] + Math.cos(az) * speed * 0.8 * t,
      y: Math.max(0.03, b.w[1] + (0.3 + 0.9 * up) * speed * t - 0.5 * GRAV * t * t),
      z: b.w[2] + Math.sin(az) * speed * 0.8 * t,
      k,
    })
  }
  return out
}

// --- render

const GAIN = 1.35 // a character carries less ink than a block: brighten the color
const PRI = [0, 1, 2, 3, 3] // by hit kind: none, ground, crate, target, grenade

function frameFor(g: Game): Frame {
  let f = g.frame
  if (!f || f.cols !== g.cols || f.rows !== g.rows) {
    const n = g.cols * g.rows
    const p = n * 2
    f = g.frame = {
      cols: g.cols, rows: g.rows, w: g.cols, h: g.rows * 2, pix: new Int32Array(p), gl: new Uint8Array(p), pri: new Uint8Array(p),
      depth: new Float32Array(p), id: new Int32Array(p), bull: new Uint8Array(p), gun: new Uint8Array(p), gz: new Float32Array(p),
      ch: new Array<string>(n).fill(' '), col: new Array<string>(n).fill(''),
    }
  }
  return f
}

function pixelOut(g: Game, F: Frame, i: number, dx: number, dy: number, dz: number) {
  CELL = i
  shade(g, dx, dy, dz)
  const fire = g.blasts.length > 0 && fireball(g, dx, dy, dz) // over everything it is in front of
  F.pix[i] = pack(R * GAIN, G * GAIN, B * GAIN)
  F.gl[i] = GL
  F.pri[i] = fire ? 5 : PRI[H.kind]!
  const solid = H.kind === CRATE || H.kind === TARGET
  F.depth[i] = solid ? H.t : Infinity
  const target = H.kind === TARGET ? g.targets[H.ti]! : undefined
  F.id[i] = H.kind === CRATE ? H.ci + 1 : target && alive(target) ? TARGET_ID + target.id : 0
  F.bull[i] = target && H.part === 0 ? 1 : 0
}

/** The world as pixels with a depth-buffer and an id-buffer; no gun, marks or HUD. Clears the gun's buffers. */
export function renderWorld(g: Game): Frame {
  const F = frameFor(g)
  const k = camera(g)
  const s = g.shake / SHAKE_MS // a blast shakes the view: the picture jitters by up to 2 px, fading out
  const [sx, sy] = [2 * s * Math.sin(g.t * 0.11), 2 * s * Math.cos(g.t * 0.13)]
  layout(g)
  F.gun.fill(0)
  F.gz.fill(Infinity)
  for (let py = 0; py < F.h; py++) {
    const v = -(py + 0.5 - k.cy - sy) / k.f
    const dy = v * CP - SP
    const dz = v * SP + CP
    for (let px = 0; px < F.w; px++) {
      const dx = (px + 0.5 - k.cx - sx) / k.f
      trace(g, dx, dy, dz, Math.floor(px + 0.5 - sx), Math.floor((py + 0.5 - sy) / 2), true)
      pixelOut(g, F, py * F.w + px, dx, dy, dz)
    }
  }
  return F
}

/** Turns pixels into cells: of a cell's two pixels the one with the higher `pri` (the lower on a tie) gives the character and the color, `bits` bits per channel. */
export function compose(F: Frame, bits = QB): void {
  for (let y = 0; y < F.rows; y++) {
    for (let x = 0; x < F.cols; x++) {
      const top = 2 * y * F.w + x
      const p = F.pri[top]! > F.pri[top + F.w]! ? top : top + F.w
      F.col[y * F.cols + x] = hexAt(F.pix[p]!, bits)
      F.ch[y * F.cols + x] = String.fromCharCode(F.gl[p]!)
    }
  }
}

// --- play

/** The pointer at a cell position (`fine`: a sub-cell one, where the terminal reports it). */
export function setAim(g: Game, x: number, y: number, fine?: { x: number; y: number }) {
  const cx = fine?.x ?? x + 0.5
  const cy = fine?.y ?? y + 0.5
  g.aim = { x: cx, y: cy * 2 }
  g.cross = { x, y }
}

function ageTargets(g: Game, dt: number) {
  for (const t of g.targets) if (t.dead !== undefined) t.dead += dt
  g.targets = g.targets.filter(t => (t.dead ?? 0) < DROP_MS)
}

function tickFx(g: Game, dt: number) {
  for (const m of g.marks) m.ttl -= dt
  g.marks = g.marks.filter(m => m.ttl > 0)
  if (g.tracer && (g.tracer.ttl -= dt) <= 0) g.tracer = undefined
  g.kick = Math.max(0, g.kick - dt)
  g.cooldown = Math.max(0, g.cooldown - dt)
  g.shake = Math.max(0, g.shake - dt)
  for (const b of g.blasts) b.age += dt
  g.blasts = g.blasts.filter(b => b.age < SCORCH_MS)
}

/** Flight time in seconds to a point: 0.6 s up to 1.2 s at 30 m. */
const flight = (x: number, z: number) => clamp(0.6 + 0.02 * Math.hypot(x - NADE_FROM[0], z - NADE_FROM[2]), 0.6, 1.2)

/**
 * Throws a grenade from the lower right at the aim point: the launch velocity is solved for a fixed flight time under gravity, so it
 * arrives there. Aimed at a live target it goes where the target WILL be on arrival (its track at age + T) and bursts in the air
 * there (`air`). Grenades never run out.
 */
export function throwNade(g: Game): void {
  const k = camera(g)
  const a = g.aim ?? { x: k.cx, y: k.cy }
  const h = hitAt(g, a.x, a.y)
  let to: [number, number, number] = [h.w[0], Math.max(h.w[1], NADE_R), h.w[2]]
  let T = flight(to[0], to[2])
  const t = h.kind === 'target' && h.target && alive(h.target) ? h.target : undefined
  for (let i = 0; t && i < 3; i++) { // T depends on where the target is on arrival, and that on T
    const [x, y] = g.still ? [t.x, t.y] : along(t, t.age + T * 1000)
    to = [x, y, t.z]
    T = flight(x, t.z)
  }
  const v: Nade['v'] = [(to[0] - NADE_FROM[0]) / T, (to[1] - NADE_FROM[1]) / T + 0.5 * GRAV * T, (to[2] - NADE_FROM[2]) / T]
  g.nades.push({ p: [...NADE_FROM], v, t: 0, rest: -1, spin: 0, bounced: false, ...(t && { air: T * 1000 }) })
}

/** One substep of a grenade in the air: gravity, then a crate (the first bounces it, slow; a top lands it) or the ground (rest). */
function flyNade(g: Game, n: Nade, h: number) {
  n.v[1] -= GRAV * h
  n.spin += SPIN * h
  const [px, py] = [n.p[0], n.p[1]]
  const [x, y, z] = [px + n.v[0] * h, py + n.v[1] * h, n.p[2] + n.v[2] * h]
  const c = g.crates.find(o => x > o.x0 - NADE_R && x < o.x1 + NADE_R && z > o.z0 - NADE_R && z < o.z1 + NADE_R && y < o.h + NADE_R)
  let top = 0
  if (c) {
    if (py >= c.h + NADE_R) top = c.h + NADE_R // came down onto the top
    else {
      const sideX = px <= c.x0 - NADE_R || px >= c.x1 + NADE_R // else it met a z face
      const [sx, sz] = sideX ? [-1, 1] : [1, -1] // the first hit keeps a quarter of the speed, mirrored; a later one just drops
      n.v = n.bounced ? [0, n.v[1], 0] : [n.v[0] * 0.25 * sx!, n.v[1] * 0.25, n.v[2] * 0.25 * sz!]
      n.bounced = true
      n.p[1] = y
      return
    }
  }
  n.p = [x, y, z]
  const floor = top || NADE_R
  if (y <= floor) {
    n.p[1] = floor
    n.v = [0, 0, 0]
    n.rest = 0
  }
}

/** Blows the grenade up: the fireball and scorch, the shake, and every live target whose centre is within BLAST_R (in 3D) a kill. True if any. */
function explode(g: Game, n: Nade): boolean {
  g.blasts.push({ w: [n.p[0], n.p[1], n.p[2]], age: 0 })
  if (!g.still) g.shake = SHAKE_MS
  let killed = false
  for (const t of g.targets) {
    if (!alive(t) || Math.hypot(t.x - n.p[0], t.y - n.p[1], t.z - n.p[2]) > BLAST_R) continue
    kill(g, t, false, 'Grenade')
    killed = true
  }
  return killed
}

/** Is the grenade within a live target's reach (its sprite's half width in metres)? */
const touches = (g: Game, n: Nade) => g.targets.some(t => alive(t) && Math.hypot(t.x - n.p[0], t.y - n.p[1], t.z - n.p[2]) <= extent(g, t)[0])

/** Advances one grenade by `dt` ms; true if it bursts on the way: in the air at its target's arrival time, or on passing within a live target's reach. */
function advance(g: Game, n: Nade, dt: number): boolean {
  if (n.rest >= 0) {
    n.t += dt
    n.rest += dt
    return false
  }
  for (let left = dt; left > 0 && n.rest < 0; left -= SUB) {
    const h = Math.min(left, SUB)
    n.t += h
    flyNade(g, n, h / 1000)
    if (n.t >= (n.air ?? Infinity) || touches(g, n)) return true
  }
  return false
}

/** Flies, rests and fuses the grenades; true if a blast killed. */
function stepNades(g: Game, dt: number): boolean {
  let killed = false
  for (const n of g.nades) {
    if (advance(g, n, dt) || n.rest >= FUSE_LAND || n.t >= FUSE_MAX) {
      n.rest = Infinity // spent
      killed = explode(g, n) || killed
    }
  }
  g.nades = g.nades.filter(n => n.rest !== Infinity)
  return killed
}

/** Moves the round on by `dt` ms: timers, the targets (and a new one once a hit one is gone), the grenades, held-down automatic fire. True if that fire or a blast killed. */
export function step(g: Game, dt: number, rng: Rng = Math.random, still = false): boolean {
  g.t += dt
  g.still = still
  if (g.t >= ROUND_MS) { // the clock hit 0:00: a new round; kills, HS, ACC and money carry over
    Object.assign(g, freshRound(rng, g.gun))
    refill(g, rng)
    return false
  }
  ageTargets(g, dt)
  if (!still) for (const t of g.targets) if (alive(t)) { t.age += dt; place(t) }
  const blown = stepNades(g, dt)
  refill(g, rng)
  tickFx(g, dt)
  return (g.held && g.weapon.auto && fire(g) === 'hit') || blown
}

/** A kill: it flips, pays the distance bounty (+100 for a bullseye) and shows in the feed as by `by`. Not a hit: ACC counts shots only. */
function kill(g: Game, t: Target, bull: boolean, by = g.weapon.name) {
  t.dead = 0
  g.kills += 1
  const pay = bounty(t.z) + (bull ? 100 : 0)
  g.money += pay
  if (bull) g.hs += 1 // `hs` now counts bullseyes
  g.feed = [...g.feed, `you [${by}] > target${bull ? ' BULL' : ''} +$${pay}`].slice(-3)
}

/** What a shot at `h` leaves: a hit and its marker, dust on a crate or the ground, nothing in the sky. True if it hit a ring. */
function land(g: Game, h: Hit, aim: { x: number; y: number }): boolean {
  if (h.kind === 'target' && h.target !== undefined && h.ring >= 0 && alive(h.target)) {
    g.hits += 1
    kill(g, h.target, h.ring === 0)
    g.marks.push({ kind: 'hit', x: aim.x, y: aim.y, ttl: 200 })
    return true
  }
  if (h.kind === 'crate' || h.kind === 'ground') g.marks.push({ kind: 'dust', x: 0, y: 0, ttl: 500, w: h.w })
  return false
}

/** One round at the pointer (ammo never runs out): 'hit' drops the target, 'miss' leaves dust, 'idle' = no round fired. */
export function fire(g: Game): Shot {
  if (!g.aim || g.cooldown > 0) return 'idle'
  g.shots += 1
  g.kick = KICK_MS
  g.cooldown = g.weapon.gap
  const h = hitAt(g, g.aim.x, g.aim.y)
  g.tracer = { w: h.w, ttl: 90 }
  const hit = land(g, h, g.aim)
  return hit ? 'hit' : 'miss'
}

export const killPayload = (g: Game) => ({ kills: g.kills, hs: g.hs, shots: g.shots, hits: g.hits, money: g.money })

// A numeric `seed` prop makes the round repeatable (tests); without one it is Math.random.
export function seeded(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
