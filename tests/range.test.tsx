import { expect, mock, test } from 'claude-code/testing'

import {
  alive, BURST_MS, bounty, camera, fire, hitAt, KICK_MS, killPayload, MAX_TARGETS, newGame, pack, project, renderWorld, RAMP,
  ROUND_MS, seeded, setAim, spawn, SPRITES, step, throwNade, TIER_Z,
} from '../hooks/fps'
import type { Crate, Game, GunMesh, Target } from '../hooks/fps'
import { PALETTES } from '../hooks/palettes'
import Range, { barrel, BUDGET, draw, estimate, fit, gunPose, HUD_IDS, hudColors, LIMITS, muzzleTip, onKey, onPointer, parseGun, RIFLE, runs } from '../hooks/range'

const half = () => 0.5
const SEED = 1234
const COLS = 130
const ROWS = 60

const text = (g: Game) => {
  const F = draw(g)
  return Array.from({ length: F.rows }, (_, y) => F.ch.slice(y * F.cols, (y + 1) * F.cols).join(''))
}
const gun = (name: string): GunMesh => ({ ...RIFLE, name })

const DISC_Y = 1.4 // the height of a still test target's centre
const tierFor = (z: number) => TIER_Z.reduce((best, tz, i) => (Math.abs(tz - z) < Math.abs(TIER_Z[best]! - z) ? i : best), 0)
/** A target still at (x, DISC_Y, z), drawn with the sprite of the tier nearest z. */
const still = (id: number, x: number, z: number): Target =>
  ({ id, tier: tierFor(z), x, y: DISC_Y, z, cx: x, cy: DISC_Y, ax: 0, ay: 0, wx: 0.001, wy: 0.001, px: 0, py: 0, age: 0, sx: 0, sy: 0, zc: z, box: [x, x, z, z] })

// A game with no crates but those given, and one still target at (x, z) with its face to the camera. (Stepping refills to 3.)
function arena(z: number, x = 0, crates: Crate[] = [], mesh: GunMesh | null = null) {
  const g = newGame(half, COLS, ROWS, mesh)
  g.crates = crates
  const t = still(g.nextId++, x, z)
  g.targets = [t]
  return { g, t }
}

/** The pixel at the middle of sprite cell (i, j) of a target. */
function cellAt(g: Game, t: Target, i: number, j: number) {
  const sp = SPRITES[t.tier]!
  const p = project(g, t.x, t.y, t.z)!
  return { x: Math.round(p.x - sp.w / 2) + i + 0.5, y: 2 * (Math.round(p.y / 2 - sp.h / 2) + j) + 1 }
}
/** The centre cell of a target's sprite: its bullseye. */
const centerOf = (g: Game, t: Target) => cellAt(g, t, (SPRITES[t.tier]!.w - 1) / 2, (SPRITES[t.tier]!.h - 1) / 2)
/** A cell of the sprite in the outermost ring (the left end of its middle row). */
const rimOf = (g: Game, t: Target) => cellAt(g, t, 0, (SPRITES[t.tier]!.h - 1) / 2)

const aimAt = (g: Game, p: { x: number; y: number }) => setAim(g, Math.floor(p.x), Math.floor(p.y / 2), { x: p.x, y: p.y / 2 })
const down = (g: Game, post = (_: unknown) => {}) =>
  onPointer(g, { type: 'down', x: g.cross!.x, y: g.cross!.y, fine: { x: g.aim!.x, y: g.aim!.y / 2 }, button: 'left' } as never, post as never)

const wall: Crate = { x0: -3, x1: 3, z0: 10, z1: 12, h: 4, hue: 2 } // covers the middle of the view

test('projection: a farther point is nearer the horizon and smaller; +x is right; behind the eye is null', async () => {
  const g = newGame(half, COLS, ROWS)
  const near = project(g, 0, 0, 10)!
  const far = project(g, 0, 0, 30)!
  const horizon = ROWS - 0.72 * COLS * Math.tan((4 * Math.PI) / 180) // the view looks 4 degrees down
  expect(near.y > far.y && far.y > horizon).toBe(true)
  expect(far.scale < near.scale).toBe(true)
  expect(project(g, 0, 0, -5)).toBe(null)
  expect(project(g, 5, 0, 10)!.x > near.x).toBe(true)
})

test('a round has 6 to 10 crates between z=6 and z=40 and 3 targets, each at one of the 4 tier depths', async () => {
  for (let s = 1; s <= 20; s++) {
    const g = newGame(seeded(s), COLS, ROWS)
    expect(g.crates.length >= 6 && g.crates.length <= 10).toBe(true)
    expect(g.crates.every(c => c.z0 >= 6 && c.z0 <= 40)).toBe(true)
    expect(g.targets.length).toBe(3)
    expect(g.targets.every(t => t.z === TIER_Z[t.tier] && t.ax <= 6 && t.ay <= 1)).toBe(true)
  }
})

test('there are 4 tiers: farther is a smaller sprite with fewer rings, down to a ring and a bullseye', async () => {
  expect(TIER_Z.length).toBe(4)
  expect(SPRITES.length).toBe(4)
  expect(TIER_Z.every((z, i) => i === 0 || z > TIER_Z[i - 1]!)).toBe(true)
  const w = SPRITES.map(s => s.w)
  const h = SPRITES.map(s => s.h)
  expect(w).toEqual([17, 13, 9, 7])
  expect(h).toEqual([9, 7, 5, 3])
  const rings = SPRITES.map(s => Math.max(...s.ring))
  expect(rings).toEqual([3, 2, 1, 1]) // rings beyond the bullseye
  for (const s of SPRITES) {
    expect(s.art.every(row => row.length === s.w)).toBe(true)
    expect(s.ring.length).toBe(s.w * s.h)
    expect(s.ring[((s.h - 1) / 2) * s.w + (s.w - 1) / 2]).toBe(0) // the centre is the bullseye
    expect(s.art[(s.h - 1) / 2]![(s.w - 1) / 2]).toBe('@')
    expect(s.ring[0]).toBe(-1) // a corner is outside
  }
  const seen = new Set<number>()
  for (let s = 1; s <= 30; s++) newGame(seeded(s), COLS, ROWS).targets.forEach(t => seen.add(t.tier))
  expect(seen.size).toBe(4) // every tier turns up
})

test('the ring hit sets the score: an outer ring pays the bounty; the bullseye pays 100 more and is posted as BULL', async () => {
  const outer = arena(20)
  const p = rimOf(outer.g, outer.t) // the outermost ring
  aimAt(outer.g, p)
  const posts: unknown[] = []
  down(outer.g, d => posts.push(d))
  expect([outer.g.kills, outer.g.hits, outer.g.shots, outer.g.hs]).toEqual([1, 1, 1, 0])
  expect(outer.g.money).toBe(800 + bounty(20))
  expect(outer.g.feed[0]).toBe(`you [${outer.g.weapon.name}] > target +$${bounty(20)}`)
  expect(alive(outer.t)).toBe(false) // it flashes and squashes
  expect(posts).toEqual([killPayload(outer.g)])
  expect(outer.g.marks.some(m => m.kind === 'hit')).toBe(true)

  const bull = arena(20)
  aimAt(bull.g, centerOf(bull.g, bull.t))
  down(bull.g)
  expect([bull.g.hs, bull.g.money]).toEqual([1, 800 + bounty(20) + 100])
  expect(bull.g.feed[0]).toContain('BULL')
  expect(killPayload(bull.g)).toEqual({ kills: 1, hs: 1, shots: 1, hits: 1, money: bull.g.money })
})

