import { expect, mock, test } from 'claude-code/testing'

import {
  alive, bounty, DROP_MS, fire, KICK_MS, killPayload, MAX_TARGETS, newGame, pack, project, renderWorld, RELOAD_MS, RISE_MS, ROUND_MS, seeded,
  setAim, spawn, standing, step,
} from '../hooks/fps'
import type { Crate, Game, GunMesh, Target } from '../hooks/fps'
import { PALETTES } from '../hooks/palettes'
import Range, { BUDGET, draw, estimate, fit, HUD_IDS, hudColors, muzzleTip, onPointer, parseGun, RIFLE, runs } from '../hooks/range'

const half = () => 0.5
const SEED = 1234
const COLS = 130
const ROWS = 60

const text = (g: Game) => {
  const F = draw(g)
  return Array.from({ length: F.rows }, (_, y) => F.ch.slice(y * F.cols, (y + 1) * F.cols).join(''))
}
const gun = (name: string): GunMesh => ({ ...RIFLE, name })

// A game with no crates but those given, and one standing target at (x, z); no random spawns.
function arena(z: number, x = 0, crates: Crate[] = [], mesh: GunMesh | null = null) {
  const g = newGame(half, COLS, ROWS, mesh)
  g.crates = crates
  g.nextSpawn = 1e9
  const t: Target = { id: g.nextId++, x, z, age: RISE_MS + 100, ttl: 60_000 }
  g.targets.push(t)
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
  g.nextSpawn = 1e9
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

test('a target rises over 0.3 s, lives 1.5 to 3 s, then drops and is gone', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  spawn(g, half) // ttl 1500 + 0.5 * 1500
  const t = g.targets[0]!
  expect(t.ttl >= 1500 && t.ttl <= 3000).toBe(true)
  expect(standing(t)).toBe(0)
  step(g, RISE_MS / 2, () => 0.99)
  expect(Math.round(standing(t) * 100)).toBe(50)
  step(g, RISE_MS, () => 0.99)
  expect([standing(t), alive(t)]).toEqual([1, true])
  step(g, t.ttl - t.age - 1, () => 0.99)
  expect(alive(t)).toBe(true)
  step(g, 1 + DROP_MS / 2, () => 0.99) // expired, half way down
  expect([alive(t), Math.round(standing(t) * 100), g.targets.includes(t)]).toEqual([false, 50, true])
  step(g, DROP_MS, () => 0.99)
  expect(g.targets.includes(t)).toBe(false)
})

test('spawning is capped at 5 standing targets', async () => {
  const g = newGame(seeded(5), COLS, ROWS)
  for (let i = 0; i < 400; i++) {
    step(g, 100, seeded(i))
    expect(g.targets.filter(alive).length <= MAX_TARGETS).toBe(true)
  }
})

test('the camera is fixed: the pointer at the edge does not move the world', async () => {
  const { g } = arena(25, 0, [wall])
  const a = Array.from(renderWorld(g).id)
  g.t = 0
  aimAt(g, { x: COLS - 1, y: 30 })
  for (let i = 0; i < 100; i++) step(g, 33, half)
  g.targets[0]!.age = RISE_MS + 100
  expect(Array.from(renderWorld(g).id)).toEqual(a)
  expect('yaw' in g).toBe(false)
})

test('a target is shaded: a dark body, a lighter head, red when shot', async () => {
  const { g, t } = arena(15)
  const F = renderWorld(g)
  const body = pixelOf(g, t, false)
  const head = pixelOf(g, t, true)
  const lum = (q: number) => (q >> 8) + ((q >> 4) & 15) + (q & 15)
  expect(lum(F.pix[Math.floor(head.y) * F.w + Math.floor(head.x)]!) > lum(F.pix[(Math.floor(body.y) + 3) * F.w + Math.floor(body.x)]!)).toBe(true)
  t.dead = 10
  const q = renderWorld(g).pix[Math.floor(head.y) * F.w + Math.floor(head.x)]!
  expect((q >> 8) > ((q >> 4) & 15) + 6).toBe(true) // red dominates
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
  g.nextSpawn = 1e9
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
  g.nextSpawn = 1e9
  aimAt(g, { x: 65, y: 100 })
  fire(g)
  const tip = muzzleTip(g)!
  const F = draw(g)
  expect(F.pix[Math.round(tip.y) * F.w + Math.round(tip.x)]).toBe(pack(255, 255, 235))
  step(g, 100, half)
  const G = draw(g)
  expect(G.pix[Math.round(tip.y) * G.w + Math.round(tip.x)]).not.toBe(pack(255, 255, 235))
})

