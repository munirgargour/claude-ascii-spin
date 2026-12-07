import type { RenderElement } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { gradientColor, PALETTES, randomPalette } from '../hooks/palettes'
import {
  addGun, COLS, colsFor, GROUPS, gunMesh, layLevel, MIN_ROWS, parseGlb, randomShape, renderFrame, renderTiled, ROWS, SHAPES,
} from '../hooks/shapes'

test('every shape draws a full, non-blank frame that changes as it turns', async () => {
  for (const shape of SHAPES) {
    const one = renderFrame(shape, 0.3, 0.2)
    const two = renderFrame(shape, 0.8, 0.5)
    expect(one.length).toBe(ROWS)
    for (const row of one) expect(row.length).toBe(COLS)
    expect(one.join('').trim().length > 20).toBe(true)
    expect(one.join('\n') === two.join('\n')).toBe(false)
  }
})

test('a shorter slot gets a smaller frame of the right size', async () => {
  const small = renderFrame('cube', 0.3, 0.2, MIN_ROWS)
  expect(small.length).toBe(MIN_ROWS)
  for (const row of small) expect(row.length).toBe(colsFor(MIN_ROWS))
  expect(small.join('').trim().length > 10).toBe(true)
})

test('/spin rejects an unknown shape and stores a known one', async ($, on) => {
  const stored: Record<string, unknown> = {}
  on('store.set', (_, e) => {
    stored[e.key] = e.value
    return { value: undefined }
  })
  on('store.get', () => ({ value: undefined }))
  mock.clock(on) // held timers: an instant one would spin the preview's ticks past the test's end
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  // origin and presentation are the engine's; the hook reads neither
  const run = (args: string) =>
    $.command.run({ command: 'spin', args } as Parameters<typeof $.command.run>[0])

  const bad = await run('blob')
  expect(bad.text).toContain('Unknown choice')
  expect(stored.shape).toBe(undefined)

  const good = await run('off')
  expect(good.text).toBe('Spinner off.')
  expect(stored.shape).toBe('off')

  for (const bad of ['random 0', 'random 9999', 'random soon', 'random 5 6', 'cube 5']) {
    expect((await run(bad)).text?.includes('Spinner set') ?? false).toBe(false)
  }
  expect(stored.shape).toBe('off')

  const random = await run('random 5')
  expect(random.text).toContain('every 5s')
  expect(stored.shape).toBe('random')
  expect(stored.every).toBe(5)
})

