import type { ClientKeyEvent, ClientModule, ClientPointerEvent, JsonValue } from 'claude-code'

import {
  BLAST_R, BURST_MS, camera, compose, fire, hitAt, inkCode, KICK_MS, killPayload, newGame, pack, project, renderWorld, ROUND_MS, SCORCH_MS, seeded, setAim,
  startReload, step, throwNade,
} from './fps'
import type { Blast, Frame, Game, GunMesh } from './fps'
import { gradientColor } from './palettes'

// `/spin game`: a fixed-camera firing range in a pane. The 3D world is in fps.ts; this file is the surface
// module: input, the gun model (rasterized with a z-buffer, ASCII-shaded, and turned to the aim), the effects,
// the HUD and the composition into colored runs.

const TICK_MS = 33
const FALLBACK = { cols: 80, rows: 24 } // before the first layout
const MAX_TRIS = 30_000
const PIVOT = [0.55, -0.5, 1.5] // the grip, in camera space: right, up, forward (metres)
export const LIMITS = { yaw: (75 * Math.PI) / 180, pitch: (60 * Math.PI) / 180 } // how far the gun can turn from straight ahead
const RECOIL = { back: 0.08, rise: 0.09 } // metres along the barrel and radians of muzzle rise at the start of a kick
const KEY = unit([-0.4, 0.6, -0.7]) // the gun's key light, in camera space
const HALF = unit([KEY[0]!, KEY[1]!, KEY[2]! - 1]) // its half-vector with the view direction (0, 0, -1)
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
function unit(v: number[]) { const l = Math.hypot(...v); return v.map(c => c / l) }

// --- the gun model

type Vec = [number, number, number]
type Box = [number, number, number, number, number, number]

// A box's 8 corners are indexed by bits (x, y, z); its 6 faces as quads of corners. The corners are shared, so
// the vertex normals blend across edges and the faces shade as a gradient (a rounded, machined look).
const QUADS = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]

/** The mesh a box adds: 8 vertices and 12 triangles. */
function boxMesh(b: Box, base: number, v: number[], t: number[]) {
  for (let c = 0; c < 8; c++) v.push(b[c & 4 ? 1 : 0], b[c & 2 ? 3 : 2], b[c & 1 ? 5 : 4])
  for (const [a, b2, c, d] of QUADS) t.push(base + a!, base + b2!, base + c!, base + a!, base + c!, base + d!)
}

/** Raw float vertices to the wire format: ints 0..1023 within the bounds. */
function quantize(name: string, lengthM: number, v: number[], t: number[]): GunMesh {
  const min = [0, 1, 2].map(a => Math.min(...v.filter((_, i) => i % 3 === a)))
  const max = [0, 1, 2].map(a => Math.max(...v.filter((_, i) => i % 3 === a)))
  return { name, lengthM, min, max, t, v: v.map((c, i) => Math.round(((c - min[i % 3]!) / ((max[i % 3]! - min[i % 3]!) || 1)) * 1023)) }
}

const RIFLE_BOXES: Box[] = [
  [0.2, 0.62, 0.04, 0.13, -0.025, 0.025], // receiver
  [0.2, 0.58, 0.13, 0.145, -0.012, 0.012], // top rail
  [0.5, 0.78, 0.06, 0.115, -0.03, 0.03], // handguard
  [0.62, 0.88, 0.085, 0.105, -0.01, 0.01], // barrel
  [0.8, 0.82, 0.105, 0.13, -0.005, 0.005], // front sight
  [0.0, 0.2, 0.01, 0.11, -0.02, 0.02], // stock
  [0.26, 0.3, -0.07, 0.04, -0.02, 0.02], // grip
  [0.4, 0.45, -0.1, 0.04, -0.02, 0.02], // magazine
]

/** The built-in low-poly rifle, used when the hooks module sends no gun model. */
export const RIFLE: GunMesh = (() => {
  const v: number[] = []
  const t: number[] = []
  RIFLE_BOXES.forEach((b, i) => boxMesh(b, i * 8, v, t))
  return quantize('ak47', 0.88, v, t)
})()