test('a hit on the center cell counts BULL, one on an outer ring cell does not, and a cell just outside the sprite misses', async () => {
  for (const z of TIER_Z) {
    const { g, t } = arena(z)
    const sp = SPRITES[t.tier]!
    const mid = (sp.h - 1) / 2
    const c = hitAt(g, centerOf(g, t).x, centerOf(g, t).y)
    expect([c.kind, c.ring, c.target]).toEqual(['target', 0, t])
    const rim = hitAt(g, rimOf(g, t).x, rimOf(g, t).y)
    expect([rim.kind, rim.ring > 0]).toEqual(['target', true])
    for (const [i, j] of [[-1, mid], [sp.w, mid], [(sp.w - 1) / 2, -1], [(sp.w - 1) / 2, sp.h]] as const) {
      const p = cellAt(g, t, i, j)
      expect(hitAt(g, p.x, p.y).kind === 'target').toBe(false) // just outside: the world behind it
    }
    const corner = cellAt(g, t, 0, 0) // inside the box, outside the outline
    expect(hitAt(g, corner.x, corner.y).kind === 'target').toBe(false)
    aimAt(g, rimOf(g, t))
    expect(fire(g)).toBe('hit')
    expect([g.hs, g.feed[0]!.includes('BULL')]).toEqual([0, false])
    const b = arena(z)
    aimAt(b.g, centerOf(b.g, b.t))
    expect(fire(b.g)).toBe('hit')
    expect([b.g.hs, b.g.feed[0]!.includes('BULL')]).toEqual([1, true])
  }
})

test('a cell inside the outline hides what is behind it, blank or not: it hits, and it draws a target pixel', async () => {
  const { g, t } = arena(12)
  const sp = SPRITES[t.tier]!
  const at = sp.ring.findIndex((r, k) => r >= 0 && sp.art[Math.floor(k / sp.w)]![k % sp.w] === ' ')
  expect(at >= 0).toBe(true)
  const p = cellAt(g, t, at % sp.w, Math.floor(at / sp.w))
  expect(hitAt(g, p.x, p.y).kind).toBe('target')
  const F = renderWorld(g)
  expect(F.pri[Math.floor(p.y) * F.w + Math.floor(p.x)]).toBe(3)
})

test('occlusion: a target directly behind a crate is not hit by a shot at that pixel, and the crate takes it', async () => {
  const open = arena(25)
  const p = centerOf(open.g, open.t)
  aimAt(open.g, p)
  expect(fire(open.g)).toBe('hit') // the same target in the open is there to be hit
  const { g, t } = arena(25, 0, [wall])
  aimAt(g, p)
  expect(fire(g)).toBe('miss')
  expect([t.dead, g.kills, g.hits, g.shots]).toEqual([undefined, 0, 0, 1])
  expect(g.marks[0]?.kind).toBe('dust') // dust where the ray met the crate
  expect(g.marks[0]?.w![2]! < 12).toBe(true)
})

test('far targets pay more: 300 at 8 m up to 600 at 45 m', async () => {
  expect([bounty(8), bounty(26.5), bounty(45), bounty(100)]).toEqual([300, 450, 600, 600])
})

test('a shot at the sky or the ground misses; the ground leaves dust that fades; both draw a tracer', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  aimAt(g, { x: 60, y: 4 })
  expect(fire(g)).toBe('miss') // sky: nothing to puff
  expect(g.marks.length).toBe(0)
  expect(g.tracer).toBeDefined()
  step(g, 300, half)
  aimAt(g, { x: 60, y: 100 })
  expect(fire(g)).toBe('miss') // ground
  expect([g.shots, g.hits, g.kills]).toEqual([2, 0, 0])
  expect(g.marks.length).toBe(1)
  step(g, 600, half)
  expect([g.marks.length, g.tracer]).toEqual([0, undefined])
})

/** Shoots the target `t` at its center, if the shot lands (a crate may be in the way). */
function shoot(g: Game, t: Target) {
  const p = project(g, t.x, t.y, t.z)!
  aimAt(g, p)
  g.cooldown = 0
  return fire(g)
}

const live = (g: Game) => g.targets.filter(alive)

test('there are always 3 targets over a 60 s round with random hits', async () => {
  for (const seed of [11, 12, 13]) {
    const rng = seeded(seed)
    const g = newGame(rng, COLS, ROWS, RIFLE)
    expect(g.targets.length).toBe(MAX_TARGETS)
    for (let ms = 0; ms < 60_000; ms += 33) {
      if (rng() < 0.04 && live(g).length) shoot(g, live(g)[Math.floor(rng() * live(g).length)]!)
      step(g, 33, rng)
      expect(g.targets.length).toBe(MAX_TARGETS)
    }
    expect(g.kills > 5).toBe(true)
  }
})

test('each target floats left-right AND up-down over time, as a sine on its own track at a fixed depth, inside the bounds and the view', async () => {
  for (const seed of [21, 22, 23]) {
    const rng = seeded(seed)
    const g = newGame(rng, COLS, ROWS, RIFLE)
    const lo = new Map<number, number[]>()
    const hi = new Map<number, number[]>()
    for (let ms = 0; ms < 20_000; ms += 33) {
      step(g, 33, rng)
      for (const t of g.targets) {
        expect(t.wx >= (2 * Math.PI) / 9000 - 1e-9 && t.wx <= (2 * Math.PI) / 3000 + 1e-9).toBe(true) // periods of 3 to 9 s
        expect(Math.abs(t.x - t.cx) <= t.ax + 1e-9 && Math.abs(t.y - t.cy) <= t.ay + 1e-9).toBe(true)
        expect(t.ax <= 6 && t.ay <= 1 && t.z === TIER_Z[t.tier] && t.box[2] === t.z).toBe(true)
        const p = project(g, t.x, t.y, t.z)!
        const sp = SPRITES[t.tier]!
        expect(p.y / 2 - sp.h / 2 >= 0 && p.y / 2 + sp.h / 2 <= ROWS).toBe(true) // the whole sprite stays on screen vertically
        expect(p.x - sp.w / 2 >= 0 && p.x + sp.w / 2 <= COLS).toBe(true) // and across
        expect(t.y - (sp.h * t.z) / camera(g).f >= 0.2 - 1e-9).toBe(true) // floats: its edge never reaches the ground
        lo.set(t.id, [Math.min(lo.get(t.id)?.[0] ?? t.x, t.x), Math.min(lo.get(t.id)?.[1] ?? t.y, t.y)])
        hi.set(t.id, [Math.max(hi.get(t.id)?.[0] ?? t.x, t.x), Math.max(hi.get(t.id)?.[1] ?? t.y, t.y)])
      }
    }
    for (const [id, l] of lo) expect(hi.get(id)![0]! - l[0]! > 0.5 && hi.get(id)![1]! - l[1]! > 0.3).toBe(true)
  }
})