test('the band leaves the row to the engine while idle', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const ui = await $.ui.mount({
    plugin: 'ascii-spin',
    component: 'AbovePrompt',
    surface: 'terminal',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 20,
      bodyColumns: 80,
      scroll: { offset: 0, bodyRows: 20 },
      view: {},
    },
  })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test('20 distinct gradients of valid hex stops', async () => {
  expect(PALETTES.length).toBe(20)
  expect(new Set(PALETTES.map(p => p.name)).size).toBe(20)
  for (const p of PALETTES) {
    expect(p.stops.length >= 2).toBe(true)
    for (const stop of p.stops) expect(/^#[0-9a-f]{6}$/.test(stop)).toBe(true)
  }
  for (let i = 0; i < 50; i++) expect(PALETTES.includes(randomPalette())).toBe(true)
})

test('gradientColor hits the stops, blends between them and loops', async () => {
  const stops = ['#000000', '#ff0000']
  expect(gradientColor(stops, 0)).toBe('#000000')
  expect(gradientColor(stops, 0.5)).toBe('#ff0000')
  expect(gradientColor(stops, 0.25)).toBe('#800000')
  expect(gradientColor(stops, 0.75)).toBe('#800000') // blending back to the first stop
  expect(gradientColor(stops, 1.5)).toBe(gradientColor(stops, 0.5))
  expect(gradientColor(stops, -0.5)).toBe(gradientColor(stops, 0.5))
})

test('the handgun and knife turn only about Y: the second angle changes nothing', async () => {
  for (const shape of ['handgun', 'knife'] as const) {
    expect(renderFrame(shape, 0.7, 0).join('\n')).toBe(renderFrame(shape, 0.7, 2.1).join('\n'))
    expect(renderFrame(shape, 0.7, 0).join('\n') === renderFrame(shape, 1.4, 0).join('\n')).toBe(false)
  }
})

test('given the full width, the level knife fills it while a tumbling shape keeps its size', async () => {
  const span = (rows: string[]) => {
    const used = rows.filter(r => r.trim())
    return Math.max(...used.map(r => r.trimEnd().length)) - Math.min(...used.map(r => r.search(/\S/)))
  }
  const height = (rows: string[]) => rows.filter(r => r.trim()).length
  expect(span(renderFrame('knife', 0, 0, 48, 260)) > 200).toBe(true)
  expect(span(renderFrame('knife', 0, 0, 48, 260)) > 2 * span(renderFrame('knife', 0, 0, 48))).toBe(true)
  expect(height(renderFrame('cube', 0.4, 0.2, 48, 260))).toBe(height(renderFrame('cube', 0.4, 0.2, 48)))
})

test('a short, wide band tiles the donut and handgun at most 3 times but draws the knife once', async () => {
  expect(Math.floor(207 / colsFor(20)) > 3).toBe(true) // room for 4, so the cap is what limits it
  for (const shape of ['donut', 'handgun'] as const) {
    const one = renderFrame(shape, 0.3, 0.2, 20, Math.floor(207 / 3))
    expect(renderTiled(shape, 0.3, 0.2, 20, 207).join('\n')).toBe(one.map(r => r.repeat(3)).join('\n'))
  }
  expect(renderTiled('knife', 0.7, 0, 20, 207).join('\n')).toBe(renderFrame('knife', 0.7, 0, 20, 207).join('\n'))
})

test('randomShape never repeats the shape it is told to avoid', async () => {
  for (const shape of SHAPES) for (let i = 0; i < 40; i++) {
    const next = randomShape(shape)
    expect(next === shape).toBe(false)
    expect(SHAPES.includes(next)).toBe(true)
  }
})

test('/spin underlay on draws the shape in the free area of the fullscreen window and frees the band', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = (args: string) =>
    $.command.run({ command: 'spin', args, presentation: { isFullscreen: true, columns: 120 } } as Parameters<
      typeof $.command.run
    >[0])
  expect((await run('underlay maybe')).text).toContain('Unknown choice')
  expect((await run('underlay on')).text).toContain('Underlay on')

  // one surface at a time, each given two ticks: the first learns its size, the next draws at it
  const props = { isWorking: true, view: {} }
  const band = (isFullscreen: boolean) =>
    $.ui.mount({
      plugin: 'ascii-spin', component: 'AbovePrompt', surface: 'terminal',
      viewport: { columns: 120, rows: 40, isFullscreen },
      props: { ...props, hasSurvey: false, isCollapsed: false, maxRows: 20, bodyColumns: 120, scroll: { offset: 0, bodyRows: 20 } },
    })
  const shown = async (ui: Pick<Awaited<ReturnType<typeof band>>, 'findAll' | 'unmount'>) => {
    await clock.advance(250)
    const rows = (await ui.findAll({ type: 'Text' })).filter(t => t.text !== 'engine').length // every plugin gets its own layer
    await ui.unmount()
    return rows
  }
  expect(await shown(await band(true))).toBe(0) // fullscreen: the band is left to the engine
  const under = $.ui.mount({
    plugin: 'ascii-spin', component: 'Underlay', surface: 'terminal', props: { ...props, columns: 120, rows: 40 },
  })
  expect(await shown(await under)).toBeGreaterThanOrEqual(39) // the whole 40-row window with no band rows; a blank bottom row can drop one
  expect(await shown(await band(false))).toBe(20) // the main screen has no underlay, so the band keeps the shape
  await run('off') // stops the preview's timer before the test ends
})

// The underlay's size: the window less the band rows.
async function underlayShape($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], bodyColumns: number, bandTrees: RenderElement[]) {
  const clock = mock.clock(on)
  mock.store(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = (args: string) =>
    $.command.run({ command: 'spin', args, presentation: { isFullscreen: true, columns: 120 } } as Parameters<typeof $.command.run>[0])
  await run('underlay on')
  const props = { isWorking: true, view: {} }
  const bandProps = { ...props, hasSurvey: false, isCollapsed: false, maxRows: 20, bodyColumns, scroll: { offset: 0, bodyRows: 20 } }
  const band = await $.ui.mount({
    plugin: 'ascii-spin', component: 'AbovePrompt', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: true },
    props: bandProps,
  })
  const list = await $.ui.mount({
    plugin: 'ascii-spin', component: 'AbovePromptList', surface: 'terminal',
    props: { ...bandProps, rows: bandTrees.map((tree, i) => ({ plugin: `p${i}`, tree })) },
  })
  const under = await $.ui.mount({ plugin: 'ascii-spin', component: 'Underlay', surface: 'terminal', props: { ...props, columns: 120, rows: 40 } })
  await clock.advance(250)
  const texts = (await under.findAll({ type: 'Text' })).map(t => t.text ?? '')
  await band.unmount()
  await list.unmount()
  await under.unmount()
  await run('off')
  return { height: texts.length, width: Math.max(0, ...texts.map(t => t.length)) }
}

