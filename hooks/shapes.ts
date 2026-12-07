import { PPK_PARTS } from './ppk-mask'

// Point-sampled 3D shapes, rotated and drawn as shaded ASCII (the donut.c method).

type Vec = [number, number, number]
// p: point on the surface, n: outward unit normal, tint: brightness multiplier (globe stripes)
type Sample = { p: Vec; n: Vec; tint: number; two?: boolean } // two: one-sided surface, lit from either face

export const ROWS = 48 // full size; renderFrame shrinks to fit a shorter slot
export const MIN_ROWS = 6
export const colsFor = (rows: number) => Math.round(rows * 2.5)
export const COLS = colsFor(ROWS)
// Share of the frame a shape may reach; the rest is margin, so the band's edge rows never cut a tip.
const FILL = 0.9
const SHADES = '.,-~:;=!*#$@'
const LIGHT = norm([0, 1, -1])
const VIEW_DIST = 3 // every shape fits inside radius 1

function norm(v: Vec): Vec {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function torus(): Sample[] {
  const out: Sample[] = []
  const tube = 0.35
  const ring = 0.65
  for (let t = 0; t < 2 * Math.PI; t += 0.035) {
    for (let f = 0; f < 2 * Math.PI; f += 0.01) {
      const n: Vec = [Math.cos(t) * Math.cos(f), Math.sin(t), Math.cos(t) * Math.sin(f)]
      const r = ring + tube * Math.cos(t)
      out.push({ p: [r * Math.cos(f), tube * Math.sin(t), r * Math.sin(f)], n, tint: 1 })
    }
  }
  return out
}

function globe(): Sample[] {
  const out: Sample[] = []
  for (let lat = -Math.PI / 2; lat <= Math.PI / 2; lat += 0.015) {
    for (let lon = 0; lon < 2 * Math.PI; lon += 0.015) {
      const n: Vec = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)]
      // checkered bands, otherwise a spinning sphere looks still
      const band = (Math.floor(lon / (Math.PI / 4)) + Math.floor((lat + 2) / (Math.PI / 6))) % 2
      out.push({ p: n, n, tint: band ? 1 : 0.4 })
    }
  }
  return out
}

// Any polyhedron from its triangles; normals point away from the centre.
function poly(verts: Vec[], tris: [number, number, number][]): Sample[] {
  const out: Sample[] = []
  const step = 0.0135 // dense enough for no holes at full size
  for (const [i, j, k] of tris) {
    const a = verts[i]
    const b = verts[j]
    const c = verts[k]
    if (!a || !b || !c) continue
    let n = norm(cross(sub(b, a), sub(c, a)))
    if (dot(n, a) < 0) n = [-n[0], -n[1], -n[2]]
    for (let u = 0; u <= 1; u += step) {
      for (let v = 0; u + v <= 1; v += step) {
        const w = 1 - u - v
        out.push({
          p: [a[0] * w + b[0] * u + c[0] * v, a[1] * w + b[1] * u + c[1] * v, a[2] * w + b[2] * u + c[2] * v],
          n,
          tint: 1,
        })
      }
    }
  }
  return out
}

function cube(): Sample[] {
  const s = 0.57 // half side, corners at radius ~1
  const v: Vec[] = []
  for (const x of [-s, s]) for (const y of [-s, s]) for (const z of [-s, s]) v.push([x, y, z])
  // vertex index = x*4 + y*2 + z (0 = -s, 1 = +s); two triangles per face
  const faces: [number, number, number, number][] = [
    [0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5],
  ]
  return poly(v, faces.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]] as [number, number, number][]))
}

function pyramid(): Sample[] {
  const v: Vec[] = [[0, 0.9, 0], [-0.6, -0.5, -0.6], [0.6, -0.5, -0.6], [0.6, -0.5, 0.6], [-0.6, -0.5, 0.6]]
  return poly(v, [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1], [1, 2, 3], [1, 3, 4]])
}