const nums = (a: unknown, n: number): a is number[] => Array.isArray(a) && a.length === n && a.every(x => typeof x === 'number' && Number.isFinite(x))

const isInt = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) < hi

type Raw = Partial<Record<keyof GunMesh, unknown>>

/** Are the fields the right kinds of thing? */
const shaped = (m: Raw | null): m is Raw & GunMesh =>
  !!m && typeof m === 'object' && typeof m.name === 'string' && typeof m.lengthM === 'number' && nums(m.min, 3) && nums(m.max, 3) && Array.isArray(m.v) && Array.isArray(m.t)

/** Vertex ints within 0..1023, whole triangles, indices in range, not too many. */
function dataOk(v: number[], t: number[]) {
  const n = v.length / 3
  return Number.isInteger(n) && n >= 3 && t.length >= 3 && t.length % 3 === 0 && t.length <= MAX_TRIS && v.every(x => x >= 0 && x <= 1023) && t.every(x => isInt(x, 0, n))
}

/** The `gun` prop, trusted no further than its shape. */
export function parseGun(v: unknown): GunMesh | null {
  const m = v as Raw | null
  if (!shaped(m) || !m.v.every(x => typeof x === 'number') || !dataOk(m.v, m.t)) return null
  return { name: m.name, lengthM: m.lengthM, min: m.min, max: m.max, v: m.v, t: m.t }
}

type Rig = {
  n: number
  tris: number[]
  rel: Float32Array // vertices relative to the grip, in model units
  view: Float32Array // this frame's camera-space vertices
  scr: Float32Array // their pixel positions
  nrm: Float32Array // their camera-space normals
  tip: Vec // the muzzle tip relative to the grip
  ext: number // model length along x
}
const rigs = new WeakMap<GunMesh, Rig>()

function rigOf(m: GunMesh): Rig {
  let r = rigs.get(m)
  if (!r) {
    const n = m.v.length / 3
    const at = (a: number, f: number) => m.min[a]! + f * (m.max[a]! - m.min[a]!)
    const grip = [at(0, 0.3), at(1, 0.45), at(2, 0.5)]
    const rel = new Float32Array(n * 3)
    for (let i = 0; i < n * 3; i++) rel[i] = at(i % 3, m.v[i]! / 1023) - grip[i % 3]!
    r = { n, tris: m.t, rel, view: new Float32Array(n * 3), scr: new Float32Array(n * 2), nrm: new Float32Array(n * 3), tip: [m.max[0]! - grip[0]!, at(1, 0.62) - grip[1]!, 0], ext: m.max[0]! - m.min[0]! || 1 }
    rigs.set(m, r)
  }
  return r
}

// --- the pose: the muzzle turns to the aim point

type Pose = { p: Vec; f: Vec; u: Vec; r: Vec; s: number }

/** Camera-space point the aim ray ends at: where it hits the world, or 30 m out. */
function aimPoint(g: Game): Vec {
  const k = camera(g)
  const a = g.aim ?? { x: k.cx, y: k.cy }
  const t = hitAt(g, a.x, a.y).t
  return [((a.x - k.cx) / k.f) * t, (-(a.y - k.cy) / k.f) * t, t]
}

/** The frame (forward f, up u, right r) of a gun pointing along `d`, clamped to LIMITS, plus `rise` radians of muzzle rise. */
function orient(d: Vec, rise: number) {
  const yaw = clamp(Math.atan2(d[0], d[2]), -LIMITS.yaw, LIMITS.yaw)
  const pitch = clamp(Math.atan2(d[1], Math.hypot(d[0], d[2])), -LIMITS.pitch, LIMITS.pitch) + rise
  const f: Vec = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]
  const rl = Math.hypot(f[2], f[0])
  const r: Vec = [f[2] / rl, 0, -f[0] / rl]
  const u: Vec = [f[1] * r[2], f[2] * r[0] - f[0] * r[2], -f[1] * r[0]]
  return { f, u, r }
}

/**
 * The grip, the barrel direction and the model's scale: recoil kicks it back and raises the muzzle. The barrel axis (the
 * bore, `tip[1]` above the grip, along f) is what passes through the aim point, so the orientation is solved from the bore
 * and not the grip; turning moves the bore, so it is solved again from where it ended up.
 */
