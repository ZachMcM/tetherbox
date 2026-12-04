---
name: orchestration
description: Create and configure bots, and start, read, or message sessions for any bot. Use when the user wants you to hand work to another bot, set up a new bot, or check on work running elsewhere.
---

# Orchestration

Every bot on this VM can create bots and drive any bot's sessions, including its own. The user decides how bots relate to each other. Follow what they set up in bot descriptions and memory.

## Setting up a bot

1. Call `list_bots` first so you don't duplicate an existing bot.
2. Write the `description` as instructions to that bot: what it owns, how it should work, and who it reports to. It loads into every turn the bot runs.
3. Check `enabledIntegrations` on the bot `create_bot` returns. Turn integrations on or off for it with `set_integration_enabled` and `botId`.

Deleting bots and sessions stays with the user in the web app.

## Handing off work

`create_session` and `send_to_session` return a run. Keep its `id`, since that's how you check the result.

Write each message so the recipient can act on it alone. They see only their own session, plus a note naming your session. Say what you need back and when the task counts as done.

Tell the user what you started and where, with the session ID.

## Following up

Nothing wakes you when a run finishes. If the user wants you to follow up, call `schedule_reminder` for when the work should be done, and put the run ID in its prompt. When it fires, call `read_run`. If the run is still `queued` or `running`, schedule another reminder with a longer delay. Otherwise act on its `finalText` or `errorMessage`.

Don't poll in a loop inside one turn.

## Replying to another session

Message the sender back only when they asked you to, or when you need something from them to continue.

## Avoiding loops

Each message to a session starts a paid turn there.

- Don't send acknowledgements, thanks, or status pings that need no action.
- Don't message a session that is waiting on you for something you haven't done yet.
- If two sessions have traded several messages without progress, stop and tell the user instead of sending another.
