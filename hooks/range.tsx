import type { ClientKeyEvent, ClientModule, ClientPointerEvent, JsonValue } from 'claude-code'

import { fire, killPayload, newGame, project, render, ROUND_MS, seeded, startReload, step } from './fps'
import type { Frame, Game, Gun } from './fps'
import { gradientColor } from './palettes'

// `/spin game`: a first-person firing range in a pane. The 3D world is in fps.ts; this file is the
// surface module: input, the gun viewmodel, the HUD and the composition into colored runs.

const TICK_MS = 33
const FALLBACK = { cols: 80, rows: 24 } // before the first layout
const MAX_GUN = { rows: 16, cols: 48 }
// The built-in rifle, used when the hooks module sends no gun model. The barrel points left.
export const RIFLE = [
  '      __________________________',
  '  ===[]_|__|_______||__\\_______  \\',
  '      \\_______________|_|_|______\\_\\',
  '         |  |      (___)   |__|    \\\\',
  '         |__|                       \\_\\',
]

// --- colors: each HUD element has its own, drifting along the round's palette

export const HUD_IDS = ['timer', 'feed', 'health', 'money', 'weapon', 'stats', 'cross'] as const
export type HudId = (typeof HUD_IDS)[number]

export function hudColors(stops: string[], t: number): Record<HudId, string> {
  const out = {} as Record<HudId, string>
  HUD_IDS.forEach((id, i) => { out[id] = gradientColor(stops, t / 4000 + i / HUD_IDS.length) })
  return out
}

// --- drawing

export function put(F: Frame, x: number, y: number, text: string, c: string, solid = false) {
  if (y < 0 || y >= F.rows) return
  for (let i = 0; i < text.length; i++) {
    if (x + i >= 0 && x + i < F.cols && (solid || text[i] !== ' ')) {
      F.ch[y * F.cols + x + i] = text[i]!
      F.col[y * F.cols + x + i] = c
    }
  }
}

const gunInfo = new WeakMap<string[], { w: number; mx: number; my: number }>()

/** Width of the gun and the cell of its left-most mark (the muzzle), found once per model. */
function measure(rows: string[]) {
  let info = gunInfo.get(rows)
  if (!info) {
    info = { w: Math.max(0, ...rows.map(r => r.length)), mx: Infinity, my: 0 }
    rows.forEach((r, y) => { const x = r.search(/\S/); if (x >= 0 && x < info!.mx) { info!.mx = x; info!.my = y } })
    gunInfo.set(rows, info)
  }
  return info
}

/** The gun at the bottom right, over the world: recoil kicks it up 2 rows with a flash at the muzzle; it bobs while idle. */
function drawGun(g: Game, F: Frame, hud: Record<HudId, string>) {
  const rows = g.gun?.rows ?? RIFLE
  const m = measure(rows)
  const x0 = g.cols - m.w
  const y0 = g.rows - 1 - rows.length + gunLift(g) // the last row is the HUD's
  rows.forEach((line, i) => put(F, x0, y0 + i, line, gradientColor(g.stops, i / rows.length + g.t / 6000)))
  if (g.kick > 0 && m.mx < Infinity) put(F, x0 + m.mx - 2, y0 + m.my, '+*', hud.cross)
}

/** Rows the gun is moved down: -2 while kicked, else the idle bob (0 or 1). */
function gunLift(g: Game) {
  if (g.kick > 0) return -2
  return !g.still && Math.sin(g.t / 450) > 0.5 ? 1 : 0
}

function drawMarks(g: Game, F: Frame, color: string) {
  for (const m of g.marks) {
    let x = m.x
    let y = m.y
    if (m.w) {
      const p = project(g, ...m.w)
      if (!p) continue
      x = Math.round(p.x - 0.5)
      y = Math.round(p.y - 0.5)
    }
    if (m.ch === 'X') { // the hit marker: four diagonals round the crosshair
      put(F, x - 1, y - 1, '\\', color)
      put(F, x + 1, y - 1, '/', color)
      put(F, x - 1, y + 1, '/', color)
      put(F, x + 1, y + 1, '\\', color)
    } else put(F, x, y, m.ttl > 350 ? '*' : '.', color) // dust: a puff, then a speck
  }
}

