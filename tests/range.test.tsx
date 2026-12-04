import { expect, mock, test } from 'claude-code/testing'

import {
  alive, bounty, camera, DROP_MS, fire, hitAt, KICK_MS, killPayload, MAX_TARGETS, newGame, pack, project, renderWorld, RAMP, RELOAD_MS,
  ROUND_MS, seeded, setAim, spawn, standing, step,
} from '../hooks/fps'
import type { Crate, Game, GunMesh, Target } from '../hooks/fps'
import { PALETTES } from '../hooks/palettes'
import Range, { barrel, BUDGET, draw, estimate, fit, gunPose, HUD_IDS, hudColors, LIMITS, muzzleTip, onPointer, parseGun, RIFLE, runs } from '../hooks/range'

const half = () => 0.5
const SEED = 1234
const COLS = 130
const ROWS = 60

const text = (g: Game) => {
  const F = draw(g)
  return Array.from({ length: F.rows }, (_, y) => F.ch.slice(y * F.cols, (y + 1) * F.cols).join(''))
}
const gun = (name: string): GunMesh => ({ ...RIFLE, name })

// A game with no crates but those given, and one target standing at (x, z) facing away. (Stepping refills to 3 walkers.)
function arena(z: number, x = 0, crates: Crate[] = [], mesh: GunMesh | null = null) {
  const g = newGame(half, COLS, ROWS, mesh)
  g.crates = crates
  const t: Target = { id: g.nextId++, x, z, yaw: 0, speed: 1, wx: x, wz: z, phase: 0 }
  g.targets = [t]
  return { g, t }
}

/** A pixel of the target in the id-buffer (the first, row-major); `head`: only its head pixels. Where a click would land. */
function pixelOf(g: Game, t: Target, head: boolean) {
  const F = renderWorld(g)
  for (let i = 0; i < F.id.length; i++) {
    if (F.id[i]! >= 100 && g.targets.find(o => o.id === F.id[i]! - 100) === t && F.head[i] === (head ? 1 : 0)) {
      return { x: (i % F.w) + 0.5, y: Math.floor(i / F.w) + 0.5 }
    }
  }
  throw new Error('target not visible')
}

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

test('a round has 6 to 10 crates between z=6 and z=40, and targets pop up between z=8 and z=45', async () => {
  for (let s = 1; s <= 20; s++) {
    const g = newGame(seeded(s), COLS, ROWS)
    expect(g.crates.length >= 6 && g.crates.length <= 10).toBe(true)
    expect(g.crates.every(c => c.z0 >= 6 && c.z0 <= 40)).toBe(true)
    for (let i = 0; i < 30; i++) spawn(g, seeded(s * 100 + i))
    expect(g.targets.every(t => t.z >= 8 && t.z <= 45)).toBe(true)
  }
})

test('aiming at a target and clicking kills it; the head pays 100 more; the kill is posted', async () => {
  const body = arena(20)
  aimAt(body.g, pixelOf(body.g, body.t, false))
  const posts: unknown[] = []
  const before = body.g.ammo
  down(body.g, d => posts.push(d))
  expect([body.g.kills, body.g.hits, body.g.shots, body.g.hs, body.g.ammo]).toEqual([1, 1, 1, 0, before - 1])
  expect(body.g.money).toBe(800 + bounty(20))
  expect(body.g.feed[0]).toBe(`you [${body.g.weapon.name}] > target +$${bounty(20)}`)
  expect(alive(body.t)).toBe(false) // it drops
  expect(posts).toEqual([killPayload(body.g)])
  expect(body.g.marks.some(m => m.kind === 'hit')).toBe(true)

  const head = arena(20)
  aimAt(head.g, pixelOf(head.g, head.t, true))
  down(head.g)
  expect([head.g.hs, head.g.money]).toEqual([1, 800 + bounty(20) + 100])
  expect(head.g.feed[0]).toContain('HS')
  expect(killPayload(head.g)).toEqual({ kills: 1, hs: 1, shots: 1, hits: 1, money: head.g.money })
})

test('the head sphere is the headshot zone: a shot at it is a headshot, at the torso it is not', async () => {
  const { g, t } = arena(18)
  const head = hitAt(g, ...(Object.values(pixelOf(g, t, true)) as [number, number]))
  const body = hitAt(g, ...(Object.values(pixelOf(g, t, false)) as [number, number]))
  expect([head.kind, head.head, body.kind, body.head]).toEqual(['target', true, 'target', false])
  aimAt(g, pixelOf(g, t, true))
  expect(fire(g)).toBe('hit')
  expect([g.hs, g.feed[0]!.includes('HS')]).toEqual([1, true])
})

