import type { ClientKeyEvent, ClientModule, ClientPointerEvent, JsonValue } from 'claude-code'

import { gradientColor, PALETTES } from './palettes'

// `/spin game`: a tiny firing range in the band above the prompt. The surface module is at the bottom;
// everything above it is pure (randomness is a parameter) so tests can drive it without mounting.

export type Rng = () => number
export type Weapon = { name: string; mag: number; reserve: number }
export type Target = { d: number; x: number; vx: number; age: number; ttl: number; color: string }
export type Mark = { x: number; y: number; ch: string; ttl: number }
export type Game = {
  cols: number
  rows: number
  t: number // ms since the round began
  stops: string[] // this round's palette
  weapon: Weapon
  ammo: number
  reserve: number
  reloadLeft: number // ms until the magazine is full again; 0 = not reloading
  nextSpawn: number // ms
  targets: Target[]
  marks: Mark[]
  feed: string[]
  cross?: { x: number; y: number }
  kills: number
  hs: number
  shots: number
  hits: number
  money: number
}
export type Shot = 'hit' | 'miss' | 'idle'

export const WEAPONS: Weapon[] = [
  { name: 'AK-47', mag: 30, reserve: 90 },
  { name: 'M4A1-S', mag: 20, reserve: 80 },
  { name: 'AWP', mag: 5, reserve: 30 },
  { name: 'Desert Eagle', mag: 7, reserve: 35 },
  { name: 'MP5-SD', mag: 30, reserve: 120 },
]

export const ROUND_MS = 115_000 // the round clock starts at 1:55
export const RELOAD_MS = 2000
export const MAX_TARGETS = 5
const TICK_MS = 60
const FALLBACK = { cols: 60, rows: 8 } // before the first layout
const SPRITES = [[' o ', '-+-'], [' O ', '/|\\'], [' O ', '/|\\', '/ \\']] // far, middle, near
const MARK_MS = { x: 200, '.': 500 }

const pick = <T,>(list: T[], rng: Rng): T => list[Math.floor(rng() * list.length)]!

/** What a round resets: the clock, a random weapon and palette, a full magazine. */
function freshRound(rng: Rng) {
  const weapon = pick(WEAPONS, rng)
  return { t: 0, stops: pick(PALETTES, rng).stops, weapon, ammo: weapon.mag, reserve: weapon.reserve, reloadLeft: 0, nextSpawn: 300 }
}

export function newGame(rng: Rng = Math.random, cols = FALLBACK.cols, rows = FALLBACK.rows): Game {
  return { cols, rows, ...freshRound(rng), targets: [], marks: [], feed: [], kills: 0, hs: 0, shots: 0, hits: 0, money: 800 }
}

/** Kill money by depth: 600 at the far horizon down to 300 at the nearest, rounded to 10. */
export const bounty = (d: number) => Math.round((600 - 300 * d) / 10) * 10

export const horizonRow = (g: Pick<Game, 'rows'>) => Math.floor(g.rows * 0.4)
const sprite = (t: Target) => SPRITES[t.d < 0.3 ? 0 : t.d < 0.65 ? 1 : 2]!

/** The cells a target covers: its feet sit on a ground row that falls lower the nearer it is. */
export function box(g: Game, t: Target) {
  const s = sprite(t)
  const ground = Math.max(1, g.rows - horizonRow(g) - 1)
  const feet = horizonRow(g) + 1 + Math.floor(t.d * (ground - 1))
  return { x0: Math.round(t.x), y0: Math.max(0, feet - s.length + 1), w: s[0]!.length, h: s.length, feet }
}

export function spawn(g: Game, rng: Rng = Math.random): void {
  const d = Math.max(0.04, rng() ** 2.5) // skewed toward the far end
  const t: Target = {
    d, x: 0, vx: (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 1.5), age: 0, ttl: 1500 + rng() * 1500,
    color: `#${Math.floor(0x555555 + rng() * 0xaaaaaa).toString(16)}`,
  }
  t.x = rng() * Math.max(0, g.cols - sprite(t)[0]!.length)
  g.targets.push(t)
}

function strafe(g: Game, t: Target, dt: number) {
  const max = Math.max(0, g.cols - sprite(t)[0]!.length)
  t.x += (t.vx * dt) / 1000
  if (t.x < 0 || t.x > max) {
    t.x = Math.min(max, Math.max(0, t.x))
    t.vx = -t.vx
  }
}

