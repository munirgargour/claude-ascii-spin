import { expect, mock, test } from 'claude-code/testing'

import {
  alive, bounty, DROP_MS, fire, killPayload, MAX_TARGETS, newGame, pickAt, project, render, RELOAD_MS, RISE_MS, ROUND_MS, seeded,
  spawn, standing, step,
} from '../hooks/fps'
import type { Crate, Game, Target } from '../hooks/fps'
import { PALETTES } from '../hooks/palettes'
import { draw, HUD_IDS, hudColors, parseGun, RIFLE } from '../hooks/range'

const half = () => 0.5
const SEED = 1234
const COLS = 120
const ROWS = 60

const text = (g: Game) => {
  const F = draw(g)
  return Array.from({ length: F.rows }, (_, y) => F.ch.slice(y * F.cols, (y + 1) * F.cols).join(''))
}

// A game with no crates but those given, and one standing target at (x, z).
function arena(z: number, x = 0, crates: Crate[] = []) {
  const g = newGame(half, COLS, ROWS)
  g.crates = crates
  const t: Target = { id: g.nextId++, x, z, age: RISE_MS + 100, ttl: 60_000 }
  g.targets.push(t)
  return { g, t }
}

/** The first cell (row-major) of the target in the id-buffer; `head`: only its head cells. */
function cellOf(g: Game, t: Target, head: boolean) {
  const F = render(g)
  for (let i = 0; i < F.id.length; i++) {
    if (F.id[i]! >= 100 && g.targets.find(o => o.id === F.id[i]! - 100) === t && (!head || F.head[i] === 1)) {
      return { x: i % g.cols, y: Math.floor(i / g.cols) }
    }
  }
  throw new Error('target not visible')
}

const wall: Crate = { x0: -3, x1: 3, z0: 10, z1: 12, h: 4, hue: 2 } // covers the middle of the view