export function gunPose(g: Game, mesh: GunMesh = g.gun ?? RIFLE): Pose {
  const a = aimPoint(g)
  const rig = rigOf(mesh)
  const k = g.kick / KICK_MS
  const len = clamp(0.55 + 0.7 * mesh.lengthM, 0.75, 1.3)
  const s = len / rig.ext
  const back = RECOIL.back * k
  let q: Pose = { p: [PIVOT[0]!, PIVOT[1]!, PIVOT[2]!], f: [0, 0, 1], u: [0, 1, 0], r: [1, 0, 0], s }
  let bore: Vec = [PIVOT[0]!, PIVOT[1]! + s * rig.tip[1], PIVOT[2]!]
  for (let i = 0; i < 3; i++) {
    const o = orient([a[0] - bore[0], a[1] - bore[1], a[2] - bore[2]], RECOIL.rise * k)
    q = { ...o, p: [PIVOT[0]! - o.f[0] * back, PIVOT[1]! - o.f[1] * back, PIVOT[2]! - o.f[2] * back], s }
    bore = place(q, 0, rig.tip[1], 0)
  }
  return q
}

const place = (q: Pose, a: number, b: number, c: number): Vec => [
  q.p[0] + q.s * (a * q.f[0] + b * q.u[0] + c * q.r[0]),
  q.p[1] + q.s * (a * q.f[1] + b * q.u[1] + c * q.r[1]),
  q.p[2] + q.s * (a * q.f[2] + b * q.u[2] + c * q.r[2]),
]

/** The barrel axis in camera space: a point in the bore and the muzzle tip. */
export function barrel(g: Game): { bore: Vec; tip: Vec } {
  const mesh = g.gun ?? RIFLE
  const [a, b, c] = rigOf(mesh).tip
  const q = gunPose(g, mesh)
  return { bore: place(q, 0, b, 0), tip: place(q, a, b, c) }
}

/** The muzzle tip in pixels; null if the gun is behind the eye. */
export function muzzleTip(g: Game): { x: number; y: number } | null {
  const mesh = g.gun ?? RIFLE
  const q = gunPose(g, mesh)
  const [a, b, c] = rigOf(mesh).tip
  const p = place(q, a, b, c)
  if (p[2] < 0.1) return null
  const k = camera(g)
  return { x: k.cx + (p[0] / p[2]) * k.f, y: k.cy - (p[1] / p[2]) * k.f }
}

// --- rasterizing the gun

function transform(r: Rig, q: Pose, g: Game) {
  const k = camera(g)
  for (let i = 0; i < r.n; i++) {
    const p = place(q, r.rel[i * 3]!, r.rel[i * 3 + 1]!, r.rel[i * 3 + 2]!)
    r.view.set(p, i * 3)
    r.scr[i * 2] = k.cx + (p[0] / p[2]) * k.f
    r.scr[i * 2 + 1] = k.cy - (p[1] / p[2]) * k.f
  }
}

/** Vertex normals: the camera-facing face normals added up, then unit length. */
function normals(r: Rig) {
  r.nrm.fill(0)
  const v = r.view
  for (let t = 0; t < r.tris.length; t += 3) {
    const [a, b, c] = [r.tris[t]! * 3, r.tris[t + 1]! * 3, r.tris[t + 2]! * 3]
    const e1 = [v[b]! - v[a]!, v[b + 1]! - v[a + 1]!, v[b + 2]! - v[a + 2]!]
    const e2 = [v[c]! - v[a]!, v[c + 1]! - v[a + 1]!, v[c + 2]! - v[a + 2]!]
    let nx = e1[1]! * e2[2]! - e1[2]! * e2[1]!
    let ny = e1[2]! * e2[0]! - e1[0]! * e2[2]!
    let nz = e1[0]! * e2[1]! - e1[1]! * e2[0]!
    if (nx * v[a]! + ny * v[a + 1]! + nz * v[a + 2]! > 0) { nx = -nx; ny = -ny; nz = -nz }
    for (const i of [a, b, c]) { r.nrm[i]! += nx; r.nrm[i + 1]! += ny; r.nrm[i + 2]! += nz }
  }
}

