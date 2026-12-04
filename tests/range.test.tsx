import { expect, mock, test } from 'claude-code/testing'

import {
  alive, bounty, camera, DROP_MS, fire, GRENADES, hitAt, KICK_MS, killPayload, MAX_TARGETS, newGame, pack, project, renderWorld, RAMP, RELOAD_MS,
  ROUND_MS, seeded, setAim, spawn, standing, step, throwNade,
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

// A game with no crates but those given, and one still target at (x, z) with its face to the camera. (Stepping refills to 3.)
function arena(z: number, x = 0, crates: Crate[] = [], mesh: GunMesh | null = null) {
  const g = newGame(half, COLS, ROWS, mesh)
  g.crates = crates
  const t: Target = { id: g.nextId++, x, z, cx: x, cz: z, ax: 0, az: 0, wx: 0.001, wz: 0.001, px: 0, pz: 0, age: 0, n: [0, 0, -1], box: [x, x, z, z] }
  g.targets = [t]
  return { g, t }
}

const DISC_Y = 1.4 // the height of a target's centre
/** The pixel `r` metres right of a target's centre on its face (it faces the camera when it stands at x = 0 at age 0). */
const faceAt = (g: Game, t: Target, r: number) => project(g, t.x + r, DISC_Y, t.z)!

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

test('a round has 6 to 10 crates between z=6 and z=40 and 3 targets on tracks centred between z=10 and z=40', async () => {
  for (let s = 1; s <= 20; s++) {
    const g = newGame(seeded(s), COLS, ROWS)
    expect(g.crates.length >= 6 && g.crates.length <= 10).toBe(true)
    expect(g.crates.every(c => c.z0 >= 6 && c.z0 <= 40)).toBe(true)
    expect(g.targets.length).toBe(3)
    expect(g.targets.every(t => t.cz >= 10 && t.cz <= 40 && t.ax <= 6 && t.az <= 6)).toBe(true)
  }
})

test('the ring hit sets the score: an outer ring pays the bounty; the bullseye pays 100 more and is posted as BULL', async () => {
  const outer = arena(20)
  const p = faceAt(outer.g, outer.t, 0.2) // ring 2 of 0..4
  aimAt(outer.g, p)
  const posts: unknown[] = []
  const before = outer.g.ammo
  down(outer.g, d => posts.push(d))
  expect([outer.g.kills, outer.g.hits, outer.g.shots, outer.g.hs, outer.g.ammo]).toEqual([1, 1, 1, 0, before - 1])
  expect(outer.g.money).toBe(800 + bounty(20))
  expect(outer.g.feed[0]).toBe(`you [${outer.g.weapon.name}] > target +$${bounty(20)}`)
  expect(alive(outer.t)).toBe(false) // it flips
  expect(posts).toEqual([killPayload(outer.g)])
  expect(outer.g.marks.some(m => m.kind === 'hit')).toBe(true)

  const bull = arena(20)
  aimAt(bull.g, faceAt(bull.g, bull.t, 0))
  down(bull.g)
  expect([bull.g.hs, bull.g.money]).toEqual([1, 800 + bounty(20) + 100])
  expect(bull.g.feed[0]).toContain('BULL')
  expect(killPayload(bull.g)).toEqual({ kills: 1, hs: 1, shots: 1, hits: 1, money: bull.g.money })
})

test('a hit on the center counts BULL, one on an outer ring does not, and the post is no hit', async () => {
  const { g, t } = arena(18)
  const ring = (r: number) => hitAt(g, ...(Object.values(faceAt(g, t, r)).slice(0, 2) as [number, number]))
  expect([ring(0).ring, ring(0.1).ring, ring(0.2).ring, ring(0.3).ring, ring(0.4).ring]).toEqual([0, 1, 2, 3, 4])
  expect(ring(0).kind).toBe('target')
  const post = project(g, t.x, 0.6, t.z)!
  expect([hitAt(g, post.x, post.y).kind, hitAt(g, post.x, post.y).ring]).toEqual(['target', -1])
  aimAt(g, post)
  expect(fire(g)).toBe('miss') // dust on the post
  aimAt(g, faceAt(g, t, 0.4))
  g.cooldown = 0
  expect(fire(g)).toBe('hit')
  expect([g.hs, g.feed[0]!.includes('BULL')]).toEqual([0, false])
  const b = arena(18)
  aimAt(b.g, faceAt(b.g, b.t, 0))
  expect(fire(b.g)).toBe('hit')
  expect([b.g.hs, b.g.feed[0]!.includes('BULL')]).toEqual([1, true])
})

test('occlusion: a target directly behind a crate is not hit by a shot at that pixel, and the crate takes it', async () => {
  const open = arena(25)
  const p = faceAt(open.g, open.t, 0.2)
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

test('a shot at the sky or the ground misses and costs a round; the ground leaves dust that fades; both draw a tracer', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  const before = g.ammo
  aimAt(g, { x: 60, y: 4 })
  expect(fire(g)).toBe('miss') // sky: nothing to puff
  expect(g.marks.length).toBe(0)
  expect(g.tracer).toBeDefined()
  step(g, 300, half)
  aimAt(g, { x: 60, y: 100 })
  expect(fire(g)).toBe('miss') // ground
  expect([g.ammo, g.shots, g.hits, g.kills]).toEqual([before - 2, 2, 0, 0])
  expect(g.marks.length).toBe(1)
  step(g, 600, half)
  expect([g.marks.length, g.tracer]).toEqual([0, undefined])
})

/** Shoots the target `t` at its center, if the shot lands (a crate may be in the way). */
function shoot(g: Game, t: Target) {
  const p = project(g, t.x, DISC_Y, t.z)!
  aimAt(g, p)
  g.cooldown = 0
  g.ammo = g.weapon.mag
  return fire(g)
}

const live = (g: Game) => g.targets.filter(alive)

test('there are always 3 targets over a 60 s round with random hits', async () => {
  for (const seed of [11, 12, 13]) {
    const rng = seeded(seed)
    const g = newGame(rng, COLS, ROWS, RIFLE)
    expect(g.targets.length).toBe(MAX_TARGETS)
    for (let ms = 0; ms < 60_000; ms += 33) {
      if (rng() < 0.04) shoot(g, live(g)[Math.floor(rng() * live(g).length)]!)
      step(g, 33, rng)
      expect(g.targets.length).toBe(MAX_TARGETS)
    }
    expect(g.kills > 5).toBe(true)
  }
})

test('each target moves in x AND z over time, as a sine on its own track, inside the bounds and the view', async () => {
  for (const seed of [21, 22, 23]) {
    const rng = seeded(seed)
    const g = newGame(rng, COLS, ROWS, RIFLE)
    const lo = new Map<number, number[]>()
    const hi = new Map<number, number[]>()
    for (let ms = 0; ms < 20_000; ms += 33) {
      step(g, 33, rng)
      for (const t of g.targets) {
        expect(t.wx >= (2 * Math.PI) / 9000 - 1e-9 && t.wx <= (2 * Math.PI) / 3000 + 1e-9).toBe(true) // periods of 3 to 9 s
        expect(Math.abs(t.x - t.cx) <= t.ax + 1e-9 && Math.abs(t.z - t.cz) <= t.az + 1e-9).toBe(true)
        expect(t.ax <= 6 && t.az <= 6 && t.cz >= 10 && t.cz <= 40).toBe(true)
        const p = project(g, t.x, 1, t.z)!
        expect(p.x >= 0 && p.x < COLS).toBe(true)
        lo.set(t.id, [Math.min(lo.get(t.id)?.[0] ?? t.x, t.x), Math.min(lo.get(t.id)?.[1] ?? t.z, t.z)])
        hi.set(t.id, [Math.max(hi.get(t.id)?.[0] ?? t.x, t.x), Math.max(hi.get(t.id)?.[1] ?? t.z, t.z)])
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

test('a hit target flashes and flips flat for 0.4 s, then is replaced: 3 live targets again within 0.5 s', async () => {
  const rng = seeded(31)
  const g = newGame(rng, COLS, ROWS, RIFLE)
  g.crates = []
  expect(shoot(g, g.targets[0]!)).toBe('hit')
  const t = g.targets.find(o => !alive(o))! // the one hit (another may stand in front of it)
  expect(live(g).length).toBe(MAX_TARGETS - 1)
  const [x, z] = [t.x, t.z]
  renderWorld(g)
  const up0 = t.n[1]
  for (let ms = 0; ms < 330; ms += 33) step(g, 33, rng)
  renderWorld(g)
  expect(g.targets.includes(t)).toBe(true) // still flipping
  expect(t.n[1] > 0.8 && t.n[1] > up0).toBe(true) // the face is up
  expect([t.x, t.z]).toEqual([x, z]) // it stays where it was hit
  for (let ms = 330; ms < 500; ms += 33) step(g, 33, rng)
  expect(g.targets.includes(t)).toBe(false)
  expect([g.targets.length, live(g).length]).toEqual([MAX_TARGETS, MAX_TARGETS])
  expect(standing(t)).toBe(Math.max(0, 1 - (t.dead ?? 0) / DROP_MS))
})

test('a target faces the camera with a slight wobble, so its rim shows', async () => {
  const { g, t } = arena(15, 6)
  const seen = new Set<string>()
  for (let age = 0; age < 6000; age += 250) {
    t.age = age
    renderWorld(g)
    seen.add(t.n.map(v => v.toFixed(2)).join())
    const eye = Math.hypot(t.x, t.z)
    expect((-t.x * t.n[0] - t.z * t.n[2]) / eye > 0.9).toBe(true) // within ~25 degrees of straight at the eye
  }
  expect(seen.size > 10).toBe(true)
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

test('a target is a round disc in ASCII: ramp characters, a bullseye in the middle, and a different flash once hit', async () => {
  const { g, t } = arena(6)
  const { F, out } = pixelsOf(g, t)
  const glyphs = new Set(out.map(i => String.fromCharCode(F.gl[i]!)))
  expect(out.length > 50).toBe(true)
  expect(glyphs.size >= 2).toBe(true)
  expect([...glyphs].every(c => RAMP.includes(c) && c !== ' ')).toBe(true)
  const bull = out.filter(i => F.bull[i])
  expect(bull.length >= 2 && bull.length < out.length / 4).toBe(true)
  const xs = out.map(i => i % F.w)
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2
  expect(Math.abs(bull.reduce((a, i) => a + (i % F.w), 0) / bull.length - mid) < 1).toBe(true) // centered on the disc
  const before = out.map(i => F.pix[i]).join()
  t.dead = 10
  const hit = pixelsOf(g, t)
  expect(hit.out.map(i => hit.F.pix[i]).join()).not.toBe(before) // flashing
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
  expect(F.ch.every(c => c.length === 1 && c >= ' ' && c <= '~')).toBe(true)
  expect(F.col.every(c => /^#[0-9a-f]{6}$/.test(c))).toBe(true)
  expect(F.col[0]).not.toBe(F.col[(ROWS - 3) * COLS])
  expect(new Set(F.col).size > 10).toBe(true)
  expect(new Set(F.ch).size > 8).toBe(true) // textured: sky dots, ground, planks, the ramp
  expect(JSON.stringify(busyTree(136, 59)).includes('backgroundColor')).toBe(false)
})

test('at 0:00 a new round starts: new palette, crates, full magazine, clock 1:55; the weapon stays; the score carries', async () => {
  const g = newGame(half, COLS, ROWS, gun('m4a1s'))
  g.kills = 3; g.hs = 1; g.shots = 4; g.hits = 3; g.money = 1500
  g.ammo = 0; g.reserve = 0; g.reloadLeft = 500
  g.crates = []
  spawn(g, half); g.marks.push({ kind: 'hit', x: 5, y: 5, ttl: 10_000 })
  const stops = g.stops
  step(g, ROUND_MS, () => 0) // rng 0: the first palette
  expect(g.weapon.name).toBe('M4A1-S')
  expect(g.stops).toBe(PALETTES[0]!.stops)
  expect(g.stops).not.toBe(stops)
  expect([g.ammo, g.reserve, g.reloadLeft, g.t]).toEqual([20, 80, 0, 0])
  expect([g.targets.filter(alive).length, g.targets.every(x => x.id > 3), g.marks]).toEqual([3, true, []]) // a fresh set of targets
  expect(g.crates.length >= 6).toBe(true)
  expect([g.kills, g.hs, g.shots, g.hits, g.money]).toEqual([3, 1, 4, 3, 1500])
  expect(text(g)[0]).toContain('1:55')
})

test('an empty magazine reloads by itself and refills after the reload time; right-click and r reload too', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  const { mag, reserve } = g.weapon
  aimAt(g, { x: 65, y: 100 })
  g.ammo = 1
  fire(g)
  expect(g.ammo).toBe(0)
  expect(g.reloadLeft).toBe(RELOAD_MS)
  step(g, 200, half)
  expect(fire(g)).toBe('idle')
  expect(g.shots).toBe(1)
  step(g, RELOAD_MS - 300, half)
  expect(g.ammo).toBe(0)
  step(g, 200, half)
  expect([g.ammo, g.reserve, g.reloadLeft]).toEqual([mag, reserve - mag, 0])
  g.ammo = 3
  onPointer(g, { type: 'down', x: 5, y: 1, button: 'right' } as never, () => {})
  expect(g.reloadLeft).toBe(RELOAD_MS)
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
  expect(t[ROWS - 1]).toContain(`${g.weapon.name}  ${g.ammo} / ${g.reserve}`)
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
  expect(frameHash(g)).toBe('1dc70368')
})

test('a seeded frame shows a bullseye: a round disc of rings in a ramp of characters, on a post', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  const t: Target = { id: 99, x: 0, z: 7, cx: 0, cz: 7, ax: 0, az: 0, wx: 0.001, wz: 0.001, px: 0, pz: 0, age: 0, n: [0, 0, -1], box: [0, 0, 7, 7] }
  g.targets = [t]
  const { F, out } = pixelsOf(g, t)
  const rows = out.map(i => Math.floor(i / F.w) >> 1)
  const cols = out.map(i => i % F.w)
  const D = draw(g)
  const crop: string[] = []
  for (let y = Math.min(...rows) - 1; y <= Math.max(...rows) + 1; y++) {
    crop.push('|' + D.ch.slice(y * D.cols + Math.min(...cols) - 2, y * D.cols + Math.max(...cols) + 3).join('') + '|')
  }
  expect(crop).toEqual([
    '|                |',
    '|    ===##===    |',
    '|   =##====##=   |',
    '|  =#==#==#==#=. |',
    '|_ =##=####=##=_ |',
    '|_ ===######===_,|',
    '|___ ===##===..__|',
    '|__ ,,..##,_...,,|',
    '|......,##,,,,,__|',
    '|,_____.##.__..._|',
    '|   ,,__##____,,,|',
    '|_____,,##,,___..|',
    '|..,,,,,##_______|',
    '|.......##__,,,,,|',
    '|,,,,,,,,....,,,.|',
  ])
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
  expect([g.grenades, g.nades.length]).toEqual([GRENADES - 1, 1])
  onKey(g, { key: 'G', shift: true } as never)
  expect([g.grenades, g.nades.length, g.shots, g.hits]).toEqual([GRENADES - 2, 2, 0, 0])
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

test('the grenade count goes 2 -> 1 -> 0, a third press does nothing but flash the count, and a round restart refills', async () => {
  const g = field()
  aimAt(g, { x: 65, y: 100 })
  expect(text(g)[ROWS - 1]).toContain('G 2')
  keyG(g)
  expect(text(g)[ROWS - 1]).toContain('G 1')
  keyG(g)
  expect(text(g)[ROWS - 1]).toContain('G 0')
  const before = JSON.stringify([g.grenades, g.nades])
  expect(g.flash).toBe(0)
  keyG(g)
  expect(JSON.stringify([g.grenades, g.nades])).toBe(before)
  expect([g.nades.length, g.flash > 0]).toEqual([2, true])
  const at = text(g)[ROWS - 1]!.indexOf('G 0') // the count blinks between red and the HUD color
  const colors = [350, 250].map(ms => { g.flash = ms; return draw(g).col[(ROWS - 1) * COLS + at]! })
  expect(colors[0]).not.toBe(colors[1])
  g.flash = 0
  g.t = ROUND_MS - 1
  step(g, 5, half)
  expect([g.grenades, g.nades.length, g.blasts.length]).toEqual([GRENADES, 0, 0])
  expect(text(g)[ROWS - 1]).toContain('G 2')
})

test('the blast draws burst characters around the blast point, which expand and are gone after 0.5 s; a scorch stays a while', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  g.targets = []
  const w: [number, number, number] = [0, 0.12, 12]
  const p = project(g, ...w)!
  const base = text(g)
  const changed = (age: number) => {
    g.blasts = [{ w, age }]
    const out: { c: string; d: number }[] = []
    text(g).forEach((row, y) => [...row].forEach((c, x) => { if (c !== base[y]![x]) out.push({ c, d: Math.hypot(x + 0.5 - p.x, 2 * y + 1 - p.y) }) }))
    return out
  }
  const early = changed(100)
  for (const c of '@#*+') expect(early.some(e => e.c === c)).toBe(true)
  const r100 = Math.max(...early.map(e => e.d))
  expect(r100 <= 3 * p.scale).toBe(true)
  expect(Math.max(...changed(400).map(e => e.d)) > r100).toBe(true) // expanding
  const late = changed(700)
  expect(late.length > 0 && late.every(e => e.c === ':')).toBe(true) // only the scorch is left
  expect(changed(1600).length).toBe(0)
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
  expect(await frame()).toContain('G 1')
  await ui.advance(2500)
  expect((await ui.findAll({ type: 'Client' })).length).toBe(1)
  expect(await frame()).not.toBe(before)
  await ui.unmount()
})
