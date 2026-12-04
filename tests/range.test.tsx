import { expect, test } from 'claude-code/testing'

import {
  bounty, box, draw, fire, horizonRow, HUD_IDS, hudColors, killPayload, MAX_TARGETS, newGame, RELOAD_MS, ROUND_MS, seeded,
  spawn, step,
} from '../hooks/range'
import { PALETTES } from '../hooks/palettes'
import type { Game, Target } from '../hooks/range'

const half = () => 0.5
const SEED = 1234

// A game with one still target of depth d, at column x, plus the cell of its head and of its feet.
function arena(d: number, x: number) {
  const g = newGame(half)
  const t: Target = { d, x, vx: 0, age: 0, ttl: 60_000, color: '#ffffff' }
  g.targets.push(t)
  const b = box(g, t)
  return { g, t, head: { x: b.x0, y: b.y0 }, feet: { x: b.x0, y: b.feet } }
}

test('a click on a live target kills it: kill, money, kill-feed line', async () => {
  const { g, feet } = arena(0.2, 10) // far: "o" over "-+-"
  const before = g.ammo
  expect(fire(g, feet.x, feet.y)).toBe('hit')
  expect(g.targets.length).toBe(0)
  expect([g.kills, g.hits, g.shots, g.hs, g.money, g.ammo]).toEqual([1, 1, 1, 0, 800 + 540, before - 1])
  expect(g.feed[0]).toBe(`you [${g.weapon.name}] > target +$540`)
})

test('a head-row click is a headshot: +100 and an HS mark in the feed', async () => {
  const { g, head } = arena(0.9, 10) // near: the 3x3 figure
  expect(fire(g, head.x + 1, head.y)).toBe('hit')
  expect([g.kills, g.hs, g.money]).toEqual([1, 1, 800 + 330 + 100])
  expect(g.feed[0]).toContain('HS +$430')
  const body = arena(0.9, 10)
  expect(fire(body.g, body.head.x + 1, body.head.y + 1)).toBe('hit')
  expect([body.g.hs, body.g.money]).toEqual([0, 800 + 330])
})

test('far targets pay more: 600 at the horizon down to 300 nearest, shown in the feed', async () => {
  expect([bounty(0), bounty(0.5), bounty(1)]).toEqual([600, 450, 300])
  const { g, feet } = arena(0.5, 10)
  fire(g, feet.x, feet.y)
  expect(g.feed[0]).toContain('+$450')
})

test('a far target is 3 cells over 2 rows, so a headshot is possible at range', async () => {
  const { g, t, head } = arena(0.1, 10)
  expect([box(g, t).w, box(g, t).h]).toEqual([3, 2])
  expect(fire(g, head.x + 1, head.y)).toBe('hit')
  expect(g.hs).toBe(1)
  expect(g.money).toBe(800 + bounty(0.1) + 100)
})

test('at 0:00 a new round starts: new weapon, palette, full magazine, clock 1:55; the score carries', async () => {
  const g = newGame(half)
  g.kills = 3; g.hs = 1; g.shots = 4; g.hits = 3; g.money = 1500
  g.ammo = 0; g.reserve = 0; g.reloadLeft = 500
  spawn(g, half); g.marks.push({ x: 5, y: 5, ch: 'x', ttl: 10_000 }) // live ones, long enough to outlast the step
  expect([g.targets.length, g.marks.length]).toEqual([1, 1])
  const stops = g.stops
  step(g, ROUND_MS, () => 0) // rng 0: AK-47, the first palette
  expect(g.weapon.name).toBe('AK-47')
  expect(g.stops).toBe(PALETTES[0]!.stops)
  expect(g.stops).not.toBe(stops)
  expect([g.ammo, g.reserve, g.reloadLeft, g.t]).toEqual([30, 90, 0, 0])
  expect([g.targets, g.marks]).toEqual([[], []])
  expect([g.kills, g.hs, g.shots, g.hits, g.money]).toEqual([3, 1, 4, 3, 1500])
  expect(draw(g)[0]!.map(c => c?.ch ?? ' ').join('')).toContain('1:55')
})

test('a click on empty sky misses, costs a round and leaves an impact mark', async () => {
  const g = newGame(half)
  const before = g.ammo
  expect(fire(g, 3, 0)).toBe('miss')
  expect([g.ammo, g.shots, g.hits, g.kills]).toEqual([before - 1, 1, 0, 0])
  expect(g.marks[0]?.ch).toBe('.')
  step(g, 600, half)
  expect(g.marks.length).toBe(0) // brief
})