function diamond(): Sample[] {
  const v: Vec[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
  const tris: [number, number, number][] = []
  for (const x of [0, 1]) for (const y of [2, 3]) for (const z of [4, 5]) tris.push([x, y, z])
  return poly(v, tris)
}

// Flat outlines given thickness: front, back and side walls, all parts scaled together to radius 1.
type Pt = [number, number]
type Part = { outline: Pt[]; depth: number }

function inside([x, y]: Pt, poly: Pt[]): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!
    const [xj, yj] = poly[j]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

function extrude(parts: Part[], step = 0.01): Sample[] {
  // step 0.01 is dense enough for no holes at full size; a shape drawn larger passes a finer one
  const all = parts.flatMap(p => p.outline)
  const xs = all.map(p => p[0])
  const ys = all.map(p => p[1])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const reach = Math.max(
    ...parts.flatMap(p => p.outline.map(([x, y]) => Math.hypot(x - cx, y - cy, p.depth / 2))),
  )
  const k = 1 / reach
  const out: Sample[] = []
  for (const part of parts) {
    const pts: Pt[] = part.outline.map(([x, y]) => [(x - cx) * k, (y - cy) * k])
    const d = (part.depth * k) / 2
    let area = 0
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i]!
      const [x2, y2] = pts[(i + 1) % pts.length]!
      area += x1 * y2 - x2 * y1
    }
    const flip = area > 0 ? 1 : -1 // outward edge normals for either winding
    const px = pts.map(p => p[0])
    const py = pts.map(p => p[1])
    for (let x = Math.min(...px); x <= Math.max(...px); x += step) {
      for (let y = Math.min(...py); y <= Math.max(...py); y += step) {
        if (!inside([x, y], pts)) continue
        out.push({ p: [x, y, -d], n: [0, 0, -1], tint: 1 })
        out.push({ p: [x, y, d], n: [0, 0, 1], tint: 1 })
      }
    }
    const layers = Math.max(1, Math.ceil((2 * d) / step))
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i]!
      const [x2, y2] = pts[(i + 1) % pts.length]!
      const len = Math.hypot(x2 - x1, y2 - y1)
      if (len === 0) continue
      const n: Vec = [(flip * (y2 - y1)) / len, (-flip * (x2 - x1)) / len, 0]
      for (let s = 0; s <= len; s += step) {
        const t = s / len
        for (let j = 0; j <= layers; j++) {
          out.push({ p: [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, -d + (2 * d * j) / layers], n, tint: 1 })
        }
      }
    }
  }
  return out
}

// Combat knife in the CS:Source style: sawback spine, drop point, small lower guard, grooved handle.
const teeth: Pt[] = Array.from({ length: 11 }, (_, i): Pt => [1 + i * 0.3, i % 2 ? 0.85 : 0.6])
const knife = () =>
  extrude([
    { outline: [[0, 0.6], ...teeth, [6.5, 0.6], [9, 0.1], [7.5, -0.5], [5, -0.7], [0, -0.7]], depth: 0.15 }, // blade
    { outline: [[-0.3, -1.3], [0, -1.3], [0, 0.8], [-0.3, 0.8]], depth: 0.5 }, // guard
    {
      // handle with finger grooves underneath, pommel at the left
      outline: [[-0.3, 0.65], [-4.5, 0.7], [-5, 0.5], [-5, -0.6], [-4.6, -0.85], [-3.9, -0.7], [-3.5, -0.85], [-2.9, -0.7],
        [-2.5, -0.85], [-1.9, -0.7], [-1.5, -0.85], [-0.9, -0.7], [-0.3, -0.75]],
      depth: 0.9,
    },
  ], 0.0035) // drawn up to ~3x larger when it fills the width, so sample finer

// Turn every sample about the z axis (in the screen plane); positive tips a right-pointing shape up.
function tiltZ(samples: Sample[], angle: number): Sample[] {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const turn = ([x, y, z]: Vec): Vec => [x * c - y * s, x * s + y * c, z]
  return samples.map(s => ({ ...s, p: turn(s.p), n: turn(s.n) }))
}

// A traced side silhouette made solid: each labelled part has its own half-width and edge radius (mm),
// and its faces curve over that radius toward the outline, so edges shade round instead of flat.
type PartSpec = { half: number; round: number }
function extrudeParts(rle: string[], lengthMm: number, specs: Record<string, PartSpec>): Sample[] {
  const rows = rle.map(r => r.replace(/(\d+)(\D)/g, (_, n: string, c: string) => c.repeat(Number(n))))
  const h = rows.length
  const w = rows[0]?.length ?? 0
  const mm = lengthMm / w // mm per cell
  const spec = (x: number, y: number) => specs[rows[y]?.[x] ?? '.']

  // distance (cells) from each solid cell to the outline, by two chamfer passes
  const far = 1e9
  const dist = new Float64Array(w * h).map((_, i) => (spec(i % w, Math.floor(i / w)) ? far : 0))
  const D = Math.SQRT2
  const relax = (x: number, y: number, dx: number, dy: number, cost: number) => {
    const nx = x + dx
    const ny = y + dy
    const other = nx < 0 || ny < 0 || nx >= w || ny >= h ? 0 : dist[ny * w + nx]!
    dist[y * w + x] = Math.min(dist[y * w + x]!, other + cost)
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      relax(x, y, -1, 0, 1); relax(x, y, 0, -1, 1); relax(x, y, -1, -1, D); relax(x, y, 1, -1, D)
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      relax(x, y, 1, 0, 1); relax(x, y, 0, 1, 1); relax(x, y, 1, 1, D); relax(x, y, -1, 1, D)
    }
  }

  // half-thickness per cell (in cells): a quarter-circle rise over the part's edge radius
  const t = new Float64Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = spec(x, y)
      if (!p) continue
      const u = Math.min(1, ((dist[y * w + x]! - 0.5) * mm) / p.round)
      t[y * w + x] = (p.half / mm) * Math.sqrt(1 - (1 - Math.max(0, u)) ** 2) + 0.3
    }
  }
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : t[y * w + x]!)

  const cells: Pt[] = []
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y) > 0) cells.push([x, y])
  const k = 1 / Math.max(...cells.map(([x, y]) => Math.hypot(x - w / 2, h / 2 - y, at(x, y))))
  const out: Sample[] = []
  for (const [x, y] of cells) {
    const px = (x - w / 2) * k
    const py = (h / 2 - y) * k
    const tz = at(x, y)
    // faces at z = -t (front) and +t (back); the slope of t tilts their normals outward
    const gx = (at(x + 1, y) - at(x - 1, y)) / 2
    const gy = (at(x, y - 1) - at(x, y + 1)) / 2 // rows run down, y runs up
    out.push({ p: [px, py, -tz * k], n: norm([-gx, -gy, -1]), tint: 1 })
    out.push({ p: [px, py, tz * k], n: norm([-gx, -gy, 1]), tint: 1 })
    // walls where a neighbour is thinner (the outline, or a step down to a thinner part)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const lower = at(x + dx, y + dy)
      if (lower >= tz - 0.5) continue
      const n: Vec = [dx, -dy, 0]
      for (let z = lower; z <= tz; z += 0.7) {
        out.push({ p: [px, py, -z * k], n, tint: 1 })
        out.push({ p: [px, py, z * k], n, tint: 1 })
      }
    }
  }
  return out
}

