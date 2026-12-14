# duet-tasks

A Claude Code mod that brings your [Claude Duet](https://claude.ai/duet) task list into Claude Code, so you can keep track of in-flight work without switching apps.

![The duet-tasks pane beside a Claude Code chat (illustration with sample tasks)](docs/pane.png)

> Unofficial. Not made or supported by Anthropic. It reads Duet through an undocumented API, which can change or stop working at any time.

## What it does

- **A docked pane beside the chat**, laid out like Duet's Tasks panel: **Important**, **Can wait**, and a folded **Resolved** list. Each task links to its page in Duet and shows how long ago it changed. The pane opens when a session starts; reopen it with `/duet` or, in the desktop app, **Open Duet tasks** in the right-click menu.
- **Toasts** when Duet adds a task, replies on one, or finishes one Claude was working on.
- **A reminder** of the tasks waiting on you, every 60 minutes by default.

It only reads. It never creates, edits or completes tasks in Duet (see below for an optional way to add tasks yourself).

## Optional: adding tasks through Duet's page with computer use

The mod doesn't create tasks, and no code for this is included here. Duet refuses writes from Claude Code's sign-in (it answers "elevated session requires a trusted device"), so a task has to come from a browser Duet trusts: yours.

If you want Claude to add tasks for you, have it drive Duet's web page in your own signed-in browser with computer use (for example Claude in Chrome, or computer use in the Claude desktop app):

1. Open [claude.ai/duet](https://claude.ai/duet).
2. In the main Duet chat, send a plain message such as: `Create a task for me, I'll do it myself, don't start it: <the task>`.
3. Duet files it as your own task under **Can wait**, with nothing started, and the pane shows it at its next check.

Two things to avoid:

- **Duet's "Add a task" box** in its Tasks panel: Duet starts working on anything added there. Use the chat message instead if you only want a to-do.
- **A headless browser:** claude.ai shows a Cloudflare bot check to headless browsers. Don't try to get past it; use your normal browser.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install duet-tasks --marketplace dmuller26/duet-tasks
```

Answer `y` to add the marketplace, then pick **User** scope so the pane opens in every session. Project or local scope loads it only in that folder's sessions.

From a shell:

```bash
claude plugin install duet-tasks --marketplace dmuller26/duet-tasks
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `dmuller26/duet-tasks`, then **Add plugin**.

### From a local copy (for editing the mod)

To run your own clone in every session, list its folder in `CLAUDE_CODE_PLUGIN_DIRS` in the `env` block of `~/.claude/settings.json`. Separate several folders with `:`.

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "~/path/to/duet-tasks" } }
```

Keep the clone somewhere permanent. A mod loaded only as one session's dev mod doesn't load in other sessions, so the pane and the right-click row don't show there. New sessions pick up the change; open ones don't.

## Setup: your Duet channel id

The mod needs the id of your main Duet channel (it starts with `chan_`). Duet's channel list can't be read with Claude Code's sign-in, so you set it once:

1. Open [claude.ai/duet](https://claude.ai/duet) in your browser.
2. Open the developer tools (View > Developer > Developer Tools in Chrome) and go to the **Network** tab.
3. Reload the page and type `channels/chan_` in the filter box.
4. Copy the `chan_…` part from any of the request URLs.
5. Set it as the mod's **Duet channel id** option (in the install screen, or the plugin's options later).

Until it's set, the pane says so instead of showing tasks.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| Duet channel id | (none) | Your main Duet channel, `chan_…` |
| Check every (minutes) | 5 | How often to re-read your tasks |
| Remind me every (minutes) | 60 | How often to toast your open tasks; 0 turns it off |

## How it works

The mod reads `/v1/code/aibo/channels/<id>/tasks` on `api.anthropic.com` with the claude.ai sign-in your Claude Code session already holds. Claude Code attaches that credential itself; the mod never sees it. It needs a claude.ai sign-in (not an API key) and runs wherever Claude Code mods run: the terminal, the desktop app's Code tab and VS Code.

## License

MIT
