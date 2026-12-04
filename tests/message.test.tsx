import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const GOOD = { kills: 3, hs: 1, shots: 8, hits: 4, money: 900 }
const props = {
  title: 'ascii-spin range', isFocused: true, bodyColumns: 80, placement: 'dock',
  scroll: { offset: 0, bodyRows: 20 }, view: {},
} as const

// runs /spin game, mounts the range pane, posts each payload as its surface does, returns every status line set
async function statuses($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], payloads: unknown[]) {
  const seen: (string | undefined)[] = []
  on('ui.status', (_, e, next) => {
    seen.push(e.text)
    return next(e)
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('store.set', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'spin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'spin', args: 'game', presentation: { isFullscreen: true, columns: 120 } } as Parameters<typeof $.command.run>[0])
  const ui = await $.ui.mount({ plugin: 'ascii-spin', component: 'Pane', requestId: 'range', surface: 'terminal', props })
  // NaN and Infinity are not JSON: the engine may refuse them before the hook sees them
  for (const p of payloads) await ui.post(p as never).catch(() => {})
  await ui.unmount()
  await $.command.run({ command: 'spin', args: 'off' } as Parameters<typeof $.command.run>[0])
  return seen
}

test('a valid score payload sets the K / HS / ACC / $ status line', async ($, on) => {
  expect(await statuses($, on, [GOOD])).toEqual(['K 3  HS 1  ACC 50%  $900'])
})

test('a payload with a bad or missing field sets no status', async ($, on) => {
  const bad = [
    { ...GOOD, kills: 'x' }, { ...GOOD, hs: NaN }, { ...GOOD, money: Infinity }, { ...GOOD, hits: null },
    { ...GOOD, shots: -Infinity }, { ...GOOD, kills: '5' }, [GOOD], [], { kills: 1, hs: 0, shots: 1, hits: 1 }, null, 7, 'text',
  ]
  expect(await statuses($, on, bad)).toEqual([])
})

test('ACC is hits / shots rounded to a whole percent; no shots reads 0%', async ($, on) => {
  const p = { ...GOOD, shots: 3, hits: 2 }, none = { ...GOOD, shots: 0, hits: 0 }
  expect(await statuses($, on, [p, none])).toEqual(['K 3  HS 1  ACC 67%  $900', 'K 3  HS 1  ACC 0%  $900'])
})