// Walther PPK (Bond's .32): traced side outline; widths are published-spec estimates (about 25 mm across
// the grips). Held in front of you, muzzle angled up 40 degrees.
const HANDGUN_TILT = (40 * Math.PI) / 180
const handgun = () =>
  tiltZ(
    extrudeParts(PPK_PARTS, 155, {
      s: { half: 11.5, round: 6 }, // slide, rounded top
      h: { half: 4, round: 2 }, // hammer
      f: { half: 10, round: 3 }, // frame, tang, back strap
      t: { half: 4, round: 2 }, // trigger guard
      k: { half: 2.5, round: 1.5 }, // trigger
      g: { half: 12.5, round: 6 }, // grip panels, the widest part
      m: { half: 9, round: 3 }, // magazine base and finger rest
    }),
    HANDGUN_TILT,
  )

const star = () =>
  extrude([
    {
      outline: Array.from({ length: 10 }, (_, i): Pt => {
        const r = i % 2 ? 0.45 : 1
        const t = Math.PI / 2 + (i * Math.PI) / 5
        return [r * Math.cos(t), r * Math.sin(t)]
      }),
      depth: 0.3,
    },
  ])

// Centre a shape on its bounding box and scale it to radius 1.
function unit(samples: Sample[]): Sample[] {
  const lo: Vec = [Infinity, Infinity, Infinity]
  const hi: Vec = [-Infinity, -Infinity, -Infinity]
  for (const { p } of samples) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i]!, p[i]!); hi[i] = Math.max(hi[i]!, p[i]!) }
  const c: Vec = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]
  const k = 1 / Math.max(...samples.map(({ p }) => Math.hypot(...sub(p, c))))
  return samples.map(s => ({ ...s, p: [(s.p[0] - c[0]) * k, (s.p[1] - c[1]) * k, (s.p[2] - c[2]) * k] }))
}

// A surface from a formula f(u, v), u and v each 0..1; normals from its slopes.
function surface(f: (u: number, v: number) => Vec, nu: number, nv: number, two = false): Sample[] {
  const out: Sample[] = []
  const e = 1e-4
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const u = i / nu
      const v = j / nv
      const p = f(u, v)
      const n = norm(cross(sub(f(u + e, v), p), sub(f(u, v + e), p)))
      out.push({ p, n, tint: 1, two })
    }
  }
  return out
}