function drawHud(g: Game, F: Frame, col: Record<HudId, string>) {
  const last = g.rows - 1
  const left = Math.max(0, ROUND_MS - g.t)
  const clock = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`
  const gun = g.reloadLeft > 0 ? 'RELOADING' : `${g.ammo} / ${g.reserve}`
  const acc = g.shots === 0 ? 0 : Math.round((g.hits / g.shots) * 100)
  const stats = `K ${g.kills}  HS ${g.hs}  ACC ${acc}%`
  const weapon = `${g.weapon.name}  ${gun}`
  put(F, Math.floor((g.cols - clock.length) / 2), 0, clock, col.timer, true)
  g.feed.forEach((line, i) => put(F, g.cols - line.length, i, line, col.feed, true))
  put(F, 0, last, '+ 100', col.health, true)
  put(F, 7, last, `$ ${g.money}`, col.money, true)
  put(F, g.cols - weapon.length, last, weapon, col.weapon, true)
  put(F, Math.floor((g.cols - stats.length) / 2), last, stats, col.stats, true)
}

function drawCrosshair(g: Game, F: Frame, color: string) {
  if (!g.cross) return
  const { x, y } = g.cross
  put(F, x - 1, y, '-', color)
  put(F, x + 1, y, '-', color)
  put(F, x, y - 1, '|', color)
  put(F, x, y + 1, '|', color)
}

/** The whole frame: world, targets, marks, the gun, the HUD and the crosshair, in that order. */
export function draw(g: Game): Frame {
  const F = render(g)
  const col = hudColors(g.stops, g.t)
  drawMarks(g, F, col.cross)
  drawGun(g, F, col)
  drawHud(g, F, col)
  drawCrosshair(g, F, col.cross)
  return F
}

/** A row as runs of one color. */
export function runs(F: Frame, y: number): { c: string; text: string }[] {
  const out: { c: string; text: string }[] = []
  for (let x = 0; x < F.cols; x++) {
    const i = y * F.cols + x
    const last = out[out.length - 1]
    if (last && last.c === F.col[i]) last.text += F.ch[i]
    else out.push({ c: F.col[i]!, text: F.ch[i]! })
  }
  return out
}

// --- the surface module

const games = new WeakMap<object, Game>() // one round per instance; the surface object is stable across calls

/** The `gun` prop, trusted no further than its shape: at most 16 rows of 48 columns. */
export function parseGun(v: unknown): Gun | null {
  const gun = v as { name?: unknown; rows?: unknown } | null
  if (!gun || typeof gun !== 'object' || !Array.isArray(gun.rows) || typeof gun.name !== 'string') return null
  const rows = gun.rows.filter((r): r is string => typeof r === 'string').slice(0, MAX_GUN.rows).map(r => r.slice(0, MAX_GUN.cols))
  return rows.length ? { name: gun.name, rows } : null
}

function onPointer(g: Game, e: ClientPointerEvent, post: (data: JsonValue) => void) {
  if (e.type === 'leave') g.cross = undefined
  else if (e.type !== 'up') g.cross = { x: e.x, y: e.y }
  if (e.type !== 'down') return
  if (e.button === 'right') startReload(g)
  else if (e.button === 'left' && fire(g, e.x, e.y) === 'hit') post(killPayload(g))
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
    surface.every(TICK_MS, () => { step(game, TICK_MS, rng, surface.isMotionReduced); redraw() })
    surface.onPointer(e => { onPointer(game, e, data => surface.post(data)); redraw() })
    surface.onKey((e: ClientKeyEvent) => { if (e.key === 'r') startReload(game); redraw() })
  }
  if (surface.columns > 0) { g.cols = surface.columns; g.rows = surface.rows }
  g.still = surface.isMotionReduced
  const { Box, Text } = surface.elements
  const F = draw(g)
  return (
    <Box flexDirection="column">
      {Array.from({ length: F.rows }, (_, y) => <Box>{runs(F, y).map(r => <Text color={r.c || undefined}>{r.text}</Text>)}</Box>)}
    </Box>
  )
}

export default Range
