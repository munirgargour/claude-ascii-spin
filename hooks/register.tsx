import { atom, read, update } from 'claude-code'
import type { EngineInterface as Engine, Register, Timer } from 'claude-code'

import { gradientColor, randomPalette } from './palettes'
import { addGun, COLS, GROUPS, MIN_ROWS, randomShape, renderTiled, ROWS, SHAPES } from './shapes'
import type { Group, ShapeName } from './shapes'

// Empty frame = band hidden.
const frame = atom({ plugin: 'ascii-spin', key: 'frame' } as const, [])

const STORE_KEY = 'shape' // a ShapeName, 'random' or 'off'
const EVERY_KEY = 'every' // seconds between shapes in random mode
const GROUP_KEY = 'group' // which shapes random mode picks from: 'all', 'base' or 'guns'
const UNDERLAY_KEY = 'underlay' // 'on' draws behind the fullscreen window instead of in the band
const DEFAULT_EVERY = 10
const MAX_EVERY = 3600
const TICK_MS = 100
const PREVIEW_MS = 3000
const CHUNK = 4 * 1024 * 1024 // the most one $.fs.read returns

// Module state: a reload starts it over, and session.start clears the frame.
let tick: Timer | undefined
let preview: Timer | undefined
type Choice = ShapeName | 'random' | 'off'
let shape: Choice = 'donut'
let every = DEFAULT_EVERY
let group: Group | 'all' = 'all'
let underlay = false
let a = 0
let b = 0
let phase = 0 // how far the gradient has scrolled
let palette = randomPalette()
let fit = ROWS // rows the shape is drawn at, learned at each draw
let fitCols = COLS // columns the band can hold, learned at each draw
let room: { rows: number; cols: number } | undefined // the band's space, from the last draw

function start($: Engine) {
  if (tick || shape === 'off') return
  const isRandom = shape === 'random'
  const pool = group === 'all' ? SHAPES : GROUPS[group]
  let name = shape === 'random' ? randomShape(undefined, pool) : shape
  let ticks = 0
  palette = randomPalette() // a fresh gradient each time the shape appears
  tick = $.clock.every(TICK_MS, () => {
    ticks += 1
    if (isRandom && ticks % Math.round((every * 1000) / TICK_MS) === 0) name = randomShape(name, pool)
    a += 0.14
    b += 0.065
    phase += 0.011 // gradient loops every ~9 s
    void update($, frame, () => renderTiled(name, a, b, fit, fitCols))
  })
}

// Every .glb in the plugin's models/guns folder joins the guns group; a file that fails is logged and skipped.
async function loadGuns($: Engine) {
  const dir = `${$.plugin.root}/models/guns`
  const files = await $.fs.list(dir).catch(() => []) // no folder: no guns
  for (const f of files) {
    if (f.kind !== 'file' || !/\.glb$/i.test(f.name)) continue
    try {
      const bytes = new Uint8Array(f.size)
      for (let o = 0; o < f.size; o += CHUNK) {
        const { base64 } = await $.fs.read(`${dir}/${f.name}`, { as: 'bytes', offset: o, length: CHUNK })
        bytes.set(Uint8Array.fromBase64(base64), o)
      }
      // the file name, lower case, with anything a /spin argument cannot hold turned into dashes
      addGun(f.name.replace(/\.glb$/i, '').toLowerCase().replace(/[^a-z0-9_]+/g, '-'), bytes)
    } catch (err) {
      $.ui.log(`ascii-spin: skipped models/guns/${f.name}: ${String(err)}`)
    }
  }
}

// The words after "/spin random": [base|guns] [seconds]. Saves them, or returns why it would not.
async function setRandom($: Engine, words: (string | undefined)[]): Promise<string | undefined> {
  const [first, ...after] = words
  const g = first === 'base' || first === 'guns' ? first : undefined
  const [s, ...more] = g ? after : words
  const n = s === undefined ? DEFAULT_EVERY : Number(s)
  if (more.length > 0 || !Number.isFinite(n) || n < 1 || n > MAX_EVERY) {
    return `"/spin random" takes base or guns and a number of seconds from 1 to ${MAX_EVERY}, for example /spin random guns 5.`
  }
  if (g && GROUPS[g].length === 0) return `No ${g} shapes are loaded; add .glb files to models/${g}.`
  every = n
  group = g ?? 'all'
  await $.store.set(EVERY_KEY, every)
  await $.store.set(GROUP_KEY, group)
}

const randomText = () => `random${group === 'all' ? '' : ` ${group}`}`

// Which limit sets the size: this mod's cap, the band's height, or the terminal's width.
function sizeNote(): string {
  if (!room) return ''
  if (underlay) return ` Size: ${fit} rows x ${fitCols} cols (underlay: the whole window).`
  const by = fit === ROWS ? 'the mod cap' : 'the band height'
  return ` Size: ${fit} rows x ${fitCols} cols (cap ${ROWS} rows; band has ${room.rows} rows x ${room.cols} cols; height limited by ${by}).`
}

