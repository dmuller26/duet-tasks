import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { DuetTask } from '../types'

// Duet runs on the Claude Code cloud API. These endpoints are private and undocumented:
// if Anthropic changes them the row shows the error rather than stale tasks.
const API = 'https://api.anthropic.com'
const PANE = 'duet-tasks'
const DUET = 'https://claude.ai/duet'

const tasks = atom({ plugin: 'duet-tasks', key: 'tasks' } as const, [], { shape: 'tasks-2' })
const showResolved = atom({ plugin: 'duet-tasks', key: 'showResolved' } as const, false)
const sync = atom({ plugin: 'duet-tasks', key: 'sync' } as const, { at: null, error: null }, { shape: 'sync-1' })
// False until the first read of a session lands, so opening a session does not toast every task.
const seeded = atom({ plugin: 'duet-tasks', key: 'seeded' } as const, false)

type RawTask = {
  id?: string
  data?: {
    title?: string
    assignee?: string
    done?: boolean
    retired?: boolean | null
    priorityBand?: string | null
    note?: { next?: string }
    steps?: { state?: string }[]
    threadState?: { hasUnread?: boolean } | null
    touchedAt?: string
    updatedAt?: string
  }
}

export function toTask(raw: RawTask): DuetTask | null {
  const d = raw.data
  if (!raw.id || !d || d.retired) return null
  const steps = d.steps ?? []
  return {
    id: raw.id,
    title: d.title || 'Untitled task',
    owner: d.assignee === 'agent' ? 'claude' : 'you',
    done: d.done === true,
    unread: d.threadState?.hasUnread === true,
    band: d.priorityBand ?? null,
    next: (d.note?.next ?? '').trim(),
    stepsDone: steps.filter(s => s.state === 'completed').length,
    stepsTotal: steps.length,
    updatedAt: d.touchedAt ?? d.updatedAt ?? null,
  }
}

// What changed since the last read, as reminder lines. Pure, so the test can hold it.
export function changes(before: DuetTask[], after: DuetTask[]): string[] {
  const old = new Map(before.map(t => [t.id, t]))
  const lines: string[] = []
  for (const t of after) {
    const was = old.get(t.id)
    if (!was) {
      if (!t.done) lines.push(`New Duet task: ${t.title}`)
      continue
    }
    if (!was.done && t.done && t.owner === 'claude') lines.push(`Duet finished: ${t.title}`)
    else if (!was.unread && t.unread) lines.push(`Duet replied on: ${t.title}`)
  }
  return lines
}

const isOpen = (t: DuetTask) => !t.done
const link = (t: DuetTask) => `${DUET}?task=${encodeURIComponent(t.id)}&pane=tasks`