export function startReload(g: Game): void {
  if (g.reloadLeft > 0 || g.ammo >= g.weapon.mag || g.reserve === 0) return
  g.reloadLeft = RELOAD_MS
}

function finishReload(g: Game) {
  const take = Math.min(g.weapon.mag - g.ammo, g.reserve)
  g.ammo += take
  g.reserve -= take
}

/** Moves the round on by `dt` ms: timers, spawns, strafing, expiry, the reload. `still`: motion reduced. */
export function step(g: Game, dt: number, rng: Rng = Math.random, still = false): void {
  g.t += dt
  if (g.t >= ROUND_MS) { // the clock hit 0:00: a new round; kills, HS, ACC and money carry over
    Object.assign(g, freshRound(rng), { targets: [], marks: [] })
    return
  }
  g.nextSpawn -= dt
  if (g.nextSpawn <= 0) {
    if (g.targets.length < MAX_TARGETS) spawn(g, rng)
    g.nextSpawn = 600 + rng() * 900
  }
  for (const t of g.targets) {
    t.age += dt
    if (!still) strafe(g, t, dt)
  }
  g.targets = g.targets.filter(t => t.age < t.ttl)
  for (const m of g.marks) m.ttl -= dt
  g.marks = g.marks.filter(m => m.ttl > 0)
  if (g.reloadLeft > 0 && (g.reloadLeft -= dt) <= 0) {
    g.reloadLeft = 0
    finishReload(g)
  }
}

function hitAt(g: Game, x: number, y: number) {
  for (const t of [...g.targets].sort((a, b) => b.d - a.d)) { // the nearer target is in front
    const b = box(g, t)
    if (x >= b.x0 && x < b.x0 + b.w && y >= b.y0 && y < b.y0 + b.h) return { t, hs: b.h > 1 && y === b.y0 }
  }
}

function kill(g: Game, t: Target, hs: boolean) {
  g.targets = g.targets.filter(o => o !== t)
  g.hits += 1
  g.kills += 1
  const pay = bounty(t.d) + (hs ? 100 : 0)
  g.money += pay
  if (hs) g.hs += 1
  g.feed = [...g.feed, `you [${g.weapon.name}] > target${hs ? ' HS' : ''} +$${pay}`].slice(-3)
}

/** A shot at a cell: 'hit' kills the target there, 'miss' leaves an impact, 'idle' = no round fired. */
export function fire(g: Game, x: number, y: number): Shot {
  if (g.reloadLeft > 0 || g.ammo === 0) {
    startReload(g)
    return 'idle'
  }
  g.ammo -= 1
  g.shots += 1
  const found = hitAt(g, x, y)
  if (found) kill(g, found.t, found.hs)
  const ch = found ? 'x' : '.'
  g.marks.push({ x, y, ch, ttl: MARK_MS[ch] })
  if (g.ammo === 0) startReload(g)
  return found ? 'hit' : 'miss'
}

// --- colors: each HUD element has its own, drifting along the round's palette

export const HUD_IDS = ['timer', 'feed', 'health', 'money', 'weapon', 'stats', 'cross'] as const
export type HudId = (typeof HUD_IDS)[number]

export function hudColors(stops: string[], t: number): Record<HudId, string> {
  const out = {} as Record<HudId, string>
  HUD_IDS.forEach((id, i) => { out[id] = gradientColor(stops, t / 4000 + i / HUD_IDS.length) })
  return out
}

// --- drawing

type Cell = { ch: string; c: string }
type Grid = (Cell | undefined)[][]

function put(grid: Grid, x: number, y: number, text: string, c: string, solid = false) {
  for (let i = 0; i < text.length; i++) {
    const row = grid[y]
    if (row && x + i >= 0 && x + i < row.length && (solid || text[i] !== ' ')) row[x + i] = { ch: text[i]!, c }
  }
}

function drawScene(g: Game, grid: Grid) {
  const h = horizonRow(g)
  const tone = (base: number, y: number) => gradientColor(g.stops, base + y * 0.02 + g.t / 60000)
  for (let y = 0; y < g.rows; y++) {
    for (let x = 0; x < g.cols; x++) {
      if (y < h && (x * 7 + y * 13) % 23 === 0) put(grid, x, y, '.', tone(0.1, y))
      if (y > h && (x + y * 5) % (3 + (y - h) * 2) === 0) put(grid, x, y, '.', tone(0.7, y)) // sparser, nearer
    }
  }
  put(grid, 0, h, '-'.repeat(g.cols), tone(0.45, h))
}