async function stop($: Engine) {
  preview?.cancel()
  tick?.cancel()
  tick = undefined
  await update($, frame, () => [])
}

function paint({ Box, Text }: ReturnType<Engine['ui']['resolve']>, rows: string[]) {
  return (
    <Box flexDirection="column">
      {rows.map((row, i) => (
        <Text color={gradientColor(palette.stops, phase + (i / rows.length) * 0.5)}>{row}</Text>
      ))}
    </Box>
  )
}

const UNDERLAY_TEXT = {
  off: 'Underlay off: the shape is back in the band above the prompt.',
  full: 'Underlay on: the shape fills the whole window behind the text while Claude works.',
  main: 'Underlay on: the shape stays in the band here, since the underlay needs the fullscreen layout.',
}

async function setUnderlay($: Engine, on: boolean, isFullscreen: boolean) {
  underlay = on
  await $.store.set(UNDERLAY_KEY, on ? 'on' : 'off')
  await showPreview($)
  return UNDERLAY_TEXT[!on ? 'off' : isFullscreen ? 'full' : 'main']
}

// The shape otherwise only shows during a turn, so show it briefly after a change.
async function showPreview($: Engine) {
  await stop($)
  start($)
  preview = $.clock.after(PREVIEW_MS, () => void stop($))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await loadGuns($) // before the saved shape is checked, since it may be a gun
    const saved = await $.store.get(STORE_KEY)
    if (saved === 'off' || saved === 'random' || SHAPES.includes(saved as ShapeName)) shape = saved as Choice
    const savedEvery = Number(await $.store.get(EVERY_KEY))
    if (savedEvery >= 1 && savedEvery <= MAX_EVERY) every = savedEvery
    underlay = (await $.store.get(UNDERLAY_KEY)) === 'on'
    const savedGroup = await $.store.get(GROUP_KEY)
    if (savedGroup === 'base' || savedGroup === 'guns') group = savedGroup
    await $.command.register({
      name: 'spin',
      description: 'Pick the rotating shape shown while Claude works',
      argumentHint: `<shape> | random [base|guns] [seconds] | underlay on|off | off`,
    })
    await stop($) // a reload mid-turn would otherwise leave a frozen frame
    return next(e)
  })

  on('command.run', { command: 'spin' }, async ($, e) => {
    const [arg = '', secs, ...extra] = e.args.trim().toLowerCase().split(/\s+/)
    const current = shape === 'random' ? `${randomText()}, a new shape every ${every}s` : shape
    const usage = 'Usage: /spin <shape>, /spin random [base|guns] [seconds], /spin underlay on|off, or /spin off.'
    const shapes = `Base: ${GROUPS.base.join(', ')}. Guns: ${GROUPS.guns.join(', ') || 'none (add .glb files to models/guns)'}.`
    if (arg === '') {
      return { text: `Current: ${current}. ${shapes} ${usage}${sizeNote()}` }
    }
    const toggle = /^underlay\s+(on|off)$/.exec(e.args.trim().toLowerCase())?.[1] // anything else is an unknown choice below
    if (toggle) return { text: await setUnderlay($, toggle === 'on', e.presentation.isFullscreen) }
    if (arg === 'random') {
      const refused = await setRandom($, [secs, ...extra])
      if (refused) return { text: refused }
    } else if (secs !== undefined || (arg !== 'off' && !SHAPES.includes(arg))) {
      return { text: `Unknown choice "${e.args.trim()}". ${shapes} ${usage}` }
    }
    shape = arg as Choice
    await $.store.set(STORE_KEY, shape)
    if (shape === 'off') {
      await stop($)
      return { text: 'Spinner off.' }
    }
    await showPreview($)
    const set = shape === 'random' ? `${randomText()}: a new shape every ${every}s while Claude works` : shape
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
    if (underlay && e.viewport?.isFullscreen) return next(e) // the Underlay hook draws it instead
    fit = Math.min(ROWS, e.props.maxRows)
    fitCols = Math.max(1, e.props.bodyColumns - 1) // full width; each shape scales to whichever limit it meets first
    room = { rows: e.props.maxRows, cols: e.props.bodyColumns }
    const rows = await read($, frame)
    // too short a slot would make it scroll; skip rather than draw half a shape
    if (rows.length === 0 || e.props.hasSurvey || fit < MIN_ROWS || rows.length > e.props.maxRows) {
      return next(e)
    }
    // takes the whole band while spinning; other mods' bands (atlas, ponytail) come back when it stops
    return paint($.ui.resolve(e), rows)
  })
  // fullscreen only: a layer behind the whole window; text and borders always win over it
  on('ui.render', { component: 'Underlay' }, async ($, e, next) => {
    if (!underlay) return next(e)
    fit = e.props.rows
    fitCols = Math.max(1, e.props.columns - 1)
    const rows = await read($, frame)
    if (rows.length === 0) return next(e)
    return paint($.ui.resolve(e), rows)
  })
}