function ago(ms: number): string {
  const m = Math.round(ms / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  return `${Math.floor(m / 60)}h ago`
}

let channelId = ''
let inFlight: Promise<void> | null = null

async function refresh($: EngineInterface, opts: { quiet?: boolean } = {}): Promise<void> {
  if (inFlight) return inFlight
  inFlight = (async () => {
    const now = await $.clock.now()
    try {
      if (!channelId) throw new Error('Set your Duet channel id in the mod options (see the README)')
      const auth = await $.session.authorize()
      if (!auth) throw new Error('No claude.ai sign-in in this session')
      const res = await $.http.fetch(
        `${API}/v1/code/aibo/channels/${encodeURIComponent(channelId)}/tasks?limit=200&include_adopted=true&include_decision_pulls=true`,
        {
          auth: auth.handle,
          headers: { 'anthropic-version': '2023-06-01', 'anthropic-beta': 'ccr-byoc-2025-07-29' },
        },
      )
      if (!res.ok) throw new Error(`Duet returned HTTP ${res.status}`)
      const body = JSON.parse(res.text) as { tasks?: RawTask[] }
      const next = (body.tasks ?? []).map(toTask).filter((t): t is DuetTask => t !== null)
      const before = await read($, tasks)
      const wasSeeded = await read($, seeded)
      await update($, tasks, () => next)
      await update($, sync, () => ({ at: now, error: null }))
      if (wasSeeded && !opts.quiet) for (const line of changes(before, next)) $.ui.toast(line)
      if (!wasSeeded) await update($, seeded, () => true)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      await update($, sync, s => ({ at: s.at, error: message }))
    }
  })().finally(() => {
    inFlight = null
  })
  return inFlight
}

async function nudge($: EngineInterface): Promise<void> {
  const mine = (await read($, tasks)).filter(t => isOpen(t) && t.owner === 'you')
  if (mine.length === 0) return
  const names = mine.slice(0, 3).map(t => t.title).join(', ')
  const more = mine.length > 3 ? ` and ${mine.length - 3} more` : ''
  $.ui.toast(`Duet: ${mine.length} open task${mine.length === 1 ? '' : 's'} for you: ${names}${more}`)
}

export const register: Register = (on, options) => {
  channelId = String(options.channelId ?? '').trim()
  const pollMs = Math.max(1, Number(options.pollMinutes) || 5) * 60000
  const nudgeMs = Math.max(0, Number(options.nudgeMinutes) || 0) * 60000

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'duet', description: 'Show your Claude Duet tasks in a pane' })
    void refresh($)
    // Docked beside the transcript; the person closes it with its own close mark, /duet reopens it.
    void $.ui.open({ id: PANE, title: 'Duet tasks' })
    $.clock.every(pollMs, () => void refresh($))
    if (nudgeMs > 0) $.clock.every(nudgeMs, () => void nudge($))
    return next(e)
  })

  on('command.run', { command: 'duet' }, async $ => {
    await refresh($, { quiet: true })
    await $.ui.open({ id: PANE, title: 'Duet tasks' })
    return { text: 'Duet tasks pane opened.' }
  })

  // A row in the desktop app's right-click menu, anywhere in the transcript: the one place
  // outside a slash command a mod can put an "open" control (the sidebar and the
  // session's Environment panel take no mod rows).
  on('ui.render', { component: 'ContextMenu' }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const list = await read($, tasks)
    const open = list.filter(isOpen).length
    const unread = list.filter(t => t.unread).length
    const detail = [`${open} open`, unread ? `${unread} unread` : null].filter(Boolean).join(' · ')
    return (
      <Box flexDirection="column">
        <Button key="open-duet" onPress={() => void $.ui.open({ id: PANE, title: 'Duet tasks' })}>
          Open Duet tasks <Text dimColor>{detail}</Text>
        </Button>
      </Box>
    )
  })

  // Laid out like Duet's own Tasks panel: Important, Can wait and a folded
  // Resolved, each row a circle, the title and how long ago it changed. Duet files a task whose
  // priority band is low under Can wait; every other open task reads as Important there.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Link, Text } = $.ui.resolve(e)
    const list = await read($, tasks)
    const state = await read($, sync)
    const isResolvedOpen = await read($, showResolved)
    const now = await $.clock.now()

    const when = (t: DuetTask) => {
      const at = t.updatedAt ? Date.parse(t.updatedAt) : NaN
      return Number.isNaN(at) ? '' : ago(now - at)
    }

    // Separator rule, as the preview draws under the header and over the footer: a pane can't
    // border one side of a box, so it is a dim line the width of the pane's body.
    const rule = <Text dimColor>{'─'.repeat(Math.max(8, e.props.bodyColumns))}</Text>

    const row = (t: DuetTask) => (
      <Box flexDirection="row" justifyContent="space-between" gap={1}>
        <Box flexDirection="row" flexShrink={1}>
          {t.unread && !t.done
            ? <Text color="suggestion">● </Text>
            : <Text dimColor>{t.done ? '✓ ' : '◌ '}</Text>}
          <Link href={link(t)} label={t.title} />
          {t.owner === 'claude' && !t.done && <Text dimColor size="footnote"> · Claude</Text>}
        </Box>
        <Text dimColor size="footnote">{when(t)}</Text>
      </Box>
    )

    const group = (title: string, items: DuetTask[]) =>
      items.length === 0 ? null : (
        <Box flexDirection="column" marginTop={1}>
          <Text dimColor size="footnote">{title} · {items.length}</Text>
          {items.map(row)}
        </Box>
      )

    const open = list.filter(isOpen)
    const important = open.filter(t => t.band !== 'low')
    const canWait = open.filter(t => t.band === 'low')
    const resolved = list.filter(t => t.done)

    return (
      <Box flexDirection="column">
        {group('Important', important)}
        {group('Can wait', canWait)}
        {open.length === 0 && <Box marginTop={1}><Text dimColor>Nothing open in Duet.</Text></Box>}
        {resolved.length > 0 && (
          <Box flexDirection="column" marginTop={1}>
            <Button
              key="resolved"
              label={`Resolved · ${resolved.length} ${isResolvedOpen ? '▾' : '▸'}`}
              onPress={() => void update($, showResolved, v => !v)}
            />
            {isResolvedOpen && resolved.map(row)}
          </Box>
        )}
        <Box flexDirection="column" marginTop={1}>
          {rule}
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Text dimColor size="footnote">
              {state.at === null ? 'Not checked yet' : `Checked ${ago(now - state.at)}`}
              {state.error ? ` · ${state.error}` : ''}
            </Text>
            <Button key="refresh" label="Refresh" onPress={() => void refresh($)} />
            <Link href={`${DUET}?pane=tasks&full=on`} label="Open Duet" />
          </Box>
        </Box>
      </Box>
    )
  })
}