const column = (n: number): RenderElement => ({ type: 'Box', props: { flexDirection: 'column' }, children: Array.from({ length: n }, () => ({ type: 'Text', children: ['x'] })) })

test('underlay with no band rows fills the width and the whole height', async ($, on) => {
  const { height, width } = await underlayShape($, on, 115, [])
  expect(height).toBe(40)
  expect(width).toBeLessThanOrEqual(119)
  expect(width).toBeGreaterThan(100)
})

test('underlay height shrinks by the lines the band rows take', async ($, on) => {
  const { height } = await underlayShape($, on, 115, [column(1), column(3)])
  expect(height).toBe(40 - 4) // 40 with no band rows, as the first test shows
})

// A tetrahedron as a .glb: its mesh node is scaled (2x by default) inside a parent moved +5 on x.
function tetraGlb(scale = 2): Uint8Array {
  const bin = new Uint8Array(72)
  bin.set(new Uint8Array(new Float32Array([1, 1, 1, -1, -1, 1, -1, 1, -1, 1, -1, -1]).buffer), 0)
  bin.set(new Uint8Array(new Uint16Array([0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2]).buffer), 48)
  const json = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ children: [1], translation: [5, 0, 0] }, { mesh: 0, scale: [scale, scale, scale] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 12, type: 'SCALAR' },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 48 }, { buffer: 0, byteOffset: 48, byteLength: 24 }],
    buffers: [{ byteLength: 72 }],
  })
  const text = json + ' '.repeat((4 - (json.length % 4)) % 4) // chunks are 4-byte aligned
  const out = new Uint8Array(20 + text.length + 8 + bin.length)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, 0x46546c67, true) // "glTF"
  dv.setUint32(4, 2, true)
  dv.setUint32(8, out.length, true)
  dv.setUint32(12, text.length, true)
  dv.setUint32(16, 0x4e4f534a, true) // "JSON"
  for (let i = 0; i < text.length; i++) out[20 + i] = text.charCodeAt(i)
  dv.setUint32(20 + text.length, bin.length, true)
  dv.setUint32(24 + text.length, 0x004e4942, true) // "BIN"
  out.set(bin, 28 + text.length)
  return out
}

test('a .glb parses with its node transforms, and a loaded model draws and joins its group', async () => {
  const { verts, tris } = parseGlb(tetraGlb())
  expect(tris.length).toBe(4)
  expect(verts[0]!.join()).toBe('7,2,2') // scaled 2x, then moved +5 on x
  let threw = false
  try { parseGlb(new Uint8Array(40)) } catch { threw = true }
  expect(threw).toBe(true)

  addGun('tetra', tetraGlb())
  expect(GROUPS.guns.includes('tetra') && SHAPES.includes('tetra') && !GROUPS.base.includes('tetra')).toBe(true)
  expect(renderFrame('tetra', 0.5, 0).join('').trim().length > 20).toBe(true)
  expect(randomShape('a', ['a', 'b'])).toBe('b')
})

test('/spin random base|guns [seconds] picks from that group; guns load from models/guns', async ($, on) => {
  const glb = tetraGlb()
  const stored: Record<string, unknown> = {}
  on('store.set', (_, e) => {
    stored[e.key] = e.value
    return { value: undefined }
  })
  on('store.get', () => ({ value: undefined }))
  const file = (name: string, size: number) => ({ name, kind: 'file' as const, size, mtimeMs: 0, isLink: false })
  on('fs.list', (_, e) => ({
    value: e.path.endsWith('/models/guns') ? [file('Pyramid Gun.glb', glb.length), file('CREDITS.md', 9)] : [],
  }))
  on('fs.read', (_, e) => {
    const from = e.offset ?? 0
    // the runtime has toBase64 but the es2023 lib does not declare it
    return { value: { base64: (glb.subarray(from, from + (e.length ?? glb.length)) as unknown as { toBase64(): string }).toBase64() } }
  })
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = (args: string) => $.command.run({ command: 'spin', args } as Parameters<typeof $.command.run>[0])

  expect((await run('')).text).toContain('pyramid-gun')
  for (const bad of ['random guns 0', 'random guns 5 6', 'random tanks 5', 'random base soon']) {
    expect((await run(bad)).text?.includes('Spinner set') ?? false).toBe(false)
  }
  expect((await run('random guns 5')).text).toContain('random guns: a new shape every 5s')
  expect([stored.shape, stored.group, stored.every].join()).toBe('random,guns,5')
  expect((await run('random base 3')).text).toContain('random base')
  expect([stored.shape, stored.group, stored.every].join()).toBe('random,base,3')
  await run('random')
  expect(stored.group).toBe('all')
  expect((await run('pyramid-gun')).text).toContain('Spinner set to pyramid-gun')
  await run('off')
})

