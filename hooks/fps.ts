import { gradientColor, PALETTES } from './palettes'

// The pure side of the `/spin game` range: a fixed eye at 1.6 m looking down +z over crates and pop-up
// targets, drawn per cell with a z-buffer and an id-buffer. Randomness is a parameter, so tests drive it
// without mounting. The surface module (range.tsx) adds input, the gun, the HUD and the composition.

export type Rng = () => number
export type Weapon = { name: string; mag: number; reserve: number }
export type Gun = { name: string; rows: string[] }
export type Crate = { x0: number; x1: number; z0: number; z1: number; h: number; hue: number }
/** `dead`: ms since it was shot (it is dropping); absent while it is up or expiring on its own. */
export type Target = { id: number; x: number; z: number; age: number; ttl: number; dead?: number }
/** A short-lived mark: at a screen cell, or (with `w`) at a world point that is re-projected each frame. */
export type Mark = { x: number; y: number; ch: string; ttl: number; w?: [number, number, number] }
export type Frame = {
  cols: number
  rows: number
  ch: string[]
  col: string[]
  depth: Float32Array // camera depth of the nearest crate or target in the cell; Infinity = none
  id: Int32Array // 0 = nothing hittable, 1.. = crate index + 1, TARGET_ID + n = target n
  head: Uint8Array // 1 = the cell is a target's head
  dx: Float32Array // per column: world ray direction
  dz: Float32Array
}
export type Game = {
  cols: number
  rows: number
  t: number // ms since the round began
  stops: string[] // this round's palette
  lut: string[] // HUES x LEVELS colors of that palette, from bright to dim
  weapon: Weapon
  gun: Gun | null
  ammo: number
  reserve: number
  reloadLeft: number // ms until the magazine is full again; 0 = not reloading
  kick: number // ms of recoil left
  nextSpawn: number // ms
  nextId: number
  yaw: number // radians
  still: boolean // motion reduced
  crates: Crate[]
  targets: Target[]
  marks: Mark[]
  feed: string[]
  cross?: { x: number; y: number }
  frame?: Frame
  kills: number
  hs: number
  shots: number
  hits: number
  money: number
}
export type Shot = 'hit' | 'miss' | 'idle'
export type Hit = { kind: 'none' | 'crate' | 'target'; crate?: Crate; target?: Target; head: boolean }

const WEAPONS: Weapon[] = [
  { name: 'AK-47', mag: 30, reserve: 90 },
  { name: 'M4A1-S', mag: 20, reserve: 80 },
  { name: 'AWP', mag: 5, reserve: 30 },
  { name: 'Desert Eagle', mag: 7, reserve: 35 },
  { name: 'MP5-SD', mag: 30, reserve: 120 },
]

export const ROUND_MS = 115_000 // the round clock starts at 1:55
export const RELOAD_MS = 2000
const KICK_MS = 120
export const RISE_MS = 300
export const DROP_MS = 250
export const MAX_TARGETS = 5
const EYE = 1.6
const MAX_YAW = (25 * Math.PI) / 180
const TARGET_ID = 100
const TARGET_W = 1 // metres
const TARGET_H = 2.2
const HUES = 8
const LEVELS = 8

const pick = <T,>(list: T[], rng: Rng): T => list[Math.floor(rng() * list.length)]!
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

// --- colors

const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const shade = (hex: string, k: number) => `#${channels(hex).map(c => Math.round(c * k).toString(16).padStart(2, '0')).join('')}`

function makeLut(stops: string[]): string[] {
  const out: string[] = []
  for (let h = 0; h < HUES; h++) for (let l = 0; l < LEVELS; l++) out.push(shade(gradientColor(stops, h / HUES), 1 - l * 0.12))
  return out
}

/** Hue 0-7 of the round's palette at brightness level 0 (full) to 7 (dim). */
const tone = (g: Pick<Game, 'lut'>, hue: number, level: number) =>
  g.lut[(hue % HUES) * LEVELS + clamp(Math.floor(level), 0, LEVELS - 1)]!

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

/** With a gun model the weapon is that gun (stats of the matching built-in, else the AK-47's); else random. */
function weaponFor(gun: Gun | null, rng: Rng): Weapon {
  if (!gun) return pick(WEAPONS, rng)
  const k = norm(gun.name)
  return { ...(WEAPONS.find(w => k.includes(norm(w.name))) ?? WEAPONS[0]!), name: gun.name }
}