// A round tube of radius r around the curve c(t), t 0..1; normals point straight out from the curve.
function tube(c: (t: number) => Vec, r: number, along: number, around: number): Sample[] {
  const out: Sample[] = []
  for (let i = 0; i <= along; i++) {
    const t = i / along
    const p = c(t)
    const tan = norm(sub(c(t + 1e-4), p))
    const side = norm(cross(tan, Math.abs(tan[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]))
    const up = cross(tan, side)
    for (let j = 0; j < around; j++) {
      const a = (j / around) * 2 * Math.PI
      const n: Vec = [side[0] * Math.cos(a) + up[0] * Math.sin(a), side[1] * Math.cos(a) + up[1] * Math.sin(a), side[2] * Math.cos(a) + up[2] * Math.sin(a)]
      out.push({ p: [p[0] + r * n[0], p[1] + r * n[1], p[2] + r * n[2]], n, tint: 1 })
    }
  }
  return out
}

const TAU = 2 * Math.PI

// Trefoil knot: a tube that passes through its own loops.
const knot = () =>
  unit(tube(t => {
    const a = t * TAU
    return [Math.sin(a) + 2 * Math.sin(2 * a), Math.cos(a) - 2 * Math.cos(2 * a), -Math.sin(3 * a)]
  }, 0.45, 1400, 48))

// Coil spring, five turns along the vertical axis.
const spring = () =>
  unit(tube(t => {
    const a = t * 5 * TAU
    return [Math.cos(a), (t - 0.5) * 3.2, Math.sin(a)]
  }, 0.14, 1600, 24))

// Klein bottle, figure-8 form: closed, with no inside or outside.
const klein = () =>
  unit(surface((u, v) => {
    const a = u * TAU
    const b = v * TAU
    const r = 2 + Math.cos(a / 2) * Math.sin(b) - Math.sin(a / 2) * Math.sin(2 * b)
    return [r * Math.cos(a), Math.sin(a / 2) * Math.sin(b) + Math.cos(a / 2) * Math.sin(2 * b), r * Math.sin(a)]
  }, 500, 160, true))

const BUILDERS: Record<string, () => Sample[]> = {
  donut: torus, cube, globe, pyramid, diamond, star, knot, spring, klein, knife, handgun,
}
export type ShapeName = string
/** base: the built-in shapes; guns: models added by addGun. */
export const GROUPS = { base: Object.keys(BUILDERS), guns: [] as ShapeName[] }
export type Group = keyof typeof GROUPS
export const SHAPES: ShapeName[] = [...GROUPS.base]

/** A random shape from `pool` other than `not`, so random mode never repeats the shape it just showed. */
export function randomShape(not?: ShapeName, pool: ShapeName[] = SHAPES): ShapeName {
  const left = pool.filter(s => s !== not)
  return left[Math.floor(Math.random() * left.length)] ?? pool[0] ?? SHAPES[0]!
}
// Shapes that keep their pose and turn only about the vertical (Y) axis.
const Y_ONLY = new Set<ShapeName>(['handgun', 'knife']) // knife rests level, edge down
// A gun that fires is a shape with an entry: its barrel's tilt about Z in radians (muzzle at +x, turned up by it).
// Pistols (the handgun and every short .glb gun) have none, so they never fire.
const GUN_TILT = new Map<ShapeName, number>()

const cache = new Map<ShapeName, Sample[]>()
function samples(name: ShapeName): Sample[] {
  let s = cache.get(name)
  if (!s) {
    // a model's points run to tens of MB, so keep only the one on screen
    if (GROUPS.guns.includes(name)) for (const g of GROUPS.guns) cache.delete(g)
    cache.set(name, (s = BUILDERS[name]!()))
  }
  return s
}

function rotate(v: Vec, a: number, b: number): Vec {
  // about x by a, then y by b, then z by a/2
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(a / 2), Math.sin(a / 2)]
  const y1 = v[1] * ca - v[2] * sa
  const z1 = v[1] * sa + v[2] * ca
  const x2 = v[0] * cb + z1 * sb
  const z2 = -v[0] * sb + z1 * cb
  return [x2 * cc - y1 * sc, x2 * sc + y1 * cc, z2]
}

// How far a shape reaches on screen per unit of scale, over every angle it can turn to (x/depth, y/depth).
// A tumbling shape can point any way, so it gets the radius-1 sphere's bound in both directions.
// A Y-only shape keeps its height, so a long, level one (the knife) can be scaled up to fill the width.
const reachCache = new Map<ShapeName, { hx: number; hy: number }>()
function reach(name: ShapeName): { hx: number; hy: number } {
  let r = reachCache.get(name)
  if (r) return r
  const sphere = 1 / Math.sqrt(VIEW_DIST ** 2 - 1)
  r = { hx: sphere, hy: sphere }
  if (Y_ONLY.has(name)) {
    r = { hx: 0, hy: 0 }
    for (const { p } of samples(name)) {
      const flat = Math.hypot(p[0], p[2]) // distance from the spin axis
      r.hx = Math.max(r.hx, flat / Math.sqrt(VIEW_DIST ** 2 - flat ** 2)) // widest, at its best angle
      r.hy = Math.max(r.hy, Math.abs(p[1]) / (VIEW_DIST - flat)) // tallest, when nearest the viewer
    }
  }
  reachCache.set(name, r)
  return r
}

const BURST = [0, 200, 400] // ms into the cycle each round of a burst fires
const KICK_MS = 300 // a shot's recoil eases off over this long
const FLASH_MS = 100 // the flash and tracer show on the first frame only
const BACK = 0.1 // recoil: model units pushed back along the barrel
const RISE = 0.15 // recoil: radians the muzzle lifts

