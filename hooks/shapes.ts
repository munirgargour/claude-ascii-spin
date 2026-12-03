import { PPK_PARTS } from './ppk-mask'

// Point-sampled 3D shapes, rotated and drawn as shaded ASCII (the donut.c method).

type Vec = [number, number, number]
// p: point on the surface, n: outward unit normal, tint: brightness multiplier (globe stripes)
type Sample = { p: Vec; n: Vec; tint: number }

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
  return samples.map(({ p, n, tint }) => ({ p: turn(p), n: turn(n), tint }))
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
    (40 * Math.PI) / 180,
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

const heart = () =>
  extrude([
    {
      outline: Array.from({ length: 80 }, (_, i): Pt => {
        const t = (i / 80) * 2 * Math.PI
        return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]
      }),
      depth: 8,
    },
  ])

const BUILDERS = { donut: torus, cube, globe, pyramid, diamond, star, heart, knife, handgun }
export type ShapeName = keyof typeof BUILDERS
export const SHAPES = Object.keys(BUILDERS) as ShapeName[]
// Shapes that keep their pose and turn only about the vertical (Y) axis.
const Y_ONLY = new Set<ShapeName>(['handgun', 'knife']) // knife rests level, edge down

const cache = new Map<ShapeName, Sample[]>()
function samples(name: ShapeName): Sample[] {
  let s = cache.get(name)
  if (!s) cache.set(name, (s = BUILDERS[name]()))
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

/** One frame of `name` at rotation angles a, b: `rows` strings of `cols` characters. */
export function renderFrame(name: ShapeName, a: number, b: number, rows = ROWS, cols = colsFor(rows)): string[] {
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
  for (const { p, n, tint } of samples(name)) {
    const r = rotate(p, ra, rb)
    const ooz = 1 / (r[2] + VIEW_DIST)
    const x = Math.floor(COLS / 2 + KX * r[0] * ooz)
    const y = Math.floor(ROWS / 2 - KY * r[1] * ooz)
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS) continue
    const i = y * COLS + x
    if (ooz <= (depth[i] ?? 0)) continue
    depth[i] = ooz
    const lum = Math.max(0, dot(rotate(n, ra, rb), LIGHT)) * tint
    chars[i] = SHADES.charAt(Math.min(SHADES.length - 1, Math.floor(lum * SHADES.length)))
  }
  const out: string[] = []
  for (let y = 0; y < ROWS; y++) out.push(chars.slice(y * COLS, (y + 1) * COLS).join(''))
  return out
}
