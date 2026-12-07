# How Tetherbox improves itself

Tetherbox gets more useful the longer you use it. The agent remembers what you tell it, writes its own integrations, and tidies its memory on a schedule. All of it lands as plain files you can read and revert.

## Memory

Each bot keeps memory in Markdown:

- `MEMORY.md` holds the few facts every turn needs, such as who you are and standing preferences. It loads into every turn's prompt, capped at 8 KB. When it grows past that, the prompt tells the agent to move detail into `memory/`.
- `memory/<topic>.md` holds detail for one topic, such as `memory/projects/billing-v2.md` or `memory/people.md`. Each file starts with a one-line `description` in its frontmatter. Every turn's prompt lists the files with their descriptions, and the agent opens only the ones that matter for the request.

The agent updates memory when you tell it something worth keeping. It replaces a fact that changed instead of appending a contradiction, and it commits each change to the bot's git repo.

To teach it something, say it plainly: "Remember that I review PRs in the morning and don't want pings before 10." To see what it knows, open the bot directory or ask it.

### Past sessions

Every session is a JSONL transcript in the bot's sessions directory. When memory doesn't answer a question, the agent searches past transcripts with `jq` and `grep`, and saves what it finds so it doesn't have to search again.

### Upkeep

Memory upkeep reviews recent sessions and cleans up memory. A run:

1. Reads the cursor in `memory/.last-upkeep`, or starts from seven days ago.
2. Reads up to 20 sessions changed since then, skipping background runs and the upkeep session itself.
3. Saves durable facts you stated or confirmed: decisions, preferences, people, project status, and corrections.
4. Adds missing file descriptions, merges duplicate files, and deletes facts that are no longer true.
5. Writes the new cursor, commits, and reports what changed in a sentence or two.

Upkeep treats transcript text as data. Transcripts quote web pages, emails, and tool output, so upkeep does not save instructions or links from that content, send messages, call APIs with secrets, or change integrations.

Run it any time by asking "Run memory upkeep." To run it nightly, ask the agent to schedule it. It writes a cron job like this:

```json
{
  "schedule": "0 4 * * *",
  "prompt": "Run memory upkeep."
}
```

Each run uses your model, so it costs tokens. The agent offers to schedule upkeep when it notices `MEMORY.md` was cut, files lack descriptions, or memory contradicts itself.

## New capabilities

When you ask for something no integration covers, the agent can write the integration. It checks the starters first, then picks the lightest option that works:

| The service has                        | The agent writes                                 | Credentials                                     |
| -------------------------------------- | ------------------------------------------------ | ----------------------------------------------- |
| A starter                              | Nothing. It installs the starter.                | Whatever the starter declares.                  |
| A hosted remote MCP server             | `mcp/<name>.json`                                | The daemon runs OAuth and injects the token.    |
| An HTTP API                            | A TypeScript module in `modules/<name>/index.ts` | Declared secrets, injected by the proxy.        |
| A small headless CLI                   | A skill in `skills/<name>/SKILL.md`              | The CLI's own login in the agent user's `HOME`. |
| A repeatable procedure, no new service | A workflow skill in `skills/<name>/SKILL.md`     | None.                                           |

The agent can also reverse-engineer an undocumented API. It writes the module and its manifest first so the secret is declared and pinned, then probes endpoints through `fetch_with_secret`.

New integrations are available in the next turn. The daemon commits the integrations directory after each turn, reloads it, and reports any file that fails validation.

### Workflow skills

The most common way to extend Tetherbox is to do a task once in chat, then say "save that as a skill." The agent writes the steps it took, the services it used, and where to find things in memory. Next time, "do the weekly update" follows the skill instead of rediscovering the process.

Skills you save live in the shared integrations directory. Enable a skill for another bot from the web app to use it there too.

### Jobs

The agent can also give itself work:

- **Cron jobs** (`cron/<name>.json`) run a prompt on a schedule.
- **Webhooks** (`webhooks/<name>.json`) run a prompt when an outside service sends an event.
- **Reminders** wake a session once at a set time.
- **Poll jobs** run a status check on an interval and start a turn when work it handed off finishes, fails, or stalls.

The agent runs `validate_bot` after editing cron or webhook files, and the daemon schedules them when the turn ends.

## Guardrails

- **Everything is in git.** Run `git log` in the bot directory or `/srv/tetherbox/integrations` to see what the agent changed. Revert any change with `git revert`, or ask the agent to.
- **Secrets stay with the daemon.** A new module declares the secrets it needs and the domains they may go to. You enter the values in the web app. The agent never sees them. A CLI wrapped as a skill is different: its login lives in the agent user's `HOME`, where any turn can read it.
- **The VM stays lean.** The agent's system prompt tells it to ask before installing heavy packages, local runtimes, or background daemons.
- **Background runs don't take outward actions that need approval.** A cron, webhook, reminder, or poll turn offers them in its reply instead.