// The muzzle tip: the point furthest along the barrel. Keyed by the samples array, so it dies with `cache`.
const tipCache = new WeakMap<Sample[], Vec>()
function muzzle(s: Sample[], tilt: number): Vec {
  let tip = tipCache.get(s)
  if (!tip) {
    const d: Vec = [Math.cos(tilt), Math.sin(tilt), 0]
    let best = -Infinity
    tip = [0, 0, 0]
    for (const { p } of s) if (dot(p, d) > best) [best, tip] = [dot(p, d), p]
    tipCache.set(s, tip)
  }
  return tip
}

// A shot's recoil: back along the barrel, then the muzzle turns up, both by `k` of their full amount.
type Kick = { pt: (p: Vec) => Vec; nv: (n: Vec) => Vec; tilt: number; flash: boolean }
const NO_KICK: Kick = { pt: p => p, nv: n => n, tilt: 0, flash: false }
/** The recoil `name` is in `burstMs` after its burst began: timed from the latest round, easing from full to none at KICK_MS; none for a pistol or non-gun. */
function kickFor(name: ShapeName, burstMs?: number): Kick {
  const tilt = GUN_TILT.get(name)
  if (tilt === undefined || burstMs === undefined || burstMs < 0) return NO_KICK
  const shotMs = burstMs - Math.max(...BURST.filter(t => t <= burstMs))
  if (shotMs >= KICK_MS) return NO_KICK
  const k = 1 - shotMs / KICK_MS
  const [c, s, cr, sr] = [Math.cos(tilt), Math.sin(tilt), Math.cos(RISE * k), Math.sin(RISE * k)]
  const turn = (v: Vec): Vec => [v[0] * cr - v[1] * sr, v[0] * sr + v[1] * cr, v[2]]
  return { pt: p => turn([p[0] - c * BACK * k, p[1] - s * BACK * k, p[2]]), nv: turn, tilt, flash: shotMs < FLASH_MS }
}

type Canvas = { chars: string[]; cols: number; rows: number }
function plot({ chars, cols, rows }: Canvas, x: number, y: number, c: string) {
  if (x >= 0 && x < cols && y >= 0 && y < rows) chars[y * cols + x] = c
}

// A streak out of the barrel along the projected direction (dx, dy), as the line character that follows it.
function drawTracer(cv: Canvas, tip: [number, number], dx: number, dy: number) {
  const len = Math.max(Math.abs(dx), Math.abs(dy))
  if (len < 0.5) return // pointing at or away from the viewer
  const [ax, ay] = [Math.abs(dx), Math.abs(dy)]
  const flat = ax >= 2 * ay ? '-' : ay >= 2 * ax ? '|' : undefined
  const c = flat ?? (dx * dy > 0 ? '\\' : '/') // screen y grows down
  for (let t = 4; t < 4 + cv.cols / 3; t++) plot(cv, Math.floor(tip[0] + (dx / len) * t), Math.floor(tip[1] + (dy / len) * t), c)
}

// The range's muzzle flash (disc of '*', core of '@', '-' and '|' spikes) over the tip, after the tracer.
function drawFlash(cv: Canvas, tip: [number, number], back: [number, number]) {
  const [tx, ty] = [Math.floor(tip[0]), Math.floor(tip[1])]
  drawTracer(cv, tip, tip[0] - back[0], tip[1] - back[1])
  for (let y = -1; y <= 1; y++) for (let x = -3; x <= 3; x++) if ((x / 3) ** 2 + (y / 1.5) ** 2 <= 1) plot(cv, tx + x, ty + y, '*')
  for (let x = -1; x <= 1; x++) plot(cv, tx + x, ty, '@')
  for (let i = 4; i <= 6; i++) [-i, i].forEach(x => plot(cv, tx + x, ty, '-'))
  for (const y of [2, 3]) plot(cv, tx, ty - y, '|')
}

/**
 * One frame of `name` at rotation angles a, b: `rows` strings of `cols` characters.
 * `shotMs`: ms since a burst began (rounds at BURST); a long gun recoils for KICK_MS after each round and flashes on its first frame. Pistols never fire.
 */