test('targets never sit inside a crate or overlap each other, over many rounds', async () => {
  for (let seed = 1; seed <= 8; seed++) {
    const rng = seeded(seed)
    const g = newGame(rng, COLS, ROWS, RIFLE)
    for (let ms = 0; ms < 40_000; ms += 100) {
      step(g, 100, rng)
      if (rng() < 0.1) shoot(g, live(g)[0]!)
      g.targets.forEach((t, i) => {
        expect(g.crates.some(c => t.x > c.x0 - 0.45 && t.x < c.x1 + 0.45 && t.z > c.z0 - 0.45 && t.z < c.z1 + 0.45)).toBe(false)
        for (const o of g.targets.slice(i + 1)) expect(Math.hypot(t.x - o.x, t.z - o.z) >= 0.9).toBe(true)
      })
    }
  }
})

test('a hit target flashes and squashes for 0.4 s, then is replaced: 3 live targets again within 0.5 s', async () => {
  const rng = seeded(31)
  const g = newGame(rng, COLS, ROWS, RIFLE)
  g.crates = []
  expect(shoot(g, g.targets[0]!)).toBe('hit')
  const t = g.targets.find(o => !alive(o))! // the one hit (another may stand in front of it)
  expect(live(g).length).toBe(MAX_TARGETS - 1)
  const [x, y, z] = [t.x, t.y, t.z]
  const rows = () => { const F = renderWorld(g); const ys = new Set<number>(); F.id.forEach((_, i) => { if (F.pri[i] === 3 && Math.abs(F.depth[i]! - t.zc) < 1e-3) ys.add(Math.floor(i / F.w / 2)) }); return ys.size }
  const full = SPRITES[t.tier]!.h
  const cols: string[] = []
  for (let ms = 0; ms < 330; ms += 33) { step(g, 33, rng); cols.push(draw(g).col.join('')) }
  expect(g.targets.includes(t)).toBe(true) // still there, flashing and shrinking
  expect(new Set(cols).size > 3).toBe(true) // the frame changes as it flashes
  expect(rows() < full).toBe(true) // squashed
  expect([t.x, t.y, t.z]).toEqual([x, y, z]) // it stays where it was hit
  for (let ms = 330; ms < 500; ms += 33) step(g, 33, rng)
  expect(g.targets.includes(t)).toBe(false)
  expect([g.targets.length, live(g).length]).toEqual([MAX_TARGETS, MAX_TARGETS])
})

test('a hit target flashes the flash color, once, then squashes toward its bottom edge', async () => {
  const { g, t } = arena(12)
  const sp = SPRITES[t.tier]!
  const p = centerOf(g, t)
  const colorAt = () => { const D = draw(g); return D.col[Math.floor(p.y / 2) * D.cols + Math.floor(p.x)]! }
  const before = colorAt()
  t.dead = 10 // the flash is on
  expect(colorAt()).not.toBe(before)
  t.dead = 0.7 * 400 // squashed to 30%: the centre cell is no longer on the sprite's middle row
  expect(hitAt(g, p.x, p.y).kind === 'target').toBe(false)
  const low = cellAt(g, t, (sp.w - 1) / 2, sp.h - 1) // the bottom row stays put
  g.cross = undefined
  expect(renderWorld(g).pri[Math.floor(low.y) * g.cols + Math.floor(low.x)]).toBe(3)
})

test('the camera is fixed: the pointer at the edge does not move the world', async () => {
  const { g } = arena(25, 0, [wall])
  const a = Array.from(renderWorld(g).id)
  for (const x of [0, COLS - 1, COLS / 2]) { aimAt(g, { x, y: 30 }); renderWorld(g) }
  expect(Array.from(renderWorld(g).id)).toEqual(a)
  expect('yaw' in g).toBe(false)
})

/** The pixels of target `t` in the id-buffer. */
const pixelsOf = (g: Game, t: Target) => {
  const F = renderWorld(g)
  const out: number[] = []
  for (let i = 0; i < F.id.length; i++) if (F.id[i] === 100 + t.id) out.push(i)
  return { F, out }
}

test('a target is its tier sprite in ASCII, centered on its position, with the bullseye in the middle, and a different color once hit', async () => {
  for (const z of TIER_Z) {
    const { g, t } = arena(z)
    const sp = SPRITES[t.tier]!
    const { F, out } = pixelsOf(g, t)
    const cells = new Set(out.map(i => Math.floor(i / F.w / 2) * F.w + (i % F.w)))
    expect(cells.size).toBe(sp.ring.filter(r => r >= 0).length) // every opaque cell, no more
    const glyphs = new Set(out.map(i => String.fromCharCode(F.gl[i]!)))
    expect(glyphs.has('@')).toBe(true)
    expect([...glyphs].every(c => sp.art.some(row => row.includes(c)))).toBe(true) // only the drawing's characters
    const bull = out.filter(i => F.bull[i])
    expect(bull.length >= 2).toBe(true)
    const xs = out.map(i => i % F.w)
    const mid = (Math.min(...xs) + Math.max(...xs) + 1) / 2
    expect(Math.abs(bull.reduce((a, i) => a + (i % F.w) + 0.5, 0) / bull.length - mid) < 1).toBe(true) // centered on the sprite
    expect(Math.abs(mid - project(g, t.x, t.y, t.z)!.x) <= 1).toBe(true) // and on the target's position
    const before = out.map(i => F.pix[i]).join()
    t.dead = 10
    const hit = pixelsOf(g, t)
    expect(hit.out.map(i => hit.F.pix[i]).join()).not.toBe(before) // flashing
  }
})

test('farther sprites are smaller on screen: the cells a target covers fall with its tier', async () => {
  const counts = TIER_Z.map(z => { const { g, t } = arena(z); const { F, out } = pixelsOf(g, t); return new Set(out.map(i => Math.floor(i / F.w / 2) * F.w + (i % F.w))).size })
  expect(counts.every((c, i) => i === 0 || c < counts[i - 1]!)).toBe(true)
})

test('a crate in front hides a target: its pixels there are the crate, and the target shows beside it', async () => {
  const front: Crate = { x0: -0.2, x1: 0.2, z0: 6, z1: 7, h: 4, hue: 2 }
  const { g, t } = arena(19, 0, [front])
  const { F, out } = pixelsOf(g, t)
  const free = arena(19).g
  const all = pixelsOf(free, free.targets[0]!).out.length
  expect(out.length > 0 && out.length < all).toBe(true) // part of it is hidden
  const p = centerOf(g, t)
  expect(F.pri[Math.floor(p.y) * F.w + Math.floor(p.x)]).toBe(2)
})