/** What a round resets: the clock, the world, a weapon and palette, a full magazine. */
function freshRound(rng: Rng, gun: Gun | null) {
  const weapon = weaponFor(gun, rng)
  const stops = pick(PALETTES, rng).stops
  return {
    t: 0, stops, lut: makeLut(stops), weapon, ammo: weapon.mag, reserve: weapon.reserve, reloadLeft: 0, kick: 0, nextSpawn: 300,
    crates: makeCrates(rng), targets: [] as Target[], marks: [] as Mark[],
  }
}

export function newGame(rng: Rng = Math.random, cols = 80, rows = 24, gun: Gun | null = null): Game {
  return {
    cols, rows, gun, nextId: 1, yaw: 0, still: false, ...freshRound(rng, gun), feed: [], kills: 0, hs: 0, shots: 0, hits: 0, money: 800,
  }
}

/** Kill money by distance: 300 at 8 m up to 600 at 45 m, rounded to 10. */
export const bounty = (z: number) => Math.round((300 + 300 * clamp((z - 8) / 37, 0, 1)) / 10) * 10

// --- camera

function camera(g: Pick<Game, 'cols' | 'rows' | 'yaw'>) {
  const f = g.cols * 0.72 // ~70 degrees across
  return { f, fy: f / 2, cx: g.cols / 2, hy: g.rows * 0.45, c: Math.cos(g.yaw), s: Math.sin(g.yaw) } // a cell is ~2x taller than wide
}

/** A world point on screen: cell column/row, camera depth, and cells per metre across; null if behind the eye. */
export function project(g: Pick<Game, 'cols' | 'rows' | 'yaw'>, x: number, y: number, z: number) {
  const k = camera(g)
  const zc = x * k.s + z * k.c
  if (zc < 0.1) return null
  return { x: k.cx + ((x * k.c - z * k.s) / zc) * k.f, y: k.hy + ((EYE - y) / zc) * k.fy, z: zc, scale: k.f / zc }
}

/** The world ray through the centre of a cell (the eye is at (0, EYE, 0)); its camera depth is its length. */
function rayThrough(g: Pick<Game, 'cols' | 'rows' | 'yaw'>, x: number, y: number) {
  const k = camera(g)
  const xc = (x + 0.5 - k.cx) / k.f
  return { dx: xc * k.c + k.s, dy: -(y + 0.5 - k.hy) / k.fy, dz: k.c - xc * k.s }
}

// --- crates

let hitT = 0 // the last cast's nearest hit: ray parameter (= camera depth) and face (0 side, 1 top, 2 front)
let hitFace = 0

const slabs = { tn: 0, tf: 0, face: 0 } // the running entry/exit of the crate being tested, and its entry face

/** Narrows the running interval by one axis' pair of plane hits; a later entry becomes the face. */
function slab(a: number, b: number, face: number) {
  const lo = a < b ? a : b
  const hi = a < b ? b : a
  if (lo > slabs.tn) { slabs.tn = lo; slabs.face = face }
  if (hi < slabs.tf) slabs.tf = hi
}

/** The nearest crate a ray from the eye meets (index, or -1); sets hitT and hitFace. Slab test, no allocation. */
function cast(crates: Crate[], dx: number, dy: number, dz: number): number {
  const ix = 1 / (dx || 1e-9)
  const iy = 1 / (dy || 1e-9)
  const iz = 1 / (dz || 1e-9)
  let best = -1
  let bt = Infinity
  let bf = 0
  for (let i = 0; i < crates.length; i++) {
    const c = crates[i]!
    slabs.tn = -Infinity
    slabs.tf = Infinity
    slabs.face = 0
    slab(c.x0 * ix, c.x1 * ix, 0)
    slab(-EYE * iy, (c.h - EYE) * iy, 1)
    slab(c.z0 * iz, c.z1 * iz, 2)
    if (slabs.tn <= slabs.tf && slabs.tn > 0 && slabs.tn < bt) { bt = slabs.tn; best = i; bf = slabs.face }
  }
  hitT = bt
  hitFace = bf
  return best
}

const inCrate = (g: Game, x: number, z: number) => g.crates.some(c => x >= c.x0 - 0.5 && x <= c.x1 + 0.5 && z >= c.z0 - 0.5 && z <= c.z1 + 0.5)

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
    if (i < 5 && cast(g.crates, x, 1 - EYE, z) >= 0 && hitT < 1 && rng() < 0.7) continue
    g.targets.push({ id: g.nextId++, x, z, age: 0, ttl: 1500 + rng() * 1500 })
    return
  }
}

// --- render