export function renderFrame(name: ShapeName, a: number, b: number, rows = ROWS, cols = colsFor(rows), shotMs?: number): string[] {
  // rotate(v, 0, t) is a pure Y turn; use the faster angle so it keeps pace with the rest
  const [ra, rb] = Y_ONLY.has(name) ? [0, a] : [a, b]
  const ROWS = rows
  const COLS = cols
  const { hx, hy } = reach(name)
  // terminal cells are about twice as tall as wide, so KX = 2 KY; take the scale that fits both ways
  const KY = FILL * Math.min(ROWS / (2 * hy), COLS / (4 * hx))
  const KX = KY * 2
  const chars: string[] = new Array(ROWS * COLS).fill(' ')
  const depth: number[] = new Array(ROWS * COLS).fill(0)
  const smp = samples(name)
  const kick = kickFor(name, shotMs)
  for (const { p, n, tint, two } of smp) {
    const r = rotate(kick.pt(p), ra, rb)
    const ooz = 1 / (r[2] + VIEW_DIST)
    const x = Math.floor(COLS / 2 + KX * r[0] * ooz)
    const y = Math.floor(ROWS / 2 - KY * r[1] * ooz)
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS) continue
    const i = y * COLS + x
    if (ooz <= (depth[i] ?? 0)) continue
    depth[i] = ooz
    const facing = dot(rotate(kick.nv(n), ra, rb), LIGHT)
    const lum = (two ? Math.abs(facing) : Math.max(0, facing)) * tint
    chars[i] = SHADES.charAt(Math.min(SHADES.length - 1, Math.floor(lum * SHADES.length)))
  }
  if (kick.flash) {
    const proj = (v: Vec): [number, number] => {
      const r = rotate(kick.pt(v), ra, rb)
      const ooz = 1 / (r[2] + VIEW_DIST)
      return [COLS / 2 + KX * r[0] * ooz, ROWS / 2 - KY * r[1] * ooz]
    }
    const tip = muzzle(smp, kick.tilt)
    const back: Vec = [tip[0] - Math.cos(kick.tilt), tip[1] - Math.sin(kick.tilt), tip[2]]
    drawFlash({ chars, cols: COLS, rows: ROWS }, proj(tip), proj(back))
  }
  const out: string[] = []
  for (let y = 0; y < ROWS; y++) out.push(chars.slice(y * COLS, (y + 1) * COLS).join(''))
  return out
}

// The long, level knife fills a wide band alone; the rest repeat across it.
const NO_TILE = new Set<ShapeName>(['knife'])
const MAX_TILES = 3 // more copies squeeze each one narrower than it reads well

/** renderFrame, repeated side by side as many times as `cols` holds a natural-width frame, at most MAX_TILES. */
export function renderTiled(name: ShapeName, a: number, b: number, rows: number, cols: number, shotMs?: number): string[] {
  const n = NO_TILE.has(name) ? 1 : Math.min(MAX_TILES, Math.max(1, Math.floor(cols / colsFor(rows))))
  return renderFrame(name, a, b, rows, Math.floor(cols / n), shotMs).map(row => row.repeat(n))
}

// Gun models from binary glTF (.glb) files.

type Mesh = { verts: Vec[]; tris: [number, number, number][] }
type Mat = number[] // 4x4, column-major as glTF stores it
type Primitive = { attributes: { POSITION?: number }; indices?: number; mode?: number }
type Gltf = {
  extensionsRequired?: string[]
  scene?: number
  scenes?: { nodes?: number[] }[]
  nodes?: { mesh?: number; children?: number[]; matrix?: Mat; translation?: Vec; rotation?: number[]; scale?: Vec }[]
  meshes?: { primitives: Primitive[] }[]
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string }[]
  bufferViews?: { byteOffset?: number; byteStride?: number }[]
}
const IDENTITY: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const mul = (a: Mat, b: Mat): Mat =>
  IDENTITY.map((_, i) => {
    const [c, r] = [Math.floor(i / 4), i % 4]
    return a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!
  })
// A node's own transform: its matrix, or translation x rotation (a quaternion) x scale.
function local(n: NonNullable<Gltf['nodes']>[number]): Mat {
  if (n.matrix) return n.matrix
  const [tx, ty, tz] = n.translation ?? [0, 0, 0]
  const [x = 0, y = 0, z = 0, w = 1] = n.rotation ?? []
  const [sx, sy, sz] = n.scale ?? [1, 1, 1]
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ]
}