test('the cells across one target include red-ish and white-ish colors', async () => {
  const { g, t } = arena(9)
  const { F, out } = pixelsOf(g, t)
  const D = draw(g)
  const cols = new Set(out.map(i => D.col[Math.floor(i / F.w / 2) * D.cols + (i % F.w)]!))
  const rgb = [...cols].map(c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)) as [number, number, number])
  expect(rgb.some(([r, gg, b]) => r > 150 && gg < 90 && b < 90)).toBe(true) // red
  expect(rgb.some(([r, gg, b]) => r > 200 && gg > 200 && b > 200)).toBe(true) // white
})

test('the gun muzzle turns toward the pointer: right of the view the tip is further right, up it is higher', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  aimAt(g, { x: 30, y: 60 })
  const left = muzzleTip(g)!
  aimAt(g, { x: 100, y: 60 })
  const right = muzzleTip(g)!
  expect(right.x > left.x + 3).toBe(true)
  aimAt(g, { x: 65, y: 10 }) // the sky: 30 m out
  const up = muzzleTip(g)!
  aimAt(g, { x: 65, y: 110 }) // the ground, near
  const low = muzzleTip(g)!
  expect(up.y < low.y).toBe(true)
})

test('the barrel line passes the crosshair: for a 5x5 grid of pointers it ends within 1 cell of it, and the clamp is not hit', async () => {
  const g = newGame(seeded(3), COLS, ROWS, RIFLE)
  const k = camera(g)
  let worst = 0
  for (const fy of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      aimAt(g, { x: fx * COLS, y: fy * ROWS * 2 })
      const { bore, tip } = barrel(g)
      const f = gunPose(g).f
      expect(Math.abs(Math.atan2(f[0], f[2])) < LIMITS.yaw - 0.01 && Math.abs(Math.asin(f[1])) < LIMITS.pitch - 0.01).toBe(true) // not clamped
      const z = hitAt(g, g.aim!.x, g.aim!.y).t // the crosshair's distance
      const m = (z - bore[2]) / (tip[2] - bore[2])
      const p = [0, 1].map(a => bore[a]! + (tip[a]! - bore[a]!) * m)
      const err = Math.max(Math.abs(k.cx + (p[0]! / z) * k.f - g.aim!.x), Math.abs(k.cy - (p[1]! / z) * k.f - g.aim!.y) / 2)
      worst = Math.max(worst, err)
      expect(err <= 1).toBe(true)
    }
  }
  expect(worst < 0.05).toBe(true)
})

test('the gun is drawn in the bottom right, with shading (more than one color)', async () => {
  const g = newGame(half, COLS, ROWS)
  aimAt(g, { x: 65, y: 50 })
  const F = draw(g)
  let [x0, y0, n] = [Infinity, Infinity, 0]
  const seen = new Set<number>()
  for (let i = 0; i < F.gun.length; i++) {
    if (!F.gun[i]) continue
    n++
    x0 = Math.min(x0, i % F.w)
    y0 = Math.min(y0, Math.floor(i / F.w))
    seen.add(F.pix[i]!)
  }
  expect(n > 300).toBe(true)
  expect(x0 >= COLS * 0.45 && y0 >= ROWS).toBe(true) // right of 45% of the width, below the middle
  expect(seen.size > 6).toBe(true)
  expect(new Set([...F.gun.keys()].filter(i => F.gun[i]).map(i => F.gl[i])).size > 2).toBe(true) // Lambert to the ramp: several characters
})

test('weapons by name: ak47, m4a1s, mp5sd and m249 are automatic, awp is a slow bolt, deagle and unknown names are semi-automatic', async () => {
  const names = ['ak47', 'm4a1s', 'mp5sd', 'm249', 'awp', 'deagle', 'mystery']
  const w = names.map(n => newGame(half, COLS, ROWS, gun(n)).weapon)
  expect(w.map(x => x.auto)).toEqual([true, true, true, true, false, false, false])
  expect(w[4]!.gap > 1000 && w[5]!.gap < 500).toBe(true)
  expect(w[6]!.name).toBe('mystery')
  expect(newGame(half, COLS, ROWS).weapon.name).toBe('AK-47') // no model: the built-in rifle is an ak47
})

/** Holds the button for `ms` at a fixed pointer, and counts the rounds fired. */
function hold(mesh: GunMesh, ms: number) {
  const { g } = arena(60, 0, [], mesh) // out of the way: the pointer is on the ground
  g.targets = []
  aimAt(g, { x: 65, y: 100 })
  down(g)
  for (let t = 0; t < ms; t += 33) step(g, 33, half)
  return g.shots
}

test('holding the button: an automatic weapon fires several shots over time; a semi-automatic fires once per click', async () => {
  expect(hold(gun('ak47'), 500) >= 4).toBe(true)
  expect(hold(gun('deagle'), 500)).toBe(1)
  expect(hold(gun('mystery'), 500)).toBe(1)
  expect(hold(gun('awp'), 500)).toBe(1)
  const g = arena(60, 0, [], gun('ak47')).g
  aimAt(g, { x: 65, y: 100 })
  down(g)
  onPointer(g, { type: 'up', x: g.cross!.x, y: g.cross!.y } as never, () => {})
  const shots = g.shots
  for (let t = 0; t < 500; t += 33) step(g, 33, half)
  expect(g.shots).toBe(shots) // released: no more
})

test('recoil: the muzzle kicks on fire, and recovers within 150 ms', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  aimAt(g, { x: 65, y: 100 })
  const rest = muzzleTip(g)!
  fire(g)
  const kicked = muzzleTip(g)!
  expect(Math.hypot(kicked.x - rest.x, kicked.y - rest.y) > 1).toBe(true)
  expect(kicked.y < rest.y).toBe(true) // muzzle rise
  step(g, KICK_MS / 2, half)
  const mid = muzzleTip(g)!
  expect(Math.hypot(mid.x - rest.x, mid.y - rest.y) < Math.hypot(kicked.x - rest.x, kicked.y - rest.y)).toBe(true)
  step(g, KICK_MS, half)
  const after = muzzleTip(g)!
  expect(Math.hypot(after.x - rest.x, after.y - rest.y) < 0.01).toBe(true)
})

test('a shot flashes at the muzzle tip and then it is gone', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  aimAt(g, { x: 65, y: 100 })
  fire(g)
  const tip = muzzleTip(g)!
  const F = draw(g)
  expect(F.pix[Math.round(tip.y) * F.w + Math.round(tip.x)]).toBe(pack(255, 255, 235))
  step(g, 100, half)
  const G = draw(g)
  expect(G.pix[Math.round(tip.y) * G.w + Math.round(tip.x)]).not.toBe(pack(255, 255, 235))
})