function frameFor(g: Game): Frame {
  let f = g.frame
  if (!f || f.cols !== g.cols || f.rows !== g.rows) {
    const n = g.cols * g.rows
    f = g.frame = {
      cols: g.cols, rows: g.rows, ch: new Array<string>(n).fill(' '), col: new Array<string>(n).fill(''),
      depth: new Float32Array(n), id: new Int32Array(n), head: new Uint8Array(n), dx: new Float32Array(g.cols), dz: new Float32Array(g.cols),
    }
  }
  return f
}

const FACE = ['▒', '░', '▓'] as const // side, top, front

/** The world ray direction of each column. */
function columnRays(g: Game, F: Frame, k: ReturnType<typeof camera>) {
  for (let x = 0; x < g.cols; x++) {
    const xc = (x + 0.5 - k.cx) / k.f
    F.dx[x] = xc * k.c + k.s
    F.dz[x] = k.c - xc * k.s
  }
}

/** A crate cell: the face's glyph, dimmer with distance (hitT / hitFace are the cast's). */
function crateCell(g: Game, F: Frame, i: number, ci: number) {
  const base = Math.min(6, Math.floor(hitT / 7))
  F.ch[i] = FACE[hitFace]!
  F.col[i] = tone(g, g.crates[ci]!.hue, hitFace === 1 ? base - 1 : hitFace === 0 ? base + 2 : base)
  F.depth[i] = hitT
  F.id[i] = ci + 1
}

/** A grid line in z ('-') or x ('.') where the cell's ground crosses a 4 m line; ' ' elsewhere. */
function gridChar(F: Frame, x: number, tg: number, tgUp: number) {
  if (tg >= 70) return ' '
  const dx = F.dx[x]!
  const dz = F.dz[x]!
  if (tgUp > 0 && Math.floor((tg * dz) / 4) !== Math.floor((tgUp * dz) / 4)) return '-'
  if (x > 0 && Math.floor((tg * dx) / 4) !== Math.floor((tg * F.dx[x - 1]!) / 4)) return '.'
  return ' '
}

/** A ground cell: the grid, fading with distance. `tg`: this row's ground depth; `tgUp`: the row above's. */
function groundCell(g: Game, F: Frame, i: number, x: number, tg: number, tgUp: number) {
  F.ch[i] = gridChar(F, x, tg, tgUp)
  F.col[i] = tone(g, 3, tg / 9)
}

/** A sky cell: dim at the top to bright at the horizon (`s` 0 to 1 down the view), a '-' on the horizon itself. */
function skyCell(g: Game, F: Frame, i: number, x: number, y: number, s: number) {
  F.ch[i] = s > 0.92 ? '-' : (x + y) & 1 ? ' ' : s > 0.6 ? ':' : '.'
  F.col[i] = tone(g, 5, 1 + (1 - s) * 5)
}

function drawRow(g: Game, F: Frame, y: number, k: ReturnType<typeof camera>) {
  const yc = -(y + 0.5 - k.hy) / k.fy
  const tg = yc < 0 ? -EYE / yc : 0 // where this row's ground is, in depth
  const up = -(y - 0.5 - k.hy) / k.fy
  const tgUp = up < 0 ? -EYE / up : 0
  const s = y / k.hy
  for (let x = 0; x < g.cols; x++) {
    const i = y * g.cols + x
    F.id[i] = 0
    F.head[i] = 0
    F.depth[i] = Infinity
    const ci = cast(g.crates, F.dx[x]!, yc, F.dz[x]!)
    if (ci >= 0) crateCell(g, F, i, ci)
    else if (yc < 0) groundCell(g, F, i, x, tg, tgUp)
    else skyCell(g, F, i, x, y, s)
  }
}

function drawWorld(g: Game, F: Frame) {
  const k = camera(g)
  columnRays(g, F, k)
  for (let y = 0; y < g.rows; y++) drawRow(g, F, y, k)
}

/** A humanoid in a w x h box: a head in the top quarter, a body below. Returns '' outside it. */
function silhouette(u: number, v: number, w: number): string {
  if (v < 0.28) return Math.abs(u - 0.5) <= Math.max(0.22, 0.5 / w + 0.001) ? '@' : ''
  return w <= 3 || Math.abs(u - 0.5) <= 0.4 ? '#' : ''
}

