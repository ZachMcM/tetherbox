# Using Tetherbox

Tetherbox works best as an assistant that runs your recurring engineering chores while you're away and hands coding work to the machines built for it. This guide shows how to set it up that way.

## Set up bots

Create one bot for each area you want kept apart, such as work, personal, and a side project. Each bot has its own memory, sessions, cron jobs, webhooks, and set of enabled integrations. A turn loads only its own bot's memory by default and starts with only that bot's enabled integrations and declared secret keys, which keeps contexts separate in normal use. Bots are not an OS-level or security boundary. A prompt-injected turn can still read other bots' files and change other bots' integrations. See [Trust model](architecture.md#trust-model) for what the daemon enforces.

When you create a bot, start by telling it who you are and how you work: your role, your repos, the tools your team uses, and when you want to be interrupted. It saves this to `MEMORY.md` and `memory/`, and every later turn starts with it.

## Connect your services

Open **Integrations** in the web app. Install starters for the services you use, such as `gh` for GitHub or `ntfy` for push notifications to your phone, and add hosted MCP servers such as Linear. Enable each one for the bots that need it and enter its secrets or sign in there. For Gmail, Google Calendar, and Google Drive, see [Connect Google Workspace](google-workspace.md).

When nothing covers a service, ask the agent to connect it: "Add an integration for our deploy API, docs are at …". It writes a module, skill, or MCP config, and asks you to enter any secret in the web app. See [How Tetherbox improves itself](self-improvement.md#new-capabilities).

## Turn tasks into skills

Do a task by hand in chat once, correcting the agent as you go. When the result is right, say "save that as a skill." Next time, one line runs the whole procedure.

Good candidates are tasks you repeat with small variations: a weekly status update, triaging new issues, preparing for a 1:1, or checking a release before you ship it.

## Let it run while you're away

Background turns are where Tetherbox earns its keep. Ask the agent to set them up in plain language:

- **Cron jobs.** "Every weekday at 9, summarize yesterday's merged PRs and anything waiting on my review."
- **Webhooks.** "When GitHub sends a failed check run on main, find the cause and tell me." Webhooks need a public URL, so run `tetherbox funnel on`. The agent asks you to set the signing secret in the bot's settings.
- **Reminders.** "Remind me Thursday at 3 to follow up on the vendor contract."
- **Poll jobs.** The agent registers these itself when it hands off work that finishes later, like a CI run, a deploy, or a coding session.

Nobody is watching a background turn, so it makes reasonable choices and finishes instead of asking questions. Outward actions that need your approval, such as sending a message on your behalf, come back as offers in its reply. Install `ntfy` so it can push the result to your phone.

## Hand coding work to your workstation

The VM has 1 GB of RAM and does not run coding agents. Install a starter for the coding tool you use: Rex, Orca, Cursor, or OpenCode. Then ask for the change in chat: "Fix the flaky retry test in billing-v2."

The agent writes the task, starts the coding agent on your workstation or in the cloud, and registers a poll job. When the coding session finishes, a new turn reviews the result and reports back in the same session. With Rex, you can open the session's terminal on your workstation and take over at any point.

## Read answers the way they fit

The agent picks how to show a result:

- Tables, charts, metrics, and status cards render inline in the chat.
- A standalone page or tool you ask for, such as a dashboard or a report, opens as an artifact in the side panel. Artifacts are files in `artifacts/`, so you can ask the agent to revise one later.
- Existing images, Markdown files, and PDFs open in the side panel.

## Keep memory healthy

Correct the agent when it gets something wrong, and it updates memory. Once a bot has a few weeks of sessions, schedule nightly memory upkeep so it reviews recent sessions and tidies memory on its own. See [Upkeep](self-improvement.md#upkeep).

To see what changed, run `git log` in the bot directory, or ask "what did you change in memory this week?"

## What Tetherbox is not for

- Chatting from Telegram, Slack, or other messaging apps. You talk to it in the web app over your tailnet. It can send you notifications through `ntfy`.
- Running builds, browsers, or local AI models on the VM.
- Coding directly on the VM. Dispatch it instead.