test('every cell is one ASCII character in one color and has no backgroundColor; the sky and the ground differ', async () => {
  const g = newGame(half, COLS, ROWS)
  const F = draw(g)
  expect('bg' in F).toBe(false)
  expect(F.ch.every(c => c.length === 1 && ((c >= ' ' && c <= '~') || c === '∞'))).toBe(true) // ∞ is the HUD's one non-ASCII character
  expect(F.col.every(c => /^#[0-9a-f]{6}$/.test(c))).toBe(true)
  expect(F.col[0]).not.toBe(F.col[(ROWS - 3) * COLS])
  expect(new Set(F.col).size > 10).toBe(true)
  expect(new Set(F.ch).size > 8).toBe(true) // textured: sky dots, ground, planks, the ramp
  expect(JSON.stringify(busyTree(136, 59)).includes('backgroundColor')).toBe(false)
})

test('at 0:00 a new round starts: new palette, crates, clock 1:55; the weapon stays; the score carries', async () => {
  const g = newGame(half, COLS, ROWS, gun('m4a1s'))
  g.kills = 3; g.hs = 1; g.shots = 4; g.hits = 3; g.money = 1500
  g.crates = []
  spawn(g, half); g.marks.push({ kind: 'hit', x: 5, y: 5, ttl: 10_000 })
  const stops = g.stops
  step(g, ROUND_MS, () => 0) // rng 0: the first palette
  expect(g.weapon.name).toBe('M4A1-S')
  expect(g.stops).toBe(PALETTES[0]!.stops)
  expect(g.stops).not.toBe(stops)
  expect(g.t).toBe(0)
  expect([g.targets.filter(alive).length, g.targets.every(x => x.id > 3), g.marks]).toEqual([3, true, []]) // a fresh set of targets
  expect(g.crates.length >= 6).toBe(true)
  expect([g.kills, g.hs, g.shots, g.hits, g.money]).toEqual([3, 1, 4, 3, 1500])
  expect(text(g)[0]).toContain('1:55')
})

test('ammo never runs out: 3 magazines of shots in a row all fire, with no reload', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  aimAt(g, { x: 65, y: 100 })
  const n = 3 * g.weapon.mag
  for (let i = 0; i < n; i++) {
    expect(fire(g)).toBe('miss')
    step(g, g.weapon.gap, half)
  }
  expect(g.shots).toBe(n)
  expect(text(g)[ROWS - 1]).toContain(`${g.weapon.name}  ∞`)
})

test('every HUD element changes color between two times far enough apart', async () => {
  const stops = ['#ff0000', '#00ff00', '#0000ff']
  const a = hudColors(stops, 0)
  const b = hudColors(stops, 2000)
  for (const id of HUD_IDS) expect(a[id] === b[id]).toBe(false)
  expect(new Set(Object.values(a)).size).toBe(HUD_IDS.length)
})

test('the frame shows the HUD, and a gap crosshair at the pointer that goes away on leave', async () => {
  const g = newGame(half, COLS, ROWS)
  setAim(g, 20, 5)
  const t = text(g)
  expect(t[0]).toContain('1:55')
  expect(t[ROWS - 1]).toContain('+ 100')
  expect(t[ROWS - 1]).toContain('$ 800')
  expect(t[ROWS - 1]).toContain(`${g.weapon.name}  ∞`)
  expect(t[ROWS - 1]).toContain('K 0  BULL 0  ACC 0%')
  expect([t[5]![19], t[5]![21], t[4]![20], t[6]![20]]).toEqual(['-', '-', '|', '|'])
  expect(draw(g).col[5 * COLS + 19]).toBe(hudColors(g.stops, g.t).cross)
  onPointer(g, { type: 'leave', x: 0, y: 0 } as never, () => {})
  expect([text(g)[5]![19], text(g)[5]![21], text(g)[4]![20], text(g)[6]![20]]).not.toEqual(['-', '-', '|', '|'])
})

test('a seed repeats a round', async () => {
  const a = newGame(seeded(SEED))
  const b = newGame(seeded(SEED))
  expect([a.weapon, a.crates]).toEqual([b.weapon, b.crates])
  expect(seeded(SEED)() === seeded(SEED + 1)()).toBe(false)
})

test('parseGun accepts a well-formed model, rejects bad ones; the built-in rifle is well-formed and small', async () => {
  expect(parseGun(JSON.parse(JSON.stringify(RIFLE)))?.name).toBe('ak47')
  expect(JSON.stringify({ seed: 1, gun: RIFLE }).length < 90_000).toBe(true)
  expect(parseGun(null)).toBe(null)
  expect(parseGun({ name: 'x', rows: ['a'] })).toBe(null) // the old text format
  expect(parseGun({ ...RIFLE, t: [0, 1, 9999] })).toBe(null)
  expect(parseGun({ ...RIFLE, v: [...RIFLE.v.slice(0, 5)] })).toBe(null)
  expect(parseGun({ ...RIFLE, v: RIFLE.v.map(() => 2000) })).toBe(null)
})

// FNV-1a over everything a frame holds: glyphs and colors
function frameHash(g: Game) {
  const F = draw(g)
  let h = 0x811c9dc5
  const eat = (s: string) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0 }
  eat(F.ch.join('') + F.col.join(''))
  return h.toString(16)
}

test('a seeded frame is the same frame, and it includes a target', async () => {
  const rng = seeded(7)
  const g = newGame(rng, COLS, ROWS, RIFLE)
  setAim(g, 65, 30)
  for (let i = 0; i < 40; i++) step(g, 100, rng)
  const F = renderWorld(g)
  expect(g.targets.some(t => F.id.includes(100 + t.id))).toBe(true)
  expect(frameHash(g)).toBe('23807cb9')
})

test('a seeded frame shows each tier drawn out as its sprite: the drawing in the cells, legible, floating with no post', async () => {
  for (const z of TIER_Z) {
    const g = newGame(half, COLS, ROWS)
    g.crates = []
    const t = still(99, 0, z)
    g.targets = [t]
    const sp = SPRITES[t.tier]!
    const D = draw(g)
    const crop = (c: { ch: string[] }) => sp.art.map((row, j) => [...row].map((_, i) => {
      const k = j * sp.w + i
      const p = cellAt(g, t, i, j)
      return sp.ring[k]! >= 0 ? c.ch[Math.floor(p.y / 2) * D.cols + Math.floor(p.x)]! : ' '
    }).join(''))
    expect(crop(D)).toEqual(sp.art.map((row, j) => [...row].map((ch, i) => (sp.ring[j * sp.w + i]! >= 0 ? ch : ' ')).join('')))
  }
})

