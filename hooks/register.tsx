import { atom, read, update } from 'claude-code'
import type { EngineInterface as Engine, Register, Timer } from 'claude-code'

import { gradientColor, randomPalette } from './palettes'
import { COLS, MIN_ROWS, randomShape, renderTiled, ROWS, SHAPES } from './shapes'
import type { ShapeName } from './shapes'

// Empty frame = band hidden.
const frame = atom({ plugin: 'ascii-spin', key: 'frame' } as const, [])

const STORE_KEY = 'shape' // a ShapeName, 'random' or 'off'
const EVERY_KEY = 'every' // seconds between shapes in random mode
const DEFAULT_EVERY = 10
const MAX_EVERY = 3600
const TICK_MS = 100
const PREVIEW_MS = 3000
const RESERVE_ROWS = 8 // shortcut: a fixed guess at the other bands' height, measure it if they outgrow it

// Module state: a reload starts it over, and session.start clears the frame.
let tick: Timer | undefined
let preview: Timer | undefined
type Choice = ShapeName | 'random' | 'off'
let shape: Choice = 'donut'
let every = DEFAULT_EVERY
let a = 0
let b = 0
let phase = 0 // how far the gradient has scrolled
let palette = randomPalette()
let fit = ROWS // rows the shape is drawn at, learned at each draw
let fitCols = COLS // columns the band can hold, learned at each draw
let room: { rows: number; cols: number } | undefined // the band's space, from the last draw
let reserved = 0 // rows held back for other mods' bands at the last draw

function start($: Engine) {
  if (tick || shape === 'off') return
  const isRandom = shape === 'random'
  let name = shape === 'random' ? randomShape() : shape
  let ticks = 0
  palette = randomPalette() // a fresh gradient each time the shape appears
  tick = $.clock.every(TICK_MS, () => {
    ticks += 1
    if (isRandom && ticks % Math.round((every * 1000) / TICK_MS) === 0) name = randomShape(name)
    a += 0.14
    b += 0.065
    phase += 0.011 // gradient loops every ~9 s
    void update($, frame, () => renderTiled(name, a, b, fit, fitCols))
  })
}

// Which limit sets the size: this mod's cap, the band's height, or the terminal's width.
function sizeNote(): string {
  if (!room) return ''
  const by = fit === ROWS ? 'the mod cap' : 'the band height'
  return ` Size: ${fit} rows x ${fitCols} cols (cap ${ROWS} rows; band has ${room.rows} rows x ${room.cols} cols${reserved ? `, ${reserved} kept for other mods` : ''}; height limited by ${by}).`
}

async function stop($: Engine) {
  tick?.cancel()
  tick = undefined
  await update($, frame, () => [])
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const saved = await $.store.get(STORE_KEY)
    if (saved === 'off' || saved === 'random' || SHAPES.includes(saved as ShapeName)) shape = saved as Choice
    const savedEvery = Number(await $.store.get(EVERY_KEY))
    if (savedEvery >= 1 && savedEvery <= MAX_EVERY) every = savedEvery
    await $.command.register({
      name: 'spin',
      description: 'Pick the rotating shape shown while Claude works',
      argumentHint: `<shape> | random [seconds] | off`,
    })
    await stop($) // a reload mid-turn would otherwise leave a frozen frame
    return next(e)
  })

  on('command.run', { command: 'spin' }, async ($, e) => {
    const [arg = '', secs, ...extra] = e.args.trim().toLowerCase().split(/\s+/)
    const current = shape === 'random' ? `random, a new shape every ${every}s` : shape
    const usage = 'Usage: /spin <shape>, /spin random [seconds], or /spin off.'
    if (arg === '') {
      return { text: `Current: ${current}. Shapes: ${SHAPES.join(', ')}. ${usage}${sizeNote()}` }
    }
    if (arg === 'random') {
      const n = secs === undefined ? DEFAULT_EVERY : Number(secs)
      if (extra.length > 0 || !Number.isFinite(n) || n < 1 || n > MAX_EVERY) {
        return { text: `"/spin random" takes a number of seconds from 1 to ${MAX_EVERY}, for example /spin random 5.` }
      }
      every = n
      await $.store.set(EVERY_KEY, every)
    } else if (secs !== undefined || (arg !== 'off' && !SHAPES.includes(arg as ShapeName))) {
      return { text: `Unknown choice "${e.args.trim()}". Shapes: ${SHAPES.join(', ')}. ${usage}` }
    }
    shape = arg as Choice
    await $.store.set(STORE_KEY, shape)
    await stop($)
    if (shape === 'off') return { text: 'Spinner off.' }
    // short preview, since the shape otherwise only shows during a turn
    start($)
    preview?.cancel()
    preview = $.clock.after(PREVIEW_MS, () => void stop($))
    const set = shape === 'random' ? `random: a new shape every ${every}s while Claude works` : shape
    return { text: `Spinner set to ${set}.${sizeNote()}` }
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) {
      preview?.cancel()
      start($)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) await stop($)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    fit = Math.min(ROWS, e.props.maxRows)
    fitCols = Math.max(1, e.props.bodyColumns - 1) // full width; each shape scales to whichever limit it meets first
    room = { rows: e.props.maxRows, cols: e.props.bodyColumns }
    const rows = await read($, frame)
    if (rows.length === 0 || e.props.hasSurvey || fit < MIN_ROWS || rows.length > e.props.maxRows) {
      return next(e)
    }
    // stack above the bands beneath (atlas, ponytail) instead of replacing them
    const below = await next(e).catch(() => undefined)
    const limit = below ? e.props.maxRows - RESERVE_ROWS : e.props.maxRows
    reserved = below ? RESERVE_ROWS : 0
    fit = Math.min(ROWS, limit)
    // too short a slot would make it scroll; skip rather than draw half a shape
    if (fit < MIN_ROWS || rows.length > limit) return below
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {rows.map((row, i) => (
          <Text color={gradientColor(palette.stops, phase + (i / rows.length) * 0.5)}>{row}</Text>
        ))}
        {below}
      </Box>
    )
  })
}
