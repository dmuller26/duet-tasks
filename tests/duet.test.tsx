import { expect, test } from 'claude-code/testing'

const task = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id,
  data: { title, assignee: 'user', done: false, retired: false, steps: [], threadState: { hasUnread: false }, ...extra },
})

const OPTS = { options: { channelId: 'chan_test' } }

const DUET = {
  command: 'duet',
  args: '',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 120 },
} as const

const PANE = {
  plugin: 'duet-tasks',
  component: 'Pane',
  requestId: 'duet-tasks',
  props: { title: 'Duet tasks', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

function engine(on: any, pages: unknown[][], toasts: string[], urls: string[]) {
  let call = 0
  on('command.register', () => ({ value: { command: 'duet' } }))
  on('clock.now', () => ({ value: 1_000_000 }))
  on('clock.after', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.authorize', () => ({ value: { handle: 'h1', kind: 'bearer' } }))
  on('http.fetch', (_: unknown, e: { url: string }) => {
    urls.push(e.url)
    const tasks = pages[Math.min(call, pages.length - 1)]
    call += 1
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ tasks }) } }
  })
  on('ui.toast', (_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  })
}

test('the pane groups tasks the way Duet does, on every surface', OPTS, async ($, on) => {
  const toasts: string[] = []
  const urls: string[] = []
  engine(on, [[
    task('u1', 'Draft the quarterly plan'),
    task('u5', 'Book travel', { priorityBand: 'low' }),
    task('u2', 'Write release notes', { assignee: 'agent', done: true, priorityBand: 'high' }),
    task('u3', 'Old one', { retired: true }),
  ]], toasts, urls)

  await $.command.run(DUET)
  expect(urls[0]).toContain('/v1/code/aibo/channels/chan_test/tasks')

  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await $.ui.mount({ ...PANE, surface })
    expect(await pane.find({ type: 'Text', text: /^Important · 1$/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /^Can wait · 1$/ })).toBeDefined()
    const resolved = (await pane.find({ type: 'Button', key: 'resolved' })) as unknown as { label?: string; text?: string } | undefined
    expect(JSON.stringify(resolved)).toContain('Resolved · 1')
    expect(await pane.find({ type: 'Text', text: /Old one/ })).toBeUndefined()
    await pane.unmount()
  }
  expect(toasts).toEqual([])
})

test('a refresh toasts new, replied and finished tasks, but not the first read', OPTS, async ($, on) => {
  const toasts: string[] = []
  engine(on, [
    [task('u1', 'Review the budget'), task('u2', 'Write release notes', { assignee: 'agent' })],
    [
      task('u1', 'Review the budget', { threadState: { hasUnread: true } }),
      task('u2', 'Write release notes', { assignee: 'agent', done: true }),
      task('u4', 'Call the vendor back'),
    ],
  ], toasts, [])

  await $.command.run(DUET)
  expect(toasts).toEqual([])

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'refresh' })
  expect(toasts).toEqual(['Duet replied on: Review the budget', 'Duet finished: Write release notes', 'New Duet task: Call the vendor back'])
  await pane.unmount()
})

test('an HTTP failure shows in the pane instead of stale tasks', OPTS, async ($, on) => {
  on('command.register', () => ({ value: { command: 'duet' } }))
  on('clock.now', () => ({ value: 1_000_000 }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.authorize', () => ({ value: { handle: 'h1', kind: 'bearer' } }))
  on('http.fetch', () => ({ value: { status: 404, ok: false, headers: {}, text: '' } }))

  await $.command.run(DUET)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.find({ type: 'Text', text: /HTTP 404/ }))?.text).toContain('Not checked yet')
  await pane.unmount()
})

test('a new session opens the docked pane', OPTS, async ($, on) => {
  const opened: string[] = []
  on('command.register', () => ({ value: { command: 'duet' } }))
  on('clock.now', () => ({ value: 1_000_000 }))
  on('clock.every', () => ({ value: undefined }))
  on('session.authorize', () => ({ value: null }))
  on('ui.open', (_: unknown, e: { id: string }) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(opened).toEqual(['duet-tasks'])
  // /duet waits on the read session.start began, so nothing is left running.
  await $.command.run(DUET)
})

test('the right-click menu has a row that opens the pane', OPTS, async ($, on) => {
  const opened: string[] = []
  on('ui.open', (_: unknown, e: { id: string }) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })

  const menu = await $.ui.mount({ plugin: 'duet-tasks', surface: 'desktop', component: 'ContextMenu', props: {} })
  await menu.press({ key: 'open-duet' })
  expect(opened).toEqual(['duet-tasks'])
  await menu.unmount()
})


test('without a channel id the pane says how to set one', async ($, on) => {
  on('command.register', () => ({ value: { command: 'duet' } }))
  on('clock.now', () => ({ value: 1_000_000 }))
  on('ui.open', () => ({ value: { isPlaced: true } }))

  await $.command.run(DUET)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.find({ type: 'Text', text: /channel id/ }))?.text).toContain('Set your Duet channel id')
  await pane.unmount()
})