test('a frame at 130x60 with a 1500-triangle gun draws in under 16 ms, in under 4000 Text runs', async () => {
  // a long tube along +x: 30 segments of 25 sides = 1500 triangles
  const v: number[] = []
  const t: number[] = []
  const [seg, sides] = [30, 25]
  for (let i = 0; i <= seg; i++) for (let j = 0; j < sides; j++) v.push(i * 0.03, Math.sin((j / sides) * 6.2832) * 0.05, Math.cos((j / sides) * 6.2832) * 0.05)
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < sides; j++) {
      const [a, b] = [i * sides + j, i * sides + ((j + 1) % sides)]
      t.push(a, b, a + sides, b, b + sides, a + sides)
    }
  }
  const mn = [0, 1, 2].map(a => Math.min(...v.filter((_, i) => i % 3 === a)))
  const mx = [0, 1, 2].map(a => Math.max(...v.filter((_, i) => i % 3 === a)))
  const mesh: GunMesh = { name: 'tube', lengthM: 0.9, min: mn, max: mx, t, v: v.map((c, i) => Math.round(((c - mn[i % 3]!) / (mx[i % 3]! - mn[i % 3]!)) * 1023)) }
  expect(mesh.t.length / 3).toBe(1500)
  expect(parseGun(mesh)).not.toBe(null)
  const g = newGame(seeded(3), COLS, ROWS, mesh)
  setAim(g, 65, 30)
  for (let i = 0; i < 6; i++) spawn(g, seeded(i))
  for (const x of g.targets) x.age = 1000
  draw(g) // warm up and allocate the buffers
  const n = 40
  const start = performance.now()
  for (let i = 0; i < n; i++) draw(g)
  const ms = (performance.now() - start) / n
  expect(ms < 16).toBe(true)
  const F = draw(g)
  let count = 0
  for (let y = 0; y < F.rows; y++) count += runs(F, y).length
  expect(count < 4000).toBe(true)
})

// --- grenades

/** A game with open ground, no crates, and three targets far off to the side (so none is refilled and none is near a blast). */
function field(crates: Crate[] = []) {
  const g = arena(40, 14, crates).g
  g.targets.push(...[1, 2].map(i => arena(40, 14 + i * 3).t))
  g.targets.forEach((t, i) => { t.id = 50 + i })
  return g
}
const keyG = (g: Game, key = 'g') => onKey(g, { key } as never)
const stepFor = (g: Game, ms: number, until = () => false) => { for (let t = 0; t < ms && !until(); t += 10) step(g, 10, half) }

test('g throws a grenade and so does G; throws are not shots', async () => {
  const g = field()
  aimAt(g, { x: 65, y: 100 })
  keyG(g, 'g')
  expect(g.nades.length).toBe(1)
  onKey(g, { key: 'G', shift: true } as never)
  expect([g.nades.length, g.shots, g.hits]).toEqual([2, 0, 0])
  expect(text(g)[ROWS - 1]).toContain('K 0  BULL 0  ACC 0%')
})

test('the grenade lands within 0.5 m of the aim point on open ground, near and far', async () => {
  for (const [x, y] of [[65, 100], [30, 90], [100, 75], [65, 82]]) {
    const g = field()
    aimAt(g, { x: x!, y: y! })
    const w = hitAt(g, g.aim!.x, g.aim!.y).w
    expect(w[1]).toBe(0)
    throwNade(g)
    const n = g.nades[0]!
    stepFor(g, 1700, () => n.rest >= 0)
    expect(n.rest >= 0).toBe(true)
    expect(Math.hypot(n.p[0] - w[0], n.p[2] - w[2]) < 0.5).toBe(true)
    expect(Math.abs(n.p[1] - 0.12) < 1e-9).toBe(true) // it rests on the ground
  }
})

test('its path is an arc under gravity: the peak is higher than both ends, and it spins in the air', async () => {
  const g = field()
  aimAt(g, { x: 65, y: 64 }) // far ground
  throwNade(g)
  const n = g.nades[0]!
  const ys = [n.p[1]]
  while (n.rest < 0 && ys.length < 400) { step(g, 10, half); ys.push(n.p[1]) }
  const peak = Math.max(...ys)
  expect(peak > ys[0]! + 0.5 && peak > ys[ys.length - 1]! + 0.5).toBe(true)
  expect(ys.indexOf(peak) > 0 && ys.indexOf(peak) < ys.length - 1).toBe(true)
  expect(n.spin > 3).toBe(true)
  expect(n.t >= 600 && n.t <= 1250).toBe(true) // the flight time is 0.6 to 1.2 s
})

test('it bounces once off a crate, slowly, then rests on the ground', async () => {
  const g = field([wall])
  aimAt(g, { x: 65, y: 40 }) // the wall's face
  expect(hitAt(g, g.aim!.x, g.aim!.y).kind).toBe('crate')
  throwNade(g)
  const n = g.nades[0]!
  let v = 0
  while (!n.bounced && n.rest < 0) { v = Math.hypot(...n.v); step(g, 10, half) }
  expect(n.bounced).toBe(true)
  expect(Math.hypot(n.v[0], n.v[2]) < 0.3 * v).toBe(true) // most of its speed is gone
  expect(n.v[2] <= 0).toBe(true) // back toward the thrower
  stepFor(g, 1700, () => n.rest >= 0)
  expect([n.rest >= 0, n.p[1]]).toEqual([true, 0.12])
  expect(n.p[2] < wall.z0).toBe(true) // in front of the wall
})

test('it explodes 0.3 s after landing, or 1.8 s after the throw, whichever is first', async () => {
  const g = field()
  aimAt(g, { x: 65, y: 100 })
  throwNade(g)
  stepFor(g, 1700, () => g.nades[0]!.rest >= 0)
  step(g, 250, half)
  expect([g.nades.length, g.blasts.length]).toEqual([1, 0])
  step(g, 100, half)
  expect([g.nades.length, g.blasts.length]).toEqual([0, 1])
  expect(g.shake > 0).toBe(true)
  const h = field()
  h.nades.push({ p: [0, 80, 20], v: [0, 0, 0], t: 1790, rest: -1, spin: 0, bounced: false }) // still falling at 1.8 s
  step(h, 5, half)
  expect(h.blasts.length).toBe(0)
  step(h, 10, half)
  expect([h.nades.length, h.blasts.length]).toEqual([0, 1])
})

test('a target within 3 m of the blast is hit (a kill with the bounty, no BULL, posted), one at 4 m is not; motion reduced: no shake', async () => {
  for (const still of [false, true]) {
    const g = field()
    g.still = still
    aimAt(g, { x: 65, y: 100 })
    throwNade(g)
    stepFor(g, 1700, () => g.nades[0]!.rest >= 0)
    const [bx, bz] = [g.nades[0]!.p[0], g.nades[0]!.p[2]]
    const [near, far] = [arena(bz, bx + 2).t, arena(bz, bx + 4).t]
    g.targets = [near, far, g.targets[2]!]
    const posted: boolean[] = []
    for (let t = 0; t < 400; t += 10) posted.push(step(g, 10, half, still))
    expect([near.dead !== undefined, far.dead]).toEqual([true, undefined])
    expect([g.kills, g.hs, g.hits, g.shots]).toEqual([1, 0, 0, 0])
    expect(g.money).toBe(800 + bounty(near.z))
    expect(g.feed[0]).toBe(`you [Grenade] > target +$${bounty(near.z)}`)
    expect(posted.filter(Boolean).length).toBe(1)
    expect(g.shake > 0).toBe(!still)
  }
})