/** Gunmetal under the key light (Lambert), with a specular highlight; (nx, ny, nz) need not be unit. Sets the pixel's color and ramp character. */
function metal(F: Frame, i: number, nx: number, ny: number, nz: number) {
  const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
  const d = Math.max(0, (nx * KEY[0]! + ny * KEY[1]! + nz * KEY[2]!) * l)
  const spec = Math.max(0, (nx * HALF[0]! + ny * HALF[1]! + nz * HALF[2]!) * l) ** 24 * 150
  const lit = 0.22 + 0.78 * d
  F.pix[i] = pack(104 * lit + spec, 112 * lit + spec, 130 * lit + spec)
  F.gl[i] = inkCode(lit + spec / 255)
}

type Tri = { v: [number, number, number]; x: number[]; y: number[]; den: number; xa: number; xb: number; ya: number; yb: number }

/** A triangle's screen corners and the pixel box it covers; null if it is edge-on or behind the eye. */
function setup(r: Rig, F: Frame, v: [number, number, number]): Tri | null {
  const x = v.map(i => r.scr[i * 2]!)
  const y = v.map(i => r.scr[i * 2 + 1]!)
  const den = (y[1]! - y[2]!) * (x[0]! - x[2]!) + (x[2]! - x[1]!) * (y[0]! - y[2]!)
  if (Math.abs(den) < 1e-6 || v.some(i => r.view[i * 3 + 2]! < 0.1)) return null
  return {
    v, x, y, den, xa: Math.max(0, Math.floor(Math.min(...x))), xb: Math.min(F.w - 1, Math.ceil(Math.max(...x))),
    ya: Math.max(0, Math.floor(Math.min(...y))), yb: Math.min(F.h - 1, Math.ceil(Math.max(...y))),
  }
}

/** One component (`o`) of a per-vertex array of stride `k`, blended by the barycentric weights. */
const blend = (arr: Float32Array, k: number, o: number, q: Tri, w: number[]) =>
  w[0]! * arr[q.v[0] * k + o]! + w[1]! * arr[q.v[1] * k + o]! + w[2]! * arr[q.v[2] * k + o]!

/** One pixel of a triangle: inside, nearer than the gun so far, then shaded from the blended normal. */
function texel(r: Rig, F: Frame, q: Tri, x: number, y: number) {
  const w0 = ((q.y[1]! - q.y[2]!) * (x + 0.5 - q.x[2]!) + (q.x[2]! - q.x[1]!) * (y + 0.5 - q.y[2]!)) / q.den
  const w1 = ((q.y[2]! - q.y[0]!) * (x + 0.5 - q.x[2]!) + (q.x[0]! - q.x[2]!) * (y + 0.5 - q.y[2]!)) / q.den
  const w = [w0, w1, 1 - w0 - w1]
  if (w[0]! < 0 || w[1]! < 0 || w[2]! < 0) return
  const z = blend(r.view, 3, 2, q, w)
  const i = y * F.w + x
  if (z >= F.gz[i]!) return
  F.gz[i] = z
  F.gun[i] = 1
  F.pri[i] = 4
  metal(F, i, blend(r.nrm, 3, 0, q, w), blend(r.nrm, 3, 1, q, w), blend(r.nrm, 3, 2, q, w))
}

function triangle(r: Rig, F: Frame, v: [number, number, number]) {
  const q = setup(r, F, v)
  if (!q) return
  for (let y = q.ya; y <= q.yb; y++) for (let x = q.xa; x <= q.xb; x++) texel(r, F, q, x, y)
}

/** The gun over the world: every triangle against the gun's own z-buffer. */
function drawGun(g: Game, F: Frame) {
  const mesh = g.gun ?? RIFLE
  const r = rigOf(mesh)
  transform(r, gunPose(g, mesh), g)
  normals(r)
  for (let t = 0; t < r.tris.length; t += 3) triangle(r, F, [r.tris[t]!, r.tris[t + 1]!, r.tris[t + 2]!])
}

// --- effects, in pixels

