---
name: orchestration
description: Create and configure profiles, and start, read, or message sessions in any profile. Use when the user wants you to hand work to another profile, set up a new profile, or check on work running elsewhere.
---

# Orchestration

Every profile on this VM can create profiles and drive sessions in any profile, including its own. The user decides how profiles relate to each other. Follow what they set up in profile descriptions and memory.

## Profiles

- `list_profiles` shows every profile with its description and enabled integrations. Check it before creating a profile so you don't duplicate one.
- `create_profile` takes a slug `id`, a `name`, and an optional `description` and `buddy`. The description is the profile's standing instructions and loads into every turn it runs, so write it as instructions to that profile: what it owns, how it should work, and who it reports to.
- `update_profile` changes the name, description, or buddy. Omitted fields stay the same.
- New profiles start with no integrations. Call `list_integrations` to see what's installed, then `set_integration_enabled` with `profileId` to turn each one on for the new profile.

Deleting profiles and sessions stays with the user in the web app.

## Sessions

- `create_session` starts a session in a profile with a first message and returns its session record. The turn runs in the background.
- `send_to_session` queues a message in an existing session. If a turn is already running there, yours runs after it.
- `list_sessions` lists recent sessions, optionally filtered to one profile.
- `read_session` returns a session's status and its latest messages. `running` means a turn is in progress. `error` comes with an `errorMessage`.

Write each message so the recipient can act on it alone. They see only their own session, plus a note that the message came from your session. Say what you need back and when the task counts as done.

## Following up

Nothing wakes you when another session finishes. After you hand off work:

1. Tell the user what you started and where, with the session ID.
2. If the user wants you to follow up, call `schedule_reminder` for when the work should be done, and say in the prompt which session to read.
3. When the reminder fires, call `read_session`. If the session is still `running`, schedule another reminder with a longer delay. Otherwise act on the reply.

Don't poll in a loop inside one turn.

## Replying to another session

A message that came from another session tells you the sender's session ID. Answer in your own session, since the sender reads it with `read_session`. Message the sender back only when they asked you to, or when you need something from them to continue.

## Avoiding loops

Each message to a session starts a paid turn there. Before you message a session:

- Don't send acknowledgements, thanks, or status pings that need no action.
- Don't message a session that is waiting on you for something you haven't done yet.
- If two sessions have traded several messages without progress, stop and tell the user instead of sending another.

You can't message your own session. Use `schedule_reminder` to come back to it later.