test('layLevel turns a gun about Y so its thinner end, the muzzle, points to +x', async () => {
  // 2 m long along z: a tall stock at one end, a thin muzzle at the other, either way round
  for (const m of [1, -1]) {
    const { verts, length } = layLevel([[0, 0, -m], [0, 0.5, -m], [0, 0, m], [0, 0.05, m]])
    expect(length).toBe(2)
    expect(verts[2]!.join()).toBe('1,0,0')
    expect(verts[1]!.join()).toBe('-1,0.5,0') // heights are kept: the turn is about Y only
  }
})

test('guns spin only about Y; a short one is posed and tiled like the handgun, a long one drawn once like the knife', async () => {
  addGun('short-gun', tetraGlb(0.05)) // 0.2 m long
  addGun('long-gun', tetraGlb(0.5)) // 2 m long
  for (const g of ['short-gun', 'long-gun']) {
    expect(renderFrame(g, 0.7, 0).join('\n')).toBe(renderFrame(g, 0.7, 2.1).join('\n'))
  }
  const once = (g: string) => renderTiled(g, 0.3, 0, 20, 207).join('\n') === renderFrame(g, 0.3, 0, 20, 207).join('\n')
  expect(once('long-gun')).toBe(true)
  expect(once('short-gun')).toBe(false)
})

test('pistols never fire: the handgun and a short .glb gun draw as with no shot', async () => {
  addGun('pistol-glb', tetraGlb(0.05)) // 0.2 m long: a pistol
  for (const g of ['handgun', 'pistol-glb']) {
    const none = renderFrame(g, 0.6, 0, 48, 120).join('\n')
    for (const s of [0, 100, 200, 400]) expect(renderFrame(g, 0.6, 0, 48, 120, s).join('\n')).toBe(none)
  }
})

test('a long .glb gun fires a 3-round burst: each round recoils 300 ms and flashes on its first frame', async () => {
  addGun('fire-gun', tetraGlb(0.5)) // 2 m long: level, muzzle toward +x
  const frame = (shot?: number) => renderFrame('fire-gun', 0.9, 0, 30, 100, shot).join('\n')
  const none = frame()
  for (const s of [0, 200, 400]) {
    expect(frame(s)).not.toBe(none)
    expect(frame(s)).toContain('**@@@**') // the flash's core
  }
  for (const s of [100, 300]) {
    expect(frame(s)).not.toBe(none) // recoil alone
    expect(frame(s)).not.toContain('**@@@**')
  }
  for (const s of [700, 1500]) expect(frame(s)).toBe(none)
  for (const s of ['donut', 'knife']) {
    expect(renderFrame(s, 0.9, 0, 30, 100, 0).join('\n')).toBe(renderFrame(s, 0.9, 0, 30, 100).join('\n'))
  }
})

test('the spinner fires a long gun in a 3-round burst every 2 s on the clock', async ($, on) => {
  const glb = tetraGlb(0.5) // 2 m long: a long gun, loaded from models/guns at session start
  const clock = mock.clock(on)
  mock.store(on)
  on('fs.list', (_, e) => ({
    value: e.path.endsWith('/models/guns') ? [{ name: 'Burst Gun.glb', kind: 'file' as const, size: glb.length, mtimeMs: 0, isLink: false }] : [],
  }))
  on('fs.read', (_, e) => {
    const from = e.offset ?? 0
    return { value: { base64: (glb.subarray(from, from + (e.length ?? glb.length)) as unknown as { toBase64(): string }).toBase64() } }
  })
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = (args: string) => $.command.run({ command: 'spin', args } as Parameters<typeof $.command.run>[0])
  await run('burst-gun')
  const ui = await $.ui.mount({
    plugin: 'ascii-spin', component: 'AbovePrompt', surface: 'terminal', viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: { isWorking: true, view: {}, hasSurvey: false, isCollapsed: false, maxRows: 20, bodyColumns: 120, scroll: { offset: 0, bodyRows: 20 } },
  })
  const flash: boolean[] = []
  for (let tick = 1; tick <= 26; tick++) {
    await clock.advance(100)
    flash.push((await ui.findAll({ type: 'Text' })).some(t => t.text?.includes('**@@@**')))
  }
  await ui.unmount()
  await run('off')
  // rounds at ticks 20, 22, 24 (2000, 2200, 2400 ms); none at 21 (2100), 26 (2600) or 10 (1000)
  expect([flash[19], flash[21], flash[23], flash[20], flash[25], flash[9]]).toEqual([true, true, true, false, false, false])
})