test('projection: a farther point is nearer the horizon and smaller', async () => {
  const g = newGame(half, COLS, ROWS)
  const near = project(g, 0, 0, 10)!
  const far = project(g, 0, 0, 30)!
  const hy = ROWS * 0.45
  expect(near.y > far.y && far.y > hy).toBe(true) // ground points sit below the horizon, the far one closer to it
  expect(far.scale < near.scale).toBe(true)
  expect(project(g, 0, 0, -5)).toBe(null) // behind the eye
  expect(project(g, 5, 0, 10)!.x > near.x).toBe(true) // +x is to the right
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

test('occlusion: a target directly behind a crate is not hit by a click on that cell, and the crate is', async () => {
  const { g, t } = arena(25, 0, [wall])
  // the same target in the open is there to be hit
  const open = arena(25)
  const c = cellOf(open.g, open.t, false)
  expect(pickAt(open.g, c.x, c.y).kind).toBe('target')
  // behind the wall the click lands on the crate, and the shot is a miss
  expect(pickAt(g, c.x, c.y).kind).toBe('crate')
  expect(pickAt(g, c.x, c.y).crate).toBe(wall)
  expect(fire(g, c.x, c.y)).toBe('miss')
  expect([t.dead, g.kills, g.hits, g.shots]).toEqual([undefined, 0, 0, 1])
  expect(g.marks[0]?.w).toBeDefined() // dust where the ray met the crate
})

test('a click on a visible target kills it: kill, money by distance, kill feed; the head pays 100 more', async () => {
  const body = arena(20)
  const b = cellOf(body.g, body.t, false)
  const before = body.g.ammo
  expect(fire(body.g, b.x, b.y + 2)).toBe('hit') // two rows under its top: the body
  expect([body.g.kills, body.g.hits, body.g.shots, body.g.hs, body.g.ammo]).toEqual([1, 1, 1, 0, before - 1])
  expect(body.g.money).toBe(800 + bounty(20))
  expect(body.g.feed[0]).toBe(`you [${body.g.weapon.name}] > target +$${bounty(20)}`)
  expect(alive(body.t)).toBe(false) // it drops

  const head = arena(20)
  const h = cellOf(head.g, head.t, true)
  expect(fire(head.g, h.x, h.y)).toBe('hit')
  expect([head.g.hs, head.g.money]).toEqual([1, 800 + bounty(20) + 100])
  expect(head.g.feed[0]).toContain('HS')
  expect(killPayload(head.g)).toEqual({ kills: 1, hs: 1, shots: 1, hits: 1, money: head.g.money })
})

test('far targets pay more: 300 at 8 m up to 600 at 45 m', async () => {
  expect([bounty(8), bounty(26.5), bounty(45), bounty(100)]).toEqual([300, 450, 600, 600])
})

test('a click on the sky or the ground misses and costs a round; the ground leaves dust that fades', async () => {
  const g = newGame(half, COLS, ROWS)
  g.crates = []
  const before = g.ammo
  expect(fire(g, 3, 0)).toBe('miss') // sky: nothing to puff
  expect(g.marks.length).toBe(0)
  expect(fire(g, 60, 50)).toBe('miss') // ground
  expect([g.ammo, g.shots, g.hits, g.kills]).toEqual([before - 2, 2, 0, 0])
  expect(g.marks.length).toBe(1)
  step(g, 600, half)
  expect(g.marks.length).toBe(0)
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

test('the view yaws when the pointer nears an edge, never past 25 degrees', async () => {
  const g = newGame(half, COLS, ROWS)
  g.cross = { x: COLS - 1, y: 10 }
  for (let i = 0; i < 100; i++) step(g, 33, half)
  expect(Math.abs(g.yaw - (25 * Math.PI) / 180) < 0.01).toBe(true)
  g.cross = { x: 0, y: 10 }
  for (let i = 0; i < 100; i++) step(g, 33, half)
  expect(Math.abs(g.yaw + (25 * Math.PI) / 180) < 0.01).toBe(true)
  g.cross = { x: COLS / 2, y: 10 }
  for (let i = 0; i < 100; i++) step(g, 33, half)
  expect(Math.abs(g.yaw) < 0.01).toBe(true)
})

test('the gun is drawn at the bottom right, kicks 2 rows up with a muzzle flash on fire, and falls back to a rifle', async () => {
  const rows = ['  ==[AAAA', '<=BBBBBBBBB', '   CCCC']
  const g = newGame(half, COLS, ROWS, { name: 'Test Gun', rows })
  const w = 11
  const y0 = ROWS - 1 - rows.length
  const at = (t: string[], dy: number) => rows.forEach((r, i) => expect(t[y0 + dy + i]!.slice(COLS - w, COLS - w + r.length).trimStart()).toBe(r.trimStart()))
  at(text(g), 0)
  expect(text(g)[y0 + 1]!.slice(COLS - w - 2, COLS - w)).not.toBe('+*')

  g.crates = []
  expect(fire(g, 60, 50)).toBe('miss')
  const kicked = text(g)
  at(kicked, -2) // two rows up
  expect(kicked[y0 - 2 + 1]!.slice(COLS - w - 2, COLS - w)).toBe('+*') // the flash, left of the left-most cell
  step(g, 130, half)
  at(text(g), 0) // settled after ~120 ms

  const rifle = text(newGame(half, COLS, ROWS))
  expect(rifle[ROWS - 1 - RIFLE.length + 1]).toContain('===[]_|__|_')
  expect(parseGun({ name: 'x', rows: 5 })).toBe(null)
  expect(parseGun({ name: 'x', rows: Array(30).fill('y'.repeat(80)) })!.rows.length).toBe(16)
})

test('the gun sits still when motion is reduced and bobs otherwise', async () => {
  const bobbing = newGame(half, COLS, ROWS, { name: 'g', rows: ['GGGG'] })
  const still = newGame(half, COLS, ROWS, { name: 'g', rows: ['GGGG'] })
  const rowOfGun = (g: Game) => text(g).findIndex(r => r.includes('GGGG'))
  const seen = new Set<number>()
  const fixed = new Set<number>()
  for (let i = 0; i < 80; i++) {
    step(bobbing, 100, half, false)
    step(still, 100, half, true)
    seen.add(rowOfGun(bobbing))
    fixed.add(rowOfGun(still))
  }
  expect(seen.size).toBe(2)
  expect(fixed.size).toBe(1)
})

test('at 0:00 a new round starts: new weapon, palette, crates, full magazine, clock 1:55; the score carries', async () => {
  const g = newGame(half, COLS, ROWS)
  g.kills = 3; g.hs = 1; g.shots = 4; g.hits = 3; g.money = 1500
  g.ammo = 0; g.reserve = 0; g.reloadLeft = 500
  g.crates = []
  spawn(g, half); g.marks.push({ x: 5, y: 5, ch: 'X', ttl: 10_000 })
  const stops = g.stops
  step(g, ROUND_MS, () => 0) // rng 0: AK-47, the first palette
  expect(g.weapon.name).toBe('AK-47')
  expect(g.stops).toBe(PALETTES[0]!.stops)
  expect(g.stops).not.toBe(stops)
  expect([g.ammo, g.reserve, g.reloadLeft, g.t]).toEqual([30, 90, 0, 0])
  expect([g.targets, g.marks]).toEqual([[], []])
  expect(g.crates.length >= 6).toBe(true)
  expect([g.kills, g.hs, g.shots, g.hits, g.money]).toEqual([3, 1, 4, 3, 1500])
  expect(text(g)[0]).toContain('1:55')
})

test('with a gun model the weapon is that gun, and it stays across rounds', async () => {
  const g = newGame(half, COLS, ROWS, { name: 'M4A1-S', rows: ['x'] })
  expect([g.weapon.name, g.weapon.mag]).toEqual(['M4A1-S', 20])
  step(g, ROUND_MS, () => 0)
  expect(g.weapon.name).toBe('M4A1-S')
})

test('an empty magazine reloads by itself and refills after the reload time', async () => {
  const g = newGame(half, COLS, ROWS)
  const { mag, reserve } = g.weapon
  g.ammo = 1
  fire(g, 0, 0)
  expect(g.ammo).toBe(0)
  expect(g.reloadLeft).toBe(RELOAD_MS)
  expect(fire(g, 0, 0)).toBe('idle')
  expect(g.shots).toBe(1)
  step(g, RELOAD_MS - 100, half)
  expect(g.ammo).toBe(0)
  step(g, 200, half)
  expect([g.ammo, g.reserve, g.reloadLeft]).toEqual([mag, reserve - mag, 0])
})

test('every HUD element changes color between two times far enough apart', async () => {
  const stops = ['#ff0000', '#00ff00', '#0000ff']
  const a = hudColors(stops, 0)
  const b = hudColors(stops, 2000)
  for (const id of HUD_IDS) expect(a[id] === b[id]).toBe(false)
  expect(new Set(Object.values(a)).size).toBe(HUD_IDS.length)
})

test('the frame shows the CS HUD: clock, weapon, health, money, stats and the crosshair', async () => {
  const g = newGame(half, COLS, ROWS)
  g.cross = { x: 20, y: 5 }
  const t = text(g)
  expect(t[0]).toContain('1:55')
  expect(t[ROWS - 1]).toContain('+ 100')
  expect(t[ROWS - 1]).toContain('$ 800')
  expect(t[ROWS - 1]).toContain(`${g.weapon.name}  ${g.ammo} / ${g.reserve}`)
  expect(t[ROWS - 1]).toContain('K 0  HS 0  ACC 0%')
  expect([t[5]![19], t[5]![21], t[4]![20], t[6]![20]]).toEqual(['-', '-', '|', '|'])
  expect(draw(g).col[5 * COLS + 19]).toBe(hudColors(g.stops, g.t).cross)
})

test('a seed repeats a round', async () => {
  const a = newGame(seeded(SEED))
  const b = newGame(seeded(SEED))
  expect([a.weapon, a.crates]).toEqual([b.weapon, b.crates])
  expect(seeded(SEED)() === seeded(SEED + 1)()).toBe(false)
})

// FNV-1a over everything a frame holds: glyphs, colors, depth and ids
function frameHash(g: Game) {
  const F = draw(g)
  let h = 0x811c9dc5
  const eat = (s: string) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0 }
  eat(F.ch.join('') + F.col.join('') + Array.from(F.id).join(',') + Array.from(F.depth, d => d.toFixed(3)).join(','))
  return h.toString(16)
}

test('a seeded round draws the same frames: straight ahead and yawed', async () => {
  const rng = seeded(7)
  const g = newGame(rng, COLS, ROWS, { name: 'g', rows: RIFLE })
  g.cross = { x: 60, y: 30 }
  for (let i = 0; i < 40; i++) step(g, 100, rng)
  const ahead = frameHash(g)
  g.cross = { x: COLS - 1, y: 30 }
  for (let i = 0; i < 20; i++) step(g, 100, rng)
  expect([ahead, frameHash(g)]).toEqual(['e51c404e', '8af80cbb'])
})

test('a frame at 120x60 renders well under 8 ms', async () => {
  const g = newGame(seeded(3), COLS, ROWS, { name: 'g', rows: RIFLE })
  g.cross = { x: 60, y: 30 }
  for (let i = 0; i < 6; i++) spawn(g, seeded(i))
  for (const t of g.targets) t.age = 500
  draw(g) // warm up and allocate the buffers
  const n = 60
  const start = performance.now()
  for (let i = 0; i < n; i++) draw(g)
  const ms = (performance.now() - start) / n
  expect(ms < 8).toBe(true)
})

test('mounted: /spin game opens the real range pane; pointer, key and ticks keep it mounted and change the frame', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('store.set', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'spin', args: 'game' } as Parameters<typeof $.command.run>[0])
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
  await ui.pointer({ type: 'down', x: 5, y: 1, button: 'right' })
  await ui.key({ key: 'r' })
  await ui.advance(2500)
  expect((await ui.findAll({ type: 'Client' })).length).toBe(1)
  expect(await frame()).not.toBe(before)
  await ui.unmount()
})