/** An effect pixel: color `q`, drawn as the character `c`, over everything. */
const plot = (F: Frame, x: number, y: number, q: number, c: string) => {
  const px = Math.round(x)
  const py = Math.round(y)
  if (px < 0 || py < 0 || px >= F.w || py >= F.h) return
  const i = py * F.w + px
  F.pix[i] = q
  F.gl[i] = c.charCodeAt(0)
  F.pri[i] = 5
}

function disc(F: Frame, x: number, y: number, r: number, q: number, c: string) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 0.5) plot(F, x + dx, y + dy, q, c)
}

function line(F: Frame, a: { x: number; y: number }, b: { x: number; y: number }, q: number) {
  const n = Math.min(400, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))))
  for (let i = 0; i <= n; i++) plot(F, a.x + ((b.x - a.x) * i) / (n || 1), a.y + ((b.y - a.y) * i) / (n || 1), q, '+')
}

function drawMarks(g: Game, F: Frame) {
  for (const m of g.marks) {
    if (m.kind === 'hit') {
      for (const d of [3, 4, 5]) for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) plot(F, m.x + sx! * d, m.y + sy! * d, pack(255, 255, 255), 'X')
      continue
    }
    const p = m.w && project(g, ...m.w)
    if (p) disc(F, p.x, p.y, 1 + Math.round(((500 - m.ttl) / 500) * 3), pack(224, 200, 150), '*')
  }
}

const BURST = [
  ['@', [255, 255, 255]], ['#', [255, 232, 90]], ['*', [255, 150, 40]], ['+', [230, 50, 30]], ['.', [200, 40, 20]],
] as const // from the core out: white, yellow, orange, red

const SCORCH_R = 1.2 // m

/** The scorch on the ground under a blast, over the ground pixels only, dimming over SCORCH_MS. */
function drawScorch(g: Game, F: Frame, b: Blast) {
  const [mid, near, far] = [project(g, b.w[0], 0, b.w[2]), project(g, b.w[0], 0, b.w[2] - 1), project(g, b.w[0], 0, b.w[2] + 1)]
  if (!mid || !near || !far) return
  const [rx, ry] = [SCORCH_R * mid.scale, SCORCH_R * Math.abs(near.y - far.y) * 0.5]
  const dim = 1 - b.age / SCORCH_MS
  for (let y = Math.max(0, Math.floor(mid.y - ry)); y <= Math.min(F.h - 1, mid.y + ry); y++) {
    for (let x = Math.max(0, Math.floor(mid.x - rx)); x <= Math.min(F.w - 1, mid.x + rx); x++) {
      if (F.pri[y * F.w + x] === 1 && ((x - mid.x) / rx) ** 2 + ((y - mid.y) / ry) ** 2 <= 1) plot(F, x, y, pack(70 * dim, 52 * dim, 40 * dim), ':')
    }
  }
}

/** The burst: BLAST_R metres of BURST rings that expand, hollow out from the middle and dim over BURST_MS. A crate in front hides it. */
function drawBurst(g: Game, F: Frame, b: Blast) {
  const p = project(g, ...b.w)
  const u = b.age / BURST_MS
  if (!p) return
  const r = BLAST_R * p.scale * (0.3 + 0.7 * Math.sqrt(u))
  for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.min(F.h - 1, p.y + r); y++) {
    for (let x = Math.max(0, Math.floor(p.x - r)); x <= Math.min(F.w - 1, p.x + r); x++) {
      const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) / r
      if (d > 1 || d < 0.6 * u || F.depth[y * F.w + x]! < p.z - 1) continue
      const [c, rgb] = BURST[Math.min(4, Math.floor(d * 5))]!
      plot(F, x, y, pack(rgb[0] * (1 - u), rgb[1] * (1 - u), rgb[2] * (1 - u)), c)
    }
  }
}

function drawBlasts(g: Game, F: Frame) {
  for (const b of g.blasts) {
    if (b.age < SCORCH_MS) drawScorch(g, F, b)
    if (b.age < BURST_MS) drawBurst(g, F, b)
  }
}

