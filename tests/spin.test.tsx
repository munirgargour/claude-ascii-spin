import { expect, mock, test } from 'claude-code/testing'

import { gradientColor, PALETTES, randomPalette } from '../hooks/palettes'
import { COLS, colsFor, MIN_ROWS, randomShape, renderFrame, renderTiled, ROWS, SHAPES } from '../hooks/shapes'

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

test('/spin underlay on draws the shape over the whole fullscreen window and frees the band', async ($, on) => {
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
  expect(await shown(await under)).toBe(40) // the whole window
  expect(await shown(await band(false))).toBe(20) // the main screen has no underlay, so the band keeps the shape
  await run('off') // stops the preview's timer before the test ends
})