test('occlusion: a target directly behind a crate is not hit by a shot at that pixel, and the crate takes it', async () => {
  const open = arena(25)
  const p = pixelOf(open.g, open.t, false)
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

/** Shoots the target `t` at its chest, if the shot lands (a crate may be in the way). */
function shoot(g: Game, t: Target) {
  const p = project(g, t.x, 1.1, t.z)!
  aimAt(g, p)
  g.cooldown = 0
  g.ammo = g.weapon.mag
  return fire(g)
}

test('there are always 3 live targets over a 60 s round with random shots, each shot target replaced', async () => {
  for (const seed of [11, 12, 13]) {
    const rng = seeded(seed)
    const g = newGame(rng, COLS, ROWS, RIFLE)
    expect(g.targets.filter(alive).length).toBe(MAX_TARGETS)
    for (let ms = 0; ms < 60_000; ms += 33) {
      if (rng() < 0.04) shoot(g, g.targets.filter(alive)[Math.floor(rng() * MAX_TARGETS)]!)
      step(g, 33, rng)
      expect(g.targets.filter(alive).length).toBe(MAX_TARGETS)
    }
    expect(g.kills > 5).toBe(true)
  }
})

test('an unhit target walks: its position changes, at 1 to 1.6 m/s, facing the way it goes, with the stride swinging', async () => {
  const rng = seeded(21)
  const g = newGame(rng, COLS, ROWS, RIFLE)
  const t = g.targets[0]!
  const start = { x: t.x, z: t.z, phase: t.phase }
  let [faces, moves] = [0, 0]
  for (let ms = 0; ms < 20_000; ms += 33) {
    const [x, z] = [t.x, t.z]
    step(g, 33, rng)
    const d = Math.hypot(t.x - x, t.z - z)
    expect(d <= (1.6 * 33) / 1000 + 1e-9).toBe(true)
    if (d > 0.01) {
      moves++
      const diff = Math.atan2(-(t.x - x), t.z - z) - t.yaw
      if (Math.abs(diff - 2 * Math.PI * Math.round(diff / (2 * Math.PI))) < 0.6) faces++
    }
  }
  expect(Math.hypot(t.x - start.x, t.z - start.z) > 1).toBe(true)
  expect(t.phase).not.toBe(start.phase)
  expect(moves > 200 && faces / moves > 0.8).toBe(true)
  expect(g.targets.includes(t) && alive(t)).toBe(true) // never expires
})

test('a shot target falls for 0.4 s and is gone; a new one is in the view and the count is back to 3 within 0.5 s', async () => {
  const rng = seeded(31)
  const g = newGame(rng, COLS, ROWS, RIFLE)
  g.crates = []
  const t = g.targets[0]!
  expect(shoot(g, t)).toBe('hit')
  expect(alive(t)).toBe(false)
  expect(g.targets.filter(alive).length).toBe(MAX_TARGETS - 1) // until the next step
  for (let ms = 0; ms < 500; ms += 33) step(g, 33, rng)
  expect(g.targets.includes(t)).toBe(false)
  expect([g.targets.length, g.targets.filter(alive).length]).toEqual([MAX_TARGETS, MAX_TARGETS])
  expect(standing(t)).toBe(Math.max(0, 1 - (t.dead ?? 0) / DROP_MS))
})

test('walkers stay in the view and never end inside a crate, over many rounds', async () => {
  for (let seed = 1; seed <= 6; seed++) {
    const rng = seeded(seed)
    const g = newGame(rng, COLS, ROWS, RIFLE)
    for (let ms = 0; ms < 40_000; ms += 100) {
      step(g, 100, rng)
      if (rng() < 0.1) shoot(g, g.targets.filter(alive)[0]!)
      for (const t of g.targets) {
        const p = project(g, t.x, 1, t.z)!
        expect(t.z >= 8 && t.z <= 45 && p.x >= 0 && p.x < COLS).toBe(true)
        expect(g.crates.some(c => t.x > c.x0 && t.x < c.x1 && t.z > c.z0 && t.z < c.z1)).toBe(false)
      }
    }
  }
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

test('a target is ASCII-shaded in 3D: more than one ramp character across it, a lighter head, red when shot', async () => {
  const { g, t } = arena(9)
  const { F, out } = pixelsOf(g, t)
  const glyphs = new Set(out.map(i => String.fromCharCode(F.gl[i]!)))
  expect(out.length > 100).toBe(true)
  expect(glyphs.size > 2).toBe(true)
  expect([...glyphs].every(c => RAMP.includes(c) && c !== ' ')).toBe(true)
  const lum = (q: number) => (q >> 8) + ((q >> 4) & 15) + (q & 15)
  const head = out.filter(i => F.head[i])
  const body = out.filter(i => !F.head[i])
  expect(head.length > 8).toBe(true)
  expect(Math.max(...head.map(i => lum(F.pix[i]!))) > Math.max(...body.map(i => lum(F.pix[i]!)))).toBe(true)
  t.dead = 10
  const q = renderWorld(g).pix[head[0]!]!
  expect((q >> 8) > ((q >> 4) & 15) + 6).toBe(true) // red dominates
})

test('a target is built of solids: a head above a torso, arms and legs apart; it turns with its yaw and its limbs swing with the stride', async () => {
  let apart = 0
  for (let k = 0; k < 6; k++) {
    const { g, t } = arena(6) // close, so the gaps between limbs are pixels wide
    t.yaw = (k * Math.PI) / 3
    const { F, out } = pixelsOf(g, t)
    const rows = new Map<number, number[]>()
    for (const i of out) rows.set(Math.floor(i / F.w), [...(rows.get(Math.floor(i / F.w)) ?? []), i % F.w])
    const headRows = [...new Set(out.filter(i => F.head[i]).map(i => Math.floor(i / F.w)))]
    const bodyTop = Math.min(...out.filter(i => !F.head[i]).map(i => Math.floor(i / F.w)))
    expect(Math.max(...headRows) <= bodyTop + 2).toBe(true) // the head sits on the body
    expect(Math.min(...headRows) < bodyTop).toBe(true)
    // some row has two separate runs of target pixels: the legs (or the arms) with a gap between
    if ([...rows.values()].some(xs => xs.sort((p, q) => p - q).some((x, k, a) => k > 0 && x - a[k - 1]! > 1))) apart++
  }
  expect(apart >= 2).toBe(true)
  const { g, t } = arena(9)
  const before = pixelsOf(g, t).out.join()
  t.yaw = 1
  expect(pixelsOf(g, t).out.join()).not.toBe(before) // turned
  t.yaw = 0
  t.phase = 1.2
  expect(pixelsOf(g, t).out.join()).not.toBe(before) // mid-stride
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
  expect([g.targets.filter(alive).length, g.targets.every(x => x.id > 3), g.marks]).toEqual([3, true, []]) // a fresh set of walkers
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
  expect(t[ROWS - 1]).toContain('K 0  HS 0  ACC 0%')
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

test('a seeded frame is the same frame, and it includes a target body', async () => {
  const rng = seeded(7)
  const g = newGame(rng, COLS, ROWS, RIFLE)
  setAim(g, 65, 30)
  for (let i = 0; i < 40; i++) step(g, 100, rng)
  const F = renderWorld(g)
  expect(g.targets.some(t => F.id.includes(100 + t.id))).toBe(true)
  expect(frameHash(g)).toBe('b1e068b6')
})

test('a seeded frame shows a 3D target in ASCII: a sphere head, a torso, swinging arms and legs, in a ramp of characters', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  const t: Target = { id: 99, x: 0, z: 7, yaw: 0.8, speed: 1, wx: 0, wz: 7, phase: 1.2 }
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
    '|    .          ..   |',
    '|.        @#         |',
    '|      .#@%#+.       |',
    '|       +==:..       |',
    '|.   %%*%%-----= .   |',
    '| ._ %%.%%-----%=_  .|',
    '|.,_%%.%%%-----%==,_ |',
    '|_,_%..%%%-----%%=___|',
    '|..%%..%%%-----%.==.,|',
    '|__......%%+.,,,,__..|',
    '|,,,_____%%++__...___|',
    '|,,   ,,%%%%++__,,,,,|',
    '|,,____%%..%%+___....|',
    '|,...,,,%.,%%%+_____,|',
    '|.........._%.,,,,,,,|',
    '|,,,,,,,,,,....,,,...|',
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
  for (const x of g.targets) x.phase = 1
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
  await ui.advance(2500)
  expect((await ui.findAll({ type: 'Client' })).length).toBe(1)
  expect(await frame()).not.toBe(before)
  await ui.unmount()
})