/** One target's cells, behind any nearer crate (the z-test); a dropping one is drawn but not hittable. */
function drawTarget(g: Game, F: Frame, t: Target) {
  const p = project(g, t.x, 0, t.z)
  if (!p) return
  const w = Math.max(2, Math.round(TARGET_W * p.scale))
  const h = Math.max(2, Math.round(TARGET_H * p.scale * 0.5))
  const x0 = Math.round(p.x - w / 2)
  const feet = Math.round(p.y) // first row below the ground line
  const top = feet - h
  const sink = Math.round((1 - standing(t)) * h)
  const col = tone(g, 0, p.z / 9)
  const id = alive(t) ? TARGET_ID + t.id : 0
  for (let y = Math.max(0, top + sink); y < Math.min(feet, g.rows); y++) {
    for (let x = Math.max(0, x0); x < Math.min(x0 + w, g.cols); x++) {
      const i = y * g.cols + x
      const ch = silhouette((x + 0.5 - x0) / w, (y - sink + 0.5 - top) / h, w)
      if (!ch || !(p.z < F.depth[i]!)) continue
      F.ch[i] = ch
      F.col[i] = col
      F.depth[i] = p.z
      F.id[i] = id
      F.head[i] = ch === '@' ? 1 : 0
    }
  }
}

function drawTargets(g: Game, F: Frame) {
  for (const t of g.targets) drawTarget(g, F, t)
}

/** The world and the targets as a frame of cells with a z-buffer and an id-buffer; no HUD, gun or marks. */
export function render(g: Game): Frame {
  const F = frameFor(g)
  drawWorld(g, F)
  drawTargets(g, F)
  return F
}

/** What a click at a cell lands on, by the id-buffer of a fresh render. */
export function pickAt(g: Game, x: number, y: number): Hit {
  const F = render(g)
  if (x < 0 || y < 0 || x >= g.cols || y >= g.rows) return { kind: 'none', head: false }
  const i = y * g.cols + x
  const id = F.id[i]!
  if (id >= TARGET_ID) {
    const target = g.targets.find(t => t.id === id - TARGET_ID)
    if (target) return { kind: 'target', target, head: F.head[i] === 1 }
  } else if (id > 0) return { kind: 'crate', crate: g.crates[id - 1], head: false }
  return { kind: 'none', head: false }
}

// --- play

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

/** The view turns toward the side the pointer nears (outer 20% of the width), capped at MAX_YAW. */
function turn(g: Game, dt: number, still: boolean) {
  const fx = g.cross ? g.cross.x / Math.max(1, g.cols - 1) : 0.5
  const want = still ? 0 : fx < 0.2 ? -(0.2 - fx) / 0.2 : fx > 0.8 ? (fx - 0.8) / 0.2 : 0
  g.yaw += (want * MAX_YAW - g.yaw) * Math.min(1, dt / 150)
}

/** Moves the round on by `dt` ms: timers, spawns, expiry, the view's yaw, the reload. `still`: motion reduced. */
export function step(g: Game, dt: number, rng: Rng = Math.random, still = false): void {
  g.t += dt
  g.still = still
  if (g.t >= ROUND_MS) { // the clock hit 0:00: a new round; kills, HS, ACC and money carry over
    Object.assign(g, freshRound(rng, g.gun))
    return
  }
  spawnTick(g, dt, rng)
  ageTargets(g, dt)
  for (const m of g.marks) m.ttl -= dt
  g.marks = g.marks.filter(m => m.ttl > 0)
  g.kick = Math.max(0, g.kick - dt)
  turn(g, dt, still)
  if (g.reloadLeft > 0 && (g.reloadLeft -= dt) <= 0) {
    g.reloadLeft = 0
    finishReload(g)
  }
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

/** Dust where the ray through a cell meets the crate or the ground (none if it flies into the sky). */
function dust(g: Game, p: Hit, x: number, y: number) {
  const r = rayThrough(g, x, y)
  const t = p.kind === 'crate' ? g.frame!.depth[y * g.cols + x]! : r.dy < 0 ? -EYE / r.dy : 0
  if (t > 0) g.marks.push({ x, y, ch: '*', ttl: 500, w: [t * r.dx, EYE + t * r.dy, t * r.dz] })
}

/** A shot at a cell: 'hit' drops the target there, 'miss' leaves dust, 'idle' = no round fired. */
export function fire(g: Game, x: number, y: number): Shot {
  if (g.reloadLeft > 0 || g.ammo === 0) {
    startReload(g)
    return 'idle'
  }
  g.ammo -= 1
  g.shots += 1
  g.kick = KICK_MS
  const p = pickAt(g, x, y)
  if (p.kind === 'target') {
    kill(g, p.target!, p.head)
    g.marks.push({ x, y, ch: 'X', ttl: 200 })
  } else dust(g, p, x, y)
  if (g.ammo === 0) startReload(g)
  return p.kind === 'target' ? 'hit' : 'miss'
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