/** The tracer from the muzzle tip to the hit, and the flash at the tip for the first part of the kick. */
function drawShot(g: Game, F: Frame) {
  const tip = muzzleTip(g)
  if (!tip) return
  const end = g.tracer && project(g, ...g.tracer.w)
  if (end) line(F, tip, end, pack(255, 236, 160))
  if (g.kick < KICK_MS - 70) return
  disc(F, tip.x, tip.y, 3, pack(255, 190, 70), '*')
  disc(F, tip.x, tip.y, 1, pack(255, 255, 235), '@')
  for (const d of [4, 5, 6]) { plot(F, tip.x - d, tip.y, pack(255, 220, 120), '-'); plot(F, tip.x + d, tip.y, pack(255, 220, 120), '-'); plot(F, tip.x, tip.y - d, pack(255, 220, 120), '|') }
}

// --- text over the cells: HUD and crosshair

export const HUD_IDS = ['timer', 'feed', 'health', 'money', 'weapon', 'stats', 'cross'] as const
export type HudId = (typeof HUD_IDS)[number]

/** Each HUD element has its own color, drifting along the round's palette. */
export function hudColors(stops: string[], t: number): Record<HudId, string> {
  const out = {} as Record<HudId, string>
  HUD_IDS.forEach((id, i) => { out[id] = gradientColor(stops, t / 4000 + i / HUD_IDS.length) })
  return out
}

/** Text over the cells; `solid`: its spaces overwrite the world too. */
export function put(F: Frame, x: number, y: number, text: string, c: string, solid = false) {
  if (y < 0 || y >= F.rows) return
  for (let i = 0; i < text.length; i++) {
    if (x + i >= 0 && x + i < F.cols && (solid || text[i] !== ' ')) {
      const k = y * F.cols + x + i
      F.ch[k] = text[i]!
      F.col[k] = c
    }
  }
}