const PANE = {
  plugin: 'ascii-spin', component: 'Pane', requestId: 'range', surface: 'terminal',
  props: { title: 'ascii-spin range', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

test('/spin game opens a focused range pane that closes on Esc, and leaves the stored shape alone', async ($, on) => {
  const stored: Record<string, unknown> = {}
  const opened: unknown[] = []
  on('store.set', (_, e) => {
    stored[e.key] = e.value
    return { value: undefined }
  })
  on('store.get', (_, e) => ({ value: e.key === 'shape' ? 'game' : undefined })) // v0.2.0 stored 'game'
  on('ui.open', (_, e) => {
    opened.push(e)
    return { value: { isPlaced: true } }
  })
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = (args: string) => $.command.run({ command: 'spin', args, presentation: { isFullscreen: true, columns: 120 } } as Parameters<typeof $.command.run>[0])
  expect((await run('')).text).toContain('Current: donut') // the stored 'game' falls back to the default
  expect((await run('game')).text).toContain('Range open')
  expect(opened).toMatchObject([{ id: 'range', columns: 60, focus: true, closeOnEscape: true }])
  expect(stored.shape).toBe(undefined)
})

test('/spin game reports why the range did not open when ui.open declines', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'the terminal is too narrow' } }))
  on('store.set', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run({ command: 'spin', args: 'game', presentation: { isFullscreen: true, columns: 120 } } as Parameters<typeof $.command.run>[0])).text
  expect(text).toContain('Range not open: the terminal is too narrow.')
  expect(text).not.toContain('Range open')
})

test('/spin game reports a ui.open that rejects instead of claiming the range opened', async ($, on) => {
  // no ui.open hook: the engine rejects the call, as it does when another plugin holds the id
  on('store.set', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run({ command: 'spin', args: 'game', presentation: { isFullscreen: true, columns: 120 } } as Parameters<typeof $.command.run>[0])).text
  expect(text).toMatch(/^Range not open: .+\.$/)
})

test('the range pane draws a Client for ./range.tsx with the gun mesh, or null with none loaded', async ($, on) => {
  const glb = tetraGlb()
  let loaded = false
  const file = { name: 'Pyramid Gun.glb', kind: 'file' as const, size: glb.length, mtimeMs: 0, isLink: false }
  on('fs.list', (_, e) => ({ value: loaded && e.path.endsWith('/models/guns') ? [file] : [] }))
  on('fs.read', (_, e) => {
    const from = e.offset ?? 0
    // the runtime has toBase64 but the es2023 lib does not declare it
    return { value: { base64: (glb.subarray(from, from + (e.length ?? glb.length)) as unknown as { toBase64(): string }).toBase64() } }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('store.set', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const start = () => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = (args: string) => $.command.run({ command: 'spin', args, presentation: { isFullscreen: true, columns: 120 } } as Parameters<typeof $.command.run>[0])
  const client = async () => {
    const ui = await $.ui.mount(PANE)
    const c = await ui.find({ type: 'Client' })
    await ui.unmount()
    return c?.props as { module: string; props: { seed: number; gun: { name: string; v: number[]; t: number[]; min: number[]; max: number[] } | null } } | undefined
  }

  await start()
  await run('game')
  const none = await client()
  expect(none?.module).toBe('hooks/range.tsx') // the engine resolves ./range.tsx against the plugin root
  expect(none?.props.gun).toBe(null)

  loaded = true
  await start() // the hooks module loads the guns at session start
  await run('game')
  const gun = (await client())?.props.gun
  expect(gun?.name).toBe('pyramid-gun')
  expect(gun!.v.length).toBe(12) // the tetrahedron's four corners survive clustering
  expect(JSON.stringify(gun).length <= 90000).toBe(true)
})

test('gunMesh quantizes into 0..1023, indexes real vertices, and stays within the props budget', async () => {
  expect(gunMesh('not-a-gun')).toBe(undefined)
  addGun('mesh-gun', tetraGlb())
  const g = gunMesh('mesh-gun')!
  expect(g.name).toBe('mesh-gun')
  expect(g.v.length % 3 === 0 && g.v.every(n => Number.isInteger(n) && n >= 0 && n <= 1023)).toBe(true)
  expect(g.t.length > 0 && g.t.length % 3 === 0 && g.t.every(i => Number.isInteger(i) && i >= 0 && i < g.v.length / 3)).toBe(true)
  expect(g.min.length + g.max.length).toBe(6)
  expect(JSON.stringify(g).length <= 90000).toBe(true)
})
