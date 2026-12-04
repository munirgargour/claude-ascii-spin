import { gradientColor, PALETTES } from './palettes'

// The pure side of the `/spin game` range: a fixed eye at 1.6 m looking down +z (a little downward), over
// crates and pop-up targets, ray-cast per pixel and shown two pixels to a cell ('▀': color = top pixel,
// backgroundColor = bottom pixel). Randomness is a parameter, so tests drive it without mounting. The
// surface module (range.tsx) adds input, the gun, the HUD and the composition.

export type Rng = () => number
/** The gun model the hooks module sends: `v` is x,y,z ints 0..1023 quantized within min..max, +x is the muzzle. */
export type GunMesh = { name: string; lengthM: number; min: number[]; max: number[]; v: number[]; t: number[] }
/** `gap`: ms between shots; `auto`: holding the button keeps firing. */
export type Weapon = { name: string; mag: number; reserve: number; gap: number; auto: boolean }
export type Crate = { x0: number; x1: number; z0: number; z1: number; h: number; hue: number }
/** `dead`: ms since it was shot (it is dropping); absent while it is up or expiring on its own. */
export type Target = { id: number; x: number; z: number; age: number; ttl: number; dead?: number }
/** `hit`: a marker at pixel (x, y); `dust`: a puff at the world point `w`, re-projected each frame. */
export type Mark = { kind: 'hit' | 'dust'; x: number; y: number; ttl: number; w?: [number, number, number] }
export type Frame = {
  cols: number
  rows: number
  w: number // pixels across: one per cell
  h: number // pixels down: two per cell row
  pix: Int32Array // quantized color of each pixel
  depth: Float32Array // camera depth of the nearest crate or target in the pixel; Infinity = none
  id: Int32Array // 0 = nothing hittable, 1.. = crate index + 1, TARGET_ID + n = target n
  head: Uint8Array // 1 = the pixel is a target's head
  gun: Uint8Array // 1 = the pixel belongs to the gun
  gz: Float32Array // the gun's z-buffer
  ch: string[] // per cell
  col: string[]
  bg: string[]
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
  ammo: number
  reserve: number
  reloadLeft: number // ms until the magazine is full again; 0 = not reloading
  kick: number // ms of recoil left
  cooldown: number // ms until the weapon can fire again
  held: boolean // the fire button is down
  nextSpawn: number // ms
  nextId: number
  still: boolean // motion reduced
  crates: Crate[]
  targets: Target[]
  marks: Mark[]
  tracer?: { w: [number, number, number]; ttl: number }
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
  head: boolean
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
export const RELOAD_MS = 2000
export const KICK_MS = 150
export const RISE_MS = 300
export const DROP_MS = 250
export const MAX_TARGETS = 5
const EYE = 1.6
const FAR_T = 30 // where an aim ray that hits nothing is taken to end
const TARGET_ID = 100
const PITCH = (4 * Math.PI) / 180 // the view looks a little downward
const SP = Math.sin(PITCH)
const CP = Math.cos(PITCH)
const TARGET_H = 2.2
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

/** What a round resets: the clock, the world, the palette, a full magazine. */
function freshRound(rng: Rng, gun: GunMesh | null) {
  const weapon = weaponFor(gun?.name)
  const stops = pick(PALETTES, rng).stops
  const woods = Array.from({ length: HUES }, (_, i) => mix([158, 106, 60], channels(gradientColor(stops, i / HUES)), 0.22))
  const fog = mix(channels(gradientColor(stops, 0.15)), [218, 218, 228], 0.55)
  return {
    t: 0, stops, woods, fog, horizon: mix(fog, [255, 255, 255], 0.12), weapon, ammo: weapon.mag,
    reserve: weapon.reserve, reloadLeft: 0, kick: 0, cooldown: 0, nextSpawn: 300, crates: makeCrates(rng), targets: [] as Target[],
    marks: [] as Mark[], tracer: undefined,
  }
}

export function newGame(rng: Rng = Math.random, cols = 80, rows = 24, gun: GunMesh | null = null): Game {
  return { cols, rows, gun, held: false, nextId: 1, still: false, ...freshRound(rng, gun), feed: [], kills: 0, hs: 0, shots: 0, hits: 0, money: 800 }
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
const H = { kind: NONE, t: Infinity, ci: -1, ti: -1, head: false, nx: 0, ny: 1, nz: 0 } // the last trace's nearest hit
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
  H.kind = kind; H.t = slabs.tn; H.ci = ci; H.ti = ti; H.head = false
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

/** The head: a sphere of 0.2 m. */
function castHead(cx: number, cy: number, cz: number, ti: number) {
  const ox = -cx
  const oy = EYE - cy
  const oz = -cz
  const a = D.x * D.x + D.y * D.y + D.z * D.z
  const b = ox * D.x + oy * D.y + oz * D.z
  const disc = b * b - a * (ox * ox + oy * oy + oz * oz - 0.04)
  if (disc < 0) return
  const t = (-b - Math.sqrt(disc)) / a
  if (t <= 0 || t >= H.t) return
  H.kind = TARGET; H.t = t; H.ci = -1; H.ti = ti; H.head = true
  H.nx = (t * D.x - cx) / 0.2; H.ny = (EYE + t * D.y - cy) / 0.2; H.nz = (t * D.z - cz) / 0.2
}

/** A humanoid: legs, a torso and a head, sunk by `oy` while it rises or drops. */
function castTargets(targets: Target[]) {
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!
    if (Math.abs((D.x / D.z) * t.z - t.x) > 0.5) continue // the ray passes more than a body's width off it
    const oy = -(1 - standing(t)) * TARGET_H
    if (box(t.x - 0.17, t.x + 0.17, oy, oy + 0.8, t.z - 0.12, t.z + 0.12)) takeBox(TARGET, -1, i)
    if (box(t.x - 0.28, t.x + 0.28, oy + 0.8, oy + 1.5, t.z - 0.14, t.z + 0.14)) takeBox(TARGET, -1, i)
    castHead(t.x, oy + 1.72, t.z, i)
  }
}

function trace(g: Game, dx: number, dy: number, dz: number) {
  setRay(dx, dy, dz)
  H.kind = NONE; H.t = Infinity; H.ci = -1; H.ti = -1; H.head = false
  if (dy < 0) { H.kind = GROUND; H.t = -EYE / dy; H.nx = 0; H.ny = 1; H.nz = 0 }
  castCrates(g.crates)
  castTargets(g.targets)
}

const inCrate = (g: Game, x: number, z: number) => g.crates.some(c => x >= c.x0 - 0.5 && x <= c.x1 + 0.5 && z >= c.z0 - 0.5 && z <= c.z1 + 0.5)

/** What the ray through a pixel position meets, nearest first. */
export function hitAt(g: Game, px: number, py: number): Hit {
  const [dx, dy, dz] = rayAt(g, px, py)
  trace(g, dx, dy, dz)
  const t = H.kind === NONE ? FAR_T : Math.min(H.t, 80)
  const kinds = ['none', 'ground', 'crate', 'target'] as const
  return {
    kind: kinds[H.kind]!, crate: g.crates[H.ci], target: g.targets[H.ti], head: H.head, t, w: [dx * t, EYE + dy * t, dz * t],
  }
}

// --- targets

export const alive = (t: Target) => t.dead === undefined && t.age < t.ttl

/** How much of the target stands above the ground: 0 to 1; it rises, stays, then drops (shot or expired). */
export function standing(t: Target): number {
  const drop = t.dead ?? (t.age >= t.ttl ? t.age - t.ttl : undefined)
  return clamp(drop === undefined ? t.age / RISE_MS : 1 - drop / DROP_MS, 0, 1)
}

export function spawn(g: Game, rng: Rng = Math.random): void {
  for (let i = 0; i < 6; i++) {
    const z = 8 + rng() * 37
    const x = (rng() * 2 - 1) * z * 0.6
    if (inCrate(g, x, z)) continue
    // most spawns are in the open; some are left behind a crate so the player has to move around
    if (i < 5 && behindCrate(g, x, z) && rng() < 0.7) continue
    g.targets.push({ id: g.nextId++, x, z, age: 0, ttl: 1500 + rng() * 1500 })
    return
  }
}

function behindCrate(g: Game, x: number, z: number) {
  setRay(x, 1 - EYE, z)
  H.t = 1 // the point itself is at ray parameter 1
  H.ci = -1
  castCrates(g.crates)
  return H.ci >= 0
}

// --- shading: each sets R, G, B (0-255)

let R = 0
let G = 0
let B = 0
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
  const [fr, fg, fb] = g.horizon
  R = fr! + (58 - fr!) * k
  G = fg! + (104 - fg!) * k
  B = fb! + (190 - fb!) * k
  const c = (dx * SUN.x + dy * SUN.y + dz * SUN.z) / len
  if (c > 0.9993) { R = 255; G = 246; B = 214 } else if (c > 0.97) {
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

function groundColor(g: Game, x: number, z: number) {
  const n = 0.92 + 0.1 * hash(Math.floor(x * 2), Math.floor(z * 2)) + 0.06 * hash(Math.floor(x / 5), Math.floor(z / 5))
  const l = (0.38 + SUN.y * 0.6 * sunReach(g, x, z)) * n
  R = 192 * l; G = 174 * l; B = 141 * l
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
}

/** Target colors: a dark body, a lighter head, red once shot. */
function targetColor(g: Game) {
  const t = g.targets[H.ti]!
  const diffuse = Math.max(0, H.nx * SUN.x + H.ny * SUN.y + H.nz * SUN.z)
  const l = 0.5 + 0.2 * Math.max(0, H.ny) + 0.55 * diffuse
  const [r, gg, b] = t.dead !== undefined ? [230, 36, 36] : H.head ? [226, 184, 150] : [46, 52, 64]
  R = r! * l; G = gg! * l; B = b! * l
}

/** The color of the last trace's hit (or the sky), fogged by distance. */
function shade(g: Game, dx: number, dy: number, dz: number) {
  if (H.kind === NONE) return skyColor(g, dx, dy, dz)
  const t = H.t
  if (H.kind === GROUND) groundColor(g, t * dx, t * dz)
  else if (H.kind === CRATE) crateColor(g, H.ci, H.nx ? 0 : H.ny ? 1 : 2, t * dx, EYE + t * dy, t * dz)
  else targetColor(g)
  const k = 1 - Math.exp(-t * 0.02)
  R += (g.fog[0]! - R) * k; G += (g.fog[1]! - G) * k; B += (g.fog[2]! - B) * k
}

// --- render

function frameFor(g: Game): Frame {
  let f = g.frame
  if (!f || f.cols !== g.cols || f.rows !== g.rows) {
    const n = g.cols * g.rows
    const p = n * 2
    f = g.frame = {
      cols: g.cols, rows: g.rows, w: g.cols, h: g.rows * 2, pix: new Int32Array(p), depth: new Float32Array(p), id: new Int32Array(p),
      head: new Uint8Array(p), gun: new Uint8Array(p), gz: new Float32Array(p), ch: new Array<string>(n).fill('▀'),
      col: new Array<string>(n).fill(''), bg: new Array<string>(n).fill(''),
    }
  }
  return f
}

function pixelOut(g: Game, F: Frame, i: number, dx: number, dy: number, dz: number) {
  shade(g, dx, dy, dz)
  F.pix[i] = pack(R, G, B)
  const solid = H.kind === CRATE || H.kind === TARGET
  F.depth[i] = solid ? H.t : Infinity
  const target = H.kind === TARGET ? g.targets[H.ti]! : undefined
  F.id[i] = H.kind === CRATE ? H.ci + 1 : target && alive(target) ? TARGET_ID + target.id : 0
  F.head[i] = target && H.head ? 1 : 0
}

/** The world as pixels with a depth-buffer and an id-buffer; no gun, marks or HUD. Clears the gun's buffers. */
export function renderWorld(g: Game): Frame {
  const F = frameFor(g)
  const k = camera(g)
  F.gun.fill(0)
  F.gz.fill(Infinity)
  for (let py = 0; py < F.h; py++) {
    const v = -(py + 0.5 - k.cy) / k.f
    const dy = v * CP - SP
    const dz = v * SP + CP
    for (let px = 0; px < F.w; px++) {
      const dx = (px + 0.5 - k.cx) / k.f
      trace(g, dx, dy, dz)
      pixelOut(g, F, py * F.w + px, dx, dy, dz)
    }
  }
  return F
}

/**
 * Turns pixels into cells: '▀' with the top pixel as the color and the bottom one as the backgroundColor, `bits` bits per channel.
 * `flat`: one pixel per cell instead: a full block in the top pixel's color, no backgroundColor.
 */
export function compose(F: Frame, bits = QB, flat = false): void {
  for (let y = 0; y < F.rows; y++) {
    for (let x = 0; x < F.cols; x++) {
      const i = y * F.cols + x
      F.col[i] = hexAt(F.pix[2 * y * F.w + x]!, bits)
      F.bg[i] = flat ? '' : hexAt(F.pix[(2 * y + 1) * F.w + x]!, bits)
      F.ch[i] = flat ? '█' : '▀'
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

export function startReload(g: Game): void {
  if (g.reloadLeft > 0 || g.ammo >= g.weapon.mag || g.reserve === 0) return
  g.reloadLeft = RELOAD_MS
}

function finishReload(g: Game) {
  const take = Math.min(g.weapon.mag - g.ammo, g.reserve)
  g.ammo += take
  g.reserve -= take
}

function spawnTick(g: Game, dt: number, rng: Rng) {
  g.nextSpawn -= dt
  if (g.nextSpawn > 0) return
  if (g.targets.filter(alive).length < MAX_TARGETS) spawn(g, rng)
  g.nextSpawn = 600 + rng() * 900
}

function ageTargets(g: Game, dt: number) {
  for (const t of g.targets) {
    t.age += dt
    if (t.dead !== undefined) t.dead += dt
  }
  g.targets = g.targets.filter(t => (t.dead ?? 0) < DROP_MS && t.age < t.ttl + DROP_MS)
}

function tickFx(g: Game, dt: number) {
  for (const m of g.marks) m.ttl -= dt
  g.marks = g.marks.filter(m => m.ttl > 0)
  if (g.tracer && (g.tracer.ttl -= dt) <= 0) g.tracer = undefined
  g.kick = Math.max(0, g.kick - dt)
  g.cooldown = Math.max(0, g.cooldown - dt)
}

/** Moves the round on by `dt` ms: timers, spawns, expiry, the reload, held-down automatic fire. True if that fire killed. */
export function step(g: Game, dt: number, rng: Rng = Math.random, still = false): boolean {
  g.t += dt
  g.still = still
  if (g.t >= ROUND_MS) { // the clock hit 0:00: a new round; kills, HS, ACC and money carry over
    Object.assign(g, freshRound(rng, g.gun))
    return false
  }
  spawnTick(g, dt, rng)
  ageTargets(g, dt)
  tickFx(g, dt)
  if (g.reloadLeft > 0 && (g.reloadLeft -= dt) <= 0) {
    g.reloadLeft = 0
    finishReload(g)
  }
  return g.held && g.weapon.auto && fire(g) === 'hit'
}

function kill(g: Game, t: Target, hs: boolean) {
  t.dead = 0
  g.hits += 1
  g.kills += 1
  const pay = bounty(t.z) + (hs ? 100 : 0)
  g.money += pay
  if (hs) g.hs += 1
  g.feed = [...g.feed, `you [${g.weapon.name}] > target${hs ? ' HS' : ''} +$${pay}`].slice(-3)
}

/** What a shot at `h` leaves: a kill and its marker, dust on a crate or the ground, nothing in the sky. True if it killed. */
function land(g: Game, h: Hit, aim: { x: number; y: number }): boolean {
  if (h.kind === 'target' && h.target !== undefined && alive(h.target)) {
    kill(g, h.target, h.head)
    g.marks.push({ kind: 'hit', x: aim.x, y: aim.y, ttl: 200 })
    return true
  }
  if (h.kind === 'crate' || h.kind === 'ground') g.marks.push({ kind: 'dust', x: 0, y: 0, ttl: 500, w: h.w })
  return false
}

/** One round at the pointer: 'hit' drops the target, 'miss' leaves dust, 'idle' = no round fired. */
export function fire(g: Game): Shot {
  if (!g.aim || g.cooldown > 0) return 'idle'
  if (g.reloadLeft > 0 || g.ammo === 0) {
    startReload(g)
    return 'idle'
  }
  g.ammo -= 1
  g.shots += 1
  g.kick = KICK_MS
  g.cooldown = g.weapon.gap
  const h = hitAt(g, g.aim.x, g.aim.y)
  g.tracer = { w: h.w, ttl: 90 }
  const hit = land(g, h, g.aim)
  if (g.ammo === 0) startReload(g)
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