function drawHud(g: Game, F: Frame, col: Record<HudId, string>) {
  const last = g.rows - 1
  const left = Math.max(0, ROUND_MS - g.t)
  const clock = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`
  const gun = g.reloadLeft > 0 ? 'RELOADING' : `${g.ammo} / ${g.reserve}`
  const acc = g.shots === 0 ? 0 : Math.round((g.hits / g.shots) * 100)
  const stats = `K ${g.kills}  BULL ${g.hs}  ACC ${acc}%`
  const weapon = `${g.weapon.name}  ${gun}`
  const nades = `G ${g.grenades}`
  put(F, Math.floor((g.cols - clock.length) / 2), 0, clock, col.timer, true)
  g.feed.forEach((line, i) => put(F, g.cols - line.length, i, line, col.feed, true))
  put(F, 0, last, '+ 100', col.health, true)
  put(F, 7, last, `$ ${g.money}`, col.money, true)
  put(F, g.cols - weapon.length, last, weapon, col.weapon, true)
  put(F, g.cols - weapon.length - nades.length - 2, last, nades, g.flash > 0 && Math.floor(g.flash / 100) % 2 === 0 ? '#ff4040' : col.weapon, true) // flashes red when a throw finds none
  put(F, Math.floor((g.cols - stats.length) / 2), last, stats, col.stats, true)
}

/** A CS-style cross with a gap in the middle, at the pointer's cell. */
function drawCrosshair(g: Game, F: Frame, color: string) {
  if (!g.cross) return
  const { x, y } = g.cross
  put(F, x - 1, y, '-', color)
  put(F, x + 1, y, '-', color)
  put(F, x, y - 1, '|', color)
  put(F, x, y + 1, '|', color)
}

/** The world, gun and effects as pixels. */
function paint(g: Game): Frame {
  const F = renderWorld(g)
  drawGun(g, F)
  drawMarks(g, F)
  drawBlasts(g, F)
  drawShot(g, F)
  return F
}

/** The cells (see `compose`), the HUD and the crosshair. */
function finish(g: Game, F: Frame, bits?: number) {
  compose(F, bits)
  const col = hudColors(g.stops, g.t)
  drawHud(g, F, col)
  drawCrosshair(g, F, col.cross)
}

/** The whole frame: world, gun, effects, then the cells, the HUD and the crosshair. */
export function draw(g: Game): Frame {
  const F = paint(g)
  finish(g, F)
  return F
}

type Run = { c: string; text: string }

/** A row as runs of one color; a blank shows no ink, so it joins the run before it whatever its color. */
export function runs(F: Frame, y: number): Run[] {
  const out: Run[] = []
  for (let x = 0; x < F.cols; x++) {
    const i = y * F.cols + x
    const [c, ch] = [F.col[i]!, F.ch[i]!]
    const last = out[out.length - 1]
    if (last && (last.c === c || ch === ' ')) last.text += ch
    else out.push({ c, text: ch })
  }
  return out
}

// What the serialized tree costs beyond the text: measured on JSON.stringify of the module's tree (see the test).
const RUN_COST = 54 // a Text with a color: 53 plus a character of slack
const ROW_COST = 30 // a Box
const TREE_COST = 70 // the outer Box
export const BUDGET = 90_000 // the engine refuses a tree of more than 100000 characters

/** An upper bound of the serialized size of the tree for these rows. */
export const estimate = (rows: Run[][]) =>
  rows.reduce((n, r) => n + ROW_COST + r.reduce((m, x) => m + RUN_COST + x.c.length + x.text.length, 0), TREE_COST)

// Color depth to try, finest first: bits per channel.
const LEVELS = [5, 4, 3, 2, 1]

/**
 * The frame as rows of runs, within the budget at any pane size: coarser colors until it fits.
 * shortcut: a pane of more than ~BUDGET cells cannot fit even so, since the text alone is over; the engine's cap then applies.
 */
export function fit(g: Game, budget = BUDGET): { F: Frame; rows: Run[][] } {
  const F = paint(g)
  let rows: Run[][] = []
  for (const bits of LEVELS) {
    finish(g, F, bits)
    rows = Array.from({ length: F.rows }, (_, y) => runs(F, y))
    if (estimate(rows) <= budget) break
  }
  return { F, rows }
}

// --- the surface module

const games = new WeakMap<object, Game>() // one round per instance; the surface object is stable across calls

/** The pointer aims (and the crosshair follows); the left button fires, holding keeps an automatic firing; the right reloads. */
export function onPointer(g: Game, e: ClientPointerEvent, post: (data: JsonValue) => void) {
  if (e.type === 'leave') {
    g.cross = undefined
    g.aim = undefined
    g.held = false
    return
  }
  setAim(g, e.x, e.y, e.fine)
  if (e.type === 'up') g.held = false
  if (e.type !== 'down') return
  if (e.button === 'right') startReload(g)
  else if (e.button === 'left') {
    g.held = true
    if (fire(g) === 'hit') post(killPayload(g))
  }
}

/** r reloads; g (or G) throws a grenade at the pointer. */
export function onKey(g: Game, e: ClientKeyEvent) {
  const k = e.key.toLowerCase()
  if (k === 'r') startReload(g)
  else if (k === 'g') throwNade(g)
}

const Range: ClientModule<JsonValue, number> = (props, surface) => {
  const p = (typeof props === 'object' && props && !Array.isArray(props) ? props : {}) as { seed?: JsonValue; gun?: JsonValue }
  const rng = typeof p.seed === 'number' ? seeded(p.seed) : Math.random
  let g = games.get(surface)
  if (!g) {
    const game = (g = newGame(rng, FALLBACK.cols, FALLBACK.rows, parseGun(p.gun)))
    games.set(surface, game)
    let n = 0
    const redraw = () => surface.setState(++n)
    surface.every(TICK_MS, () => {
      if (step(game, TICK_MS, rng, surface.isMotionReduced)) surface.post(killPayload(game))
      redraw()
    })
    surface.onPointer(e => { onPointer(game, e, data => surface.post(data)); redraw() })
    surface.onKey((e: ClientKeyEvent) => { onKey(game, e); redraw() })
  }
  if (surface.columns > 0) { g.cols = surface.columns; g.rows = surface.rows }
  g.still = surface.isMotionReduced
  const { Box, Text } = surface.elements
  const { rows } = fit(g)
  return (
    <Box flexDirection="column">
      {rows.map(row => (
        <Box>{row.map(r => <Text color={r.c || undefined}>{r.text}</Text>)}</Box>
      ))}
    </Box>
  )
}

export default Range