function drawTargets(g: Game, grid: Grid) {
  for (const t of [...g.targets].sort((a, b) => a.d - b.d)) {
    const b = box(g, t)
    sprite(t).forEach((line, i) => put(grid, b.x0, b.y0 + i, line, t.color))
  }
}

function drawHud(g: Game, grid: Grid, col: Record<HudId, string>) {
  const last = g.rows - 1
  const left = Math.max(0, ROUND_MS - g.t)
  const clock = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`
  const gun = g.reloadLeft > 0 ? 'RELOADING' : `${g.ammo} / ${g.reserve}`
  const acc = g.shots === 0 ? 0 : Math.round((g.hits / g.shots) * 100)
  const stats = `K ${g.kills}  HS ${g.hs}  ACC ${acc}%`
  const weapon = `${g.weapon.name}  ${gun}`
  put(grid, Math.floor((g.cols - clock.length) / 2), 0, clock, col.timer, true)
  g.feed.forEach((line, i) => put(grid, g.cols - line.length, i, line, col.feed, true))
  put(grid, 0, last, '+ 100', col.health, true)
  put(grid, 7, last, `$ ${g.money}`, col.money, true)
  put(grid, g.cols - weapon.length, last, weapon, col.weapon, true)
  put(grid, Math.floor((g.cols - stats.length) / 2), last, stats, col.stats, true)
}

function drawCrosshair(g: Game, grid: Grid, color: string) {
  if (!g.cross) return
  const { x, y } = g.cross
  put(grid, x - 1, y, '-', color)
  put(grid, x + 1, y, '-', color)
  put(grid, x, y - 1, '|', color)
  put(grid, x, y + 1, '|', color)
}

/** The whole frame as a grid of colored cells. */
export function draw(g: Game): Grid {
  const grid: Grid = Array.from({ length: g.rows }, () => Array.from<Cell | undefined>({ length: g.cols }))
  const col = hudColors(g.stops, g.t)
  drawScene(g, grid)
  drawTargets(g, grid)
  for (const m of g.marks) put(grid, m.x, m.y, m.ch, col.cross)
  drawHud(g, grid, col)
  drawCrosshair(g, grid, col.cross)
  return grid
}

// --- the surface module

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

const games = new WeakMap<object, Game>() // one round per instance; the surface object is stable across calls

export const killPayload = (g: Game) => ({ kills: g.kills, hs: g.hs, shots: g.shots, hits: g.hits, money: g.money })

function onPointer(g: Game, e: ClientPointerEvent, post: (data: JsonValue) => void) {
  if (e.type === 'leave') g.cross = undefined
  else if (e.type !== 'up') g.cross = { x: e.x, y: e.y }
  if (e.type !== 'down') return
  if (e.button === 'right') startReload(g)
  else if (e.button === 'left' && fire(g, e.x, e.y) === 'hit') {
    post(killPayload(g))
  }
}

const Range: ClientModule<JsonValue, number> = (props, surface) => {
  const seed = typeof props === 'object' && props && !Array.isArray(props) ? (props as { seed?: JsonValue }).seed : undefined
  const rng = typeof seed === 'number' ? seeded(seed) : Math.random
  let g = games.get(surface)
  if (!g) {
    const game = (g = newGame(rng))
    games.set(surface, game)
    let n = 0
    const redraw = () => surface.setState(++n)
    surface.every(TICK_MS, () => { step(game, TICK_MS, rng, surface.isMotionReduced); redraw() })
    surface.onPointer(e => { onPointer(game, e, data => surface.post(data)); redraw() })
    surface.onKey((e: ClientKeyEvent) => { if (e.key === 'r') startReload(game); redraw() })
  }
  if (surface.columns > 0) { g.cols = surface.columns; g.rows = surface.rows }
  const { Box, Text } = surface.elements
  return (
    <Box flexDirection="column">
      {draw(g).map(row => <Box>{runs(row).map(r => <Text color={r.c || undefined}>{r.text}</Text>)}</Box>)}
    </Box>
  )
}

/** A row as runs of one color; an empty cell is a space in the last color. */
export function runs(row: (Cell | undefined)[]): { c: string; text: string }[] {
  const out: { c: string; text: string }[] = []
  for (const cell of row) {
    const last = out[out.length - 1]
    if (!cell) {
      if (last) last.text += ' '
      else out.push({ c: '', text: ' ' })
    } else if (last && last.c === cell.c) last.text += cell.ch
    else out.push({ c: cell.c, text: cell.ch })
  }
  return out
}

export default Range