test('a grenade aimed at a live, unobstructed target kills it: at least 90% over 20 seeded games', async () => {
  let [tried, killed] = [0, 0]
  for (let s = 1; s <= 20; s++) {
    const rng = seeded(s)
    const g = newGame(rng, 136, 59)
    step(g, 700 + s * 331, rng) // each at its own phase of the tracks
    const t = g.targets.find(o => { const p = project(g, o.x, o.y, o.z)!; return alive(o) && hitAt(g, p.x, p.y).target === o })
    if (!t) continue
    const p = project(g, t.x, t.y, t.z)!
    aimAt(g, p)
    throwNade(g)
    expect(g.nades[0]!.air! > 600 && g.nades[0]!.air! < 1250).toBe(true) // it bursts in the air on arrival
    tried++
    for (let i = 0; i < 100 && g.blasts.length === 0; i++) step(g, 33, rng)
    if (t.dead !== undefined) killed++
  }
  expect(tried >= 15).toBe(true)
  expect(killed >= 0.9 * tried).toBe(true)
})

test('a grenade in the air that passes within a target\'s reach bursts at once; one aimed at the ground has no air burst', async () => {
  const { g, t } = arena(19)
  g.nades.push({ p: [t.x, t.y, t.z - 3], v: [0, 0, 20], t: 0, rest: -1, spin: 0, bounced: false })
  for (let i = 0; i < 10 && g.blasts.length === 0; i++) step(g, 10, half)
  expect(g.blasts.length).toBe(1)
  expect(t.dead !== undefined).toBe(true) // the blast is on the target: a kill
  expect(Math.hypot(g.blasts[0]!.w[0] - t.x, g.blasts[0]!.w[1] - t.y, g.blasts[0]!.w[2] - t.z) < 1.6).toBe(true)
  const h = field()
  aimAt(h, { x: 65, y: 100 })
  throwNade(h)
  expect(h.nades[0]!.air).toBe(undefined)
})

test('a blast kills by 3D distance: a target 3.2 m above the blast point is safe, one 2.5 m to the side is not', async () => {
  const g = field()
  g.nades.push({ p: [0, 0.12, 20], v: [0, 0, 0], t: 1799, rest: -1, spin: 0, bounced: false })
  const [high, side] = [still(70, 0, 20), still(71, 2.5, 20)]
  high.cy = high.y = 0.12 + 3.2 // (a still target is re-placed on its track every step)
  side.cy = side.y = 0.12
  g.targets = [high, side, g.targets[0]!]
  step(g, 5, half)
  expect([high.dead, side.dead !== undefined]).toEqual([undefined, true])
})

test('grenades never run out: 10 presses throw 10, and the HUD shows G ∞', async () => {
  const g = field()
  aimAt(g, { x: 65, y: 100 })
  expect(text(g)[ROWS - 1]).toContain('G ∞')
  for (let i = 0; i < 10; i++) keyG(g)
  expect(g.nades.length).toBe(10)
  expect(text(g)[ROWS - 1]).toContain('G ∞')
})

/** The fireball's pixels (the effect priority) in the world pass for a blast at `w`, `age` ms old, with the crates given. */
function fireAt(w: [number, number, number], age: number, crates: Crate[] = []) {
  const g = newGame(half, COLS, ROWS)
  g.crates = crates
  g.targets = []
  g.blasts = [{ w, age }]
  const F = renderWorld(g)
  const px: number[] = []
  for (let i = 0; i < F.pri.length; i++) if (F.pri[i] === 5) px.push(i)
  return { g, F, px }
}

const spanOf = (F: { w: number }, px: number[]) => {
  const xs = px.map(i => i % F.w)
  const ys = px.map(i => Math.floor(i / F.w))
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 1
}

test('the fireball is a 3D volume: its screen footprint grows from 50 ms to 250 ms, and is gone after BURST_MS; a scorch stays a while', async () => {
  const w: [number, number, number] = [0, 0.12, 15]
  const [a, b, c] = [fireAt(w, 50), fireAt(w, 250), fireAt(w, 500)]
  expect(a.px.length > 5).toBe(true)
  expect(b.px.length > 3 * a.px.length).toBe(true) // swells fast
  expect(spanOf(b.F, b.px) > 1.8 * spanOf(a.F, a.px)).toBe(true)
  expect(c.px.length > 0).toBe(true) // still there, cooling
  expect(fireAt(w, BURST_MS + 1).px.length).toBe(0)
  const g = b.g
  g.blasts = []
  const base = text(g)
  g.blasts = [{ w, age: BURST_MS + 100 }]
  expect(text(g).some((row, y) => [...row].some((ch, x) => ch === ':' && base[y]![x] !== ':'))).toBe(true) // the scorch remains
  g.blasts = [{ w, age: 1600 }]
  expect(text(g)).toEqual(base) // all gone
})

test('the same fireball is smaller farther away: perspective', async () => {
  const [near, far] = [fireAt([0, 0.12, 12], 250), fireAt([0, 0.12, 30], 250)]
  expect(far.px.length > 0 && far.px.length < near.px.length / 3).toBe(true)
  expect(spanOf(far.F, far.px) < spanOf(near.F, near.px) * 0.6).toBe(true)
})

test('a crate between the eye and the blast hides the fireball; one behind it does not', async () => {
  const w: [number, number, number] = [0, 0.12, 20]
  expect(fireAt(w, 250).px.length > 100).toBe(true)
  expect(fireAt(w, 250, [wall]).px.length).toBe(0) // wall: z 10..12, 4 m high, x -3..3
  const behind: Crate = { x0: -3, x1: 3, z0: 24, z1: 26, h: 4, hue: 2 }
  const open = fireAt(w, 250)
  const shut = fireAt(w, 250, [behind])
  expect(shut.px.length).toBe(open.px.length) // the same fireball, in front of the crate
})

test('the fireball hides what is behind it and is not a hit target: shots pass through it', async () => {
  const { g, t } = arena(27)
  const p = centerOf(g, t)
  const before = renderWorld(g).pri[Math.floor(p.y) * g.cols + Math.floor(p.x)]
  expect(before).toBe(3)
  g.blasts = [{ w: [t.x, t.y - 1, t.z - 6], age: 250 }] // a fireball in front of the target
  const F = renderWorld(g)
  expect(F.pri[Math.floor(p.y) * g.cols + Math.floor(p.x)]).toBe(5)
  expect(hitAt(g, p.x, p.y).kind).toBe('target') // the shot goes through it
  aimAt(g, p)
  expect(fire(g)).toBe('hit')
})