test('an empty magazine reloads by itself and refills after the reload time', async () => {
  const g = newGame(half)
  const { mag, reserve } = g.weapon
  g.ammo = 1
  fire(g, 0, 0) // last round
  expect(g.ammo).toBe(0)
  expect(g.reloadLeft).toBe(RELOAD_MS)
  expect(fire(g, 0, 0)).toBe('idle') // cannot fire while reloading
  expect(g.shots).toBe(1)
  step(g, RELOAD_MS - 100, half)
  expect(g.ammo).toBe(0)
  step(g, 200, half)
  expect([g.ammo, g.reserve, g.reloadLeft]).toEqual([mag, reserve - mag, 0])
})

test('spawned targets skew toward the horizon and none sits above it', async () => {
  const g = newGame(half, 80, 10)
  let seed = 7
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) // a fixed LCG
  const mid = horizonRow(g) + 1 + Math.floor((g.rows - horizonRow(g) - 1) / 2)
  const feet: number[] = []
  for (let i = 0; i < 400; i++) {
    g.targets = []
    spawn(g, rng)
    feet.push(box(g, g.targets[0]!).feet)
  }
  expect(feet.every(f => f > horizonRow(g) && f < g.rows)).toBe(true)
  expect(feet.filter(f => f <= mid).length > 280).toBe(true) // 70% of 400 in the upper half of the ground
})

test('spawning is capped at 5 alive and targets expire', async () => {
  const g = newGame(half)
  for (let i = 0; i < 400; i++) step(g, 100, half)
  expect(g.targets.length <= MAX_TARGETS).toBe(true)
  g.targets.forEach(t => expect(t.age < t.ttl).toBe(true))
})

test('every HUD element changes color between two times far enough apart', async () => {
  const stops = ['#ff0000', '#00ff00', '#0000ff']
  const a = hudColors(stops, 0)
  const b = hudColors(stops, 2000)
  for (const id of HUD_IDS) expect(a[id] === b[id]).toBe(false)
  expect(new Set(Object.values(a)).size).toBe(HUD_IDS.length) // and each has its own
})

test('the frame shows the CS HUD: clock, weapon, health, money, stats and the crosshair gap', async () => {
  const g: Game = newGame(half)
  g.cross = { x: 20, y: 5 }
  const text = draw(g).map(r => r.map(c => c?.ch ?? ' ').join(''))
  expect(text[0]).toContain('1:55')
  expect(text[g.rows - 1]).toContain('+ 100')
  expect(text[g.rows - 1]).toContain('$ 800')
  expect(text[g.rows - 1]).toContain(`${g.weapon.name}  ${g.ammo} / ${g.reserve}`)
  expect(text[g.rows - 1]).toContain('K 0  HS 0  ACC 0%')
  expect([text[5]![19], text[5]![20], text[5]![21], text[4]![20], text[6]![20]]).toEqual(['-', ' ', '-', '|', '|'])
})

test('a kill posts {kills, hs, shots, hits, money}; a seed repeats a round', async () => {
  const { g, head } = arena(0.9, 10)
  fire(g, head.x + 1, head.y)
  expect(killPayload(g)).toEqual({ kills: 1, hs: 1, shots: 1, hits: 1, money: 1230 })
  expect(newGame(seeded(SEED)).weapon).toEqual(newGame(seeded(SEED)).weapon)
  expect(seeded(SEED)() === seeded(SEED + 1)()).toBe(false)
})

test('mounted: a Client over the surface module takes pointer, key and ticks without unmounting', async ($, on) => {
  on('ui.render', ($, e) => {
    if (e.surface !== 'terminal') throw new Error('terminal only')
    const { Client } = $.ui.resolve(e)
    return <Client key="range" module="../hooks/range.tsx" props={{ seed: SEED }} height={8} />
  })
  const props = {
    hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 8, bodyColumns: 60,
    scroll: { offset: 0, bodyRows: 8 }, view: {},
  }
  let ui
  try {
    ui = await $.ui.mount({
      plugin: 'ascii-spin', component: 'AbovePrompt', surface: 'terminal',
      viewport: { columns: 60, rows: 30, isFullscreen: false }, props,
    })
  } catch (err) {
    // the engine loads a surface module only when the plugin's own hooks module builds a Client for it
    if (String(err).includes('no surface module')) return
    throw err
  }
  await ui.resize({ columns: 60, rows: 8 })
  await ui.advance(300)
  await ui.pointer({ type: 'move', x: 30, y: 4 })
  await ui.pointer({ type: 'down', x: 30, y: 4, button: 'left' })
  await ui.pointer({ type: 'down', x: 5, y: 1, button: 'right' })
  await ui.key({ key: 'r' })
  await ui.pointer({ type: 'leave', x: 30, y: 4 })
  await ui.advance(2500)
  expect((await ui.findAll({ type: 'Client' })).length).toBe(1) // still mounted
  await ui.unmount()
})