test('every cell is a half block with a color and a backgroundColor; the sky and the ground differ', async () => {
  const g = newGame(half, COLS, ROWS)
  const F = draw(g)
  const hexRe = /^#[0-9a-f]{6}$/
  let blocks = 0
  for (let i = 0; i < F.col.length; i++) {
    if (F.ch[i] !== '▀') continue
    blocks++
    expect(hexRe.test(F.col[i]!) && hexRe.test(F.bg[i]!)).toBe(true)
  }
  expect(blocks > COLS * (ROWS - 6)).toBe(true) // all but the HUD text
  expect(F.col[0]).not.toBe(F.col[(ROWS - 3) * COLS])
  expect(new Set(F.col).size > 10).toBe(true)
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
  expect([g.targets, g.marks]).toEqual([[], []])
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
  expect(t[5]![20]).toBe('▀') // the gap
  expect(draw(g).col[5 * COLS + 19]).toBe(hudColors(g.stops, g.t).cross)
  onPointer(g, { type: 'leave', x: 0, y: 0 } as never, () => {})
  expect(text(g)[5]![19]).toBe('▀')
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

// FNV-1a over everything a frame holds: glyphs, colors and background colors
function frameHash(g: Game) {
  const F = draw(g)
  let h = 0x811c9dc5
  const eat = (s: string) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0 }
  eat(F.ch.join('') + F.col.join('') + F.bg.join(''))
  return h.toString(16)
}

test('a seeded frame is the same frame, and it includes a target body', async () => {
  const rng = seeded(7)
  const g = newGame(rng, COLS, ROWS, RIFLE)
  setAim(g, 65, 30)
  for (let i = 0; i < 40; i++) step(g, 100, rng)
  if (!g.targets.some(alive)) { spawn(g, rng); g.targets[g.targets.length - 1]!.age = RISE_MS + 10 }
  const t = g.targets.find(alive)!
  const F = renderWorld(g)
  expect(F.id.includes(100 + t.id)).toBe(true)
  expect(frameHash(g)).toBe('7d7833b9')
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
  for (const x of g.targets) x.age = 500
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

type El = { type: string; props?: { color?: string; backgroundColor?: string }; children: (El | string)[] }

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
  (tree.children as El[]).map(row => (row.children as El[]).map(t => ({ c: t.props?.color ?? '', bg: t.props?.backgroundColor ?? '', text: (t.children as string[]).join('') })))

for (const [cols, rows] of [[136, 59], [200, 70], [300, 90]] as const) {
  test(`a busy frame at ${cols}x${rows} serializes to at most ${BUDGET} characters, and the estimate is an upper bound`, async () => {
    const tree = busyTree(cols, rows)
    const size = JSON.stringify(tree).length
    expect(size <= BUDGET).toBe(true)
    expect(estimate(runsOf(tree)) >= size).toBe(true)
    expect(tree.children.length).toBe(rows)
  })
}

test('the budget loop gives up color depth, then the second pixel, but never the frame; a tiny budget still draws every row', async () => {
  const g = newGame(seeded(5), 136, 59, RIFLE)
  const [fine, coarse] = [fit(g, 1e9), fit(g, 1)]
  expect(fine.rows.length).toBe(59)
  expect(coarse.rows.length).toBe(59)
  expect(estimate(coarse.rows) < estimate(fine.rows)).toBe(true)
  expect(coarse.rows.every(r => r.every(x => x.bg === '' || x.text !== '▀'.repeat(x.text.length)))).toBe(true) // one pixel per cell: no half blocks with a backgroundColor
})

test('adjacent cells of the same colors are one run, and a half block of one color is a full block with no backgroundColor', async () => {
  const F = draw(newGame(half, 10, 2))
  F.ch.fill('▀'); F.col.fill('#112233'); F.bg.fill('#112233')
  expect(runs(F, 0)).toEqual([{ c: '#112233', bg: '', text: '█'.repeat(10) }])
  F.bg[3] = '#445566'
  expect(runs(F, 0).map(r => r.text)).toEqual(['███', '▀', '██████'])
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