test('the fireball core is hotter than its edge: yellow-white in the middle, red and smoke toward the rim, darker as it ages', async () => {
  const w: [number, number, number] = [0, 0.12, 14]
  const green = (q: number) => (q >> 5) & 31
  const bands = (age: number) => {
    const { F, px } = fireAt(w, age)
    const xs = px.map(i => i % F.w)
    const ys = px.map(i => Math.floor(i / F.w))
    const [mx, my] = [xs.reduce((s, v) => s + v, 0) / px.length, ys.reduce((s, v) => s + v, 0) / px.length]
    const reach = Math.max(...px.map((_, k) => Math.hypot(xs[k]! - mx, ys[k]! - my)))
    const ring = (lo: number, hi: number) => {
      const q = px.filter((_, k) => { const d = Math.hypot(xs[k]! - mx, ys[k]! - my) / reach; return d >= lo && d < hi })
      return q.reduce((s, i) => s + green(F.pix[i]!), 0) / Math.max(1, q.length)
    }
    return { core: ring(0, 0.4), edge: ring(0.75, 1.01) }
  }
  const young = bands(100)
  expect(young.core > young.edge + 3).toBe(true)
  expect(young.core >= 24).toBe(true) // yellow-white: the green channel high
  const old = bands(700)
  expect(old.core < young.core - 6).toBe(true) // cooled
})

test('sparks fly out of the blast and are all gone once faded', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  g.targets = []
  const w: [number, number, number] = [0, 0.12, 12]
  g.blasts = [{ w, age: 300 }]
  const sparks = () => { const world = renderWorld(g).pix.slice(); const F = draw(g); return [...F.pri.keys()].filter(i => F.pix[i] !== world[i] && !F.gun[i] && F.gl[i] !== 58) } // drawn over the world pass, not the gun or the scorch (':')
  expect(sparks().length >= 15).toBe(true)
  g.blasts = [{ w, age: 1100 }]
  expect(sparks().length).toBe(0) // all faded
})

test('a grenade is drawn in olive with the ramp, and a crate in front of it hides it', async () => {
  const front: Crate = { x0: -3, x1: 3, z0: 4, z1: 5, h: 4, hue: 2 }
  const g = field()
  g.nades.push({ p: [0, 1.5, 8], v: [0, 0, 0], t: 0, rest: 0, spin: 0.7, bounced: false })
  const p = project(g, 0, 1.5, 8)!
  const at = (F: ReturnType<typeof renderWorld>) => Math.floor(p.y) * F.w + Math.floor(p.x)
  let F = renderWorld(g)
  expect(F.pri[at(F)]).toBe(3)
  expect(RAMP.includes(String.fromCharCode(F.gl[at(F)]!))).toBe(true)
  const q = F.pix[at(F)]!
  const [r, gr, b] = [(q >> 10) & 31, (q >> 5) & 31, q & 31]
  expect(gr >= r && r > b + 2).toBe(true) // olive: red and green well over blue
  expect(hitAt(g, p.x, p.y).kind).toBe('ground') // shots and the aim pass through it
  g.crates = [front]
  F = renderWorld(g)
  expect(F.pri[at(F)]).toBe(2) // the crate
  expect(F.id[at(F)]! > 0).toBe(true)
})

type El = { type: string; props?: { color?: string }; children: (El | string)[] }

/** What the module returns for a busy frame at cols x rows: ticks spawn targets, then a click fires (a muzzle flash). */
function busyTree(cols: number, rows: number) {
  let tick = () => {}
  let pointer = (_: unknown) => {}
  const surface = {
    columns: cols, rows, isMotionReduced: false, setState() {}, post() {}, onKey() {}, elements: { Box: 'Box', Text: 'Text' },
    every: (_: number, f: () => void) => { tick = f },
    onPointer: (f: (e: unknown) => void) => { pointer = f },
  }
  const render = () => (Range as unknown as (p: unknown, s: unknown) => El)({ seed: 5, gun: RIFLE }, surface)
  render()
  for (let i = 0; i < 150; i++) tick()
  pointer({ type: 'move', x: cols / 2, y: rows / 2 })
  pointer({ type: 'down', x: cols / 2, y: rows / 2, button: 'left' })
  return render()
}

/** The tree's rows of runs, as `estimate` takes them. */
const runsOf = (tree: El) =>
  (tree.children as El[]).map(row => (row.children as El[]).map(t => ({ c: t.props?.color ?? '', text: (t.children as string[]).join('') })))

for (const [cols, rows] of [[136, 59], [200, 70], [300, 90]] as const) {
  test(`a busy frame at ${cols}x${rows} serializes to at most ${BUDGET} characters, and the estimate is an upper bound`, async () => {
    const tree = busyTree(cols, rows)
    const size = JSON.stringify(tree).length
    expect(size <= BUDGET).toBe(true)
    expect(estimate(runsOf(tree)) >= size).toBe(true)
    expect(tree.children.length).toBe(rows)
  })
}

test('the budget loop gives up color depth, never the frame; a tiny budget still draws every row', async () => {
  const g = newGame(seeded(5), 136, 59, RIFLE)
  const [fine, coarse] = [fit(g, 1e9), fit(g, 1)]
  expect(fine.rows.length).toBe(59)
  expect(coarse.rows.length).toBe(59)
  expect(estimate(coarse.rows) < estimate(fine.rows)).toBe(true)
  expect(coarse.rows.every(r => r.map(x => x.text).join('').length === 136)).toBe(true)
})

test('adjacent cells of one color are one run, and a blank takes the color of the run before it', async () => {
  const F = draw(newGame(half, 10, 2))
  F.ch.fill('#'); F.col.fill('#112233')
  expect(runs(F, 0)).toEqual([{ c: '#112233', text: '#'.repeat(10) }])
  F.col[3] = '#445566'
  expect(runs(F, 0).map(r => r.text)).toEqual(['###', '#', '######'])
  F.ch[3] = ' ' // no ink: it joins the run before it
  expect(runs(F, 0).map(r => r.text)).toEqual(['### ######'])
})

test('mounted: /spin game opens the real range pane; pointer, key and ticks keep it mounted and change the frame', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('store.set', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'spin', args: 'game', presentation: { isFullscreen: true, columns: 120 } } as Parameters<typeof $.command.run>[0])
  const ui = await $.ui.mount({
    plugin: 'ascii-spin', component: 'Pane', requestId: 'range', surface: 'terminal',
    props: { title: 'ascii-spin range', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
  })
  const frame = async () => (await ui.findAll({ type: 'Text', in: 'range' })).map(t => t.text).join('')
  await ui.resize({ columns: 80, rows: 20 })
  await ui.advance(300)
  const before = await frame()
  expect(before.length > 0).toBe(true)
  await ui.pointer({ type: 'move', x: 40, y: 10 })
  await ui.pointer({ type: 'down', x: 40, y: 10, button: 'left' })
  await ui.pointer({ type: 'up', x: 40, y: 10 })
  await ui.pointer({ type: 'down', x: 5, y: 1, button: 'right' })
  await ui.key({ key: 'r' })
  await ui.key({ key: 'G', shift: true })
  expect(await frame()).toContain('G ∞')
  await ui.advance(2500)
  expect((await ui.findAll({ type: 'Client' })).length).toBe(1)
  expect(await frame()).not.toBe(before)
  await ui.unmount()
})