/** The triangles of a .glb file's default scene, every node's transform applied. Throws on what it cannot read. */
export function parseGlb(bytes: Uint8Array): Mesh {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a .glb file')
  let gltf: Gltf | undefined
  let bin = -1 // where the binary chunk's data starts
  for (let o = 12; o + 8 <= bytes.byteLength; o += 8 + dv.getUint32(o, true)) {
    const type = dv.getUint32(o + 4, true)
    if (type === 0x4e4f534a) gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(o + 8, o + 8 + dv.getUint32(o, true))))
    else if (type === 0x004e4942) bin = o + 8
  }
  if (!gltf || bin < 0) throw new Error('no JSON or binary chunk')
  if (gltf.extensionsRequired?.length) throw new Error(`needs ${gltf.extensionsRequired.join(', ')}; export it uncompressed`)
  const doc = gltf
  const SIZE: Record<number, number> = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 } // u8, u16, u32, f32
  const accessor = (i: number) => {
    const a = doc.accessors?.[i]
    const view = a?.bufferView === undefined ? undefined : doc.bufferViews?.[a.bufferView]
    const size = SIZE[a?.componentType ?? 0]
    if (!a || !view || !size) throw new Error(`accessor ${i} is sparse, empty or of an unknown type`)
    const base = bin + (view.byteOffset ?? 0) + (a.byteOffset ?? 0)
    const stride = view.byteStride ?? size * (a.type === 'VEC3' ? 3 : 1)
    const get = a.componentType === 5126 ? (p: number) => dv.getFloat32(p, true)
      : size === 1 ? (p: number) => dv.getUint8(p)
      : size === 2 ? (p: number) => dv.getUint16(p, true)
      : (p: number) => dv.getUint32(p, true)
    return { count: a.count, at: (k: number, c = 0) => get(base + k * stride + c * size) }
  }
  const mesh: Mesh = { verts: [], tris: [] }
  // one primitive's triangles, its points moved by the node's transform m
  const addPrimitive = (prim: Primitive, m: Mat) => {
    if ((prim.mode ?? 4) !== 4 || prim.attributes.POSITION === undefined) return // only plain triangle lists
    const pos = accessor(prim.attributes.POSITION)
    const first = mesh.verts.length
    for (let k = 0; k < pos.count; k++) {
      const [x, y, z] = [pos.at(k, 0), pos.at(k, 1), pos.at(k, 2)]
      mesh.verts.push([0, 1, 2].map(r => m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!) as Vec)
    }
    const idx = prim.indices === undefined ? undefined : accessor(prim.indices)
    const at = (k: number) => first + (idx ? idx.at(k) : k)
    for (let k = 0; k + 2 < (idx ?? pos).count; k += 3) mesh.tris.push([at(k), at(k + 1), at(k + 2)])
  }
  const walk = (i: number, parent: Mat, depth: number) => {
    const node = doc.nodes?.[i]
    if (!node || depth > 64) return // a malformed file could loop
    const m = mul(parent, local(node))
    for (const prim of node.mesh === undefined ? [] : (doc.meshes?.[node.mesh]?.primitives ?? [])) addPrimitive(prim, m)
    for (const c of node.children ?? []) walk(c, m, depth + 1)
  }
  for (const root of doc.scenes?.[doc.scene ?? 0]?.nodes ?? []) walk(root, IDENTITY, 0)
  if (mesh.tris.length === 0) throw new Error('no triangles')
  return mesh
}

// Points spread over a mesh's surface, scaled to radius 1; lit from either face, as a model's winding varies.
function meshSamples({ verts, tris }: Mesh): Sample[] {
  const lo: Vec = [Infinity, Infinity, Infinity]
  const hi: Vec = [-Infinity, -Infinity, -Infinity]
  for (const p of verts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i]!, p[i]!); hi[i] = Math.max(hi[i]!, p[i]!) }
  const c: Vec = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]
  let r = 0
  for (const p of verts) r = Math.max(r, Math.hypot(...sub(p, c))) // a loop: spreading 100k+ points overflows the stack
  const k = 1 / r
  const v = verts.map(p => [(p[0] - c[0]) * k, (p[1] - c[1]) * k, (p[2] - c[2]) * k] as Vec)
  const areaOf = (a: Vec, b: Vec, d: Vec) => Math.hypot(...cross(sub(b, a), sub(d, a))) / 2
  let area = 0
  for (const [i, j, l] of tris) area += areaOf(v[i]!, v[j]!, v[l]!)
  // points by area, not edge length, so long thin triangles cost no more than their size; about 250k in all
  const perArea = 250_000 / area
  const out: Sample[] = []
  let carry = 0 // fractions of a point carried on, so a run of tiny triangles still gets its share
  for (const [i, j, l] of tris) {
    const [a, b, d] = [v[i]!, v[j]!, v[l]!]
    const n = norm(cross(sub(b, a), sub(d, a)))
    carry += areaOf(a, b, d) * perArea
    for (let q = 0; q < Math.floor(carry); q++) {
      // an R2 low-discrepancy point in the unit square, folded into the triangle: even, with no clumps
      let u = (0.5 + q * 0.7548776662) % 1
      let w = (0.5 + q * 0.569840291) % 1
      if (u + w > 1) [u, w] = [1 - u, 1 - w]
      out.push({ p: [a[0] + u * (b[0] - a[0]) + w * (d[0] - a[0]), a[1] + u * (b[1] - a[1]) + w * (d[1] - a[1]), a[2] + u * (b[2] - a[2]) + w * (d[2] - a[2])], n, tint: 1, two: true })
    }
    carry -= Math.floor(carry)
  }
  return out
}

const SHORT_GUN_M = 0.5 // glTF lengths are metres: a pistol is about 0.3, an SMG 0.5 and up

/**
 * Turns a gun about Y so its barrel runs along +x, muzzle (the thinner end) to the right, as the knife lies.
 * Returns the posed points and the gun's length.
 */
