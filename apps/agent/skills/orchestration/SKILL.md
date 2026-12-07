---
name: orchestration
description: Create or configure bots, and start, read, or message sessions for any bot.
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

Write each message so the recipient can act on it alone. Their turn starts with only their own session transcript and a note naming your session. Say what you need back and when the task counts as done.

Tell the user what you started and where, with the session ID.

## Following up

Pass `notifyOnComplete: true` to `create_session` or `send_to_session` when the user wants the result. The daemon starts a new turn in your session once the run finishes, with its final reply or error. Act on it then, and tell the user what happened.

Without `notifyOnComplete`, nothing wakes you. Call `read_run` with the run ID when the user asks. A run that is still `queued` or `running` hasn't finished.

Don't poll in a loop inside one turn.

## Replying to another session

Message the sender back only when they asked you to, or when you need something from them to continue.

## Avoiding loops

Each message to a session starts a paid turn there.

- Don't send acknowledgements, thanks, or status pings that need no action.
- Don't message a session that is waiting on you for something you haven't done yet.
- If two sessions have traded several messages without progress, stop and tell the user instead of sending another.
