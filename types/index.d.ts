export type DuetTask = {
  id: string
  title: string
  owner: 'you' | 'claude'
  done: boolean
  unread: boolean
  band: string | null
  next: string
  stepsDone: number
  stepsTotal: number
  updatedAt: string | null
}

export type Sync = {
  at: number | null
  error: string | null
}

declare module 'claude-code' {
  interface PluginState {
    'duet-tasks': {
      tasks: Shaped<DuetTask[]>
      sync: Shaped<Sync>
      seeded: boolean
      showResolved: boolean
    }
  }
}