export function layLevel(verts: Vec[]): { verts: Vec[]; length: number } {
  const span = (i: number) => {
    let [lo, hi] = [Infinity, -Infinity]
    for (const p of verts) [lo, hi] = [Math.min(lo, p[i]!), Math.max(hi, p[i]!)]
    return [lo, hi] as const
  }
  const [x0, x1] = span(0)
  const [z0, z1] = span(2)
  const axis = x1 - x0 >= z1 - z0 ? 0 : 2
  const [lo, hi] = axis === 0 ? [x0, x1] : [z0, z1]
  const end = (hi - lo) * 0.15
  const height = (near: (t: number) => boolean) => {
    let [lo, hi] = [Infinity, -Infinity]
    for (const p of verts) if (near(p[axis]!)) [lo, hi] = [Math.min(lo, p[1]), Math.max(hi, p[1])]
    return hi > lo ? hi - lo : 0
  }
  const s = height(t => t > hi - end) <= height(t => t < lo + end) ? 1 : -1 // 1: the muzzle is at the high end
  const turn = ([x, y, z]: Vec): Vec => (axis === 0 ? [s * x, y, s * z] : [s * z, y, -s * x])
  return { verts: verts.map(turn), length: hi - lo }
}

const LEVELED = new Map<ShapeName, { verts: Vec[]; tris: Mesh['tris']; length: number }>()

/** A gun as the range receives it: muzzle at +x, vertices quantized to 0..1023 within min..max. */
export type GunMesh = { name: string; lengthM: number; min: Vec; max: Vec; v: number[]; t: number[] }
const GUN_CHARS = 85_000 // the range's props may serialize to 90000; keep headroom for the seed

// Vertex clustering: snap points to an n-cell grid across the longest side, merge duplicates, drop collapsed triangles.
function cluster({ verts, tris }: Mesh, n: number): Mesh {
  const lo: Vec = [0, 1, 2].map(i => Math.min(...verts.map(p => p[i]!))) as Vec
  const hi: Vec = [0, 1, 2].map(i => Math.max(...verts.map(p => p[i]!))) as Vec
  const cell = Math.max(...[0, 1, 2].map(i => hi[i]! - lo[i]!)) / n || 1
  const ids = new Map<string, number>()
  const sum: Vec[] = []
  const hits: number[] = []
  const remap = verts.map(p => {
    const key = [0, 1, 2].map(i => Math.floor((p[i]! - lo[i]!) / cell)).join()
    let id = ids.get(key)
    if (id === undefined) { id = sum.length; ids.set(key, id); sum.push([0, 0, 0]); hits.push(0) }
    for (let i = 0; i < 3; i++) sum[id]![i]! += p[i]!
    hits[id]!++
    return id
  })
  const out = sum.map((s, i) => s.map(x => x / hits[i]!) as Vec)
  const seen = new Set<string>()
  const t: Mesh['tris'] = []
  for (const tri of tris) {
    const m = tri.map(i => remap[i]!) as [number, number, number]
    if (m[0] === m[1] || m[1] === m[2] || m[0] === m[2]) continue
    const key = [...m].sort((x, y) => x - y).join()
    if (!seen.has(key)) { seen.add(key); t.push(m) }
  }
  return { verts: out, tris: t }
}

function quantize(name: string, lengthM: number, { verts, tris }: Mesh): GunMesh {
  const min: Vec = [0, 1, 2].map(i => Math.min(...verts.map(p => p[i]!))) as Vec
  const max: Vec = [0, 1, 2].map(i => Math.max(...verts.map(p => p[i]!))) as Vec
  const q = (x: number, i: number) => Math.round(((x - min[i]!) / ((max[i]! - min[i]!) || 1)) * 1023)
  return { name, lengthM, min, max, v: verts.flatMap(p => p.map((x, i) => q(x, i))), t: tris.flat() }
}

/** The named loaded gun, thinned to fit the range's props, or undefined when it is not loaded. Deterministic. */
export function gunMesh(name: ShapeName): GunMesh | undefined {
  const g = LEVELED.get(name)
  if (!g) return undefined
  let out = quantize(name, g.length, g)
  for (let n = 96; JSON.stringify(out).length > GUN_CHARS && n > 2; n = Math.floor(n * 0.85)) {
    out = quantize(name, g.length, cluster(g, n))
  }
  return out
}

/**
 * Adds a .glb gun as shape `name` in the guns group, spinning only about Y: a short one is held like the
 * handgun (muzzle up 40 degrees), a long one lies level like the knife and is drawn once, not tiled.
 * A name already taken is left as it is.
 */
export function addGun(name: ShapeName, bytes: Uint8Array) {
  if (name in BUILDERS) return
  const { tris, verts } = parseGlb(bytes)
  const { verts: level, length } = layLevel(verts)
  LEVELED.set(name, { verts: level, tris, length })
  const short = length < SHORT_GUN_M
  BUILDERS[name] = () => (short ? tiltZ(meshSamples({ verts: level, tris }), HANDGUN_TILT) : meshSamples({ verts: level, tris }))
  Y_ONLY.add(name)
  if (!short) {
    GUN_TILT.set(name, 0)
    NO_TILE.add(name)
  }
  GROUPS.guns.push(name)
  SHAPES.push(name)
}
